import { Router, Request, Response } from 'express';
import { getPool, sql } from '../config/database';
import { sendSuccess, sendError } from '../utils/response';
import { requirePermission } from '../middleware/permission.middleware';
import { parseDateFrom, parseDateTo } from '../utils/date';
import logger from '../utils/logger';

const router = Router();

function bindDateUser(
  pool: ReturnType<typeof getPool>,
  dateFrom: Date,
  dateTo: Date,
  isAdmin: boolean,
  userId: string
) {
  const req = pool.request()
    .input('date_from', sql.DateTime2, dateFrom)
    .input('date_to', sql.DateTime2, dateTo);
  if (!isAdmin) req.input('user_id', sql.UniqueIdentifier, userId);
  return req;
}

// Reports - Lead reports
router.get('/leads', requirePermission('reports', 'leads', 'view'), async (req: Request, res: Response) => {
  if (!req.user) { sendError(res, 'Not authenticated', 401); return; }
  try {
    const pool = getPool();
    const isAdmin = ['Super Admin', 'Admin'].includes(req.user.roleName);
    const dateFrom = parseDateFrom(req.query.dateFrom, 30);
    const dateTo = parseDateTo(req.query.dateTo);
    const userFilter = !isAdmin ? 'AND l.assigned_to = @user_id' : '';
    const userFilterPlain = !isAdmin ? 'AND assigned_to = @user_id' : '';

    const summaryRes = await bindDateUser(pool, dateFrom, dateTo, isAdmin, req.user.userId).query<{
      total: number; converted: number; lost: number;
    }>(`
      SELECT
        COUNT(1) as total,
        ISNULL(SUM(CASE WHEN status = 'Converted' THEN 1 ELSE 0 END), 0) as converted,
        ISNULL(SUM(CASE WHEN status = 'Lost' THEN 1 ELSE 0 END), 0) as lost
      FROM leads
      WHERE deleted_at IS NULL AND created_at BETWEEN @date_from AND @date_to ${userFilterPlain}
    `);

    const statusReport = await bindDateUser(pool, dateFrom, dateTo, isAdmin, req.user.userId).query(`
      SELECT status, COUNT(1) as count
      FROM leads
      WHERE deleted_at IS NULL AND created_at BETWEEN @date_from AND @date_to ${userFilterPlain}
      GROUP BY status ORDER BY count DESC
    `);

    const sourceReport = await bindDateUser(pool, dateFrom, dateTo, isAdmin, req.user.userId).query(`
      SELECT ISNULL(ls.name, 'Unattributed') as source, COUNT(l.id) as count
      FROM leads l LEFT JOIN lead_sources ls ON l.source_id = ls.id
      WHERE l.deleted_at IS NULL AND l.created_at BETWEEN @date_from AND @date_to ${userFilter}
      GROUP BY ls.name ORDER BY count DESC
    `);

    const userReport = await bindDateUser(pool, dateFrom, dateTo, isAdmin, req.user.userId).query(`
      SELECT ISNULL(NULLIF(LTRIM(RTRIM(CONCAT(u.first_name, ' ', ISNULL(u.last_name, '')))), ''), 'Unassigned') as agent,
        COUNT(l.id) as total,
        ISNULL(SUM(CASE WHEN l.status = 'Converted' THEN 1 ELSE 0 END), 0) as converted,
        ISNULL(SUM(CASE WHEN l.status = 'Lost' THEN 1 ELSE 0 END), 0) as lost
      FROM leads l LEFT JOIN users u ON l.assigned_to = u.id
      WHERE l.deleted_at IS NULL AND l.created_at BETWEEN @date_from AND @date_to ${userFilter}
      GROUP BY u.first_name, u.last_name ORDER BY total DESC
    `);

    const s = summaryRes.recordset[0] ?? { total: 0, converted: 0, lost: 0 };
    const conversionRate = s.total > 0 ? Math.round((s.converted / s.total) * 1000) / 10 : 0;

    sendSuccess(res, {
      summary: { ...s, conversion_rate: conversionRate },
      byStatus: statusReport.recordset || [],
      bySource: sourceReport.recordset || [],
      byAgent: userReport.recordset || [],
    });
  } catch (err: any) {
    logger.error('Failed to generate lead reports', { error: err.message });
    sendError(res, 'Failed to generate lead reports: ' + err.message, 500);
  }
});

