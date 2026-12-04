import { Router, Request, Response } from 'express';
import { getPool, sql } from '../config/database';
import { sendSuccess, sendError, sendPaginated } from '../utils/response';
import { requirePermission } from '../middleware/permission.middleware';
import { getPaginationParams } from '../utils/pagination';
import { ivrService } from '../integrations/ivr.service';
import {
  enqueueCampaignDialJob,
  processCampaignDialJob,
  verifyCampaignQueueConnectivity,
} from '../jobs/campaign.worker';
import { z } from 'zod';

const router = Router();

const CAMPAIGN_MANAGEMENT_ROLES = new Set(['Super Admin', 'Admin', 'Sales']);

function requireCampaignRole(req: Request, res: Response): boolean {
  if (!req.user) {
    sendError(res, 'Authentication required', 401);
    return false;
  }
  if (!CAMPAIGN_MANAGEMENT_ROLES.has(req.user.roleName)) {
    sendError(res, 'Access denied: Support users cannot access or manage calling campaigns.', 403);
    return false;
  }
  return true;
}

const VALID_CAMPAIGN_TRANSITIONS: Record<string, string[]> = {
  Draft: ['Active', 'Paused', 'Stopped'],
  Active: ['Paused', 'Stopped', 'Completed'],
  Paused: ['Active', 'Stopped', 'Completed'],
  Stopped: ['Active', 'Completed'],
  Completed: [],
};

const outcomeSchema = z.object({
  contactId: z.string().uuid('Valid campaign contact ID is required'),
  leadId: z.string().uuid().optional(),
  callOutcome: z.string().min(1).max(100),
  leadStatus: z.string().min(1).max(50).optional(),
  notes: z.string().optional(),
  followUpDate: z.string().optional(),
});

const campaignSchema = z.object({
  name: z.string().min(1).max(200),
  dialerMode: z.enum(['preview', 'progressive', 'power', 'predictive', 'ivr_message']).default('progressive'),
  purpose: z.string().max(500).optional(),
  callingWindowStart: z.string().regex(/^([01]\d|2[0-3]):([0-5]\d)$/).default('09:00'),
  callingWindowEnd: z.string().regex(/^([01]\d|2[0-3]):([0-5]\d)$/).default('18:00'),
  maxConcurrentCalls: z.number().int().min(1).max(50).default(1),
  maxAttempts: z.number().int().min(1).max(10).default(3),
  retryIntervalMinutes: z.number().int().min(5).max(1440).default(60),
  startTime: z.string().optional(),
  endTime: z.string().optional(),
  assignedTo: z.string().uuid().optional(),
  assignedAgents: z.array(z.string().uuid()).optional(),
  leadIds: z.array(z.string().uuid()).optional(),
  pacingIntervalSeconds: z.number().int().min(5).max(300).default(30),
});

const addContactsSchema = z.object({
  leadIds: z.array(z.string().uuid()).optional(),
  customerIds: z.array(z.string().uuid()).optional(),
  filterCriteria: z.object({
    status: z.string().optional(),
    sourceId: z.string().uuid().optional(),
    priority: z.string().optional(),
  }).optional(),
});

