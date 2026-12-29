import { Router, Request, Response } from 'express';
import { getPool, sql } from '../config/database';
import { sendSuccess, sendError, sendPaginated } from '../utils/response';
import { requirePermission } from '../middleware/permission.middleware';
import { getPaginationParams } from '../utils/pagination';
import { notificationService } from '../services/notification.service';
import { parseDateFrom, parseDateTo } from '../utils/date';
import { logger } from '../utils/logger';
import { ensureTicketFeedbackColumns, handleTicketStatusSideEffects } from '../services/ticketFeedback.service';
import { z } from 'zod';

const router = Router();

const createTicketSchema = z.object({
  title: z.string().min(1, 'Title required').max(200),
  description: z.string().optional(),
  categoryId: z.string().uuid().optional().nullable().or(z.literal('')),
  priority: z.enum(['Low', 'Medium', 'High', 'Urgent', 'Critical']).default('Medium'),
  customerId: z.string().uuid().optional().nullable().or(z.literal('')),
  leadId: z.string().uuid().optional().nullable().or(z.literal('')),
  callId: z.string().uuid().optional().nullable().or(z.literal('')),
  assignedTo: z.string().uuid().optional().nullable().or(z.literal('')),
  teamId: z.string().uuid().optional().nullable().or(z.literal('')),
  customerName: z.string().optional(),
  customerPhone: z.string().optional(),
  customerEmail: z.string().optional(),
  company: z.string().optional(),
});

const addMessageSchema = z.object({
  message: z.string().min(1, 'Message required'),
  isInternal: z.boolean().default(false),
});

const updateStatusSchema = z.object({
  status: z.enum(['Open', 'In Progress', 'Waiting for Customer', 'Resolved', 'Closed']),
  notes: z.string().optional(),
});

// Generate ticket number
async function generateTicketNumber(): Promise<string> {
  const pool = getPool();
  const result = await pool.request().query<{ cnt: number }>('SELECT COUNT(1) as cnt FROM tickets');
  const count = (result.recordset[0]?.cnt ?? 0) + 1;
  return `TKT-${String(count).padStart(6, '0')}`;
}

// Get SLA due dates
async function getSLADueDates(priority: string, slaId?: string): Promise<{ firstResponseDue: Date | null; resolutionDue: Date | null; slaId: string | null }> {
  const pool = getPool();
  const request = pool.request().input('priority', sql.NVarChar, priority);
  let query = 'SELECT TOP 1 * FROM sla_configurations WHERE priority = @priority AND is_active = 1';
  if (slaId) {
    query = 'SELECT * FROM sla_configurations WHERE id = @sla_id AND is_active = 1';
    request.input('sla_id', sql.UniqueIdentifier, slaId);
  }
  const result = await request.query<{ id: string; first_response_hours: number; resolution_hours: number }>(query);
  const sla = result.recordset[0];
  if (!sla) return { firstResponseDue: null, resolutionDue: null, slaId: null };

  const now = new Date();
  const firstResponseDue = new Date(now.getTime() + sla.first_response_hours * 60 * 60 * 1000);
  const resolutionDue = new Date(now.getTime() + sla.resolution_hours * 60 * 60 * 1000);

  return { firstResponseDue, resolutionDue, slaId: sla.id };
}

// List tickets
router.get('/', requirePermission('tickets', 'all', 'view'), async (req: Request, res: Response) => {
  if (!req.user) { sendError(res, 'Not authenticated', 401); return; }
  await ensureTicketFeedbackColumns();
  const { page, limit } = getPaginationParams(req.query);
  const offset = (page - 1) * limit;
  const pool = getPool();
  const request = pool.request();
  const isAdmin = ['Super Admin', 'Admin'].includes(req.user.roleName);
  const where: string[] = [];

  // Non-admins only see their own tickets (assigned or created)
  if (!isAdmin) {
    where.push('(t.assigned_to = @user_id OR t.created_by = @user_id)');
    request.input('user_id', sql.UniqueIdentifier, req.user.userId);
  }

  const isUuidVal = (v?: unknown): v is string =>
    typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);

  if (req.query.resolvedOnly === 'true' && (!req.query.status || req.query.status === 'all')) {
    where.push("t.status IN ('Resolved', 'Closed')");
  } else if (req.query.status && req.query.status !== 'all') {
    where.push('t.status = @status');
    request.input('status', sql.NVarChar, req.query.status as string);
  }
  if (req.query.escalatedOnly === 'true') {
    where.push(
      "t.status NOT IN ('Resolved', 'Closed') AND (t.priority IN ('Urgent', 'Critical') OR (t.resolution_due_at IS NOT NULL AND t.resolution_due_at < GETUTCDATE()))"
    );
  }
  if (req.query.priority && req.query.priority !== 'all') {
    where.push('t.priority = @priority');
    request.input('priority', sql.NVarChar, req.query.priority as string);
  }
  if (req.query.categoryId && isUuidVal(req.query.categoryId)) {
    where.push('t.category_id = @category_id');
    request.input('category_id', sql.UniqueIdentifier, req.query.categoryId);
  }
  if (req.query.assignedTo === 'unassigned') {
    where.push('t.assigned_to IS NULL');
  } else if (req.query.assignedTo && isUuidVal(req.query.assignedTo)) {
    where.push('t.assigned_to = @assigned_to');
    request.input('assigned_to', sql.UniqueIdentifier, req.query.assignedTo);
  } else if (!isAdmin && req.query.assignedOnlyToMe === 'true') {
    where.push('t.assigned_to = @user_id');
  }
  if (req.query.search) {
    where.push(`(
      t.title LIKE @search OR t.ticket_number LIKE @search OR
      cu_name.first_name LIKE @search OR cu_name.last_name LIKE @search OR cu_name.phone LIKE @search OR cu_name.email LIKE @search OR
      l_name.first_name LIKE @search OR l_name.last_name LIKE @search OR l_name.phone LIKE @search OR l_name.email LIKE @search
    )`);
    request.input('search', sql.NVarChar, `%${req.query.search}%`);
  }
  const dateColumn = req.query.dateField === 'resolution_due_at' ? 't.resolution_due_at' : 't.created_at';
  if (req.query.dateFrom && req.query.allTime !== 'true') {
    where.push(`${dateColumn} >= @date_from`);
    request.input('date_from', sql.DateTime2, parseDateFrom(req.query.dateFrom));
  }
  if (req.query.dateTo && req.query.allTime !== 'true') {
    where.push(`${dateColumn} <= @date_to`);
    request.input('date_to', sql.DateTime2, parseDateTo(req.query.dateTo));
  }

  const whereClause = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';

  // Count (separate request to avoid parameter conflicts)
  const countReq = pool.request();
  if (!isAdmin) countReq.input('user_id', sql.UniqueIdentifier, req.user.userId);
  if (!(req.query.resolvedOnly === 'true' && (!req.query.status || req.query.status === 'all')) && req.query.status && req.query.status !== 'all') {
    countReq.input('status', sql.NVarChar, req.query.status as string);
  }
  if (req.query.priority && req.query.priority !== 'all') countReq.input('priority', sql.NVarChar, req.query.priority as string);
  if (req.query.categoryId && isUuidVal(req.query.categoryId)) countReq.input('category_id', sql.UniqueIdentifier, req.query.categoryId);
  if (req.query.assignedTo && req.query.assignedTo !== 'unassigned' && isUuidVal(req.query.assignedTo)) {
    countReq.input('assigned_to', sql.UniqueIdentifier, req.query.assignedTo);
  }
  if (req.query.search) countReq.input('search', sql.NVarChar, `%${req.query.search}%`);
  if (req.query.dateFrom && req.query.allTime !== 'true') countReq.input('date_from', sql.DateTime2, parseDateFrom(req.query.dateFrom));
  if (req.query.dateTo && req.query.allTime !== 'true') countReq.input('date_to', sql.DateTime2, parseDateTo(req.query.dateTo));

  const countResult = await countReq.query<{ total: number }>(`
    SELECT COUNT(1) as total
    FROM tickets t
    LEFT JOIN customers cu_name ON t.customer_id = cu_name.id
    LEFT JOIN leads l_name ON t.lead_id = l_name.id
    ${whereClause}
  `);

  request.input('limit', sql.Int, limit);
  request.input('offset', sql.Int, offset);

  const dataResult = await request.query(`
    SELECT t.*,
      tc.name as category_name,
      CONCAT(au.first_name, ' ', au.last_name) as assigned_to_name,
      CASE
        WHEN cu_name.id IS NOT NULL THEN LTRIM(RTRIM(CONCAT(cu_name.first_name, ' ', cu_name.last_name)))
        WHEN l_name.id IS NOT NULL THEN LTRIM(RTRIM(CONCAT(l_name.first_name, ' ', l_name.last_name)))
        ELSE NULL
      END as customer_name,
      CASE
        WHEN cu_name.id IS NOT NULL THEN cu_name.phone
        ELSE l_name.phone
      END as customer_phone,
      CASE
        WHEN cu_name.id IS NOT NULL THEN cu_name.email
        ELSE l_name.email
      END as customer_email,
      CASE
        WHEN cu_name.id IS NOT NULL THEN cu_name.company
        ELSE l_name.company
      END as customer_company
    FROM tickets t
    LEFT JOIN ticket_categories tc ON t.category_id = tc.id
    LEFT JOIN users au ON t.assigned_to = au.id
    LEFT JOIN customers cu_name ON t.customer_id = cu_name.id
    LEFT JOIN leads l_name ON t.lead_id = l_name.id
    ${whereClause}
    ORDER BY t.created_at DESC
    OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY
  `);

  const total = countResult.recordset[0]?.total ?? 0;
  sendPaginated(res, dataResult.recordset, { page, limit, total, totalPages: Math.ceil(total / limit) });
});

