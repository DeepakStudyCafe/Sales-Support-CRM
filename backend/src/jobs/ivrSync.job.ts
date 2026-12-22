import { getPool, sql } from '../config/database';
import { getCallsColumnSupport, CallsColumnSupport } from '../config/ivrSchema';
import { ivrService, CallLogEntry } from '../integrations/ivr.service';
import { ivrPortalSyncService, PortalCallEnrichment } from '../integrations/ivrPortalSync.service';
import { emitToRole } from '../events/socket.server';
import { invalidateCallAnalyticsCache } from '../utils/callAnalyticsCache';
import { logger } from '../utils/logger';
import { syncLiveIvrAgentsToCrm, syncLiveIvrSettingsToCrm } from '../services/ivrMasterSync.service';
import {
  CanonicalAgentEntry,
  canonicalizeAgentCandidate,
  extractAgentNamesFromToken,
  isDurationGarbageToken,
  normalizeAgentWhitespace,
} from '../utils/agentDirectory';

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
  customerAnswered?: boolean;
  isClick2Call?: boolean;
}

const digitsOnly = (v?: string | null): string => String(v || '').replace(/\D/g, '');
const last10 = (v?: string | null): string => {
  const d = digitsOnly(v);
  return d.length >= 10 ? d.slice(-10) : '';
};
const normName = (v?: string | null): string => String(v || '').trim().toLowerCase().replace(/\s+/g, ' ');

function buildCombinedSyncDirectory(
  users: SyncAgentCandidate[],
  ivrAgents: IvrProviderAgent[]
): CanonicalAgentEntry[] {
  const map = new Map<string, CanonicalAgentEntry>();
  for (const u of users) {
    const full = normalizeAgentWhitespace(`${u.first_name || ''} ${u.last_name || ''}`);
    if (!full) continue;
    const ext = u.ivr_extension?.trim() || undefined;
    const key = ext || last10(u.phone) || u.id;
    map.set(key, {
      name: full,
      ext,
      phone: u.phone?.trim() || undefined,
      userId: u.id,
      agentId: u.ivr_agent_id?.trim() || undefined,
    });
  }
  for (const a of ivrAgents) {
    const name = normalizeAgentWhitespace(a.name);
    if (!name) continue;
    const ext = String(a.ext_no || '').trim() || undefined;
    const phone = String(a.phone || '').trim() || undefined;
    const key = ext || last10(phone) || String(a.agent_id || name.toLowerCase());
    const prev = map.get(key);
    map.set(key, {
      ...prev,
      name,
      ext: ext || prev?.ext,
      phone: phone || prev?.phone,
      agentId: a.agent_id ? String(a.agent_id) : prev?.agentId,
    });
  }
  return Array.from(map.values());
}

