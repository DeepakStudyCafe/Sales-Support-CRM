import { Router, Request, Response } from 'express';
import { getPool, sql } from '../config/database';
import { env } from '../config/environment';
import { ensureIvrSchema, getCallsColumnSupport, getLastIvrSchemaError } from '../config/ivrSchema';
import { sendSuccess, sendError } from '../utils/response';
import { requirePermission } from '../middleware/permission.middleware';
import { ivrService } from '../integrations/ivr.service';
import { ivrPortalSyncService } from '../integrations/ivrPortalSync.service';
import { syncIvrCallLogs } from '../jobs/ivrSync.job';
import { emitToRole } from '../events/socket.server';
import { parseDateFrom, parseDateTo } from '../utils/date';
import { invalidateCallAnalyticsCache } from '../utils/callAnalyticsCache';
import {
  canonicalizeAgentCandidate,
  extractAgentNamesFromToken,
  normalizeAgentWhitespace,
  splitFullName,
} from '../utils/agentDirectory';

const router = Router();

const isUuid = (val?: string | null): boolean =>
  !!val && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val);

const getLast10 = (phone?: string | null): string => {
  const digits = String(phone || '').replace(/\D/g, '');
  return digits.length >= 10 ? digits.slice(-10) : digits;
};

const toJsonStr = (val: unknown, fallback: string | null = null): string | null => {
  if (val === undefined || val === null || val === '') return fallback;
  return typeof val === 'string' ? val : JSON.stringify(val);
};

async function safeIvrQuery<T = any>(
  pool: ReturnType<typeof getPool>,
  querySql: string,
  fallback: T[] = []
): Promise<{ rows: T[]; error?: string }> {
  try {
    const r = await pool.request().query<T>(querySql);
    return { rows: r.recordset || [] };
  } catch (err: any) {
    if (/Invalid object name/i.test(String(err?.message || ''))) {
      await ensureIvrSchema(true);
      try {
        const retry = await pool.request().query<T>(querySql);
        return { rows: retry.recordset || [] };
      } catch (retryErr: any) {
        return { rows: fallback, error: retryErr?.message };
      }
    }
    return { rows: fallback, error: err?.message };
  }
}

// =========================================================================
// 1. DID NUMBERS & OPERATING HOURS
// =========================================================================

router.get('/dids', requirePermission('calling', 'ivr-settings', 'view'), async (_req: Request, res: Response) => {
  try {
    const pool = getPool();
    const result = await pool.request().query(`
      SELECT d.*,
        wf.name as working_flow_name,
        nwf.name as non_working_flow_name,
        bf.name as break_flow_name,
        hf.name as holiday_flow_name
      FROM ivr_dids d
      LEFT JOIN ivr_call_flows wf ON d.working_hours_flow_id = wf.id
      LEFT JOIN ivr_call_flows nwf ON d.non_working_flow_id = nwf.id
      LEFT JOIN ivr_call_flows bf ON d.break_hours_flow_id = bf.id
      LEFT JOIN ivr_call_flows hf ON d.holiday_flow_id = hf.id
      ORDER BY d.created_at DESC
    `);
    sendSuccess(res, result.recordset);
  } catch (err: any) {
    sendError(res, err.message, 500);
  }
});

router.post('/dids', requirePermission('calling', 'ivr-settings', 'edit'), async (req: Request, res: Response) => {
  const b = req.body || {};
  const didNumber = b.didNumber ?? b.did_number;
  const label = b.label;
  const region = b.region;
  const timezone = b.timezone;
  const workingHoursFlowId = b.workingHoursFlowId ?? b.working_hours_flow_id ?? null;
  const nonWorkingFlowId = b.nonWorkingFlowId ?? b.non_working_flow_id ?? null;
  const breakHoursFlowId = b.breakHoursFlowId ?? b.break_hours_flow_id ?? null;
  const holidayFlowId = b.holidayFlowId ?? b.holiday_flow_id ?? null;
  const scheduleJson = toJsonStr(b.scheduleJson ?? b.schedule_json);
  const holidaysJson = toJsonStr(b.holidaysJson ?? b.holidays_json);
  const forwardingType = b.forwardingType ?? b.forwarding_type ?? 'none';
  const forwardingTarget = b.forwardingTarget ?? b.forwarding_target ?? null;

  if (!didNumber || !String(didNumber).trim()) {
    sendError(res, 'DID number is required', 400);
    return;
  }

  try {
    const pool = getPool();
    const result = await pool
      .request()
      .input('did_number', sql.NVarChar, String(didNumber).trim())
      .input('label', sql.NVarChar, label || 'Primary Virtual Number')
      .input('region', sql.NVarChar, region || 'India')
      .input('timezone', sql.NVarChar, timezone || 'Asia/Kolkata')
      .input('working_hours_flow_id', sql.UniqueIdentifier, isUuid(workingHoursFlowId) ? workingHoursFlowId : null)
      .input('non_working_flow_id', sql.UniqueIdentifier, isUuid(nonWorkingFlowId) ? nonWorkingFlowId : null)
      .input('break_hours_flow_id', sql.UniqueIdentifier, isUuid(breakHoursFlowId) ? breakHoursFlowId : null)
      .input('holiday_flow_id', sql.UniqueIdentifier, isUuid(holidayFlowId) ? holidayFlowId : null)
      .input('schedule_json', sql.NVarChar, scheduleJson)
      .input('holidays_json', sql.NVarChar, holidaysJson)
      .input('forwarding_type', sql.NVarChar, forwardingType)
      .input('forwarding_target', sql.NVarChar, forwardingTarget)
      .query(`
        IF NOT EXISTS (SELECT 1 FROM ivr_dids WHERE did_number = @did_number)
          INSERT INTO ivr_dids (did_number, label, region, timezone, working_hours_flow_id, non_working_flow_id, break_hours_flow_id, holiday_flow_id, schedule_json, holidays_json, forwarding_type, forwarding_target)
          OUTPUT INSERTED.*
          VALUES (@did_number, @label, @region, @timezone, @working_hours_flow_id, @non_working_flow_id, @break_hours_flow_id, @holiday_flow_id, @schedule_json, @holidays_json, @forwarding_type, @forwarding_target)
        ELSE
          UPDATE ivr_dids SET
            label = @label,
            region = @region,
            timezone = @timezone,
            working_hours_flow_id = @working_hours_flow_id,
            non_working_flow_id = @non_working_flow_id,
            break_hours_flow_id = @break_hours_flow_id,
            holiday_flow_id = @holiday_flow_id,
            schedule_json = ISNULL(@schedule_json, schedule_json),
            holidays_json = ISNULL(@holidays_json, holidays_json),
            forwarding_type = @forwarding_type,
            forwarding_target = @forwarding_target,
            updated_at = GETUTCDATE()
          OUTPUT INSERTED.*
          WHERE did_number = @did_number
      `);
    sendSuccess(res, result.recordset[0], 'DID number saved');
  } catch (err: any) {
    sendError(res, err.message, 500);
  }
});

router.put('/dids/:id', requirePermission('calling', 'ivr-settings', 'edit'), async (req: Request, res: Response) => {
  if (!isUuid(req.params.id)) {
    sendError(res, 'Invalid DID ID format', 400);
    return;
  }
  const b = req.body || {};
  const label = b.label;
  const region = b.region;
  const timezone = b.timezone;
  const isActive = b.isActive ?? b.is_active;
  const workingHoursFlowId = b.workingHoursFlowId ?? b.working_hours_flow_id ?? null;
  const nonWorkingFlowId = b.nonWorkingFlowId ?? b.non_working_flow_id ?? null;
  const breakHoursFlowId = b.breakHoursFlowId ?? b.break_hours_flow_id ?? null;
  const holidayFlowId = b.holidayFlowId ?? b.holiday_flow_id ?? null;
  const scheduleJson = toJsonStr(b.scheduleJson ?? b.schedule_json);
  const holidaysJson = toJsonStr(b.holidaysJson ?? b.holidays_json);
  const forwardingType = b.forwardingType ?? b.forwarding_type ?? 'none';
  const forwardingTarget = b.forwardingTarget ?? b.forwarding_target ?? null;

  try {
    const pool = getPool();
    await pool
      .request()
      .input('id', sql.UniqueIdentifier, req.params.id)
      .input('label', sql.NVarChar, label ?? null)
      .input('region', sql.NVarChar, region ?? null)
      .input('timezone', sql.NVarChar, timezone ?? 'Asia/Kolkata')
      .input('is_active', sql.Bit, isActive !== undefined ? (isActive ? 1 : 0) : 1)
      .input('working_hours_flow_id', sql.UniqueIdentifier, isUuid(workingHoursFlowId) ? workingHoursFlowId : null)
      .input('non_working_flow_id', sql.UniqueIdentifier, isUuid(nonWorkingFlowId) ? nonWorkingFlowId : null)
      .input('break_hours_flow_id', sql.UniqueIdentifier, isUuid(breakHoursFlowId) ? breakHoursFlowId : null)
      .input('holiday_flow_id', sql.UniqueIdentifier, isUuid(holidayFlowId) ? holidayFlowId : null)
      .input('schedule_json', sql.NVarChar, scheduleJson)
      .input('holidays_json', sql.NVarChar, holidaysJson)
      .input('forwarding_type', sql.NVarChar, forwardingType)
      .input('forwarding_target', sql.NVarChar, forwardingTarget)
      .query(`
        UPDATE ivr_dids SET
          label = ISNULL(@label, label),
          region = ISNULL(@region, region),
          timezone = @timezone,
          is_active = @is_active,
          working_hours_flow_id = @working_hours_flow_id,
          non_working_flow_id = @non_working_flow_id,
          break_hours_flow_id = @break_hours_flow_id,
          holiday_flow_id = @holiday_flow_id,
          schedule_json = ISNULL(@schedule_json, schedule_json),
          holidays_json = ISNULL(@holidays_json, holidays_json),
          forwarding_type = @forwarding_type,
          forwarding_target = @forwarding_target,
          updated_at = GETUTCDATE()
        WHERE id = @id
      `);
    sendSuccess(res, null, 'DID configuration updated');
  } catch (err: any) {
    sendError(res, err.message, 500);
  }
});

router.delete('/dids/:id', requirePermission('calling', 'ivr-settings', 'edit'), async (req: Request, res: Response) => {
  if (!isUuid(req.params.id)) { sendError(res, 'Invalid DID ID', 400); return; }
  try {
    const pool = getPool();
    await pool.request().input('id', sql.UniqueIdentifier, req.params.id).query('DELETE FROM ivr_dids WHERE id = @id');
    sendSuccess(res, null, 'DID removed');
  } catch (err: any) {
    sendError(res, err.message, 500);
  }
});

router.post('/dids/sync', requirePermission('calling', 'ivr-settings', 'edit'), async (_req: Request, res: Response) => {
  try {
    const pool = getPool();
    const providerDids = await ivrService.getDids();
    let count = 0;

    for (const d of providerDids) {
      const isStr = typeof d === 'string';
      const didNum = isStr ? d.trim() : String(d?.did_number || d?.did_no || d?.did || d?.number || '').trim();
      if (!didNum) continue;
      const label = isStr ? 'IVR Virtual Number' : String(d.label || d.did_alias || d.name || d.title || 'IVR Virtual Number');
      const region = isStr ? 'India' : String(d.region || d.circle || 'India');
      const scheduleJson = !isStr && d.settings ? JSON.stringify(d.settings) : null;

      await pool
        .request()
        .input('did_number', sql.NVarChar, didNum)
        .input('label', sql.NVarChar, label)
        .input('region', sql.NVarChar, region)
        .input('schedule_json', sql.NVarChar, scheduleJson)
        .query(`
          IF NOT EXISTS (SELECT 1 FROM ivr_dids WHERE did_number = @did_number)
            INSERT INTO ivr_dids (did_number, label, region, schedule_json)
            VALUES (@did_number, @label, @region, @schedule_json)
        `);
      count++;
    }

    sendSuccess(res, { synced: count, providerCount: providerDids.length }, `Synced ${count} DID numbers from IVR Solutions`);
  } catch (err: any) {
    sendError(res, err.message, 500);
  }
});

// =========================================================================
// 2. CALL ROUTER RULES
// =========================================================================

router.get('/call-routers', requirePermission('calling', 'ivr-settings', 'view'), async (_req: Request, res: Response) => {
  try {
    const pool = getPool();
    const resDb = await pool.request().query('SELECT * FROM ivr_call_routers ORDER BY priority ASC, created_at DESC');
    sendSuccess(res, resDb.recordset);
  } catch (err: any) {
    sendError(res, err.message, 500);
  }
});

router.post('/call-routers', requirePermission('calling', 'ivr-settings', 'edit'), async (req: Request, res: Response) => {
  const b = req.body || {};
  const callerNumber = b.callerNumber ?? b.caller_number;
  const didNumber = b.didNumber ?? b.did_number;
  const actionType = b.actionType ?? b.action_type;
  const actionValue = b.actionValue ?? b.action_value;
  const priority = b.priority ?? 1;

  if (!callerNumber || !actionType || !actionValue) {
    sendError(res, 'Caller number, action type and target value are required', 400);
    return;
  }
  try {
    const pool = getPool();
    const result = await pool
      .request()
      .input('caller_number', sql.NVarChar, String(callerNumber).trim())
      .input('did_number', sql.NVarChar, didNumber ? String(didNumber).trim() : null)
      .input('action_type', sql.NVarChar, String(actionType))
      .input('action_value', sql.NVarChar, String(actionValue).trim())
      .input('priority', sql.Int, Number(priority || 1))
      .query(`
        INSERT INTO ivr_call_routers (caller_number, did_number, action_type, action_value, priority)
        OUTPUT INSERTED.*
        VALUES (@caller_number, @did_number, @action_type, @action_value, @priority)
      `);
    sendSuccess(res, result.recordset[0], 'Call routing rule created', 201);
  } catch (err: any) {
    sendError(res, err.message, 500);
  }
});

router.delete('/call-routers/:id', requirePermission('calling', 'ivr-settings', 'edit'), async (req: Request, res: Response) => {
  if (!isUuid(req.params.id)) { sendError(res, 'Invalid router rule ID', 400); return; }
  try {
    const pool = getPool();
    await pool.request().input('id', sql.UniqueIdentifier, req.params.id).query('DELETE FROM ivr_call_routers WHERE id = @id');
    sendSuccess(res, null, 'Routing rule deleted');
  } catch (err: any) {
    sendError(res, err.message, 500);
  }
});

// =========================================================================
// 3. CALL FLOWS (BASIC & ADVANCE BUILDER)
// =========================================================================

const handleListCallFlows = async (_req: Request, res: Response) => {
  try {
    const pool = getPool();
    const result = await pool.request().query(`
      SELECT cf.*, a.name as welcome_audio_name
      FROM ivr_call_flows cf
      LEFT JOIN ivr_audio_library a ON cf.welcome_audio_id = a.id
      ORDER BY cf.created_at DESC
    `);
    sendSuccess(res, result.recordset);
  } catch (err: any) {
    sendError(res, err.message, 500);
  }
};

router.get('/call-flows', requirePermission('calling', 'ivr-settings', 'view'), handleListCallFlows);
router.get('/flows', requirePermission('calling', 'ivr-settings', 'view'), handleListCallFlows);

router.post('/call-flows', requirePermission('calling', 'ivr-settings', 'edit'), async (req: Request, res: Response) => {
  const b = req.body || {};
  const name = b.name;
  const description = b.description ?? null;
  const flowType = b.flowType ?? b.flow_type ?? 'basic';
  const welcomeAudioId = b.welcomeAudioId ?? b.welcome_audio_id ?? null;
  const hasMenu = b.hasMenu ?? b.has_menu ?? false;
  const routingTargetType = b.routingTargetType ?? b.routing_target_type ?? 'department';
  const routingTargetValue = b.routingTargetValue ?? b.routing_target_value ?? null;
  const nodesJson = toJsonStr(b.nodesJson ?? b.nodes_json);
  const edgesJson = toJsonStr(b.edgesJson ?? b.edges_json);
  const triggerKeywords = b.triggerKeywords ?? b.trigger_keywords ?? null;

  if (!name || !String(name).trim()) { sendError(res, 'Flow name is required', 400); return; }

  try {
    const pool = getPool();
    const providerRes = await ivrService.createCallFlow({
      name: String(name).trim(),
      flow_type: flowType,
      routing_target_type: routingTargetType,
      routing_target_value: routingTargetValue,
    });

    const extId = providerRes.success ? (providerRes.data?.flow_id || providerRes.data?.id || null) : null;
    const result = await pool
      .request()
      .input('external_flow_id', sql.NVarChar, extId ? String(extId) : null)
      .input('name', sql.NVarChar, String(name).trim())
      .input('description', sql.NVarChar, description)
      .input('flow_type', sql.NVarChar, String(flowType))
      .input('welcome_audio_id', sql.UniqueIdentifier, isUuid(welcomeAudioId) ? welcomeAudioId : null)
      .input('has_menu', sql.Bit, hasMenu ? 1 : 0)
      .input('routing_target_type', sql.NVarChar, String(routingTargetType))
      .input('routing_target_value', sql.NVarChar, routingTargetValue ? String(routingTargetValue) : null)
      .input('nodes_json', sql.NVarChar, nodesJson)
      .input('edges_json', sql.NVarChar, edgesJson)
      .input('trigger_keywords', sql.NVarChar, triggerKeywords)
      .input('created_by', sql.UniqueIdentifier, req.user?.userId || null)
      .query(`
        INSERT INTO ivr_call_flows (external_flow_id, name, description, flow_type, welcome_audio_id, has_menu, routing_target_type, routing_target_value, nodes_json, edges_json, trigger_keywords, created_by)
        OUTPUT INSERTED.*
        VALUES (@external_flow_id, @name, @description, @flow_type, @welcome_audio_id, @has_menu, @routing_target_type, @routing_target_value, @nodes_json, @edges_json, @trigger_keywords, @created_by)
      `);

    sendSuccess(
      res,
      { ...result.recordset[0], providerSynced: providerRes.success, providerMessage: providerRes.message },
      'Call flow created',
      201
    );
  } catch (err: any) {
    sendError(res, err.message, 500);
  }
});

