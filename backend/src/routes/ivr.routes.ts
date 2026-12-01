import { Router, Request, Response } from 'express';
import { getPool, sql } from '../config/database';
import { sendSuccess, sendError } from '../utils/response';
import { requirePermission } from '../middleware/permission.middleware';
import { ivrService } from '../integrations/ivr.service';
import { parseDateFrom, parseDateTo } from '../utils/date';
import { z } from 'zod';

const router = Router();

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
  const { didNumber, label, region, timezone, forwardingType, forwardingTarget } = req.body;
  if (!didNumber) { sendError(res, 'DID number is required', 400); return; }

  try {
    const pool = getPool();
    const result = await pool
      .request()
      .input('did_number', sql.NVarChar, String(didNumber).trim())
      .input('label', sql.NVarChar, label || 'Primary Virtual Number')
      .input('region', sql.NVarChar, region || 'India')
      .input('timezone', sql.NVarChar, timezone || 'Asia/Kolkata')
      .input('forwarding_type', sql.NVarChar, forwardingType || 'none')
      .input('forwarding_target', sql.NVarChar, forwardingTarget || null)
      .query(`
        IF NOT EXISTS (SELECT 1 FROM ivr_dids WHERE did_number = @did_number)
          INSERT INTO ivr_dids (did_number, label, region, timezone, forwarding_type, forwarding_target)
          OUTPUT INSERTED.*
          VALUES (@did_number, @label, @region, @timezone, @forwarding_type, @forwarding_target)
        ELSE
          UPDATE ivr_dids SET label = @label, region = @region, timezone = @timezone, forwarding_type = @forwarding_type, forwarding_target = @forwarding_target, updated_at = GETUTCDATE()
          OUTPUT INSERTED.*
          WHERE did_number = @did_number
      `);
    sendSuccess(res, result.recordset[0], 'DID number saved');
  } catch (err: any) {
    sendError(res, err.message, 500);
  }
});