// SLA configurations
router.get('/sla/all', requirePermission('tickets', 'sla', 'manage'), async (req: Request, res: Response) => {
  const pool = getPool();
  const result = await pool.request().query('SELECT * FROM sla_configurations ORDER BY priority');
  sendSuccess(res, result.recordset);
});

const isUuidString = (v?: unknown): v is string =>
  typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);

// Support Reviews & Support Agent CSAT Analytics
router.get('/reviews/analytics', requirePermission('tickets', 'all', 'view'), async (req: Request, res: Response) => {
  if (!req.user) { sendError(res, 'Not authenticated', 401); return; }
  try {
    await ensureTicketFeedbackColumns();
    const pool = getPool();
    const isAdmin = ['Super Admin', 'Admin'].includes(req.user.roleName);

    const applyReviewWindowFilters = (r: ReturnType<typeof pool.request>, dateColSql: string) => {
      const clauses: string[] = [];
      if (!isAdmin) {
        clauses.push('(t.resolved_by = @scopeUser OR (t.resolved_by IS NULL AND t.assigned_to = @scopeUser))');
        r.input('scopeUser', sql.UniqueIdentifier, req.user!.userId);
      } else if (isUuidString(req.query.agentId)) {
        clauses.push('COALESCE(t.resolved_by, t.assigned_to) = @agentId');
        r.input('agentId', sql.UniqueIdentifier, req.query.agentId);
      }
      if (isUuidString(req.query.categoryId)) {
        clauses.push('t.category_id = @categoryId');
        r.input('categoryId', sql.UniqueIdentifier, req.query.categoryId);
      }
      if (req.query.dateFrom && typeof req.query.dateFrom === 'string' && req.query.dateFrom.trim()) {
        clauses.push(`${dateColSql} >= @dateFrom`);
        r.input('dateFrom', sql.DateTime2, parseDateFrom(req.query.dateFrom));
      }
      if (req.query.dateTo && typeof req.query.dateTo === 'string' && req.query.dateTo.trim()) {
        clauses.push(`${dateColSql} <= @dateTo`);
        r.input('dateTo', sql.DateTime2, parseDateTo(req.query.dateTo));
      }
      return clauses;
    };

    const reviewDateExpr = 'COALESCE(t.csat_submitted_at, t.resolved_at, t.closed_at, t.updated_at)';
    const resolvedDateExpr = 'COALESCE(t.resolved_at, t.closed_at, t.updated_at)';

    // 1. Summary + rating distribution across matching reviewed tickets
    const sumReq = pool.request();
    const sumClauses = ['t.csat_score BETWEEN 1 AND 5', ...applyReviewWindowFilters(sumReq, reviewDateExpr)];
    const sumWhere = `WHERE ${sumClauses.join(' AND ')}`;

    const summaryRes = await sumReq.query(`
      SELECT
        COUNT(1) AS total_reviews,
        AVG(CAST(t.csat_score AS FLOAT)) AS avg_rating,
        SUM(CASE WHEN t.csat_score >= 4 THEN 1 ELSE 0 END) AS positive_reviews,
        SUM(CASE WHEN t.csat_score = 3 THEN 1 ELSE 0 END) AS neutral_reviews,
        SUM(CASE WHEN t.csat_score <= 2 THEN 1 ELSE 0 END) AS negative_reviews,
        SUM(CASE WHEN t.csat_score = 5 THEN 1 ELSE 0 END) AS star_5,
        SUM(CASE WHEN t.csat_score = 4 THEN 1 ELSE 0 END) AS star_4,
        SUM(CASE WHEN t.csat_score = 3 THEN 1 ELSE 0 END) AS star_3,
        SUM(CASE WHEN t.csat_score = 2 THEN 1 ELSE 0 END) AS star_2,
        SUM(CASE WHEN t.csat_score = 1 THEN 1 ELSE 0 END) AS star_1,
        SUM(CASE WHEN NULLIF(LTRIM(RTRIM(ISNULL(t.csat_feedback, ''))), '') IS NOT NULL THEN 1 ELSE 0 END) AS with_comment_count
      FROM tickets t
      ${sumWhere}
    `);

    // 2. Total resolved/closed tickets in the same window for response rate calculation
    const resReq = pool.request();
    const resClauses = ["t.status IN ('Resolved', 'Closed')", ...applyReviewWindowFilters(resReq, resolvedDateExpr)];
    const resWhere = `WHERE ${resClauses.join(' AND ')}`;
    const resolvedCountRes = await resReq.query<{ resolved_total: number }>(`
      SELECT COUNT(1) AS resolved_total FROM tickets t ${resWhere}
    `);

    const sRow = summaryRes.recordset[0] || {};
    const totalReviews = Number(sRow.total_reviews || 0);
    const resolvedTotal = Number(resolvedCountRes.recordset[0]?.resolved_total || 0);
    const positiveReviews = Number(sRow.positive_reviews || 0);
    const averageRating = totalReviews > 0 ? Math.round(Number(sRow.avg_rating || 0) * 100) / 100 : 0;
    const csatPercentage = totalReviews > 0 ? Math.round((positiveReviews / totalReviews) * 1000) / 10 : 0;
    const feedbackResponseRate = resolvedTotal > 0 ? Math.min(100, Math.round((totalReviews / resolvedTotal) * 1000) / 10) : 0;

    const ratingDistribution = [5, 4, 3, 2, 1].map((star) => {
      const count = Number(sRow[`star_${star}`] || 0);
      return {
        rating: star,
        count,
        sharePct: totalReviews > 0 ? Math.round((count / totalReviews) * 1000) / 10 : 0,
      };
    });

    // 3. Support Agent-wise review & CSAT breakdown
    const agentReq = pool.request();
    const agentClauses = [
      "(t.csat_score BETWEEN 1 AND 5 OR t.status IN ('Resolved', 'Closed'))",
      ...applyReviewWindowFilters(agentReq, `CASE WHEN t.csat_score BETWEEN 1 AND 5 THEN ${reviewDateExpr} ELSE ${resolvedDateExpr} END`),
    ];
    const agentWhere = `WHERE ${agentClauses.join(' AND ')}`;
    const agentRes = await agentReq.query(`
      SELECT
        COALESCE(t.resolved_by, t.assigned_to) AS agent_id,
        COALESCE(
          NULLIF(LTRIM(RTRIM(CONCAT(u.first_name, ' ', ISNULL(u.last_name, '')))), ''),
          'Unassigned Agent'
        ) AS agent_name,
        u.email AS agent_email,
        COALESCE(NULLIF(LTRIM(RTRIM(tm.name)), ''), r.name, 'Support') AS team_name,
        SUM(CASE WHEN t.status IN ('Resolved', 'Closed') THEN 1 ELSE 0 END) AS resolved_tickets,
        SUM(CASE WHEN t.csat_score BETWEEN 1 AND 5 THEN 1 ELSE 0 END) AS total_reviews,
        AVG(CASE WHEN t.csat_score BETWEEN 1 AND 5 THEN CAST(t.csat_score AS FLOAT) ELSE NULL END) AS avg_rating,
        SUM(CASE WHEN t.csat_score BETWEEN 4 AND 5 THEN 1 ELSE 0 END) AS positive_count,
        SUM(CASE WHEN t.csat_score BETWEEN 1 AND 2 THEN 1 ELSE 0 END) AS negative_count,
        SUM(CASE WHEN t.csat_score = 5 THEN 1 ELSE 0 END) AS star_5,
        SUM(CASE WHEN t.csat_score = 4 THEN 1 ELSE 0 END) AS star_4,
        SUM(CASE WHEN t.csat_score = 3 THEN 1 ELSE 0 END) AS star_3,
        SUM(CASE WHEN t.csat_score = 2 THEN 1 ELSE 0 END) AS star_2,
        SUM(CASE WHEN t.csat_score = 1 THEN 1 ELSE 0 END) AS star_1,
        SUM(CASE WHEN t.csat_score BETWEEN 1 AND 5 AND NULLIF(LTRIM(RTRIM(ISNULL(t.csat_feedback, ''))), '') IS NOT NULL THEN 1 ELSE 0 END) AS comment_count,
        MAX(CASE WHEN t.csat_score BETWEEN 1 AND 5 THEN ${reviewDateExpr} ELSE NULL END) AS latest_review_at
      FROM tickets t
      LEFT JOIN users u ON COALESCE(t.resolved_by, t.assigned_to) = u.id
      LEFT JOIN teams tm ON u.team_id = tm.id
      LEFT JOIN roles r ON u.role_id = r.id
      ${agentWhere}
      GROUP BY
        COALESCE(t.resolved_by, t.assigned_to),
        u.first_name,
        u.last_name,
        u.email,
        tm.name,
        r.name
      HAVING SUM(CASE WHEN t.csat_score BETWEEN 1 AND 5 THEN 1 ELSE 0 END) > 0
         OR SUM(CASE WHEN t.status IN ('Resolved', 'Closed') THEN 1 ELSE 0 END) > 0
      ORDER BY
        SUM(CASE WHEN t.csat_score BETWEEN 1 AND 5 THEN 1 ELSE 0 END) DESC,
        AVG(CASE WHEN t.csat_score BETWEEN 1 AND 5 THEN CAST(t.csat_score AS FLOAT) ELSE NULL END) DESC
    `);

    const agentAnalytics = (agentRes.recordset || []).map((row: any) => {
      const revCount = Number(row.total_reviews || 0);
      const resCount = Number(row.resolved_tickets || 0);
      const posCount = Number(row.positive_count || 0);
      return {
        agentId: row.agent_id || null,
        agentName: row.agent_name,
        agentEmail: row.agent_email || null,
        teamName: row.team_name || 'Support',
        resolvedTickets: resCount,
        totalReviews: revCount,
        responseRate: resCount > 0 ? Math.min(100, Math.round((revCount / resCount) * 1000) / 10) : 0,
        avgRating: revCount > 0 ? Math.round(Number(row.avg_rating || 0) * 100) / 100 : 0,
        csatPct: revCount > 0 ? Math.round((posCount / revCount) * 1000) / 10 : 0,
        positiveCount: posCount,
        negativeCount: Number(row.negative_count || 0),
        star5: Number(row.star_5 || 0),
        star4: Number(row.star_4 || 0),
        star3: Number(row.star_3 || 0),
        star2: Number(row.star_2 || 0),
        star1: Number(row.star_1 || 0),
        commentCount: Number(row.comment_count || 0),
        latestReviewAt: row.latest_review_at || null,
      };
    });

    // 4. Category-wise CSAT summary
    const catReq = pool.request();
    const catClauses = ['t.csat_score BETWEEN 1 AND 5', ...applyReviewWindowFilters(catReq, reviewDateExpr)];
    const catWhere = `WHERE ${catClauses.join(' AND ')}`;
    const catRes = await catReq.query(`
      SELECT
        t.category_id,
        COALESCE(tc.name, 'General Support') AS category_name,
        COUNT(1) AS total_reviews,
        AVG(CAST(t.csat_score AS FLOAT)) AS avg_rating,
        SUM(CASE WHEN t.csat_score >= 4 THEN 1 ELSE 0 END) AS positive_count
      FROM tickets t
      LEFT JOIN ticket_categories tc ON t.category_id = tc.id
      ${catWhere}
      GROUP BY t.category_id, tc.name
      ORDER BY COUNT(1) DESC
    `);

    const categoryAnalytics = (catRes.recordset || []).map((row: any) => {
      const cnt = Number(row.total_reviews || 0);
      const pos = Number(row.positive_count || 0);
      return {
        categoryId: row.category_id || null,
        categoryName: row.category_name,
        totalReviews: cnt,
        avgRating: cnt > 0 ? Math.round(Number(row.avg_rating || 0) * 100) / 100 : 0,
        csatPct: cnt > 0 ? Math.round((pos / cnt) * 1000) / 10 : 0,
      };
    });

    // 5. Daily trend (IST calendar day)
    const trendReq = pool.request();
    const trendClauses = ['t.csat_score BETWEEN 1 AND 5', ...applyReviewWindowFilters(trendReq, reviewDateExpr)];
    const trendWhere = `WHERE ${trendClauses.join(' AND ')}`;
    const trendRes = await trendReq.query(`
      SELECT
        CONVERT(VARCHAR(10), DATEADD(MINUTE, 330, ${reviewDateExpr}), 23) AS ist_date,
        COUNT(1) AS review_count,
        AVG(CAST(t.csat_score AS FLOAT)) AS avg_rating
      FROM tickets t
      ${trendWhere}
      GROUP BY CONVERT(VARCHAR(10), DATEADD(MINUTE, 330, ${reviewDateExpr}), 23)
      ORDER BY ist_date ASC
    `);

    const dailyTrend = (trendRes.recordset || []).map((row: any) => ({
      date: row.ist_date,
      reviewCount: Number(row.review_count || 0),
      avgRating: Math.round(Number(row.avg_rating || 0) * 100) / 100,
    }));

    sendSuccess(res, {
      summary: {
        totalReviews,
        averageRating,
        csatPercentage,
        positiveReviews,
        neutralReviews: Number(sRow.neutral_reviews || 0),
        negativeReviews: Number(sRow.negative_reviews || 0),
        fiveStarCount: Number(sRow.star_5 || 0),
        withCommentCount: Number(sRow.with_comment_count || 0),
        resolvedTotal,
        feedbackResponseRate,
      },
      ratingDistribution,
      agentAnalytics,
      categoryAnalytics,
      dailyTrend,
    });
  } catch (err) {
    sendError(res, (err as Error).message, 500);
  }
});