router.put('/call-flows/:id', requirePermission('calling', 'ivr-settings', 'edit'), async (req: Request, res: Response) => {
  if (!isUuid(req.params.id)) { sendError(res, 'Invalid call flow ID', 400); return; }
  const b = req.body || {};
  const name = b.name;
  const description = b.description ?? null;
  const flowType = b.flowType ?? b.flow_type ?? 'basic';
  const welcomeAudioId = b.welcomeAudioId ?? b.welcome_audio_id ?? null;
  const hasMenu = b.hasMenu ?? b.has_menu ?? false;
  const routingTargetType = b.routingTargetType ?? b.routing_target_type ?? 'department';
  const routingTargetValue = b.routingTargetValue ?? b.routing_target_value ?? null;
  const nodesJson = toJsonStr(b.nodesJson ?? b.nodes_json);
  const edgesJson = toJsonStr(b.edgesJson ?? b.edges_json);
  const triggerKeywords = b.triggerKeywords ?? b.trigger_keywords ?? null;
  const isActive = b.isActive ?? b.is_active;

  try {
    const pool = getPool();
    await pool
      .request()
      .input('id', sql.UniqueIdentifier, req.params.id)
      .input('name', sql.NVarChar, name ?? null)
      .input('description', sql.NVarChar, description)
      .input('flow_type', sql.NVarChar, String(flowType))
      .input('welcome_audio_id', sql.UniqueIdentifier, isUuid(welcomeAudioId) ? welcomeAudioId : null)
      .input('has_menu', sql.Bit, hasMenu ? 1 : 0)
      .input('routing_target_type', sql.NVarChar, String(routingTargetType))
      .input('routing_target_value', sql.NVarChar, routingTargetValue ? String(routingTargetValue) : null)
      .input('nodes_json', sql.NVarChar, nodesJson)
      .input('edges_json', sql.NVarChar, edgesJson)
      .input('trigger_keywords', sql.NVarChar, triggerKeywords)
      .input('is_active', sql.Bit, isActive !== undefined ? (isActive ? 1 : 0) : 1)
      .query(`
        UPDATE ivr_call_flows SET
          name = ISNULL(@name, name),
          description = @description,
          flow_type = @flow_type,
          welcome_audio_id = @welcome_audio_id,
          has_menu = @has_menu,
          routing_target_type = @routing_target_type,
          routing_target_value = @routing_target_value,
          nodes_json = ISNULL(@nodes_json, nodes_json),
          edges_json = ISNULL(@edges_json, edges_json),
          trigger_keywords = @trigger_keywords,
          is_active = @is_active,
          updated_at = GETUTCDATE()
        WHERE id = @id
      `);
    sendSuccess(res, null, 'Call flow updated');
  } catch (err: any) {
    sendError(res, err.message, 500);
  }
});

router.delete('/call-flows/:id', requirePermission('calling', 'ivr-settings', 'edit'), async (req: Request, res: Response) => {
  if (!isUuid(req.params.id)) { sendError(res, 'Invalid call flow ID', 400); return; }
  try {
    const pool = getPool();
    await pool.request().input('id', sql.UniqueIdentifier, req.params.id).query('DELETE FROM ivr_call_flows WHERE id = @id');
    sendSuccess(res, null, 'Call flow deleted');
  } catch (err: any) {
    sendError(res, err.message, 500);
  }
});

router.post('/call-flows/sync', requirePermission('calling', 'ivr-settings', 'edit'), async (req: Request, res: Response) => {
  try {
    const pool = getPool();
    const flows = await ivrService.getCallFlows();
    let synced = 0;

    for (const f of flows) {
      const extId = String(f.id || f.flow_id || '');
      const name = String(f.name || f.flow_name || f.title || `Flow ${extId}`);
      if (!name) continue;
      await pool
        .request()
        .input('external_flow_id', sql.NVarChar, extId || name)
        .input('name', sql.NVarChar, name)
        .input('flow_type', sql.NVarChar, String(f.flow_type || f.type || 'basic').toLowerCase())
        .input('created_by', sql.UniqueIdentifier, req.user?.userId || null)
        .query(`
          IF NOT EXISTS (SELECT 1 FROM ivr_call_flows WHERE external_flow_id = @external_flow_id OR name = @name)
            INSERT INTO ivr_call_flows (external_flow_id, name, flow_type, created_by)
            VALUES (@external_flow_id, @name, @flow_type, @created_by)
        `);
      synced++;
    }

    sendSuccess(res, { synced, total: flows.length }, `Synced ${synced} call flows from IVR Solutions`);
  } catch (err: any) {
    sendError(res, err.message, 500);
  }
});

// =========================================================================
// 4. IVR DEPARTMENTS & CALL QUEUES
// =========================================================================

router.get('/departments', requirePermission('calling', 'ivr-settings', 'view'), async (_req: Request, res: Response) => {
  try {
    const pool = getPool();
    const resDb = await pool.request().query(`
      SELECT d.*, CONCAT(u.first_name, ' ', u.last_name) as reporting_manager_name
      FROM ivr_departments d
      LEFT JOIN users u ON d.reporting_manager_id = u.id
      ORDER BY d.created_at DESC
    `);
    sendSuccess(res, resDb.recordset);
  } catch (err: any) {
    sendError(res, err.message, 500);
  }
});

router.post('/departments', requirePermission('calling', 'ivr-settings', 'edit'), async (req: Request, res: Response) => {
  const b = req.body || {};
  const name = b.name;
  const description = b.description ?? null;
  const callType = b.callType ?? b.call_type ?? 'Parallel';
  const stickyAgent = b.stickyAgent ?? b.sticky_agent ?? false;
  const ringingTime = b.ringingTime ?? b.ringing_time ?? 30;
  const rawAgentIds = b.agentIds ?? b.agent_ids_json ?? [];
  const reportingManagerId = b.reportingManagerId ?? b.reporting_manager_id ?? null;

  if (!name || !String(name).trim()) { sendError(res, 'Department name required', 400); return; }

  try {
    const pool = getPool();
    const agentIdsJson = typeof rawAgentIds === 'string' ? rawAgentIds : JSON.stringify(rawAgentIds);
    const result = await pool
      .request()
      .input('name', sql.NVarChar, String(name).trim())
      .input('description', sql.NVarChar, description)
      .input('call_type', sql.NVarChar, String(callType))
      .input('sticky_agent', sql.Bit, stickyAgent ? 1 : 0)
      .input('ringing_time', sql.Int, Number(ringingTime || 30))
      .input('agent_ids_json', sql.NVarChar, agentIdsJson)
      .input('reporting_manager_id', sql.UniqueIdentifier, isUuid(reportingManagerId) ? reportingManagerId : null)
      .query(`
        INSERT INTO ivr_departments (name, description, call_type, sticky_agent, ringing_time, agent_ids_json, reporting_manager_id)
        OUTPUT INSERTED.*
        VALUES (@name, @description, @call_type, @sticky_agent, @ringing_time, @agent_ids_json, @reporting_manager_id)
      `);
    sendSuccess(res, result.recordset[0], 'IVR department created', 201);
  } catch (err: any) {
    sendError(res, err.message, 500);
  }
});

router.put('/departments/:id', requirePermission('calling', 'ivr-settings', 'edit'), async (req: Request, res: Response) => {
  if (!isUuid(req.params.id)) { sendError(res, 'Invalid department ID', 400); return; }
  const b = req.body || {};
  const name = b.name;
  const description = b.description ?? null;
  const callType = b.callType ?? b.call_type ?? 'Parallel';
  const stickyAgent = b.stickyAgent ?? b.sticky_agent ?? false;
  const ringingTime = b.ringingTime ?? b.ringing_time ?? 30;
  const rawAgentIds = b.agentIds ?? b.agent_ids_json ?? [];
  const reportingManagerId = b.reportingManagerId ?? b.reporting_manager_id ?? null;
  const isActive = b.isActive ?? b.is_active;

  try {
    const pool = getPool();
    const agentIdsJson = typeof rawAgentIds === 'string' ? rawAgentIds : JSON.stringify(rawAgentIds);
    await pool
      .request()
      .input('id', sql.UniqueIdentifier, req.params.id)
      .input('name', sql.NVarChar, name ?? null)
      .input('description', sql.NVarChar, description)
      .input('call_type', sql.NVarChar, String(callType))
      .input('sticky_agent', sql.Bit, stickyAgent ? 1 : 0)
      .input('ringing_time', sql.Int, Number(ringingTime || 30))
      .input('agent_ids_json', sql.NVarChar, agentIdsJson)
      .input('reporting_manager_id', sql.UniqueIdentifier, isUuid(reportingManagerId) ? reportingManagerId : null)
      .input('is_active', sql.Bit, isActive !== undefined ? (isActive ? 1 : 0) : 1)
      .query(`
        UPDATE ivr_departments SET
          name = ISNULL(@name, name),
          description = @description,
          call_type = @call_type,
          sticky_agent = @sticky_agent,
          ringing_time = @ringing_time,
          agent_ids_json = @agent_ids_json,
          reporting_manager_id = @reporting_manager_id,
          is_active = @is_active,
          updated_at = GETUTCDATE()
        WHERE id = @id
      `);
    sendSuccess(res, null, 'Department updated');
  } catch (err: any) {
    sendError(res, err.message, 500);
  }
});

router.delete('/departments/:id', requirePermission('calling', 'ivr-settings', 'edit'), async (req: Request, res: Response) => {
  if (!isUuid(req.params.id)) { sendError(res, 'Invalid department ID', 400); return; }
  try {
    const pool = getPool();
    await pool.request().input('id', sql.UniqueIdentifier, req.params.id).query('DELETE FROM ivr_departments WHERE id = @id');
    sendSuccess(res, null, 'Department deleted');
  } catch (err: any) {
    sendError(res, err.message, 500);
  }
});

router.get('/departments/:id/report', requirePermission('calling', 'ivr-settings', 'view'), async (req: Request, res: Response) => {
  if (!isUuid(req.params.id)) { sendError(res, 'Invalid department ID', 400); return; }
  try {
    const pool = getPool();
    const deptRes = await pool.request().input('id', sql.UniqueIdentifier, req.params.id).query('SELECT * FROM ivr_departments WHERE id = @id');
    const dept = deptRes.recordset[0];
    if (!dept) { sendError(res, 'Department not found', 404); return; }

    let agentIds: string[] = [];
    try { agentIds = JSON.parse(dept.agent_ids_json || '[]'); } catch {}

    const safeList = Array.isArray(agentIds) ? agentIds.filter((id) => isUuid(id)) : [];
    if (safeList.length === 0) {
      sendSuccess(res, {
        department: dept,
        summary: { totalCalls: 0, answeredCalls: 0, missedCalls: 0, avgDuration: 0 },
        agents: [],
      });
      return;
    }

    const safeIds = safeList.map((id) => `'${id}'`).join(',');
    const reportRes = await pool.request().query(`
      SELECT
        u.id,
        CONCAT(u.first_name, ' ', u.last_name) as agent_name,
        u.ivr_extension,
        COUNT(c.id) as total_calls,
        SUM(CASE WHEN c.status IN ('answered', 'completed') THEN 1 ELSE 0 END) as answered_calls,
        SUM(CASE WHEN c.status = 'missed' THEN 1 ELSE 0 END) as missed_calls,
        ISNULL(SUM(c.duration), 0) as total_duration
      FROM users u
      LEFT JOIN calls c ON c.assigned_to = u.id
      WHERE u.id IN (${safeIds})
      GROUP BY u.id, u.first_name, u.last_name, u.ivr_extension
    `);

    const agents = reportRes.recordset || [];
    const totalCalls = agents.reduce((acc: number, a: any) => acc + Number(a.total_calls || 0), 0);
    const answeredCalls = agents.reduce((acc: number, a: any) => acc + Number(a.answered_calls || 0), 0);
    const missedCalls = agents.reduce((acc: number, a: any) => acc + Number(a.missed_calls || 0), 0);
    const totalDur = agents.reduce((acc: number, a: any) => acc + Number(a.total_duration || 0), 0);

    sendSuccess(res, {
      department: dept,
      summary: {
        totalCalls,
        answeredCalls,
        missedCalls,
        avgDuration: totalCalls > 0 ? Math.round(totalDur / totalCalls) : 0,
      },
      agents,
    });
  } catch (err: any) {
    sendError(res, err.message, 500);
  }
});

// Call Queues
router.get('/queues', requirePermission('calling', 'ivr-settings', 'view'), async (_req: Request, res: Response) => {
  try {
    const pool = getPool();
    const resDb = await pool.request().query('SELECT * FROM ivr_call_queues ORDER BY created_at DESC');
    sendSuccess(res, resDb.recordset);
  } catch (err: any) {
    sendError(res, err.message, 500);
  }
});

router.post('/queues', requirePermission('calling', 'ivr-settings', 'edit'), async (req: Request, res: Response) => {
  const b = req.body || {};
  const name = b.name;
  const strategy = b.strategy ?? 'Ring All';
  const maxQueueLength = b.maxQueueLength ?? b.max_queue_length ?? 0;
  const retryTime = b.retryTime ?? b.retry_time ?? 15;
  const agentRestTime = b.agentRestTime ?? b.agent_rest_time ?? 10;
  const agentRingTime = b.agentRingTime ?? b.agent_ring_time ?? 30;
  const rawAgentIds = b.agentIds ?? b.agent_ids_json ?? [];

  if (!name || !String(name).trim()) { sendError(res, 'Queue name required', 400); return; }

  try {
    const pool = getPool();
    const agentIdsJson = typeof rawAgentIds === 'string' ? rawAgentIds : JSON.stringify(rawAgentIds);
    const result = await pool
      .request()
      .input('name', sql.NVarChar, String(name).trim())
      .input('strategy', sql.NVarChar, String(strategy))
      .input('max_queue_length', sql.Int, Number(maxQueueLength || 0))
      .input('retry_time', sql.Int, Number(retryTime || 15))
      .input('agent_rest_time', sql.Int, Number(agentRestTime || 10))
      .input('agent_ring_time', sql.Int, Number(agentRingTime || 30))
      .input('agent_ids_json', sql.NVarChar, agentIdsJson)
      .query(`
        INSERT INTO ivr_call_queues (name, strategy, max_queue_length, retry_time, agent_rest_time, agent_ring_time, agent_ids_json)
        OUTPUT INSERTED.*
        VALUES (@name, @strategy, @max_queue_length, @retry_time, @agent_rest_time, @agent_ring_time, @agent_ids_json)
      `);
    sendSuccess(res, result.recordset[0], 'Call queue created', 201);
  } catch (err: any) {
    sendError(res, err.message, 500);
  }
});

router.put('/queues/:id', requirePermission('calling', 'ivr-settings', 'edit'), async (req: Request, res: Response) => {
  if (!isUuid(req.params.id)) { sendError(res, 'Invalid queue ID', 400); return; }
  const b = req.body || {};
  const name = b.name;
  const strategy = b.strategy ?? 'Ring All';
  const maxQueueLength = b.maxQueueLength ?? b.max_queue_length ?? 0;
  const retryTime = b.retryTime ?? b.retry_time ?? 15;
  const agentRestTime = b.agentRestTime ?? b.agent_rest_time ?? 10;
  const agentRingTime = b.agentRingTime ?? b.agent_ring_time ?? 30;
  const rawAgentIds = b.agentIds ?? b.agent_ids_json ?? [];
  const isActive = b.isActive ?? b.is_active;

  try {
    const pool = getPool();
    const agentIdsJson = typeof rawAgentIds === 'string' ? rawAgentIds : JSON.stringify(rawAgentIds);
    await pool
      .request()
      .input('id', sql.UniqueIdentifier, req.params.id)
      .input('name', sql.NVarChar, name ?? null)
      .input('strategy', sql.NVarChar, String(strategy))
      .input('max_queue_length', sql.Int, Number(maxQueueLength || 0))
      .input('retry_time', sql.Int, Number(retryTime || 15))
      .input('agent_rest_time', sql.Int, Number(agentRestTime || 10))
      .input('agent_ring_time', sql.Int, Number(agentRingTime || 30))
      .input('agent_ids_json', sql.NVarChar, agentIdsJson)
      .input('is_active', sql.Bit, isActive !== undefined ? (isActive ? 1 : 0) : 1)
      .query(`
        UPDATE ivr_call_queues SET
          name = ISNULL(@name, name),
          strategy = @strategy,
          max_queue_length = @max_queue_length,
          retry_time = @retry_time,
          agent_rest_time = @agent_rest_time,
          agent_ring_time = @agent_ring_time,
          agent_ids_json = @agent_ids_json,
          is_active = @is_active,
          updated_at = GETUTCDATE()
        WHERE id = @id
      `);
    sendSuccess(res, null, 'Call queue updated');
  } catch (err: any) {
    sendError(res, err.message, 500);
  }
});

