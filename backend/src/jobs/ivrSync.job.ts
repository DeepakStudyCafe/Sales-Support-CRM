import { getPool, sql } from '../config/database';
import { ensureCallsColumns } from '../config/ivrSchema';
import { ivrService, CallLogEntry } from '../integrations/ivr.service';
import { emitToRole } from '../events/socket.server';
import { logger } from '../utils/logger';

export interface SyncAgentCandidate {
  id: string;
  first_name: string | null;
  last_name: string | null;
  phone: string | null;
  ivr_agent_id: string | null;
  ivr_extension: string | null;
}

export interface IvrProviderAgent {
  agent_id?: string | number;
  ext_no?: string;
  name?: string;
  phone?: string;
}

export interface DialedAgentStatus {
  name: string;
  phone?: string;
  ext?: string;
  answered: boolean;
}

const digitsOnly = (v?: string | null): string => String(v || '').replace(/\D/g, '');
const last10 = (v?: string | null): string => {
  const d = digitsOnly(v);
  return d.length >= 10 ? d.slice(-10) : '';
};
const normName = (v?: string | null): string => String(v || '').trim().toLowerCase().replace(/\s+/g, ' ');

function resolveAgentDisplay(
  rawIdentifier: string,
  users: SyncAgentCandidate[],
  ivrAgents: IvrProviderAgent[]
): { name: string; phone?: string; ext?: string; key: string } {
  const trimmed = String(rawIdentifier || '').trim();
  const p10 = last10(trimmed);
  const d = digitsOnly(trimmed);

  // Check IVR provider agent registry first for exact IVR agent display names
  const ivrMatch = ivrAgents.find((a) => {
    if (p10 && last10(a.phone) === p10) return true;
    if (d && (String(a.ext_no || '').trim() === trimmed || String(a.agent_id || '').trim() === trimmed)) return true;
    if (!d && normName(a.name) === normName(trimmed)) return true;
    return false;
  });
  if (ivrMatch?.name?.trim()) {
    const key = last10(ivrMatch.phone) || String(ivrMatch.ext_no || trimmed).trim();
    return { name: ivrMatch.name.trim(), phone: ivrMatch.phone, ext: ivrMatch.ext_no, key };
  }

  const userMatch = users.find((u) => {
    if (p10 && last10(u.phone) === p10) return true;
    if (d && (String(u.ivr_extension || '').trim() === trimmed || String(u.ivr_agent_id || '').trim() === trimmed)) return true;
    const full = normName(`${u.first_name || ''} ${u.last_name || ''}`);
    if (!d && full && full === normName(trimmed)) return true;
    return false;
  });
  if (userMatch) {
    const full = `${userMatch.first_name || ''} ${userMatch.last_name || ''}`.trim();
    const key = last10(userMatch.phone) || String(userMatch.ivr_extension || trimmed).trim();
    return { name: full || trimmed, phone: userMatch.phone || undefined, ext: userMatch.ivr_extension || undefined, key };
  }

  return { name: trimmed, key: p10 || trimmed.toLowerCase() };
}

/**
 * Resolve all agents dialed during a call and whether each agent answered.
 */
export function resolveDialedAgents(
  params: {
    dialedExtensions?: string[];
    attendedBy?: string | null;
    agentExtension?: string | null;
    agentNumber?: string | null;
    status?: string | null;
  },
  users: SyncAgentCandidate[],
  ivrAgents: IvrProviderAgent[] = []
): DialedAgentStatus[] {
  const isAnsweredCall = ['answered', 'completed'].includes(String(params.status || '').toLowerCase());
  const attendedRaw = String(params.attendedBy || '').trim();
  const attendedResolved = attendedRaw ? resolveAgentDisplay(attendedRaw, users, ivrAgents) : null;

  const rawList: string[] = [...(params.dialedExtensions || [])];
  if (params.agentNumber) rawList.push(params.agentNumber);
  if (params.agentExtension) rawList.push(params.agentExtension);
  if (attendedRaw) rawList.push(attendedRaw);

  const byKey = new Map<string, DialedAgentStatus>();
  for (const item of rawList) {
    const s = String(item || '').trim();
    if (!s) continue;
    const resolved = resolveAgentDisplay(s, users, ivrAgents);
    const matchesAttended = Boolean(
      isAnsweredCall &&
        attendedResolved &&
        (resolved.key === attendedResolved.key || normName(resolved.name) === normName(attendedResolved.name))
    );
    const existing = byKey.get(resolved.key);
    if (existing) {
      if (matchesAttended) existing.answered = true;
    } else {
      byKey.set(resolved.key, {
        name: resolved.name,
        phone: resolved.phone,
        ext: resolved.ext,
        answered: matchesAttended,
      });
    }
  }

  const result = Array.from(byKey.values());
  if (isAnsweredCall && !attendedResolved && result.length === 1) {
    result[0].answered = true;
  }
  return result;
}