// List all client ticket reviews (paginated & filterable)
router.get('/reviews', requirePermission('tickets', 'all', 'view'), async (req: Request, res: Response) => {
  if (!req.user) { sendError(res, 'Not authenticated', 401); return; }
  try {
    await ensureTicketFeedbackColumns();
    const { page, limit } = getPaginationParams(req.query);
    const offset = (page - 1) * limit;
    const pool = getPool();
    const isAdmin = ['Super Admin', 'Admin'].includes(req.user.roleName);
    const reviewDateExpr = 'COALESCE(t.csat_submitted_at, t.resolved_at, t.closed_at, t.updated_at)';

    const buildQuery = () => {
      const r = pool.request();
      const where: string[] = ['t.csat_score BETWEEN 1 AND 5'];

      if (!isAdmin) {
        where.push('(t.resolved_by = @scopeUser OR (t.resolved_by IS NULL AND t.assigned_to = @scopeUser))');
        r.input('scopeUser', sql.UniqueIdentifier, req.user!.userId);
      } else if (isUuidString(req.query.agentId)) {
        where.push('COALESCE(t.resolved_by, t.assigned_to) = @agentId');
        r.input('agentId', sql.UniqueIdentifier, req.query.agentId);
      }

      if (isUuidString(req.query.categoryId)) {
        where.push('t.category_id = @categoryId');
        r.input('categoryId', sql.UniqueIdentifier, req.query.categoryId);
      }

      const rating = typeof req.query.rating === 'string' ? req.query.rating.trim() : 'all';
      if (['1', '2', '3', '4', '5'].includes(rating)) {
        where.push('t.csat_score = @ratingScore');
        r.input('ratingScore', sql.Int, Number(rating));
      } else if (rating === 'positive') {
        where.push('t.csat_score >= 4');
      } else if (rating === 'critical') {
        where.push('t.csat_score <= 2');
      }

      if (req.query.hasComment === 'true') {
        where.push("NULLIF(LTRIM(RTRIM(ISNULL(t.csat_feedback, ''))), '') IS NOT NULL");
      } else if (req.query.hasComment === 'false') {
        where.push("NULLIF(LTRIM(RTRIM(ISNULL(t.csat_feedback, ''))), '') IS NULL");
      }

      if (req.query.search && typeof req.query.search === 'string' && req.query.search.trim()) {
        where.push(`(
          t.ticket_number LIKE @search OR
          t.title LIKE @search OR
          t.csat_feedback LIKE @search OR
          cu.first_name LIKE @search OR cu.last_name LIKE @search OR cu.email LIKE @search OR cu.phone LIKE @search OR
          l.first_name LIKE @search OR l.last_name LIKE @search OR l.email LIKE @search OR l.phone LIKE @search OR
          ag.first_name LIKE @search OR ag.last_name LIKE @search
        )`);
        r.input('search', sql.NVarChar, `%${req.query.search.trim()}%`);
      }

      if (req.query.dateFrom && typeof req.query.dateFrom === 'string' && req.query.dateFrom.trim()) {
        where.push(`${reviewDateExpr} >= @dateFrom`);
        r.input('dateFrom', sql.DateTime2, parseDateFrom(req.query.dateFrom));
      }
      if (req.query.dateTo && typeof req.query.dateTo === 'string' && req.query.dateTo.trim()) {
        where.push(`${reviewDateExpr} <= @dateTo`);
        r.input('dateTo', sql.DateTime2, parseDateTo(req.query.dateTo));
      }

      return { r, whereClause: `WHERE ${where.join(' AND ')}` };
    };

    const countQ = buildQuery();
    const countResult = await countQ.r.query<{ total: number }>(`
      SELECT COUNT(1) AS total
      FROM tickets t
      LEFT JOIN customers cu ON t.customer_id = cu.id
      LEFT JOIN leads l ON t.lead_id = l.id
      LEFT JOIN users ag ON COALESCE(t.resolved_by, t.assigned_to) = ag.id
      ${countQ.whereClause}
    `);
    const total = Number(countResult.recordset[0]?.total || 0);

    const sortBy = typeof req.query.sortBy === 'string' ? req.query.sortBy : 'newest';
    const orderBy =
      sortBy === 'oldest'
        ? `${reviewDateExpr} ASC`
        : sortBy === 'highest'
        ? `t.csat_score DESC, ${reviewDateExpr} DESC`
        : sortBy === 'lowest'
        ? `t.csat_score ASC, ${reviewDateExpr} DESC`
        : `${reviewDateExpr} DESC`;

    const dataQ = buildQuery();
    dataQ.r.input('limit', sql.Int, limit);
    dataQ.r.input('offset', sql.Int, offset);

    const dataResult = await dataQ.r.query(`
      SELECT
        t.id,
        t.ticket_number,
        t.title,
        t.status,
        t.priority,
        t.csat_score,
        t.csat_feedback,
        t.csat_submitted_at,
        t.resolved_at,
        t.closed_at,
        t.created_at,
        tc.name AS category_name,
        COALESCE(t.resolved_by, t.assigned_to) AS agent_id,
        COALESCE(
          NULLIF(LTRIM(RTRIM(CONCAT(ag.first_name, ' ', ISNULL(ag.last_name, '')))), ''),
          'Support Team'
        ) AS agent_name,
        COALESCE(NULLIF(LTRIM(RTRIM(ag_tm.name)), ''), ag_r.name, 'Support') AS agent_team,
        CASE
          WHEN cu.id IS NOT NULL THEN LTRIM(RTRIM(CONCAT(cu.first_name, ' ', ISNULL(cu.last_name, ''))))
          WHEN l.id IS NOT NULL THEN LTRIM(RTRIM(CONCAT(l.first_name, ' ', ISNULL(l.last_name, ''))))
          ELSE 'Client'
        END AS customer_name,
        CASE WHEN cu.id IS NOT NULL THEN cu.phone ELSE l.phone END AS customer_phone,
        CASE WHEN cu.id IS NOT NULL THEN cu.email ELSE l.email END AS customer_email,
        CASE WHEN cu.id IS NOT NULL THEN cu.company ELSE l.company END AS customer_company,
        t.customer_id,
        t.lead_id
      FROM tickets t
      LEFT JOIN ticket_categories tc ON t.category_id = tc.id
      LEFT JOIN users ag ON COALESCE(t.resolved_by, t.assigned_to) = ag.id
      LEFT JOIN teams ag_tm ON ag.team_id = ag_tm.id
      LEFT JOIN roles ag_r ON ag.role_id = ag_r.id
      LEFT JOIN customers cu ON t.customer_id = cu.id
      LEFT JOIN leads l ON t.lead_id = l.id
      ${dataQ.whereClause}
      ORDER BY ${orderBy}
      OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY
    `);

    sendPaginated(res, dataResult.recordset, { page, limit, total, totalPages: Math.ceil(total / limit) });
  } catch (err) {
    sendError(res, (err as Error).message, 500);
  }
});