// Sales reports
router.get('/sales', requirePermission('reports', 'sales', 'view'), async (req: Request, res: Response) => {
  if (!req.user) { sendError(res, 'Not authenticated', 401); return; }
  try {
    const pool = getPool();
    const isAdmin = ['Super Admin', 'Admin'].includes(req.user.roleName);
    const dateFrom = parseDateFrom(req.query.dateFrom, 30);
    const dateTo = parseDateTo(req.query.dateTo);
    const userFilterPlain = !isAdmin ? 'AND assigned_to = @user_id' : '';
    const userFilterAlias = !isAdmin ? 'AND o.assigned_to = @user_id' : '';

    const summaryRes = await bindDateUser(pool, dateFrom, dateTo, isAdmin, req.user.userId).query<{
      total_deals: number;
      open_pipeline_value: number;
      total_pipeline_value: number;
      won_deals: number;
      won_value: number;
      lost_deals: number;
    }>(`
      SELECT
        COUNT(1) as total_deals,
        ISNULL(SUM(CASE WHEN stage NOT IN ('Closed Won', 'Closed Lost') THEN value ELSE 0 END), 0) as open_pipeline_value,
        ISNULL(SUM(ISNULL(value, 0)), 0) as total_pipeline_value,
        ISNULL(SUM(CASE WHEN stage = 'Closed Won' THEN 1 ELSE 0 END), 0) as won_deals,
        ISNULL(SUM(CASE WHEN stage = 'Closed Won' THEN value ELSE 0 END), 0) as won_value,
        ISNULL(SUM(CASE WHEN stage = 'Closed Lost' THEN 1 ELSE 0 END), 0) as lost_deals
      FROM opportunities
      WHERE created_at BETWEEN @date_from AND @date_to ${userFilterPlain}
    `);

    const topWonRes = await bindDateUser(pool, dateFrom, dateTo, isAdmin, req.user.userId).query<{
      title: string;
      value: number;
    }>(`
      SELECT TOP 1 title, ISNULL(value, 0) as value
      FROM opportunities
      WHERE stage = 'Closed Won' AND created_at BETWEEN @date_from AND @date_to ${userFilterPlain}
      ORDER BY value DESC
    `);

    const pipelineReport = await bindDateUser(pool, dateFrom, dateTo, isAdmin, req.user.userId).query(`
      SELECT stage, COUNT(1) as count, ISNULL(SUM(value), 0) as total_value
      FROM opportunities
      WHERE created_at BETWEEN @date_from AND @date_to ${userFilterPlain}
      GROUP BY stage ORDER BY count DESC
    `);

    const agentReport = await bindDateUser(pool, dateFrom, dateTo, isAdmin, req.user.userId).query(`
      SELECT
        ISNULL(NULLIF(LTRIM(RTRIM(CONCAT(u.first_name, ' ', ISNULL(u.last_name, '')))), ''), 'Unassigned') as agent,
        ISNULL(NULLIF(LTRIM(RTRIM(CONCAT(u.first_name, ' ', ISNULL(u.last_name, '')))), ''), 'Unassigned') as agent_name,
        COUNT(o.id) as opportunities,
        COUNT(o.id) as total_opportunities,
        ISNULL(SUM(CASE WHEN o.stage = 'Closed Won' THEN 1 ELSE 0 END), 0) as won,
        ISNULL(SUM(CASE WHEN o.stage = 'Closed Won' THEN 1 ELSE 0 END), 0) as won_deals,
        ISNULL(SUM(CASE WHEN o.stage = 'Closed Lost' THEN 1 ELSE 0 END), 0) as lost,
        ISNULL(SUM(CASE WHEN o.stage = 'Closed Won' THEN o.value ELSE 0 END), 0) as won_value
      FROM opportunities o LEFT JOIN users u ON o.assigned_to = u.id
      WHERE o.created_at BETWEEN @date_from AND @date_to ${userFilterAlias}
      GROUP BY u.first_name, u.last_name ORDER BY won_value DESC
    `);

    const s = summaryRes.recordset[0] ?? {
      total_deals: 0,
      open_pipeline_value: 0,
      total_pipeline_value: 0,
      won_deals: 0,
      won_value: 0,
      lost_deals: 0,
    };
    const topWon = topWonRes.recordset[0] ?? null;

    sendSuccess(res, {
      summary: {
        ...s,
        top_deal_title: topWon?.title ?? null,
        top_deal_value: topWon?.value ?? 0,
      },
      pipeline: pipelineReport.recordset || [],
      byAgent: agentReport.recordset || [],
    });
  } catch (err: any) {
    logger.error('Failed to generate sales reports', { error: err.message });
    sendError(res, 'Failed to generate sales reports: ' + err.message, 500);
  }
});