// List campaigns
router.get('/', requirePermission('calling', 'campaigns', 'view'), async (req: Request, res: Response) => {
  if (!requireCampaignRole(req, res)) return;
  const { page, limit } = getPaginationParams(req.query);
  const offset = (page - 1) * limit;
  const pool = getPool();
  const request = pool.request();
  const where: string[] = [];

  if (req.query.status) {
    where.push('c.status = @status');
    request.input('status', sql.NVarChar, req.query.status as string);
  }
  if (req.query.search) {
    where.push('c.name LIKE @search');
    request.input('search', sql.NVarChar, `%${req.query.search}%`);
  }

  const whereClause = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';

  const countReq = pool.request();
  if (req.query.status) countReq.input('status', sql.NVarChar, req.query.status as string);
  if (req.query.search) countReq.input('search', sql.NVarChar, `%${req.query.search}%`);
  const countResult = await countReq.query<{ total: number }>(`SELECT COUNT(1) as total FROM call_campaigns c ${whereClause}`);

  request.input('limit', sql.Int, limit);
  request.input('offset', sql.Int, offset);

  const dataResult = await request.query(`
    SELECT c.*,
      CONCAT(u.first_name, ' ', u.last_name) as created_by_name,
      CONCAT(au.first_name, ' ', au.last_name) as assigned_to_name,
      (SELECT COUNT(1) FROM campaign_contacts cc WHERE cc.campaign_id = c.id) as total_contacts,
      (SELECT COUNT(1) FROM campaign_contacts cc WHERE cc.campaign_id = c.id AND cc.status = 'Answered') as answered_calls,
      (SELECT COUNT(1) FROM campaign_contacts cc WHERE cc.campaign_id = c.id AND cc.status = 'Completed') as completed_calls
    FROM call_campaigns c
    LEFT JOIN users u ON c.created_by = u.id
    LEFT JOIN users au ON c.assigned_to = au.id
    ${whereClause}
    ORDER BY c.created_at DESC
    OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY
  `);

  sendPaginated(res, dataResult.recordset, {
    page,
    limit,
    total: countResult.recordset[0]?.total ?? 0,
    totalPages: Math.ceil((countResult.recordset[0]?.total ?? 0) / limit),
  });
});

// Create campaign with assigned agents and leads
router.post('/', requirePermission('calling', 'campaigns', 'create'), async (req: Request, res: Response) => {
  if (!requireCampaignRole(req, res)) return;
  if (!req.user) { sendError(res, 'Not authenticated', 401); return; }
  const parsed = campaignSchema.safeParse(req.body);
  if (!parsed.success) {
    sendError(res, 'Validation failed', 400, parsed.error.flatten().fieldErrors as Record<string, string[]>);
    return;
  }

  const pool = getPool();
  const assignedAgentsList = parsed.data.assignedAgents && parsed.data.assignedAgents.length > 0
    ? parsed.data.assignedAgents
    : parsed.data.assignedTo
      ? [parsed.data.assignedTo]
      : [req.user.userId];

  const primaryAssignee = assignedAgentsList[0] || req.user.userId;
  const metadataStr = JSON.stringify({
    assignedAgents: assignedAgentsList,
    pacingIntervalSeconds: parsed.data.pacingIntervalSeconds || 30,
    purpose: parsed.data.purpose || '',
  });

  const result = await pool.request()
    .input('name', sql.NVarChar, parsed.data.name)
    .input('dialer_mode', sql.NVarChar, parsed.data.dialerMode)
    .input('purpose', sql.NVarChar, metadataStr)
    .input('calling_window_start', sql.NVarChar, parsed.data.callingWindowStart)
    .input('calling_window_end', sql.NVarChar, parsed.data.callingWindowEnd)
    .input('max_concurrent_calls', sql.Int, parsed.data.maxConcurrentCalls)
    .input('max_attempts', sql.Int, parsed.data.maxAttempts)
    .input('retry_interval_minutes', sql.Int, parsed.data.retryIntervalMinutes)
    .input('start_time', sql.DateTime2, parsed.data.startTime ? new Date(parsed.data.startTime) : null)
    .input('end_time', sql.DateTime2, parsed.data.endTime ? new Date(parsed.data.endTime) : null)
    .input('assigned_to', sql.UniqueIdentifier, primaryAssignee)
    .input('created_by', sql.UniqueIdentifier, req.user.userId)
    .query<{ id: string }>(`
      INSERT INTO call_campaigns (name, dialer_mode, purpose, calling_window_start, calling_window_end, max_concurrent_calls, max_attempts, retry_interval_minutes, start_time, end_time, assigned_to, created_by)
      OUTPUT INSERTED.id
      VALUES (@name, @dialer_mode, @purpose, @calling_window_start, @calling_window_end, @max_concurrent_calls, @max_attempts, @retry_interval_minutes, @start_time, @end_time, @assigned_to, @created_by)
    `);

  const campaignId = result.recordset[0].id;

  // If leads were provided, distribute them across assigned agents in round-robin fashion
  if (parsed.data.leadIds && parsed.data.leadIds.length > 0) {
    for (let i = 0; i < parsed.data.leadIds.length; i++) {
      const leadId = parsed.data.leadIds[i];
      const targetAgentId = assignedAgentsList[i % assignedAgentsList.length];

      const leadRes = await pool.request()
        .input('id', sql.UniqueIdentifier, leadId)
        .query<{ phone: string }>(`SELECT phone FROM leads WHERE id = @id`);

      if (leadRes.recordset[0]?.phone) {
        // Reassign lead to the selected agent
        await pool.request()
          .input('leadId', sql.UniqueIdentifier, leadId)
          .input('agentId', sql.UniqueIdentifier, targetAgentId)
          .query(`UPDATE leads SET assigned_to = @agentId, updated_at = GETUTCDATE() WHERE id = @leadId`);

        // Insert into campaign_contacts
        await pool.request()
          .input('campaignId', sql.UniqueIdentifier, campaignId)
          .input('leadId', sql.UniqueIdentifier, leadId)
          .input('phone', sql.NVarChar, leadRes.recordset[0].phone)
          .query(`
            IF NOT EXISTS (SELECT 1 FROM campaign_contacts WHERE campaign_id = @campaignId AND lead_id = @leadId)
            INSERT INTO campaign_contacts (campaign_id, lead_id, phone, status)
            VALUES (@campaignId, @leadId, @phone, 'Pending')
          `);
      }
    }
  }

  sendSuccess(res, { id: campaignId }, 'Campaign created successfully with agent allocations', 201);
});