// Get ticket by ID
router.get('/:id', requirePermission('tickets', 'all', 'view'), async (req: Request, res: Response) => {
  try {
    const id = req.params.id;
    const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    if (!id || !uuidRegex.test(id)) {
      sendError(res, 'Invalid ticket ID format', 400);
      return;
    }

    await ensureTicketFeedbackColumns();
    const pool = getPool();
    const result = await pool.request().input('id', sql.UniqueIdentifier, id).query(`
      SELECT t.*,
        tc.name as category_name,
        tc.description as category_description,
        CONCAT(au.first_name, ' ', au.last_name) as assigned_to_name,
        au.email as assigned_to_email,
        au.phone as assigned_to_phone,
        COALESCE(au_tm.name, au_r.name) as assigned_to_team_name,
        NULLIF(LTRIM(RTRIM(CONCAT(rb.first_name, ' ', ISNULL(rb.last_name, '')))), '') as resolved_by_name,
        COALESCE(rb_tm.name, rb_r.name) as resolved_by_team_name,
        CONCAT(cb.first_name, ' ', cb.last_name) as created_by_name,
        cb.email as created_by_email,
        tm.name as team_name,
        sc.first_response_hours as sla_first_response_hours,
        sc.resolution_hours as sla_resolution_hours,
        sc.working_hours_only as sla_working_hours_only,
        CASE
          WHEN cu.id IS NOT NULL THEN LTRIM(RTRIM(CONCAT(cu.first_name, ' ', cu.last_name)))
          WHEN l.id IS NOT NULL THEN LTRIM(RTRIM(CONCAT(l.first_name, ' ', l.last_name)))
          ELSE 'Client'
        END as customer_name,
        CASE
          WHEN cu.id IS NOT NULL THEN cu.phone
          ELSE l.phone
        END as customer_phone,
        CASE
          WHEN cu.id IS NOT NULL THEN cu.email
          ELSE l.email
        END as customer_email,
        CASE
          WHEN cu.id IS NOT NULL THEN cu.company
          ELSE l.company
        END as customer_company
      FROM tickets t
      LEFT JOIN ticket_categories tc ON t.category_id = tc.id
      LEFT JOIN users au ON t.assigned_to = au.id
      LEFT JOIN teams au_tm ON au.team_id = au_tm.id
      LEFT JOIN roles au_r ON au.role_id = au_r.id
      LEFT JOIN users rb ON t.resolved_by = rb.id
      LEFT JOIN teams rb_tm ON rb.team_id = rb_tm.id
      LEFT JOIN roles rb_r ON rb.role_id = rb_r.id
      LEFT JOIN users cb ON t.created_by = cb.id
      LEFT JOIN teams tm ON t.team_id = tm.id
      LEFT JOIN sla_configurations sc ON t.sla_id = sc.id
      LEFT JOIN customers cu ON t.customer_id = cu.id
      LEFT JOIN leads l ON t.lead_id = l.id
      WHERE t.id = @id
    `);

    if (!result.recordset[0]) {
      sendError(res, 'Ticket not found', 404);
      return;
    }

    const ticketRow = result.recordset[0];
    const isAdmin = ['Super Admin', 'Admin'].includes(req.user?.roleName || '');
    if (!isAdmin && ticketRow.assigned_to !== req.user?.userId && ticketRow.created_by !== req.user?.userId) {
      sendError(res, 'Access denied: you do not have permission to view this ticket', 403);
      return;
    }

    // Get messages
    const messages = await pool.request().input('id', sql.UniqueIdentifier, id).query(`
      SELECT tm.*,
        CONCAT(u.first_name, ' ', u.last_name) as sent_by_name,
        u.email as sent_by_email,
        COALESCE(ut.name, ur.name) as sent_by_role,
        u.role_id
      FROM ticket_messages tm
      LEFT JOIN users u ON tm.sent_by = u.id
      LEFT JOIN teams ut ON u.team_id = ut.id
      LEFT JOIN roles ur ON u.role_id = ur.id
      WHERE tm.ticket_id = @id ORDER BY tm.created_at ASC
    `);

    // Get activities
    const activities = await pool.request().input('id', sql.UniqueIdentifier, id).query(`
      SELECT ta.*, CONCAT(u.first_name, ' ', u.last_name) as performed_by_name
      FROM ticket_activities ta
      LEFT JOIN users u ON ta.performed_by = u.id
      WHERE ta.ticket_id = @id ORDER BY ta.created_at DESC
    `);

    sendSuccess(res, { ...result.recordset[0], messages: messages.recordset, activities: activities.recordset });
  } catch (err: any) {
    logger.error('Error fetching ticket details', { error: err.message, id: req.params.id });
    sendError(res, 'Failed to fetch ticket details', 500);
  }
});

