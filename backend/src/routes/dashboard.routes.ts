import { Router, Request, Response } from 'express';
import { getPool, sql } from '../config/database';
import { sendSuccess, sendError } from '../utils/response';
import { requirePermission } from '../middleware/permission.middleware';
import { getCallsColumnSupport } from '../config/ivrSchema';
import { leadRepository } from '../repositories/lead.repository';

const router = Router();

const isUuid = (v?: unknown): v is string =>
  typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);

function parseIstDateRange(query: Request['query']): {
  useDateRange: boolean;
  dateFrom?: Date;
  dateTo?: Date;
} {
  if (query.allTime === 'true' || query.period === 'all') {
    return { useDateRange: false };
  }
  const rawFrom = typeof query.dateFrom === 'string' ? query.dateFrom.trim() : '';
  const rawTo = typeof query.dateTo === 'string' ? query.dateTo.trim() : '';
  if (!rawFrom && !rawTo) {
    return { useDateRange: false };
  }

  let dateFrom: Date | undefined;
  let dateTo: Date | undefined;

  if (rawFrom) {
    const parsed = rawFrom.includes('T') ? new Date(rawFrom) : new Date(`${rawFrom}T00:00:00.000+05:30`);
    if (!Number.isNaN(parsed.getTime())) dateFrom = parsed;
  }
  if (rawTo) {
    const parsed = rawTo.includes('T') ? new Date(rawTo) : new Date(`${rawTo}T23:59:59.999+05:30`);
    if (!Number.isNaN(parsed.getTime())) dateTo = parsed;
  }

  return {
    useDateRange: Boolean(dateFrom || dateTo),
    dateFrom,
    dateTo,
  };
}

function buildCallUserScopeSql(cols: Awaited<ReturnType<typeof getCallsColumnSupport>>, alias = 'c'): string {
  const p = alias ? `${alias}.` : '';
  return cols.dialed_agents_json
    ? `AND (${p}assigned_to = @user_id OR EXISTS (SELECT 1 FROM users u_me WHERE u_me.id = @user_id AND ((u_me.ivr_extension IS NOT NULL AND (${p}caller_number = u_me.ivr_extension OR ${p}dialed_agents_json LIKE '%' + u_me.ivr_extension + '%')) OR (u_me.first_name IS NOT NULL AND ${p}dialed_agents_json LIKE '%' + u_me.first_name + '%'))))`
    : `AND ${p}assigned_to = @user_id`;
}

function formatTrendLabel(isoDate: Date | string): string {
  const d = new Date(isoDate);
  if (Number.isNaN(d.getTime())) return String(isoDate);
  return new Intl.DateTimeFormat('en-IN', {
    day: '2-digit',
    month: 'short',
    timeZone: 'Asia/Kolkata',
  }).format(d);
}

async function safeScalarQuery<T>(pool: ReturnType<typeof getPool>, sqlText: string, fallback: T): Promise<T> {
  try {
    const r = await pool.request().query<T>(sqlText);
    return r.recordset[0] ?? fallback;
  } catch {
    return fallback;
  }
}