router.delete('/queues/:id', requirePermission('calling', 'ivr-settings', 'edit'), async (req: Request, res: Response) => {
  if (!isUuid(req.params.id)) { sendError(res, 'Invalid queue ID', 400); return; }
  try {
    const pool = getPool();
    await pool.request().input('id', sql.UniqueIdentifier, req.params.id).query('DELETE FROM ivr_call_queues WHERE id = @id');
    sendSuccess(res, null, 'Call queue deleted');
  } catch (err: any) {
    sendError(res, err.message, 500);
  }
});

// =========================================================================
// 5. AUDIO LIBRARY & MUSIC ON HOLD
// =========================================================================

router.get('/audios', requirePermission('calling', 'ivr-settings', 'view'), async (_req: Request, res: Response) => {
  try {
    const pool = getPool();
    const resDb = await pool.request().query('SELECT * FROM ivr_audio_library ORDER BY created_at DESC');
    sendSuccess(res, resDb.recordset);
  } catch (err: any) {
    sendError(res, err.message, 500);
  }
});

router.post('/audios', requirePermission('calling', 'ivr-settings', 'edit'), async (req: Request, res: Response) => {
  const b = req.body || {};
  const name = b.name;
  const category = b.category ?? 'greeting';
  const sourceType = b.sourceType ?? b.source_type ?? 'tts';
  const languageCode = b.languageCode ?? b.language_code ?? 'en-IN';
  const ttsText = b.ttsText ?? b.tts_text ?? null;
  const fileUrl = b.fileUrl ?? b.file_url ?? null;
  const isMohEnabled = b.isMohEnabled ?? b.is_moh_enabled ?? false;

  if (!name || !String(name).trim()) { sendError(res, 'Audio name is required', 400); return; }

  try {
    const pool = getPool();
    const result = await pool
      .request()
      .input('name', sql.NVarChar, String(name).trim())
      .input('category', sql.NVarChar, String(category))
      .input('source_type', sql.NVarChar, String(sourceType))
      .input('language_code', sql.NVarChar, String(languageCode))
      .input('tts_text', sql.NVarChar, ttsText)
      .input('file_url', sql.NVarChar, fileUrl)
      .input('is_moh_enabled', sql.Bit, isMohEnabled ? 1 : 0)
      .input('created_by', sql.UniqueIdentifier, req.user?.userId || null)
      .query(`
        INSERT INTO ivr_audio_library (name, category, source_type, language_code, tts_text, file_url, is_moh_enabled, created_by)
        OUTPUT INSERTED.*
        VALUES (@name, @category, @source_type, @language_code, @tts_text, @file_url, @is_moh_enabled, @created_by)
      `);
    sendSuccess(res, result.recordset[0], 'Audio added to library', 201);
  } catch (err: any) {
    sendError(res, err.message, 500);
  }
});

router.patch('/audios/:id/toggle-moh', requirePermission('calling', 'ivr-settings', 'edit'), async (req: Request, res: Response) => {
  if (!isUuid(req.params.id)) { sendError(res, 'Invalid audio ID', 400); return; }
  try {
    const pool = getPool();
    await pool
      .request()
      .input('id', sql.UniqueIdentifier, req.params.id)
      .query('UPDATE ivr_audio_library SET is_moh_enabled = CASE WHEN is_moh_enabled = 1 THEN 0 ELSE 1 END WHERE id = @id');
    sendSuccess(res, null, 'Music on Hold preference toggled');
  } catch (err: any) {
    sendError(res, err.message, 500);
  }
});

router.delete('/audios/:id', requirePermission('calling', 'ivr-settings', 'edit'), async (req: Request, res: Response) => {
  if (!isUuid(req.params.id)) { sendError(res, 'Invalid audio ID', 400); return; }
  try {
    const pool = getPool();
    const rec = await pool
      .request()
      .input('id', sql.UniqueIdentifier, req.params.id)
      .query<{ external_audio_id: string }>('SELECT external_audio_id FROM ivr_audio_library WHERE id = @id');
    if (rec.recordset[0]?.external_audio_id) {
      await ivrService.removeAudio(rec.recordset[0].external_audio_id);
    }
    await pool.request().input('id', sql.UniqueIdentifier, req.params.id).query('DELETE FROM ivr_audio_library WHERE id = @id');
    sendSuccess(res, null, 'Audio deleted');
  } catch (err: any) {
    sendError(res, err.message, 500);
  }
});

router.post('/audios/sync', requirePermission('calling', 'ivr-settings', 'edit'), async (req: Request, res: Response) => {
  try {
    const pool = getPool();
    const audios = await ivrService.getAudios();
    let synced = 0;

    for (const a of audios) {
      const extId = String(a.id || a.audio_id || '');
      const name = String(a.name || a.audio_name || a.title || `Audio ${extId}`);
      const fileUrl = String(a.url || a.file_url || a.audio_url || '');
      if (!name) continue;
      await pool
        .request()
        .input('external_audio_id', sql.NVarChar, extId || name)
        .input('name', sql.NVarChar, name)
        .input('category', sql.NVarChar, String(a.type || 'greeting'))
        .input('source_type', sql.NVarChar, 'upload')
        .input('file_url', sql.NVarChar, fileUrl || null)
        .input('created_by', sql.UniqueIdentifier, req.user?.userId || null)
        .query(`
          IF NOT EXISTS (SELECT 1 FROM ivr_audio_library WHERE external_audio_id = @external_audio_id OR name = @name)
            INSERT INTO ivr_audio_library (external_audio_id, name, category, source_type, file_url, created_by)
            VALUES (@external_audio_id, @name, @category, @source_type, @file_url, @created_by)
        `);
      synced++;
    }

    sendSuccess(res, { synced, total: audios.length }, `Synced ${synced} audio files from IVR Solutions`);
  } catch (err: any) {
    sendError(res, err.message, 500);
  }
});

// =========================================================================
// 6. CALLER BLOCKLIST (DNC / CALLER BLOCKING)
// =========================================================================

router.get('/blocked-numbers', requirePermission('calling', 'history', 'view'), async (_req: Request, res: Response) => {
  try {
    const pool = getPool();
    const resDb = await pool.request().query(`
      SELECT b.*, CONCAT(u.first_name, ' ', u.last_name) as blocked_by_name
      FROM ivr_blocked_numbers b
      LEFT JOIN users u ON b.blocked_by = u.id
      WHERE b.is_active = 1
      ORDER BY b.created_at DESC
    `);
    sendSuccess(res, resDb.recordset);
  } catch (err: any) {
    sendError(res, err.message, 500);
  }
});

router.post('/blocked-numbers', requirePermission('calling', 'click-to-call', 'create'), async (req: Request, res: Response) => {
  const { phone, reason } = req.body;
  const cleanPhone = String(phone || '').trim();
  const last10 = getLast10(cleanPhone);
  if (!cleanPhone || last10.length < 7) {
    sendError(res, 'Valid phone number required', 400);
    return;
  }

  try {
    const pool = getPool();
    const result = await pool
      .request()
      .input('phone', sql.NVarChar, cleanPhone)
      .input('last10', sql.NVarChar, `%${last10}`)
      .input('reason', sql.NVarChar, reason || 'Manually blocked from CRM')
      .input('blocked_by', sql.UniqueIdentifier, req.user?.userId || null)
      .query(`
        IF NOT EXISTS (SELECT 1 FROM ivr_blocked_numbers WHERE is_active = 1 AND phone LIKE @last10)
          INSERT INTO ivr_blocked_numbers (phone, reason, blocked_by)
          OUTPUT INSERTED.*
          VALUES (@phone, @reason, @blocked_by)
        ELSE
          SELECT TOP 1 * FROM ivr_blocked_numbers WHERE is_active = 1 AND phone LIKE @last10
      `);
    sendSuccess(res, result.recordset[0], 'Caller blocked successfully', 201);
  } catch (err: any) {
    sendError(res, err.message, 500);
  }
});

router.delete('/blocked-numbers/:id', requirePermission('calling', 'click-to-call', 'create'), async (req: Request, res: Response) => {
  if (!isUuid(req.params.id)) { sendError(res, 'Invalid blocklist entry ID', 400); return; }
  try {
    const pool = getPool();
    await pool.request().input('id', sql.UniqueIdentifier, req.params.id).query('UPDATE ivr_blocked_numbers SET is_active = 0 WHERE id = @id');
    sendSuccess(res, null, 'Caller unblocked');
  } catch (err: any) {
    sendError(res, err.message, 500);
  }
});

// =========================================================================
// 7. NUMBER MASKING (CLICK CONNECT)
// =========================================================================

router.get('/click-connect', requirePermission('calling', 'click-to-call', 'create'), async (_req: Request, res: Response) => {
  try {
    const pool = getPool();
    const resDb = await pool.request().query(`
      SELECT l.*, CONCAT(u.first_name, ' ', u.last_name) as created_by_name
      FROM ivr_click_connect_logs l
      LEFT JOIN users u ON l.created_by = u.id
      ORDER BY l.created_at DESC
    `);
    sendSuccess(res, resDb.recordset);
  } catch (err: any) {
    sendError(res, err.message, 500);
  }
});

router.post('/click-connect', requirePermission('calling', 'click-to-call', 'create'), async (req: Request, res: Response) => {
  const b = req.body || {};
  const firstPhone = String(b.firstPhone ?? b.first_phone ?? '').trim();
  const secondPhone = String(b.secondPhone ?? b.second_phone ?? '').trim();
  const did = b.did ? String(b.did).trim() : undefined;
  const didToBeUsed = b.didToBeUsed ?? b.did_to_be_used;
  const timeout = b.timeout ?? 60;
  const mode = b.mode === 'persistent' ? 'persistent' : 'single';
  const expiry = Number(b.expiry ?? b.expiry_seconds ?? 3600);

  if (!firstPhone || !secondPhone) {
    sendError(res, 'Both first phone and second phone numbers are required', 400);
    return;
  }

  try {
    const pool = getPool();
    // Enforce blocklist validation on both masked parties
    for (const num of [firstPhone, secondPhone]) {
      const l10 = getLast10(num);
      if (l10.length >= 7) {
        const blk = await pool
          .request()
          .input('last10', sql.NVarChar, `%${l10}`)
          .query<{ id: string; reason: string }>('SELECT TOP 1 id, reason FROM ivr_blocked_numbers WHERE is_active = 1 AND phone LIKE @last10');
        if (blk.recordset[0]) {
          sendError(res, `Number ${num} is blocked (${blk.recordset[0].reason || 'Blocked'}). Unblock before initiating Click Connect.`, 403);
          return;
        }
      }
    }

    const creds = await ivrService.getCredentials();
    const activeDid = did || creds.did;

    const result = await ivrService.initiateClickConnect({
      firstPhone,
      secondPhone,
      did: activeDid,
      didToBeUsed,
      timeout: Number(timeout || 60),
      mode,
      expiry,
    });

    const saved = await pool
      .request()
      .input('external_log_id', sql.NVarChar, result.logId || null)
      .input('first_phone', sql.NVarChar, firstPhone)
      .input('second_phone', sql.NVarChar, secondPhone)
      .input('did', sql.NVarChar, activeDid)
      .input('did_to_be_used', sql.NVarChar, didToBeUsed || activeDid)
      .input('mode', sql.NVarChar, mode)
      .input('expiry_seconds', sql.Int, expiry)
      .input('status', sql.NVarChar, result.success ? 'connected' : 'failed')
      .input('created_by', sql.UniqueIdentifier, req.user?.userId || null)
      .query(`
        INSERT INTO ivr_click_connect_logs (external_log_id, first_phone, second_phone, did, did_to_be_used, mode, expiry_seconds, status, created_by)
        OUTPUT INSERTED.*
        VALUES (@external_log_id, @first_phone, @second_phone, @did, @did_to_be_used, @mode, @expiry_seconds, @status, @created_by)
      `);

    if (!result.success) {
      sendError(res, result.message || 'Click Connect failed at IVR provider', 503);
      return;
    }

    sendSuccess(res, saved.recordset[0], result.message || 'Masked bridge call initiated');
  } catch (err: any) {
    sendError(res, err.message, 500);
  }
});

router.post('/click-connect/sync', requirePermission('calling', 'click-to-call', 'create'), async (_req: Request, res: Response) => {
  try {
    const todayStr = new Date().toISOString().split('T')[0];
    const pastWeekStr = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];
    const logs = await ivrService.getClickConnectLogs({ fromDate: pastWeekStr, toDate: todayStr });
    const pool = getPool();
    let synced = 0;

    for (const l of logs) {
      const extId = String(l.logid || l.id || '');
      if (!extId) continue;
      await pool
        .request()
        .input('external_log_id', sql.NVarChar, extId)
        .input('first_phone', sql.NVarChar, String(l.first_phone || l.first_number || ''))
        .input('second_phone', sql.NVarChar, String(l.second_phone || l.second_number || ''))
        .input('did', sql.NVarChar, String(l.did || ''))
        .input('status', sql.NVarChar, String(l.status || 'completed'))
        .input('duration', sql.Int, Number(l.duration || 0))
        .input('recording_url', sql.NVarChar, l.recording_url || null)
        .query(`
          IF NOT EXISTS (SELECT 1 FROM ivr_click_connect_logs WHERE external_log_id = @external_log_id)
            INSERT INTO ivr_click_connect_logs (external_log_id, first_phone, second_phone, did, status, duration, recording_url)
            VALUES (@external_log_id, @first_phone, @second_phone, @did, @status, @duration, @recording_url)
        `);
      synced++;
    }

    sendSuccess(res, { synced }, `Synced ${synced} Click-Connect logs`);
  } catch (err: any) {
    sendError(res, err.message, 500);
  }
});

// =========================================================================
// 8. DIAL LISTS, TEXT TEMPLATES, CUSTOMER LISTS & DIAL TRIGGERS
// =========================================================================

router.get('/dial-lists', requirePermission('calling', 'click-to-call', 'create'), async (_req: Request, res: Response) => {
  try {
    const pool = getPool();
    const resDb = await pool.request().query('SELECT * FROM ivr_dial_lists ORDER BY created_at DESC');
    sendSuccess(res, resDb.recordset);
  } catch (err: any) {
    sendError(res, err.message, 500);
  }
});

router.post('/dial-lists', requirePermission('calling', 'click-to-call', 'create'), async (req: Request, res: Response) => {
  const b = req.body || {};
  const name = b.name;
  const description = b.description ?? null;
  const numbers = b.numbers ?? b.numbers_json ?? [];
  const assignedAgents = b.assignedAgents ?? b.assigned_agents_json ?? [];

  if (!name || !String(name).trim()) { sendError(res, 'Dial list name is required', 400); return; }
  try {
    const pool = getPool();
    const result = await pool
      .request()
      .input('name', sql.NVarChar, String(name).trim())
      .input('description', sql.NVarChar, description)
      .input('numbers_json', sql.NVarChar, typeof numbers === 'string' ? numbers : JSON.stringify(numbers))
      .input('assigned_agents_json', sql.NVarChar, typeof assignedAgents === 'string' ? assignedAgents : JSON.stringify(assignedAgents))
      .input('created_by', sql.UniqueIdentifier, req.user?.userId || null)
      .query(`
        INSERT INTO ivr_dial_lists (name, description, numbers_json, assigned_agents_json, created_by)
        OUTPUT INSERTED.*
        VALUES (@name, @description, @numbers_json, @assigned_agents_json, @created_by)
      `);
    sendSuccess(res, result.recordset[0], 'Dial list created', 201);
  } catch (err: any) {
    sendError(res, err.message, 500);
  }
});

router.delete('/dial-lists/:id', requirePermission('calling', 'click-to-call', 'create'), async (req: Request, res: Response) => {
  if (!isUuid(req.params.id)) { sendError(res, 'Invalid dial list ID', 400); return; }
  try {
    const pool = getPool();
    await pool.request().input('id', sql.UniqueIdentifier, req.params.id).query('DELETE FROM ivr_dial_lists WHERE id = @id');
    sendSuccess(res, null, 'Dial list deleted');
  } catch (err: any) {
    sendError(res, err.message, 500);
  }
});

router.get('/text-templates', requirePermission('calling', 'campaigns', 'view'), async (_req: Request, res: Response) => {
  try {
    const pool = getPool();
    const resDb = await pool.request().query('SELECT * FROM ivr_text_templates ORDER BY created_at DESC');
    sendSuccess(res, resDb.recordset);
  } catch (err: any) {
    sendError(res, err.message, 500);
  }
});

router.post('/text-templates', requirePermission('calling', 'campaigns', 'create'), async (req: Request, res: Response) => {
  const b = req.body || {};
  const name = b.name;
  const templateType = b.templateType ?? b.template_type ?? 'single';
  const content = b.content ?? b.text;
  const languageCode = b.languageCode ?? b.language_code ?? 'en-IN';
  if (!name || !content) { sendError(res, 'Name and template text content are required', 400); return; }

  try {
    const providerRes = await ivrService.createTextTemplate({ name: String(name), text: String(content), type: String(templateType) });
    const extId = providerRes.success ? (providerRes.data?.id || providerRes.data?.template_id || null) : null;
    const pool = getPool();
    const result = await pool
      .request()
      .input('external_template_id', sql.NVarChar, extId ? String(extId) : null)
      .input('name', sql.NVarChar, String(name).trim())
      .input('template_type', sql.NVarChar, String(templateType))
      .input('content', sql.NVarChar, String(content))
      .input('language_code', sql.NVarChar, String(languageCode))
      .input('created_by', sql.UniqueIdentifier, req.user?.userId || null)
      .query(`
        INSERT INTO ivr_text_templates (external_template_id, name, template_type, content, language_code, created_by)
        OUTPUT INSERTED.*
        VALUES (@external_template_id, @name, @template_type, @content, @language_code, @created_by)
      `);
    sendSuccess(
      res,
      { ...result.recordset[0], providerSynced: providerRes.success, providerMessage: providerRes.message },
      'TTS text template created',
      201
    );
  } catch (err: any) {
    sendError(res, err.message, 500);
  }
});