// Create ticket
router.post('/', requirePermission('tickets', 'all', 'create'), async (req: Request, res: Response) => {
  if (!req.user) { sendError(res, 'Not authenticated', 401); return; }
  const parsed = createTicketSchema.safeParse(req.body);
  if (!parsed.success) {
    sendError(res, 'Validation failed', 400, parsed.error.flatten().fieldErrors as Record<string, string[]>);
    return;
  }

  const pool = getPool();
  const ticketNumber = await generateTicketNumber();
  const slaDates = await getSLADueDates(parsed.data.priority);

  let customerId: string | null = (parsed.data.customerId && parsed.data.customerId !== '') ? parsed.data.customerId : null;
  let leadId: string | null = (parsed.data.leadId && parsed.data.leadId !== '') ? parsed.data.leadId : null;
  const customerPhone = parsed.data.customerPhone?.trim() || null;
  const customerEmail = parsed.data.customerEmail?.trim() || null;
  const customerName = parsed.data.customerName?.trim() || null;
  const company = parsed.data.company?.trim() || null;

  // If customerId and leadId are not explicitly set, try to resolve or auto-create CRM contact
  if (!customerId && !leadId && (customerPhone || customerEmail)) {
    // 1. Look up existing customer in customers table
    const custReq = pool.request();
    const custParts: string[] = [];
    if (customerPhone) {
      custReq.input('phoneLookup', sql.NVarChar, customerPhone);
      custParts.push('phone = @phoneLookup');
      const digits = customerPhone.replace(/\D/g, '');
      if (digits.length >= 10) {
        custReq.input('last10', sql.NVarChar, digits.slice(-10));
        custParts.push('RIGHT(REPLACE(REPLACE(phone, \' \', \'\'), \'-\', \'\'), 10) = @last10');
      }
    }
    if (customerEmail) {
      custReq.input('emailLookup', sql.NVarChar, customerEmail);
      custParts.push('email = @emailLookup');
    }

    const existingCust = await custReq.query<{ id: string }>(`
      SELECT TOP 1 id FROM customers WHERE deleted_at IS NULL AND (${custParts.join(' OR ')})
    `);

    if (existingCust.recordset[0]) {
      customerId = existingCust.recordset[0].id;
    } else {
      // 2. Look up existing lead in leads table
      const leadReq = pool.request();
      const leadParts: string[] = [];
      if (customerPhone) {
        leadReq.input('phoneLookup', sql.NVarChar, customerPhone);
        leadParts.push('phone = @phoneLookup');
        const digits = customerPhone.replace(/\D/g, '');
        if (digits.length >= 10) {
          leadReq.input('last10', sql.NVarChar, digits.slice(-10));
          leadParts.push('RIGHT(REPLACE(REPLACE(phone, \' \', \'\'), \'-\', \'\'), 10) = @last10');
        }
      }
      if (customerEmail) {
        leadReq.input('emailLookup', sql.NVarChar, customerEmail);
        leadParts.push('email = @emailLookup');
      }

      const existingLead = await leadReq.query<{ id: string; converted_to_customer_id?: string }>(`
        SELECT TOP 1 id, converted_to_customer_id FROM leads WHERE deleted_at IS NULL AND (${leadParts.join(' OR ')})
      `);

      if (existingLead.recordset[0]) {
        if (existingLead.recordset[0].converted_to_customer_id) {
          customerId = existingLead.recordset[0].converted_to_customer_id;
        } else {
          leadId = existingLead.recordset[0].id;
        }
      } else if (customerPhone || customerName) {
        // 3. New user: Auto-create customer record in CRM so their complete 360 profile starts from this ticket
        const nameParts = (customerName || 'Customer').split(/\s+/);
        const firstName = nameParts[0] || 'Customer';
        const lastName = nameParts.slice(1).join(' ') || null;
        const assignedToUser = (parsed.data.assignedTo && parsed.data.assignedTo !== '') ? parsed.data.assignedTo : req.user.userId;

        const newCustRes = await pool.request()
          .input('first_name', sql.NVarChar, firstName)
          .input('last_name', sql.NVarChar, lastName)
          .input('phone', sql.NVarChar, customerPhone || 'Not Provided')
          .input('email', sql.NVarChar, customerEmail)
          .input('company', sql.NVarChar, company)
          .input('assigned_to', sql.UniqueIdentifier, assignedToUser)
          .input('created_by', sql.UniqueIdentifier, req.user.userId)
          .query<{ id: string }>(`
            INSERT INTO customers (first_name, last_name, phone, email, company, assigned_to, created_by)
            OUTPUT INSERTED.id
            VALUES (@first_name, @last_name, @phone, @email, @company, @assigned_to, @created_by)
          `);

        if (newCustRes.recordset[0]) {
          customerId = newCustRes.recordset[0].id;
        }
      }
    }
  }

  const categoryId = (parsed.data.categoryId && parsed.data.categoryId !== '') ? parsed.data.categoryId : null;
  const assignedTo = (parsed.data.assignedTo && parsed.data.assignedTo !== '') ? parsed.data.assignedTo : null;
  const teamId = (parsed.data.teamId && parsed.data.teamId !== '') ? parsed.data.teamId : null;
  const callId = (parsed.data.callId && parsed.data.callId !== '') ? parsed.data.callId : null;

  const result = await pool.request()
    .input('ticket_number', sql.NVarChar, ticketNumber)
    .input('title', sql.NVarChar, parsed.data.title)
    .input('description', sql.NVarChar, parsed.data.description ?? null)
    .input('category_id', sql.UniqueIdentifier, categoryId)
    .input('priority', sql.NVarChar, parsed.data.priority)
    .input('customer_id', sql.UniqueIdentifier, customerId)
    .input('lead_id', sql.UniqueIdentifier, leadId)
    .input('call_id', sql.UniqueIdentifier, callId)
    .input('assigned_to', sql.UniqueIdentifier, assignedTo)
    .input('team_id', sql.UniqueIdentifier, teamId)
    .input('sla_id', sql.UniqueIdentifier, slaDates.slaId)
    .input('first_response_due_at', sql.DateTime2, slaDates.firstResponseDue)
    .input('resolution_due_at', sql.DateTime2, slaDates.resolutionDue)
    .input('created_by', sql.UniqueIdentifier, req.user.userId)
    .query<{ id: string }>(`
      INSERT INTO tickets (ticket_number, title, description, category_id, priority, customer_id, lead_id, call_id, assigned_to, team_id, sla_id, first_response_due_at, resolution_due_at, created_by)
      OUTPUT INSERTED.id
      VALUES (@ticket_number, @title, @description, @category_id, @priority, @customer_id, @lead_id, @call_id, @assigned_to, @team_id, @sla_id, @first_response_due_at, @resolution_due_at, @created_by)
    `);

  const ticketId = result.recordset[0].id;

  // Log activity
  await pool.request()
    .input('ticket_id', sql.UniqueIdentifier, ticketId)
    .input('activity_type', sql.NVarChar, 'CREATED')
    .input('description', sql.NVarChar, `Ticket created: ${parsed.data.title}${customerName ? ` for ${customerName}` : ''}`)
    .input('performed_by', sql.UniqueIdentifier, req.user.userId)
    .query('INSERT INTO ticket_activities (ticket_id, activity_type, description, performed_by) VALUES (@ticket_id, @activity_type, @description, @performed_by)');

  // Notify assigned user
  if (assignedTo) {
    await notificationService.create({
      userId: assignedTo,
      type: 'ticket_assigned',
      title: 'New Ticket Assigned',
      body: `Ticket "${parsed.data.title}" [${ticketNumber}] has been assigned to you`,
      data: { entityType: 'ticket', entityId: ticketId, url: `/tickets/${ticketId}` },
    });
  }

  sendSuccess(res, { id: ticketId, ticketNumber, customerId, leadId }, 'Ticket created successfully', 201);
});