// =========================================================================
// 1. OVERVIEW DASHBOARD (/api/v1/dashboard/overview)
// =========================================================================
router.get('/overview', requirePermission('dashboard', 'overview', 'view'), async (req: Request, res: Response) => {
  if (!req.user) { sendError(res, 'Not authenticated', 401); return; }
  try {
    const pool = getPool();
    const cols = await getCallsColumnSupport();
    const isAdmin = ['Super Admin', 'Admin'].includes(req.user.roleName);
    const { useDateRange, dateFrom, dateTo } = parseIstDateRange(req.query);

    const filterAssignedTo = isAdmin && isUuid(req.query.assignedTo) ? req.query.assignedTo : null;
    const filterSourceId = isUuid(req.query.sourceId) ? req.query.sourceId : null;
    const filterLeadStatus = typeof req.query.leadStatus === 'string' && req.query.leadStatus !== 'all' ? req.query.leadStatus.trim() : null;
    const filterCallDirection =
      typeof req.query.callDirection === 'string' && ['inbound', 'outbound'].includes(req.query.callDirection)
        ? req.query.callDirection
        : null;
    const filterTicketPriority =
      typeof req.query.ticketPriority === 'string' && req.query.ticketPriority !== 'all'
        ? req.query.ticketPriority.trim()
        : null;

    const effectiveUserId = !isAdmin ? req.user.userId : filterAssignedTo;

    const bindBase = () => {
      const r = pool.request();
      if (dateFrom) r.input('date_from', sql.DateTime2, dateFrom);
      if (dateTo) r.input('date_to', sql.DateTime2, dateTo);
      if (effectiveUserId) r.input('user_id', sql.UniqueIdentifier, effectiveUserId);
      if (filterSourceId) r.input('source_id', sql.UniqueIdentifier, filterSourceId);
      if (filterLeadStatus) r.input('lead_status', sql.NVarChar, filterLeadStatus);
      if (filterCallDirection) r.input('call_direction', sql.NVarChar, filterCallDirection);
      if (filterTicketPriority) r.input('ticket_priority', sql.NVarChar, filterTicketPriority);
      return r;
    };

    // Lead clauses
    const leadClauses: string[] = ['l.deleted_at IS NULL'];
    if (dateFrom) leadClauses.push('l.created_at >= @date_from');
    if (dateTo) leadClauses.push('l.created_at <= @date_to');
    if (effectiveUserId) leadClauses.push('l.assigned_to = @user_id');
    if (filterSourceId) leadClauses.push('l.source_id = @source_id');
    if (filterLeadStatus) leadClauses.push('l.status = @lead_status');
    const leadWhere = `WHERE ${leadClauses.join(' AND ')}`;

    // Call clauses
    const callClauses: string[] = ['1=1'];
    if (dateFrom) callClauses.push('c.initiated_at >= @date_from');
    if (dateTo) callClauses.push('c.initiated_at <= @date_to');
    if (filterCallDirection) callClauses.push('c.direction = @call_direction');
    let callUserSql = '';
    if (effectiveUserId) {
      callUserSql = buildCallUserScopeSql(cols, 'c');
    }
    const callWhere = `WHERE ${callClauses.join(' AND ')} ${callUserSql}`;

    // Customer clauses
    const custClauses: string[] = ['deleted_at IS NULL', 'is_active = 1'];
    if (dateFrom) custClauses.push('created_at >= @date_from');
    if (dateTo) custClauses.push('created_at <= @date_to');
    if (effectiveUserId) custClauses.push('assigned_to = @user_id');
    const custWhere = `WHERE ${custClauses.join(' AND ')}`;

    // Follow-up clauses (date filter applies to scheduled_at when specified)
    const fuClauses: string[] = ['1=1'];
    if (dateFrom) fuClauses.push('scheduled_at >= @date_from');
    if (dateTo) fuClauses.push('scheduled_at <= @date_to');
    if (effectiveUserId) fuClauses.push('assigned_to = @user_id');
    const fuWhere = `WHERE ${fuClauses.join(' AND ')}`;

    // Ticket clauses
    const ticketClauses: string[] = ['1=1'];
    if (dateFrom) ticketClauses.push('created_at >= @date_from');
    if (dateTo) ticketClauses.push('created_at <= @date_to');
    if (effectiveUserId) ticketClauses.push('(assigned_to = @user_id OR created_by = @user_id)');
    if (filterTicketPriority) ticketClauses.push('priority = @ticket_priority');
    const ticketWhere = `WHERE ${ticketClauses.join(' AND ')}`;

    // Opportunities clauses
    const oppClauses: string[] = ['1=1'];
    if (dateFrom) oppClauses.push('created_at >= @date_from');
    if (dateTo) oppClauses.push('created_at <= @date_to');
    if (effectiveUserId) oppClauses.push('assigned_to = @user_id');
    const oppWhere = `WHERE ${oppClauses.join(' AND ')}`;

    const [
      leadsResult,
      leadStatusResult,
      leadSourceResult,
      callsResult,
      customersResult,
      fuResult,
      ticketsResult,
      oppsResult,
      leadTrendResult,
      callTrendResult,
    ] = await Promise.all([
      bindBase().query<{
        total_leads: number;
        new_leads: number;
        active_leads: number;
        not_connected_leads: number;
        not_interested_leads: number;
        converted_leads: number;
        lost_leads: number;
        min_date: Date | null;
        max_date: Date | null;
      }>(`
        SELECT
          COUNT(1) as total_leads,
          ISNULL(SUM(CASE WHEN l.status = 'New' THEN 1 ELSE 0 END), 0) as new_leads,
          ISNULL(SUM(CASE WHEN l.status IN ('Assigned','Contacted','Interested','Follow-up','Trial','Qualified','Proposal','Negotiation') THEN 1 ELSE 0 END), 0) as active_leads,
          ISNULL(SUM(CASE WHEN l.status = 'Not connected' THEN 1 ELSE 0 END), 0) as not_connected_leads,
          ISNULL(SUM(CASE WHEN l.status = 'Not interested' THEN 1 ELSE 0 END), 0) as not_interested_leads,
          ISNULL(SUM(CASE WHEN l.status IN ('Converted','Won') THEN 1 ELSE 0 END), 0) as converted_leads,
          ISNULL(SUM(CASE WHEN l.status = 'Lost' THEN 1 ELSE 0 END), 0) as lost_leads,
          MIN(l.created_at) as min_date,
          MAX(l.created_at) as max_date
        FROM leads l ${leadWhere}
      `),
      bindBase().query<{ status: string; count: number }>(`
        SELECT ISNULL(NULLIF(LTRIM(RTRIM(l.status)), ''), 'New') as status, COUNT(1) as count
        FROM leads l ${leadWhere}
        GROUP BY ISNULL(NULLIF(LTRIM(RTRIM(l.status)), ''), 'New')
        ORDER BY count DESC
      `),
      bindBase().query<{ source: string; count: number }>(`
        SELECT ISNULL(ls.name, 'Direct / Unspecified') as source, COUNT(1) as count
        FROM leads l
        LEFT JOIN lead_sources ls ON l.source_id = ls.id
        ${leadWhere}
        GROUP BY ISNULL(ls.name, 'Direct / Unspecified')
        ORDER BY count DESC
      `),
      bindBase().query<{
        total_calls: number;
        answered_calls: number;
        missed_calls: number;
        managed_by_ivr: number;
        inbound_calls: number;
        outbound_calls: number;
        avg_talk_duration: number;
        min_date: Date | null;
        max_date: Date | null;
      }>(`
        SELECT
          COUNT(1) as total_calls,
          ISNULL(SUM(CASE WHEN LOWER(ISNULL(c.status, '')) IN ('answered','completed') THEN 1 ELSE 0 END), 0) as answered_calls,
          ISNULL(SUM(CASE WHEN LOWER(ISNULL(c.status, '')) IN ('missed','no-answer','no_answer','no answer','unanswered','busy','cancelled','canceled') THEN 1 ELSE 0 END), 0) as missed_calls,
          ISNULL(SUM(CASE WHEN LOWER(ISNULL(c.status, '')) IN ('managedbyivr','managed_by_ivr') THEN 1 ELSE 0 END), 0) as managed_by_ivr,
          ISNULL(SUM(CASE WHEN LOWER(ISNULL(c.direction, '')) = 'inbound' THEN 1 ELSE 0 END), 0) as inbound_calls,
          ISNULL(SUM(CASE WHEN LOWER(ISNULL(c.direction, '')) = 'outbound' THEN 1 ELSE 0 END), 0) as outbound_calls,
          ISNULL(AVG(CASE WHEN LOWER(ISNULL(c.status, '')) IN ('answered','completed') AND ISNULL(c.duration, 0) > 0 THEN CAST(c.duration AS FLOAT) END), 0) as avg_talk_duration,
          MIN(c.initiated_at) as min_date,
          MAX(c.initiated_at) as max_date
        FROM calls c ${callWhere}
      `),
      bindBase().query<{ total: number; min_date: Date | null; max_date: Date | null }>(`
        SELECT COUNT(1) as total, MIN(created_at) as min_date, MAX(created_at) as max_date FROM customers ${custWhere}
      `),
      bindBase().query<{
        total: number;
        today_due: number;
        overdue: number;
        completed: number;
        pending: number;
        min_date: Date | null;
        max_date: Date | null;
      }>(`
        SELECT
          COUNT(1) as total,
          ISNULL(SUM(CASE
            WHEN CAST(scheduled_at AT TIME ZONE 'UTC' AT TIME ZONE 'India Standard Time' AS DATE) = CAST(GETUTCDATE() AT TIME ZONE 'UTC' AT TIME ZONE 'India Standard Time' AS DATE)
              AND status NOT IN ('Completed', 'Cancelled')
            THEN 1 ELSE 0 END), 0) as today_due,
          ISNULL(SUM(CASE
            WHEN (status = 'Overdue' OR (scheduled_at < GETUTCDATE() AND status IN ('Pending', 'In Progress')))
            THEN 1 ELSE 0 END), 0) as overdue,
          ISNULL(SUM(CASE WHEN status = 'Completed' THEN 1 ELSE 0 END), 0) as completed,
          ISNULL(SUM(CASE WHEN status IN ('Pending', 'In Progress') THEN 1 ELSE 0 END), 0) as pending,
          MIN(scheduled_at) as min_date,
          MAX(scheduled_at) as max_date
        FROM follow_ups ${fuWhere}
      `),
      bindBase().query<{
        total: number;
        open: number;
        in_progress: number;
        waiting: number;
        resolved: number;
        overdue: number;
        min_date: Date | null;
        max_date: Date | null;
      }>(`
        SELECT
          COUNT(1) as total,
          ISNULL(SUM(CASE WHEN status IN ('Open', 'In Progress', 'Waiting for Customer') THEN 1 ELSE 0 END), 0) as [open],
          ISNULL(SUM(CASE WHEN status = 'In Progress' THEN 1 ELSE 0 END), 0) as in_progress,
          ISNULL(SUM(CASE WHEN status = 'Waiting for Customer' THEN 1 ELSE 0 END), 0) as waiting,
          ISNULL(SUM(CASE WHEN status IN ('Resolved', 'Closed') THEN 1 ELSE 0 END), 0) as resolved,
          ISNULL(SUM(CASE WHEN resolution_due_at < GETUTCDATE() AND status NOT IN ('Resolved', 'Closed') THEN 1 ELSE 0 END), 0) as overdue,
          MIN(created_at) as min_date,
          MAX(created_at) as max_date
        FROM tickets ${ticketWhere}
      `),
      bindBase().query<{
        total_deals: number;
        open_value: number;
        won_deals: number;
        won_value: number;
      }>(`
        SELECT
          COUNT(1) as total_deals,
          ISNULL(SUM(CASE WHEN stage NOT IN ('Closed Won', 'Closed Lost') THEN ISNULL(value, 0) ELSE 0 END), 0) as open_value,
          ISNULL(SUM(CASE WHEN stage = 'Closed Won' THEN 1 ELSE 0 END), 0) as won_deals,
          ISNULL(SUM(CASE WHEN stage = 'Closed Won' THEN ISNULL(value, 0) ELSE 0 END), 0) as won_value
        FROM opportunities ${oppWhere}
      `),
      bindBase().query<{ iso_date: Date; count: number }>(`
        SELECT
          CAST(l.created_at AT TIME ZONE 'UTC' AT TIME ZONE 'India Standard Time' AS DATE) as iso_date,
          COUNT(1) as count
        FROM leads l
        ${leadWhere}
        GROUP BY CAST(l.created_at AT TIME ZONE 'UTC' AT TIME ZONE 'India Standard Time' AS DATE)
        ORDER BY iso_date ASC
      `),
      bindBase().query<{ iso_date: Date; answered: number; missed: number; total: number }>(`
        SELECT TOP 30
          CAST(c.initiated_at AT TIME ZONE 'UTC' AT TIME ZONE 'India Standard Time' AS DATE) as iso_date,
          COUNT(1) as total,
          ISNULL(SUM(CASE WHEN LOWER(ISNULL(c.status, '')) IN ('answered','completed') THEN 1 ELSE 0 END), 0) as answered,
          ISNULL(SUM(CASE WHEN LOWER(ISNULL(c.status, '')) IN ('missed','no-answer','no_answer','no answer','unanswered','busy','cancelled','canceled') THEN 1 ELSE 0 END), 0) as missed
        FROM calls c
        ${callWhere}
        GROUP BY CAST(c.initiated_at AT TIME ZONE 'UTC' AT TIME ZONE 'India Standard Time' AS DATE)
        ORDER BY iso_date DESC
      `),
    ]);

    const leadTrend = (leadTrendResult.recordset || []).map((row) => ({
      date: formatTrendLabel(row.iso_date),
      count: row.count,
    }));

    const callTrend = [...(callTrendResult.recordset || [])]
      .reverse()
      .map((row) => ({
        date: formatTrendLabel(row.iso_date),
        total: row.total,
        answered: row.answered,
        missed: row.missed,
      }));

    const leadRow = leadsResult.recordset[0];
    const callRow = callsResult.recordset[0];
    const custRow = customersResult.recordset[0];
    const fuRow = fuResult.recordset[0];
    const ticketRow = ticketsResult.recordset[0];

    const pickMinDate = (...dates: Array<Date | null | undefined>) => {
      const valid = dates.filter((d): d is Date => !!d && !Number.isNaN(new Date(d).getTime())).map((d) => new Date(d));
      if (valid.length === 0) return null;
      return new Date(Math.min(...valid.map((d) => d.getTime())));
    };
    const pickMaxDate = (...dates: Array<Date | null | undefined>) => {
      const valid = dates.filter((d): d is Date => !!d && !Number.isNaN(new Date(d).getTime())).map((d) => new Date(d));
      if (valid.length === 0) return null;
      return new Date(Math.max(...valid.map((d) => d.getTime())));
    };

    sendSuccess(res, {
      dateRangeActive: useDateRange,
      moduleRanges: {
        leads: { minDate: leadRow?.min_date ?? null, maxDate: leadRow?.max_date ?? null },
        calls: { minDate: callRow?.min_date ?? null, maxDate: callRow?.max_date ?? null },
        tickets: { minDate: ticketRow?.min_date ?? null, maxDate: ticketRow?.max_date ?? null },
        followUps: {
          minDate: pickMinDate(fuRow?.min_date, custRow?.min_date),
          maxDate: pickMaxDate(fuRow?.max_date, custRow?.max_date),
        },
        customers: { minDate: custRow?.min_date ?? null, maxDate: custRow?.max_date ?? null },
      },
      leads: leadRow ?? {},
      leadStatusBreakdown: leadStatusResult.recordset ?? [],
      leadSourceBreakdown: leadSourceResult.recordset ?? [],
      calls: callRow ?? {},
      customers: custRow?.total ?? 0,
      followUps: fuRow ?? {},
      tickets: ticketRow ?? {},
      opportunities: oppsResult.recordset[0] ?? { total_deals: 0, open_value: 0, won_deals: 0, won_value: 0 },
      leadTrend,
      callTrend,
    });
  } catch (error) {
    sendError(res, (error as Error).message, 500);
  }
});

