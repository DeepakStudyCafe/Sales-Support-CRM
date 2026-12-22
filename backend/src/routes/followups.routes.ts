import { Router, Request, Response } from 'express';
import { getPool, sql } from '../config/database';
import { sendSuccess, sendError, sendPaginated } from '../utils/response';
import { requirePermission } from '../middleware/permission.middleware';
import { getPaginationParams } from '../utils/pagination';
import { notificationService } from '../services/notification.service';
import { leadRepository } from '../repositories/lead.repository';
import { invalidateLeadAnalyticsCache } from '../utils/leadAnalyticsCache';
import { parseDateFrom, parseDateTo } from '../utils/date';
import { z } from 'zod';

const router = Router();

const isUuid = (v?: unknown): v is string =>
  typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);

function getIstDayBounds(): { todayStart: Date; todayEnd: Date; now: Date } {
  const now = new Date();
  const istNowStr = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(now);
  const todayStart = new Date(`${istNowStr}T00:00:00.000+05:30`);
  const todayEnd = new Date(`${istNowStr}T23:59:59.999+05:30`);
  return { todayStart, todayEnd, now };
}

const createFollowUpSchema = z.object({
  type: z.string().optional().default('Task'),
  title: z.string().min(1, 'Title is required').max(200),
  description: z.string().optional().nullable(),
  scheduledAt: z.string().min(1, 'Scheduled date and time is required'),
  assignedTo: z.string().optional().nullable(),
  priority: z.enum(['Low', 'Medium', 'High', 'Urgent', 'Critical']).optional().default('Medium'),
  leadId: z.string().optional().nullable(),
  customerId: z.string().optional().nullable(),
  ticketId: z.string().optional().nullable(),
  callId: z.string().optional().nullable(),
});

const updateFollowUpSchema = createFollowUpSchema.partial().extend({
  status: z.string().min(1).max(100).optional(),
  remarks: z.string().optional().nullable(),
  leadStatus: z.string().min(1).max(100).optional().nullable(),
  followUpAt: z.string().optional().nullable(),
});