// Progressive dialer: Fetch next lead in active campaign for the logged-in agent (or any active campaign for Super Admin/Admin)
router.get('/active-feed/my-next', requirePermission('calling', 'click-to-call', 'create'), async (req: Request, res: Response) => {
  if (!req.user) { sendError(res, 'Not authenticated', 401); return; }
  try {
    const pool = getPool();
    const isSuperOrAdmin = req.user.roleName === 'Super Admin' || req.user.roleName === 'Admin' ? 1 : 0;
    const targetAgentId = req.query.agentId as string | undefined;
    const campaignId = req.query.campaignId as string | undefined;

    const nextLead = await pool.request()
      .input('userId', sql.UniqueIdentifier, req.user.userId)
      .input('isSuperAdmin', sql.Int, isSuperOrAdmin)
      .input('targetAgentId', sql.UniqueIdentifier, targetAgentId && /^[0-9a-fA-F-]{36}$/.test(targetAgentId) ? targetAgentId : null)
      .input('campaignId', sql.UniqueIdentifier, campaignId && /^[0-9a-fA-F-]{36}$/.test(campaignId) ? campaignId : null)
      .query(`
        SELECT TOP 1
          cc.id as contact_id,
          cc.campaign_id,
          cc.phone,
          cc.status as call_status,
          cc.attempts,
          c.name as campaign_name,
          c.purpose,
          c.calling_window_start,
          c.calling_window_end,
          l.id as lead_id,
          l.first_name,
          l.last_name,
          l.company,
          l.email,
          l.status as lead_status,
          l.priority,
          l.city,
          l.state,
          u.first_name as assigned_agent_name,
          u.last_name as assigned_agent_last_name,
          u.email as assigned_agent_email
        FROM campaign_contacts cc
        JOIN call_campaigns c ON cc.campaign_id = c.id
        JOIN leads l ON cc.lead_id = l.id
        LEFT JOIN users u ON l.assigned_to = u.id
        WHERE (
          l.assigned_to = @userId
          OR (@isSuperAdmin = 1 AND (@targetAgentId IS NULL OR l.assigned_to = @targetAgentId))
        )
          AND c.status = 'Active'
          AND cc.status = 'Pending'
          AND l.deleted_at IS NULL
          AND (@campaignId IS NULL OR c.id = @campaignId)
        ORDER BY cc.created_at ASC
      `);

    sendSuccess(res, nextLead.recordset[0] ?? null);
  } catch (err: any) {
    sendError(res, err.message, 500);
  }
});