// =========================================================================
// 2. SALES DASHBOARD (/api/v1/dashboard/sales)
// =========================================================================
router.get('/sales', requirePermission('dashboard', 'overview', 'view'), async (req: Request, res: Response) => {
  if (!req.user) { sendError(res, 'Not authenticated', 401); return; }
  try {
    const pool = getPool();
    const isAdmin = ['Super Admin', 'Admin'].includes(req.user.roleName);
    const { dateFrom, dateTo } = parseIstDateRange(req.query);

    const filterAssignedTo = isAdmin && isUuid(req.query.assignedTo) ? req.query.assignedTo : undefined;
    const filterSourceId = isUuid(req.query.sourceId) ? req.query.sourceId : undefined;
    const filterStatus = typeof req.query.status === 'string' && req.query.status !== 'all' ? req.query.status.trim() : undefined;
    const filterPriority = typeof req.query.priority === 'string' && req.query.priority !== 'all' ? req.query.priority.trim() : undefined;

    const effectiveUserId = !isAdmin ? req.user.userId : filterAssignedTo;

    const bind = () => {
      const r = pool.request();
      if (dateFrom) r.input('date_from', sql.DateTime2, dateFrom);
      if (dateTo) r.input('date_to', sql.DateTime2, dateTo);
      if (effectiveUserId) r.input('user_id', sql.UniqueIdentifier, effectiveUserId);
      if (filterSourceId) r.input('source_id', sql.UniqueIdentifier, filterSourceId);
      if (filterStatus) r.input('lead_status', sql.NVarChar, filterStatus);
      if (filterPriority) r.input('lead_priority', sql.NVarChar, filterPriority);
      return r;
    };

    const leadClauses: string[] = ['l.deleted_at IS NULL'];
    if (dateFrom) leadClauses.push('l.created_at >= @date_from');
    if (dateTo) leadClauses.push('l.created_at <= @date_to');
    if (effectiveUserId) leadClauses.push('l.assigned_to = @user_id');
    if (filterSourceId) leadClauses.push('l.source_id = @source_id');
    if (filterStatus) leadClauses.push('l.status = @lead_status');
    if (filterPriority) leadClauses.push('l.priority = @lead_priority');
    const leadWhere = `WHERE ${leadClauses.join(' AND ')}`;

    const oppClauses: string[] = ['1=1'];
    if (dateFrom) oppClauses.push('created_at >= @date_from');
    if (dateTo) oppClauses.push('created_at <= @date_to');
    if (effectiveUserId) oppClauses.push('assigned_to = @user_id');
    const oppWhere = `WHERE ${oppClauses.join(' AND ')}`;

    const fuClauses: string[] = ['1=1'];
    if (dateFrom) fuClauses.push('scheduled_at >= @date_from');
    if (dateTo) fuClauses.push('scheduled_at <= @date_to');
    if (effectiveUserId) fuClauses.push('assigned_to = @user_id');
    const fuWhere = `WHERE ${fuClauses.join(' AND ')}`;

    const [
      leadStats,
      bySourceRes,
      oppSummaryRes,
      oppStageRes,
      fuRes,
      trendRes,
      recentLeadsRes,
    ] = await Promise.all([
      leadRepository.getDashboardStats({
        userId: req.user.userId,
        isAdmin,
        dateFrom,
        dateTo,
        assignedTo: filterAssignedTo,
        sourceId: filterSourceId,
        status: filterStatus,
        priority: filterPriority,
      }),
      bind().query<{ source: string; count: number }>(`
        SELECT ISNULL(ls.name, 'Direct / Unspecified') as source, COUNT(1) as count
        FROM leads l
        LEFT JOIN lead_sources ls ON l.source_id = ls.id
        ${leadWhere}
        GROUP BY ISNULL(ls.name, 'Direct / Unspecified')
        ORDER BY count DESC
      `),
      bind().query<{
        total_deals: number;
        open_deals: number;
        open_value: number;
        won_deals: number;
        won_value: number;
        lost_deals: number;
      }>(`
        SELECT
          COUNT(1) as total_deals,
          ISNULL(SUM(CASE WHEN stage NOT IN ('Closed Won', 'Closed Lost') THEN 1 ELSE 0 END), 0) as open_deals,
          ISNULL(SUM(CASE WHEN stage NOT IN ('Closed Won', 'Closed Lost') THEN ISNULL(value, 0) ELSE 0 END), 0) as open_value,
          ISNULL(SUM(CASE WHEN stage = 'Closed Won' THEN 1 ELSE 0 END), 0) as won_deals,
          ISNULL(SUM(CASE WHEN stage = 'Closed Won' THEN ISNULL(value, 0) ELSE 0 END), 0) as won_value,
          ISNULL(SUM(CASE WHEN stage = 'Closed Lost' THEN 1 ELSE 0 END), 0) as lost_deals
        FROM opportunities ${oppWhere}
      `),
      bind().query<{ stage: string; count: number; total_value: number }>(`
        SELECT ISNULL(stage, 'Discovery') as stage, COUNT(1) as count, ISNULL(SUM(value), 0) as total_value
        FROM opportunities ${oppWhere}
        GROUP BY ISNULL(stage, 'Discovery')
        ORDER BY total_value DESC
      `),
      bind().query<{
        total: number;
        today_due: number;
        overdue: number;
        completed: number;
        pending: number;
      }>(`
        SELECT
          COUNT(1) as total,
          ISNULL(SUM(CASE
            WHEN CAST(scheduled_at AT TIME ZONE 'UTC' AT TIME ZONE 'India Standard Time' AS DATE) = CAST(GETUTCDATE() AT TIME ZONE 'UTC' AT TIME ZONE 'India Standard Time' AS DATE)
              AND status NOT IN ('Completed', 'Cancelled')
            THEN 1 ELSE 0 END), 0) as today_due,
          ISNULL(SUM(CASE
            WHEN (status = 'Overdue' OR (scheduled_at < GETUTCDATE() AND status IN ('Pending', 'In Progress')))
            THEN 1 ELSE 0 END), 0) as overdue,
          ISNULL(SUM(CASE WHEN status = 'Completed' THEN 1 ELSE 0 END), 0) as completed,
          ISNULL(SUM(CASE WHEN status IN ('Pending', 'In Progress') THEN 1 ELSE 0 END), 0) as pending
        FROM follow_ups ${fuWhere}
      `),
      bind().query<{ iso_date: Date; count: number }>(`
        SELECT
          CAST(l.created_at AT TIME ZONE 'UTC' AT TIME ZONE 'India Standard Time' AS DATE) as iso_date,
          COUNT(1) as count
        FROM leads l ${leadWhere}
        GROUP BY CAST(l.created_at AT TIME ZONE 'UTC' AT TIME ZONE 'India Standard Time' AS DATE)
        ORDER BY iso_date ASC
      `),
      bind().query(`
        SELECT TOP 8
          l.id, l.first_name, l.last_name, l.phone, l.company, l.status, l.priority, l.created_at, l.updated_at,
          ISNULL(ls.name, 'Direct') as source_name,
          NULLIF(LTRIM(RTRIM(CONCAT(u.first_name, ' ', ISNULL(u.last_name, '')))), '') as assigned_to_name,
          (SELECT TOP 1 a.created_at FROM lead_activities a WHERE a.lead_id = l.id AND a.activity_type IN ('Note', 'Remark') ORDER BY a.created_at DESC) as last_remark_at
        FROM leads l
        LEFT JOIN lead_sources ls ON l.source_id = ls.id
        LEFT JOIN users u ON l.assigned_to = u.id
        ${leadWhere}
        ORDER BY l.updated_at DESC, l.created_at DESC
      `),
    ]);

    sendSuccess(res, {
      leads: {
        ...leadStats,
        bySource: bySourceRes.recordset || [],
      },
      opportunities: {
        ...(oppSummaryRes.recordset[0] ?? {
          total_deals: 0,
          open_deals: 0,
          open_value: 0,
          won_deals: 0,
          won_value: 0,
          lost_deals: 0,
        }),
        byStage: oppStageRes.recordset || [],
      },
      followUps: fuRes.recordset[0] ?? { total: 0, today_due: 0, overdue: 0, completed: 0, pending: 0 },
      trend: (trendRes.recordset || []).map((r) => ({ date: formatTrendLabel(r.iso_date), count: r.count })),
      recentLeads: recentLeadsRes.recordset || [],
    });
  } catch (err: any) {
    sendError(res, err.message, 500);
  }
});