// Add message to ticket
router.post('/:id/messages', requirePermission('tickets', 'all', 'edit'), async (req: Request, res: Response) => {
  if (!req.user) { sendError(res, 'Not authenticated', 401); return; }
  const parsed = addMessageSchema.safeParse(req.body);
  if (!parsed.success) {
    sendError(res, 'Validation failed', 400, parsed.error.flatten().fieldErrors as Record<string, string[]>);
    return;
  }

  const pool = getPool();
  const result = await pool.request()
    .input('ticket_id', sql.UniqueIdentifier, req.params.id)
    .input('message', sql.NVarChar, parsed.data.message)
    .input('is_internal', sql.Bit, parsed.data.isInternal ? 1 : 0)
    .input('sent_by', sql.UniqueIdentifier, req.user.userId)
    .query<{ id: string }>(`
      INSERT INTO ticket_messages (ticket_id, message, is_internal, sent_by)
      OUTPUT INSERTED.id
      VALUES (@ticket_id, @message, @is_internal, @sent_by)
    `);

  // Mark first response time if ticket status is Open
  await pool.request()
    .input('id', sql.UniqueIdentifier, req.params.id)
    .query(`
      UPDATE tickets
      SET first_responded_at = CASE WHEN first_responded_at IS NULL THEN GETUTCDATE() ELSE first_responded_at END,
          status = CASE WHEN status = 'Open' THEN 'In Progress' ELSE status END,
          updated_at = GETUTCDATE()
      WHERE id = @id
    `);

  sendSuccess(res, { id: result.recordset[0].id }, 'Message added', 201);
});

// Update ticket status
router.patch('/:id/status', requirePermission('tickets', 'all', 'edit'), async (req: Request, res: Response) => {
  if (!req.user) { sendError(res, 'Not authenticated', 401); return; }
  const parsed = updateStatusSchema.safeParse(req.body);
  if (!parsed.success) {
    sendError(res, 'Validation failed', 400, parsed.error.flatten().fieldErrors as Record<string, string[]>);
    return;
  }

  await ensureTicketFeedbackColumns();
  const pool = getPool();
  const statusDates: Record<string, string> = {
    'Resolved': ', resolved_at = COALESCE(resolved_at, GETUTCDATE())',
    'Closed': ', closed_at = COALESCE(closed_at, GETUTCDATE())',
  };

  await pool.request()
    .input('id', sql.UniqueIdentifier, req.params.id)
    .input('status', sql.NVarChar, parsed.data.status)
    .query(`
      UPDATE tickets SET status = @status, updated_at = GETUTCDATE()${statusDates[parsed.data.status] ?? ''}
      WHERE id = @id
    `);

  await pool.request()
    .input('ticket_id', sql.UniqueIdentifier, req.params.id)
    .input('activity_type', sql.NVarChar, 'STATUS_CHANGED')
    .input('description', sql.NVarChar, `Status changed to ${parsed.data.status}`)
    .input('performed_by', sql.UniqueIdentifier, req.user.userId)
    .query('INSERT INTO ticket_activities (ticket_id, activity_type, description, performed_by) VALUES (@ticket_id, @activity_type, @description, @performed_by)');

  const feedbackDispatch = await handleTicketStatusSideEffects({
    ticketId: req.params.id,
    newStatus: parsed.data.status,
    actorUserId: req.user.userId,
  }).catch((err: any) => {
    logger.warn('Ticket feedback email dispatch failed', { error: err?.message, ticketId: req.params.id });
    return { emailSent: false, emailError: err?.message };
  });

  sendSuccess(res, feedbackDispatch, 'Ticket status updated');
});

// Manually trigger / resend 5-star agent feedback email for resolved/closed ticket
router.post('/:id/send-feedback-email', requirePermission('tickets', 'all', 'edit'), async (req: Request, res: Response) => {
  if (!req.user) { sendError(res, 'Not authenticated', 401); return; }
  await ensureTicketFeedbackColumns();
  const pool = getPool();

  const tRes = await pool.request()
    .input('id', sql.UniqueIdentifier, req.params.id)
    .query<{ status: string }>('SELECT status FROM tickets WHERE id = @id');
  const ticket = tRes.recordset[0];
  if (!ticket) {
    sendError(res, 'Ticket not found', 404);
    return;
  }
  if (!['Resolved', 'Closed'].includes(ticket.status)) {
    sendError(res, 'Feedback email can only be sent once the ticket is Resolved or Closed', 400);
    return;
  }

  const dispatch = await handleTicketStatusSideEffects({
    ticketId: req.params.id,
    newStatus: ticket.status,
    actorUserId: req.user.userId,
    forceResend: true,
  });

  if (!dispatch.emailSent) {
    sendError(res, dispatch.emailError || 'Failed to send feedback email', 400);
    return;
  }

  sendSuccess(res, dispatch, `Feedback rating email sent to ${dispatch.recipientEmail}`);
});

