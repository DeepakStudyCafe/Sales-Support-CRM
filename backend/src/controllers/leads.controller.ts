import { Request, Response } from 'express';
import { z } from 'zod';
import { leadService } from '../services/lead.service';
import { leadRepository } from '../repositories/lead.repository';
import { sendSuccess, sendError, sendPaginated } from '../utils/response';
import { getPaginationParams } from '../utils/pagination';
import { getPool, sql } from '../config/database';
import { parseDateFrom, parseDateTo } from '../utils/date';
import { getLeadAnalyticsCached, invalidateLeadAnalyticsCache } from '../utils/leadAnalyticsCache';

const createLeadSchema = z.object({
  first_name: z.string().min(1, 'First name required').max(100),
  last_name: z.string().max(100).optional(),
  email: z.string().email().optional().or(z.literal('')),
  phone: z.string().min(10, 'Valid phone number required').max(20),
  alt_phone: z.string().optional(),
  company: z.string().max(200).optional(),
  source_id: z.string().uuid().optional(),
  status: z.string().min(1).max(100).optional(),
  priority: z.enum(['Low', 'Medium', 'High', 'Urgent', 'Critical']).optional(),
  pipeline_stage: z.string().optional(),
  assigned_to: z.string().uuid().optional(),
  notes: z.string().optional(),
  city: z.string().optional(),
  state: z.string().optional(),
  country: z.string().optional(),
  skipDuplicateCheck: z.boolean().optional(),
});

const assignLeadSchema = z.object({
  assignedTo: z.string().uuid('Valid user ID required'),
  reason: z.string().optional(),
});

const bulkAssignSchema = z.object({
  leadIds: z.array(z.string().uuid()).min(1).max(100),
  assignedTo: z.string().uuid(),
});

const convertLeadSchema = z.object({
  address: z.string().optional(),
  city: z.string().optional(),
  state: z.string().optional(),
  country: z.string().optional(),
  pincode: z.string().optional(),
});

const lostLeadSchema = z.object({
  lostReason: z.string().min(1, 'Please provide a reason'),
});

export const normalizeLeadPayload = (rawBody: unknown): Record<string, unknown> => {
  const body = rawBody && typeof rawBody === 'object' ? { ...(rawBody as Record<string, unknown>) } : {};
  const aliases: Array<[string, string]> = [
    ['assignedTo', 'assigned_to'],
    ['firstName', 'first_name'],
    ['lastName', 'last_name'],
    ['altPhone', 'alt_phone'],
    ['sourceId', 'source_id'],
    ['pipelineStage', 'pipeline_stage'],
  ];
  for (const [camel, snake] of aliases) {
    if (body[camel] !== undefined && body[snake] === undefined) {
      body[snake] = body[camel];
    }
  }
  return body;
};

export class LeadsController {
  async list(req: Request, res: Response): Promise<void> {
    if (!req.user) { sendError(res, 'Not authenticated', 401); return; }
    const { page, limit } = getPaginationParams(req.query);
    const isAdmin = ['Super Admin', 'Admin'].includes(req.user.roleName);

    const result = await leadService.listLeads({
      page, limit,
      search: req.query.search as string,
      status: req.query.status as string,
      priority: req.query.priority as string,
      sourceId: (req.query.sourceId || req.query.source) as string,
      assignedTo: req.query.assignedTo as string,
      batchName: req.query.batchName as string,
      pipelineStage: req.query.pipelineStage as string,
      dateFrom: req.query.dateFrom as string,
      dateTo: req.query.dateTo as string,
      dateType: req.query.dateType === 'created_at' ? 'created_at' : 'last_remarks',
      sortBy: req.query.sortBy as string,
      sortOrder: (req.query.sortOrder as 'ASC' | 'DESC') ?? 'DESC',
      userId: req.user.userId,
      isAdmin,
    });

    sendPaginated(res, result.data, { page, limit, total: result.total, totalPages: Math.ceil(result.total / limit) });
  }

  async getStatuses(req: Request, res: Response): Promise<void> {
    try {
      const pool = getPool();
      await pool.request().query(`
        IF OBJECT_ID('lead_statuses', 'U') IS NULL
        BEGIN
          CREATE TABLE lead_statuses (
            id UNIQUEIDENTIFIER PRIMARY KEY DEFAULT NEWID(),
            name NVARCHAR(100) NOT NULL UNIQUE,
            sort_order INT NOT NULL DEFAULT 0,
            is_active BIT NOT NULL DEFAULT 1,
            created_at DATETIME2 NOT NULL DEFAULT GETUTCDATE()
          );
          INSERT INTO lead_statuses (name, sort_order, is_active) VALUES
            ('New', 1, 1),
            ('Assigned', 2, 1),
            ('Contacted', 3, 1),
            ('Interested', 4, 1),
            ('Not connected', 5, 1),
            ('Not interested', 6, 1),
            ('Follow-up', 7, 1),
            ('Wrong/invalid number', 8, 1),
            ('Converted', 9, 1),
            ('Lost', 10, 1);
        END
        IF NOT EXISTS (SELECT 1 FROM lead_statuses WHERE LOWER(LTRIM(RTRIM(name))) = 'wrong/invalid number')
        BEGIN
          INSERT INTO lead_statuses (name, sort_order, is_active) VALUES ('Wrong/invalid number', 8, 1);
        END
      `);
      const result = await pool.request().query<{ id: string; name: string; sort_order: number }>(
        'SELECT id, name, sort_order FROM lead_statuses WHERE is_active = 1 ORDER BY sort_order ASC, name ASC'
      );
      sendSuccess(res, result.recordset);
    } catch (err: any) {
      sendError(res, err.message, 500);
    }
  }

