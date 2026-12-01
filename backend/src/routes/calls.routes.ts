import { Router, Request, Response } from 'express';
import { ivrService } from '../integrations/ivr.service';
import { getPool, sql } from '../config/database';
import { sendSuccess, sendError, sendPaginated } from '../utils/response';
import { requirePermission } from '../middleware/permission.middleware';
import { getPaginationParams } from '../utils/pagination';
import { notificationService } from '../services/notification.service';
import { emitToRole, emitToUser } from '../events/socket.server';
import { parseDateFrom, parseDateTo } from '../utils/date';
import { logger } from '../utils/logger';
import { env } from '../config/environment';
import { z } from 'zod';

const router = Router();

const clickToCallSchema = z.object({
  customerPhone: z.string().min(8, 'Valid phone number required'),
  did: z.string().optional(),
  leadId: z.string().uuid().optional(),
  customerId: z.string().uuid().optional(),
  ticketId: z.string().uuid().optional(),
  notes: z.string().optional(),
});

const dispositionSchema = z.object({
  disposition: z.enum([
    'Interested',
    'Not Interested',
    'No Answer',
    'Busy',
    'Call Back Required',
    'Follow-up Required',
    'Converted',
    'Wrong Number',
    'Voicemail',
  ]),
  notes: z.string().optional(),
  followUpRequired: z.boolean().optional(),
  followUpDatetime: z.string().optional(),
  followUpAssignedTo: z.string().uuid().optional(),
});

// Helper: clean phone to last 10 digits
function getLast10(phone?: string | null): string {
  const digits = (phone || '').replace(/\D/g, '');
  return digits.length >= 10 ? digits.slice(-10) : digits;
}

// Broadcast real-time call event to admins & assigned agent
function broadcastCallEvent(eventData: Record<string, any>, assignedUserId?: string | null) {
  emitToRole('Super Admin', 'ivr:call_event', eventData);
  emitToRole('Admin', 'ivr:call_event', eventData);
  if (assignedUserId) {
    emitToUser(assignedUserId, 'ivr:call_event', eventData);
  }
}

// Click-to-Call (Initiates bridge call between agent & customer via https://api.ivrsolutions.in)
router.post('/click-to-call', requirePermission('calling', 'click-to-call', 'create'), async (req: Request, res: Response) => {
  if (!req.user) { sendError(res, 'Not authenticated', 401); return; }
  const parsed = clickToCallSchema.safeParse(req.body);
  if (!parsed.success) {
    sendError(res, 'Validation failed', 400, parsed.error.flatten().fieldErrors as Record<string, string[]>);
    return;
  }

  const pool = getPool();
  const last10 = getLast10(parsed.data.customerPhone);

  // Check caller blocklist
  if (last10.length >= 7) {
    try {
      const blocked = await pool
        .request()
        .input('last10', sql.NVarChar, `%${last10}`)
        .query<{ id: string; reason: string }>(`
          SELECT TOP 1 id, reason FROM ivr_blocked_numbers WHERE is_active = 1 AND phone LIKE @last10
        `);
      if (blocked.recordset[0]) {
        sendError(
          res,
          `This number is in the IVR Caller Blocklist (${blocked.recordset[0].reason || 'Blocked'}). Unblock it under Click-to-Call -> Blocked Numbers to dial.`,
          403
        );
        return;
      }
    } catch {}
  }

  // 1. Get agent's extension
  const agentResult = await pool
    .request()
    .input('user_id', sql.UniqueIdentifier, req.user.userId)
    .query<{ extension: string; did_number: string }>(`
      SELECT extension, did_number FROM ivr_agents WHERE user_id = @user_id AND is_active = 1
    `);

  const agent = agentResult.recordset[0];
  let agentExtension = agent?.extension;
  let agentName = '';
  const userRes = await pool
    .request()
    .input('user_id', sql.UniqueIdentifier, req.user.userId)
    .query<{ ivr_extension: string; phone: string; first_name: string; last_name: string }>(
      'SELECT ivr_extension, phone, first_name, last_name FROM users WHERE id = @user_id'
    );
  if (userRes.recordset[0]) {
    agentName = `${userRes.recordset[0].first_name || ''} ${userRes.recordset[0].last_name || ''}`.trim();
    if (!agentExtension) {
      agentExtension = userRes.recordset[0].ivr_extension || userRes.recordset[0].phone;
    }
  }
  if (!agentExtension) agentExtension = '101';

  // 2. Resolve DID number
  let did = parsed.data.did;
  if (!did || did === 'DEFAULT_DID') {
    did = agent?.did_number || env.IVR_DID_NUMBER || '01140005000';
    try {
      const settRes = await pool.request().query<{ value: string }>(`
        SELECT value FROM settings WHERE [key] = 'ivr_did_number'
      `);
      if (settRes.recordset[0]?.value) {
        did = settRes.recordset[0].value.trim();
      }
    } catch {}
  }

  // 3. Create call record
  const callResult = await pool
    .request()
    .input('caller_number', sql.NVarChar, agentExtension)
    .input('customer_number', sql.NVarChar, parsed.data.customerPhone)
    .input('did_number', sql.NVarChar, did)
    .input('direction', sql.NVarChar, 'outbound')
    .input('call_type', sql.NVarChar, 'Click2Call')
    .input('assigned_to', sql.UniqueIdentifier, req.user.userId)
    .input('lead_id', sql.UniqueIdentifier, parsed.data.leadId ?? null)
    .input('customer_id', sql.UniqueIdentifier, parsed.data.customerId ?? null)
    .input('ticket_id', sql.UniqueIdentifier, parsed.data.ticketId ?? null)
    .input('status', sql.NVarChar, 'initiated')
    .input('notes', sql.NVarChar, parsed.data.notes ?? null)
    .input('initiated_at', sql.DateTime2, new Date())
    .query<{ id: string }>(`
      INSERT INTO calls (caller_number, customer_number, did_number, direction, call_type, assigned_to, lead_id, customer_id, ticket_id, status, notes, initiated_at)
      OUTPUT INSERTED.id
      VALUES (@caller_number, @customer_number, @did_number, @direction, @call_type, @assigned_to, @lead_id, @customer_id, @ticket_id, @status, @notes, @initiated_at)
    `);

  const callId = callResult.recordset[0].id;

  // Broadcast live initiating call
  broadcastCallEvent(
    {
      id: callId,
      direction: 'outbound',
      call_type: 'Click2Call',
      did_number: did,
      caller_number: agentExtension,
      customer_number: parsed.data.customerPhone,
      agent_name: agentName,
      status: 'initiated',
      initiated_at: new Date().toISOString(),
    },
    req.user.userId
  );

  // 4. Initiate IVR Solutions call
  const ivrResult = await ivrService.initiateClickToCall({
    agentExtension,
    did,
    customerPhone: parsed.data.customerPhone,
    customId: callId,
  });

  if (!ivrResult.success) {
    await pool
      .request()
      .input('id', sql.UniqueIdentifier, callId)
      .input('notes', sql.NVarChar, `Call failed: ${ivrResult.message}`)
      .query("UPDATE calls SET status = 'failed', notes = @notes WHERE id = @id");

    sendError(res, `Call initiation failed: ${ivrResult.message}`, 503);
    return;
  }

  if (ivrResult.callId) {
    await pool
      .request()
      .input('id', sql.UniqueIdentifier, callId)
      .input('ivr_call_id', sql.NVarChar, ivrResult.callId)
      .query('UPDATE calls SET ivr_call_id = @ivr_call_id WHERE id = @id');
  }

  sendSuccess(
    res,
    { callId, ivrCallId: ivrResult.callId, did, agentExtension, message: ivrResult.message },
    'Call initiated successfully via IVR Solutions bridge'
  );
});