// Assign ticket
router.patch('/:id/assign', requirePermission('tickets', 'all', 'assign'), async (req: Request, res: Response) => {
  if (!req.user) { sendError(res, 'Not authenticated', 401); return; }
  const rawAssignedTo = typeof req.body?.assignedTo === 'string' ? req.body.assignedTo.trim() : '';
  const assignedTo = rawAssignedTo === '' || rawAssignedTo === 'unassigned' ? null : rawAssignedTo;
  if (assignedTo && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(assignedTo)) {
    sendError(res, 'Invalid assignedTo user ID', 400);
    return;
  }

  const pool = getPool();
  await pool.request()
    .input('id', sql.UniqueIdentifier, req.params.id)
    .input('assigned_to', sql.UniqueIdentifier, assignedTo)
    .query('UPDATE tickets SET assigned_to = @assigned_to, updated_at = GETUTCDATE() WHERE id = @id');

  let assigneeLabel = 'Unassigned Queue';
  if (assignedTo) {
    const uRes = await pool.request()
      .input('uid', sql.UniqueIdentifier, assignedTo)
      .query("SELECT LTRIM(RTRIM(CONCAT(first_name, ' ', ISNULL(last_name, '')))) as full_name FROM users WHERE id = @uid");
    assigneeLabel = uRes.recordset[0]?.full_name || 'Agent';
  }

  await pool.request()
    .input('ticket_id', sql.UniqueIdentifier, req.params.id)
    .input('activity_type', sql.NVarChar, 'ASSIGNED')
    .input('description', sql.NVarChar, `Assigned to ${assigneeLabel}`)
    .input('performed_by', sql.UniqueIdentifier, req.user.userId)
    .query('INSERT INTO ticket_activities (ticket_id, activity_type, description, performed_by) VALUES (@ticket_id, @activity_type, @description, @performed_by)');

  if (assignedTo) {
    await notificationService.create({
      userId: assignedTo,
      type: 'ticket_assigned',
      title: 'Ticket Assigned to You',
      body: `A support ticket has been assigned to you`,
      data: { entityType: 'ticket', entityId: req.params.id, url: `/tickets/${req.params.id}` },
    });
  }

  sendSuccess(res, null, assignedTo ? 'Ticket assigned successfully' : 'Ticket moved to unassigned queue');
});

// Update ticket priority (also keeps SLA targets synced)
const updatePrioritySchema = z.object({
  priority: z.enum(['Low', 'Medium', 'High', 'Urgent', 'Critical']),
});

router.patch('/:id/priority', requirePermission('tickets', 'all', 'edit'), async (req: Request, res: Response) => {
  if (!req.user) { sendError(res, 'Not authenticated', 401); return; }
  const parsed = updatePrioritySchema.safeParse(req.body);
  if (!parsed.success) {
    sendError(res, 'Validation failed', 400, parsed.error.flatten().fieldErrors as Record<string, string[]>);
    return;
  }

  const pool = getPool();
  const slaRes = await pool.request()
    .input('priority', sql.NVarChar, parsed.data.priority)
    .query<{ id: string; first_response_hours: number; resolution_hours: number }>(
      'SELECT TOP 1 id, first_response_hours, resolution_hours FROM sla_configurations WHERE priority = @priority AND is_active = 1'
    );
  const sla = slaRes.recordset[0];

  const tRes = await pool.request()
    .input('id', sql.UniqueIdentifier, req.params.id)
    .query<{ created_at: Date }>('SELECT created_at FROM tickets WHERE id = @id');
  if (!tRes.recordset[0]) {
    sendError(res, 'Ticket not found', 404);
    return;
  }

  const baseTime = new Date(tRes.recordset[0].created_at || Date.now()).getTime();
  const firstDue = sla ? new Date(baseTime + Number(sla.first_response_hours) * 3600 * 1000) : null;
  const resDue = sla ? new Date(baseTime + Number(sla.resolution_hours) * 3600 * 1000) : null;

  await pool.request()
    .input('id', sql.UniqueIdentifier, req.params.id)
    .input('priority', sql.NVarChar, parsed.data.priority)
    .input('sla_id', sql.UniqueIdentifier, sla?.id ?? null)
    .input('first_response_due_at', sql.DateTime2, firstDue)
    .input('resolution_due_at', sql.DateTime2, resDue)
    .query(`
      UPDATE tickets
      SET priority = @priority,
          sla_id = COALESCE(@sla_id, sla_id),
          first_response_due_at = COALESCE(@first_response_due_at, first_response_due_at),
          resolution_due_at = COALESCE(@resolution_due_at, resolution_due_at),
          updated_at = GETUTCDATE()
      WHERE id = @id
    `);

  await pool.request()
    .input('ticket_id', sql.UniqueIdentifier, req.params.id)
    .input('activity_type', sql.NVarChar, 'PRIORITY_CHANGED')
    .input('description', sql.NVarChar, `Priority updated to ${parsed.data.priority}`)
    .input('performed_by', sql.UniqueIdentifier, req.user.userId)
    .query('INSERT INTO ticket_activities (ticket_id, activity_type, description, performed_by) VALUES (@ticket_id, @activity_type, @description, @performed_by)');

  sendSuccess(res, null, 'Ticket priority updated');
});

// Update ticket category
const updateCategorySchema = z.object({
  categoryId: z.string().uuid().nullable().optional().or(z.literal('')),
});

router.patch('/:id/category', requirePermission('tickets', 'all', 'edit'), async (req: Request, res: Response) => {
  if (!req.user) { sendError(res, 'Not authenticated', 401); return; }
  const parsed = updateCategorySchema.safeParse(req.body);
  if (!parsed.success) {
    sendError(res, 'Invalid category ID', 400);
    return;
  }

  const categoryId = parsed.data.categoryId ? parsed.data.categoryId : null;
  const pool = getPool();
  await pool.request()
    .input('id', sql.UniqueIdentifier, req.params.id)
    .input('category_id', sql.UniqueIdentifier, categoryId)
    .query('UPDATE tickets SET category_id = @category_id, updated_at = GETUTCDATE() WHERE id = @id');

  let catName = 'General Support';
  if (categoryId) {
    const cRes = await pool.request()
      .input('cid', sql.UniqueIdentifier, categoryId)
      .query('SELECT name FROM ticket_categories WHERE id = @cid');
    catName = cRes.recordset[0]?.name || catName;
  }

  await pool.request()
    .input('ticket_id', sql.UniqueIdentifier, req.params.id)
    .input('activity_type', sql.NVarChar, 'CATEGORY_CHANGED')
    .input('description', sql.NVarChar, `Category changed to ${catName}`)
    .input('performed_by', sql.UniqueIdentifier, req.user.userId)
    .query('INSERT INTO ticket_activities (ticket_id, activity_type, description, performed_by) VALUES (@ticket_id, @activity_type, @description, @performed_by)');

  sendSuccess(res, null, 'Ticket category updated');
});

// Get ticket categories
router.get('/categories/all', async (req: Request, res: Response) => {
  const pool = getPool();
  const result = await pool.request().query('SELECT * FROM ticket_categories ORDER BY name');
  sendSuccess(res, result.recordset);
});

// Create ticket category
const categorySchema = z.object({
  name: z.string().min(1).max(100),
  description: z.string().max(500).optional(),
  defaultPriority: z.enum(['Low', 'Medium', 'High', 'Urgent', 'Critical']).default('Medium'),
});

router.post('/categories', requirePermission('tickets', 'categories', 'manage'), async (req: Request, res: Response) => {
  const parsed = categorySchema.safeParse(req.body);
  if (!parsed.success) {
    sendError(res, 'Validation failed', 400, parsed.error.flatten().fieldErrors as Record<string, string[]>);
    return;
  }
  const pool = getPool();
  const result = await pool.request()
    .input('name', sql.NVarChar, parsed.data.name)
    .input('description', sql.NVarChar, parsed.data.description ?? null)
    .input('default_priority', sql.NVarChar, parsed.data.defaultPriority)
    .query<{ id: string }>(`
      INSERT INTO ticket_categories (name, description, default_priority)
      OUTPUT INSERTED.id
      VALUES (@name, @description, @default_priority)
    `);
  sendSuccess(res, { id: result.recordset[0].id }, 'Category created', 201);
});