/**
 * Resolve a synced IVR CallLogEntry to the matching CRM user by extension (exact or 3-digit suffix),
 * IVR agent ID, phone (last 10 digits), or agent name. Returns null when unmatched (never defaults to sync caller).
 */
export function resolveCallAgentUserId(
  log: Pick<CallLogEntry, 'agentExtension' | 'agentNumber' | 'attendedBy'>,
  users: SyncAgentCandidate[]
): string | null {
  const tryMatchExtension = (rawExt?: string): string | null => {
    const ext = String(rawExt || '').trim();
    if (!ext) return null;
    const exact = users.filter((u) => String(u.ivr_extension || '').trim() === ext);
    if (exact.length === 1) return exact[0].id;
    const d = digitsOnly(ext);
    if (d.length >= 3) {
      const suffix = users.filter((u) => digitsOnly(u.ivr_extension).slice(-3) === d.slice(-3));
      if (suffix.length === 1) return suffix[0].id;
    }
    const byAid = users.filter((u) => String(u.ivr_agent_id || '').trim() === ext);
    if (byAid.length === 1) return byAid[0].id;
    return null;
  };

  const tryMatchPhone = (rawPhone?: string): string | null => {
    const p10 = last10(rawPhone);
    if (!p10) return null;
    const matches = users.filter((u) => last10(u.phone) === p10);
    return matches.length === 1 ? matches[0].id : null;
  };

  // 1. Extension (ext_no / agent_ext / outgoing_ext)
  const byExt = tryMatchExtension(log.agentExtension);
  if (byExt) return byExt;

  // 2. attendedBy (IVR providers may send phone, extension, or agent name here)
  const attended = String(log.attendedBy || '').trim();
  if (attended) {
    const attendedPhone = tryMatchPhone(attended);
    if (attendedPhone) return attendedPhone;

    if (/^\d{3,12}$/.test(attended)) {
      const attendedExt = tryMatchExtension(attended);
      if (attendedExt) return attendedExt;
    } else {
      const target = normName(attended);
      const fullMatches = users.filter((u) => normName(`${u.first_name || ''} ${u.last_name || ''}`) === target);
      if (fullMatches.length === 1) return fullMatches[0].id;
      const firstMatches = users.filter((u) => normName(u.first_name) === target);
      if (firstMatches.length === 1) return firstMatches[0].id;
    }
  }

  // 3. Explicit agent phone number
  const byPhone = tryMatchPhone(log.agentNumber);
  if (byPhone) return byPhone;

  return null;
}

function shiftDateStr(dateStr: string, deltaDays: number): string {
  const d = new Date(`${dateStr}T00:00:00Z`);
  if (isNaN(d.getTime())) return dateStr;
  d.setUTCDate(d.getUTCDate() + deltaDays);
  return d.toISOString().split('T')[0];
}