// Progressive dialer: Record outcome and advance lead
router.post('/active-feed/outcome', requirePermission('calling', 'click-to-call', 'create'), async (req: Request, res: Response) => {
  if (!req.user) { sendError(res, 'Not authenticated', 401); return; }
  const parsed = outcomeSchema.safeParse(req.body);
  if (!parsed.success) {
    sendError(res, 'Validation failed', 400, parsed.error.flatten().fieldErrors as Record<string, string[]>);
    return;
  }
  const { contactId, leadId, callOutcome, leadStatus, notes, followUpDate } = parsed.data;
  const pool = getPool();

  try {
    await pool.request()
      .input('contactId', sql.UniqueIdentifier, contactId)
      .input('outcome', sql.NVarChar, callOutcome)
      .query(`
        UPDATE campaign_contacts
        SET status = 'Completed', last_outcome = @outcome, last_attempt_at = GETUTCDATE(), attempts = attempts + 1, updated_at = GETUTCDATE()
        WHERE id = @contactId
      `);

    if (leadId && leadStatus) {
      await pool.request()
        .input('leadId', sql.UniqueIdentifier, leadId)
        .input('status', sql.NVarChar, leadStatus)
        .query(`UPDATE leads SET status = @status, updated_at = GETUTCDATE() WHERE id = @leadId`);
    }

    if (followUpDate && leadId) {
      await pool.request()
        .input('leadId', sql.UniqueIdentifier, leadId)
        .input('assignedTo', sql.UniqueIdentifier, req.user.userId)
        .input('dueAt', sql.DateTime2, new Date(followUpDate))
        .input('title', sql.NVarChar, 'Campaign Call Follow-up')
        .input('description', sql.NVarChar, notes || 'Auto-assignment progressive campaign follow-up')
        .input('createdBy', sql.UniqueIdentifier, req.user.userId)
        .query(`
          INSERT INTO follow_ups (type, title, description, scheduled_at, assigned_to, priority, lead_id, created_by)
          VALUES ('Call', @title, @description, @dueAt, @assignedTo, 'Medium', @leadId, @createdBy)
        `);
    }

    sendSuccess(res, { advanced: true }, 'Outcome saved and lead updated successfully');
  } catch (err: any) {
    sendError(res, err.message, 500);
  }
});

// Get campaign by ID with metrics and assigned agent details
router.get('/:id', requirePermission('calling', 'campaigns', 'view'), async (req: Request, res: Response) => {
  if (!requireCampaignRole(req, res)) return;
  if (!/^[0-9a-fA-F-]{36}$/.test(req.params.id)) {
    sendError(res, 'Campaign not found', 404);
    return;
  }
  const pool = getPool();
  const campaignResult = await pool.request()
    .input('id', sql.UniqueIdentifier, req.params.id)
    .query(`
      SELECT c.*,
        CONCAT(u.first_name, ' ', u.last_name) as created_by_name,
        CONCAT(au.first_name, ' ', au.last_name) as assigned_to_name
      FROM call_campaigns c
      LEFT JOIN users u ON c.created_by = u.id
      LEFT JOIN users au ON c.assigned_to = au.id
      WHERE c.id = @id
    `);

  if (!campaignResult.recordset[0]) {
    sendError(res, 'Campaign not found', 404);
    return;
  }

  const metrics = await pool.request()
    .input('id', sql.UniqueIdentifier, req.params.id)
    .query(`
      SELECT
        COUNT(1) as total,
        SUM(CASE WHEN status = 'Pending' THEN 1 ELSE 0 END) as pending,
        SUM(CASE WHEN status = 'Calling' THEN 1 ELSE 0 END) as in_progress,
        SUM(CASE WHEN status = 'Answered' THEN 1 ELSE 0 END) as answered,
        SUM(CASE WHEN status = 'Failed' THEN 1 ELSE 0 END) as failed,
        SUM(CASE WHEN status = 'Skipped' THEN 1 ELSE 0 END) as skipped,
        SUM(CASE WHEN status = 'Completed' THEN 1 ELSE 0 END) as completed
      FROM campaign_contacts WHERE campaign_id = @id
    `);

  let parsedMetadata: any = {};
  try {
    parsedMetadata = JSON.parse(campaignResult.recordset[0].purpose || '{}');
  } catch {
    parsedMetadata = { purpose: campaignResult.recordset[0].purpose };
  }

  sendSuccess(res, {
    ...campaignResult.recordset[0],
    metadata: parsedMetadata,
    metrics: metrics.recordset[0] ?? {},
  });
});