// List follow-ups (enriched with synced Lead Hub data & remark timeline)
router.get('/', requirePermission('followups', 'all', 'view'), async (req: Request, res: Response) => {
  if (!req.user) { sendError(res, 'Not authenticated', 401); return; }
  const { page, limit } = getPaginationParams(req.query);
  const offset = (page - 1) * limit;
  const pool = getPool();
  const isAdmin = ['Super Admin', 'Admin'].includes(req.user.roleName);

  const filterParam =
    (req.query.filter as string) ||
    (req.query.dueToday === 'true' ? 'today' : '') ||
    (req.query.upcoming === 'true' ? 'upcoming' : '') ||
    (req.query.overdue === 'true' ? 'overdue' : '');

  const { todayStart, todayEnd, now } = getIstDayBounds();
  const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
  const leadStatus = typeof req.query.leadStatus === 'string' && req.query.leadStatus !== 'all' ? req.query.leadStatus.trim() : '';
  const filterAssignedTo = isAdmin && isUuid(req.query.assignedTo) ? req.query.assignedTo : '';
  const sourceId = isUuid(req.query.sourceId || req.query.source) ? String(req.query.sourceId || req.query.source) : '';
  const dateFrom = typeof req.query.dateFrom === 'string' ? req.query.dateFrom.trim() : '';
  const dateTo = typeof req.query.dateTo === 'string' ? req.query.dateTo.trim() : '';
  const dateType = req.query.dateType === 'created_at' ? 'created_at' : 'last_remarks';

  const buildRequest = () => {
    const r = pool.request();
    const where: string[] = ['(l.id IS NULL OR l.deleted_at IS NULL)'];

    if (!isAdmin) {
      where.push('f.assigned_to = @user_id');
      r.input('user_id', sql.UniqueIdentifier, req.user!.userId);
    } else if (filterAssignedTo) {
      where.push('f.assigned_to = @filter_assigned_to');
      r.input('filter_assigned_to', sql.UniqueIdentifier, filterAssignedTo);
    }

    const notDoneExpr = "LOWER(ISNULL(NULLIF(LTRIM(RTRIM(f.status)), ''), 'pending')) NOT IN ('completed', 'cancelled')";

    if (filterParam === 'today') {
      where.push(`f.scheduled_at BETWEEN @today_start AND @today_end AND ${notDoneExpr}`);
      r.input('today_start', sql.DateTime2, todayStart);
      r.input('today_end', sql.DateTime2, todayEnd);
    } else if (filterParam === 'upcoming') {
      where.push(`f.scheduled_at > @now AND ${notDoneExpr}`);
      r.input('now', sql.DateTime2, now);
    } else if (filterParam === 'overdue') {
      where.push(`f.scheduled_at < @now AND ${notDoneExpr}`);
      r.input('now', sql.DateTime2, now);
    } else if (filterParam === 'completed') {
      where.push("(LOWER(ISNULL(LTRIM(RTRIM(f.status)), '')) = 'completed' OR f.completed_at IS NOT NULL)");
    }

    if (req.query.status && req.query.status !== 'all') {
      where.push('f.status = @status');
      r.input('status', sql.NVarChar, req.query.status as string);
    }
    if (req.query.priority && req.query.priority !== 'all') {
      where.push('f.priority = @priority');
      r.input('priority', sql.NVarChar, req.query.priority as string);
    }
    if (leadStatus) {
      where.push('l.status = @lead_status');
      r.input('lead_status', sql.NVarChar, leadStatus);
    }
    if (sourceId) {
      where.push('l.source_id = @source_id');
      r.input('source_id', sql.UniqueIdentifier, sourceId);
    }
    if (dateFrom) {
      if (dateType === 'created_at') {
        where.push('COALESCE(l.created_at, f.created_at) >= @date_from');
      } else {
        where.push('la_last.last_activity_at IS NOT NULL AND la_last.last_activity_at >= @date_from');
      }
      r.input('date_from', sql.DateTime2, parseDateFrom(dateFrom));
    }
    if (dateTo) {
      if (dateType === 'created_at') {
        where.push('COALESCE(l.created_at, f.created_at) <= @date_to');
      } else {
        where.push('la_last.last_activity_at IS NOT NULL AND la_last.last_activity_at <= @date_to');
      }
      r.input('date_to', sql.DateTime2, parseDateTo(dateTo));
    }
    if (search) {
      where.push(`(
        f.title LIKE @search OR
        l.first_name LIKE @search OR
        l.last_name LIKE @search OR
        l.phone LIKE @search OR
        l.email LIKE @search OR
        l.company LIKE @search OR
        cu.first_name LIKE @search OR
        cu.last_name LIKE @search OR
        cu.phone LIKE @search
      )`);
      r.input('search', sql.NVarChar, `%${search}%`);
    }

    return { r, whereClause: `WHERE ${where.join(' AND ')}` };
  };

  const countQ = buildRequest();
  const dataQ = buildRequest();

  const lastActivityApply = `
    OUTER APPLY (
      SELECT TOP 1 la.created_at as last_activity_at
      FROM lead_activities la
      WHERE la.lead_id = f.lead_id AND la.activity_type = 'NOTE'
      ORDER BY la.created_at DESC
    ) la_last
  `;

  const countResult = await countQ.r.query<{ total: number }>(`
    SELECT COUNT(1) as total
    FROM follow_ups f
    LEFT JOIN leads l ON f.lead_id = l.id
    LEFT JOIN customers cu ON f.customer_id = cu.id
    ${lastActivityApply}
    ${countQ.whereClause}
  `);

  dataQ.r.input('limit', sql.Int, limit);
  dataQ.r.input('offset', sql.Int, offset);

  const dataResult = await dataQ.r.query(`
    SELECT f.*,
      CONCAT(au.first_name, ' ', au.last_name) as assigned_to_name,
      CONCAT(cu_user.first_name, ' ', cu_user.last_name) as created_by_name,
      l.first_name,
      l.last_name,
      l.first_name + ISNULL(' ' + l.last_name, '') as lead_name,
      l.company,
      l.phone,
      l.email,
      l.status as lead_status,
      l.priority as lead_priority,
      l.notes,
      l.batch_name,
      l.source_id,
      ls.name as source_name,
      l.assigned_to as lead_assigned_to,
      l.created_at as lead_created_at,
      l.updated_at as lead_updated_at,
      cu.first_name + ISNULL(' ' + cu.last_name, '') as customer_name,
      cu.company as customer_company,
      cu.phone as customer_phone,
      cu.email as customer_email,
      la_last.last_activity_at
    FROM follow_ups f
    LEFT JOIN users au ON f.assigned_to = au.id
    LEFT JOIN users cu_user ON f.created_by = cu_user.id
    LEFT JOIN leads l ON f.lead_id = l.id
    LEFT JOIN lead_sources ls ON l.source_id = ls.id
    LEFT JOIN customers cu ON f.customer_id = cu.id
    ${lastActivityApply}
    ${dataQ.whereClause}
    ORDER BY f.scheduled_at ASC, f.created_at DESC
    OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY
  `);

  const rows = dataResult.recordset as Array<Record<string, any>>;
  const leadIds = Array.from(new Set(rows.map((row) => row.lead_id).filter(Boolean))) as string[];

  if (leadIds.length > 0) {
    const actReq = pool.request();
    const idPlaceholders = leadIds.map((lid, idx) => {
      actReq.input(`lid_${idx}`, sql.UniqueIdentifier, lid);
      return `@lid_${idx}`;
    });
    const actRes = await actReq.query<{
      id: string;
      lead_id: string;
      description: string;
      performed_by_name: string | null;
      created_at: Date;
    }>(`
      SELECT la.id, la.lead_id, la.description,
        NULLIF(LTRIM(RTRIM(CONCAT(u.first_name, ' ', ISNULL(u.last_name, '')))), '') as performed_by_name,
        la.created_at
      FROM lead_activities la
      LEFT JOIN users u ON la.performed_by = u.id
      WHERE la.activity_type = 'NOTE'
        AND la.lead_id IN (${idPlaceholders.join(', ')})
      ORDER BY la.created_at ASC
    `);

    const byLead = new Map<string, any[]>();
    for (const act of actRes.recordset) {
      const list = byLead.get(act.lead_id) || [];
      list.push({
        id: act.id,
        description: act.description,
        performed_by_name: act.performed_by_name || 'System',
        created_at: act.created_at,
      });
      byLead.set(act.lead_id, list);
    }

    for (const row of rows) {
      row.remark_timeline = row.lead_id ? byLead.get(row.lead_id) || [] : [];
    }
  }

  const total = countResult.recordset[0]?.total ?? 0;
  sendPaginated(res, rows, { page, limit, total, totalPages: Math.ceil(total / limit) });
});