  async getBatches(req: Request, res: Response): Promise<void> {
    if (!req.user) { sendError(res, 'Not authenticated', 401); return; }
    try {
      const isAdmin = ['Super Admin', 'Admin'].includes(req.user.roleName);
      const batches = await leadRepository.getLeadBatches({
        assignedTo: req.query.assignedTo as string,
        userId: req.user.userId,
        isAdmin,
        sourceId: (req.query.sourceId || req.query.source) as string,
        status: req.query.status as string,
        dateFrom: req.query.dateFrom as string,
        dateTo: req.query.dateTo as string,
      });
      sendSuccess(res, batches);
    } catch (err: any) {
      sendError(res, err.message, 500);
    }
  }

  async getFilterAgents(req: Request, res: Response): Promise<void> {
    if (!req.user) { sendError(res, 'Not authenticated', 401); return; }
    try {
      const pool = getPool();
      const isAdmin = ['Super Admin', 'Admin'].includes(req.user.roleName);
      const request = pool.request();
      let scopeWhere = '';
      if (!isAdmin) {
        scopeWhere = ' AND l.assigned_to = @user_id';
        request.input('user_id', sql.UniqueIdentifier, req.user.userId);
      }
      const result = await request.query<{
        id: string;
        first_name: string | null;
        last_name: string | null;
        email: string | null;
      }>(`
        SELECT DISTINCT u.id, u.first_name, u.last_name, u.email
        FROM leads l
        INNER JOIN users u ON l.assigned_to = u.id
        WHERE l.deleted_at IS NULL
          AND u.deleted_at IS NULL${scopeWhere}
        ORDER BY u.first_name ASC, u.last_name ASC
      `);
      sendSuccess(res, result.recordset || []);
    } catch (err: any) {
      sendError(res, err.message, 500);
    }
  }

  async updateRemarks(req: Request, res: Response): Promise<void> {
    if (!req.user) { sendError(res, 'Not authenticated', 401); return; }
    try {
      const { id } = req.params;
      const { notes, status, followUpAt } = req.body;
      const updated = await leadRepository.updateRemarks(id, notes || '', status, req.user.userId);

      // If scheduled follow-up was provided, schedule it in follow_ups and log save-time activity
      if (followUpAt) {
        const rawFollowUp = String(followUpAt).trim();
        const hasTz = /([Zz]|[+-]\d{2}:?\d{2})$/.test(rawFollowUp);
        const parsedFollowUp = new Date(hasTz ? rawFollowUp : `${rawFollowUp}:00+05:30`.replace(/:00:00\+05:30$/, ':00+05:30'));
        if (!Number.isNaN(parsedFollowUp.getTime())) {
          try {
            const pool = getPool();
            await pool.request()
              .input('title', sql.NVarChar, `Follow-up: ${updated?.first_name || 'Lead'}`)
              .input('desc', sql.NVarChar, (notes && String(notes).trim()) || 'Scheduled follow-up callback')
              .input('sched', sql.DateTime2, parsedFollowUp)
              .input('assigned', sql.UniqueIdentifier, updated?.assigned_to || req.user.userId)
              .input('lead_id', sql.UniqueIdentifier, id)
              .query(`
                INSERT INTO follow_ups (id, title, description, scheduled_at, assigned_to, lead_id, type, priority, status, created_at, updated_at)
                VALUES (NEWID(), @title, @desc, @sched, @assigned, @lead_id, 'Callback', 'Medium', 'Pending', GETUTCDATE(), GETUTCDATE())
              `);

            const schedIst = new Intl.DateTimeFormat('en-IN', {
              timeZone: 'Asia/Kolkata',
              day: '2-digit',
              month: '2-digit',
              year: 'numeric',
              hour: '2-digit',
              minute: '2-digit',
              hour12: true,
            }).format(parsedFollowUp);

            await leadRepository.addActivity({
              leadId: id,
              activityType: 'FOLLOW_UP',
              description: `Follow-up reminder scheduled for ${schedIst}`,
              performedBy: req.user.userId,
              metadata: { scheduledAt: parsedFollowUp.toISOString() },
            });
          } catch {}
        }
      }

      await invalidateLeadAnalyticsCache();
      sendSuccess(res, updated, 'Lead remarks & follow-up updated successfully');
    } catch (err: any) {
      sendError(res, err.message, 400);
    }
  }

  async getById(req: Request, res: Response): Promise<void> {
    try {
      const lead = await leadService.getLeadById(req.params.id);
      sendSuccess(res, lead);
    } catch (err) {
      sendError(res, (err as Error).message, 404);
    }
  }

  async create(req: Request, res: Response): Promise<void> {
    if (!req.user) { sendError(res, 'Not authenticated', 401); return; }
    const parsed = createLeadSchema.safeParse(req.body);
    if (!parsed.success) {
      sendError(res, 'Validation failed', 400, parsed.error.flatten().fieldErrors as Record<string, string[]>);
      return;
    }

    try {
      const { skipDuplicateCheck, ...leadData } = parsed.data;
      const result = await leadService.createLead({
        ...leadData,
        email: leadData.email || undefined,
        created_by: req.user.userId,
        checkDuplicate: !skipDuplicateCheck,
      });

      if (result.duplicate) {
        sendSuccess(res, { duplicate: true, existingLead: result.existingLead }, 'Duplicate lead detected', 409);
        return;
      }

      await invalidateLeadAnalyticsCache();
      sendSuccess(res, result.lead, 'Lead created successfully', 201);
    } catch (err) {
      sendError(res, (err as Error).message, 400);
    }
  }