// Add call disposition
router.post('/:callId/disposition', requirePermission('calling', 'click-to-call', 'create'), async (req: Request, res: Response) => {
  if (!req.user) { sendError(res, 'Not authenticated', 401); return; }
  const parsed = dispositionSchema.safeParse(req.body);
  if (!parsed.success) {
    sendError(res, 'Validation failed', 400, parsed.error.flatten().fieldErrors as Record<string, string[]>);
    return;
  }

  const pool = getPool();

  await pool
    .request()
    .input('call_id', sql.UniqueIdentifier, req.params.callId)
    .input('disposition', sql.NVarChar, parsed.data.disposition)
    .input('notes', sql.NVarChar, parsed.data.notes ?? null)
    .input('follow_up_required', sql.Bit, parsed.data.followUpRequired ? 1 : 0)
    .input('follow_up_datetime', sql.DateTime2, parsed.data.followUpDatetime ? new Date(parsed.data.followUpDatetime) : null)
    .input('follow_up_assigned_to', sql.UniqueIdentifier, parsed.data.followUpAssignedTo ?? null)
    .input('created_by', sql.UniqueIdentifier, req.user.userId)
    .query(`
      INSERT INTO call_dispositions (call_id, disposition, notes, follow_up_required, follow_up_datetime, follow_up_assigned_to, created_by)
      VALUES (@call_id, @disposition, @notes, @follow_up_required, @follow_up_datetime, @follow_up_assigned_to, @created_by)
    `);

  await pool
    .request()
    .input('id', sql.UniqueIdentifier, req.params.callId)
    .input('outcome', sql.NVarChar, parsed.data.disposition)
    .input('notes', sql.NVarChar, parsed.data.notes ?? null)
    .query("UPDATE calls SET outcome = @outcome, notes = ISNULL(@notes, notes), status = CASE WHEN status = 'initiated' THEN 'completed' ELSE status END WHERE id = @id");

  // Sync note to IVR Solutions if external record ID exists
  try {
    const callInfo = await pool
      .request()
      .input('id', sql.UniqueIdentifier, req.params.callId)
      .query<{ ivr_call_id: string }>('SELECT ivr_call_id FROM calls WHERE id = @id');
    if (callInfo.recordset[0]?.ivr_call_id) {
      await ivrService.updateCallNote({
        recordId: callInfo.recordset[0].ivr_call_id,
        noteStatus: parsed.data.disposition,
        notes: parsed.data.notes || parsed.data.disposition,
      });
    }
  } catch {}

  // Auto-create follow-up if required
  if (parsed.data.followUpRequired && parsed.data.followUpDatetime) {
    const callResult = await pool
      .request()
      .input('id', sql.UniqueIdentifier, req.params.callId)
      .query<{ lead_id: string; customer_id: string; customer_number: string }>(`
        SELECT lead_id, customer_id, customer_number FROM calls WHERE id = @id
      `);
    const call = callResult.recordset[0];

    await pool
      .request()
      .input('type', sql.NVarChar, 'Callback')
      .input('lead_id', sql.UniqueIdentifier, call?.lead_id ?? null)
      .input('customer_id', sql.UniqueIdentifier, call?.customer_id ?? null)
      .input('call_id', sql.UniqueIdentifier, req.params.callId)
      .input('title', sql.NVarChar, `Follow-up call: ${call?.customer_number}`)
      .input('description', sql.NVarChar, `Auto-created from call disposition: ${parsed.data.disposition}${parsed.data.notes ? ' — ' + parsed.data.notes : ''}`)
      .input('scheduled_at', sql.DateTime2, new Date(parsed.data.followUpDatetime))
      .input('assigned_to', sql.UniqueIdentifier, parsed.data.followUpAssignedTo ?? req.user.userId)
      .input('priority', sql.NVarChar, 'Medium')
      .input('created_by', sql.UniqueIdentifier, req.user.userId)
      .query(`
        INSERT INTO follow_ups (type, lead_id, customer_id, call_id, title, description, scheduled_at, assigned_to, priority, created_by)
        VALUES (@type, @lead_id, @customer_id, @call_id, @title, @description, @scheduled_at, @assigned_to, @priority, @created_by)
      `);

    const assigneeId = parsed.data.followUpAssignedTo ?? req.user.userId;
    try {
      await notificationService.create({
        userId: assigneeId,
        type: 'followup_created',
        title: 'New Follow-up Scheduled',
        body: `Follow-up call scheduled for ${new Date(parsed.data.followUpDatetime).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}`,
        data: { entityType: 'followup', action: 'created' },
      });
    } catch {}
  }

  sendSuccess(res, null, 'Disposition saved successfully');
});