// Get all contacts in campaign with assigned agent info
router.get('/:id/contacts', requirePermission('calling', 'campaigns', 'view'), async (req: Request, res: Response) => {
  if (!requireCampaignRole(req, res)) return;
  const pool = getPool();
  const contacts = await pool.request()
    .input('campaignId', sql.UniqueIdentifier, req.params.id)
    .query(`
      SELECT cc.*,
        l.first_name, l.last_name, l.company, l.status as lead_status, l.priority,
        CONCAT(u.first_name, ' ', u.last_name) as assigned_agent_name,
        u.email as assigned_agent_email
      FROM campaign_contacts cc
      LEFT JOIN leads l ON cc.lead_id = l.id
      LEFT JOIN users u ON l.assigned_to = u.id
      WHERE cc.campaign_id = @campaignId
      ORDER BY cc.created_at ASC
    `);
  sendSuccess(res, contacts.recordset);
});

// Get per-agent progress breakdown in campaign
router.get('/:id/agent-progress', requirePermission('calling', 'campaigns', 'view'), async (req: Request, res: Response) => {
  if (!requireCampaignRole(req, res)) return;
  const pool = getPool();
  const progress = await pool.request()
    .input('campaignId', sql.UniqueIdentifier, req.params.id)
    .query(`
      SELECT
        u.id as user_id,
        CONCAT(u.first_name, ' ', u.last_name) as agent_name,
        r.name as role_name,
        COUNT(cc.id) as assigned_leads,
        SUM(CASE WHEN cc.status = 'Completed' OR cc.status = 'Answered' THEN 1 ELSE 0 END) as calls_completed,
        SUM(CASE WHEN l.status = 'Interested' THEN 1 ELSE 0 END) as interested_count,
        SUM(CASE WHEN l.status = 'Converted' THEN 1 ELSE 0 END) as converted_count,
        SUM(CASE WHEN cc.status = 'Pending' THEN 1 ELSE 0 END) as pending_calls
      FROM campaign_contacts cc
      JOIN leads l ON cc.lead_id = l.id
      JOIN users u ON l.assigned_to = u.id
      JOIN roles r ON u.role_id = r.id
      WHERE cc.campaign_id = @campaignId
      GROUP BY u.id, u.first_name, u.last_name, r.name
    `);
  sendSuccess(res, progress.recordset);
});