async function fetchCompleteCdrLogs(fromDate: string, toDate: string, fullHistory = false): Promise<CallLogEntry[]> {
  const byCallId = new Map<string, CallLogEntry>();
  const recordLogs = (entries: CallLogEntry[]) => {
    for (const entry of entries) {
      const k = entry.callId || `${entry.direction}-${entry.customerNumber}-${entry.startTime}`;
      byCallId.set(k, entry);
    }
  };

  let cursorTo = toDate;
  const maxIterations = fullHistory ? 120 : 15;
  for (let iter = 0; iter < maxIterations; iter++) {
    const chunk = await ivrService.getCallLogs({ fromDate, toDate: cursorTo });
    recordLogs(chunk);

    if ((!fullHistory && iter === 0 && chunk.length < 195) || chunk.length < 195 || cursorTo <= fromDate) {
      break;
    }

    let minMs = Infinity;
    for (const row of chunk) {
      if (!row.startTime) continue;
      const ms = new Date(row.startTime).getTime();
      if (Number.isFinite(ms) && ms < minMs) minMs = ms;
    }
    if (!Number.isFinite(minMs)) break;

    // Convert timestamp to IST calendar date string YYYY-MM-DD
    const istMs = minMs + 5.5 * 3600 * 1000;
    const oldestDay = new Date(istMs).toISOString().split('T')[0];

    if (oldestDay >= cursorTo) {
      const [inLogs, outLogs] = await Promise.all([
        ivrService.getCallLogs({ fromDate: cursorTo, toDate: cursorTo, direction: 'inbound' }),
        ivrService.getCallLogs({ fromDate: cursorTo, toDate: cursorTo, direction: 'outbound' }),
      ]);
      recordLogs([...inLogs, ...outLogs]);
      cursorTo = shiftDateStr(cursorTo, -1);
    } else {
      cursorTo = oldestDay;
    }
  }

  return Array.from(byCallId.values());
}