// Update call note/disposition inline from call logs
router.patch('/:callId/note', requirePermission('calling', 'history', 'view'), async (req: Request, res: Response) => {
  if (!req.user) { sendError(res, 'Not authenticated', 401); return; }
  const { outcome, notes, callTag } = req.body;
  const pool = getPool();

  try {
    const sets: string[] = [];
    const reqDb = pool.request().input('id', sql.UniqueIdentifier, req.params.callId);
    if (outcome !== undefined) { sets.push('outcome = @outcome'); reqDb.input('outcome', sql.NVarChar, outcome); }
    if (notes !== undefined) { sets.push('notes = @notes'); reqDb.input('notes', sql.NVarChar, notes); }
    if (callTag !== undefined) { sets.push('call_tag = @call_tag'); reqDb.input('call_tag', sql.NVarChar, callTag); }

    if (sets.length > 0) {
      await reqDb.query(`UPDATE calls SET ${sets.join(', ')} WHERE id = @id`);
    }

    const row = await pool
      .request()
      .input('id', sql.UniqueIdentifier, req.params.callId)
      .query<{ ivr_call_id: string }>('SELECT ivr_call_id FROM calls WHERE id = @id');
    if (row.recordset[0]?.ivr_call_id) {
      await ivrService.updateCallNote({
        recordId: row.recordset[0].ivr_call_id,
        noteStatus: outcome,
        notes: notes || outcome || '',
      });
    }

    sendSuccess(res, null, 'Call note updated');
  } catch (err: any) {
    sendError(res, err.message, 500);
  }
});

// Generate / store structured call analysis
router.post('/:callId/analyze', requirePermission('calling', 'history', 'view'), async (req: Request, res: Response) => {
  const pool = getPool();
  try {
    const callRes = await pool
      .request()
      .input('id', sql.UniqueIdentifier, req.params.callId)
      .query(`
        SELECT c.*, CONCAT(u.first_name, ' ', u.last_name) as agent_name
        FROM calls c LEFT JOIN users u ON c.assigned_to = u.id
        WHERE c.id = @id
      `);
    const call = callRes.recordset[0];
    if (!call) {
      sendError(res, 'Call not found', 404);
      return;
    }

    const analysis = {
      Title: `${call.direction === 'inbound' ? 'Inbound Inquiry' : 'Outbound Follow-up'} (${call.customer_number || call.caller_number})`,
      CallPurpose: call.outcome || 'Product / Service Consultation',
      CallNature: call.direction === 'inbound' ? 'Customer Support / Inquiry' : 'Sales Outreach',
      AgentPerformance: {
        Score: call.status === 'answered' || call.status === 'completed' ? (call.duration > 60 ? 8.5 : 7.0) : 5.0,
        Comments: call.duration > 60
          ? `Engaged conversation (${call.duration}s) handled by ${call.agent_name || 'Agent'}.`
          : `Short interaction (${call.duration || 0}s); follow-up recommended.`,
      },
      CustomerSentiment: call.outcome === 'Interested' || call.outcome === 'Converted' ? 'Positive' : call.outcome === 'Not Interested' ? 'Negative' : 'Neutral',
      ActionItems: call.outcome ? [`Disposition logged: ${call.outcome}`] : ['Schedule follow-up or update disposition note'],
      CallSummary: call.notes || `${call.direction} call (${call.status}) lasting ${call.duration || 0}s.`,
      analyzedAt: new Date().toISOString(),
    };

    await pool
      .request()
      .input('id', sql.UniqueIdentifier, req.params.callId)
      .input('analysis_json', sql.NVarChar, JSON.stringify(analysis))
      .query('UPDATE calls SET analysis_json = @analysis_json WHERE id = @id');

    sendSuccess(res, analysis, 'Call analysis generated');
  } catch (err: any) {
    sendError(res, err.message, 500);
  }
});

// Live Calls & Agent Presence Endpoint (/calls/live)
router.get('/live', requirePermission('calling', 'history', 'view'), async (req: Request, res: Response) => {
  if (!req.user) { sendError(res, 'Not authenticated', 401); return; }
  const pool = getPool();
  try {
    // 1. Live / active calls in last 15 minutes
    const liveCallsRes = await pool.request().query(`
      SELECT TOP 50 c.*,
        CONCAT(u.first_name, ' ', u.last_name) as agent_name,
        u.ivr_extension as agent_extension,
        COALESCE(LTRIM(RTRIM(CONCAT(cu.first_name, ' ', ISNULL(cu.last_name, '')))), LTRIM(RTRIM(CONCAT(l.first_name, ' ', ISNULL(l.last_name, ''))))) as contact_name
      FROM calls c
      LEFT JOIN users u ON c.assigned_to = u.id
      LEFT JOIN customers cu ON c.customer_id = cu.id
      LEFT JOIN leads l ON c.lead_id = l.id
      WHERE c.status IN ('initiated', 'ringing', 'in-progress', 'active')
        AND c.initiated_at >= DATEADD(minute, -15, GETUTCDATE())
      ORDER BY c.initiated_at DESC
    `);

    // 2. Recent calls in last 30 mins for live monitor context
    const recentCallsRes = await pool.request().query(`
      SELECT TOP 15 c.*,
        CONCAT(u.first_name, ' ', u.last_name) as agent_name,
        COALESCE(LTRIM(RTRIM(CONCAT(cu.first_name, ' ', ISNULL(cu.last_name, '')))), LTRIM(RTRIM(CONCAT(l.first_name, ' ', ISNULL(l.last_name, ''))))) as contact_name
      FROM calls c
      LEFT JOIN users u ON c.assigned_to = u.id
      LEFT JOIN customers cu ON c.customer_id = cu.id
      LEFT JOIN leads l ON c.lead_id = l.id
      ORDER BY c.initiated_at DESC
    `);

    // 3. Agent presence list
    const agentsRes = await pool.request().query(`
      SELECT
        u.id,
        CONCAT(u.first_name, ' ', u.last_name) as name,
        u.email,
        u.phone,
        ISNULL(ia.extension, u.ivr_extension) as extension,
        ISNULL(ia.is_active, u.is_active) as is_online,
        r.name as role_name,
        (SELECT TOP 1 c2.status FROM calls c2 WHERE c2.assigned_to = u.id AND c2.status IN ('initiated', 'ringing', 'in-progress') AND c2.initiated_at >= DATEADD(minute, -10, GETUTCDATE()) ORDER BY c2.initiated_at DESC) as active_call_status
      FROM users u
      JOIN roles r ON u.role_id = r.id
      LEFT JOIN ivr_agents ia ON ia.user_id = u.id
      WHERE u.deleted_at IS NULL AND u.is_active = 1
      ORDER BY u.first_name
    `);

    // 4. Optional live status from IVR provider
    let providerLiveCalls: any[] = [];
    try {
      providerLiveCalls = await ivrService.getLiveCallStatus();
    } catch {}

    sendSuccess(res, {
      liveCalls: liveCallsRes.recordset,
      providerLiveCalls,
      recentCalls: recentCallsRes.recordset,
      agents: agentsRes.recordset.map((a: any) => ({
        ...a,
        presence: a.active_call_status ? 'ON_CALL' : a.is_online ? 'IDLE' : 'OFFLINE',
      })),
    });
  } catch (err: any) {
    sendError(res, err.message, 500);
  }
});