// Create follow-up
router.post('/', requirePermission('followups', 'all', 'create'), async (req: Request, res: Response) => {
  if (!req.user) { sendError(res, 'Not authenticated', 401); return; }
  const parsed = createFollowUpSchema.safeParse(req.body);
  if (!parsed.success) {
    sendError(res, 'Validation failed', 400, parsed.error.flatten().fieldErrors as Record<string, string[]>);
    return;
  }

  const scheduledDate = new Date(parsed.data.scheduledAt);
  if (isNaN(scheduledDate.getTime())) {
    sendError(res, 'Invalid scheduled date and time format', 400);
    return;
  }

  const assignedTo = (parsed.data.assignedTo && parsed.data.assignedTo.trim().length > 10)
    ? parsed.data.assignedTo.trim()
    : req.user.userId;

  const sanitizeUuid = (val?: string | null) => (val && val.trim().length > 10 ? val.trim() : null);

  const pool = getPool();
  const leadId = sanitizeUuid(parsed.data.leadId);
  const result = await pool.request()
    .input('type', sql.NVarChar, parsed.data.type || 'Task')
    .input('title', sql.NVarChar, parsed.data.title)
    .input('description', sql.NVarChar, parsed.data.description ?? null)
    .input('scheduled_at', sql.DateTime2, scheduledDate)
    .input('assigned_to', sql.UniqueIdentifier, assignedTo)
    .input('priority', sql.NVarChar, parsed.data.priority || 'Medium')
    .input('lead_id', sql.UniqueIdentifier, leadId)
    .input('customer_id', sql.UniqueIdentifier, sanitizeUuid(parsed.data.customerId))
    .input('ticket_id', sql.UniqueIdentifier, sanitizeUuid(parsed.data.ticketId))
    .input('call_id', sql.UniqueIdentifier, sanitizeUuid(parsed.data.callId))
    .input('created_by', sql.UniqueIdentifier, req.user.userId)
    .query<{ id: string }>(`
      INSERT INTO follow_ups (type, title, description, scheduled_at, assigned_to, priority, lead_id, customer_id, ticket_id, call_id, created_by)
      OUTPUT INSERTED.id
      VALUES (@type, @title, @description, @scheduled_at, @assigned_to, @priority, @lead_id, @customer_id, @ticket_id, @call_id, @created_by)
    `);

  // Log activity on the linked lead when scheduled into follow-ups
  if (leadId) {
    try {
      const schedIst = new Intl.DateTimeFormat('en-IN', {
        timeZone: 'Asia/Kolkata',
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        hour12: true,
      }).format(scheduledDate);
      await leadRepository.addActivity({
        leadId,
        activityType: 'FOLLOW_UP',
        description: `Follow-up scheduled for ${schedIst}${parsed.data.description ? ` — ${parsed.data.description}` : ''}`,
        performedBy: req.user.userId,
        metadata: { followUpId: result.recordset[0].id, scheduledAt: scheduledDate.toISOString() },
      });
    } catch {}
  }

  // Notify assignee
  if (assignedTo !== req.user.userId) {
    try {
      await notificationService.create({
        userId: assignedTo,
        type: 'followup_assigned',
        title: 'New Task Assigned',
        body: `Task "${parsed.data.title}" scheduled for ${scheduledDate.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}`,
        data: { entityType: 'followup', entityId: result.recordset[0].id, url: `/follow-ups` },
      });
    } catch {}
  }

  sendSuccess(res, { id: result.recordset[0].id }, 'Follow-up created successfully', 201);
});