router.put('/dids/:id', requirePermission('calling', 'ivr-settings', 'edit'), async (req: Request, res: Response) => {
  const {
    label,
    region,
    timezone,
    isActive,
    workingHoursFlowId,
    nonWorkingFlowId,
    breakHoursFlowId,
    holidayFlowId,
    scheduleJson,
    holidaysJson,
    forwardingType,
    forwardingTarget,
  } = req.body;

  try {
    const pool = getPool();
    await pool
      .request()
      .input('id', sql.UniqueIdentifier, req.params.id)
      .input('label', sql.NVarChar, label ?? null)
      .input('region', sql.NVarChar, region ?? null)
      .input('timezone', sql.NVarChar, timezone ?? 'Asia/Kolkata')
      .input('is_active', sql.Bit, isActive !== undefined ? (isActive ? 1 : 0) : 1)
      .input('working_hours_flow_id', sql.UniqueIdentifier, workingHoursFlowId || null)
      .input('non_working_flow_id', sql.UniqueIdentifier, nonWorkingFlowId || null)
      .input('break_hours_flow_id', sql.UniqueIdentifier, breakHoursFlowId || null)
      .input('holiday_flow_id', sql.UniqueIdentifier, holidayFlowId || null)
      .input('schedule_json', sql.NVarChar, scheduleJson ? (typeof scheduleJson === 'string' ? scheduleJson : JSON.stringify(scheduleJson)) : null)
      .input('holidays_json', sql.NVarChar, holidaysJson ? (typeof holidaysJson === 'string' ? holidaysJson : JSON.stringify(holidaysJson)) : null)
      .input('forwarding_type', sql.NVarChar, forwardingType ?? 'none')
      .input('forwarding_target', sql.NVarChar, forwardingTarget ?? null)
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
      const didNum = String(d.did || d.did_no || d.number || d.did_number || '').trim();
      if (!didNum) continue;
      await pool
        .request()
        .input('did_number', sql.NVarChar, didNum)
        .input('label', sql.NVarChar, String(d.label || d.name || d.title || 'IVR Virtual Number'))
        .input('region', sql.NVarChar, String(d.region || d.circle || 'India'))
        .query(`
          IF NOT EXISTS (SELECT 1 FROM ivr_dids WHERE did_number = @did_number)
            INSERT INTO ivr_dids (did_number, label, region) VALUES (@did_number, @label, @region)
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
  const { callerNumber, didNumber, actionType, actionValue, priority } = req.body;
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
      .input('action_type', sql.NVarChar, actionType)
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

router.get('/call-flows', requirePermission('calling', 'ivr-settings', 'view'), async (_req: Request, res: Response) => {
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
});

router.post('/call-flows', requirePermission('calling', 'ivr-settings', 'edit'), async (req: Request, res: Response) => {
  const { name, description, flowType, welcomeAudioId, hasMenu, routingTargetType, routingTargetValue, nodesJson, edgesJson, triggerKeywords } = req.body;
  if (!name) { sendError(res, 'Flow name is required', 400); return; }

  try {
    const pool = getPool();
    const providerRes = await ivrService.createCallFlow({
      name,
      flow_type: flowType || 'basic',
      routing_target_type: routingTargetType,
      routing_target_value: routingTargetValue,
    });

    const extId = providerRes.data?.flow_id || providerRes.data?.id || null;
    const result = await pool
      .request()
      .input('external_flow_id', sql.NVarChar, extId ? String(extId) : null)
      .input('name', sql.NVarChar, name)
      .input('description', sql.NVarChar, description || null)
      .input('flow_type', sql.NVarChar, flowType || 'basic')
      .input('welcome_audio_id', sql.UniqueIdentifier, welcomeAudioId || null)
      .input('has_menu', sql.Bit, hasMenu ? 1 : 0)
      .input('routing_target_type', sql.NVarChar, routingTargetType || 'department')
      .input('routing_target_value', sql.NVarChar, routingTargetValue || null)
      .input('nodes_json', sql.NVarChar, nodesJson ? (typeof nodesJson === 'string' ? nodesJson : JSON.stringify(nodesJson)) : null)
      .input('edges_json', sql.NVarChar, edgesJson ? (typeof edgesJson === 'string' ? edgesJson : JSON.stringify(edgesJson)) : null)
      .input('trigger_keywords', sql.NVarChar, triggerKeywords || null)
      .input('created_by', sql.UniqueIdentifier, req.user?.userId || null)
      .query(`
        INSERT INTO ivr_call_flows (external_flow_id, name, description, flow_type, welcome_audio_id, has_menu, routing_target_type, routing_target_value, nodes_json, edges_json, trigger_keywords, created_by)
        OUTPUT INSERTED.*
        VALUES (@external_flow_id, @name, @description, @flow_type, @welcome_audio_id, @has_menu, @routing_target_type, @routing_target_value, @nodes_json, @edges_json, @trigger_keywords, @created_by)
      `);

    sendSuccess(res, result.recordset[0], 'Call flow created', 201);
  } catch (err: any) {
    sendError(res, err.message, 500);
  }
});

router.put('/call-flows/:id', requirePermission('calling', 'ivr-settings', 'edit'), async (req: Request, res: Response) => {
  const { name, description, flowType, welcomeAudioId, hasMenu, routingTargetType, routingTargetValue, nodesJson, edgesJson, triggerKeywords, isActive } = req.body;
  try {
    const pool = getPool();
    await pool
      .request()
      .input('id', sql.UniqueIdentifier, req.params.id)
      .input('name', sql.NVarChar, name)
      .input('description', sql.NVarChar, description || null)
      .input('flow_type', sql.NVarChar, flowType || 'basic')
      .input('welcome_audio_id', sql.UniqueIdentifier, welcomeAudioId || null)
      .input('has_menu', sql.Bit, hasMenu ? 1 : 0)
      .input('routing_target_type', sql.NVarChar, routingTargetType || 'department')
      .input('routing_target_value', sql.NVarChar, routingTargetValue || null)
      .input('nodes_json', sql.NVarChar, nodesJson ? (typeof nodesJson === 'string' ? nodesJson : JSON.stringify(nodesJson)) : null)
      .input('edges_json', sql.NVarChar, edgesJson ? (typeof edgesJson === 'string' ? edgesJson : JSON.stringify(edgesJson)) : null)
      .input('trigger_keywords', sql.NVarChar, triggerKeywords || null)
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

router.get('/departments', requirePermission('calling', 'agents', 'view'), async (_req: Request, res: Response) => {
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

router.post('/departments', requirePermission('calling', 'agents', 'view'), async (req: Request, res: Response) => {
  const { name, description, callType, stickyAgent, ringingTime, agentIds, reportingManagerId } = req.body;
  if (!name) { sendError(res, 'Department name required', 400); return; }

  try {
    const pool = getPool();
    const result = await pool
      .request()
      .input('name', sql.NVarChar, name)
      .input('description', sql.NVarChar, description || null)
      .input('call_type', sql.NVarChar, callType || 'Parallel')
      .input('sticky_agent', sql.Bit, stickyAgent ? 1 : 0)
      .input('ringing_time', sql.Int, Number(ringingTime || 30))
      .input('agent_ids_json', sql.NVarChar, JSON.stringify(agentIds || []))
      .input('reporting_manager_id', sql.UniqueIdentifier, reportingManagerId || null)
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

router.put('/departments/:id', requirePermission('calling', 'agents', 'view'), async (req: Request, res: Response) => {
  const { name, description, callType, stickyAgent, ringingTime, agentIds, reportingManagerId, isActive } = req.body;
  try {
    const pool = getPool();
    await pool
      .request()
      .input('id', sql.UniqueIdentifier, req.params.id)
      .input('name', sql.NVarChar, name)
      .input('description', sql.NVarChar, description || null)
      .input('call_type', sql.NVarChar, callType || 'Parallel')
      .input('sticky_agent', sql.Bit, stickyAgent ? 1 : 0)
      .input('ringing_time', sql.Int, Number(ringingTime || 30))
      .input('agent_ids_json', sql.NVarChar, JSON.stringify(agentIds || []))
      .input('reporting_manager_id', sql.UniqueIdentifier, reportingManagerId || null)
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

router.delete('/departments/:id', requirePermission('calling', 'agents', 'view'), async (req: Request, res: Response) => {
  try {
    const pool = getPool();
    await pool.request().input('id', sql.UniqueIdentifier, req.params.id).query('DELETE FROM ivr_departments WHERE id = @id');
    sendSuccess(res, null, 'Department deleted');
  } catch (err: any) {
    sendError(res, err.message, 500);
  }
});

router.get('/departments/:id/report', requirePermission('calling', 'agents', 'view'), async (req: Request, res: Response) => {
  try {
    const pool = getPool();
    const deptRes = await pool.request().input('id', sql.UniqueIdentifier, req.params.id).query('SELECT * FROM ivr_departments WHERE id = @id');
    const dept = deptRes.recordset[0];
    if (!dept) { sendError(res, 'Department not found', 404); return; }

    let agentIds: string[] = [];
    try { agentIds = JSON.parse(dept.agent_ids_json || '[]'); } catch {}

    if (agentIds.length === 0) {
      sendSuccess(res, { department: dept, agents: [] });
      return;
    }

    const safeIds = agentIds.filter((id) => /^[0-9a-f-]{36}$/i.test(id)).map((id) => `'${id}'`).join(',');
    if (!safeIds) {
      sendSuccess(res, { department: dept, agents: [] });
      return;
    }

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

    sendSuccess(res, { department: dept, agents: reportRes.recordset });
  } catch (err: any) {
    sendError(res, err.message, 500);
  }
});

// Call Queues
router.get('/queues', requirePermission('calling', 'agents', 'view'), async (_req: Request, res: Response) => {
  try {
    const pool = getPool();
    const resDb = await pool.request().query('SELECT * FROM ivr_call_queues ORDER BY created_at DESC');
    sendSuccess(res, resDb.recordset);
  } catch (err: any) {
    sendError(res, err.message, 500);
  }
});

router.post('/queues', requirePermission('calling', 'agents', 'view'), async (req: Request, res: Response) => {
  const { name, strategy, maxQueueLength, retryTime, agentRestTime, agentRingTime, agentIds } = req.body;
  if (!name) { sendError(res, 'Queue name required', 400); return; }

  try {
    const pool = getPool();
    const result = await pool
      .request()
      .input('name', sql.NVarChar, name)
      .input('strategy', sql.NVarChar, strategy || 'Ring All')
      .input('max_queue_length', sql.Int, Number(maxQueueLength || 0))
      .input('retry_time', sql.Int, Number(retryTime || 15))
      .input('agent_rest_time', sql.Int, Number(agentRestTime || 10))
      .input('agent_ring_time', sql.Int, Number(agentRingTime || 30))
      .input('agent_ids_json', sql.NVarChar, JSON.stringify(agentIds || []))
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

router.put('/queues/:id', requirePermission('calling', 'agents', 'view'), async (req: Request, res: Response) => {
  const { name, strategy, maxQueueLength, retryTime, agentRestTime, agentRingTime, agentIds, isActive } = req.body;
  try {
    const pool = getPool();
    await pool
      .request()
      .input('id', sql.UniqueIdentifier, req.params.id)
      .input('name', sql.NVarChar, name)
      .input('strategy', sql.NVarChar, strategy || 'Ring All')
      .input('max_queue_length', sql.Int, Number(maxQueueLength || 0))
      .input('retry_time', sql.Int, Number(retryTime || 15))
      .input('agent_rest_time', sql.Int, Number(agentRestTime || 10))
      .input('agent_ring_time', sql.Int, Number(agentRingTime || 30))
      .input('agent_ids_json', sql.NVarChar, JSON.stringify(agentIds || []))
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

router.delete('/queues/:id', requirePermission('calling', 'agents', 'view'), async (req: Request, res: Response) => {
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
  const { name, category, sourceType, languageCode, ttsText, fileUrl, isMohEnabled } = req.body;
  if (!name) { sendError(res, 'Audio name is required', 400); return; }

  try {
    const pool = getPool();
    const result = await pool
      .request()
      .input('name', sql.NVarChar, name)
      .input('category', sql.NVarChar, category || 'greeting')
      .input('source_type', sql.NVarChar, sourceType || 'tts')
      .input('language_code', sql.NVarChar, languageCode || 'en-IN')
      .input('tts_text', sql.NVarChar, ttsText || null)
      .input('file_url', sql.NVarChar, fileUrl || null)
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

router.post('/blocked-numbers', requirePermission('calling', 'history', 'view'), async (req: Request, res: Response) => {
  const { phone, reason } = req.body;
  if (!phone) { sendError(res, 'Phone number required', 400); return; }

  try {
    const pool = getPool();
    const cleanPhone = String(phone).trim();
    const result = await pool
      .request()
      .input('phone', sql.NVarChar, cleanPhone)
      .input('reason', sql.NVarChar, reason || 'Manually blocked from CRM')
      .input('blocked_by', sql.UniqueIdentifier, req.user?.userId || null)
      .query(`
        IF NOT EXISTS (SELECT 1 FROM ivr_blocked_numbers WHERE phone = @phone AND is_active = 1)
          INSERT INTO ivr_blocked_numbers (phone, reason, blocked_by)
          OUTPUT INSERTED.*
          VALUES (@phone, @reason, @blocked_by)
        ELSE
          SELECT TOP 1 * FROM ivr_blocked_numbers WHERE phone = @phone AND is_active = 1
      `);
    sendSuccess(res, result.recordset[0], 'Caller blocked successfully', 201);
  } catch (err: any) {
    sendError(res, err.message, 500);
  }
});

router.delete('/blocked-numbers/:id', requirePermission('calling', 'history', 'view'), async (req: Request, res: Response) => {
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

router.get('/click-connect', requirePermission('calling', 'click-to-call', 'view'), async (_req: Request, res: Response) => {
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
  const { firstPhone, secondPhone, did, didToBeUsed, timeout, mode, expiry } = req.body;
  if (!firstPhone || !secondPhone) {
    sendError(res, 'Both first phone and second phone numbers are required', 400);
    return;
  }

  try {
    const creds = await ivrService.getCredentials();
    const activeDid = did || creds.did;

    const result = await ivrService.initiateClickConnect({
      firstPhone,
      secondPhone,
      did: activeDid,
      didToBeUsed,
      timeout: Number(timeout || 60),
      mode: mode === 'persistent' ? 'persistent' : 'single',
      expiry: Number(expiry || 3600),
    });

    const pool = getPool();
    const saved = await pool
      .request()
      .input('external_log_id', sql.NVarChar, result.logId || null)
      .input('first_phone', sql.NVarChar, firstPhone)
      .input('second_phone', sql.NVarChar, secondPhone)
      .input('did', sql.NVarChar, activeDid)
      .input('did_to_be_used', sql.NVarChar, didToBeUsed || activeDid)
      .input('mode', sql.NVarChar, mode === 'persistent' ? 'persistent' : 'single')
      .input('expiry_seconds', sql.Int, Number(expiry || 3600))
      .input('status', sql.NVarChar, result.success ? 'connected' : 'failed')
      .input('created_by', sql.UniqueIdentifier, req.user?.userId || null)
      .query(`
        INSERT INTO ivr_click_connect_logs (external_log_id, first_phone, second_phone, did, did_to_be_used, mode, expiry_seconds, status, created_by)
        OUTPUT INSERTED.*
        VALUES (@external_log_id, @first_phone, @second_phone, @did, @did_to_be_used, @mode, @expiry_seconds, @status, @created_by)
      `);

    if (!result.success) {
      sendError(res, result.message || 'Click Connect failed', 503);
      return;
    }

    sendSuccess(res, saved.recordset[0], result.message || 'Masked bridge call initiated');
  } catch (err: any) {
    sendError(res, err.message, 500);
  }
});

router.post('/click-connect/sync', requirePermission('calling', 'click-to-call', 'view'), async (_req: Request, res: Response) => {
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

router.get('/dial-lists', requirePermission('calling', 'click-to-call', 'view'), async (_req: Request, res: Response) => {
  try {
    const pool = getPool();
    const resDb = await pool.request().query('SELECT * FROM ivr_dial_lists ORDER BY created_at DESC');
    sendSuccess(res, resDb.recordset);
  } catch (err: any) {
    sendError(res, err.message, 500);
  }
});

router.post('/dial-lists', requirePermission('calling', 'click-to-call', 'create'), async (req: Request, res: Response) => {
  const { name, description, numbers, assignedAgents } = req.body;
  if (!name) { sendError(res, 'Dial list name is required', 400); return; }
  try {
    const pool = getPool();
    const result = await pool
      .request()
      .input('name', sql.NVarChar, name)
      .input('description', sql.NVarChar, description || null)
      .input('numbers_json', sql.NVarChar, JSON.stringify(numbers || []))
      .input('assigned_agents_json', sql.NVarChar, JSON.stringify(assignedAgents || []))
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
  const { name, templateType, content, languageCode } = req.body;
  if (!name || !content) { sendError(res, 'Name and template text content are required', 400); return; }

  try {
    const providerRes = await ivrService.createTextTemplate({ name, text: content, type: templateType || 'single' });
    const extId = providerRes.data?.id || providerRes.data?.template_id || null;
    const pool = getPool();
    const result = await pool
      .request()
      .input('external_template_id', sql.NVarChar, extId ? String(extId) : null)
      .input('name', sql.NVarChar, name)
      .input('template_type', sql.NVarChar, templateType || 'single')
      .input('content', sql.NVarChar, content)
      .input('language_code', sql.NVarChar, languageCode || 'en-IN')
      .input('created_by', sql.UniqueIdentifier, req.user?.userId || null)
      .query(`
        INSERT INTO ivr_text_templates (external_template_id, name, template_type, content, language_code, created_by)
        OUTPUT INSERTED.*
        VALUES (@external_template_id, @name, @template_type, @content, @language_code, @created_by)
      `);
    sendSuccess(res, result.recordset[0], 'TTS text template created', 201);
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
    const extId = providerRes.data?.id || providerRes.data?.list_id || null;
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
    sendSuccess(res, result.recordset[0], 'Customer list created', 201);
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

// =========================================================================
// 9. AGENTS TELEPHONY CONFIG, SCHEDULES & LIVE/HISTORY AGENT REPORTS
// =========================================================================

router.get('/agents', requirePermission('calling', 'agents', 'view'), async (_req: Request, res: Response) => {
  try {
    const pool = getPool();
    const result = await pool.request().query(`
      SELECT
        u.id, u.first_name, u.last_name, u.email, u.phone, u.is_active as user_active,
        u.ivr_agent_id, u.ivr_extension,
        r.name as role_name,
        ia.id as ivr_agent_row_id, ia.did_number, ia.is_active as ivr_online,
        ISNULL(ias.timezone, 'Asia/Kolkata') as timezone,
        ISNULL(ias.voip_protocol, 'WebRTC') as voip_protocol,
        ISNULL(ias.routing_preference, 'parallel') as routing_preference,
        ISNULL(ias.connectivity_mode, 'apps') as connectivity_mode,
        ISNULL(ias.auto_answer, 'no') as auto_answer,
        ias.schedule_json
      FROM users u
      JOIN roles r ON u.role_id = r.id
      LEFT JOIN ivr_agents ia ON ia.user_id = u.id
      LEFT JOIN ivr_agent_schedules ias ON ias.user_id = u.id
      WHERE u.deleted_at IS NULL
      ORDER BY u.first_name ASC
    `);
    sendSuccess(res, result.recordset);
  } catch (err: any) {
    sendError(res, err.message, 500);
  }
});

router.put('/agents/:userId', requirePermission('calling', 'agents', 'view'), async (req: Request, res: Response) => {
  const { ivrExtension, ivrAgentId, didNumber, timezone, voipProtocol, routingPreference, connectivityMode, autoAnswer, scheduleJson } = req.body;
  const userId = req.params.userId;

  try {
    const pool = getPool();
    await pool
      .request()
      .input('id', sql.UniqueIdentifier, userId)
      .input('ext', sql.NVarChar, ivrExtension || null)
      .input('agent_id', sql.NVarChar, ivrAgentId || null)
      .query('UPDATE users SET ivr_extension = @ext, ivr_agent_id = @agent_id, updated_at = GETUTCDATE() WHERE id = @id');

    await pool
      .request()
      .input('user_id', sql.UniqueIdentifier, userId)
      .input('agent_id', sql.NVarChar, ivrAgentId || ivrExtension || null)
      .input('extension', sql.NVarChar, ivrExtension || null)
      .input('did_number', sql.NVarChar, didNumber || null)
      .query(`
        IF EXISTS (SELECT 1 FROM ivr_agents WHERE user_id = @user_id)
          UPDATE ivr_agents SET agent_id = @agent_id, extension = @extension, did_number = @did_number, updated_at = GETUTCDATE() WHERE user_id = @user_id
        ELSE
          INSERT INTO ivr_agents (user_id, agent_id, extension, did_number) VALUES (@user_id, @agent_id, @extension, @did_number)
      `);

    await pool
      .request()
      .input('user_id', sql.UniqueIdentifier, userId)
      .input('timezone', sql.NVarChar, timezone || 'Asia/Kolkata')
      .input('voip_protocol', sql.NVarChar, voipProtocol || 'WebRTC')
      .input('routing_preference', sql.NVarChar, routingPreference || 'parallel')
      .input('connectivity_mode', sql.NVarChar, connectivityMode || 'apps')
      .input('auto_answer', sql.NVarChar, autoAnswer || 'no')
      .input('schedule_json', sql.NVarChar, scheduleJson ? (typeof scheduleJson === 'string' ? scheduleJson : JSON.stringify(scheduleJson)) : null)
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

    if (ivrAgentId && didNumber) {
      await ivrService.updateAgentDid({ agent_id: ivrAgentId, did: didNumber });
    }

    sendSuccess(res, null, 'Agent IVR configuration saved');
  } catch (err: any) {
    sendError(res, err.message, 500);
  }
});

router.post('/agents/:userId/toggle-status', requirePermission('calling', 'agents', 'view'), async (req: Request, res: Response) => {
  const userId = req.params.userId;
  const active = Boolean(req.body.active);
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

    const userRow = await pool.request().input('id', sql.UniqueIdentifier, userId).query<{ ivr_agent_id: string }>('SELECT ivr_agent_id FROM users WHERE id = @id');
    if (userRow.recordset[0]?.ivr_agent_id) {
      await ivrService.toggleAgentStatus(userRow.recordset[0].ivr_agent_id, active ? 'active' : 'inactive');
    }

    sendSuccess(res, { active }, `Agent marked ${active ? 'Online' : 'Offline'}`);
  } catch (err: any) {
    sendError(res, err.message, 500);
  }
});

router.post('/agents/sync', requirePermission('calling', 'agents', 'view'), async (_req: Request, res: Response) => {
  try {
    const pool = getPool();
    const providerAgents = await ivrService.getAgents();
    let matched = 0;

    for (const pa of providerAgents) {
      const ext = String(pa.ext_no || pa.extension || '');
      const email = String(pa.email || '').trim().toLowerCase();
      const agentId = String(pa.id || pa.agent_id || '');
      if (!ext && !email) continue;

      const uRes = await pool
        .request()
        .input('email', sql.NVarChar, email || '___')
        .input('ext', sql.NVarChar, ext || '___')
        .query<{ id: string }>('SELECT TOP 1 id FROM users WHERE LOWER(email) = @email OR ivr_extension = @ext');

      if (uRes.recordset[0]?.id) {
        const uid = uRes.recordset[0].id;
        await pool
          .request()
          .input('id', sql.UniqueIdentifier, uid)
          .input('ext', sql.NVarChar, ext || null)
          .input('aid', sql.NVarChar, agentId || null)
          .query('UPDATE users SET ivr_extension = ISNULL(@ext, ivr_extension), ivr_agent_id = ISNULL(@aid, ivr_agent_id) WHERE id = @id');
        matched++;
      }
    }

    sendSuccess(res, { matched, totalProviderAgents: providerAgents.length, providerAgents }, `Synced ${matched} matching CRM agents with IVR Solutions`);
  } catch (err: any) {
    sendError(res, err.message, 500);
  }
});

// Live & Historical Agent Report (/ivr/reports/agents)
router.get('/reports/agents', requirePermission('calling', 'agents', 'view'), async (req: Request, res: Response) => {
  try {
    const pool = getPool();
    const dateFrom = req.query.dateFrom ? parseDateFrom(req.query.dateFrom) : new Date(new Date().setHours(0, 0, 0, 0));
    const dateTo = req.query.dateTo ? parseDateTo(req.query.dateTo) : new Date();

    const agentsRes = await pool
      .request()
      .input('date_from', sql.DateTime2, dateFrom)
      .input('date_to', sql.DateTime2, dateTo)
      .query(`
        SELECT
          u.id,
          CONCAT(u.first_name, ' ', u.last_name) as agent_name,
          ISNULL(ia.extension, u.ivr_extension) as extension,
          ISNULL(ia.is_active, u.is_active) as is_online,
          r.name as role_name,
          (SELECT MIN(lh.login_at) FROM login_history lh WHERE lh.user_id = u.id AND lh.login_at BETWEEN @date_from AND @date_to) as first_login,
          (SELECT MAX(lh.logout_at) FROM login_history lh WHERE lh.user_id = u.id AND lh.login_at BETWEEN @date_from AND @date_to) as last_logout,
          (SELECT COUNT(1) FROM login_history lh WHERE lh.user_id = u.id AND lh.login_at BETWEEN @date_from AND @date_to) as sessions,
          COUNT(c.id) as total_calls,
          SUM(CASE WHEN c.direction = 'inbound' THEN 1 ELSE 0 END) as inbound_calls,
          SUM(CASE WHEN c.direction = 'outbound' THEN 1 ELSE 0 END) as outbound_calls,
          SUM(CASE WHEN c.status IN ('answered', 'completed') THEN 1 ELSE 0 END) as answered_calls,
          SUM(CASE WHEN c.status = 'missed' THEN 1 ELSE 0 END) as missed_calls,
          ISNULL(SUM(c.duration), 0) as talk_time_seconds,
          MAX(CASE WHEN c.status IN ('initiated', 'ringing', 'in-progress') AND c.initiated_at >= DATEADD(minute, -10, GETUTCDATE()) THEN 1 ELSE 0 END) as on_call
        FROM users u
        JOIN roles r ON u.role_id = r.id
        LEFT JOIN ivr_agents ia ON ia.user_id = u.id
        LEFT JOIN calls c ON c.assigned_to = u.id AND c.initiated_at BETWEEN @date_from AND @date_to
        WHERE u.deleted_at IS NULL AND u.is_active = 1
        GROUP BY u.id, u.first_name, u.last_name, ia.extension, u.ivr_extension, ia.is_active, u.is_active, r.name
        ORDER BY total_calls DESC, agent_name ASC
      `);

    const agents = agentsRes.recordset.map((a: any) => {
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
        status: a.on_call ? 'On Call' : a.is_online ? 'Available' : 'Offline',
        work_time_seconds: workSeconds,
        idle_time_seconds: idleSeconds,
        break_time_seconds: 0,
        answer_rate: answerRate,
        productivity,
      };
    });

    const summary = {
      totalAgents: agents.length,
      online: agents.filter((a: any) => a.is_online).length,
      onCall: agents.filter((a: any) => a.on_call).length,
      totalCalls: agents.reduce((acc: number, a: any) => acc + a.total_calls, 0),
      inboundCalls: agents.reduce((acc: number, a: any) => acc + a.inbound_calls, 0),
      outboundCalls: agents.reduce((acc: number, a: any) => acc + a.outbound_calls, 0),
      answered: agents.reduce((acc: number, a: any) => acc + a.answered_calls, 0),
      missed: agents.reduce((acc: number, a: any) => acc + a.missed_calls, 0),
      totalTalkSeconds: agents.reduce((acc: number, a: any) => acc + a.talk_time_seconds, 0),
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
        SUM(CASE WHEN c.direction = 'inbound' AND c.status IN ('answered','completed') THEN 1 ELSE 0 END) as in_received,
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
        SUM(CASE WHEN c.call_type = 'Click2Call' THEN 1 ELSE 0 END) as c2c_total,
        SUM(CASE WHEN c.call_type = 'Click2Call' AND c.status IN ('answered','completed') THEN 1 ELSE 0 END) as c2c_connected,
        SUM(CASE WHEN c.call_type = 'Click2Call' AND c.status IN ('missed','failed') THEN 1 ELSE 0 END) as c2c_missed,
        ISNULL(SUM(CASE WHEN c.call_type = 'Click2Call' THEN c.duration ELSE 0 END), 0) as c2c_seconds,
        -- Dialer
        SUM(CASE WHEN c.call_type = 'Dialer' THEN 1 ELSE 0 END) as dialer_total,
        SUM(CASE WHEN c.call_type = 'Dialer' AND c.status IN ('answered','completed') THEN 1 ELSE 0 END) as dialer_attended,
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
          ISNULL(call_flow_name, 'Direct / Default') as flow_name,
          SUM(CASE WHEN status IN ('answered','completed') THEN 1 ELSE 0 END) as received,
          SUM(CASE WHEN status = 'missed' THEN 1 ELSE 0 END) as missed,
          SUM(CASE WHEN status LIKE '%ivr%' THEN 1 ELSE 0 END) as ivr_managed
        FROM calls
        WHERE initiated_at BETWEEN @date_from AND @date_to
        GROUP BY ISNULL(call_flow_name, 'Direct / Default')
      `);

    const tagReportRes = await pool
      .request()
      .input('date_from', sql.DateTime2, dateFrom)
      .input('date_to', sql.DateTime2, dateTo)
      .query(`
        SELECT
          ISNULL(call_tag, 'Untagged') as call_tag,
          COUNT(1) as total_calls,
          SUM(CASE WHEN status IN ('answered','completed') THEN 1 ELSE 0 END) as received,
          SUM(CASE WHEN status = 'missed' THEN 1 ELSE 0 END) as missed
        FROM calls
        WHERE initiated_at BETWEEN @date_from AND @date_to
        GROUP BY ISNULL(call_tag, 'Untagged')
      `);

    const didCountRes = await pool.request().query('SELECT COUNT(1) as total FROM ivr_dids WHERE is_active = 1');
    const activeAgentsRes = await pool.request().query('SELECT COUNT(1) as total FROM users WHERE deleted_at IS NULL AND is_active = 1');
    const onlineAgentsRes = await pool.request().query('SELECT COUNT(1) as total FROM ivr_agents WHERE is_active = 1');

    sendSuccess(res, {
      accountSummary: {
        totalDids: didCountRes.recordset[0]?.total || 0,
        activeAgents: activeAgentsRes.recordset[0]?.total || 0,
        onlineAgents: onlineAgentsRes.recordset[0]?.total || 0,
      },
      categories: statsRes.recordset[0] || {},
      clickConnect: clickConnectRes.recordset[0] || {},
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
  const { url, secretKey, events, variables } = req.body;
  if (!url) { sendError(res, 'Webhook URL is required', 400); return; }

  try {
    const regResult = await ivrService.registerWebhook(url, secretKey);
    const pool = getPool();
    const result = await pool
      .request()
      .input('url', sql.NVarChar, url)
      .input('secret_key', sql.NVarChar, secretKey || 'ivr_crm_secret')
      .input('events_json', sql.NVarChar, JSON.stringify(events || ['call_logs', 'live_events']))
      .input('variables_json', sql.NVarChar, JSON.stringify(variables || []))
      .input('created_by', sql.UniqueIdentifier, req.user?.userId || null)
      .query(`
        INSERT INTO ivr_webhooks (url, secret_key, events_json, variables_json, created_by)
        OUTPUT INSERTED.*
        VALUES (@url, @secret_key, @events_json, @variables_json, @created_by)
      `);

    sendSuccess(res, { ...result.recordset[0], providerSync: regResult }, regResult.message);
  } catch (err: any) {
    sendError(res, err.message, 500);
  }
});

router.delete('/webhooks/:id', requirePermission('calling', 'ivr-settings', 'edit'), async (req: Request, res: Response) => {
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

export default router;