// Calling reports
router.get('/calling', requirePermission('reports', 'calling', 'view'), async (req: Request, res: Response) => {
  if (!req.user) { sendError(res, 'Not authenticated', 401); return; }
  try {
    const pool = getPool();
    const isAdmin = ['Super Admin', 'Admin'].includes(req.user.roleName);
    const dateFrom = parseDateFrom(req.query.dateFrom, 30);
    const dateTo = parseDateTo(req.query.dateTo);
    const userFilterPlain = !isAdmin ? 'AND assigned_to = @user_id' : '';
    const userFilterAlias = !isAdmin ? 'AND c.assigned_to = @user_id' : '';

    const summaryReport = await bindDateUser(pool, dateFrom, dateTo, isAdmin, req.user.userId).query<{
      total: number; answered: number; missed: number; avg_duration: number;
    }>(`
      SELECT
        COUNT(1) as total,
        ISNULL(SUM(CASE WHEN status IN ('answered','completed') THEN 1 ELSE 0 END), 0) as answered,
        ISNULL(SUM(CASE WHEN status = 'missed' THEN 1 ELSE 0 END), 0) as missed,
        ISNULL(AVG(CAST(duration as FLOAT)), 0) as avg_duration
      FROM calls WHERE initiated_at BETWEEN @date_from AND @date_to ${userFilterPlain}
    `);

    const agentReport = await bindDateUser(pool, dateFrom, dateTo, isAdmin, req.user.userId).query(`
      SELECT ISNULL(NULLIF(LTRIM(RTRIM(CONCAT(u.first_name, ' ', ISNULL(u.last_name, '')))), ''), 'Unassigned') as agent,
        COUNT(c.id) as total_calls,
        ISNULL(SUM(CASE WHEN c.status IN ('answered','completed') THEN 1 ELSE 0 END), 0) as answered,
        ISNULL(SUM(CASE WHEN c.status = 'missed' THEN 1 ELSE 0 END), 0) as missed,
        ISNULL(AVG(CAST(c.duration as FLOAT)), 0) as avg_duration
      FROM calls c LEFT JOIN users u ON c.assigned_to = u.id
      WHERE c.initiated_at BETWEEN @date_from AND @date_to ${userFilterAlias}
      GROUP BY u.first_name, u.last_name ORDER BY total_calls DESC
    `);

    const outcomeReport = await bindDateUser(pool, dateFrom, dateTo, isAdmin, req.user.userId).query(`
      SELECT ISNULL(outcome, 'Other') as outcome, COUNT(1) as count FROM calls
      WHERE outcome IS NOT NULL AND initiated_at BETWEEN @date_from AND @date_to ${userFilterPlain}
      GROUP BY outcome ORDER BY count DESC
    `);

    sendSuccess(res, {
      summary: summaryReport.recordset[0] ?? { total: 0, answered: 0, missed: 0, avg_duration: 0 },
      byAgent: agentReport.recordset || [],
      byOutcome: outcomeReport.recordset || [],
    });
  } catch (err: any) {
    logger.error('Failed to generate calling reports', { error: err.message });
    sendError(res, 'Failed to generate calling reports: ' + err.message, 500);
  }
});