router.post('/text-templates/sync', requirePermission('calling', 'campaigns', 'view'), async (req: Request, res: Response) => {
  try {
    const list = await ivrService.getTextTemplates();
    const pool = getPool();
    let synced = 0;

    for (const t of list) {
      const extId = String(t.id || t.template_id || '');
      const name = String(t.name || t.template_name || `Template ${extId}`);
      const content = String(t.text || t.content || t.message || '');
      if (!name) continue;
      await pool
        .request()
        .input('external_template_id', sql.NVarChar, extId || name)
        .input('name', sql.NVarChar, name)
        .input('content', sql.NVarChar, content || name)
        .input('status', sql.NVarChar, String(t.status || 'Approved'))
        .input('created_by', sql.UniqueIdentifier, req.user?.userId || null)
        .query(`
          IF NOT EXISTS (SELECT 1 FROM ivr_text_templates WHERE external_template_id = @external_template_id OR name = @name)
            INSERT INTO ivr_text_templates (external_template_id, name, content, status, created_by)
            VALUES (@external_template_id, @name, @content, @status, @created_by)
        `);
      synced++;
    }
    sendSuccess(res, { synced }, `Synced ${synced} text templates`);
  } catch (err: any) {
    sendError(res, err.message, 500);
  }
});

router.get('/customer-lists', requirePermission('calling', 'campaigns', 'view'), async (_req: Request, res: Response) => {
  try {
    const pool = getPool();
    const resDb = await pool.request().query('SELECT * FROM ivr_customer_lists ORDER BY created_at DESC');
    sendSuccess(res, resDb.recordset);
  } catch (err: any) {
    sendError(res, err.message, 500);
  }
});

router.post('/customer-lists', requirePermission('calling', 'campaigns', 'create'), async (req: Request, res: Response) => {
  const { name, description, contacts } = req.body;
  if (!name) { sendError(res, 'List name required', 400); return; }

  try {
    const providerRes = await ivrService.createCustomerList({ name, description });
    const extId = providerRes.success ? (providerRes.data?.id || providerRes.data?.list_id || null) : null;
    const contactsArr = Array.isArray(contacts) ? contacts : [];
    const pool = getPool();
    const result = await pool
      .request()
      .input('external_list_id', sql.NVarChar, extId ? String(extId) : null)
      .input('name', sql.NVarChar, name)
      .input('description', sql.NVarChar, description || null)
      .input('contacts_json', sql.NVarChar, JSON.stringify(contactsArr))
      .input('contact_count', sql.Int, contactsArr.length)
      .input('created_by', sql.UniqueIdentifier, req.user?.userId || null)
      .query(`
        INSERT INTO ivr_customer_lists (external_list_id, name, description, contacts_json, contact_count, created_by)
        OUTPUT INSERTED.*
        VALUES (@external_list_id, @name, @description, @contacts_json, @contact_count, @created_by)
      `);
    sendSuccess(
      res,
      { ...result.recordset[0], providerSynced: providerRes.success, providerMessage: providerRes.message },
      'Customer list created',
      201
    );
  } catch (err: any) {
    sendError(res, err.message, 500);
  }
});

router.post('/customer-lists/sync', requirePermission('calling', 'campaigns', 'view'), async (req: Request, res: Response) => {
  try {
    const lists = await ivrService.getCustomerLists();
    const pool = getPool();
    let synced = 0;

    for (const l of lists) {
      const extId = String(l.id || l.list_id || '');
      const name = String(l.name || l.list_name || `List ${extId}`);
      if (!name) continue;
      await pool
        .request()
        .input('external_list_id', sql.NVarChar, extId || name)
        .input('name', sql.NVarChar, name)
        .input('contact_count', sql.Int, Number(l.count || l.total || 0))
        .input('created_by', sql.UniqueIdentifier, req.user?.userId || null)
        .query(`
          IF NOT EXISTS (SELECT 1 FROM ivr_customer_lists WHERE external_list_id = @external_list_id OR name = @name)
            INSERT INTO ivr_customer_lists (external_list_id, name, contact_count, created_by)
            VALUES (@external_list_id, @name, @contact_count, @created_by)
        `);
      synced++;
    }
    sendSuccess(res, { synced }, `Synced ${synced} customer lists`);
  } catch (err: any) {
    sendError(res, err.message, 500);
  }
});

router.get('/dialers', requirePermission('calling', 'campaigns', 'view'), async (_req: Request, res: Response) => {
  try {
    const providerDialers = await ivrService.getDialersList();
    sendSuccess(res, providerDialers);
  } catch (err: any) {
    sendError(res, err.message, 500);
  }
});

router.post('/dial-by-flow', requirePermission('calling', 'campaigns', 'create'), async (req: Request, res: Response) => {
  const b = req.body || {};
  const did = String(b.did || '').trim();
  const flowId = String(b.flowId ?? b.flow_id ?? '').trim();
  const phone = String(b.phone || '').trim();
  if (!phone || !flowId) { sendError(res, 'Phone and flow_id are required', 400); return; }

  try {
    const pool = getPool();
    const l10 = getLast10(phone);
    if (l10.length >= 7) {
      const blk = await pool.request().input('l10', sql.NVarChar, `%${l10}`).query('SELECT TOP 1 id FROM ivr_blocked_numbers WHERE is_active = 1 AND phone LIKE @l10');
      if (blk.recordset[0]) { sendError(res, 'Number is blocked in IVR blocklist', 403); return; }
    }
    const creds = await ivrService.getCredentials();
    const result = await ivrService.dialByFlow({ did: did || creds.did, flow_id: flowId, phone });
    if (!result.success) { sendError(res, result.message || 'Dial by flow failed at provider', 503); return; }
    sendSuccess(res, result.data, result.message || 'Automated flow dial initiated');
  } catch (err: any) {
    sendError(res, err.message, 500);
  }
});

router.post('/dial-by-text', requirePermission('calling', 'campaigns', 'create'), async (req: Request, res: Response) => {
  const b = req.body || {};
  const did = String(b.did || '').trim();
  const templateId = String(b.templateId ?? b.template_id ?? '').trim();
  const phone = String(b.phone || '').trim();
  if (!phone || !templateId) { sendError(res, 'Phone and template_id are required', 400); return; }

  try {
    const pool = getPool();
    const l10 = getLast10(phone);
    if (l10.length >= 7) {
      const blk = await pool.request().input('l10', sql.NVarChar, `%${l10}`).query('SELECT TOP 1 id FROM ivr_blocked_numbers WHERE is_active = 1 AND phone LIKE @l10');
      if (blk.recordset[0]) { sendError(res, 'Number is blocked in IVR blocklist', 403); return; }
    }
    const creds = await ivrService.getCredentials();
    const result = await ivrService.dialByText({ did: did || creds.did, template_id: templateId, phone });
    if (!result.success) { sendError(res, result.message || 'Dial by text failed at provider', 503); return; }
    sendSuccess(res, result.data, result.message || 'Automated TTS dial initiated');
  } catch (err: any) {
    sendError(res, err.message, 500);
  }
});

// =========================================================================
// 9. AGENTS TELEPHONY CONFIG, SCHEDULES & LIVE/HISTORY AGENT REPORTS
// =========================================================================

router.get('/agents', requirePermission('calling', 'agents', 'manage'), async (_req: Request, res: Response) => {
  try {
    const pool = getPool();
    const [crmRes, providerTableRes, liveProviderAgents] = await Promise.all([
      pool.request().query(`
        SELECT
          u.id, u.first_name, u.last_name,
          LTRIM(RTRIM(CONCAT(u.first_name, ' ', ISNULL(u.last_name, '')))) as full_name,
          u.email, u.phone, u.is_active as user_active,
          u.ivr_agent_id,
          ISNULL(ia.extension, u.ivr_extension) as ivr_extension,
          ISNULL(ia.extension, u.ivr_extension) as agent_extension,
          r.name as role_name,
          ia.id as ivr_agent_row_id, ia.did_number,
          ISNULL(ia.is_active, 0) as is_online,
          CASE WHEN ISNULL(ia.is_active, 0) = 1 THEN 'online' ELSE 'offline' END as ivr_online_status,
          ISNULL(ias.timezone, 'Asia/Kolkata') as timezone,
          ISNULL(ias.voip_protocol, 'WebRTC') as voip_protocol,
          ISNULL(ias.routing_preference, 'bothparallel') as routing_preference,
          ISNULL(ias.connectivity_mode, 'apps') as connectivity_mode,
          ISNULL(ias.auto_answer, 'no') as auto_answer,
          ias.schedule_json
        FROM users u
        JOIN roles r ON u.role_id = r.id
        LEFT JOIN ivr_agents ia ON ia.user_id = u.id
        LEFT JOIN ivr_agent_schedules ias ON ias.user_id = u.id
        WHERE u.deleted_at IS NULL
        ORDER BY u.first_name ASC
      `),
      pool.request().query<any>(`
        IF OBJECT_ID('ivr_provider_agents', 'U') IS NOT NULL
          SELECT * FROM ivr_provider_agents
        ELSE
          SELECT TOP 0 CAST(NULL AS NVARCHAR(50)) AS agent_id
      `).catch(() => ({ recordset: [] as any[] })),
      ivrService.getAgents().catch(() => [] as any[]),
    ]);

    const rows: any[] = [...(crmRes.recordset || [])];
    const matchedExts = new Set<string>(rows.map((r) => String(r.ivr_extension || '').trim()).filter(Boolean));
    const matchedAgentIds = new Set<string>(rows.map((r) => String(r.ivr_agent_id || '').trim()).filter(Boolean));

    // Overlay real IVR provider attributes & append provider-only agents (e.g. Chanchal 1989105)
    const providerList = [
      ...(providerTableRes.recordset || []).map((p: any) => ({
        agent_id: p.agent_id,
        ext_no: p.ext_no,
        name: p.name,
        phone: p.phone,
        email: p.email,
        did_num: p.did_number,
        outgoing_dids: p.outgoing_dids_json,
        voip_protocol: p.voip_protocol,
        dial_preference: p.dial_preference,
        connectivity_mode: p.connectivity_mode,
        auto_answer: p.auto_answer,
        permission_group: p.permission_group,
        is_online: p.is_online,
        user_id: p.user_id,
        schedule_json: p.schedule_json,
      })),
      ...liveProviderAgents,
    ];

    const seenProviderIds = new Set<string>();
    for (const pa of providerList) {
      const aid = String(pa.agent_id ?? '').trim();
      const ext = String(pa.ext_no ?? '').trim();
      if (!aid && !ext) continue;
      if (aid && seenProviderIds.has(aid)) continue;
      if (aid) seenProviderIds.add(aid);

      const existingRow = rows.find(
        (r) => (ext && String(r.ivr_extension || '').trim() === ext) || (aid && String(r.ivr_agent_id || '').trim() === aid)
      );
      if (existingRow) {
        const cleanProvName = pa.name ? normalizeAgentWhitespace(pa.name) : existingRow.ivr_provider_name;
        existingRow.ivr_provider_name = cleanProvName;
        if (cleanProvName) existingRow.full_name = cleanProvName;
        existingRow.ivr_agent_id = existingRow.ivr_agent_id || aid || null;
        existingRow.did_number = pa.did_num || existingRow.did_number || null;
        existingRow.ivr_extension = ext || existingRow.ivr_extension || null;
        existingRow.agent_extension = ext || existingRow.agent_extension || null;
        if (pa.phone) existingRow.phone = String(pa.phone).trim();
        existingRow.permission_group = pa.permission_group || existingRow.permission_group || 'default';
      } else if (!matchedExts.has(ext) && !matchedAgentIds.has(aid)) {
        const cleanProvName = normalizeAgentWhitespace(pa.name) || `Agent ${ext}`;
        rows.push({
          id: pa.user_id || `ivr-${aid || ext}`,
          first_name: cleanProvName,
          last_name: '',
          full_name: cleanProvName,
          ivr_provider_name: cleanProvName,
          email: pa.email || '',
          phone: pa.phone || '',
          user_active: true,
          ivr_agent_id: aid || null,
          ivr_extension: ext || null,
          agent_extension: ext || null,
          role_name: 'IVR Agent',
          ivr_agent_row_id: null,
          did_number: pa.did_num || null,
          is_online: Boolean(pa.is_online ?? true),
          ivr_online_status: pa.is_online === false ? 'offline' : 'online',
          timezone: 'Asia/Kolkata',
          voip_protocol: pa.voip_protocol || 'WebRTC',
          routing_preference: pa.dial_preference || 'bothparallel',
          connectivity_mode: pa.connectivity_mode || 'apps',
          auto_answer: pa.auto_answer || 'no',
          permission_group: pa.permission_group || 'default',
          schedule_json: pa.schedule_json || null,
          provider_only: true,
        });
      }
    }

    sendSuccess(res, rows);
  } catch (err: any) {
    sendError(res, err.message, 500);
  }
});

router.put('/agents/:userId', requirePermission('calling', 'agents', 'manage'), async (req: Request, res: Response) => {
  const userId = req.params.userId;
  if (!isUuid(userId)) { sendError(res, 'Invalid agent user ID', 400); return; }
  const b = req.body || {};
  const ivrExtension = b.ivrExtension ?? b.agent_extension ?? b.ivr_extension ?? null;
  const ivrAgentId = b.ivrAgentId ?? b.ivr_agent_id ?? null;
  const phone = b.phone ?? null;
  const didNumber = b.didNumber ?? b.did_number ?? null;
  const timezone = b.timezone ?? 'Asia/Kolkata';
  const voipProtocol = b.voipProtocol ?? b.voip_protocol ?? 'WebRTC';
  const routingPreference = b.routingPreference ?? b.routing_preference ?? 'parallel';
  const connectivityMode = b.connectivityMode ?? b.connectivity_mode ?? 'apps';
  const autoAnswer = b.autoAnswer ?? b.auto_answer ?? 'no';
  const scheduleJson = toJsonStr(b.scheduleJson ?? b.schedule_json);

  try {
    const pool = getPool();
    await pool
      .request()
      .input('id', sql.UniqueIdentifier, userId)
      .input('ext', sql.NVarChar, ivrExtension || null)
      .input('agent_id', sql.NVarChar, ivrAgentId || null)
      .input('phone', sql.NVarChar, phone || null)
      .query('UPDATE users SET ivr_extension = @ext, ivr_agent_id = ISNULL(@agent_id, ivr_agent_id), phone = ISNULL(@phone, phone), updated_at = GETUTCDATE() WHERE id = @id');

    await pool
      .request()
      .input('user_id', sql.UniqueIdentifier, userId)
      .input('agent_id', sql.NVarChar, ivrAgentId || ivrExtension || null)
      .input('extension', sql.NVarChar, ivrExtension || null)
      .input('did_number', sql.NVarChar, didNumber || null)
      .query(`
        IF EXISTS (SELECT 1 FROM ivr_agents WHERE user_id = @user_id)
          UPDATE ivr_agents SET agent_id = ISNULL(@agent_id, agent_id), extension = @extension, did_number = @did_number, updated_at = GETUTCDATE() WHERE user_id = @user_id
        ELSE
          INSERT INTO ivr_agents (user_id, agent_id, extension, did_number) VALUES (@user_id, @agent_id, @extension, @did_number)
      `);

    await pool
      .request()
      .input('user_id', sql.UniqueIdentifier, userId)
      .input('timezone', sql.NVarChar, String(timezone))
      .input('voip_protocol', sql.NVarChar, String(voipProtocol))
      .input('routing_preference', sql.NVarChar, String(routingPreference))
      .input('connectivity_mode', sql.NVarChar, String(connectivityMode))
      .input('auto_answer', sql.NVarChar, String(autoAnswer))
      .input('schedule_json', sql.NVarChar, scheduleJson)
      .query(`
        MERGE ivr_agent_schedules AS target
        USING (SELECT @user_id as user_id) AS source
        ON target.user_id = source.user_id
        WHEN MATCHED THEN
          UPDATE SET timezone = @timezone, voip_protocol = @voip_protocol, routing_preference = @routing_preference,
                     connectivity_mode = @connectivity_mode, auto_answer = @auto_answer,
                     schedule_json = ISNULL(@schedule_json, schedule_json), updated_at = GETUTCDATE()
        WHEN NOT MATCHED THEN
          INSERT (user_id, timezone, voip_protocol, routing_preference, connectivity_mode, auto_answer, schedule_json)
          VALUES (@user_id, @timezone, @voip_protocol, @routing_preference, @connectivity_mode, @auto_answer, @schedule_json);
      `);

    let providerSynced = false;
    if (ivrAgentId && didNumber) {
      providerSynced = await ivrService.updateAgentDid({ agent_id: ivrAgentId, did: didNumber });
    }

    sendSuccess(res, { providerSynced }, 'Agent IVR configuration saved');
  } catch (err: any) {
    sendError(res, err.message, 500);
  }
});