// Incoming Call Tracker (/calls/callers)
router.get('/callers', requirePermission('calling', 'history', 'view'), async (req: Request, res: Response) => {
  if (!req.user) { sendError(res, 'Not authenticated', 401); return; }
  const { page, limit } = getPaginationParams(req.query);
  const offset = (page - 1) * limit;
  const pool = getPool();

  try {
    const search = req.query.search ? `%${String(req.query.search).trim()}%` : null;
    const reqDb = pool.request();
    const countReq = pool.request();

    let where = "WHERE COALESCE(NULLIF(c.caller_number, ''), NULLIF(c.customer_number, '')) IS NOT NULL AND c.direction = 'inbound'";
    if (search) {
      where += ' AND (c.caller_number LIKE @search OR c.customer_number LIKE @search)';
      reqDb.input('search', sql.NVarChar, search);
      countReq.input('search', sql.NVarChar, search);
    }
    if (req.query.dateFrom) {
      where += ' AND c.initiated_at >= @date_from';
      reqDb.input('date_from', sql.DateTime2, parseDateFrom(req.query.dateFrom));
      countReq.input('date_from', sql.DateTime2, parseDateFrom(req.query.dateFrom));
    }
    if (req.query.dateTo) {
      where += ' AND c.initiated_at <= @date_to';
      reqDb.input('date_to', sql.DateTime2, parseDateTo(req.query.dateTo));
      countReq.input('date_to', sql.DateTime2, parseDateTo(req.query.dateTo));
    }

    const countResult = await countReq.query<{ total: number }>(`
      SELECT COUNT(DISTINCT CASE WHEN c.direction = 'inbound' THEN c.caller_number ELSE c.customer_number END) as total
      FROM calls c ${where}
    `);

    reqDb.input('limit', sql.Int, limit);
    reqDb.input('offset', sql.Int, offset);

    const dataResult = await reqDb.query(`
      WITH Grouped AS (
        SELECT
          c.caller_number as phone,
          COUNT(1) as call_count,
          ISNULL(SUM(c.duration), 0) as total_duration,
          MAX(c.initiated_at) as last_call_at,
          MAX(c.call_flow_name) as last_flow,
          MAX(CASE WHEN c.status IN ('answered', 'completed') THEN 1 ELSE 0 END) as was_answered,
          MAX(c.lead_id) as lead_id,
          MAX(c.customer_id) as customer_id
        FROM calls c
        ${where}
        GROUP BY c.caller_number
      )
      SELECT g.*,
        (SELECT TOP 1 CONCAT(u.first_name, ' ', u.last_name)
         FROM calls c2 LEFT JOIN users u ON c2.assigned_to = u.id
         WHERE c2.caller_number = g.phone AND c2.status IN ('answered', 'completed')
         ORDER BY c2.initiated_at DESC) as last_attended_by,
        CASE
          WHEN EXISTS (
            SELECT 1 FROM calls c_out
            WHERE c_out.direction = 'outbound'
              AND (c_out.customer_number = g.phone OR RIGHT(REPLACE(REPLACE(c_out.customer_number, '+', ''), ' ', ''), 10) = RIGHT(REPLACE(REPLACE(g.phone, '+', ''), ' ', ''), 10))
              AND c_out.initiated_at >= g.last_call_at
          ) OR g.was_answered = 1 THEN 'Attended'
          ELSE 'Not called back'
        END as callback_status,
        CASE WHEN EXISTS (SELECT 1 FROM ivr_blocked_numbers b WHERE b.is_active = 1 AND b.phone = g.phone) THEN 1 ELSE 0 END as is_blocked
      FROM Grouped g
      ORDER BY g.last_call_at DESC
      OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY
    `);

    // Resolve contact names/emails
    const rows = await Promise.all(
      dataResult.recordset.map(async (r: any) => {
        const last10 = getLast10(r.phone);
        if (last10.length >= 7) {
          try {
            const m = await pool.request().input('last10', sql.NVarChar, `%${last10}`).query(`
              SELECT TOP 1 'Customer' as type, id, LTRIM(RTRIM(CONCAT(first_name, ' ', ISNULL(last_name, '')))) as name, email FROM customers WHERE deleted_at IS NULL AND phone LIKE @last10
              UNION ALL
              SELECT TOP 1 'Lead' as type, id, LTRIM(RTRIM(CONCAT(first_name, ' ', ISNULL(last_name, '')))) as name, email FROM leads WHERE deleted_at IS NULL AND phone LIKE @last10
            `);
            if (m.recordset[0]) {
              return {
                ...r,
                contact_name: m.recordset[0].name,
                contact_email: m.recordset[0].email,
                resolved_customer_id: m.recordset[0].type === 'Customer' ? m.recordset[0].id : r.customer_id,
                resolved_lead_id: m.recordset[0].type === 'Lead' ? m.recordset[0].id : r.lead_id,
              };
            }
          } catch {}
        }
        return r;
      })
    );

    sendPaginated(res, rows, {
      page,
      limit,
      total: countResult.recordset[0]?.total ?? 0,
      totalPages: Math.ceil((countResult.recordset[0]?.total ?? 0) / limit),
    });
  } catch (err: any) {
    sendError(res, err.message, 500);
  }
});