  async update(req: Request, res: Response): Promise<void> {
    if (!req.user) { sendError(res, 'Not authenticated', 401); return; }
    const parsed = createLeadSchema.partial().safeParse(normalizeLeadPayload(req.body));
    if (!parsed.success) {
      sendError(res, 'Validation failed', 400, parsed.error.flatten().fieldErrors as Record<string, string[]>);
      return;
    }

    try {
      const { skipDuplicateCheck, ...updateData } = parsed.data;
      const lead = await leadService.updateLead(req.params.id, updateData, req.user.userId);
      await invalidateLeadAnalyticsCache();
      sendSuccess(res, lead, 'Lead updated successfully');
    } catch (err) {
      sendError(res, (err as Error).message, 400);
    }
  }

  async delete(req: Request, res: Response): Promise<void> {
    if (!req.user) { sendError(res, 'Not authenticated', 401); return; }
    try {
      await leadService.deleteLead(req.params.id, req.user.userId);
      await invalidateLeadAnalyticsCache();
      sendSuccess(res, null, 'Lead deleted successfully');
    } catch (err) {
      sendError(res, (err as Error).message, 404);
    }
  }

  async assign(req: Request, res: Response): Promise<void> {
    if (!req.user) { sendError(res, 'Not authenticated', 401); return; }
    const parsed = assignLeadSchema.safeParse(req.body);
    if (!parsed.success) {
      sendError(res, 'Validation failed', 400, parsed.error.flatten().fieldErrors as Record<string, string[]>);
      return;
    }

    try {
      const lead = await leadService.assignLead(req.params.id, parsed.data.assignedTo, req.user.userId, parsed.data.reason);
      await invalidateLeadAnalyticsCache();
      sendSuccess(res, lead, 'Lead assigned successfully');
    } catch (err) {
      sendError(res, (err as Error).message, 400);
    }
  }

  async bulkAssign(req: Request, res: Response): Promise<void> {
    if (!req.user) { sendError(res, 'Not authenticated', 401); return; }
    const parsed = bulkAssignSchema.safeParse(req.body);
    if (!parsed.success) {
      sendError(res, 'Validation failed', 400, parsed.error.flatten().fieldErrors as Record<string, string[]>);
      return;
    }

    const results = await leadService.bulkAssign(parsed.data.leadIds, parsed.data.assignedTo, req.user.userId);
    await invalidateLeadAnalyticsCache();
    sendSuccess(res, { results }, `Bulk assignment processed`);
  }

  async convert(req: Request, res: Response): Promise<void> {
    if (!req.user) { sendError(res, 'Not authenticated', 401); return; }
    const parsed = convertLeadSchema.safeParse(req.body);
    if (!parsed.success) {
      sendError(res, 'Validation failed', 400, parsed.error.flatten().fieldErrors as Record<string, string[]>);
      return;
    }

    try {
      const result = await leadService.convertToCustomer(req.params.id, req.user.userId, parsed.data);
      await invalidateLeadAnalyticsCache();
      sendSuccess(res, result, 'Lead converted to customer successfully');
    } catch (err) {
      sendError(res, (err as Error).message, 400);
    }
  }

  async markLost(req: Request, res: Response): Promise<void> {
    if (!req.user) { sendError(res, 'Not authenticated', 401); return; }
    const parsed = lostLeadSchema.safeParse(req.body);
    if (!parsed.success) {
      sendError(res, 'Validation failed', 400, parsed.error.flatten().fieldErrors as Record<string, string[]>);
      return;
    }

    try {
      const lead = await leadService.updateLead(req.params.id, {
        status: 'Lost',
        lost_reason: parsed.data.lostReason,
        lost_at: new Date(),
      } as Parameters<typeof leadService.updateLead>[1], req.user.userId);
      await invalidateLeadAnalyticsCache();
      sendSuccess(res, lead, 'Lead marked as lost');
    } catch (err) {
      sendError(res, (err as Error).message, 400);
    }
  }

  async getSources(req: Request, res: Response): Promise<void> {
    const sources = await leadService.getLeadSources();
    sendSuccess(res, sources);
  }

  async createSource(req: Request, res: Response): Promise<void> {
    if (!req.user) { sendError(res, 'Not authenticated', 401); return; }
    const name = String(req.body?.name || '').trim();
    const description = req.body?.description ? String(req.body.description).trim() : null;
    if (!name || name.length > 100) {
      sendError(res, 'Source name is required (max 100 chars)', 400);
      return;
    }

    try {
      const pool = getPool();
      const dup = await pool.request()
        .input('name', sql.NVarChar, name)
        .query('SELECT TOP 1 id, name FROM lead_sources WHERE LOWER(LTRIM(RTRIM(name))) = LOWER(LTRIM(RTRIM(@name)))');
      if (dup.recordset.length > 0) {
        sendError(res, `Lead source "${dup.recordset[0].name}" already exists`, 409);
        return;
      }

      const inserted = await pool.request()
        .input('name', sql.NVarChar, name)
        .input('description', sql.NVarChar, description)
        .query('INSERT INTO lead_sources (name, description, is_active) OUTPUT INSERTED.* VALUES (@name, @description, 1)');
      sendSuccess(res, inserted.recordset[0], 'Lead source created successfully', 201);
    } catch (err: any) {
      sendError(res, err.message || 'Failed to create lead source', 400);
    }
  }