router.post('/agents/:userId/toggle-status', requirePermission('calling', 'agents', 'manage'), async (req: Request, res: Response) => {
  const userId = req.params.userId;
  if (!isUuid(userId)) { sendError(res, 'Invalid agent user ID', 400); return; }
  const rawStatus = req.body?.status;
  const active =
    typeof req.body?.active === 'boolean'
      ? req.body.active
      : String(rawStatus || '').toLowerCase() === 'online' || String(rawStatus || '').toLowerCase() === 'active';

  try {
    const pool = getPool();
    await pool
      .request()
      .input('user_id', sql.UniqueIdentifier, userId)
      .input('is_active', sql.Bit, active ? 1 : 0)
      .query(`
        IF EXISTS (SELECT 1 FROM ivr_agents WHERE user_id = @user_id)
          UPDATE ivr_agents SET is_active = @is_active, updated_at = GETUTCDATE() WHERE user_id = @user_id
        ELSE
          INSERT INTO ivr_agents (user_id, is_active) VALUES (@user_id, @is_active)
      `);

    let providerSynced = false;
    const userRow = await pool.request().input('id', sql.UniqueIdentifier, userId).query<{ ivr_agent_id: string }>('SELECT ivr_agent_id FROM users WHERE id = @id');
    if (userRow.recordset[0]?.ivr_agent_id) {
      providerSynced = await ivrService.toggleAgentStatus(userRow.recordset[0].ivr_agent_id, active ? 'active' : 'inactive');
    }

    emitToRole('Super Admin', 'ivr:agent_status', { userId, isOnline: active, status: active ? 'online' : 'offline' });
    emitToRole('Admin', 'ivr:agent_status', { userId, isOnline: active, status: active ? 'online' : 'offline' });

    sendSuccess(res, { active, isOnline: active, providerSynced }, `Agent marked ${active ? 'Online' : 'Offline'}`);
  } catch (err: any) {
    sendError(res, err.message, 500);
  }
});

export interface CrmUserForAgentMatch {
  id: string;
  first_name: string | null;
  last_name: string | null;
  email: string | null;
  phone: string | null;
  ivr_agent_id: string | null;
  ivr_extension: string | null;
}

export interface ProviderAgentRecord {
  agent_id?: string | number | null;
  id?: string | number | null;
  ext_no?: string | number | null;
  extension?: string | number | null;
  name?: string | null;
  phone?: string | null;
  did_num?: string | null;
  email?: string | null;
}

const normalizeDigitsLast10 = (val?: string | null): string => {
  const digits = String(val || '').replace(/\D/g, '');
  return digits.length >= 10 ? digits.slice(-10) : '';
};

const normalizeAgentName = (val?: string | null): string =>
  String(val || '').trim().toLowerCase().replace(/\s+/g, ' ');

/**
 * Match a provider agent ({ agent_id, ext_no, name, phone, did_num }) against CRM users
 * while preserving existing CRM user associations (never overwriting linked users).
 */
export function matchProviderAgentToCrmUsers(
  pa: ProviderAgentRecord,
  crmUsers: CrmUserForAgentMatch[]
): { user: CrmUserForAgentMatch | null; matchType: string; preserved: boolean } {
  const agentId = String(pa.agent_id ?? pa.id ?? '').trim();
  const extNo = String(pa.ext_no ?? pa.extension ?? '').trim();
  const phone10 = normalizeDigitsLast10(pa.phone);
  const email = String(pa.email || '').trim().toLowerCase();
  const fullName = normalizeAgentName(pa.name);

  // 1. Preserve existing CRM user associations by agent_id or extension first
  if (agentId) {
    const existingById = crmUsers.find((u) => String(u.ivr_agent_id || '').trim() === agentId);
    if (existingById) return { user: existingById, matchType: 'existing_agent_id', preserved: true };
  }
  if (extNo) {
    const existingByExt = crmUsers.find((u) => String(u.ivr_extension || '').trim() === extNo);
    if (existingByExt) return { user: existingByExt, matchType: 'existing_extension', preserved: true };
  }

  // Only match unlinked CRM users (preserving any existing associations on other users)
  const unlinkedUsers = crmUsers.filter(
    (u) => !String(u.ivr_agent_id || '').trim() && !String(u.ivr_extension || '').trim()
  );

  // 2. Phone number match (last 10 digits)
  if (phone10) {
    const phoneMatches = unlinkedUsers.filter((u) => normalizeDigitsLast10(u.phone) === phone10);
    if (phoneMatches.length === 1) {
      return { user: phoneMatches[0], matchType: 'phone', preserved: false };
    }
  }

  // 3. Email match (when present)
  if (email) {
    const emailMatches = unlinkedUsers.filter((u) => String(u.email || '').trim().toLowerCase() === email);
    if (emailMatches.length === 1) {
      return { user: emailMatches[0], matchType: 'email', preserved: false };
    }
  }

  // 4. Unique normalized full name match
  if (fullName) {
    const nameMatches = unlinkedUsers.filter((u) => {
      const crmName = normalizeAgentName(`${u.first_name || ''} ${u.last_name || ''}`);
      return crmName === fullName;
    });
    if (nameMatches.length === 1) {
      return { user: nameMatches[0], matchType: 'name', preserved: false };
    }
  }

  return { user: null, matchType: 'unmatched', preserved: false };
}

router.post('/agents/sync', requirePermission('calling', 'agents', 'manage'), async (_req: Request, res: Response) => {
  try {
    const pool = getPool();
    const providerAgents = await ivrService.getAgents();
    const usersRes = await pool.request().query<CrmUserForAgentMatch>(`
      SELECT id, first_name, last_name, email, phone, ivr_agent_id, ivr_extension
      FROM users
      WHERE deleted_at IS NULL
    `);
    const crmUsers = usersRes.recordset || [];
    const claimedUserIds = new Set<string>();
    const matches: Array<{
      providerAgentId: string;
      extNo: string;
      name: string;
      didNum: string | null;
      crmUserId: string | null;
      matchType: string;
      preserved: boolean;
    }> = [];

    let matched = 0;
    let preservedCount = 0;

    for (const pa of providerAgents) {
      const extNo = String(pa.ext_no ?? pa.extension ?? '').trim();
      const agentId = String(pa.agent_id ?? pa.id ?? '').trim();
      const didNum = pa.did_num ? String(pa.did_num).trim() : null;

      const availableUsers = crmUsers.filter((u) => !claimedUserIds.has(u.id));
      const result = matchProviderAgentToCrmUsers(pa, availableUsers);

      if (result.user) {
        claimedUserIds.add(result.user.id);
        matched++;
        if (result.preserved) {
          preservedCount++;
        }
        const cleanProvName = normalizeAgentWhitespace(pa.name);
        const { firstName, lastName } = splitFullName(cleanProvName);
        const phoneStr = pa.phone ? String(pa.phone).trim() : null;
        await pool
          .request()
          .input('id', sql.UniqueIdentifier, result.user.id)
          .input('first_name', sql.NVarChar, firstName || null)
          .input('last_name', sql.NVarChar, firstName ? lastName : null)
          .input('phone', sql.NVarChar, phoneStr)
          .input('ext', sql.NVarChar, extNo || null)
          .input('aid', sql.NVarChar, agentId || null)
          .query(`
            UPDATE users
            SET first_name = COALESCE(@first_name, first_name),
                last_name = CASE WHEN @first_name IS NOT NULL THEN ISNULL(@last_name, '') ELSE last_name END,
                phone = COALESCE(NULLIF(@phone, ''), phone),
                ivr_extension = COALESCE(NULLIF(@ext, ''), ivr_extension),
                ivr_agent_id = COALESCE(NULLIF(@aid, ''), ivr_agent_id),
                updated_at = GETUTCDATE()
            WHERE id = @id
          `);

        await pool
          .request()
          .input('user_id', sql.UniqueIdentifier, result.user.id)
          .input('agent_id', sql.NVarChar, agentId || null)
          .input('extension', sql.NVarChar, extNo || null)
          .input('did_number', sql.NVarChar, didNum || null)
          .query(`
            IF OBJECT_ID('ivr_agents', 'U') IS NOT NULL
            BEGIN
              IF EXISTS (SELECT 1 FROM ivr_agents WHERE user_id = @user_id)
                UPDATE ivr_agents
                SET agent_id = COALESCE(NULLIF(@agent_id, ''), agent_id),
                    extension = COALESCE(NULLIF(@extension, ''), extension),
                    did_number = COALESCE(NULLIF(@did_number, ''), did_number),
                    updated_at = GETUTCDATE()
                WHERE user_id = @user_id;
              ELSE IF @extension IS NOT NULL
                INSERT INTO ivr_agents (user_id, agent_id, extension, did_number, is_active)
                VALUES (@user_id, @agent_id, @extension, @did_number, 1);
            END
          `)
          .catch(() => {});
      }

        await pool
          .request()
          .input('agent_id', sql.NVarChar, agentId)
          .input('ext_no', sql.NVarChar, extNo || null)
          .input('name', sql.NVarChar, String(pa.name || '').trim() || `Agent ${extNo}`)
          .input('phone', sql.NVarChar, pa.phone ? String(pa.phone).trim() : null)
          .input('did_number', sql.NVarChar, didNum)
          .input('user_id', sql.UniqueIdentifier, result.user?.id || null)
          .query(`
            IF OBJECT_ID('ivr_provider_agents', 'U') IS NOT NULL
            BEGIN
              MERGE ivr_provider_agents AS t
              USING (SELECT @agent_id AS agent_id) AS s ON t.agent_id = s.agent_id
              WHEN MATCHED THEN
                UPDATE SET ext_no = ISNULL(@ext_no, ext_no), name = @name, phone = ISNULL(@phone, phone), did_number = ISNULL(@did_number, did_number), user_id = COALESCE(@user_id, user_id), updated_at = GETUTCDATE()
              WHEN NOT MATCHED THEN
                INSERT (agent_id, ext_no, name, phone, did_number, user_id)
                VALUES (@agent_id, @ext_no, @name, @phone, @did_number, @user_id);
            END
          `)
          .catch(() => {});

        matches.push({
        providerAgentId: agentId,
        extNo,
        name: normalizeAgentWhitespace(pa.name),
        didNum,
        crmUserId: result.user?.id ?? null,
        matchType: result.matchType,
        preserved: result.preserved,
      });
    }

    invalidateCallAnalyticsCache();

    sendSuccess(
      res,
      {
        matched,
        preserved: preservedCount,
        unmatched: providerAgents.length - matched,
        totalProviderAgents: providerAgents.length,
        providerAgents,
        matches,
      },
      `Matched ${matched} of ${providerAgents.length} IVR Solutions agents (${preservedCount} existing associations preserved)`
    );
  } catch (err: any) {
    sendError(res, err.message, 500);
  }
});

// Live & Historical Agent Report (/ivr/reports/agents)
router.get('/reports/agents', requirePermission('calling', 'agents', 'manage'), async (req: Request, res: Response) => {
  try {
    const pool = getPool();
    const cols = await getCallsColumnSupport();
    const dateFrom = req.query.dateFrom ? parseDateFrom(req.query.dateFrom) : new Date(new Date().setHours(0, 0, 0, 0));
    const dateTo = req.query.dateTo ? parseDateTo(req.query.dateTo) : new Date();

    const [usersRes, providerRowsRes, liveAgents, callsRes] = await Promise.all([
      pool.request().input('date_from', sql.DateTime2, dateFrom).input('date_to', sql.DateTime2, dateTo).query<any>(`
        SELECT
          u.id,
          LTRIM(RTRIM(CONCAT(u.first_name, ' ', ISNULL(u.last_name, '')))) as full_name,
          u.email, u.phone,
          ISNULL(ia.extension, u.ivr_extension) as agent_extension,
          u.ivr_agent_id,
          ISNULL(ia.is_active, 0) as is_online,
          r.name as role_name,
          (SELECT MIN(lh.created_at) FROM login_history lh WHERE lh.user_id = u.id AND lh.status = 'success' AND lh.created_at BETWEEN @date_from AND @date_to) as first_login,
          (SELECT MAX(lh.created_at) FROM login_history lh WHERE lh.user_id = u.id AND lh.status = 'success' AND lh.created_at BETWEEN @date_from AND @date_to) as last_logout,
          (SELECT COUNT(1) FROM login_history lh WHERE lh.user_id = u.id AND lh.status = 'success' AND lh.created_at BETWEEN @date_from AND @date_to) as sessions
        FROM users u
        JOIN roles r ON u.role_id = r.id
        LEFT JOIN ivr_agents ia ON ia.user_id = u.id
        WHERE u.deleted_at IS NULL AND u.is_active = 1
      `),
      pool.request().query<any>(`
        IF OBJECT_ID('ivr_provider_agents', 'U') IS NOT NULL
          SELECT * FROM ivr_provider_agents
        ELSE
          SELECT TOP 0 CAST(NULL AS NVARCHAR(50)) AS agent_id
      `).catch(() => ({ recordset: [] as any[] })),
      ivrService.getAgents().catch(() => [] as any[]),
      pool.request().input('date_from', sql.DateTime2, dateFrom).input('date_to', sql.DateTime2, dateTo).query<any>(`
        SELECT direction, status, duration, assigned_to, caller_number, initiated_at
          ${cols.call_type ? ', call_type' : ''}
          ${cols.dialed_agents_json ? ', dialed_agents_json' : ''}
        FROM calls
        WHERE initiated_at BETWEEN @date_from AND @date_to
      `),
    ]);

    const agentMap = new Map<string, any>();
    for (const u of usersRes.recordset || []) {
      const ext = String(u.agent_extension || '').trim();
      const key = ext || u.id;
      agentMap.set(key, {
        id: u.id,
        full_name: u.full_name,
        email: u.email,
        phone: u.phone,
        agent_extension: ext,
        ivr_agent_id: u.ivr_agent_id,
        is_online: Boolean(u.is_online),
        role_name: u.role_name,
        first_login: u.first_login,
        last_logout: u.last_logout,
        sessions: Number(u.sessions || 0),
        total_calls: 0,
        incoming_calls: 0,
        outgoing_calls: 0,
        answered_calls: 0,
        missed_calls: 0,
        talk_time_seconds: 0,
        on_call: 0,
      });
    }

    const overlayProvider = (pa: any) => {
      const ext = String(pa.ext_no ?? '').trim();
      const aid = String(pa.agent_id ?? '').trim();
      const pName = String(pa.name ?? '').trim();
      if (!pName) return;
      const existing = (ext && agentMap.get(ext)) || Array.from(agentMap.values()).find((x) => aid && x.ivr_agent_id === aid);
      if (existing) {
        existing.provider_name = pName;
        if (pa.phone) existing.phone = existing.phone || pa.phone;
        if (pa.is_online !== undefined) existing.is_online = Boolean(pa.is_online);
      } else {
        agentMap.set(ext || aid || pName, {
          id: pa.user_id || `ivr-${aid || ext}`,
          full_name: pName,
          provider_name: pName,
          email: pa.email || '',
          phone: pa.phone || '',
          agent_extension: ext,
          ivr_agent_id: aid,
          is_online: Boolean(pa.is_online ?? true),
          role_name: 'IVR Agent',
          first_login: null,
          last_logout: null,
          sessions: 0,
          total_calls: 0,
          incoming_calls: 0,
          outgoing_calls: 0,
          answered_calls: 0,
          missed_calls: 0,
          talk_time_seconds: 0,
          on_call: 0,
        });
      }
    };
    for (const pr of providerRowsRes.recordset || []) overlayProvider(pr);
    for (const la of liveAgents) overlayProvider(la);

    const allEntries = Array.from(agentMap.values());
    const canonicalDir = allEntries.map((e) => ({
      name: normalizeAgentWhitespace(e.provider_name || e.full_name),
      ext: e.agent_extension || undefined,
      phone: e.phone || undefined,
      userId: e.id,
      _entry: e,
    }));
    const findAgentEntry = (nameOrExt: string) => {
      const matched = canonicalizeAgentCandidate({ name: nameOrExt }, canonicalDir);
      if (matched) return matched._entry;
      const clean = String(nameOrExt || '').trim().replace(/^u/i, '').toLowerCase();
      if (!clean) return undefined;
      return allEntries.find(
        (e) =>
          (e.agent_extension && e.agent_extension.toLowerCase() === clean) ||
          (e.provider_name && e.provider_name.toLowerCase() === clean) ||
          (e.full_name && e.full_name.toLowerCase() === clean) ||
          (e.phone && getLast10(e.phone) === getLast10(clean) && getLast10(clean).length >= 7)
      );
    };

    const tenMinAgo = Date.now() - 10 * 60 * 1000;
    for (const c of callsRes.recordset || []) {
      const st = String(c.status || '').toLowerCase();
      const isAnswered = ['answered', 'completed'].includes(st) || Number(c.duration || 0) > 0;
      const isLive = ['initiated', 'ringing', 'in-progress', 'active', 'live'].includes(st) && c.initiated_at && new Date(c.initiated_at).getTime() >= tenMinAgo;
      const matchedSet = new Set<any>();

      let parsedDa: Array<{ name?: string; ext?: string; phone?: string; answered?: boolean }> = [];
      if (c.dialed_agents_json) {
        try {
          const p = JSON.parse(c.dialed_agents_json);
          if (Array.isArray(p)) parsedDa = p;
        } catch {}
      }
      for (const da of parsedDa) {
        const subTokens = extractAgentNamesFromToken(String(da?.name || ''));
        const candidateNames = subTokens.length > 0 ? subTokens : [{ name: String(da?.name || ''), transferredAway: false }];
        for (const sub of candidateNames) {
          const entry =
            (da.ext && findAgentEntry(da.ext)) ||
            (da.phone && findAgentEntry(da.phone)) ||
            (sub.name && findAgentEntry(sub.name));
          if (entry && !matchedSet.has(entry)) {
            matchedSet.add(entry);
            entry.total_calls += 1;
            if (c.direction === 'inbound') entry.incoming_calls += 1;
            else entry.outgoing_calls += 1;
            if (da.answered && !sub.transferredAway) {
              entry.answered_calls += 1;
              entry.talk_time_seconds += Number(c.duration || 0);
            } else {
              entry.missed_calls += 1;
            }
            if (isLive) entry.on_call = 1;
          }
        }
      }

      if (matchedSet.size === 0) {
        const fallbackEntry =
          (c.assigned_to && allEntries.find((e) => e.id === c.assigned_to)) ||
          (c.direction === 'outbound' && c.caller_number ? findAgentEntry(c.caller_number) : undefined);
        if (fallbackEntry) {
          fallbackEntry.total_calls += 1;
          if (c.direction === 'inbound') fallbackEntry.incoming_calls += 1;
          else fallbackEntry.outgoing_calls += 1;
          if (isAnswered) {
            fallbackEntry.answered_calls += 1;
            fallbackEntry.talk_time_seconds += Number(c.duration || 0);
          } else {
            fallbackEntry.missed_calls += 1;
          }
          if (isLive) fallbackEntry.on_call = 1;
        }
      }
    }

    const agents = allEntries
      .map((a) => {
        const workSeconds = a.first_login
          ? Math.max(a.talk_time_seconds, Math.floor(((a.last_logout ? new Date(a.last_logout).getTime() : Date.now()) - new Date(a.first_login).getTime()) / 1000))
          : a.talk_time_seconds > 0
            ? a.talk_time_seconds
            : 0;
        const idleSeconds = Math.max(0, workSeconds - a.talk_time_seconds);
        const answerRate = a.total_calls > 0 ? Math.round((a.answered_calls / a.total_calls) * 100) : 0;
        const productivity = workSeconds > 0 ? Math.min(100, Math.round((a.talk_time_seconds / workSeconds) * 100)) : 0;

        return {
          ...a,
          agent_name: a.provider_name || a.full_name,
          extension: a.agent_extension,
          status: a.on_call ? 'On Call' : a.is_online ? 'Online' : 'Offline',
          work_time_seconds: workSeconds,
          idle_time_seconds: idleSeconds,
          break_time_seconds: 0,
          answer_rate: answerRate,
          productivity_rate: productivity,
        };
      })
      .sort((a, b) => b.total_calls - a.total_calls || String(a.agent_name).localeCompare(String(b.agent_name)));

    const totalCalls = agents.reduce((acc: number, a: any) => acc + Number(a.total_calls || 0), 0);
    const answeredCalls = agents.reduce((acc: number, a: any) => acc + Number(a.answered_calls || 0), 0);
    const missedCalls = agents.reduce((acc: number, a: any) => acc + Number(a.missed_calls || 0), 0);
    const onlineAgents = agents.filter((a: any) => a.is_online).length;

    const summary = {
      totalAgents: agents.length,
      online: onlineAgents,
      onlineAgents,
      onCall: agents.filter((a: any) => a.on_call).length,
      totalCalls,
      inboundCalls: agents.reduce((acc: number, a: any) => acc + Number(a.incoming_calls || 0), 0),
      outboundCalls: agents.reduce((acc: number, a: any) => acc + Number(a.outgoing_calls || 0), 0),
      answered: answeredCalls,
      answeredCalls,
      missed: missedCalls,
      missedCalls,
      totalTalkSeconds: agents.reduce((acc: number, a: any) => acc + Number(a.talk_time_seconds || 0), 0),
      avgAnswerRate: totalCalls > 0 ? Math.round((answeredCalls / totalCalls) * 100) : 0,
      avgProductivity: agents.length > 0 ? Math.round(agents.reduce((acc: number, a: any) => acc + a.productivity_rate, 0) / agents.length) : 0,
    };

    sendSuccess(res, { summary, agents });
  } catch (err: any) {
    sendError(res, err.message, 500);
  }
});