// Support reports
router.get('/support', requirePermission('reports', 'support', 'view'), async (req: Request, res: Response) => {
  if (!req.user) { sendError(res, 'Not authenticated', 401); return; }
  try {
    const pool = getPool();
    const isAdmin = ['Super Admin', 'Admin'].includes(req.user.roleName);
    const dateFrom = parseDateFrom(req.query.dateFrom, 30);
    const dateTo = parseDateTo(req.query.dateTo);
    const userFilterPlain = !isAdmin ? 'AND (assigned_to = @user_id OR created_by = @user_id)' : '';
    const userFilterAlias = !isAdmin ? 'AND (t.assigned_to = @user_id OR t.created_by = @user_id)' : '';

    const summaryReport = await bindDateUser(pool, dateFrom, dateTo, isAdmin, req.user.userId).query<{
      total: number;
      open: number;
      resolved: number;
      closed: number;
      avg_resolution_hours: number;
      sla_tracked: number;
      sla_met: number;
      sla_breached: number;
    }>(`
      SELECT
        COUNT(1) as total,
        ISNULL(SUM(CASE WHEN status IN ('Open','In Progress','Waiting for Customer') THEN 1 ELSE 0 END), 0) as [open],
        ISNULL(SUM(CASE WHEN status = 'Resolved' THEN 1 ELSE 0 END), 0) as resolved,
        ISNULL(SUM(CASE WHEN status = 'Closed' THEN 1 ELSE 0 END), 0) as closed,
        ISNULL(AVG(CASE WHEN resolved_at IS NOT NULL THEN DATEDIFF(HOUR, created_at, resolved_at) ELSE NULL END), 0) as avg_resolution_hours,
        ISNULL(SUM(CASE WHEN resolution_due_at IS NOT NULL THEN 1 ELSE 0 END), 0) as sla_tracked,
        ISNULL(SUM(CASE
          WHEN resolution_due_at IS NOT NULL AND (
            (resolved_at IS NOT NULL AND resolved_at <= resolution_due_at)
            OR (resolved_at IS NULL AND status NOT IN ('Resolved','Closed') AND GETUTCDATE() <= resolution_due_at)
          ) THEN 1 ELSE 0 END), 0) as sla_met,
        ISNULL(SUM(CASE
          WHEN resolution_due_at IS NOT NULL AND (
            (resolved_at IS NOT NULL AND resolved_at > resolution_due_at)
            OR (resolved_at IS NULL AND status NOT IN ('Resolved','Closed') AND GETUTCDATE() > resolution_due_at)
          ) THEN 1 ELSE 0 END), 0) as sla_breached
      FROM tickets
      WHERE created_at BETWEEN @date_from AND @date_to ${userFilterPlain}
    `);

    const agentReport = await bindDateUser(pool, dateFrom, dateTo, isAdmin, req.user.userId).query(`
      SELECT ISNULL(NULLIF(LTRIM(RTRIM(CONCAT(u.first_name, ' ', ISNULL(u.last_name, '')))), ''), 'Unassigned') as agent,
        COUNT(t.id) as assigned,
        ISNULL(SUM(CASE WHEN t.status = 'Resolved' THEN 1 ELSE 0 END), 0) as resolved,
        ISNULL(AVG(CASE WHEN t.resolved_at IS NOT NULL THEN DATEDIFF(HOUR, t.created_at, t.resolved_at) ELSE NULL END), 0) as avg_resolution_hours
      FROM tickets t LEFT JOIN users u ON t.assigned_to = u.id
      WHERE t.created_at BETWEEN @date_from AND @date_to ${userFilterAlias}
      GROUP BY u.first_name, u.last_name ORDER BY assigned DESC
    `);

    const rawSummary = summaryReport.recordset[0] ?? {
      total: 0, open: 0, resolved: 0, closed: 0, avg_resolution_hours: 0,
      sla_tracked: 0, sla_met: 0, sla_breached: 0,
    };
    const slaComplianceRate = rawSummary.sla_tracked > 0
      ? Math.round((rawSummary.sla_met / rawSummary.sla_tracked) * 1000) / 10
      : null;

    sendSuccess(res, {
      summary: { ...rawSummary, sla_compliance_rate: slaComplianceRate },
      byAgent: agentReport.recordset || [],
    });
  } catch (err: any) {
    logger.error('Failed to generate support reports', { error: err.message });
    sendError(res, 'Failed to generate support reports: ' + err.message, 500);
  }
});