  async getDashboardStats(req: Request, res: Response): Promise<void> {
    if (!req.user) { sendError(res, 'Not authenticated', 401); return; }
    const isAdmin = ['Super Admin', 'Admin'].includes(req.user.roleName);
    const stats = await leadService.getDashboardStats({
      userId: req.user.userId,
      isAdmin,
      dateFrom: req.query.dateFrom ? parseDateFrom(req.query.dateFrom) : undefined,
      dateTo: req.query.dateTo ? parseDateTo(req.query.dateTo) : undefined,
      assignedTo: req.query.assignedTo && req.query.assignedTo !== 'all' ? String(req.query.assignedTo) : undefined,
      sourceId: (req.query.sourceId || req.query.source) && (req.query.sourceId || req.query.source) !== 'all' ? String(req.query.sourceId || req.query.source) : undefined,
      status: req.query.status && req.query.status !== 'all' ? String(req.query.status) : undefined,
      priority: req.query.priority && req.query.priority !== 'all' ? String(req.query.priority) : undefined,
      batchName: req.query.batchName ? String(req.query.batchName) : undefined,
      search: req.query.search ? String(req.query.search) : undefined,
    });
    sendSuccess(res, stats);
  }

  async getActivities(req: Request, res: Response): Promise<void> {
    const activities = await leadRepository.getActivities(req.params.id);
    sendSuccess(res, activities);
  }