// Comprehensive Calling Dashboard Stats (/ivr/reports/dashboard)
router.get('/reports/dashboard', requirePermission('calling', 'history', 'view'), async (req: Request, res: Response) => {
  try {
    const pool = getPool();
    const dateFrom = parseDateFrom(req.query.dateFrom, 30);
    const dateTo = parseDateTo(req.query.dateTo);
    const did = req.query.did && req.query.did !== 'all' ? String(req.query.did) : null;

    const reqDb = pool.request().input('date_from', sql.DateTime2, dateFrom).input('date_to', sql.DateTime2, dateTo);
    let didFilter = '';
    if (did) {
      didFilter = ' AND c.did_number = @did';
      reqDb.input('did', sql.NVarChar, did);
    }

    const statsRes = await reqDb.query(`
      SELECT
        -- Incoming
        SUM(CASE WHEN c.direction = 'inbound' THEN 1 ELSE 0 END) as in_total,
        SUM(CASE WHEN c.direction = 'inbound' AND c.status IN ('answered','completed') THEN 1 ELSE 0 END) as in_answered,
        SUM(CASE WHEN c.direction = 'inbound' AND c.status = 'missed' THEN 1 ELSE 0 END) as in_missed,
        SUM(CASE WHEN c.direction = 'inbound' AND c.status LIKE '%ivr%' THEN 1 ELSE 0 END) as in_ivr,
        ISNULL(SUM(CASE WHEN c.direction = 'inbound' THEN c.duration ELSE 0 END), 0) as in_seconds,
        -- Outgoing
        SUM(CASE WHEN c.direction = 'outbound' AND ISNULL(c.call_type, 'Outgoing') = 'Outgoing' THEN 1 ELSE 0 END) as out_total,
        SUM(CASE WHEN c.direction = 'outbound' AND ISNULL(c.call_type, 'Outgoing') = 'Outgoing' AND c.status IN ('answered','completed') THEN 1 ELSE 0 END) as out_answered,
        SUM(CASE WHEN c.direction = 'outbound' AND ISNULL(c.call_type, 'Outgoing') = 'Outgoing' AND c.status = 'missed' THEN 1 ELSE 0 END) as out_missed,
        SUM(CASE WHEN c.direction = 'outbound' AND ISNULL(c.call_type, 'Outgoing') = 'Outgoing' AND c.status = 'failed' THEN 1 ELSE 0 END) as out_failed,
        ISNULL(SUM(CASE WHEN c.direction = 'outbound' AND ISNULL(c.call_type, 'Outgoing') = 'Outgoing' THEN c.duration ELSE 0 END), 0) as out_seconds,
        -- Click2Call
        SUM(CASE WHEN c.call_type IN ('Click2Call', 'CTC', 'click_to_call') THEN 1 ELSE 0 END) as c2c_total,
        SUM(CASE WHEN c.call_type IN ('Click2Call', 'CTC', 'click_to_call') AND c.status IN ('answered','completed') THEN 1 ELSE 0 END) as c2c_answered,
        SUM(CASE WHEN c.call_type IN ('Click2Call', 'CTC', 'click_to_call') AND c.status IN ('missed','failed') THEN 1 ELSE 0 END) as c2c_missed,
        ISNULL(SUM(CASE WHEN c.call_type IN ('Click2Call', 'CTC', 'click_to_call') THEN c.duration ELSE 0 END), 0) as c2c_seconds,
        -- Dialer
        SUM(CASE WHEN c.call_type = 'Dialer' THEN 1 ELSE 0 END) as dialer_total,
        SUM(CASE WHEN c.call_type = 'Dialer' AND c.status IN ('answered','completed') THEN 1 ELSE 0 END) as dialer_answered,
        SUM(CASE WHEN c.call_type = 'Dialer' AND c.status = 'missed' THEN 1 ELSE 0 END) as dialer_missed,
        ISNULL(SUM(CASE WHEN c.call_type = 'Dialer' THEN c.duration ELSE 0 END), 0) as dialer_seconds
      FROM calls c
      WHERE c.initiated_at BETWEEN @date_from AND @date_to ${didFilter}
    `);

    const clickConnectRes = await pool
      .request()
      .input('date_from', sql.DateTime2, dateFrom)
      .input('date_to', sql.DateTime2, dateTo)
      .query(`
        SELECT
          COUNT(1) as total,
          SUM(CASE WHEN mode = 'single' THEN 1 ELSE 0 END) as single,
          SUM(CASE WHEN mode = 'persistent' THEN 1 ELSE 0 END) as persistent,
          SUM(CASE WHEN status IN ('connected','completed','answered') THEN 1 ELSE 0 END) as connected,
          SUM(CASE WHEN status NOT IN ('connected','completed','answered') THEN 1 ELSE 0 END) as not_connected,
          ISNULL(SUM(duration), 0) as total_seconds,
          ISNULL(AVG(CAST(duration as FLOAT)), 0) as avg_talk_sec
        FROM ivr_click_connect_logs
        WHERE created_at BETWEEN @date_from AND @date_to
      `);

    const flowReportRes = await pool
      .request()
      .input('date_from', sql.DateTime2, dateFrom)
      .input('date_to', sql.DateTime2, dateTo)
      .query(`
        SELECT
          ISNULL(NULLIF(call_flow_name, ''), 'Direct Incoming') as flow_name,
          COUNT(1) as total,
          SUM(CASE WHEN status IN ('answered','completed') THEN 1 ELSE 0 END) as answered,
          SUM(CASE WHEN status = 'missed' THEN 1 ELSE 0 END) as missed,
          SUM(CASE WHEN status LIKE '%ivr%' THEN 1 ELSE 0 END) as ivr_managed
        FROM calls
        WHERE initiated_at BETWEEN @date_from AND @date_to
        GROUP BY ISNULL(NULLIF(call_flow_name, ''), 'Direct Incoming')
      `);

    const tagReportRes = await pool
      .request()
      .input('date_from', sql.DateTime2, dateFrom)
      .input('date_to', sql.DateTime2, dateTo)
      .query(`
        SELECT
          ISNULL(call_tag, 'Untagged') as tag,
          ISNULL(call_tag, 'Untagged') as call_tag,
          COUNT(1) as total,
          COUNT(1) as total_calls,
          SUM(CASE WHEN status IN ('answered','completed') THEN 1 ELSE 0 END) as answered,
          SUM(CASE WHEN status = 'missed' THEN 1 ELSE 0 END) as missed
        FROM calls
        WHERE initiated_at BETWEEN @date_from AND @date_to
        GROUP BY ISNULL(call_tag, 'Untagged')
      `);

    const countsRes = await pool.request().query(`
      SELECT
        (SELECT COUNT(1) FROM ivr_dids WHERE is_active = 1) as totalDids,
        (SELECT COUNT(1) FROM ivr_call_flows WHERE is_active = 1) as totalFlows,
        (SELECT COUNT(1) FROM ivr_departments WHERE is_active = 1) as totalDepartments,
        (SELECT COUNT(1) FROM ivr_call_queues WHERE is_active = 1) as totalQueues,
        (SELECT COUNT(1) FROM ivr_blocked_numbers WHERE is_active = 1) as blockedNumbers,
        (SELECT COUNT(1) FROM users WHERE deleted_at IS NULL AND is_active = 1) as activeAgents,
        (SELECT COUNT(1) FROM ivr_agents WHERE is_active = 1) as onlineAgents
    `);

    const raw = statsRes.recordset[0] || {};
    const inTotal = Number(raw.in_total || 0);
    const outTotal = Number(raw.out_total || 0);
    const c2cTotal = Number(raw.c2c_total || 0);
    const dialerTotal = Number(raw.dialer_total || 0);

    sendSuccess(res, {
      accountSummary: countsRes.recordset[0] || {
        totalDids: 0,
        totalFlows: 0,
        totalDepartments: 0,
        totalQueues: 0,
        blockedNumbers: 0,
        activeAgents: 0,
        onlineAgents: 0,
      },
      categories: {
        incoming: {
          total: inTotal,
          answered: Number(raw.in_answered || 0),
          missed: Number(raw.in_missed || 0),
          ivrManaged: Number(raw.in_ivr || 0),
          totalSeconds: Number(raw.in_seconds || 0),
          avgDuration: inTotal > 0 ? Number(raw.in_seconds || 0) / inTotal : 0,
        },
        outgoing: {
          total: outTotal,
          answered: Number(raw.out_answered || 0),
          missed: Number(raw.out_missed || 0),
          failed: Number(raw.out_failed || 0),
          totalSeconds: Number(raw.out_seconds || 0),
          avgDuration: outTotal > 0 ? Number(raw.out_seconds || 0) / outTotal : 0,
        },
        click2call: {
          total: c2cTotal,
          answered: Number(raw.c2c_answered || 0),
          missed: Number(raw.c2c_missed || 0),
          totalSeconds: Number(raw.c2c_seconds || 0),
          avgDuration: c2cTotal > 0 ? Number(raw.c2c_seconds || 0) / c2cTotal : 0,
        },
        dialer: {
          total: dialerTotal,
          answered: Number(raw.dialer_answered || 0),
          missed: Number(raw.dialer_missed || 0),
          totalSeconds: Number(raw.dialer_seconds || 0),
          avgDuration: dialerTotal > 0 ? Number(raw.dialer_seconds || 0) / dialerTotal : 0,
        },
      },
      clickConnect: clickConnectRes.recordset[0] || { total: 0, single: 0, persistent: 0, connected: 0, not_connected: 0 },
      flowReport: flowReportRes.recordset || [],
      tagReport: tagReportRes.recordset || [],
    });
  } catch (err: any) {
    sendError(res, err.message, 500);
  }
});

// =========================================================================
// 10. WEBHOOKS & API LOGS
// =========================================================================

router.get('/webhooks', requirePermission('calling', 'ivr-settings', 'view'), async (_req: Request, res: Response) => {
  try {
    const pool = getPool();
    const resDb = await pool.request().query('SELECT * FROM ivr_webhooks ORDER BY created_at DESC');
    sendSuccess(res, resDb.recordset);
  } catch (err: any) {
    sendError(res, err.message, 500);
  }
});

router.post('/webhooks', requirePermission('calling', 'ivr-settings', 'edit'), async (req: Request, res: Response) => {
  const b = req.body || {};
  const url = b.url;
  const secretKey = String(b.secretKey ?? b.secret_key ?? process.env.IVR_WEBHOOK_SECRET ?? '').trim();
  const events = b.events ?? b.events_json;
  const variables = b.variables ?? b.variables_json;

  if (!url) { sendError(res, 'Webhook URL is required', 400); return; }
  if (!secretKey) { sendError(res, 'Webhook secretKey (or IVR_WEBHOOK_SECRET) is required', 400); return; }

  try {
    const regResult = await ivrService.registerWebhook(url, secretKey);
    const pool = getPool();
    const result = await pool
      .request()
      .input('url', sql.NVarChar, String(url).trim())
      .input('secret_key', sql.NVarChar, secretKey)
      .input('events_json', sql.NVarChar, typeof events === 'string' ? events : JSON.stringify(events || ['call_logs', 'live_events']))
      .input('variables_json', sql.NVarChar, typeof variables === 'string' ? variables : JSON.stringify(variables || []))
      .input('created_by', sql.UniqueIdentifier, req.user?.userId || null)
      .query(`
        INSERT INTO ivr_webhooks (url, secret_key, events_json, variables_json, created_by)
        OUTPUT INSERTED.*
        VALUES (@url, @secret_key, @events_json, @variables_json, @created_by)
      `);

    sendSuccess(res, { ...result.recordset[0], providerSync: regResult }, 'Webhook saved cleanly', 201);
  } catch (err: any) {
    sendError(res, err.message, 500);
  }
});

router.delete('/webhooks/:id', requirePermission('calling', 'ivr-settings', 'edit'), async (req: Request, res: Response) => {
  if (!isUuid(req.params.id)) { sendError(res, 'Invalid webhook ID', 400); return; }
  try {
    const pool = getPool();
    await pool.request().input('id', sql.UniqueIdentifier, req.params.id).query('DELETE FROM ivr_webhooks WHERE id = @id');
    sendSuccess(res, null, 'Webhook deleted');
  } catch (err: any) {
    sendError(res, err.message, 500);
  }
});

router.get('/api-logs', requirePermission('calling', 'ivr-settings', 'view'), async (req: Request, res: Response) => {
  try {
    const pool = getPool();
    const logType = req.query.logType && req.query.logType !== 'all' ? String(req.query.logType) : null;
    const reqDb = pool.request();
    let where = '';
    if (logType) {
      where = 'WHERE log_type = @log_type';
      reqDb.input('log_type', sql.NVarChar, logType);
    }
    const resDb = await reqDb.query(`SELECT TOP 100 * FROM ivr_api_logs ${where} ORDER BY created_at DESC`);
    sendSuccess(res, resDb.recordset);
  } catch (err: any) {
    sendError(res, err.message, 500);
  }
});

// =========================================================================
// 11. IVR PORTAL RULES, NOTE STATUSES, CALL TAGS, NOTIFICATIONS & VARIABLES
// =========================================================================

// Lightweight Note Statuses + Call Tags fetch for Call Logs modal & filters
router.get('/note-statuses', requirePermission('calling', 'history', 'view'), async (_req: Request, res: Response) => {
  try {
    await ensureIvrSchema();
    const pool = getPool();
    const [nsRes, tagRes] = await Promise.all([
      safeIvrQuery(pool, "SELECT id, status_name, ask_datetime, sort_order FROM ivr_note_statuses WHERE is_active = 1 AND LOWER(LTRIM(RTRIM(status_name))) <> 'new' ORDER BY sort_order ASC, status_name ASC"),
      safeIvrQuery(pool, 'SELECT id, tag_name, color FROM ivr_call_tags WHERE is_active = 1 ORDER BY tag_name ASC'),
    ]);
    let noteStatuses = nsRes.rows;
    if (noteStatuses.length === 0) {
      const remote = await ivrService.getNoteStatuses().catch(() => []);
      noteStatuses = remote
        .filter((r) => r.name && r.name.toLowerCase() !== 'new')
        .map((r, i) => ({ id: r.id || `remote-${i}`, status_name: r.name, ask_datetime: true, sort_order: i + 1 }));
    }
    sendSuccess(res, { noteStatuses, callTags: tagRes.rows });
  } catch (err: any) {
    sendError(res, err.message, 500);
  }
});