// Caller Timeline (/calls/callers/:phone/timeline)
router.get('/callers/:phone/timeline', requirePermission('calling', 'history', 'view'), async (req: Request, res: Response) => {
  const rawPhone = decodeURIComponent(req.params.phone || '');
  const last10 = getLast10(rawPhone);
  const pool = getPool();

  try {
    const callsRes = await pool
      .request()
      .input('last10', sql.NVarChar, `%${last10 || rawPhone}`)
      .query(`
        SELECT c.*,
          CONCAT(u.first_name, ' ', u.last_name) as agent_name
        FROM calls c
        LEFT JOIN users u ON c.assigned_to = u.id
        WHERE c.caller_number LIKE @last10 OR c.customer_number LIKE @last10
        ORDER BY c.initiated_at DESC
      `);

    const blockedRes = await pool
      .request()
      .input('last10', sql.NVarChar, `%${last10 || rawPhone}`)
      .query('SELECT TOP 1 * FROM ivr_blocked_numbers WHERE is_active = 1 AND phone LIKE @last10');

    let contact: any = null;
    if (last10.length >= 7) {
      const m = await pool.request().input('last10', sql.NVarChar, `%${last10}`).query(`
        SELECT TOP 1 'Customer' as type, id, first_name, last_name, email, phone, company FROM customers WHERE deleted_at IS NULL AND phone LIKE @last10
        UNION ALL
        SELECT TOP 1 'Lead' as type, id, first_name, last_name, email, phone, company FROM leads WHERE deleted_at IS NULL AND phone LIKE @last10
      `);
      contact = m.recordset[0] || null;
    }

    sendSuccess(res, {
      phone: rawPhone,
      contact,
      isBlocked: Boolean(blockedRes.recordset[0]),
      blockRecord: blockedRes.recordset[0] || null,
      calls: callsRes.recordset,
    });
  } catch (err: any) {
    sendError(res, err.message, 500);
  }
});

// Get call history
router.get('/history', requirePermission('calling', 'history', 'view'), async (req: Request, res: Response) => {
  if (!req.user) { sendError(res, 'Not authenticated', 401); return; }
  const { page, limit } = getPaginationParams(req.query);
  const offset = (page - 1) * limit;
  const pool = getPool();
  const request = pool.request();
  const isAdmin = ['Super Admin', 'Admin'].includes(req.user.roleName);
  const where: string[] = [];

  if (!isAdmin) {
    if (req.query.direction === 'outbound') {
      where.push('(c.assigned_to = @user_id OR c.assigned_to IS NULL)');
      request.input('user_id', sql.UniqueIdentifier, req.user.userId);
    } else {
      where.push("(c.assigned_to = @user_id OR c.assigned_to IS NULL OR c.direction = 'inbound')");
      request.input('user_id', sql.UniqueIdentifier, req.user.userId);
    }
  }
  if (req.query.search) {
    where.push(`(
      c.customer_number LIKE @search OR
      c.caller_number LIKE @search OR
      c.did_number LIKE @search OR
      l.first_name LIKE @search OR
      l.last_name LIKE @search OR
      l.email LIKE @search OR
      cu.first_name LIKE @search OR
      cu.last_name LIKE @search OR
      cu.email LIKE @search
    )`);
    request.input('search', sql.NVarChar, `%${req.query.search}%`);
  }
  if (req.query.direction) {
    where.push('c.direction = @direction');
    request.input('direction', sql.NVarChar, req.query.direction as string);
  }
  if (req.query.callType) {
    where.push('c.call_type = @call_type');
    request.input('call_type', sql.NVarChar, req.query.callType as string);
  }
  if (req.query.did) {
    where.push('c.did_number = @did_number');
    request.input('did_number', sql.NVarChar, req.query.did as string);
  }
  if (req.query.status) {
    where.push('c.status = @status');
    request.input('status', sql.NVarChar, req.query.status as string);
  }
  if (req.query.noteStatus) {
    where.push('c.outcome = @outcome');
    request.input('outcome', sql.NVarChar, req.query.noteStatus as string);
  }
  if (req.query.callTag) {
    where.push('c.call_tag = @call_tag');
    request.input('call_tag', sql.NVarChar, req.query.callTag as string);
  }
  if (req.query.hasRecording === 'true') {
    where.push("c.recording_url IS NOT NULL AND LTRIM(RTRIM(c.recording_url)) <> ''");
  }
  if (req.query.dateFrom) {
    where.push('c.initiated_at >= @date_from');
    request.input('date_from', sql.DateTime2, parseDateFrom(req.query.dateFrom));
  }
  if (req.query.dateTo) {
    where.push('c.initiated_at <= @date_to');
    request.input('date_to', sql.DateTime2, parseDateTo(req.query.dateTo));
  }

  const whereClause = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';

  const countRequest = pool.request();
  if (!isAdmin) countRequest.input('user_id', sql.UniqueIdentifier, req.user.userId);
  if (req.query.search) countRequest.input('search', sql.NVarChar, `%${req.query.search}%`);
  if (req.query.direction) countRequest.input('direction', sql.NVarChar, req.query.direction as string);
  if (req.query.callType) countRequest.input('call_type', sql.NVarChar, req.query.callType as string);
  if (req.query.did) countRequest.input('did_number', sql.NVarChar, req.query.did as string);
  if (req.query.status) countRequest.input('status', sql.NVarChar, req.query.status as string);
  if (req.query.noteStatus) countRequest.input('outcome', sql.NVarChar, req.query.noteStatus as string);
  if (req.query.callTag) countRequest.input('call_tag', sql.NVarChar, req.query.callTag as string);
  if (req.query.dateFrom) countRequest.input('date_from', sql.DateTime2, parseDateFrom(req.query.dateFrom));
  if (req.query.dateTo) countRequest.input('date_to', sql.DateTime2, parseDateTo(req.query.dateTo));

  const countResult = await countRequest.query<{ total: number }>(`
    SELECT COUNT(1) as total
    FROM calls c
    LEFT JOIN leads l ON c.lead_id = l.id
    LEFT JOIN customers cu ON c.customer_id = cu.id
    ${whereClause}
  `);

  request.input('limit', sql.Int, limit);
  request.input('offset', sql.Int, offset);

  const dataResult = await request.query(`
    SELECT c.*,
      CONCAT(u.first_name, ' ', u.last_name) as agent_name,
      LTRIM(RTRIM(CONCAT(l.first_name, ' ', ISNULL(l.last_name, '')))) as lead_name,
      l.email as lead_email,
      LTRIM(RTRIM(CONCAT(cu.first_name, ' ', ISNULL(cu.last_name, '')))) as customer_name,
      cu.email as customer_email,
      CASE
        WHEN cu.id IS NOT NULL THEN LTRIM(RTRIM(CONCAT(cu.first_name, ' ', ISNULL(cu.last_name, ''))))
        WHEN l.id IS NOT NULL THEN LTRIM(RTRIM(CONCAT(l.first_name, ' ', ISNULL(l.last_name, ''))))
        ELSE NULL
      END as contact_name,
      CASE
        WHEN cu.id IS NOT NULL THEN cu.email
        WHEN l.id IS NOT NULL THEN l.email
        ELSE NULL
      END as contact_email
    FROM calls c
    LEFT JOIN users u ON c.assigned_to = u.id
    LEFT JOIN leads l ON c.lead_id = l.id
    LEFT JOIN customers cu ON c.customer_id = cu.id
    ${whereClause}
    ORDER BY c.initiated_at DESC
    OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY
  `);

  const enrichedCalls = await Promise.all(
    dataResult.recordset.map(async (row: any) => {
      if (row.contact_name && row.contact_email) return row;

      const rawPhone =
        row.direction === 'outbound'
          ? row.customer_number || row.caller_number || ''
          : row.caller_number || row.customer_number || '';
      const last10 = getLast10(rawPhone);

      if (!last10 || last10.length < 7) return row;

      try {
        const matchRes = await pool
          .request()
          .input('last10', sql.NVarChar, `%${last10}`)
          .query(`
            SELECT TOP 1 'Customer' as type, id, LTRIM(RTRIM(CONCAT(first_name, ' ', ISNULL(last_name, '')))) as full_name, email
            FROM customers WHERE deleted_at IS NULL AND phone LIKE @last10
            UNION ALL
            SELECT TOP 1 'Lead' as type, id, LTRIM(RTRIM(CONCAT(first_name, ' ', ISNULL(last_name, '')))) as full_name, email
            FROM leads WHERE deleted_at IS NULL AND phone LIKE @last10
          `);
        const matched = matchRes.recordset[0];
        if (matched) {
          return {
            ...row,
            resolved_customer_id: matched.type === 'Customer' ? matched.id : row.customer_id,
            resolved_lead_id: matched.type === 'Lead' ? matched.id : row.lead_id,
            contact_name: row.contact_name || matched.full_name,
            contact_email: row.contact_email || matched.email,
            customer_name: matched.type === 'Customer' && !row.customer_name ? matched.full_name : row.customer_name,
            customer_email: matched.type === 'Customer' && !row.customer_email ? matched.email : row.customer_email,
            lead_name: matched.type === 'Lead' && !row.lead_name ? matched.full_name : row.lead_name,
            lead_email: matched.type === 'Lead' && !row.lead_email ? matched.email : row.lead_email,
          };
        }
      } catch {}
      return row;
    })
  );

  sendPaginated(res, enrichedCalls, {
    page,
    limit,
    total: countResult.recordset[0]?.total ?? 0,
    totalPages: Math.ceil((countResult.recordset[0]?.total ?? 0) / limit),
  });
});