// Update follow-up (and sync linked Lead remarks, status, priority, assignee)
router.put('/:id', requirePermission('followups', 'all', 'edit'), async (req: Request, res: Response) => {
  if (!req.user) { sendError(res, 'Not authenticated', 401); return; }
  const parsed = updateFollowUpSchema.safeParse(req.body);
  if (!parsed.success) {
    sendError(res, 'Validation failed', 400, parsed.error.flatten().fieldErrors as Record<string, string[]>);
    return;
  }

  const pool = getPool();
  const existingRes = await pool.request()
    .input('id', sql.UniqueIdentifier, req.params.id)
    .query<{ id: string; lead_id: string | null; status: string; description: string | null; assigned_to: string | null; title: string }>(`
      SELECT id, lead_id, status, description, assigned_to, title FROM follow_ups WHERE id = @id
    `);
  const existing = existingRes.recordset[0];
  if (!existing) {
    sendError(res, 'Follow-up not found', 404);
    return;
  }

  const cleanRemarks = parsed.data.remarks ? parsed.data.remarks.trim() : '';
  const cleanLeadStatus = parsed.data.leadStatus ? parsed.data.leadStatus.trim() : '';

  const setClauses: string[] = ['updated_at = GETUTCDATE()'];
  const request = pool.request().input('id', sql.UniqueIdentifier, req.params.id);

  if (parsed.data.title) { setClauses.push('title = @title'); request.input('title', sql.NVarChar, parsed.data.title); }
  if (parsed.data.description !== undefined) {
    setClauses.push('description = @description');
    request.input('description', sql.NVarChar, parsed.data.description ?? null);
  } else if (cleanRemarks && !existing.lead_id) {
    const mergedDesc = existing.description ? `${existing.description}\n${cleanRemarks}` : cleanRemarks;
    setClauses.push('description = @description');
    request.input('description', sql.NVarChar, mergedDesc);
  }
  if (parsed.data.scheduledAt) {
    const newSched = new Date(parsed.data.scheduledAt);
    setClauses.push('scheduled_at = @scheduled_at');
    request.input('scheduled_at', sql.DateTime2, newSched);
    if (!parsed.data.status && existing.status === 'Overdue' && newSched.getTime() > Date.now()) {
      setClauses.push("status = 'Pending'");
    }
  }
  if (parsed.data.assignedTo && isUuid(parsed.data.assignedTo)) {
    setClauses.push('assigned_to = @assigned_to');
    request.input('assigned_to', sql.UniqueIdentifier, parsed.data.assignedTo);
  }
  if (parsed.data.priority) { setClauses.push('priority = @priority'); request.input('priority', sql.NVarChar, parsed.data.priority); }
  if (parsed.data.status) {
    setClauses.push('status = @status');
    request.input('status', sql.NVarChar, parsed.data.status);
    if (parsed.data.status === 'Completed' && existing.status !== 'Completed') {
      setClauses.push('completed_at = GETUTCDATE()', 'completed_by = @completed_by');
      request.input('completed_by', sql.UniqueIdentifier, req.user.userId);
    }
  }

  await request.query(`UPDATE follow_ups SET ${setClauses.join(', ')} WHERE id = @id`);

  // Sync remarks, leadStatus, priority, assignedTo, and next follow-up callback back to the linked lead
  if (existing.lead_id) {
    if (cleanRemarks || cleanLeadStatus) {
      await leadRepository.updateRemarks(existing.lead_id, cleanRemarks, cleanLeadStatus || undefined, req.user.userId);
    }

    const leadUpdateFields: string[] = [];
    const leadReq = pool.request().input('lead_id', sql.UniqueIdentifier, existing.lead_id);
    if (parsed.data.priority) {
      leadUpdateFields.push('priority = @priority');
      leadReq.input('priority', sql.NVarChar, parsed.data.priority);
    }
    if (parsed.data.assignedTo && isUuid(parsed.data.assignedTo)) {
      leadUpdateFields.push('assigned_to = @assigned_to');
      leadReq.input('assigned_to', sql.UniqueIdentifier, parsed.data.assignedTo);
    }
    if (leadUpdateFields.length > 0) {
      leadUpdateFields.push('updated_at = GETUTCDATE()');
      await leadReq.query(`UPDATE leads SET ${leadUpdateFields.join(', ')} WHERE id = @lead_id AND deleted_at IS NULL`);
    }

    if (parsed.data.followUpAt) {
      const rawNext = String(parsed.data.followUpAt).trim();
      const hasTz = /([Zz]|[+-]\d{2}:?\d{2})$/.test(rawNext);
      const parsedNext = new Date(hasTz ? rawNext : `${rawNext}:00+05:30`.replace(/:00:00\+05:30$/, ':00+05:30'));
      if (!Number.isNaN(parsedNext.getTime())) {
        try {
          await pool.request()
            .input('title', sql.NVarChar, existing.title || 'Follow-up Callback')
            .input('desc', sql.NVarChar, cleanRemarks || 'Scheduled follow-up callback')
            .input('sched', sql.DateTime2, parsedNext)
            .input('assigned', sql.UniqueIdentifier, (parsed.data.assignedTo && isUuid(parsed.data.assignedTo)) ? parsed.data.assignedTo : (existing.assigned_to || req.user.userId))
            .input('lead_id', sql.UniqueIdentifier, existing.lead_id)
            .input('created_by', sql.UniqueIdentifier, req.user.userId)
            .query(`
              INSERT INTO follow_ups (id, title, description, scheduled_at, assigned_to, lead_id, type, priority, status, created_by, created_at, updated_at)
              VALUES (NEWID(), @title, @desc, @sched, @assigned, @lead_id, 'Callback', 'Medium', 'Pending', @created_by, GETUTCDATE(), GETUTCDATE())
            `);
        } catch {}
      }
    }
  }

  sendSuccess(res, null, 'Follow-up updated and synced with lead');
});