// Add contacts to campaign
router.post('/:id/contacts', requirePermission('calling', 'campaigns', 'edit'), async (req: Request, res: Response) => {
  if (!requireCampaignRole(req, res)) return;
  if (!/^[0-9a-fA-F-]{36}$/.test(req.params.id)) {
    sendError(res, 'Invalid campaign ID', 400);
    return;
  }
  const parsed = addContactsSchema.safeParse(req.body);
  if (!parsed.success) {
    sendError(res, 'Validation failed', 400);
    return;
  }

  const pool = getPool();
  let addedCount = 0;

  // Add individual leads
  if (parsed.data.leadIds && parsed.data.leadIds.length > 0) {
    for (const leadId of parsed.data.leadIds) {
      const lead = await pool.request()
        .input('id', sql.UniqueIdentifier, leadId)
        .query<{ id: string; phone: string; status: string }>(`
          SELECT id, phone, status FROM leads WHERE id = @id AND deleted_at IS NULL
        `);
      if (lead.recordset[0]?.phone) {
        await pool.request()
          .input('campaign_id', sql.UniqueIdentifier, req.params.id)
          .input('lead_id', sql.UniqueIdentifier, leadId)
          .input('phone', sql.NVarChar, lead.recordset[0].phone)
          .query(`
            IF NOT EXISTS (SELECT 1 FROM campaign_contacts WHERE campaign_id = @campaign_id AND phone = @phone)
            INSERT INTO campaign_contacts (campaign_id, lead_id, phone, status)
            VALUES (@campaign_id, @lead_id, @phone, 'Pending')
          `);
        addedCount++;
      }
    }
  }

  // Add individual customers
  if (parsed.data.customerIds && parsed.data.customerIds.length > 0) {
    for (const custId of parsed.data.customerIds) {
      const cust = await pool.request()
        .input('id', sql.UniqueIdentifier, custId)
        .query<{ id: string; phone: string }>(`
          SELECT id, phone FROM customers WHERE id = @id AND deleted_at IS NULL
        `);
      if (cust.recordset[0]?.phone) {
        await pool.request()
          .input('campaign_id', sql.UniqueIdentifier, req.params.id)
          .input('customer_id', sql.UniqueIdentifier, custId)
          .input('phone', sql.NVarChar, cust.recordset[0].phone)
          .query(`
            IF NOT EXISTS (SELECT 1 FROM campaign_contacts WHERE campaign_id = @campaign_id AND phone = @phone)
            INSERT INTO campaign_contacts (campaign_id, customer_id, phone, status)
            VALUES (@campaign_id, @customer_id, @phone, 'Pending')
          `);
        addedCount++;
      }
    }
  }

  sendSuccess(res, { addedCount }, `${addedCount} contacts added to campaign`);
});

// Update campaign status (start, pause, stop, complete)
router.patch('/:id/status', requirePermission('calling', 'campaigns', 'edit'), async (req: Request, res: Response) => {
  if (!requireCampaignRole(req, res)) return;
  if (!/^[0-9a-fA-F-]{36}$/.test(req.params.id)) {
    sendError(res, 'Invalid campaign ID', 400);
    return;
  }
  const { status } = req.body;
  if (!['Active', 'Paused', 'Stopped', 'Completed'].includes(status)) {
    sendError(res, 'Invalid status', 400);
    return;
  }

  const pool = getPool();
  const campaign = await pool.request()
    .input('id', sql.UniqueIdentifier, req.params.id)
    .query<{ id: string; status: string; ivr_dialer_id: string }>(`
      SELECT id, status, ivr_dialer_id FROM call_campaigns WHERE id = @id
    `);

  if (!campaign.recordset[0]) {
    sendError(res, 'Campaign not found', 404);
    return;
  }

  const currentStatus = campaign.recordset[0].status || 'Draft';
  const allowedNext = VALID_CAMPAIGN_TRANSITIONS[currentStatus] || [];
  if (currentStatus !== status && !allowedNext.includes(status)) {
    sendError(res, `Invalid campaign status transition from ${currentStatus} to ${status}`, 400);
    return;
  }

  // If connected to IVR Solutions dialer ID, trigger remote status change
  if (campaign.recordset[0].ivr_dialer_id) {
    const ivrActionMap: Record<string, 'start' | 'pause' | 'stop'> = {
      Active: 'start',
      Paused: 'pause',
      Stopped: 'stop',
    };
    if (ivrActionMap[status]) {
      await ivrService.changeDialerStatus(campaign.recordset[0].ivr_dialer_id, ivrActionMap[status]);
    }
  }

  await pool.request()
    .input('id', sql.UniqueIdentifier, req.params.id)
    .input('status', sql.NVarChar, status)
    .query('UPDATE call_campaigns SET status = @status, updated_at = GETUTCDATE() WHERE id = @id');

  sendSuccess(res, { id: req.params.id, previousStatus: currentStatus, status }, `Campaign status updated to ${status}`);
});