// Synchronize Call Detail Records (CDR), Click2Call Logs, Dialer Logs & Recordings from https://api.ivrsolutions.in
router.post('/sync-logs', requirePermission('calling', 'history', 'view'), async (req: Request, res: Response) => {
  if (!req.user) { sendError(res, 'Not authenticated', 401); return; }
  const pool = getPool();

  try {
    const todayStr = new Date().toISOString().split('T')[0];
    const pastWeekStr = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];

    const fromDate = (req.body.fromDate || pastWeekStr).toString().trim();
    const toDate = (req.body.toDate || todayStr).toString().trim();

    const [callLogs, ctcLogs, dialerLogs] = await Promise.all([
      ivrService.getCallLogs({ fromDate, toDate }),
      ivrService.getCTCLogs({ fromDate, toDate }),
      ivrService.getDialerLogs({ fromDate, toDate }),
    ]);

    const combinedLogs = [...callLogs, ...ctcLogs, ...dialerLogs];
    let syncedCount = 0;

    for (const log of combinedLogs) {
      if (!log.customerNumber && !log.callerNumber) continue;

      const customerPhone = (log.customerNumber || log.callerNumber || '').replace(/\D/g, '');
      const callStatus = (log.status || 'completed').toLowerCase();
      const ivrCallId = log.callId || `IVR-${customerPhone}-${log.startTime || Date.now()}`;

      const existing = await pool
        .request()
        .input('ivr_call_id', sql.NVarChar, ivrCallId)
        .query<{ id: string }>('SELECT id FROM calls WHERE ivr_call_id = @ivr_call_id');

      if (existing.recordset.length > 0) {
        await pool
          .request()
          .input('id', sql.UniqueIdentifier, existing.recordset[0].id)
          .input('duration', sql.Int, log.duration || 0)
          .input('status', sql.NVarChar, callStatus)
          .input('recording_url', sql.NVarChar, log.recordingUrl || null)
          .input('did_number', sql.NVarChar, log.did || null)
          .input('dtmf_input', sql.NVarChar, log.dtmfInput || null)
          .query(`
            UPDATE calls
            SET duration = CASE WHEN @duration > 0 THEN @duration ELSE duration END,
                status = @status,
                recording_url = ISNULL(@recording_url, recording_url),
                did_number = ISNULL(@did_number, did_number),
                dtmf_input = ISNULL(@dtmf_input, dtmf_input)
            WHERE id = @id
          `);
        syncedCount++;
      } else {
        const searchDigits = getLast10(customerPhone);
        let match: { type: string; id: string } | undefined;
        if (searchDigits.length >= 7) {
          const matchRes = await pool
            .request()
            .input('phone', sql.NVarChar, searchDigits)
            .query<{ type: string; id: string }>(`
              SELECT TOP 1 'customer' as type, id FROM customers WHERE phone LIKE '%' + @phone AND deleted_at IS NULL
              UNION ALL
              SELECT TOP 1 'lead' as type, id FROM leads WHERE phone LIKE '%' + @phone AND deleted_at IS NULL
            `);
          match = matchRes.recordset[0];
        }

        // Resolve assigned agent by extension if available
        let assignedUserId: string = req.user.userId;
        if (log.agentExtension) {
          const extMatch = await pool
            .request()
            .input('ext', sql.NVarChar, log.agentExtension)
            .query<{ id: string }>('SELECT TOP 1 id FROM users WHERE ivr_extension = @ext AND deleted_at IS NULL');
          if (extMatch.recordset[0]?.id) assignedUserId = extMatch.recordset[0].id;
        }

        const initiatedAt = log.startTime && !isNaN(new Date(log.startTime).getTime()) ? new Date(log.startTime) : new Date();

        await pool
          .request()
          .input('ivr_call_id', sql.NVarChar, ivrCallId)
          .input('caller_number', sql.NVarChar, log.callerNumber || log.agentExtension || 'Agent')
          .input('customer_number', sql.NVarChar, log.customerNumber || customerPhone)
          .input('did_number', sql.NVarChar, log.did || null)
          .input('direction', sql.NVarChar, log.direction || 'outbound')
          .input('call_type', sql.NVarChar, log.callType || (log.direction === 'inbound' ? 'Incoming' : 'Outgoing'))
          .input('status', sql.NVarChar, callStatus)
          .input('duration', sql.Int, log.duration || 0)
          .input('recording_url', sql.NVarChar, log.recordingUrl || null)
          .input('dtmf_input', sql.NVarChar, log.dtmfInput || null)
          .input('lead_id', sql.UniqueIdentifier, match?.type === 'lead' ? match.id : null)
          .input('customer_id', sql.UniqueIdentifier, match?.type === 'customer' ? match.id : null)
          .input('assigned_to', sql.UniqueIdentifier, assignedUserId)
          .input('initiated_at', sql.DateTime2, initiatedAt)
          .query(`
            INSERT INTO calls (ivr_call_id, caller_number, customer_number, did_number, direction, call_type, status, duration, recording_url, dtmf_input, lead_id, customer_id, assigned_to, initiated_at)
            VALUES (@ivr_call_id, @caller_number, @customer_number, @did_number, @direction, @call_type, @status, @duration, @recording_url, @dtmf_input, @lead_id, @customer_id, @assigned_to, @initiated_at)
          `);
        syncedCount++;
      }
    }

    sendSuccess(
      res,
      { syncedCount, totalFetched: combinedLogs.length },
      `Successfully synced ${syncedCount} call records & recordings (${callLogs.length} CDR, ${ctcLogs.length} C2C, ${dialerLogs.length} Dialer)`
    );
  } catch (err: any) {
    sendError(res, 'Failed to sync call logs: ' + err.message, 500);
  }
});