export async function syncIvrCallLogs(options?: {
  fromDate?: string;
  toDate?: string;
  fullHistory?: boolean;
}): Promise<{ syncedCount: number; insertedCount: number; updatedCount: number; totalFetched: number; counts: { cdr: number; ctc: number; dialer: number } }> {
  await ensureCallsColumns();
  const pool = getPool();
  const todayStr = new Date().toISOString().split('T')[0];
  const pastWeekStr = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];

  const fullHistory = Boolean(options?.fullHistory);
  const fromDate = (options?.fromDate || (fullHistory ? '2026-10-01' : pastWeekStr)).trim();
  const toDate = (options?.toDate || todayStr).trim();

  const [callLogs, ctcLogs, dialerLogs, usersRes, ivrAgents, existingRes, customersRes, leadsRes] = await Promise.all([
    fetchCompleteCdrLogs(fromDate, toDate, fullHistory),
    ivrService.getCTCLogs({ fromDate, toDate }),
    ivrService.getDialerLogs({ fromDate, toDate }),
    pool.request().query<SyncAgentCandidate>(
      'SELECT id, first_name, last_name, phone, ivr_agent_id, ivr_extension FROM users WHERE deleted_at IS NULL AND is_active = 1'
    ),
    ivrService.getAgents().catch(() => [] as IvrProviderAgent[]),
    pool.request().query<{
      id: string;
      ivr_call_id: string;
      direction: string | null;
      call_type: string | null;
      assigned_to: string | null;
      status: string | null;
      duration: number | null;
      recording_url: string | null;
      caller_number: string | null;
      customer_number: string | null;
      dialed_agents_json: string | null;
    }>('SELECT id, ivr_call_id, direction, call_type, assigned_to, status, duration, recording_url, caller_number, customer_number, dialed_agents_json FROM calls WHERE ivr_call_id IS NOT NULL'),
    pool.request().query<{ id: string; phone: string }>('SELECT id, phone FROM customers WHERE deleted_at IS NULL AND phone IS NOT NULL'),
    pool.request().query<{ id: string; phone: string }>('SELECT id, phone FROM leads WHERE deleted_at IS NULL AND phone IS NOT NULL'),
  ]);

  const users = usersRes.recordset || [];
  const existingMap = new Map<string, (typeof existingRes.recordset)[number]>();
  for (const row of existingRes.recordset || []) {
    if (row.ivr_call_id) existingMap.set(String(row.ivr_call_id), row);
  }
  const contactMap = new Map<string, { type: 'customer' | 'lead'; id: string }>();
  for (const l of leadsRes.recordset || []) {
    const p10 = last10(l.phone);
    if (p10) contactMap.set(p10, { type: 'lead', id: l.id });
  }
  for (const c of customersRes.recordset || []) {
    const p10 = last10(c.phone);
    if (p10) contactMap.set(p10, { type: 'customer', id: c.id });
  }

  const combinedLogs = [...callLogs, ...ctcLogs, ...dialerLogs];
  const pendingUpdates: Array<() => Promise<void>> = [];
  const pendingInserts: Array<{
    ivr_call_id: string;
    caller_number: string;
    customer_number: string;
    did_number: string | null;
    direction: string;
    call_type: string;
    status: string;
    duration: number;
    ivr_duration: number;
    ring_duration: number;
    total_duration: number;
    recording_url: string | null;
    dtmf_input: string | null;
    call_flow_name: string | null;
    disconnected_by: string | null;
    diversion_number: string | null;
    call_tag: string | null;
    outcome: string | null;
    notes: string | null;
    transcript: string | null;
    dialed_agents_json: string | null;
    lead_id: string | null;
    customer_id: string | null;
    assigned_to: string | null;
    initiated_at: Date;
    ended_at: Date | null;
  }> = [];

  for (const log of combinedLogs) {
    if (!log.customerNumber && !log.callerNumber) continue;

    const customerPhone = digitsOnly(log.customerNumber || log.callerNumber);
    const callStatus = (log.status || 'completed').toLowerCase();
    const ivrCallId = log.callId || `IVR-${customerPhone}-${log.startTime || Date.now()}`;
    const assignedUserId = resolveCallAgentUserId(log, users);
    const dialedAgents = resolveDialedAgents(
      {
        dialedExtensions: log.dialedExtensions,
        attendedBy: log.attendedBy,
        agentExtension: log.agentExtension,
        agentNumber: log.agentNumber,
        status: callStatus,
      },
      users,
      ivrAgents
    );
    const dialedAgentsJson = dialedAgents.length > 0 ? JSON.stringify(dialedAgents) : null;
    const cleanRecording = log.recordingUrl && !/\/$/i.test(log.recordingUrl.trim()) ? log.recordingUrl.trim() : null;
    const ivrDuration = log.ivrDuration || 0;
    const ringDuration = log.ringDuration || 0;
    const answerDuration = log.duration || 0;
    const totalDuration = log.totalDuration || ivrDuration + ringDuration + answerDuration;
    const initiatedAt =
      log.startTime && !isNaN(new Date(log.startTime).getTime()) ? new Date(log.startTime) : new Date();
    const endedAt =
      log.endTime && !isNaN(new Date(log.endTime).getTime())
        ? new Date(log.endTime)
        : !['ringing', 'initiated', 'in-progress', 'active', 'live'].includes(callStatus)
          ? new Date(initiatedAt.getTime() + totalDuration * 1000)
          : null;

    const existingRow = existingMap.get(String(ivrCallId));

    if (existingRow) {
      const nextDirection = log.direction || 'outbound';
      const unchanged =
        existingRow.direction === nextDirection &&
        (existingRow.status || '').toLowerCase() === callStatus &&
        Number(existingRow.duration || 0) === answerDuration &&
        (existingRow.recording_url || null) === cleanRecording &&
        (existingRow.dialed_agents_json || null) === dialedAgentsJson &&
        !(existingRow.caller_number || '').startsWith('u') &&
        !(existingRow.customer_number || '').startsWith('u');

      if (unchanged) continue;

      const keepExistingOutboundOwner =
        !assignedUserId &&
        existingRow.direction === 'outbound' &&
        ['Click2Call', 'CTC', 'click_to_call'].includes(String(existingRow.call_type || ''));
      const nextAssignedTo = keepExistingOutboundOwner ? existingRow.assigned_to : assignedUserId;

      pendingUpdates.push(async () => {
        await pool
          .request()
          .input('id', sql.UniqueIdentifier, existingRow.id)
          .input('direction', sql.NVarChar, nextDirection)
          .input('caller_number', sql.NVarChar, log.callerNumber || log.agentExtension || null)
          .input('customer_number', sql.NVarChar, log.customerNumber || customerPhone || null)
          .input('call_type', sql.NVarChar, log.callType || (nextDirection === 'inbound' ? 'Incoming' : 'Outgoing'))
          .input('duration', sql.Int, answerDuration)
          .input('ivr_duration', sql.Int, ivrDuration)
          .input('ring_duration', sql.Int, ringDuration)
          .input('total_duration', sql.Int, totalDuration)
          .input('status', sql.NVarChar, callStatus)
          .input('recording_url', sql.NVarChar, cleanRecording)
          .input('did_number', sql.NVarChar, log.did || null)
          .input('dtmf_input', sql.NVarChar, log.dtmfInput || null)
          .input('call_flow_name', sql.NVarChar, log.callFlowName || null)
          .input('disconnected_by', sql.NVarChar, log.disconnectedBy || null)
          .input('diversion_number', sql.NVarChar, log.diversionNumber || null)
          .input('call_tag', sql.NVarChar, log.callTag || null)
          .input('outcome', sql.NVarChar, log.noteStatus || null)
          .input('notes', sql.NVarChar, log.notes || null)
          .input('transcript', sql.NVarChar, log.transcript || null)
          .input('dialed_agents_json', sql.NVarChar, dialedAgentsJson)
          .input('assigned_to', sql.UniqueIdentifier, nextAssignedTo)
          .input('ended_at', sql.DateTime2, endedAt)
          .query(`
            UPDATE calls
            SET direction = @direction,
                caller_number = CASE WHEN caller_number LIKE 'u%' THEN ISNULL(@caller_number, caller_number) ELSE COALESCE(NULLIF(caller_number, ''), @caller_number) END,
                customer_number = CASE WHEN customer_number LIKE 'u%' THEN ISNULL(@customer_number, customer_number) ELSE COALESCE(NULLIF(customer_number, ''), @customer_number) END,
                call_type = COALESCE(NULLIF(@call_type, ''), call_type),
                duration = CASE WHEN @duration > 0 THEN @duration ELSE duration END,
                ivr_duration = CASE WHEN @ivr_duration > 0 THEN @ivr_duration ELSE ivr_duration END,
                ring_duration = CASE WHEN @ring_duration > 0 THEN @ring_duration ELSE ring_duration END,
                total_duration = CASE WHEN @total_duration > 0 THEN @total_duration ELSE total_duration END,
                status = @status,
                recording_url = CASE
                  WHEN @recording_url IS NOT NULL THEN @recording_url
                  WHEN recording_url LIKE '%/' THEN NULL
                  ELSE recording_url
                END,
                did_number = ISNULL(@did_number, did_number),
                dtmf_input = ISNULL(@dtmf_input, dtmf_input),
                call_flow_name = COALESCE(NULLIF(@call_flow_name, ''), call_flow_name),
                disconnected_by = COALESCE(NULLIF(@disconnected_by, ''), disconnected_by),
                diversion_number = COALESCE(NULLIF(@diversion_number, ''), diversion_number),
                call_tag = COALESCE(NULLIF(call_tag, ''), NULLIF(@call_tag, '')),
                outcome = COALESCE(NULLIF(outcome, ''), NULLIF(@outcome, '')),
                notes = COALESCE(NULLIF(notes, ''), NULLIF(@notes, '')),
                transcript = COALESCE(NULLIF(@transcript, ''), transcript),
                dialed_agents_json = @dialed_agents_json,
                assigned_to = COALESCE(@assigned_to, assigned_to),
                ended_at = COALESCE(ended_at, @ended_at)
            WHERE id = @id
          `);
      });
    } else {
      const searchDigits = last10(customerPhone);
      const match = searchDigits.length >= 7 ? contactMap.get(searchDigits) : undefined;
      const insertObj = {
        ivr_call_id: String(ivrCallId),
        caller_number: log.callerNumber || log.agentExtension || 'IVR',
        customer_number: log.customerNumber || customerPhone,
        did_number: log.did || null,
        direction: log.direction || 'outbound',
        call_type: log.callType || (log.direction === 'inbound' ? 'Incoming' : 'Outgoing'),
        status: callStatus,
        duration: answerDuration,
        ivr_duration: ivrDuration,
        ring_duration: ringDuration,
        total_duration: totalDuration,
        recording_url: cleanRecording,
        dtmf_input: log.dtmfInput || null,
        call_flow_name: log.callFlowName || null,
        disconnected_by: log.disconnectedBy || null,
        diversion_number: log.diversionNumber || null,
        call_tag: log.callTag || null,
        outcome: log.noteStatus || null,
        notes: log.notes || null,
        transcript: log.transcript || null,
        dialed_agents_json: dialedAgentsJson,
        lead_id: match?.type === 'lead' ? match.id : null,
        customer_id: match?.type === 'customer' ? match.id : null,
        assigned_to: assignedUserId,
        initiated_at: initiatedAt,
        ended_at: endedAt,
      };
      pendingInserts.push(insertObj);
      existingMap.set(String(ivrCallId), {
        id: '',
        ivr_call_id: insertObj.ivr_call_id,
        direction: insertObj.direction,
        call_type: insertObj.call_type,
        assigned_to: assignedUserId,
        status: callStatus,
        duration: answerDuration,
        recording_url: cleanRecording,
        caller_number: insertObj.caller_number,
        customer_number: insertObj.customer_number,
        dialed_agents_json: dialedAgentsJson,
      });
    }
  }

  // Execute updates concurrently in small batches of 3 to avoid saturating the SQL pool
  for (let i = 0; i < pendingUpdates.length; i += 3) {
    await Promise.all(pendingUpdates.slice(i, i + 3).map((fn) => fn()));
  }
  const updatedCount = pendingUpdates.length;

  // Execute multi-row batched INSERTs (20 rows per query, 4 concurrent batches)
  const insertBatches: Array<typeof pendingInserts> = [];
  for (let i = 0; i < pendingInserts.length; i += 20) {
    insertBatches.push(pendingInserts.slice(i, i + 20));
  }
  for (let b = 0; b < insertBatches.length; b += 4) {
    await Promise.all(
      insertBatches.slice(b, b + 4).map(async (batch) => {
        const reqDb = pool.request();
        const valuesSql: string[] = [];
        batch.forEach((row, idx) => {
          const p = (name: string) => `${name}_${idx}`;
          reqDb.input(p('ivr_call_id'), sql.NVarChar, row.ivr_call_id);
          reqDb.input(p('caller_number'), sql.NVarChar, row.caller_number);
          reqDb.input(p('customer_number'), sql.NVarChar, row.customer_number);
          reqDb.input(p('did_number'), sql.NVarChar, row.did_number);
          reqDb.input(p('direction'), sql.NVarChar, row.direction);
          reqDb.input(p('call_type'), sql.NVarChar, row.call_type);
          reqDb.input(p('status'), sql.NVarChar, row.status);
          reqDb.input(p('duration'), sql.Int, row.duration);
          reqDb.input(p('ivr_duration'), sql.Int, row.ivr_duration);
          reqDb.input(p('ring_duration'), sql.Int, row.ring_duration);
          reqDb.input(p('total_duration'), sql.Int, row.total_duration);
          reqDb.input(p('recording_url'), sql.NVarChar, row.recording_url);
          reqDb.input(p('dtmf_input'), sql.NVarChar, row.dtmf_input);
          reqDb.input(p('call_flow_name'), sql.NVarChar, row.call_flow_name);
          reqDb.input(p('disconnected_by'), sql.NVarChar, row.disconnected_by);
          reqDb.input(p('diversion_number'), sql.NVarChar, row.diversion_number);
          reqDb.input(p('call_tag'), sql.NVarChar, row.call_tag);
          reqDb.input(p('outcome'), sql.NVarChar, row.outcome);
          reqDb.input(p('notes'), sql.NVarChar, row.notes);
          reqDb.input(p('transcript'), sql.NVarChar, row.transcript);
          reqDb.input(p('dialed_agents_json'), sql.NVarChar, row.dialed_agents_json);
          reqDb.input(p('lead_id'), sql.UniqueIdentifier, row.lead_id);
          reqDb.input(p('customer_id'), sql.UniqueIdentifier, row.customer_id);
          reqDb.input(p('assigned_to'), sql.UniqueIdentifier, row.assigned_to);
          reqDb.input(p('initiated_at'), sql.DateTime2, row.initiated_at);
          reqDb.input(p('ended_at'), sql.DateTime2, row.ended_at);
          valuesSql.push(
            `(@${p('ivr_call_id')}, @${p('caller_number')}, @${p('customer_number')}, @${p('did_number')}, @${p('direction')}, @${p('call_type')}, @${p('status')}, @${p('duration')}, @${p('ivr_duration')}, @${p('ring_duration')}, @${p('total_duration')}, @${p('recording_url')}, @${p('dtmf_input')}, @${p('call_flow_name')}, @${p('disconnected_by')}, @${p('diversion_number')}, @${p('call_tag')}, @${p('outcome')}, @${p('notes')}, @${p('transcript')}, @${p('dialed_agents_json')}, @${p('lead_id')}, @${p('customer_id')}, @${p('assigned_to')}, @${p('initiated_at')}, @${p('ended_at')})`
          );
        });
        await reqDb.query(`
          INSERT INTO calls (
            ivr_call_id, caller_number, customer_number, did_number, direction, call_type, status,
            duration, ivr_duration, ring_duration, total_duration, recording_url, dtmf_input,
            call_flow_name, disconnected_by, diversion_number, call_tag, outcome, notes, transcript, dialed_agents_json,
            lead_id, customer_id, assigned_to, initiated_at, ended_at
          )
          VALUES ${valuesSql.join(', ')}
        `);
      })
    );
  }
  const insertedCount = pendingInserts.length;

  return {
    syncedCount: insertedCount + updatedCount,
    insertedCount,
    updatedCount,
    totalFetched: combinedLogs.length,
    counts: { cdr: callLogs.length, ctc: ctcLogs.length, dialer: dialerLogs.length },
  };
}