// =========================================================================
// 3. CALLING DASHBOARD (/api/v1/dashboard/calling)
// =========================================================================
router.get('/calling', requirePermission('dashboard', 'overview', 'view'), async (req: Request, res: Response) => {
  if (!req.user) { sendError(res, 'Not authenticated', 401); return; }
  try {
    const pool = getPool();
    const cols = await getCallsColumnSupport();
    const isAdmin = ['Super Admin', 'Admin'].includes(req.user.roleName);
    const { dateFrom, dateTo } = parseIstDateRange(req.query);

    const filterDid = typeof req.query.did === 'string' && req.query.did !== 'all' ? req.query.did.trim() : null;
    const filterDirection =
      typeof req.query.direction === 'string' && ['inbound', 'outbound'].includes(req.query.direction)
        ? req.query.direction
        : null;
    const filterStatus = typeof req.query.status === 'string' && req.query.status !== 'all' ? req.query.status.toLowerCase().trim() : null;
    const filterAgentId = isAdmin && isUuid(req.query.agentId) ? req.query.agentId : null;
    const effectiveUserId = !isAdmin ? req.user.userId : filterAgentId;

    const bind = () => {
      const r = pool.request();
      if (dateFrom) r.input('date_from', sql.DateTime2, dateFrom);
      if (dateTo) r.input('date_to', sql.DateTime2, dateTo);
      if (effectiveUserId) r.input('user_id', sql.UniqueIdentifier, effectiveUserId);
      if (filterDid) r.input('did', sql.NVarChar, filterDid);
      if (filterDirection) r.input('direction', sql.NVarChar, filterDirection);
      return r;
    };

    const clauses: string[] = ['1=1'];
    if (dateFrom) clauses.push('c.initiated_at >= @date_from');
    if (dateTo) clauses.push('c.initiated_at <= @date_to');
    if (filterDid && cols.did_number) clauses.push('c.did_number = @did');
    if (filterDirection) clauses.push('c.direction = @direction');
    if (filterStatus === 'answered') {
      clauses.push("LOWER(ISNULL(c.status, '')) IN ('answered','completed')");
    } else if (filterStatus === 'missed') {
      clauses.push("LOWER(ISNULL(c.status, '')) IN ('missed','no-answer','no_answer','no answer','unanswered','busy','cancelled','canceled')");
    } else if (filterStatus === 'managedbyivr') {
      clauses.push("LOWER(ISNULL(c.status, '')) IN ('managedbyivr','managed_by_ivr')");
    }
    const userFilterAlias = effectiveUserId ? buildCallUserScopeSql(cols, 'c') : '';
    const whereSql = `WHERE ${clauses.join(' AND ')} ${userFilterAlias}`;

    const [
      summaryRes,
      categoryRes,
      outcomeRes,
      flowRes,
      tagRes,
      trendRes,
      didsRes,
      accountSummary,
      clickConnect,
    ] = await Promise.all([
      bind().query<{
        total: number;
        answered: number;
        missed: number;
        managed_by_ivr: number;
        failed: number;
        inbound: number;
        outbound: number;
        click2call: number;
        avg_duration: number;
        total_duration_sec: number;
        min_date: Date | null;
        max_date: Date | null;
      }>(`
        SELECT
          COUNT(1) as total,
          ISNULL(SUM(CASE WHEN LOWER(ISNULL(c.status, '')) IN ('answered','completed') THEN 1 ELSE 0 END), 0) as answered,
          ISNULL(SUM(CASE WHEN LOWER(ISNULL(c.status, '')) IN ('missed','no-answer','no_answer','no answer','unanswered','busy','cancelled','canceled') THEN 1 ELSE 0 END), 0) as missed,
          ISNULL(SUM(CASE WHEN LOWER(ISNULL(c.status, '')) IN ('managedbyivr','managed_by_ivr') THEN 1 ELSE 0 END), 0) as managed_by_ivr,
          ISNULL(SUM(CASE WHEN LOWER(ISNULL(c.status, '')) = 'failed' THEN 1 ELSE 0 END), 0) as failed,
          ISNULL(SUM(CASE WHEN LOWER(ISNULL(c.direction, '')) = 'inbound' THEN 1 ELSE 0 END), 0) as inbound,
          ISNULL(SUM(CASE WHEN LOWER(ISNULL(c.direction, '')) = 'outbound' THEN 1 ELSE 0 END), 0) as outbound,
          ${cols.call_type ? "ISNULL(SUM(CASE WHEN c.call_type IN ('Click2Call', 'CTC', 'click_to_call') THEN 1 ELSE 0 END), 0)" : '0'} as click2call,
          ISNULL(AVG(CASE WHEN LOWER(ISNULL(c.status, '')) IN ('answered','completed') AND ISNULL(c.duration, 0) > 0 THEN CAST(c.duration as FLOAT) END), 0) as avg_duration,
          ISNULL(SUM(CASE WHEN LOWER(ISNULL(c.status, '')) IN ('answered','completed') THEN ISNULL(c.duration, 0) ELSE 0 END), 0) as total_duration_sec,
          MIN(c.initiated_at) as min_date,
          MAX(c.initiated_at) as max_date
        FROM calls c ${whereSql}
      `),
      bind().query<{
        in_total: number; in_answered: number; in_missed: number; in_ivr: number; in_seconds: number;
        out_total: number; out_answered: number; out_missed: number; out_failed: number; out_seconds: number;
        c2c_total: number; c2c_answered: number; c2c_missed: number; c2c_seconds: number;
        dialer_total: number; dialer_answered: number; dialer_missed: number; dialer_seconds: number;
      }>(`
        SELECT
          ISNULL(SUM(CASE WHEN c.direction = 'inbound' THEN 1 ELSE 0 END), 0) as in_total,
          ISNULL(SUM(CASE WHEN c.direction = 'inbound' AND LOWER(ISNULL(c.status, '')) IN ('answered','completed') THEN 1 ELSE 0 END), 0) as in_answered,
          ISNULL(SUM(CASE WHEN c.direction = 'inbound' AND LOWER(ISNULL(c.status, '')) IN ('missed','no-answer','no_answer','unanswered','busy') THEN 1 ELSE 0 END), 0) as in_missed,
          ISNULL(SUM(CASE WHEN c.direction = 'inbound' AND LOWER(ISNULL(c.status, '')) LIKE '%ivr%' THEN 1 ELSE 0 END), 0) as in_ivr,
          ISNULL(SUM(CASE WHEN c.direction = 'inbound' AND LOWER(ISNULL(c.status, '')) IN ('answered','completed') THEN ISNULL(c.duration, 0) ELSE 0 END), 0) as in_seconds,

          ISNULL(SUM(CASE WHEN c.direction = 'outbound' ${cols.call_type ? "AND ISNULL(c.call_type, 'outgoing') NOT IN ('Click2Call','CTC','click_to_call','Dialer')" : ''} THEN 1 ELSE 0 END), 0) as out_total,
          ISNULL(SUM(CASE WHEN c.direction = 'outbound' ${cols.call_type ? "AND ISNULL(c.call_type, 'outgoing') NOT IN ('Click2Call','CTC','click_to_call','Dialer')" : ''} AND LOWER(ISNULL(c.status, '')) IN ('answered','completed') THEN 1 ELSE 0 END), 0) as out_answered,
          ISNULL(SUM(CASE WHEN c.direction = 'outbound' ${cols.call_type ? "AND ISNULL(c.call_type, 'outgoing') NOT IN ('Click2Call','CTC','click_to_call','Dialer')" : ''} AND LOWER(ISNULL(c.status, '')) IN ('missed','no-answer','no_answer','unanswered','busy') THEN 1 ELSE 0 END), 0) as out_missed,
          ISNULL(SUM(CASE WHEN c.direction = 'outbound' ${cols.call_type ? "AND ISNULL(c.call_type, 'outgoing') NOT IN ('Click2Call','CTC','click_to_call','Dialer')" : ''} AND LOWER(ISNULL(c.status, '')) = 'failed' THEN 1 ELSE 0 END), 0) as out_failed,
          ISNULL(SUM(CASE WHEN c.direction = 'outbound' ${cols.call_type ? "AND ISNULL(c.call_type, 'outgoing') NOT IN ('Click2Call','CTC','click_to_call','Dialer')" : ''} AND LOWER(ISNULL(c.status, '')) IN ('answered','completed') THEN ISNULL(c.duration, 0) ELSE 0 END), 0) as out_seconds,

          ${cols.call_type ? "ISNULL(SUM(CASE WHEN c.call_type IN ('Click2Call', 'CTC', 'click_to_call') THEN 1 ELSE 0 END), 0)" : '0'} as c2c_total,
          ${cols.call_type ? "ISNULL(SUM(CASE WHEN c.call_type IN ('Click2Call', 'CTC', 'click_to_call') AND LOWER(ISNULL(c.status, '')) IN ('answered','completed') THEN 1 ELSE 0 END), 0)" : '0'} as c2c_answered,
          ${cols.call_type ? "ISNULL(SUM(CASE WHEN c.call_type IN ('Click2Call', 'CTC', 'click_to_call') AND LOWER(ISNULL(c.status, '')) IN ('missed','failed') THEN 1 ELSE 0 END), 0)" : '0'} as c2c_missed,
          ${cols.call_type ? "ISNULL(SUM(CASE WHEN c.call_type IN ('Click2Call', 'CTC', 'click_to_call') AND LOWER(ISNULL(c.status, '')) IN ('answered','completed') THEN ISNULL(c.duration, 0) ELSE 0 END), 0)" : '0'} as c2c_seconds,

          ${cols.call_type ? "ISNULL(SUM(CASE WHEN c.call_type = 'Dialer' THEN 1 ELSE 0 END), 0)" : '0'} as dialer_total,
          ${cols.call_type ? "ISNULL(SUM(CASE WHEN c.call_type = 'Dialer' AND LOWER(ISNULL(c.status, '')) IN ('answered','completed') THEN 1 ELSE 0 END), 0)" : '0'} as dialer_answered,
          ${cols.call_type ? "ISNULL(SUM(CASE WHEN c.call_type = 'Dialer' AND LOWER(ISNULL(c.status, '')) = 'missed' THEN 1 ELSE 0 END), 0)" : '0'} as dialer_missed,
          ${cols.call_type ? "ISNULL(SUM(CASE WHEN c.call_type = 'Dialer' AND LOWER(ISNULL(c.status, '')) IN ('answered','completed') THEN ISNULL(c.duration, 0) ELSE 0 END), 0)" : '0'} as dialer_seconds
        FROM calls c ${whereSql}
      `),
      bind().query<{ outcome: string; count: number }>(`
        SELECT LTRIM(RTRIM(c.outcome)) as outcome, COUNT(1) as count
        FROM calls c
        ${whereSql}
          AND c.outcome IS NOT NULL AND LTRIM(RTRIM(c.outcome)) <> ''
        GROUP BY LTRIM(RTRIM(c.outcome))
        ORDER BY count DESC
      `),
      cols.call_flow_name
        ? bind().query<{ flow_name: string; total: number; answered: number; missed: number; ivr_managed: number }>(`
            SELECT
              ISNULL(NULLIF(LTRIM(RTRIM(c.call_flow_name)), ''), 'Direct / Unassigned') as flow_name,
              COUNT(1) as total,
              ISNULL(SUM(CASE WHEN LOWER(ISNULL(c.status, '')) IN ('answered','completed') THEN 1 ELSE 0 END), 0) as answered,
              ISNULL(SUM(CASE WHEN LOWER(ISNULL(c.status, '')) IN ('missed','no-answer','no_answer','unanswered','busy') THEN 1 ELSE 0 END), 0) as missed,
              ISNULL(SUM(CASE WHEN LOWER(ISNULL(c.status, '')) LIKE '%ivr%' THEN 1 ELSE 0 END), 0) as ivr_managed
            FROM calls c ${whereSql}
            GROUP BY ISNULL(NULLIF(LTRIM(RTRIM(c.call_flow_name)), ''), 'Direct / Unassigned')
            ORDER BY total DESC
          `)
        : Promise.resolve({ recordset: [] }),
      cols.call_tag
        ? bind().query<{ tag: string; total: number; answered: number; missed: number }>(`
            SELECT
              ISNULL(NULLIF(LTRIM(RTRIM(c.call_tag)), ''), 'Untagged') as tag,
              COUNT(1) as total,
              ISNULL(SUM(CASE WHEN LOWER(ISNULL(c.status, '')) IN ('answered','completed') THEN 1 ELSE 0 END), 0) as answered,
              ISNULL(SUM(CASE WHEN LOWER(ISNULL(c.status, '')) IN ('missed','no-answer','no_answer','unanswered','busy') THEN 1 ELSE 0 END), 0) as missed
            FROM calls c ${whereSql}
            GROUP BY ISNULL(NULLIF(LTRIM(RTRIM(c.call_tag)), ''), 'Untagged')
            ORDER BY total DESC
          `)
        : Promise.resolve({ recordset: [] }),
      bind().query<{ iso_date: Date; total: number; answered: number; missed: number; ivr: number }>(`
        SELECT TOP 30
          CAST(c.initiated_at AT TIME ZONE 'UTC' AT TIME ZONE 'India Standard Time' AS DATE) as iso_date,
          COUNT(1) as total,
          ISNULL(SUM(CASE WHEN LOWER(ISNULL(c.status, '')) IN ('answered','completed') THEN 1 ELSE 0 END), 0) as answered,
          ISNULL(SUM(CASE WHEN LOWER(ISNULL(c.status, '')) IN ('missed','no-answer','no_answer','unanswered','busy') THEN 1 ELSE 0 END), 0) as missed,
          ISNULL(SUM(CASE WHEN LOWER(ISNULL(c.status, '')) IN ('managedbyivr','managed_by_ivr') THEN 1 ELSE 0 END), 0) as ivr
        FROM calls c ${whereSql}
        GROUP BY CAST(c.initiated_at AT TIME ZONE 'UTC' AT TIME ZONE 'India Standard Time' AS DATE)
        ORDER BY iso_date DESC
      `),
      cols.did_number
        ? pool.request().query<{ did_number: string }>(`
            SELECT DISTINCT LTRIM(RTRIM(did_number)) as did_number
            FROM calls
            WHERE did_number IS NOT NULL AND LTRIM(RTRIM(did_number)) <> ''
            ORDER BY did_number ASC
          `)
        : Promise.resolve({ recordset: [] }),
      safeScalarQuery(pool, `
        SELECT
          (SELECT COUNT(1) FROM ivr_dids WHERE is_active = 1) as totalDids,
          (SELECT COUNT(1) FROM ivr_call_flows WHERE is_active = 1) as totalFlows,
          (SELECT COUNT(1) FROM ivr_departments WHERE is_active = 1) as totalDepartments,
          (SELECT COUNT(1) FROM ivr_call_queues WHERE is_active = 1) as totalQueues,
          (SELECT COUNT(1) FROM ivr_blocked_numbers WHERE is_active = 1) as blockedNumbers
      `, { totalDids: 0, totalFlows: 0, totalDepartments: 0, totalQueues: 0, blockedNumbers: 0 }),
      safeScalarQuery(pool, `
        SELECT
          COUNT(1) as total,
          ISNULL(SUM(CASE WHEN mode = 'single' THEN 1 ELSE 0 END), 0) as single,
          ISNULL(SUM(CASE WHEN mode = 'persistent' THEN 1 ELSE 0 END), 0) as persistent
        FROM ivr_click_connect_logs
      `, { total: 0, single: 0, persistent: 0 }),
    ]);

    const raw = categoryRes.recordset[0] || {
      in_total: 0, in_answered: 0, in_missed: 0, in_ivr: 0, in_seconds: 0,
      out_total: 0, out_answered: 0, out_missed: 0, out_failed: 0, out_seconds: 0,
      c2c_total: 0, c2c_answered: 0, c2c_missed: 0, c2c_seconds: 0,
      dialer_total: 0, dialer_answered: 0, dialer_missed: 0, dialer_seconds: 0,
    };

    const categories = {
      incoming: {
        total: Number(raw.in_total || 0),
        answered: Number(raw.in_answered || 0),
        missed: Number(raw.in_missed || 0),
        ivrManaged: Number(raw.in_ivr || 0),
        totalSeconds: Number(raw.in_seconds || 0),
        avgDuration: raw.in_answered > 0 ? Number(raw.in_seconds || 0) / raw.in_answered : 0,
      },
      outgoing: {
        total: Number(raw.out_total || 0),
        answered: Number(raw.out_answered || 0),
        missed: Number(raw.out_missed || 0),
        failed: Number(raw.out_failed || 0),
        totalSeconds: Number(raw.out_seconds || 0),
        avgDuration: raw.out_answered > 0 ? Number(raw.out_seconds || 0) / raw.out_answered : 0,
      },
      click2call: {
        total: Number(raw.c2c_total || 0),
        answered: Number(raw.c2c_answered || 0),
        missed: Number(raw.c2c_missed || 0),
        totalSeconds: Number(raw.c2c_seconds || 0),
        avgDuration: raw.c2c_answered > 0 ? Number(raw.c2c_seconds || 0) / raw.c2c_answered : 0,
      },
      dialer: {
        total: Number(raw.dialer_total || 0),
        answered: Number(raw.dialer_answered || 0),
        missed: Number(raw.dialer_missed || 0),
        totalSeconds: Number(raw.dialer_seconds || 0),
        avgDuration: raw.dialer_answered > 0 ? Number(raw.dialer_seconds || 0) / raw.dialer_answered : 0,
      },
    };

    const sumRow = summaryRes.recordset[0];
    sendSuccess(res, {
      dateRange: { minDate: sumRow?.min_date ?? null, maxDate: sumRow?.max_date ?? null },
      summary: sumRow ?? {
        total: 0, answered: 0, missed: 0, managed_by_ivr: 0, failed: 0,
        inbound: 0, outbound: 0, click2call: 0, avg_duration: 0, total_duration_sec: 0,
      },
      categories,
      clickConnect,
      accountSummary,
      byOutcome: outcomeRes.recordset || [],
      byFlow: flowRes.recordset || [],
      byTag: tagRes.recordset || [],
      dailyTrend: [...(trendRes.recordset || [])].reverse().map((r) => ({
        date: formatTrendLabel(r.iso_date),
        total: r.total,
        answered: r.answered,
        missed: r.missed,
        ivr: r.ivr,
      })),
      dids: (didsRes.recordset || []).map((d) => d.did_number),
    });
  } catch (err: any) {
    sendError(res, err.message, 500);
  }
});

export default router;
