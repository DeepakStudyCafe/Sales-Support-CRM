import { Request, Response } from 'express';
import { z } from 'zod';
import { leadService } from '../services/lead.service';
import { leadRepository } from '../repositories/lead.repository';
import { sendSuccess, sendError, sendPaginated } from '../utils/response';
import { getPaginationParams } from '../utils/pagination';
import { getPool, sql } from '../config/database';
import { parseDateFrom, parseDateTo } from '../utils/date';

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
      sendSuccess(res, lead, 'Lead updated successfully');
    } catch (err) {
      sendError(res, (err as Error).message, 400);
    }
  }

  async delete(req: Request, res: Response): Promise<void> {
    if (!req.user) { sendError(res, 'Not authenticated', 401); return; }
    try {
      await leadService.deleteLead(req.params.id, req.user.userId);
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
}

export const leadsController = new LeadsController();