function resolveAgentDisplay(
  rawIdentifier: string,
  users: SyncAgentCandidate[],
  ivrAgents: IvrProviderAgent[]
): { name: string; phone?: string; ext?: string; key: string } {
  const trimmed = normalizeAgentWhitespace(rawIdentifier);
  const directory = buildCombinedSyncDirectory(users, ivrAgents);
  const matched = canonicalizeAgentCandidate({ name: trimmed }, directory);
  if (matched) {
    const key = last10(matched.phone) || String(matched.ext || matched.name.toLowerCase()).trim();
    return { name: matched.name, phone: matched.phone, ext: matched.ext, key };
  }

  const p10 = last10(trimmed);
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
    callType?: string | null;
    agentAttended?: boolean;
    customerAttended?: boolean;
  },
  users: SyncAgentCandidate[],
  ivrAgents: IvrProviderAgent[] = []
): DialedAgentStatus[] {
  const isAnsweredCall = ['answered', 'completed'].includes(String(params.status || '').toLowerCase());
  const isClick2Call = ['click2call', 'ctc', 'click_to_call'].includes(String(params.callType || '').toLowerCase());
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
    const agentAnsweredFlag =
      isClick2Call && params.agentAttended !== undefined
        ? Boolean(params.agentAttended)
        : Boolean(
            isAnsweredCall &&
              attendedResolved &&
              (resolved.key === attendedResolved.key || normName(resolved.name) === normName(attendedResolved.name))
          );
    const extraC2cFields = isClick2Call
      ? {
          isClick2Call: true,
          customerAnswered: params.customerAttended !== undefined ? Boolean(params.customerAttended) : isAnsweredCall,
        }
      : {};

    const existing = byKey.get(resolved.key);
    if (existing) {
      if (agentAnsweredFlag) existing.answered = true;
      if (isClick2Call) {
        existing.isClick2Call = true;
        existing.customerAnswered = extraC2cFields.customerAnswered;
      }
    } else {
      byKey.set(resolved.key, {
        name: resolved.name,
        phone: resolved.phone,
        ext: resolved.ext,
        answered: agentAnsweredFlag,
        ...extraC2cFields,
      });
    }
  }

  const result = Array.from(byKey.values());
  if (!isClick2Call && isAnsweredCall && !attendedResolved && result.length === 1) {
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

let syncMutex: Promise<unknown> = Promise.resolve();

export function syncIvrCallLogs(options?: {
  fromDate?: string;
  toDate?: string;
  fullHistory?: boolean;
}): Promise<{ syncedCount: number; insertedCount: number; updatedCount: number; totalFetched: number; counts: { cdr: number; ctc: number; dialer: number } }> {
  const run = syncMutex.then(
    () => runSyncIvrCallLogs(options),
    () => runSyncIvrCallLogs(options)
  );
  syncMutex = run.catch(() => undefined);
  return run;
}

async function runSyncIvrCallLogs(options?: {
  fromDate?: string;
  toDate?: string;
  fullHistory?: boolean;
}): Promise<{ syncedCount: number; insertedCount: number; updatedCount: number; totalFetched: number; counts: { cdr: number; ctc: number; dialer: number } }> {
  const cols = await getCallsColumnSupport();
  const pool = getPool();
  const istNowMs = Date.now() + 5.5 * 3600 * 1000;
  const todayStr = new Date(istNowMs).toISOString().split('T')[0];
  const pastWeekStr = new Date(istNowMs - 7 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];

  const fullHistory = Boolean(options?.fullHistory);
  const fromDate = (options?.fromDate || (fullHistory ? '2026-10-01' : pastWeekStr)).trim();
  const toDate = (options?.toDate || todayStr).trim();

  const existingSelectCols = [
    'id',
    'ivr_call_id',
    'direction',
    cols.call_type ? 'call_type' : null,
    'assigned_to',
    'status',
    'duration',
    'recording_url',
    'caller_number',
    'customer_number',
    'outcome',
    'notes',
    'initiated_at',
    cols.call_flow_name ? 'call_flow_name' : null,
    cols.ivr_duration ? 'ivr_duration' : null,
    cols.ring_duration ? 'ring_duration' : null,
    cols.total_duration ? 'total_duration' : null,
    cols.disconnected_by ? 'disconnected_by' : null,
    cols.call_tag ? 'call_tag' : null,
    cols.followup_at ? 'followup_at' : null,
    cols.dialed_agents_json ? 'dialed_agents_json' : null,
  ].filter(Boolean).join(', ');

  const [snapshotLogs, callLogs, ctcLogs, dialerLogs, portalMap, usersRes, ivrAgents, existingRes, customersRes, leadsRes] = await Promise.all([
    ivrService.getAllCallLogsSnapshot({ fromDate, toDate }),
    fetchCompleteCdrLogs(fromDate, toDate, fullHistory),
    ivrService.getCTCLogs({ fromDate, toDate }),
    ivrService.getDialerLogs({ fromDate, toDate }),
    ivrPortalSyncService
      .fetchPortalCallLogs({ fromDate, toDate, maxRows: fullHistory ? 5000 : 2000 })
      .catch(() => new Map<string, PortalCallEnrichment>()),
    pool.request().query<SyncAgentCandidate>(
      'SELECT id, first_name, last_name, phone, ivr_agent_id, ivr_extension FROM users WHERE deleted_at IS NULL AND is_active = 1'
    ),
    ivrService.getAgents().catch(() => [] as IvrProviderAgent[]),
    pool.request().query<{
      id: string;
      ivr_call_id: string;
      direction: string | null;
      call_type?: string | null;
      assigned_to: string | null;
      status: string | null;
      duration: number | null;
      recording_url: string | null;
      caller_number: string | null;
      customer_number: string | null;
      outcome: string | null;
      notes: string | null;
      initiated_at?: Date | null;
      call_flow_name?: string | null;
      ivr_duration?: number | null;
      ring_duration?: number | null;
      total_duration?: number | null;
      disconnected_by?: string | null;
      call_tag?: string | null;
      followup_at?: Date | null;
      dialed_agents_json?: string | null;
    }>(`SELECT ${existingSelectCols} FROM calls WHERE ivr_call_id IS NOT NULL OR initiated_at >= DATEADD(day, -30, GETUTCDATE())`),
    pool.request().query<{ id: string; phone: string }>('SELECT id, phone FROM customers WHERE deleted_at IS NULL AND phone IS NOT NULL'),
    pool.request().query<{ id: string; phone: string }>('SELECT id, phone FROM leads WHERE deleted_at IS NULL AND phone IS NOT NULL'),
  ]);

  const users = usersRes.recordset || [];

  // Keep local ivr_provider_agents table in sync with all live IVR portal agents
  if (ivrAgents.length > 0) {
    try {
      for (const ag of ivrAgents) {
        const agentIdStr = String(ag.agent_id ?? '').trim();
        if (!agentIdStr) continue;
        const extStr = String(ag.ext_no ?? '').trim() || null;
        const nameStr = String(ag.name ?? '').trim() || `Agent ${extStr || agentIdStr}`;
        const phoneStr = String(ag.phone ?? '').trim() || null;
        const didStr = String((ag as any).did_num ?? '').trim() || null;
        const matchedUserId = resolveCallAgentUserId({ agentExtension: extStr || '', agentNumber: phoneStr || undefined }, users);
        await pool
          .request()
          .input('agent_id', sql.NVarChar, agentIdStr)
          .input('ext_no', sql.NVarChar, extStr)
          .input('name', sql.NVarChar, nameStr)
          .input('phone', sql.NVarChar, phoneStr)
          .input('did_number', sql.NVarChar, didStr)
          .input('user_id', sql.UniqueIdentifier, matchedUserId)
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
          `);
      }
    } catch {
      // Non-fatal if ivr_provider_agents DDL not yet applied on restricted DB
    }
  }
  const existingRowsList = existingRes.recordset || [];
  const scoreExistingRow = (row: (typeof existingRowsList)[number]): number => {
    let score = 0;
    if (row.call_flow_name && String(row.call_flow_name).trim() !== '' && String(row.call_flow_name).trim() !== '-') score += 4;
    if (row.disconnected_by && String(row.disconnected_by).trim() !== '' && String(row.disconnected_by).trim() !== '-') score += 4;
    if (row.outcome && String(row.outcome).trim() !== '' && String(row.outcome).trim().toLowerCase() !== 'new') score += 4;
    if (row.notes && String(row.notes).trim() !== '') score += 2;
    if (row.recording_url && String(row.recording_url).trim() !== '') score += 1;
    if (Number(row.ivr_duration || 0) > 0 || Number(row.ring_duration || 0) > 0) score += 1;
    return score;
  };
  const exactDupIdsToDelete: string[] = [];
  const existingMap = new Map<string, (typeof existingRowsList)[number]>();
  for (const row of existingRowsList) {
    if (!row.ivr_call_id) continue;
    const key = String(row.ivr_call_id);
    const prev = existingMap.get(key);
    if (!prev) {
      existingMap.set(key, row);
    } else if (scoreExistingRow(row) > scoreExistingRow(prev)) {
      if (prev.id) exactDupIdsToDelete.push(prev.id);
      existingMap.set(key, row);
    } else if (row.id) {
      exactDupIdsToDelete.push(row.id);
    }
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

  // Deduplicate merged channels without overwriting richer fields (such as note from /v1/all_call_logs)
  const dedupedLogMap = new Map<string, CallLogEntry>();
  for (const entry of [...snapshotLogs.cdr, ...callLogs, ...snapshotLogs.ctc, ...ctcLogs, ...snapshotLogs.dialer, ...dialerLogs]) {
    if (!entry.customerNumber && !entry.callerNumber) continue;
    const key = entry.callId ? `${entry.direction}:${entry.callId}` : `${entry.direction}-${entry.customerNumber}-${entry.startTime}`;
    const prev = dedupedLogMap.get(key);
    if (!prev) {
      dedupedLogMap.set(key, entry);
    } else {
      dedupedLogMap.set(key, {
        ...prev,
        ...entry,
        callType: entry.callType || prev.callType,
        notes: entry.notes || prev.notes,
        noteStatus: entry.noteStatus || prev.noteStatus,
        callFlowName: entry.callFlowName || prev.callFlowName,
        ivrDuration: entry.ivrDuration || prev.ivrDuration,
        ringDuration: entry.ringDuration || prev.ringDuration,
        totalDuration: entry.totalDuration || prev.totalDuration,
        disconnectedBy: entry.disconnectedBy || prev.disconnectedBy,
        diversionNumber: entry.diversionNumber || prev.diversionNumber,
        dtmfInput: entry.dtmfInput || prev.dtmfInput,
        transcript: entry.transcript || prev.transcript,
        callTag: entry.callTag || prev.callTag,
        recordingUrl: entry.recordingUrl || prev.recordingUrl,
        dialedExtensions:
          entry.dialedExtensions && entry.dialedExtensions.length > 0 ? entry.dialedExtensions : prev.dialedExtensions,
        attendedBy: entry.attendedBy || prev.attendedBy,
        agentAttended: entry.agentAttended ?? prev.agentAttended,
        customerAttended: entry.customerAttended ?? prev.customerAttended,
      });
    }
  }
  // Enrich merged logs with IVR Portal exact metadata (Last Flow, IVR/Ring durations, Disconnected By, Note Status, <del> multi-agent ring order)
  const portalInboundIndex = new Map<string, number[]>();
  for (const p of portalMap.values()) {
    if (p.direction !== 'inbound' || !p.phone || !p.callTimeIso) continue;
    const p10 = last10(p.phone);
    const ms = new Date(p.callTimeIso).getTime();
    if (p10.length >= 7 && Number.isFinite(ms)) {
      const list = portalInboundIndex.get(p10) || [];
      list.push(ms);
      portalInboundIndex.set(p10, list);
    }
  }

  const consumedPortalIds = new Set<string>();
  const combinedLogs: CallLogEntry[] = Array.from(dedupedLogMap.values())
    .filter((entry) => {
      // Skip phantom un-enriched 0-duration inbound CDR child legs absent from IVR Portal when Portal fetched cleanly
      if (portalMap.size > 0 && (entry.direction || 'outbound') === 'inbound') {
        const cid = entry.callId ? String(entry.callId) : '';
        if (!cid || !portalMap.has(cid)) {
          const hasPortalFlow = Boolean(entry.callFlowName || entry.disconnectedBy);
          if (!hasPortalFlow) {
            const p10 = last10(entry.callerNumber || entry.customerNumber);
            const ms = entry.startTime ? new Date(entry.startTime).getTime() : 0;
            const siblingTimes = portalInboundIndex.get(p10) || [];
            const hasPortalSibling = Number.isFinite(ms) && ms > 0 && siblingTimes.some((t) => Math.abs(t - ms) <= 300_000);
            if (hasPortalSibling || Number(entry.duration || 0) === 0) {
              return false;
            }
          }
        }
      }
      return true;
    })
    .map((entry) => {
      const portal = entry.callId ? portalMap.get(String(entry.callId)) : undefined;
      if (!portal) return entry;
      consumedPortalIds.add(portal.recordId);

    const statusFromPortal =
      portal.statusOutcome === 'managedbyivr'
        ? 'managedbyivr'
        : portal.statusOutcome === 'answered'
          ? 'answered'
          : portal.statusOutcome === 'missed'
            ? 'missed'
            : entry.status;

    return {
      ...entry,
      status: statusFromPortal || entry.status,
      callType: portal.isClick2Call ? 'Click2Call' : entry.callType,
      callFlowName: portal.callFlowName || entry.callFlowName,
      ivrDuration: portal.ivrDuration !== null ? portal.ivrDuration : entry.ivrDuration,
      ringDuration: portal.ringDuration !== null ? portal.ringDuration : entry.ringDuration,
      duration:
        portal.answerDuration !== null &&
        (portal.isClick2Call ||
          portal.answerDuration > 0 ||
          (entry.duration || 0) === 0 ||
          portal.statusOutcome === 'missed')
          ? portal.answerDuration
          : entry.duration,
      totalDuration: portal.totalDuration !== null ? portal.totalDuration : entry.totalDuration,
      disconnectedBy: portal.disconnectedBy || entry.disconnectedBy,
      diversionNumber: portal.diversionNumber || entry.diversionNumber,
      callTag: portal.callTag || entry.callTag,
      noteStatus: portal.noteStatus || entry.noteStatus,
      notes: portal.remark || entry.notes,
      followupAt: portal.followupAt || entry.followupAt,
      recordingUrl: portal.recordingUrl || entry.recordingUrl,
      isClick2Call: portal.isClick2Call || entry.isClick2Call,
      customerAttended: portal.customerAnswered ?? entry.customerAttended,
      portalDialedAgents: portal.dialedAgents.length > 0 ? portal.dialedAgents : undefined,
    };
  });

  // Include any unconsumed portal records (when portal history exceeds REST limit),
  // skipping unattempted Click2Call rows lacking a real call timestamp.
  for (const portal of portalMap.values()) {
    if (consumedPortalIds.has(portal.recordId) || !portal.phone) continue;
    if (portal.isClick2Call && !portal.callTimeIso) continue;
    combinedLogs.push({
      callId: portal.recordId,
      callerNumber: portal.direction === 'inbound' ? portal.phone : '',
      customerNumber: portal.phone,
      agentExtension: '',
      did: '',
      duration: portal.answerDuration || 0,
      ivrDuration: portal.ivrDuration || 0,
      ringDuration: portal.ringDuration || 0,
      totalDuration: portal.totalDuration || 0,
      status: portal.statusOutcome,
      startTime: portal.callTimeIso || undefined,
      recordingUrl: portal.recordingUrl || undefined,
      direction: portal.direction,
      callType: portal.isClick2Call ? 'Click2Call' : portal.direction === 'inbound' ? 'Incoming' : 'Outgoing',
      isClick2Call: portal.isClick2Call,
      customerAttended: portal.customerAnswered,
      callFlowName: portal.callFlowName || undefined,
      disconnectedBy: portal.disconnectedBy || undefined,
      diversionNumber: portal.diversionNumber || undefined,
      callTag: portal.callTag || undefined,
      noteStatus: portal.noteStatus || undefined,
      notes: portal.remark || undefined,
      followupAt: portal.followupAt || undefined,
      portalDialedAgents: portal.dialedAgents.length > 0 ? portal.dialedAgents : undefined,
    });
  }

  const incomingCallIds = new Set<string>(
    combinedLogs.map((l) => String(l.callId || '').trim()).filter(Boolean)
  );
  const adoptedExistingIds = new Set<string>();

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
    followup_at: Date | null;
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
    const combinedDir = buildCombinedSyncDirectory(users, ivrAgents);
    let assignedUserId = resolveCallAgentUserId(log, users);
    let dialedAgents: DialedAgentStatus[];
    if (log.portalDialedAgents && log.portalDialedAgents.length > 0) {
      const dedupMap = new Map<string, DialedAgentStatus>();
      for (const pa of log.portalDialedAgents) {
        const cleanTokens = extractAgentNamesFromToken(pa.agentName);
        const rawList = cleanTokens.length > 0 ? cleanTokens : [{ name: pa.agentName, transferredAway: false }];
        for (const item of rawList) {
          if (isDurationGarbageToken(item.name)) continue;
          const matched = canonicalizeAgentCandidate({ name: item.name }, combinedDir);
          const resolvedName = matched?.name || normalizeAgentWhitespace(item.name);
          const key = matched
            ? last10(matched.phone) || matched.ext || matched.name.toLowerCase()
            : last10(resolvedName) || resolvedName.toLowerCase();
          const ansFlag = pa.answered && !item.transferredAway;
          if (!assignedUserId && ansFlag && matched?.userId) {
            assignedUserId = matched.userId;
          }
          const prev = dedupMap.get(key);
          if (prev) {
            if (ansFlag) prev.answered = true;
          } else {
            dedupMap.set(key, {
              name: resolvedName,
              ext: matched?.ext,
              phone: matched?.phone,
              answered: ansFlag,
              ...(log.isClick2Call
                ? { isClick2Call: true, customerAnswered: log.customerAttended }
                : {}),
            });
          }
        }
      }
      dialedAgents = Array.from(dedupMap.values());
    } else {
      dialedAgents = resolveDialedAgents(
        {
          dialedExtensions: log.dialedExtensions,
          attendedBy: log.attendedBy,
          agentExtension: log.agentExtension,
          agentNumber: log.agentNumber,
          status: callStatus,
          callType: log.callType,
          agentAttended: log.agentAttended,
          customerAttended: log.customerAttended,
        },
        users,
        ivrAgents
      );
    }
    const dialedAgentsJson = dialedAgents.length > 0 ? JSON.stringify(dialedAgents) : null;
    const cleanRecording = log.recordingUrl && !/\/$/i.test(log.recordingUrl.trim()) ? log.recordingUrl.trim() : null;
    const ivrDuration = log.ivrDuration || 0;
    const ringDuration = log.ringDuration || 0;
    const answerDuration = log.duration || 0;
    const totalDuration = log.totalDuration || ivrDuration + ringDuration + answerDuration;
    const parsedFollowup =
      log.followupAt && !isNaN(new Date(log.followupAt).getTime()) ? new Date(log.followupAt) : null;
    const initiatedAt =
      log.startTime && !isNaN(new Date(log.startTime).getTime()) ? new Date(log.startTime) : new Date();
    const endedAt =
      log.endTime && !isNaN(new Date(log.endTime).getTime())
        ? new Date(log.endTime)
        : !['ringing', 'initiated', 'in-progress', 'active', 'live'].includes(callStatus)
          ? new Date(initiatedAt.getTime() + totalDuration * 1000)
          : null;

    let existingRow = existingMap.get(String(ivrCallId));
    let adoptedWebhookId = false;

    // Adopt orphan webhook rows (non-recordid ivr_call_id, missing call_flow_name/disconnected_by, or bare NEW stub) matching same phone+direction within ±300s
    if (!existingRow && customerPhone.length >= 7) {
      const targetL10 = last10(customerPhone);
      const targetDir = log.direction || 'outbound';
      const targetMs = initiatedAt.getTime();
      for (const candidate of existingRowsList) {
        if (!candidate.id || adoptedExistingIds.has(candidate.id)) continue;
        if (candidate.direction !== targetDir) continue;
        if (incomingCallIds.has(String(candidate.ivr_call_id || ''))) continue;
        const candPhone = last10(
          targetDir === 'outbound' ? candidate.customer_number || candidate.caller_number : candidate.caller_number || candidate.customer_number
        );
        if (candPhone !== targetL10) continue;
        const candMs = candidate.initiated_at ? new Date(candidate.initiated_at).getTime() : 0;
        if (!candMs || Math.abs(candMs - targetMs) > 300_000) continue;
        const hasNoFlow = !candidate.call_flow_name || String(candidate.call_flow_name).trim() === '-';
        const hasNoDisc = !candidate.disconnected_by || String(candidate.disconnected_by).trim() === '-';
        const isBareOutcome = (!candidate.outcome || candidate.outcome.trim().toLowerCase() === 'new') && !candidate.notes;
        const isTempCallId = /[^0-9]/.test(String(candidate.ivr_call_id || '')) || String(candidate.ivr_call_id || '').length >= 10;
        if (hasNoFlow || hasNoDisc || isBareOutcome || isTempCallId) {
          existingRow = candidate;
          adoptedWebhookId = true;
          adoptedExistingIds.add(candidate.id);
          existingMap.set(String(ivrCallId), candidate);
          break;
        }
      }
    }

    if (existingRow) {
      const nextDirection = log.direction || 'outbound';
      const incomingNote = log.notes ? String(log.notes).trim() : null;
      const incomingOutcome = log.noteStatus ? String(log.noteStatus).trim() : null;
      const unchanged =
        !adoptedWebhookId &&
        existingRow.direction === nextDirection &&
        (existingRow.status || '').toLowerCase() === callStatus &&
        Number(existingRow.duration || 0) === answerDuration &&
        (existingRow.recording_url || null) === cleanRecording &&
        (!incomingNote || existingRow.notes === incomingNote) &&
        (!incomingOutcome || existingRow.outcome === incomingOutcome) &&
        (!cols.call_flow_name || !log.callFlowName || existingRow.call_flow_name === log.callFlowName) &&
        (!cols.ivr_duration || Number(existingRow.ivr_duration || 0) === ivrDuration) &&
        (!cols.ring_duration || Number(existingRow.ring_duration || 0) === ringDuration) &&
        (!cols.total_duration || Number(existingRow.total_duration || 0) === totalDuration) &&
        (!cols.disconnected_by || !log.disconnectedBy || existingRow.disconnected_by === log.disconnectedBy) &&
        (!cols.call_tag || !log.callTag || existingRow.call_tag === log.callTag) &&
        (!cols.followup_at || !parsedFollowup || Boolean(existingRow.followup_at)) &&
        (!cols.dialed_agents_json || (existingRow.dialed_agents_json || null) === dialedAgentsJson) &&
        !(log.isClick2Call && existingRow.call_type !== 'Click2Call') &&
        !(existingRow.caller_number || '').startsWith('u') &&
        !(existingRow.customer_number || '').startsWith('u');

      if (unchanged) continue;

      const keepExistingOutboundOwner =
        !assignedUserId &&
        existingRow.direction === 'outbound' &&
        ['Click2Call', 'CTC', 'click_to_call'].includes(String(existingRow.call_type || ''));
      const nextAssignedTo = keepExistingOutboundOwner ? existingRow.assigned_to : assignedUserId;

      pendingUpdates.push(async () => {
        const updateSets = [
          adoptedWebhookId ? 'ivr_call_id = @ivr_call_id' : null,
          'direction = @direction',
          "caller_number = CASE WHEN caller_number LIKE 'u%' THEN ISNULL(@caller_number, caller_number) ELSE COALESCE(NULLIF(caller_number, ''), @caller_number) END",
          "customer_number = CASE WHEN customer_number LIKE 'u%' THEN ISNULL(@customer_number, customer_number) ELSE COALESCE(NULLIF(customer_number, ''), @customer_number) END",
          "duration = CASE WHEN @duration > 0 OR @status IN ('missed', 'managedbyivr') THEN @duration ELSE duration END",
          'status = @status',
          `recording_url = CASE
            WHEN @recording_url IS NOT NULL THEN @recording_url
            WHEN recording_url LIKE '%/' THEN NULL
            ELSE recording_url
          END`,
          "outcome = COALESCE(NULLIF(@outcome, ''), outcome)",
          "notes = COALESCE(NULLIF(@notes, ''), NULLIF(notes, ''))",
          'assigned_to = COALESCE(@assigned_to, assigned_to)',
          'ended_at = COALESCE(ended_at, @ended_at)',
        ].filter(Boolean) as string[];
        const optionalUpdates: Array<{ col: keyof CallsColumnSupport; type: any; value: any; expr: string }> = [
          { col: 'call_type', type: sql.NVarChar, value: log.callType || (nextDirection === 'inbound' ? 'Incoming' : 'Outgoing'), expr: "call_type = COALESCE(NULLIF(@call_type, ''), call_type)" },
          { col: 'ivr_duration', type: sql.Int, value: ivrDuration, expr: 'ivr_duration = CASE WHEN @ivr_duration > 0 THEN @ivr_duration ELSE ivr_duration END' },
          { col: 'ring_duration', type: sql.Int, value: ringDuration, expr: 'ring_duration = CASE WHEN @ring_duration > 0 THEN @ring_duration ELSE ring_duration END' },
          { col: 'total_duration', type: sql.Int, value: totalDuration, expr: 'total_duration = CASE WHEN @total_duration > 0 THEN @total_duration ELSE total_duration END' },
          { col: 'did_number', type: sql.NVarChar, value: log.did || null, expr: 'did_number = ISNULL(@did_number, did_number)' },
          { col: 'dtmf_input', type: sql.NVarChar, value: log.dtmfInput || null, expr: 'dtmf_input = ISNULL(@dtmf_input, dtmf_input)' },
          { col: 'call_flow_name', type: sql.NVarChar, value: log.callFlowName || null, expr: "call_flow_name = COALESCE(NULLIF(@call_flow_name, ''), call_flow_name)" },
          { col: 'disconnected_by', type: sql.NVarChar, value: log.disconnectedBy || null, expr: "disconnected_by = COALESCE(NULLIF(@disconnected_by, ''), disconnected_by)" },
          { col: 'diversion_number', type: sql.NVarChar, value: log.diversionNumber || null, expr: "diversion_number = COALESCE(NULLIF(@diversion_number, ''), diversion_number)" },
          { col: 'call_tag', type: sql.NVarChar, value: log.callTag || null, expr: "call_tag = COALESCE(NULLIF(call_tag, ''), NULLIF(@call_tag, ''))" },
          { col: 'followup_at', type: sql.DateTime2, value: parsedFollowup, expr: 'followup_at = COALESCE(followup_at, @followup_at)' },
          { col: 'transcript', type: sql.NVarChar, value: log.transcript || null, expr: "transcript = COALESCE(NULLIF(@transcript, ''), transcript)" },
          { col: 'dialed_agents_json', type: sql.NVarChar, value: dialedAgentsJson, expr: 'dialed_agents_json = @dialed_agents_json' },
        ];

        const reqDb = pool
          .request()
          .input('id', sql.UniqueIdentifier, existingRow.id)
          .input('ivr_call_id', sql.NVarChar, String(ivrCallId))
          .input('direction', sql.NVarChar, nextDirection)
          .input('caller_number', sql.NVarChar, log.callerNumber || log.agentExtension || null)
          .input('customer_number', sql.NVarChar, log.customerNumber || customerPhone || null)
          .input('duration', sql.Int, answerDuration)
          .input('status', sql.NVarChar, callStatus)
          .input('recording_url', sql.NVarChar, cleanRecording)
          .input('outcome', sql.NVarChar, log.noteStatus || null)
          .input('notes', sql.NVarChar, log.notes || null)
          .input('assigned_to', sql.UniqueIdentifier, nextAssignedTo)
          .input('ended_at', sql.DateTime2, endedAt);

        for (const opt of optionalUpdates) {
          if (cols[opt.col]) {
            updateSets.push(opt.expr);
            reqDb.input(opt.col, opt.type, opt.value);
          }
        }

        await reqDb.query(`UPDATE calls SET ${updateSets.join(', ')} WHERE id = @id`);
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
        followup_at: parsedFollowup,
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
        outcome: insertObj.outcome,
        notes: insertObj.notes,
        call_flow_name: insertObj.call_flow_name,
        ivr_duration: insertObj.ivr_duration,
        ring_duration: insertObj.ring_duration,
        total_duration: insertObj.total_duration,
        disconnected_by: insertObj.disconnected_by,
        call_tag: insertObj.call_tag,
        followup_at: insertObj.followup_at,
        dialed_agents_json: dialedAgentsJson,
      });
    }
  }

  // Execute updates concurrently in small batches of 3 to avoid saturating the SQL pool
  for (let i = 0; i < pendingUpdates.length; i += 3) {
    await Promise.all(pendingUpdates.slice(i, i + 3).map((fn) => fn()));
  }
  const updatedCount = pendingUpdates.length;

  // Execute multi-row batched INSERTs (20 rows per query, 4 concurrent batches) using only available schema columns
  const insertColDefs: Array<{ name: keyof (typeof pendingInserts)[number]; type: any; optionalKey?: keyof CallsColumnSupport }> = [
    { name: 'ivr_call_id', type: sql.NVarChar },
    { name: 'caller_number', type: sql.NVarChar },
    { name: 'customer_number', type: sql.NVarChar },
    { name: 'did_number', type: sql.NVarChar, optionalKey: 'did_number' },
    { name: 'direction', type: sql.NVarChar },
    { name: 'call_type', type: sql.NVarChar, optionalKey: 'call_type' },
    { name: 'status', type: sql.NVarChar },
    { name: 'duration', type: sql.Int },
    { name: 'ivr_duration', type: sql.Int, optionalKey: 'ivr_duration' },
    { name: 'ring_duration', type: sql.Int, optionalKey: 'ring_duration' },
    { name: 'total_duration', type: sql.Int, optionalKey: 'total_duration' },
    { name: 'recording_url', type: sql.NVarChar },
    { name: 'dtmf_input', type: sql.NVarChar, optionalKey: 'dtmf_input' },
    { name: 'call_flow_name', type: sql.NVarChar, optionalKey: 'call_flow_name' },
    { name: 'disconnected_by', type: sql.NVarChar, optionalKey: 'disconnected_by' },
    { name: 'diversion_number', type: sql.NVarChar, optionalKey: 'diversion_number' },
    { name: 'call_tag', type: sql.NVarChar, optionalKey: 'call_tag' },
    { name: 'outcome', type: sql.NVarChar },
    { name: 'notes', type: sql.NVarChar },
    { name: 'followup_at', type: sql.DateTime2, optionalKey: 'followup_at' },
    { name: 'transcript', type: sql.NVarChar, optionalKey: 'transcript' },
    { name: 'dialed_agents_json', type: sql.NVarChar, optionalKey: 'dialed_agents_json' },
    { name: 'lead_id', type: sql.UniqueIdentifier },
    { name: 'customer_id', type: sql.UniqueIdentifier },
    { name: 'assigned_to', type: sql.UniqueIdentifier },
    { name: 'initiated_at', type: sql.DateTime2 },
    { name: 'ended_at', type: sql.DateTime2 },
  ];
  const activeInsertCols = insertColDefs.filter((c) => !c.optionalKey || cols[c.optionalKey]);

  const insertBatches: Array<typeof pendingInserts> = [];
  for (let i = 0; i < pendingInserts.length; i += 10) {
    insertBatches.push(pendingInserts.slice(i, i + 10));
  }
  const colNamesList = activeInsertCols.map((c) => c.name).join(', ');
  for (let b = 0; b < insertBatches.length; b += 4) {
    await Promise.all(
      insertBatches.slice(b, b + 4).map(async (batch) => {
        const reqDb = pool.request();
        const statementsSql: string[] = [];
        batch.forEach((row, idx) => {
          const boundNames: string[] = [];
          for (const col of activeInsertCols) {
            const paramName = `${String(col.name)}_${idx}`;
            reqDb.input(paramName, col.type, (row as any)[col.name]);
            boundNames.push(`@${paramName}`);
          }
          statementsSql.push(`
            IF NOT EXISTS (SELECT 1 FROM calls WHERE ivr_call_id = @ivr_call_id_${idx})
              INSERT INTO calls (${colNamesList}) VALUES (${boundNames.join(', ')});
          `);
        });
        await reqDb.query(statementsSql.join('\n'));
      })
    );
  }
  const insertedCount = pendingInserts.length;

  // Clean up exact-ID duplicates and orphan webhook duplicates inside the synced window
  if (exactDupIdsToDelete.length > 0 || (cols.call_flow_name && portalMap.size > 0)) {
    try {
      const fromMs = new Date(`${fromDate}T00:00:00+05:30`).getTime();
      const toMs = new Date(`${toDate}T23:59:59+05:30`).getTime();
      const orphanIdsToDelete: string[] = [...exactDupIdsToDelete];
      const exactDupSet = new Set(exactDupIdsToDelete);

      if (cols.call_flow_name && portalMap.size > 0) {
        const canonicalRefs: Array<{ id?: string; ivrCallId: string; dir: string; phone10: string; ms: number }> = [];
        for (const l of combinedLogs) {
          const cid = String(l.callId || '').trim();
          const dir = l.direction || 'outbound';
          if (dir === 'inbound' && !portalMap.has(cid)) continue;
          const p10 = last10(dir === 'outbound' ? l.customerNumber || l.callerNumber : l.callerNumber || l.customerNumber);
          const ms = l.startTime && !isNaN(new Date(l.startTime).getTime()) ? new Date(l.startTime).getTime() : 0;
          if (p10.length >= 7 && ms > 0) canonicalRefs.push({ ivrCallId: cid, dir, phone10: p10, ms });
        }
        for (const canon of existingRowsList) {
          if (!canon.id || exactDupSet.has(canon.id)) continue;
          const cid = String(canon.ivr_call_id || '');
          const dir = canon.direction || 'outbound';
          const isCanon = dir === 'inbound' ? portalMap.has(cid) : incomingCallIds.has(cid);
          if (!isCanon) continue;
          const p10 = last10(dir === 'outbound' ? canon.customer_number || canon.caller_number : canon.caller_number || canon.customer_number);
          const ms = canon.initiated_at ? new Date(canon.initiated_at).getTime() : 0;
          if (p10.length >= 7 && ms > 0) canonicalRefs.push({ id: canon.id, ivrCallId: cid, dir, phone10: p10, ms });
        }

        for (const candidate of existingRowsList) {
          if (!candidate.id || exactDupSet.has(candidate.id) || adoptedExistingIds.has(candidate.id)) continue;
          const isInPortal = portalMap.has(String(candidate.ivr_call_id || ''));
          if (candidate.direction === 'inbound' ? isInPortal : incomingCallIds.has(String(candidate.ivr_call_id || ''))) continue;

          // Keep any row that has real user-entered notes or a finalized non-NEW outcome AND both flow & disconnected_by
          const hasUserNotes = Boolean(candidate.notes && String(candidate.notes).trim() !== '');
          const hasFinalOutcome = Boolean(candidate.outcome && String(candidate.outcome).trim() !== '' && String(candidate.outcome).trim().toLowerCase() !== 'new');
          const hasFlowAndDisc = Boolean(candidate.call_flow_name && String(candidate.call_flow_name).trim() !== '' && candidate.disconnected_by && String(candidate.disconnected_by).trim() !== '');
          if (hasUserNotes || (hasFinalOutcome && hasFlowAndDisc)) continue;

          const candMs = candidate.initiated_at ? new Date(candidate.initiated_at).getTime() : 0;
          if (!candMs || candMs < fromMs || candMs > toMs) continue;

          const candPhone10 = last10(
            candidate.direction === 'outbound'
              ? candidate.customer_number || candidate.caller_number
              : candidate.caller_number || candidate.customer_number
          );
          if (candPhone10.length < 7) continue;

          const hasCanonicalSibling = canonicalRefs.some(
            (ref) =>
              (!ref.id || ref.id !== candidate.id) &&
              ref.dir === (candidate.direction || 'outbound') &&
              ref.phone10 === candPhone10 &&
              Math.abs(ref.ms - candMs) <= 300_000
          );

          if (hasCanonicalSibling) {
            orphanIdsToDelete.push(candidate.id);
          }
        }
      }

      const uniqueDeleteIds = Array.from(new Set(orphanIdsToDelete));
      if (uniqueDeleteIds.length > 0) {
        for (let i = 0; i < uniqueDeleteIds.length; i += 25) {
          const chunk = uniqueDeleteIds.slice(i, i + 25);
          const reqDel = pool.request();
          const ph = chunk.map((idVal, idx) => {
            reqDel.input(`oid${idx}`, sql.UniqueIdentifier, idVal);
            return `@oid${idx}`;
          });
          await reqDel.query(`DELETE FROM calls WHERE id IN (${ph.join(', ')})`);
        }
        logger.info('Cleaned duplicate/orphan IVR call rows', { deletedCount: uniqueDeleteIds.length, fromDate, toDate });
      }
    } catch (cleanErr: any) {
      logger.warn('Orphan call cleanup warning', { error: cleanErr?.message });
    }
  }

  if (insertedCount > 0 || updatedCount > 0 || exactDupIdsToDelete.length > 0) {
    await invalidateCallAnalyticsCache();
  }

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
  private cycleCount = 0;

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
      await getCallsColumnSupport();
      const pool = getPool();
      const oldestRes = await pool.request().query<{ oldest: Date | null; unenriched: number }>(
        `SELECT
           MIN(initiated_at) as oldest,
           SUM(CASE WHEN initiated_at >= DATEADD(day, -30, GETUTCDATE()) AND (call_flow_name IS NULL OR disconnected_by IS NULL) THEN 1 ELSE 0 END) as unenriched
         FROM calls`
      );
      const oldest = oldestRes.recordset[0]?.oldest;
      const unenrichedCount = Number(oldestRes.recordset[0]?.unenriched || 0);
      const portalCreds = await ivrPortalSyncService.getCredentials();
      const needsHistoricalSync =
        !oldest ||
        new Date(oldest).getTime() > new Date('2026-10-15T00:00:00Z').getTime() ||
        (portalCreds.configured && unenrichedCount > 0);

      if (needsHistoricalSync) {
        const todayStr = new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().split('T')[0];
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
    this.cycleCount += 1;
    try {
      const istNowMs = Date.now() + 5.5 * 3600 * 1000;
      const todayStr = new Date(istNowMs).toISOString().split('T')[0];
      // Every 5th cycle (~5 min) re-sync last 7 days so late Note Status / Remark edits in IVR Portal propagate cleanly;
      // normal cycles sync the last 4 days (3 days back..today) using fast sliced portal fetches.
      const daysBack = this.cycleCount % 5 === 0 ? 7 : 3;
      const fromStr = new Date(istNowMs - daysBack * 24 * 60 * 60 * 1000).toISOString().split('T')[0];
      const res = await syncIvrCallLogs({ fromDate: fromStr, toDate: todayStr });
      await syncLiveIvrAgentsToCrm(getPool()).catch(() => {});
      if (this.cycleCount % 5 === 1) {
        await syncLiveIvrSettingsToCrm(getPool(), { minIntervalMs: 240_000 }).catch(() => {});
      }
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