// Controlled batch dispatch endpoint (supports dryRun execution for safe testing; never auto-runs without explicit request)
router.post('/:id/dispatch', requirePermission('calling', 'campaigns', 'edit'), async (req: Request, res: Response) => {
  if (!requireCampaignRole(req, res)) return;
  if (!/^[0-9a-fA-F-]{36}$/.test(req.params.id)) {
    sendError(res, 'Invalid campaign ID', 400);
    return;
  }

  const isDryRun = Boolean(req.body?.dryRun);
  const allowDryRun = process.env.NODE_ENV === 'test' || process.env.IVR_ALLOW_DRY_RUN === 'true';
  if (isDryRun && !allowDryRun) {
    sendError(res, 'Dry-run mode is disabled in this environment.', 400);
    return;
  }

  const pool = getPool();
  const campRes = await pool
    .request()
    .input('id', sql.UniqueIdentifier, req.params.id)
    .query<{ id: string; status: string; assigned_to: string; max_attempts: number; max_concurrent_calls: number }>(`
      SELECT id, status, assigned_to, max_attempts, max_concurrent_calls FROM call_campaigns WHERE id = @id
    `);
  const campaign = campRes.recordset[0];
  if (!campaign) {
    sendError(res, 'Campaign not found', 404);
    return;
  }
  if (campaign.status !== 'Active') {
    sendError(res, `Campaign must be Active to dispatch calls (current status: ${campaign.status})`, 400);
    return;
  }

  if (!isDryRun) {
    const queueCheck = await verifyCampaignQueueConnectivity();
    if (!queueCheck.available) {
      res.status(503).json({
        success: false,
        message: 'Campaign dispatch blocked: Redis/BullMQ queue is unavailable.',
        data: {
          campaignId: campaign.id,
          queued: false,
          reason: queueCheck.reason || 'Redis queue unreachable',
        },
      });
      return;
    }
  }

  const pendingRes = await pool
    .request()
    .input('campaign_id', sql.UniqueIdentifier, campaign.id)
    .input('limit', sql.Int, Math.max(1, Math.min(10, campaign.max_concurrent_calls || 1)))
    .query<{ id: string; phone: string; attempts: number; lead_assigned_to: string | null }>(`
      SELECT TOP (@limit) cc.id, cc.phone, cc.attempts, l.assigned_to AS lead_assigned_to
      FROM campaign_contacts cc
      LEFT JOIN leads l ON cc.lead_id = l.id
      WHERE cc.campaign_id = @campaign_id AND cc.status = 'Pending'
      ORDER BY cc.created_at ASC
    `);

  const results: any[] = [];
  let queuedCount = 0;
  let failedQueueCount = 0;

  for (const contact of pendingRes.recordset) {
    const jobData = {
      campaignId: campaign.id,
      contactId: contact.id,
      agentUserId: contact.lead_assigned_to || campaign.assigned_to,
      customerPhone: contact.phone,
      attempt: contact.attempts + 1,
      dryRun: isDryRun,
    };
    if (isDryRun) {
      const execRes = await processCampaignDialJob(jobData, { ignoreCallingWindow: true });
      results.push(execRes);
    } else {
      const qRes = await enqueueCampaignDialJob(jobData);
      results.push(qRes);
      if (qRes.queued) {
        queuedCount++;
      } else {
        failedQueueCount++;
      }
    }
  }

  if (!isDryRun && pendingRes.recordset.length > 0 && failedQueueCount > 0) {
    res.status(503).json({
      success: false,
      message:
        queuedCount === 0
          ? 'Campaign dispatch blocked: Redis/BullMQ did not accept any jobs.'
          : `Partial campaign queue failure: ${queuedCount} queued, ${failedQueueCount} blocked.`,
      data: {
        campaignId: campaign.id,
        count: queuedCount,
        queuedCount,
        blockedCount: failedQueueCount,
        dryRun: false,
        results,
      },
    });
    return;
  }

  sendSuccess(
    res,
    {
      campaignId: campaign.id,
      count: results.length,
      ...(isDryRun ? {} : { queuedCount, blockedCount: 0 }),
      dryRun: isDryRun,
      results,
    },
    isDryRun ? 'Campaign dry-run dispatch processed' : 'Campaign jobs queued in BullMQ'
  );
});

export default router;