// Toggle category active
router.patch('/categories/:id/toggle', requirePermission('tickets', 'categories', 'manage'), async (req: Request, res: Response) => {
  const pool = getPool();
  await pool.request()
    .input('id', sql.UniqueIdentifier, req.params.id)
    .query('UPDATE ticket_categories SET is_active = ~is_active WHERE id = @id');
  sendSuccess(res, null, 'Category updated');
});

// Update SLA configuration
const updateSlaSchema = z.object({
  firstResponseHours: z.number().min(0.1),
  resolutionHours: z.number().min(0.5),
  workingHoursOnly: z.boolean().optional(),
  isActive: z.boolean().optional(),
});

router.put('/sla/:id', requirePermission('tickets', 'sla', 'manage'), async (req: Request, res: Response) => {
  const parsed = updateSlaSchema.safeParse(req.body);
  if (!parsed.success) {
    sendError(res, 'Validation failed', 400);
    return;
  }
  const pool = getPool();
  await pool.request()
    .input('id', sql.UniqueIdentifier, req.params.id)
    .input('first_response_hours', sql.Decimal(5, 2), parsed.data.firstResponseHours)
    .input('resolution_hours', sql.Decimal(5, 2), parsed.data.resolutionHours)
    .input('working_hours_only', sql.Bit, parsed.data.workingHoursOnly !== undefined ? (parsed.data.workingHoursOnly ? 1 : 0) : 1)
    .input('is_active', sql.Bit, parsed.data.isActive !== undefined ? (parsed.data.isActive ? 1 : 0) : 1)
    .query(`
      UPDATE sla_configurations
      SET first_response_hours = @first_response_hours,
          resolution_hours = @resolution_hours,
          working_hours_only = @working_hours_only,
          is_active = @is_active,
          updated_at = GETUTCDATE()
      WHERE id = @id
    `);
  sendSuccess(res, null, 'SLA policy updated');
});

// Dashboard stats for support
router.get('/stats/support', async (req: Request, res: Response) => {
  if (!req.user) { sendError(res, 'Not authenticated', 401); return; }
  try {
    const pool = getPool();
    const isAdmin = ['Super Admin', 'Admin'].includes(req.user.roleName);
    const isUuid = (v?: string | null) => !!v && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);

    const bind = () => {
      const r = pool.request();
      const clauses: string[] = ['1=1'];
      if (!isAdmin) {
        clauses.push('(t.assigned_to = @user_id OR t.created_by = @user_id)');
        r.input('user_id', sql.UniqueIdentifier, req.user!.userId);
      } else if (req.query.assignedTo && isUuid(String(req.query.assignedTo))) {
        clauses.push('t.assigned_to = @filter_assigned_to');
        r.input('filter_assigned_to', sql.UniqueIdentifier, String(req.query.assignedTo));
      }
      if (req.query.priority && req.query.priority !== 'all') {
        clauses.push('t.priority = @filter_priority');
        r.input('filter_priority', sql.NVarChar, String(req.query.priority));
      }
      if (req.query.status && req.query.status !== 'all') {
        clauses.push('t.status = @filter_status');
        r.input('filter_status', sql.NVarChar, String(req.query.status));
      }
      if (req.query.categoryId && isUuid(String(req.query.categoryId))) {
        clauses.push('t.category_id = @filter_category');
        r.input('filter_category', sql.UniqueIdentifier, String(req.query.categoryId));
      }
      if (req.query.dateFrom && req.query.allTime !== 'true') {
        const df = String(req.query.dateFrom);
        clauses.push('t.created_at >= @date_from');
        r.input('date_from', sql.DateTime2, df.includes('T') ? new Date(df) : new Date(`${df}T00:00:00.000+05:30`));
      }
      if (req.query.dateTo && req.query.allTime !== 'true') {
        const dt = String(req.query.dateTo);
        clauses.push('t.created_at <= @date_to');
        r.input('date_to', sql.DateTime2, dt.includes('T') ? new Date(dt) : new Date(`${dt}T23:59:59.999+05:30`));
      }
      return { r, whereSql: `WHERE ${clauses.join(' AND ')}` };
    };

    const q1 = bind();
    const q2 = bind();
    const q3 = bind();
    const q4 = bind();

    const [summaryRes, byPriorityRes, byCategoryRes, recentRes] = await Promise.all([
      q1.r.query<{
        total: number; open: number; in_progress: number; waiting: number; resolved: number; overdue: number;
        min_date: Date | null; max_date: Date | null;
      }>(`
        SELECT
          COUNT(1) as total,
          ISNULL(SUM(CASE WHEN t.status = 'Open' THEN 1 ELSE 0 END), 0) as [open],
          ISNULL(SUM(CASE WHEN t.status = 'In Progress' THEN 1 ELSE 0 END), 0) as in_progress,
          ISNULL(SUM(CASE WHEN t.status = 'Waiting for Customer' THEN 1 ELSE 0 END), 0) as waiting,
          ISNULL(SUM(CASE WHEN t.status IN ('Resolved', 'Closed') THEN 1 ELSE 0 END), 0) as resolved,
          ISNULL(SUM(CASE WHEN t.resolution_due_at < GETUTCDATE() AND t.status NOT IN ('Resolved', 'Closed') THEN 1 ELSE 0 END), 0) as overdue,
          MIN(t.created_at) as min_date,
          MAX(t.created_at) as max_date
        FROM tickets t ${q1.whereSql}
      `),
      q2.r.query<{ priority: string; count: number }>(`
        SELECT ISNULL(t.priority, 'Medium') as priority, COUNT(1) as count
        FROM tickets t ${q2.whereSql}
        GROUP BY ISNULL(t.priority, 'Medium')
        ORDER BY count DESC
      `),
      q3.r.query<{ category: string; count: number }>(`
        SELECT ISNULL(tc.name, 'Uncategorized') as category, COUNT(1) as count
        FROM tickets t
        LEFT JOIN ticket_categories tc ON t.category_id = tc.id
        ${q3.whereSql}
        GROUP BY ISNULL(tc.name, 'Uncategorized')
        ORDER BY count DESC
      `),
      q4.r.query(`
        SELECT TOP 8
          t.id, t.ticket_number, t.title, t.priority, t.status, t.created_at, t.resolution_due_at,
          COALESCE(
            NULLIF(LTRIM(RTRIM(CONCAT(cu.first_name, ' ', ISNULL(cu.last_name, '')))), ''),
            NULLIF(LTRIM(RTRIM(CONCAT(l.first_name, ' ', ISNULL(l.last_name, '')))), '')
          ) as customer_name,
          NULLIF(LTRIM(RTRIM(CONCAT(u.first_name, ' ', ISNULL(u.last_name, '')))), '') as assigned_to_name,
          tc.name as category_name
        FROM tickets t
        LEFT JOIN customers cu ON t.customer_id = cu.id
        LEFT JOIN leads l ON t.lead_id = l.id
        LEFT JOIN users u ON t.assigned_to = u.id
        LEFT JOIN ticket_categories tc ON t.category_id = tc.id
        ${q4.whereSql}
        ORDER BY
          CASE WHEN t.resolution_due_at < GETUTCDATE() AND t.status NOT IN ('Resolved','Closed') THEN 0 ELSE 1 END ASC,
          t.created_at DESC
      `),
    ]);

    const summary = summaryRes.recordset[0] ?? { total: 0, open: 0, in_progress: 0, waiting: 0, resolved: 0, overdue: 0, min_date: null, max_date: null };
    const slaCompliancePct = summary.total > 0 ? Math.round(((summary.total - summary.overdue) / summary.total) * 100) : 100;

    sendSuccess(res, {
      ...summary,
      dateRange: { minDate: summary.min_date, maxDate: summary.max_date },
      sla_compliance_pct: slaCompliancePct,
      byPriority: byPriorityRes.recordset || [],
      byCategory: byCategoryRes.recordset || [],
      recentTickets: recentRes.recordset || [],
    });
  } catch (err: any) {
    sendError(res, err.message, 500);
  }
});

export default router;