// Unified GET for all IVR Portal Settings & Rule tables
router.get('/portal-settings', requirePermission('calling', 'ivr-settings', 'view'), async (_req: Request, res: Response) => {
  try {
    await ensureIvrSchema();
    const pool = getPool();
    const [settRes, nsRes, tagRes, flowMapRes, acaRes, ipRes, permRes, varRes, smtpRes, apiCreds, portalCreds] = await Promise.all([
      safeIvrQuery<{ key: string; value: string }>(pool, "SELECT [key], [value] FROM settings WHERE category = 'ivr_rules'"),
      safeIvrQuery(pool, "SELECT * FROM ivr_note_statuses WHERE LOWER(LTRIM(RTRIM(status_name))) <> 'new' ORDER BY sort_order ASC, status_name ASC"),
      safeIvrQuery(pool, 'SELECT * FROM ivr_call_tags ORDER BY tag_name ASC'),
      safeIvrQuery(pool, 'SELECT * FROM ivr_flow_tag_mappings ORDER BY flow_name ASC'),
      safeIvrQuery(pool, 'SELECT * FROM ivr_after_call_actions ORDER BY created_at DESC'),
      safeIvrQuery(pool, 'SELECT * FROM ivr_allowed_ips ORDER BY created_at DESC'),
      safeIvrQuery(pool, 'SELECT * FROM ivr_permission_groups ORDER BY group_name ASC'),
      safeIvrQuery(pool, 'SELECT * FROM ivr_variables ORDER BY var_scope ASC, var_key ASC'),
      safeIvrQuery(pool, 'SELECT * FROM ivr_smtp_configs ORDER BY created_at DESC'),
      ivrService.getCredentials(),
      ivrPortalSyncService.getCredentials(),
    ]);

    const rawMap = new Map<string, string>();
    for (const r of settRes.rows) rawMap.set(r.key, r.value);
    const parseJson = (k: string, fallback: any) => {
      try {
        return rawMap.get(k) ? JSON.parse(rawMap.get(k)!) : fallback;
      } catch {
        return fallback;
      }
    };

    const tableErrors = [nsRes.error, tagRes.error, flowMapRes.error, acaRes.error, ipRes.error, permRes.error, varRes.error, smtpRes.error].filter(Boolean);
    let noteStatuses = nsRes.rows;
    let callTags = tagRes.rows;
    let flowTagMappings = flowMapRes.rows;
    let analysisPrompt = rawMap.get('ivr_analysis_prompt') || '';
    let notifications = parseJson('ivr_notifications_json', {});
    let dailyReport = parseJson('ivr_daily_report_json', {});
    let dedicatedAgent = parseJson('ivr_dedicated_agent_json', {});

    // Live fallback directly from IVR if local DB tables are missing/empty on restricted DB
    if (noteStatuses.length === 0) {
      const snap = await ivrPortalSyncService.fetchPortalSettingsSnapshot().catch(() => null);
      if (snap) {
        noteStatuses = snap.noteStatuses.map((s, idx) => ({ id: s.externalId || `live-${idx}`, status_name: s.statusName, ask_datetime: s.askDatetime, sort_order: idx + 1 }));
        if (callTags.length === 0) callTags = snap.callTags.map((t, idx) => ({ id: t.externalId || `tag-${idx}`, tag_name: t.tagName, color: 'fuchsia' }));
        if (flowTagMappings.length === 0) flowTagMappings = snap.flowTagMappings.map((f) => ({ flow_name: f.flowName, missed_tag: f.missedTag, connected_tag: f.connectedTag, ivr_managed_tag: f.managedTag }));
        if (!analysisPrompt && snap.analysisPrompt) analysisPrompt = snap.analysisPrompt;
        if (!Object.keys(notifications).length) notifications = snap.notifications;
        if (!Object.keys(dailyReport).length) dailyReport = snap.dailyReport;
        if (!Object.keys(dedicatedAgent).length) dedicatedAgent = snap.dedicatedAgent;
      } else {
        const remote = await ivrService.getNoteStatuses().catch(() => []);
        noteStatuses = remote
          .filter((r) => r.name && r.name.toLowerCase() !== 'new')
          .map((r, i) => ({ id: r.id || `remote-${i}`, status_name: r.name, ask_datetime: true, sort_order: i + 1 }));
      }
    }

    const rawTok = apiCreds.token || '';
    const maskedToken = rawTok
      ? `${rawTok.slice(0, 4)}${'*'.repeat(Math.max(4, rawTok.length - 8))}${rawTok.slice(-4)}`
      : '';

    sendSuccess(res, {
      schemaError: tableErrors[0] || getLastIvrSchemaError() || null,
      rules: {
        allowAllIps: rawMap.get('ivr_allow_all_ips') !== 'false',
        notifications,
        dailyReport,
        dedicatedAgent,
        mohEnabled: rawMap.get('ivr_moh_enabled') === 'true',
        analysisPrompt,
      },
      gateway: {
        apiBaseUrl: apiCreds.baseUrl,
        didNumber: apiCreds.did,
        hasToken: Boolean(rawTok),
        tokenMasked: maskedToken,
        webhookSecretConfigured: Boolean(env.IVR_WEBHOOK_SECRET),
        portalUrl: portalCreds.url,
        portalEmail: portalCreds.email,
        portalConfigured: portalCreds.configured,
      },
      noteStatuses,
      callTags,
      flowTagMappings,
      afterCallActions: acaRes.rows,
      allowedIps: ipRes.rows,
      permissionGroups: permRes.rows,
      variables: varRes.rows,
      smtpConfigs: smtpRes.rows,
    });
  } catch (err: any) {
    sendError(res, err.message, 500);
  }
});

// Update IVR Gateway & Portal Sync Credentials
router.put('/portal-credentials', requirePermission('calling', 'ivr-settings', 'edit'), async (req: Request, res: Response) => {
  const b = req.body || {};
  try {
    const pool = getPool();
    const upsertIvrSetting = async (key: string, value: string, desc: string) => {
      await pool
        .request()
        .input('key', sql.NVarChar, key)
        .input('value', sql.NVarChar, value)
        .input('desc', sql.NVarChar, desc)
        .query(`
          IF EXISTS (SELECT 1 FROM settings WHERE [key] = @key)
            UPDATE settings SET value = @value, updated_at = GETUTCDATE() WHERE [key] = @key
          ELSE
            INSERT INTO settings (category, [key], value, data_type, description) VALUES ('ivr', @key, @value, 'string', @desc)
        `);
    };

    if (b.apiBaseUrl !== undefined && String(b.apiBaseUrl).trim()) {
      await upsertIvrSetting('ivr_api_base_url', String(b.apiBaseUrl).trim(), 'IVR API Base URL');
    }
    if (b.didNumber !== undefined) {
      await upsertIvrSetting('ivr_did_number', String(b.didNumber).trim(), 'IVR Default DID');
    }
    if (b.token && !String(b.token).includes('*')) {
      await upsertIvrSetting('ivr_token', String(b.token).trim(), 'IVR Solutions API Token');
    }
    if (b.portalUrl !== undefined) {
      await upsertIvrSetting('ivr_portal_url', String(b.portalUrl).trim().replace(/\/+$/, ''), 'IVR Admin Portal URL');
    }
    if (b.portalEmail !== undefined) {
      await upsertIvrSetting('ivr_portal_email', String(b.portalEmail).trim(), 'IVR Admin Portal Login Email');
    }
    if (b.portalPassword && !String(b.portalPassword).includes('*')) {
      await upsertIvrSetting('ivr_portal_password', String(b.portalPassword), 'IVR Admin Portal Password');
    }

    ivrPortalSyncService.invalidateSession();
    sendSuccess(res, null, 'IVR credentials saved');
  } catch (err: any) {
    sendError(res, err.message, 500);
  }
});

// Update unified rule settings
router.put('/portal-settings', requirePermission('calling', 'ivr-settings', 'edit'), async (req: Request, res: Response) => {
  const b = req.body || {};
  try {
    const pool = getPool();
    const upsertSetting = async (key: string, value: string, desc: string) => {
      await pool
        .request()
        .input('key', sql.NVarChar, key)
        .input('value', sql.NVarChar, value)
        .input('desc', sql.NVarChar, desc)
        .query(`
          IF EXISTS (SELECT 1 FROM settings WHERE [key] = @key)
            UPDATE settings SET value = @value, updated_at = GETUTCDATE() WHERE [key] = @key
          ELSE
            INSERT INTO settings (category, [key], value, data_type, description) VALUES ('ivr_rules', @key, @value, 'string', @desc)
        `);
    };

    if (b.allowAllIps !== undefined) await upsertSetting('ivr_allow_all_ips', b.allowAllIps ? 'true' : 'false', 'Allow all agent IPs');
    if (b.notifications !== undefined) await upsertSetting('ivr_notifications_json', toJsonStr(b.notifications, '{}')!, 'Call notifications');
    if (b.dailyReport !== undefined) await upsertSetting('ivr_daily_report_json', toJsonStr(b.dailyReport, '{}')!, 'Daily report config');
    if (b.dedicatedAgent !== undefined) await upsertSetting('ivr_dedicated_agent_json', toJsonStr(b.dedicatedAgent, '{}')!, 'Dedicated agent preferences');
    if (b.mohEnabled !== undefined) await upsertSetting('ivr_moh_enabled', b.mohEnabled ? 'true' : 'false', 'Custom MOH toggle');
    if (b.analysisPrompt !== undefined) await upsertSetting('ivr_analysis_prompt', String(b.analysisPrompt), 'Call Analysis Prompt');

    sendSuccess(res, null, 'IVR portal settings updated');
  } catch (err: any) {
    sendError(res, err.message, 500);
  }
});

// Note Status CRUD
router.post('/note-statuses', requirePermission('calling', 'ivr-settings', 'edit'), async (req: Request, res: Response) => {
  const statusName = String(req.body?.status_name || req.body?.statusName || '').trim();
  const askDatetime = Boolean(req.body?.ask_datetime ?? req.body?.askDatetime ?? true);
  if (!statusName) { sendError(res, 'Status name is required', 400); return; }
  try {
    const pool = getPool();
    const r = await pool
      .request()
      .input('status_name', sql.NVarChar, statusName)
      .input('ask_datetime', sql.Bit, askDatetime ? 1 : 0)
      .query(`
        IF EXISTS (SELECT 1 FROM ivr_note_statuses WHERE status_name = @status_name)
          UPDATE ivr_note_statuses SET ask_datetime = @ask_datetime, is_active = 1 OUTPUT INSERTED.* WHERE status_name = @status_name
        ELSE
          INSERT INTO ivr_note_statuses (status_name, ask_datetime, sort_order)
          OUTPUT INSERTED.*
          VALUES (@status_name, @ask_datetime, ISNULL((SELECT MAX(sort_order) FROM ivr_note_statuses), 0) + 1)
      `);
    sendSuccess(res, r.recordset[0], 'Note status saved', 201);
  } catch (err: any) {
    sendError(res, err.message, 500);
  }
});

router.patch('/note-statuses/:id', requirePermission('calling', 'ivr-settings', 'edit'), async (req: Request, res: Response) => {
  if (!isUuid(req.params.id)) { sendError(res, 'Invalid ID', 400); return; }
  const b = req.body || {};
  const statusName = b.status_name ?? b.statusName;
  const askDatetime = b.ask_datetime ?? b.askDatetime;
  try {
    const r = await getPool()
      .request()
      .input('id', sql.UniqueIdentifier, req.params.id)
      .input('status_name', sql.NVarChar, statusName !== undefined ? String(statusName).trim() : null)
      .input('ask_datetime', sql.Bit, askDatetime !== undefined ? (askDatetime ? 1 : 0) : null)
      .query(`
        UPDATE ivr_note_statuses
        SET
          status_name = ISNULL(NULLIF(@status_name, ''), status_name),
          ask_datetime = COALESCE(@ask_datetime, ask_datetime)
        OUTPUT INSERTED.*
        WHERE id = @id
      `);
    sendSuccess(res, r.recordset[0] || null, 'Note status updated');
  } catch (err: any) {
    sendError(res, err.message, 500);
  }
});

router.delete('/note-statuses/:id', requirePermission('calling', 'ivr-settings', 'edit'), async (req: Request, res: Response) => {
  if (!isUuid(req.params.id)) { sendError(res, 'Invalid ID', 400); return; }
  try {
    await getPool().request().input('id', sql.UniqueIdentifier, req.params.id).query('DELETE FROM ivr_note_statuses WHERE id = @id');
    sendSuccess(res, null, 'Note status removed');
  } catch (err: any) {
    sendError(res, err.message, 500);
  }
});

// Call Tags CRUD & Flow-Tag Mapping
router.post('/call-tags', requirePermission('calling', 'ivr-settings', 'edit'), async (req: Request, res: Response) => {
  const tagName = String(req.body?.tag_name || req.body?.tagName || '').trim();
  const color = String(req.body?.color || 'fuchsia').trim();
  if (!tagName) { sendError(res, 'Tag name is required', 400); return; }
  try {
    const r = await getPool()
      .request()
      .input('tag_name', sql.NVarChar, tagName)
      .input('color', sql.NVarChar, color)
      .query(`
        IF EXISTS (SELECT 1 FROM ivr_call_tags WHERE tag_name = @tag_name)
          UPDATE ivr_call_tags SET color = @color, is_active = 1 OUTPUT INSERTED.* WHERE tag_name = @tag_name
        ELSE
          INSERT INTO ivr_call_tags (tag_name, color) OUTPUT INSERTED.* VALUES (@tag_name, @color)
      `);
    sendSuccess(res, r.recordset[0], 'Call tag saved', 201);
  } catch (err: any) {
    sendError(res, err.message, 500);
  }
});

router.delete('/call-tags/:id', requirePermission('calling', 'ivr-settings', 'edit'), async (req: Request, res: Response) => {
  if (!isUuid(req.params.id)) { sendError(res, 'Invalid ID', 400); return; }
  try {
    await getPool().request().input('id', sql.UniqueIdentifier, req.params.id).query('DELETE FROM ivr_call_tags WHERE id = @id');
    sendSuccess(res, null, 'Call tag removed');
  } catch (err: any) {
    sendError(res, err.message, 500);
  }
});

router.put('/flow-tag-mappings', requirePermission('calling', 'ivr-settings', 'edit'), async (req: Request, res: Response) => {
  const mappings: Array<{ flow_name: string; missed_tag?: string | null; connected_tag?: string | null; ivr_managed_tag?: string | null }> =
    Array.isArray(req.body?.mappings) ? req.body.mappings : req.body?.flow_name ? [req.body] : [];
  try {
    const pool = getPool();
    for (const m of mappings) {
      if (!m.flow_name) continue;
      await pool
        .request()
        .input('flow_name', sql.NVarChar, m.flow_name)
        .input('missed_tag', sql.NVarChar, m.missed_tag || null)
        .input('connected_tag', sql.NVarChar, m.connected_tag || null)
        .input('ivr_managed_tag', sql.NVarChar, m.ivr_managed_tag || null)
        .query(`
          MERGE ivr_flow_tag_mappings AS t
          USING (SELECT @flow_name AS flow_name) AS s ON t.flow_name = s.flow_name
          WHEN MATCHED THEN
            UPDATE SET missed_tag = @missed_tag, connected_tag = @connected_tag, ivr_managed_tag = @ivr_managed_tag, updated_at = GETUTCDATE()
          WHEN NOT MATCHED THEN
            INSERT (flow_name, missed_tag, connected_tag, ivr_managed_tag) VALUES (@flow_name, @missed_tag, @connected_tag, @ivr_managed_tag);
        `);
    }
    sendSuccess(res, null, 'Flow-to-tag mappings saved');
  } catch (err: any) {
    sendError(res, err.message, 500);
  }
});

// After Call Action Rules CRUD
router.post('/after-call-actions', requirePermission('calling', 'ivr-settings', 'edit'), async (req: Request, res: Response) => {
  const b = req.body || {};
  if (!b.channel || !b.trigger_event || !b.action_type) {
    sendError(res, 'Channel, trigger event, and action type are required', 400);
    return;
  }
  try {
    const r = await getPool()
      .request()
      .input('channel', sql.NVarChar, String(b.channel))
      .input('trigger_event', sql.NVarChar, String(b.trigger_event))
      .input('action_type', sql.NVarChar, String(b.action_type))
      .input('filter_dids', sql.NVarChar, toJsonStr(b.filter_dids))
      .input('filter_flows', sql.NVarChar, toJsonStr(b.filter_flows))
      .input('filter_agents', sql.NVarChar, toJsonStr(b.filter_agents))
      .input('config_json', sql.NVarChar, toJsonStr(b.config_json, '{}'))
      .query(`
        INSERT INTO ivr_after_call_actions (channel, trigger_event, action_type, filter_dids, filter_flows, filter_agents, config_json)
        OUTPUT INSERTED.*
        VALUES (@channel, @trigger_event, @action_type, @filter_dids, @filter_flows, @filter_agents, @config_json)
      `);
    sendSuccess(res, r.recordset[0], 'After-call action rule added', 201);
  } catch (err: any) {
    sendError(res, err.message, 500);
  }
});

router.delete('/after-call-actions/:id', requirePermission('calling', 'ivr-settings', 'edit'), async (req: Request, res: Response) => {
  if (!isUuid(req.params.id)) { sendError(res, 'Invalid ID', 400); return; }
  try {
    await getPool().request().input('id', sql.UniqueIdentifier, req.params.id).query('DELETE FROM ivr_after_call_actions WHERE id = @id');
    sendSuccess(res, null, 'After-call action deleted');
  } catch (err: any) {
    sendError(res, err.message, 500);
  }
});