  async getAnalytics(req: Request, res: Response): Promise<void> {
    if (!req.user) { sendError(res, 'Not authenticated', 401); return; }
    try {
      const isAdmin = ['Super Admin', 'Admin'].includes(req.user.roleName);
      const userId = req.user.userId;
      const dateFromRaw = req.query.dateFrom ? String(req.query.dateFrom).trim() : '';
      const dateToRaw = req.query.dateTo ? String(req.query.dateTo).trim() : '';
      const dateType = req.query.dateType === 'created_at' ? 'created_at' : 'last_remarks';
      const assignedToRaw = req.query.assignedTo ? String(req.query.assignedTo).trim() : 'all';
      const isUuid = (v: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);

      const cacheKey = `analytics:v2:${JSON.stringify({
        scope: isAdmin ? 'admin' : userId,
        assignedTo: isAdmin ? assignedToRaw : userId,
        dateFrom: dateFromRaw,
        dateTo: dateToRaw,
        dateType,
      })}`;

      const payload = await getLeadAnalyticsCached(cacheKey, async () => {
        const pool = getPool();

        const lastRemarksIstDateExpr = `CAST(${dateType === 'created_at' ? 'l.created_at' : 'COALESCE(la_last.last_activity_at, l.created_at)'} AT TIME ZONE 'UTC' AT TIME ZONE 'India Standard Time' AS DATE)`;
        const lastRemarksIstHourExpr = `DATEPART(HOUR, ${dateType === 'created_at' ? 'l.created_at' : 'COALESCE(la_last.last_activity_at, l.created_at)'} AT TIME ZONE 'UTC' AT TIME ZONE 'India Standard Time')`;

        const workedCaseExpr = `CASE WHEN LOWER(LTRIM(RTRIM(ISNULL(l.status, 'New')))) NOT IN ('new', 'assigned') OR ISNULL(note_stats.note_count, 0) > 0 OR NULLIF(LTRIM(RTRIM(ISNULL(l.notes,''))), '') IS NOT NULL THEN 1 ELSE 0 END`;
        const interestedCaseExpr = `CASE WHEN LOWER(LTRIM(RTRIM(ISNULL(l.status,'')))) IN ('interested','follow-up','qualified','proposal','negotiation') THEN 1 ELSE 0 END`;
        const convertedCaseExpr = `CASE WHEN LOWER(LTRIM(RTRIM(ISNULL(l.status,'')))) IN ('converted','won') THEN 1 ELSE 0 END`;
        const lostCaseExpr = `CASE WHEN LOWER(LTRIM(RTRIM(ISNULL(l.status,'')))) IN ('lost','not interested','wrong/invalid number') THEN 1 ELSE 0 END`;

        const baseJoins = `
          FROM leads l
          LEFT JOIN lead_sources ls ON l.source_id = ls.id
          LEFT JOIN users au ON l.assigned_to = au.id
          OUTER APPLY (
            SELECT TOP 1 la.created_at as last_activity_at
            FROM lead_activities la
            WHERE la.lead_id = l.id AND la.activity_type = 'NOTE'
            ORDER BY la.created_at DESC
          ) la_last
          OUTER APPLY (
            SELECT COUNT(1) as note_count
            FROM lead_activities la_n
            WHERE la_n.lead_id = l.id AND la_n.activity_type = 'NOTE'
          ) note_stats
          OUTER APPLY (
            SELECT TOP 1 f.status as fu_status, f.scheduled_at as fu_scheduled_at
            FROM follow_ups f
            WHERE f.lead_id = l.id
            ORDER BY f.scheduled_at DESC
          ) fu_last
        `;

        const bind = (opts?: { skipAssignedFilter?: boolean }) => {
          const r = pool.request();
          const where: string[] = ['l.deleted_at IS NULL'];
          if (!isAdmin && userId) {
            where.push('l.assigned_to = @user_id');
            r.input('user_id', sql.UniqueIdentifier, userId);
          } else if (!opts?.skipAssignedFilter) {
            if (assignedToRaw === 'unassigned') {
              where.push('l.assigned_to IS NULL');
            } else if (assignedToRaw && assignedToRaw !== 'all' && isUuid(assignedToRaw)) {
              where.push('l.assigned_to = @assigned_to');
              r.input('assigned_to', sql.UniqueIdentifier, assignedToRaw);
            }
          }
          if (dateFromRaw) {
            where.push(
              dateType === 'created_at'
                ? 'l.created_at >= @date_from'
                : 'la_last.last_activity_at IS NOT NULL AND la_last.last_activity_at >= @date_from'
            );
            r.input('date_from', sql.DateTime2, parseDateFrom(dateFromRaw));
          }
          if (dateToRaw) {
            where.push(
              dateType === 'created_at'
                ? 'l.created_at <= @date_to'
                : 'la_last.last_activity_at IS NOT NULL AND la_last.last_activity_at <= @date_to'
            );
            r.input('date_to', sql.DateTime2, parseDateTo(dateToRaw));
          }
          return { r, whereSql: `WHERE ${where.join(' AND ')}` };
        };

        const qSummary = bind();
        const qDate = bind();
        const qStatus = bind();
        const qAgent = bind();
        const qAgentStatus = bind();
        const qAgentOptions = bind({ skipAssignedFilter: true });
        const qBatch = bind();
        const qSource = bind();
        const qPriority = bind();
        const qHour = bind();
        const qPipeline = bind();
        const qFollowUp = bind();
        const qAgeing = bind();
        const qWeekday = bind();

        const [
          summaryRes,
          dateRes,
          statusRes,
          agentRes,
          agentStatusRes,
          agentOptionsRes,
          batchRes,
          sourceRes,
          priorityRes,
          hourRes,
          pipelineRes,
          followUpRes,
          ageingRes,
          weekdayRes,
        ] = await Promise.all([
          qSummary.r.query<{
            total: number;
            worked: number;
            converted: number;
            interested: number;
            lost: number;
            unassigned: number;
            with_remarks: number;
            without_remarks: number;
            total_remarks_logged: number;
            min_date: Date | null;
            max_date: Date | null;
          }>(`
            SELECT
              COUNT(1) as total,
              ISNULL(SUM(${workedCaseExpr}), 0) as worked,
              ISNULL(SUM(${convertedCaseExpr}), 0) as converted,
              ISNULL(SUM(${interestedCaseExpr}), 0) as interested,
              ISNULL(SUM(${lostCaseExpr}), 0) as lost,
              ISNULL(SUM(CASE WHEN l.assigned_to IS NULL THEN 1 ELSE 0 END), 0) as unassigned,
              ISNULL(SUM(CASE WHEN ISNULL(note_stats.note_count, 0) > 0 OR NULLIF(LTRIM(RTRIM(ISNULL(l.notes,''))), '') IS NOT NULL THEN 1 ELSE 0 END), 0) as with_remarks,
              ISNULL(SUM(CASE WHEN ISNULL(note_stats.note_count, 0) = 0 AND NULLIF(LTRIM(RTRIM(ISNULL(l.notes,''))), '') IS NULL THEN 1 ELSE 0 END), 0) as without_remarks,
              ISNULL(SUM(ISNULL(note_stats.note_count, 0)), 0) as total_remarks_logged,
              MIN(${lastRemarksIstDateExpr}) as min_date,
              MAX(${lastRemarksIstDateExpr}) as max_date
            ${baseJoins}
            ${qSummary.whereSql}
          `),
          qDate.r.query<{
            iso_date: Date;
            total: number;
            worked: number;
            converted: number;
            interested: number;
            contacted: number;
            lost: number;
          }>(`
            SELECT
              ${lastRemarksIstDateExpr} as iso_date,
              COUNT(1) as total,
              ISNULL(SUM(${workedCaseExpr}), 0) as worked,
              ISNULL(SUM(${convertedCaseExpr}), 0) as converted,
              ISNULL(SUM(${interestedCaseExpr}), 0) as interested,
              ISNULL(SUM(CASE WHEN LOWER(LTRIM(RTRIM(ISNULL(l.status,'')))) = 'contacted' THEN 1 ELSE 0 END), 0) as contacted,
              ISNULL(SUM(${lostCaseExpr}), 0) as lost
            ${baseJoins}
            ${qDate.whereSql}
            GROUP BY ${lastRemarksIstDateExpr}
            ORDER BY ${lastRemarksIstDateExpr} ASC
          `),
          qStatus.r.query<{
            status: string;
            total: number;
            with_remarks: number;
          }>(`
            SELECT
              COALESCE(NULLIF(LTRIM(RTRIM(l.status)), ''), 'Unspecified') as status,
              COUNT(1) as total,
              ISNULL(SUM(CASE WHEN ISNULL(note_stats.note_count, 0) > 0 OR NULLIF(LTRIM(RTRIM(ISNULL(l.notes,''))), '') IS NOT NULL THEN 1 ELSE 0 END), 0) as with_remarks
            ${baseJoins}
            ${qStatus.whereSql}
            GROUP BY COALESCE(NULLIF(LTRIM(RTRIM(l.status)), ''), 'Unspecified')
            ORDER BY total DESC
          `),
          qAgent.r.query<{
            agent_id: string | null;
            name: string;
            total: number;
            worked: number;
            interested: number;
            converted: number;
            lost: number;
            total_remarks_logged: number;
          }>(`
            SELECT
              l.assigned_to as agent_id,
              COALESCE(NULLIF(LTRIM(RTRIM(CONCAT(au.first_name, ' ', ISNULL(au.last_name, '')))), ''), 'Unassigned') as name,
              COUNT(1) as total,
              ISNULL(SUM(${workedCaseExpr}), 0) as worked,
              ISNULL(SUM(${interestedCaseExpr}), 0) as interested,
              ISNULL(SUM(${convertedCaseExpr}), 0) as converted,
              ISNULL(SUM(${lostCaseExpr}), 0) as lost,
              ISNULL(SUM(ISNULL(note_stats.note_count, 0)), 0) as total_remarks_logged
            ${baseJoins}
            ${qAgent.whereSql}
            GROUP BY l.assigned_to, COALESCE(NULLIF(LTRIM(RTRIM(CONCAT(au.first_name, ' ', ISNULL(au.last_name, '')))), ''), 'Unassigned')
            ORDER BY total DESC, converted DESC
          `),
          qAgentStatus.r.query<{
            agent_id: string | null;
            agent_name: string;
            status: string;
            cnt: number;
          }>(`
            SELECT
              l.assigned_to as agent_id,
              COALESCE(NULLIF(LTRIM(RTRIM(CONCAT(au.first_name, ' ', ISNULL(au.last_name, '')))), ''), 'Unassigned') as agent_name,
              COALESCE(NULLIF(LTRIM(RTRIM(l.status)), ''), 'Unspecified') as status,
              COUNT(1) as cnt
            ${baseJoins}
            ${qAgentStatus.whereSql}
            GROUP BY l.assigned_to, COALESCE(NULLIF(LTRIM(RTRIM(CONCAT(au.first_name, ' ', ISNULL(au.last_name, '')))), ''), 'Unassigned'), COALESCE(NULLIF(LTRIM(RTRIM(l.status)), ''), 'Unspecified')
          `),
          qAgentOptions.r.query<{
            agent_id: string | null;
            name: string;
            total: number;
          }>(`
            SELECT
              l.assigned_to as agent_id,
              COALESCE(NULLIF(LTRIM(RTRIM(CONCAT(au.first_name, ' ', ISNULL(au.last_name, '')))), ''), 'Unassigned') as name,
              COUNT(1) as total
            ${baseJoins}
            ${qAgentOptions.whereSql}
            GROUP BY l.assigned_to, COALESCE(NULLIF(LTRIM(RTRIM(CONCAT(au.first_name, ' ', ISNULL(au.last_name, '')))), ''), 'Unassigned')
            ORDER BY total DESC, name ASC
          `),
          qBatch.r.query<{
            name: string;
            total: number;
            worked: number;
            interested: number;
            converted: number;
            lost: number;
          }>(`
            SELECT
              COALESCE(NULLIF(LTRIM(RTRIM(l.batch_name)), ''), 'General Direct Leads') as name,
              COUNT(1) as total,
              ISNULL(SUM(${workedCaseExpr}), 0) as worked,
              ISNULL(SUM(${interestedCaseExpr}), 0) as interested,
              ISNULL(SUM(${convertedCaseExpr}), 0) as converted,
              ISNULL(SUM(${lostCaseExpr}), 0) as lost
            ${baseJoins}
            ${qBatch.whereSql}
            GROUP BY COALESCE(NULLIF(LTRIM(RTRIM(l.batch_name)), ''), 'General Direct Leads')
            ORDER BY total DESC, converted DESC
          `),
          qSource.r.query<{
            name: string;
            total: number;
            worked: number;
            interested: number;
            converted: number;
            lost: number;
          }>(`
            SELECT
              COALESCE(NULLIF(LTRIM(RTRIM(ls.name)), ''), 'Direct / Blank') as name,
              COUNT(1) as total,
              ISNULL(SUM(${workedCaseExpr}), 0) as worked,
              ISNULL(SUM(${interestedCaseExpr}), 0) as interested,
              ISNULL(SUM(${convertedCaseExpr}), 0) as converted,
              ISNULL(SUM(${lostCaseExpr}), 0) as lost
            ${baseJoins}
            ${qSource.whereSql}
            GROUP BY COALESCE(NULLIF(LTRIM(RTRIM(ls.name)), ''), 'Direct / Blank')
            ORDER BY total DESC, converted DESC
          `),
          qPriority.r.query<{
            priority: string;
            total: number;
            worked: number;
            interested: number;
            converted: number;
          }>(`
            SELECT
              COALESCE(NULLIF(LTRIM(RTRIM(l.priority)), ''), 'Unspecified') as priority,
              COUNT(1) as total,
              ISNULL(SUM(${workedCaseExpr}), 0) as worked,
              ISNULL(SUM(${interestedCaseExpr}), 0) as interested,
              ISNULL(SUM(${convertedCaseExpr}), 0) as converted
            ${baseJoins}
            ${qPriority.whereSql}
            GROUP BY COALESCE(NULLIF(LTRIM(RTRIM(l.priority)), ''), 'Unspecified')
            ORDER BY total DESC
          `),
          qHour.r.query<{
            ist_hour: number;
            total: number;
            worked: number;
            interested: number;
            converted: number;
          }>(`
            SELECT
              ${lastRemarksIstHourExpr} as ist_hour,
              COUNT(1) as total,
              ISNULL(SUM(${workedCaseExpr}), 0) as worked,
              ISNULL(SUM(${interestedCaseExpr}), 0) as interested,
              ISNULL(SUM(${convertedCaseExpr}), 0) as converted
            ${baseJoins}
            ${qHour.whereSql}
            GROUP BY ${lastRemarksIstHourExpr}
            ORDER BY ${lastRemarksIstHourExpr} ASC
          `),
          qPipeline.r.query<{
            stage: string;
            total: number;
            worked: number;
            interested: number;
            converted: number;
            lost: number;
          }>(`
            SELECT
              COALESCE(NULLIF(LTRIM(RTRIM(l.pipeline_stage)), ''), 'Unspecified') as stage,
              COUNT(1) as total,
              ISNULL(SUM(${workedCaseExpr}), 0) as worked,
              ISNULL(SUM(${interestedCaseExpr}), 0) as interested,
              ISNULL(SUM(${convertedCaseExpr}), 0) as converted,
              ISNULL(SUM(${lostCaseExpr}), 0) as lost
            ${baseJoins}
            ${qPipeline.whereSql}
            GROUP BY COALESCE(NULLIF(LTRIM(RTRIM(l.pipeline_stage)), ''), 'Unspecified')
            ORDER BY total DESC
          `),
          qFollowUp.r.query<{
            name: string;
            total: number;
            worked: number;
            interested: number;
            converted: number;
          }>(`
            SELECT
              CASE
                WHEN fu_last.fu_status = 'Completed' THEN 'Completed'
                WHEN fu_last.fu_status = 'Pending' AND fu_last.fu_scheduled_at < GETUTCDATE() THEN 'Overdue'
                WHEN fu_last.fu_status = 'Pending' AND CAST(fu_last.fu_scheduled_at AT TIME ZONE 'UTC' AT TIME ZONE 'India Standard Time' AS DATE) = CAST(GETUTCDATE() AT TIME ZONE 'UTC' AT TIME ZONE 'India Standard Time' AS DATE) THEN 'Due Today'
                WHEN fu_last.fu_status IS NOT NULL THEN 'Upcoming'
                ELSE 'No Follow-up'
              END as name,
              COUNT(1) as total,
              ISNULL(SUM(${workedCaseExpr}), 0) as worked,
              ISNULL(SUM(${interestedCaseExpr}), 0) as interested,
              ISNULL(SUM(${convertedCaseExpr}), 0) as converted
            ${baseJoins}
            ${qFollowUp.whereSql}
            GROUP BY CASE
              WHEN fu_last.fu_status = 'Completed' THEN 'Completed'
              WHEN fu_last.fu_status = 'Pending' AND fu_last.fu_scheduled_at < GETUTCDATE() THEN 'Overdue'
              WHEN fu_last.fu_status = 'Pending' AND CAST(fu_last.fu_scheduled_at AT TIME ZONE 'UTC' AT TIME ZONE 'India Standard Time' AS DATE) = CAST(GETUTCDATE() AT TIME ZONE 'UTC' AT TIME ZONE 'India Standard Time' AS DATE) THEN 'Due Today'
              WHEN fu_last.fu_status IS NOT NULL THEN 'Upcoming'
              ELSE 'No Follow-up'
            END
            ORDER BY total DESC
          `),
          qAgeing.r.query<{
            name: string;
            sort_ord: number;
            total: number;
            worked: number;
            interested: number;
            converted: number;
          }>(`
            SELECT
              CASE
                WHEN DATEDIFF(DAY, l.created_at, GETUTCDATE()) <= 0 THEN 'Today (0d)'
                WHEN DATEDIFF(DAY, l.created_at, GETUTCDATE()) <= 3 THEN '1-3 Days'
                WHEN DATEDIFF(DAY, l.created_at, GETUTCDATE()) <= 7 THEN '4-7 Days'
                WHEN DATEDIFF(DAY, l.created_at, GETUTCDATE()) <= 15 THEN '8-15 Days'
                WHEN DATEDIFF(DAY, l.created_at, GETUTCDATE()) <= 30 THEN '16-30 Days'
                ELSE '30+ Days'
              END as name,
              CASE
                WHEN DATEDIFF(DAY, l.created_at, GETUTCDATE()) <= 0 THEN 1
                WHEN DATEDIFF(DAY, l.created_at, GETUTCDATE()) <= 3 THEN 2
                WHEN DATEDIFF(DAY, l.created_at, GETUTCDATE()) <= 7 THEN 3
                WHEN DATEDIFF(DAY, l.created_at, GETUTCDATE()) <= 15 THEN 4
                WHEN DATEDIFF(DAY, l.created_at, GETUTCDATE()) <= 30 THEN 5
                ELSE 6
              END as sort_ord,
              COUNT(1) as total,
              ISNULL(SUM(${workedCaseExpr}), 0) as worked,
              ISNULL(SUM(${interestedCaseExpr}), 0) as interested,
              ISNULL(SUM(${convertedCaseExpr}), 0) as converted
            ${baseJoins}
            ${qAgeing.whereSql}
            GROUP BY
              CASE
                WHEN DATEDIFF(DAY, l.created_at, GETUTCDATE()) <= 0 THEN 'Today (0d)'
                WHEN DATEDIFF(DAY, l.created_at, GETUTCDATE()) <= 3 THEN '1-3 Days'
                WHEN DATEDIFF(DAY, l.created_at, GETUTCDATE()) <= 7 THEN '4-7 Days'
                WHEN DATEDIFF(DAY, l.created_at, GETUTCDATE()) <= 15 THEN '8-15 Days'
                WHEN DATEDIFF(DAY, l.created_at, GETUTCDATE()) <= 30 THEN '16-30 Days'
                ELSE '30+ Days'
              END,
              CASE
                WHEN DATEDIFF(DAY, l.created_at, GETUTCDATE()) <= 0 THEN 1
                WHEN DATEDIFF(DAY, l.created_at, GETUTCDATE()) <= 3 THEN 2
                WHEN DATEDIFF(DAY, l.created_at, GETUTCDATE()) <= 7 THEN 3
                WHEN DATEDIFF(DAY, l.created_at, GETUTCDATE()) <= 15 THEN 4
                WHEN DATEDIFF(DAY, l.created_at, GETUTCDATE()) <= 30 THEN 5
                ELSE 6
              END
            ORDER BY sort_ord ASC
          `),
          qWeekday.r.query<{
            day_name: string;
            day_idx: number;
            total: number;
            worked: number;
            converted: number;
          }>(`
            SELECT
              LEFT(DATENAME(WEEKDAY, ${lastRemarksIstDateExpr}), 3) as day_name,
              DATEPART(WEEKDAY, ${lastRemarksIstDateExpr}) as day_idx,
              COUNT(1) as total,
              ISNULL(SUM(${workedCaseExpr}), 0) as worked,
              ISNULL(SUM(${convertedCaseExpr}), 0) as converted
            ${baseJoins}
            ${qWeekday.whereSql}
            GROUP BY LEFT(DATENAME(WEEKDAY, ${lastRemarksIstDateExpr}), 3), DATEPART(WEEKDAY, ${lastRemarksIstDateExpr})
            ORDER BY DATEPART(WEEKDAY, ${lastRemarksIstDateExpr}) ASC
          `),
        ]);

        const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
        const formatDateLabel = (rawDate: Date | string) => {
          const iso = new Date(rawDate).toISOString().slice(0, 10);
          const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
          if (!m) return iso;
          return `${Number(m[3])} ${months[Number(m[2]) - 1] || m[2]}`;
        };

        const formatHourLabel = (h: number) => {
          const hour = Number(h || 0);
          const suffix = hour >= 12 ? 'PM' : 'AM';
          const h12 = hour % 12 === 0 ? 12 : hour % 12;
          const next = (hour + 1) % 24;
          const nextSuffix = next >= 12 ? 'PM' : 'AM';
          const next12 = next % 12 === 0 ? 12 : next % 12;
          return `${h12} ${suffix} - ${next12} ${nextSuffix}`;
        };

        const s = summaryRes.recordset[0] ?? {
          total: 0,
          worked: 0,
          converted: 0,
          interested: 0,
          lost: 0,
          unassigned: 0,
          with_remarks: 0,
          without_remarks: 0,
          total_remarks_logged: 0,
          min_date: null,
          max_date: null,
        };

        // Map per-agent status breakdown accurately
        const statusByAgentKey = new Map<string, Record<string, number>>();
        for (const r of agentStatusRes.recordset || []) {
          const k = `${r.agent_id || 'unassigned'}::${r.agent_name}`;
          const m = statusByAgentKey.get(k) || {};
          m[r.status] = Number(r.cnt || 0);
          statusByAgentKey.set(k, m);
        }

        return {
          summary: {
            total: Number(s.total || 0),
            worked: Number(s.worked || 0),
            converted: Number(s.converted || 0),
            interested: Number(s.interested || 0),
            lost: Number(s.lost || 0),
            unassigned: Number(s.unassigned || 0),
            with_remarks: Number(s.with_remarks || 0),
            without_remarks: Number(s.without_remarks || 0),
            total_remarks_logged: Number(s.total_remarks_logged || 0),
            min_date: s.min_date,
            max_date: s.max_date,
          },
          filterOptions: {
            agents: (agentOptionsRes.recordset || []).map((a) => ({
              id: a.agent_id || 'unassigned',
              name: a.name,
              total: Number(a.total || 0),
            })),
          },
          byDate: dateRes.recordset.map((r) => ({
            isoDate: new Date(r.iso_date).toISOString().slice(0, 10),
            label: formatDateLabel(r.iso_date),
            total: Number(r.total || 0),
            worked: Number(r.worked || 0),
            converted: Number(r.converted || 0),
            interested: Number(r.interested || 0),
            contacted: Number(r.contacted || 0),
            lost: Number(r.lost || 0),
          })),
          byStatus: statusRes.recordset.map((r) => ({
            status: r.status,
            total: Number(r.total || 0),
            withRemarks: Number(r.with_remarks || 0),
          })),
          byAgent: agentRes.recordset.map((r) => {
            const k = `${r.agent_id || 'unassigned'}::${r.name}`;
            return {
              id: r.agent_id || 'unassigned',
              name: r.name,
              total: Number(r.total || 0),
              worked: Number(r.worked || 0),
              interested: Number(r.interested || 0),
              converted: Number(r.converted || 0),
              lost: Number(r.lost || 0),
              totalRemarksLogged: Number(r.total_remarks_logged || 0),
              statusCounts: statusByAgentKey.get(k) || {},
            };
          }),
          byBatch: batchRes.recordset.map((r) => ({
            name: r.name,
            total: Number(r.total || 0),
            worked: Number(r.worked || 0),
            interested: Number(r.interested || 0),
            converted: Number(r.converted || 0),
            lost: Number(r.lost || 0),
          })),
          bySource: sourceRes.recordset.map((r) => ({
            name: r.name,
            total: Number(r.total || 0),
            worked: Number(r.worked || 0),
            interested: Number(r.interested || 0),
            converted: Number(r.converted || 0),
            lost: Number(r.lost || 0),
          })),
          byPriority: priorityRes.recordset.map((r) => ({
            priority: r.priority,
            total: Number(r.total || 0),
            worked: Number(r.worked || 0),
            interested: Number(r.interested || 0),
            converted: Number(r.converted || 0),
          })),
          byHour: hourRes.recordset.map((r) => ({
            hour: Number(r.ist_hour || 0),
            hourSlot: formatHourLabel(Number(r.ist_hour || 0)),
            total: Number(r.total || 0),
            worked: Number(r.worked || 0),
            interested: Number(r.interested || 0),
            converted: Number(r.converted || 0),
          })),
          byPipelineStage: (pipelineRes?.recordset || []).map((r) => ({
            name: r.stage,
            total: Number(r.total || 0),
            worked: Number(r.worked || 0),
            interested: Number(r.interested || 0),
            converted: Number(r.converted || 0),
            lost: Number(r.lost || 0),
          })),
          byFollowUpStatus: (followUpRes?.recordset || []).map((r) => ({
            name: r.name,
            total: Number(r.total || 0),
            worked: Number(r.worked || 0),
            interested: Number(r.interested || 0),
            converted: Number(r.converted || 0),
          })),
          byAgeing: (ageingRes?.recordset || []).map((r) => ({
            name: r.name,
            total: Number(r.total || 0),
            worked: Number(r.worked || 0),
            interested: Number(r.interested || 0),
            converted: Number(r.converted || 0),
          })),
          byWeekday: (weekdayRes?.recordset || []).map((r) => ({
            name: r.day_name,
            total: Number(r.total || 0),
            worked: Number(r.worked || 0),
            converted: Number(r.converted || 0),
          })),
        };
      });

      sendSuccess(res, payload);
    } catch (err: any) {
      sendError(res, err?.message || 'Failed to compute lead analytics', 500);
    }
  }
}

export const leadsController = new LeadsController();