// Register Webhook URL with IVR Solutions
router.post('/register-webhook', requirePermission('calling', 'ivr-settings', 'edit'), async (req: Request, res: Response) => {
  const webhookUrl = req.body.webhookUrl || 'https://crm.automationcafe.in/api/v1/calls/webhook';
  const result = await ivrService.registerWebhook(webhookUrl, req.body.secretKey);
  if (result.success) {
    sendSuccess(res, result, result.message);
  } else {
    sendError(res, result.message, 400);
  }
});

// IVR Solutions Real-Time Webhook (Handles Inbound calls, Hangup events, DTMF, Recordings, and CDR updates)
export const handleWebhook = async (req: Request, res: Response) => {
  const pool = getPool();
  const payload = { ...req.query, ...req.body };

  // Record incoming webhook payload in ivr_api_logs
  try {
    await pool
      .request()
      .input('log_type', sql.NVarChar, 'webhook')
      .input('endpoint', sql.NVarChar, '/api/v1/calls/webhook')
      .input('method', sql.NVarChar, req.method)
      .input('request_payload', sql.NVarChar, JSON.stringify(payload).slice(0, 4000))
      .input('response_payload', sql.NVarChar, '{"received":true}')
      .input('status_code', sql.Int, 200)
      .query(`
        INSERT INTO ivr_api_logs (log_type, endpoint, method, request_payload, response_payload, status_code)
        VALUES (@log_type, @endpoint, @method, @request_payload, @response_payload, @status_code)
      `);
  } catch {}

  try {
    const callerNumber = (payload.caller_no || payload.client_no || payload.from || payload.phone || payload.caller || '').toString().trim();
    const did = (payload.did || payload.did_no || payload.to || payload.did_number || '').toString().trim();
    const ivrCallId = payload.call_id || payload.recordid || payload.logid || payload.unique_id || payload.CallId || null;
    const duration = typeof payload.duration === 'number'
      ? payload.duration
      : parseInt(payload.duration || payload.call_duration || '0', 10) || 0;
    const ivrDuration = parseInt(payload.ivr_duration || '0', 10) || 0;
    const ringDuration = parseInt(payload.ring_duration || '0', 10) || 0;
    const recordingUrl = payload.recording_url || payload.recording || payload.record_file || null;
    const status = (payload.call_status || payload.status || payload.event || payload.disposition || 'answered').toString().toLowerCase();
    const direction = (payload.direction || (String(payload.call_type || '').toLowerCase().includes('out') ? 'outbound' : 'inbound')).toString().toLowerCase();
    const callType = (payload.call_type || (direction === 'inbound' ? 'Incoming' : 'Outgoing')).toString();
    const dtmfInput = payload.dtmf_input || payload.dtmf || null;
    const disconnectedBy = payload.disconnected_by || null;
    const callFlowName = payload.call_flow || payload.last_flow || null;
    const extNo = (payload.ext_no || payload.agent_ext || '').toString().trim();

    // Match assigned agent by extension if present
    let matchedAgentId: string | null = null;
    let matchedAgentName: string | null = null;
    if (extNo) {
      const agentRes = await pool
        .request()
        .input('ext', sql.NVarChar, extNo)
        .query<{ id: string; name: string }>(`
          SELECT TOP 1 id, CONCAT(first_name, ' ', last_name) as name
          FROM users WHERE (ivr_extension = @ext OR RIGHT(ivr_extension, 3) = RIGHT(@ext, 3)) AND deleted_at IS NULL
        `);
      if (agentRes.recordset[0]) {
        matchedAgentId = agentRes.recordset[0].id;
        matchedAgentName = agentRes.recordset[0].name;
      }
    }

    // 1. Update existing call if ivrCallId matches
    if (ivrCallId) {
      const existing = await pool
        .request()
        .input('ivr_call_id', sql.NVarChar, String(ivrCallId))
        .query<{ id: string; assigned_to: string }>('SELECT id, assigned_to FROM calls WHERE ivr_call_id = @ivr_call_id');

      if (existing.recordset.length > 0) {
        const callRecordId = existing.recordset[0].id;
        await pool
          .request()
          .input('id', sql.UniqueIdentifier, callRecordId)
          .input('status', sql.NVarChar, status)
          .input('duration', sql.Int, duration)
          .input('ivr_duration', sql.Int, ivrDuration)
          .input('ring_duration', sql.Int, ringDuration)
          .input('recording_url', sql.NVarChar, recordingUrl)
          .input('dtmf_input', sql.NVarChar, dtmfInput)
          .input('disconnected_by', sql.NVarChar, disconnectedBy)
          .input('call_flow_name', sql.NVarChar, callFlowName)
          .input('ended_at', sql.DateTime2, ['completed', 'answered', 'missed', 'failed', 'hangup'].includes(status) ? new Date() : null)
          .query(`
            UPDATE calls
            SET status = @status,
                duration = CASE WHEN @duration > 0 THEN @duration ELSE duration END,
                ivr_duration = CASE WHEN @ivr_duration > 0 THEN @ivr_duration ELSE ivr_duration END,
                ring_duration = CASE WHEN @ring_duration > 0 THEN @ring_duration ELSE ring_duration END,
                recording_url = ISNULL(@recording_url, recording_url),
                dtmf_input = ISNULL(@dtmf_input, dtmf_input),
                disconnected_by = ISNULL(@disconnected_by, disconnected_by),
                call_flow_name = ISNULL(@call_flow_name, call_flow_name),
                ended_at = ISNULL(@ended_at, ended_at)
            WHERE id = @id
          `);

        broadcastCallEvent(
          {
            id: callRecordId,
            ivr_call_id: ivrCallId,
            direction,
            call_type: callType,
            did_number: did,
            caller_number: callerNumber,
            agent_name: matchedAgentName,
            status,
            duration,
            recording_url: recordingUrl,
            dtmf_input: dtmfInput,
            initiated_at: new Date().toISOString(),
          },
          matchedAgentId || existing.recordset[0].assigned_to
        );

        res.status(200).json({ received: true, updated: true });
        return;
      }
    }

    // 2. Otherwise insert new call record
    if (callerNumber || did) {
      const searchDigits = getLast10(callerNumber);
      let match: { type: string; id: string; name: string } | undefined;
      if (searchDigits.length >= 7) {
        const matchResult = await pool
          .request()
          .input('phone', sql.NVarChar, searchDigits)
          .query<{ type: string; id: string; name: string }>(`
            SELECT TOP 1 'customer' as type, id, first_name + ISNULL(' ' + last_name, '') as name
            FROM customers WHERE phone LIKE '%' + @phone AND deleted_at IS NULL
            UNION ALL
            SELECT TOP 1 'lead' as type, id, first_name + ISNULL(' ' + last_name, '') as name
            FROM leads WHERE phone LIKE '%' + @phone AND deleted_at IS NULL
          `);
        match = matchResult.recordset[0];
      }

      // Check blocklist
      let isBlocked = false;
      if (searchDigits.length >= 7) {
        const bRes = await pool
          .request()
          .input('phone', sql.NVarChar, searchDigits)
          .query<{ id: string }>("SELECT TOP 1 id FROM ivr_blocked_numbers WHERE is_active = 1 AND phone LIKE '%' + @phone");
        isBlocked = Boolean(bRes.recordset[0]);
      }

      const inserted = await pool
        .request()
        .input('ivr_call_id', sql.NVarChar, ivrCallId ? String(ivrCallId) : null)
        .input('caller_number', sql.NVarChar, callerNumber || null)
        .input('customer_number', sql.NVarChar, did || null)
        .input('did_number', sql.NVarChar, did || null)
        .input('direction', sql.NVarChar, direction)
        .input('call_type', sql.NVarChar, callType)
        .input('status', sql.NVarChar, status)
        .input('duration', sql.Int, duration)
        .input('ivr_duration', sql.Int, ivrDuration)
        .input('ring_duration', sql.Int, ringDuration)
        .input('recording_url', sql.NVarChar, recordingUrl)
        .input('dtmf_input', sql.NVarChar, dtmfInput)
        .input('disconnected_by', sql.NVarChar, disconnectedBy)
        .input('call_flow_name', sql.NVarChar, callFlowName)
        .input('call_tag', sql.NVarChar, isBlocked ? 'Blocked' : null)
        .input('lead_id', sql.UniqueIdentifier, match?.type === 'lead' ? match.id : null)
        .input('customer_id', sql.UniqueIdentifier, match?.type === 'customer' ? match.id : null)
        .input('assigned_to', sql.UniqueIdentifier, matchedAgentId)
        .input('initiated_at', sql.DateTime2, new Date())
        .query<{ id: string }>(`
          INSERT INTO calls (ivr_call_id, caller_number, customer_number, did_number, direction, call_type, status, duration, ivr_duration, ring_duration, recording_url, dtmf_input, disconnected_by, call_flow_name, call_tag, lead_id, customer_id, assigned_to, initiated_at)
          OUTPUT INSERTED.id
          VALUES (@ivr_call_id, @caller_number, @customer_number, @did_number, @direction, @call_type, @status, @duration, @ivr_duration, @ring_duration, @recording_url, @dtmf_input, @disconnected_by, @call_flow_name, @call_tag, @lead_id, @customer_id, @assigned_to, @initiated_at)
        `);

      broadcastCallEvent(
        {
          id: inserted.recordset[0]?.id,
          ivr_call_id: ivrCallId,
          direction,
          call_type: callType,
          did_number: did,
          caller_number: callerNumber,
          contact_name: match?.name || callerNumber,
          agent_name: matchedAgentName,
          status,
          duration,
          recording_url: recordingUrl,
          initiated_at: new Date().toISOString(),
        },
        matchedAgentId
      );
    }

    res.status(200).json({ received: true });
  } catch (err: any) {
    logger.warn('IVR Webhook processing warning', { error: err.message });
    res.status(200).json({ received: true });
  }
};

router.post('/webhook', handleWebhook);
router.get('/webhook', handleWebhook);

// IVR Solutions gateway health check
router.get('/health', requirePermission('calling', 'ivr-settings', 'view'), async (req: Request, res: Response) => {
  const result = await ivrService.testConnection();
  sendSuccess(res, result, result.connected ? 'IVR connected successfully' : result.message);
});

export default router;