// Allowed IPs CRUD
router.post('/allowed-ips', requirePermission('calling', 'ivr-settings', 'edit'), async (req: Request, res: Response) => {
  const label = String(req.body?.label || '').trim();
  const ipAddress = String(req.body?.ip_address || '').trim();
  if (!label || !ipAddress) { sendError(res, 'Label and IP address are required', 400); return; }
  try {
    const r = await getPool()
      .request()
      .input('label', sql.NVarChar, label)
      .input('ip_address', sql.NVarChar, ipAddress)
      .query('INSERT INTO ivr_allowed_ips (label, ip_address) OUTPUT INSERTED.* VALUES (@label, @ip_address)');
    sendSuccess(res, r.recordset[0], 'Allowed IP saved', 201);
  } catch (err: any) {
    sendError(res, err.message, 500);
  }
});

router.delete('/allowed-ips/:id', requirePermission('calling', 'ivr-settings', 'edit'), async (req: Request, res: Response) => {
  if (!isUuid(req.params.id)) { sendError(res, 'Invalid ID', 400); return; }
  try {
    await getPool().request().input('id', sql.UniqueIdentifier, req.params.id).query('DELETE FROM ivr_allowed_ips WHERE id = @id');
    sendSuccess(res, null, 'Allowed IP removed');
  } catch (err: any) {
    sendError(res, err.message, 500);
  }
});

// Agent Permission Group Update
router.put('/permission-groups/:id', requirePermission('calling', 'ivr-settings', 'edit'), async (req: Request, res: Response) => {
  if (!isUuid(req.params.id)) { sendError(res, 'Invalid ID', 400); return; }
  const permsJson = toJsonStr(req.body?.permissions || req.body?.permissions_json);
  if (!permsJson) { sendError(res, 'Permissions JSON required', 400); return; }
  try {
    await getPool()
      .request()
      .input('id', sql.UniqueIdentifier, req.params.id)
      .input('permissions_json', sql.NVarChar, permsJson)
      .query('UPDATE ivr_permission_groups SET permissions_json = @permissions_json, updated_at = GETUTCDATE() WHERE id = @id');
    sendSuccess(res, null, 'Permission group updated');
  } catch (err: any) {
    sendError(res, err.message, 500);
  }
});

// Variables CRUD
router.post('/variables', requirePermission('calling', 'ivr-settings', 'edit'), async (req: Request, res: Response) => {
  const varKey = String(req.body?.var_key || '').trim();
  const varScope = String(req.body?.var_scope || 'custom').trim();
  const defaultValue = String(req.body?.default_value || '').trim();
  const description = String(req.body?.description || '').trim();
  if (!varKey) { sendError(res, 'Variable key is required', 400); return; }
  try {
    const r = await getPool()
      .request()
      .input('var_key', sql.NVarChar, varKey)
      .input('var_scope', sql.NVarChar, varScope)
      .input('default_value', sql.NVarChar, defaultValue)
      .input('description', sql.NVarChar, description)
      .query(`
        IF EXISTS (SELECT 1 FROM ivr_variables WHERE var_key = @var_key)
          UPDATE ivr_variables SET var_scope = @var_scope, default_value = @default_value, description = @description OUTPUT INSERTED.* WHERE var_key = @var_key
        ELSE
          INSERT INTO ivr_variables (var_key, var_scope, default_value, description) OUTPUT INSERTED.* VALUES (@var_key, @var_scope, @default_value, @description)
      `);
    sendSuccess(res, r.recordset[0], 'Variable saved', 201);
  } catch (err: any) {
    sendError(res, err.message, 500);
  }
});

router.delete('/variables/:id', requirePermission('calling', 'ivr-settings', 'edit'), async (req: Request, res: Response) => {
  if (!isUuid(req.params.id)) { sendError(res, 'Invalid ID', 400); return; }
  try {
    await getPool().request().input('id', sql.UniqueIdentifier, req.params.id).query("DELETE FROM ivr_variables WHERE id = @id AND var_scope <> 'system'");
    sendSuccess(res, null, 'Variable deleted');
  } catch (err: any) {
    sendError(res, err.message, 500);
  }
});

// SMTP Config CRUD
router.post('/smtp-configs', requirePermission('calling', 'ivr-settings', 'edit'), async (req: Request, res: Response) => {
  const b = req.body || {};
  if (!b.name || !b.host || !b.username) {
    sendError(res, 'Name, host, and username are required', 400);
    return;
  }
  try {
    const r = await getPool()
      .request()
      .input('name', sql.NVarChar, String(b.name))
      .input('host', sql.NVarChar, String(b.host))
      .input('port', sql.Int, Number(b.port || 587))
      .input('username', sql.NVarChar, String(b.username))
      .input('encryption', sql.NVarChar, String(b.encryption || 'tls'))
      .input('from_email', sql.NVarChar, b.from_email ? String(b.from_email) : null)
      .query(`
        INSERT INTO ivr_smtp_configs (name, host, port, username, encryption, from_email)
        OUTPUT INSERTED.*
        VALUES (@name, @host, @port, @username, @encryption, @from_email)
      `);
    sendSuccess(res, r.recordset[0], 'SMTP config saved', 201);
  } catch (err: any) {
    sendError(res, err.message, 500);
  }
});

router.delete('/smtp-configs/:id', requirePermission('calling', 'ivr-settings', 'edit'), async (req: Request, res: Response) => {
  if (!isUuid(req.params.id)) { sendError(res, 'Invalid ID', 400); return; }
  try {
    await getPool().request().input('id', sql.UniqueIdentifier, req.params.id).query('DELETE FROM ivr_smtp_configs WHERE id = @id');
    sendSuccess(res, null, 'SMTP config deleted');
  } catch (err: any) {
    sendError(res, err.message, 500);
  }
});

// Sync Note Statuses live from IVR Portal + /api/get_call_status
router.post('/note-statuses/sync', requirePermission('calling', 'ivr-settings', 'edit'), async (_req: Request, res: Response) => {
  try {
    await ensureIvrSchema(true);
    const pool = getPool();
    const portalSnap = await ivrPortalSyncService.fetchPortalSettingsSnapshot().catch(() => null);
    const itemsToSync = portalSnap?.noteStatuses?.length
      ? portalSnap.noteStatuses
      : (await ivrService.getNoteStatuses().catch(() => [])).map((r) => ({ statusName: r.name, askDatetime: true }));

    let synced = 0;
    let dbWarning: string | undefined;
    try {
      await pool.request().query("DELETE FROM ivr_note_statuses WHERE LOWER(LTRIM(RTRIM(status_name))) = 'new'");
      for (let i = 0; i < itemsToSync.length; i++) {
        const name = String(itemsToSync[i].statusName || '').trim();
        if (!name || name.toLowerCase() === 'new') continue;
        await pool
          .request()
          .input('status_name', sql.NVarChar, name)
          .input('ask_datetime', sql.Bit, itemsToSync[i].askDatetime ? 1 : 0)
          .input('sort_order', sql.Int, i + 1)
          .query(`
            IF EXISTS (SELECT 1 FROM ivr_note_statuses WHERE status_name = @status_name)
              UPDATE ivr_note_statuses SET ask_datetime = @ask_datetime, sort_order = @sort_order, is_active = 1 WHERE status_name = @status_name
            ELSE
              INSERT INTO ivr_note_statuses (status_name, ask_datetime, sort_order) VALUES (@status_name, @ask_datetime, @sort_order)
          `);
        synced++;
      }
      const allRes = await pool.request().query("SELECT * FROM ivr_note_statuses WHERE LOWER(LTRIM(RTRIM(status_name))) <> 'new' ORDER BY sort_order ASC, status_name ASC");
      sendSuccess(res, { synced, items: allRes.recordset }, `Synced ${synced} note statuses from IVR`);
      return;
    } catch (dbErr: any) {
      dbWarning = dbErr?.message;
    }

    const fallbackItems = itemsToSync
      .filter((x) => x.statusName && x.statusName.toLowerCase() !== 'new')
      .map((x, idx) => ({ id: `remote-${idx}`, status_name: x.statusName, ask_datetime: x.askDatetime, sort_order: idx + 1 }));
    sendSuccess(
      res,
      { synced: fallbackItems.length, items: fallbackItems, persisted: false, warning: dbWarning },
      dbWarning ? `Loaded ${fallbackItems.length} live note statuses from IVR (DB save skipped: ${dbWarning})` : `Loaded ${fallbackItems.length} note statuses`
    );
  } catch (err: any) {
    sendError(res, err.message, 500);
  }
});

// Full One-Click Live Sync for ALL 12 IVR Settings Sections & Metadata
router.post('/portal/sync-all', requirePermission('calling', 'ivr-settings', 'edit'), async (_req: Request, res: Response) => {
  try {
    await ensureIvrSchema();
    const pool = getPool();
    const portalSnap = await ivrPortalSyncService.fetchPortalSettingsSnapshot();
    if (!portalSnap) {
      sendError(res, 'IVR Portal credentials not configured or login failed. Save Portal URL/Email/Password under API Token first.', 400);
      return;
    }

    const upsertRule = async (key: string, value: string, desc: string) => {
      await pool
        .request()
        .input('key', sql.NVarChar, key)
        .input('value', sql.NVarChar, value)
        .input('desc', sql.NVarChar, desc)
        .query(`
          IF EXISTS (SELECT 1 FROM settings WHERE [key] = @key)
            UPDATE settings SET value = @value, updated_at = GETUTCDATE() WHERE [key] = @key
          ELSE
            INSERT INTO settings (category, [key], value, data_type, description) VALUES ('ivr_rules', @key, @value, 'string', @desc)
        `);
    };

    await upsertRule('ivr_allow_all_ips', portalSnap.allowAllIps ? 'true' : 'false', 'Allow all agent IPs');
    await upsertRule('ivr_notifications_json', JSON.stringify(portalSnap.notifications), 'IVR notification rules');
    await upsertRule('ivr_daily_report_json', JSON.stringify(portalSnap.dailyReport), 'IVR daily report rules');
    await upsertRule('ivr_dedicated_agent_json', JSON.stringify(portalSnap.dedicatedAgent), 'IVR dedicated agent preferences');
    if (portalSnap.analysisPrompt) {
      await upsertRule('ivr_analysis_prompt', portalSnap.analysisPrompt, 'Call Analysis Prompt');
    }

    // Sync Note Statuses cleanly
    await pool.request().query("DELETE FROM ivr_note_statuses WHERE LOWER(LTRIM(RTRIM(status_name))) = 'new'");
    for (let i = 0; i < portalSnap.noteStatuses.length; i++) {
      const ns = portalSnap.noteStatuses[i];
      await pool
        .request()
        .input('status_name', sql.NVarChar, ns.statusName)
        .input('ask_datetime', sql.Bit, ns.askDatetime ? 1 : 0)
        .input('sort_order', sql.Int, i + 1)
        .query(`
          IF EXISTS (SELECT 1 FROM ivr_note_statuses WHERE status_name = @status_name)
            UPDATE ivr_note_statuses SET ask_datetime = @ask_datetime, sort_order = @sort_order, is_active = 1 WHERE status_name = @status_name
          ELSE
            INSERT INTO ivr_note_statuses (status_name, ask_datetime, sort_order) VALUES (@status_name, @ask_datetime, @sort_order)
        `);
    }

    // Sync Call Tags
    for (const tag of portalSnap.callTags) {
      await pool
        .request()
        .input('tag_name', sql.NVarChar, tag.tagName)
        .query(`
          IF NOT EXISTS (SELECT 1 FROM ivr_call_tags WHERE tag_name = @tag_name)
            INSERT INTO ivr_call_tags (tag_name, color) VALUES (@tag_name, 'fuchsia')
        `);
    }

    // Sync Flow-to-Tag Mappings
    for (const fm of portalSnap.flowTagMappings) {
      await pool
        .request()
        .input('flow_name', sql.NVarChar, fm.flowName)
        .input('missed_tag', sql.NVarChar, fm.missedTag || null)
        .input('connected_tag', sql.NVarChar, fm.connectedTag || null)
        .input('ivr_managed_tag', sql.NVarChar, fm.managedTag || null)
        .query(`
          MERGE ivr_flow_tag_mappings AS t
          USING (SELECT @flow_name AS flow_name) AS s ON t.flow_name = s.flow_name
          WHEN MATCHED THEN
            UPDATE SET missed_tag = @missed_tag, connected_tag = @connected_tag, ivr_managed_tag = @ivr_managed_tag, updated_at = GETUTCDATE()
          WHEN NOT MATCHED THEN
            INSERT (flow_name, missed_tag, connected_tag, ivr_managed_tag) VALUES (@flow_name, @missed_tag, @connected_tag, @ivr_managed_tag);
        `);
    }

    // Sync Allowed IPs
    for (const ip of portalSnap.allowedIps) {
      await pool
        .request()
        .input('label', sql.NVarChar, ip.name)
        .input('ip_address', sql.NVarChar, ip.ip)
        .query(`
          IF NOT EXISTS (SELECT 1 FROM ivr_allowed_ips WHERE ip_address = @ip_address)
            INSERT INTO ivr_allowed_ips (label, ip_address) VALUES (@label, @ip_address)
        `);
    }

    // Sync Permission Group Names
    for (const pg of portalSnap.permissionGroups) {
      await pool
        .request()
        .input('group_name', sql.NVarChar, pg.groupName)
        .query(`
          IF NOT EXISTS (SELECT 1 FROM ivr_permission_groups WHERE group_name = @group_name)
            INSERT INTO ivr_permission_groups (group_name, permissions_json) VALUES (@group_name, '{}')
        `);
    }

    sendSuccess(
      res,
      {
        noteStatusesCount: portalSnap.noteStatuses.length,
        callTagsCount: portalSnap.callTags.length,
        flowMappingsCount: portalSnap.flowTagMappings.length,
        allowedIpsCount: portalSnap.allowedIps.length,
        permissionGroupsCount: portalSnap.permissionGroups.length,
        smtpCount: portalSnap.smtpConfigs.length,
        afterCallActionsCount: portalSnap.afterCallActions.length,
      },
      'Synced all IVR Portal settings from live IVR dashboard'
    );

    // Kick off non-blocking recent CDR enrichment so newly synced rules/statuses reflect in Call Logs
    const todayStr = new Date().toISOString().split('T')[0];
    const twoWeeksAgo = new Date(Date.now() - 14 * 86400000).toISOString().split('T')[0];
    void syncIvrCallLogs({ fromDate: twoWeeksAgo, toDate: todayStr }).catch(() => {});
  } catch (err: any) {
    sendError(res, err.message, 500);
  }
});

// AI Voice Bots directory (live from IVR Solutions GET /v1/get_voicebots)
router.get('/voicebots', requirePermission('calling', 'ivr-settings', 'view'), async (_req: Request, res: Response) => {
  try {
    const bots = await ivrService.getVoicebots();
    sendSuccess(res, bots);
  } catch (err: any) {
    sendError(res, err.message, 500);
  }
});

// IVR Contacts Directory (with Dedicated Agent mapping)
router.get('/contacts', requirePermission('calling', 'ivr-settings', 'view'), async (_req: Request, res: Response) => {
  try {
    await ensureIvrSchema();
    const resContacts = await safeIvrQuery(getPool(), 'SELECT * FROM ivr_contacts ORDER BY created_at DESC');
    sendSuccess(res, resContacts.rows);
  } catch (err: any) {
    sendError(res, err.message, 500);
  }
});

router.post('/contacts', requirePermission('calling', 'ivr-settings', 'edit'), async (req: Request, res: Response) => {
  const b = req.body || {};
  const phone = String(b.phone || '').trim();
  if (!phone) { sendError(res, 'Phone number is required', 400); return; }
  try {
    const r = await getPool()
      .request()
      .input('country_code', sql.NVarChar, String(b.country_code || '+91'))
      .input('phone', sql.NVarChar, phone)
      .input('name', sql.NVarChar, b.name ? String(b.name).trim() : null)
      .input('dedicated_agent_ext', sql.NVarChar, b.dedicated_agent_ext ? String(b.dedicated_agent_ext).trim() : null)
      .input('dedicated_agent_name', sql.NVarChar, b.dedicated_agent_name ? String(b.dedicated_agent_name).trim() : null)
      .query(`
        IF EXISTS (SELECT 1 FROM ivr_contacts WHERE phone = @phone)
          UPDATE ivr_contacts SET country_code = @country_code, name = @name, dedicated_agent_ext = @dedicated_agent_ext, dedicated_agent_name = @dedicated_agent_name
          OUTPUT INSERTED.* WHERE phone = @phone
        ELSE
          INSERT INTO ivr_contacts (country_code, phone, name, dedicated_agent_ext, dedicated_agent_name)
          OUTPUT INSERTED.* VALUES (@country_code, @phone, @name, @dedicated_agent_ext, @dedicated_agent_name)
      `);
    sendSuccess(res, r.recordset[0], 'IVR contact saved', 201);
  } catch (err: any) {
    sendError(res, err.message, 500);
  }
});

router.delete('/contacts/:id', requirePermission('calling', 'ivr-settings', 'edit'), async (req: Request, res: Response) => {
  if (!isUuid(req.params.id)) { sendError(res, 'Invalid ID', 400); return; }
  try {
    await getPool().request().input('id', sql.UniqueIdentifier, req.params.id).query('DELETE FROM ivr_contacts WHERE id = @id');
    sendSuccess(res, null, 'IVR contact deleted');
  } catch (err: any) {
    sendError(res, err.message, 500);
  }
});

export default router;