export class IvrSyncEngine {
  private timer: NodeJS.Timeout | null = null;
  private isRunning = false;
  private backfillDone = false;

  start(intervalMs = 60 * 1000): void {
    if (this.timer) return;
    logger.info(`🔄 Background IVR sync engine started (every ${Math.round(intervalMs / 1000)}s)`);
    setTimeout(() => {
      void this.runCycle();
    }, 10000);
    setTimeout(() => {
      void this.ensureHistoricalBackfill();
    }, 25000);
    this.timer = setInterval(() => {
      void this.runCycle();
    }, intervalMs);
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
      logger.info('Background IVR sync engine stopped');
    }
  }

  async ensureHistoricalBackfill(): Promise<void> {
    if (this.backfillDone || this.isRunning) return;
    this.backfillDone = true;
    this.isRunning = true;
    try {
      await ensureCallsColumns();
      const pool = getPool();
      const oldestRes = await pool.request().query<{ oldest: Date | null }>(
        'SELECT MIN(initiated_at) as oldest FROM calls'
      );
      const oldest = oldestRes.recordset[0]?.oldest;
      if (!oldest || new Date(oldest).getTime() > new Date('2026-10-15T00:00:00Z').getTime()) {
        const todayStr = new Date().toISOString().split('T')[0];
        const res = await syncIvrCallLogs({ fromDate: '2026-10-01', toDate: todayStr, fullHistory: true });
        logger.info('Historical IVR backfill completed', res);
        try {
          emitToRole('Super Admin', 'ivr:call_event', { action: 'synced', insertedCount: res.insertedCount });
          emitToRole('Admin', 'ivr:call_event', { action: 'synced', insertedCount: res.insertedCount });
        } catch {}
      }
    } catch (err: any) {
      this.backfillDone = false;
      logger.warn('Historical IVR backfill deferred', { error: err.message });
    } finally {
      this.isRunning = false;
    }
  }

  async runCycle(): Promise<void> {
    if (this.isRunning) return;
    this.isRunning = true;
    try {
      const todayStr = new Date().toISOString().split('T')[0];
      const yesterdayStr = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString().split('T')[0];
      const res = await syncIvrCallLogs({ fromDate: yesterdayStr, toDate: todayStr });
      if (res.insertedCount > 0 || res.updatedCount > 0) {
        logger.info('Background IVR sync updated calls', res);
        try {
          emitToRole('Super Admin', 'ivr:call_event', { action: 'synced', insertedCount: res.insertedCount });
          emitToRole('Admin', 'ivr:call_event', { action: 'synced', insertedCount: res.insertedCount });
        } catch {}
      }
    } catch (err: any) {
      logger.warn('Background IVR sync cycle skipped/failed', { error: err.message });
    } finally {
      this.isRunning = false;
    }
  }
}

export const ivrSyncEngine = new IvrSyncEngine();