// Complete follow-up
router.patch('/:id/complete', requirePermission('followups', 'all', 'edit'), async (req: Request, res: Response) => {
  if (!req.user) { sendError(res, 'Not authenticated', 401); return; }
  const pool = getPool();
  await pool.request()
    .input('id', sql.UniqueIdentifier, req.params.id)
    .input('completed_by', sql.UniqueIdentifier, req.user.userId)
    .query(`
      UPDATE follow_ups SET status = 'Completed', completed_at = GETUTCDATE(), completed_by = @completed_by, updated_at = GETUTCDATE()
      WHERE id = @id
    `);
  sendSuccess(res, null, 'Follow-up marked as completed');
});

// Remove lead from Tasks & Follow-ups Hub and return it to Leads Hub
router.post('/:id/move-to-leads', requirePermission('followups', 'all', 'edit'), async (req: Request, res: Response) => {
  if (!req.user) { sendError(res, 'Not authenticated', 401); return; }
  if (!isUuid(req.params.id)) {
    sendError(res, 'Invalid follow-up ID format', 400);
    return;
  }

  const pool = getPool();
  const isAdmin = ['Super Admin', 'Admin'].includes(req.user.roleName);
  const existingRes = await pool
    .request()
    .input('id', sql.UniqueIdentifier, req.params.id)
    .query<{ id: string; lead_id: string | null; assigned_to: string | null }>(`
      SELECT id, lead_id, assigned_to FROM follow_ups WHERE id = @id
    `);

  const existing = existingRes.recordset[0];
  if (!existing) {
    sendError(res, 'Follow-up record not found', 404);
    return;
  }
  if (!isAdmin && existing.assigned_to !== req.user.userId) {
    sendError(res, 'You do not have permission to move this follow-up', 403);
    return;
  }

  let removedCount = 0;
  if (existing.lead_id) {
    await pool
      .request()
      .input('lead_id', sql.UniqueIdentifier, existing.lead_id)
      .query('UPDATE leads SET deleted_at = NULL, updated_at = GETUTCDATE() WHERE id = @lead_id');

    const delReq = pool.request().input('lead_id', sql.UniqueIdentifier, existing.lead_id);
    let delSql = 'DELETE FROM follow_ups WHERE lead_id = @lead_id';
    if (!isAdmin) {
      delReq.input('user_id', sql.UniqueIdentifier, req.user.userId);
      delSql += ' AND assigned_to = @user_id';
    }
    const delRes = await delReq.query(delSql);
    removedCount = delRes.rowsAffected[0] ?? 0;

    try {
      await leadRepository.addActivity({
        leadId: existing.lead_id,
        activityType: 'FOLLOW_UP',
        description: 'Removed from Tasks & Follow-ups Hub and returned to Leads Hub',
        performedBy: req.user.userId,
        metadata: { followUpId: existing.id, action: 'move_to_leads' },
      });
    } catch {}
  } else {
    const delRes = await pool
      .request()
      .input('id', sql.UniqueIdentifier, existing.id)
      .query('DELETE FROM follow_ups WHERE id = @id');
    removedCount = delRes.rowsAffected[0] ?? 0;
  }

  try {
    await pool
      .request()
      .input('fid', sql.NVarChar, existing.id)
      .input('lid', sql.NVarChar, existing.lead_id || '')
      .query(`
        UPDATE notifications
        SET is_read = 1
        WHERE is_read = 0
          AND (
            data LIKE '%' + @fid + '%'
            OR (@lid <> '' AND data LIKE '%' + @lid + '%')
          )
      `);
  } catch {}

  await invalidateLeadAnalyticsCache();

  sendSuccess(
    res,
    { removedCount, leadId: existing.lead_id },
    'Lead removed from Tasks & Follow-ups Hub and available in Leads Hub'
  );
});