// Follow-ups reports (aggregated in SQL across all tasks)
router.get('/follow-ups', requirePermission('followups', 'all', 'view'), async (req: Request, res: Response) => {
  if (!req.user) { sendError(res, 'Not authenticated', 401); return; }
  try {
    const pool = getPool();
    const isAdmin = ['Super Admin', 'Admin'].includes(req.user.roleName);
    const dateFrom = parseDateFrom(req.query.dateFrom, 30);
    const dateTo = parseDateTo(req.query.dateTo);
    const userFilterPlain = !isAdmin ? 'AND assigned_to = @user_id' : '';
    const userFilterAlias = !isAdmin ? 'AND f.assigned_to = @user_id' : '';

    const summaryRes = await bindDateUser(pool, dateFrom, dateTo, isAdmin, req.user.userId).query<{
      total: number; completed: number; pending: number; overdue: number;
    }>(`
      SELECT
        COUNT(1) as total,
        ISNULL(SUM(CASE WHEN status = 'Completed' THEN 1 ELSE 0 END), 0) as completed,
        ISNULL(SUM(CASE WHEN status = 'Pending' THEN 1 ELSE 0 END), 0) as pending,
        ISNULL(SUM(CASE WHEN scheduled_at < GETUTCDATE() AND status IN ('Pending', 'In Progress') THEN 1 ELSE 0 END), 0) as overdue
      FROM follow_ups
      WHERE created_at BETWEEN @date_from AND @date_to ${userFilterPlain}
    `);

    const byPriorityRes = await bindDateUser(pool, dateFrom, dateTo, isAdmin, req.user.userId).query(`
      SELECT ISNULL(priority, 'Medium') as priority, COUNT(1) as count
      FROM follow_ups
      WHERE created_at BETWEEN @date_from AND @date_to ${userFilterPlain}
      GROUP BY priority ORDER BY count DESC
    `);

    const byTypeRes = await bindDateUser(pool, dateFrom, dateTo, isAdmin, req.user.userId).query(`
      SELECT ISNULL(type, 'Task') as type, COUNT(1) as count
      FROM follow_ups
      WHERE created_at BETWEEN @date_from AND @date_to ${userFilterPlain}
      GROUP BY type ORDER BY count DESC
    `);

    const byAgentRes = await bindDateUser(pool, dateFrom, dateTo, isAdmin, req.user.userId).query(`
      SELECT
        ISNULL(NULLIF(LTRIM(RTRIM(CONCAT(u.first_name, ' ', ISNULL(u.last_name, '')))), ''), 'Unassigned') as agent,
        COUNT(f.id) as total,
        ISNULL(SUM(CASE WHEN f.status = 'Completed' THEN 1 ELSE 0 END), 0) as completed,
        ISNULL(SUM(CASE WHEN f.scheduled_at < GETUTCDATE() AND f.status IN ('Pending', 'In Progress') THEN 1 ELSE 0 END), 0) as overdue
      FROM follow_ups f LEFT JOIN users u ON f.assigned_to = u.id
      WHERE f.created_at BETWEEN @date_from AND @date_to ${userFilterAlias}
      GROUP BY u.first_name, u.last_name ORDER BY total DESC
    `);

    sendSuccess(res, {
      summary: summaryRes.recordset[0] ?? { total: 0, completed: 0, pending: 0, overdue: 0 },
      byPriority: byPriorityRes.recordset || [],
      byType: byTypeRes.recordset || [],
      byAgent: byAgentRes.recordset || [],
    });
  } catch (err: any) {
    logger.error('Failed to generate follow-up reports', { error: err.message });
    sendError(res, 'Failed to generate follow-up reports: ' + err.message, 500);
  }
});

// Employee performance
router.get('/performance', requirePermission('reports', 'performance', 'view'), async (req: Request, res: Response) => {
  if (!req.user) { sendError(res, 'Not authenticated', 401); return; }
  try {
    const pool = getPool();
    const isAdmin = ['Super Admin', 'Admin'].includes(req.user.roleName);
    const dateFrom = parseDateFrom(req.query.dateFrom, 30);
    const dateTo = parseDateTo(req.query.dateTo);

    const request = pool.request()
      .input('date_from', sql.DateTime2, dateFrom)
      .input('date_to', sql.DateTime2, dateTo);
    if (!isAdmin) request.input('user_id', sql.UniqueIdentifier, req.user.userId);

    const result = await request.query(`
      SELECT
        CONCAT(u.first_name, ' ', u.last_name) as employee_name,
        r.name as role,
        (SELECT COUNT(1) FROM leads WHERE assigned_to = u.id AND created_at BETWEEN @date_from AND @date_to AND deleted_at IS NULL) as leads_assigned,
        (SELECT COUNT(1) FROM leads WHERE assigned_to = u.id AND status = 'Converted' AND created_at BETWEEN @date_from AND @date_to AND deleted_at IS NULL) as leads_converted,
        (SELECT COUNT(1) FROM calls WHERE assigned_to = u.id AND initiated_at BETWEEN @date_from AND @date_to) as calls_made,
        (SELECT COUNT(1) FROM tickets WHERE assigned_to = u.id AND status = 'Resolved' AND created_at BETWEEN @date_from AND @date_to) as tickets_resolved,
        (SELECT COUNT(1) FROM follow_ups WHERE assigned_to = u.id AND status = 'Completed' AND created_at BETWEEN @date_from AND @date_to) as tasks_completed
      FROM users u
      JOIN roles r ON u.role_id = r.id
      WHERE u.is_active = 1 AND u.deleted_at IS NULL AND r.name != 'Super Admin'
      ${!isAdmin ? 'AND u.id = @user_id' : ''}
      ORDER BY employee_name ASC
    `);

    sendSuccess(res, result.recordset || []);
  } catch (err: any) {
    logger.error('Failed to generate performance reports', { error: err.message });
    sendError(res, 'Failed to generate performance reports: ' + err.message, 500);
  }
});

export default router;