// Follow-up dashboard stats
router.get('/stats', async (req: Request, res: Response) => {
  if (!req.user) { sendError(res, 'Not authenticated', 401); return; }
  const pool = getPool();
  const isAdmin = ['Super Admin', 'Admin'].includes(req.user.roleName);
  const request = pool.request();
  const { todayStart, todayEnd, now } = getIstDayBounds();

  const whereClauses = ['(l.id IS NULL OR l.deleted_at IS NULL)'];
  if (!isAdmin) {
    whereClauses.push('f.assigned_to = @user_id');
    request.input('user_id', sql.UniqueIdentifier, req.user.userId);
  } else if (isUuid(req.query.assignedTo)) {
    whereClauses.push('f.assigned_to = @filter_assigned_to');
    request.input('filter_assigned_to', sql.UniqueIdentifier, req.query.assignedTo);
  }

  request.input('today_start', sql.DateTime2, todayStart);
  request.input('today_end', sql.DateTime2, todayEnd);
  request.input('now', sql.DateTime2, now);

  const notDoneCond = "LOWER(ISNULL(NULLIF(LTRIM(RTRIM(f.status)), ''), 'pending')) NOT IN ('completed', 'cancelled')";

  const result = await request.query<{ all_count: number; today: number; upcoming: number; overdue: number; completed: number }>(`
    SELECT
      COUNT(1) as all_count,
      ISNULL(SUM(CASE WHEN f.scheduled_at BETWEEN @today_start AND @today_end AND ${notDoneCond} THEN 1 ELSE 0 END), 0) as today,
      ISNULL(SUM(CASE WHEN f.scheduled_at > @now AND ${notDoneCond} THEN 1 ELSE 0 END), 0) as upcoming,
      ISNULL(SUM(CASE WHEN f.scheduled_at < @now AND ${notDoneCond} THEN 1 ELSE 0 END), 0) as overdue,
      ISNULL(SUM(CASE WHEN LOWER(ISNULL(LTRIM(RTRIM(f.status)), '')) = 'completed' OR f.completed_at IS NOT NULL THEN 1 ELSE 0 END), 0) as completed
    FROM follow_ups f
    LEFT JOIN leads l ON f.lead_id = l.id
    WHERE ${whereClauses.join(' AND ')}
  `);

  const row = result.recordset[0] || { all_count: 0, today: 0, upcoming: 0, overdue: 0, completed: 0 };
  sendSuccess(res, {
    all: Number(row.all_count || 0),
    today: Number(row.today || 0),
    upcoming: Number(row.upcoming || 0),
    overdue: Number(row.overdue || 0),
    completed: Number(row.completed || 0),
  });
});

export default router;

