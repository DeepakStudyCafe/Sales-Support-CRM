import { getPool, sql } from '../config/database';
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

const digitsOnly = (v?: string | null): string => String(v || '').replace(/\D/g, '');
const last10 = (v?: string | null): string => {
  const d = digitsOnly(v);
  return d.length >= 10 ? d.slice(-10) : '';
};
const normName = (v?: string | null): string => String(v || '').trim().toLowerCase().replace(/\s+/g, ' ');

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

export async function syncIvrCallLogs(options?: {
  fromDate?: string;
  toDate?: string;
}): Promise<{ syncedCount: number; insertedCount: number; updatedCount: number; totalFetched: number; counts: { cdr: number; ctc: number; dialer: number } }> {
  const pool = getPool();
  const todayStr = new Date().toISOString().split('T')[0];
  const pastWeekStr = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];

  const fromDate = (options?.fromDate || pastWeekStr).trim();
  const toDate = (options?.toDate || todayStr).trim();

  const [callLogs, ctcLogs, dialerLogs, usersRes] = await Promise.all([
    ivrService.getCallLogs({ fromDate, toDate }),
    ivrService.getCTCLogs({ fromDate, toDate }),
    ivrService.getDialerLogs({ fromDate, toDate }),
    pool.request().query<SyncAgentCandidate>(
      'SELECT id, first_name, last_name, phone, ivr_agent_id, ivr_extension FROM users WHERE deleted_at IS NULL AND is_active = 1'
    ),
  ]);

  const users = usersRes.recordset || [];
  const combinedLogs = [...callLogs, ...ctcLogs, ...dialerLogs];
  let insertedCount = 0;
  let updatedCount = 0;

  for (const log of combinedLogs) {
    if (!log.customerNumber && !log.callerNumber) continue;

    const customerPhone = digitsOnly(log.customerNumber || log.callerNumber);
    const callStatus = (log.status || 'completed').toLowerCase();
    const ivrCallId = log.callId || `IVR-${customerPhone}-${log.startTime || Date.now()}`;
    const assignedUserId = resolveCallAgentUserId(log, users);
    const cleanRecording = log.recordingUrl && !/\/$/i.test(log.recordingUrl.trim()) ? log.recordingUrl.trim() : null;

    const existing = await pool
      .request()
      .input('ivr_call_id', sql.NVarChar, ivrCallId)
      .query<{ id: string; direction: string | null; call_type: string | null; assigned_to: string | null }>(
        'SELECT id, direction, call_type, assigned_to FROM calls WHERE ivr_call_id = @ivr_call_id'
      );

    if (existing.recordset.length > 0) {
      const row = existing.recordset[0];
      const keepExistingOutboundOwner =
        !assignedUserId &&
        row.direction === 'outbound' &&
        ['Click2Call', 'CTC', 'click_to_call'].includes(String(row.call_type || ''));
      const nextAssignedTo = keepExistingOutboundOwner ? row.assigned_to : assignedUserId;

      await pool
        .request()
        .input('id', sql.UniqueIdentifier, row.id)
        .input('duration', sql.Int, log.duration || 0)
        .input('status', sql.NVarChar, callStatus)
        .input('recording_url', sql.NVarChar, cleanRecording)
        .input('did_number', sql.NVarChar, log.did || null)
        .input('dtmf_input', sql.NVarChar, log.dtmfInput || null)
        .input('assigned_to', sql.UniqueIdentifier, nextAssignedTo)
        .query(`
          UPDATE calls
          SET duration = CASE WHEN @duration > 0 THEN @duration ELSE duration END,
              status = @status,
              recording_url = CASE
                WHEN @recording_url IS NOT NULL THEN @recording_url
                WHEN recording_url LIKE '%/' THEN NULL
                ELSE recording_url
              END,
              did_number = ISNULL(@did_number, did_number),
              dtmf_input = ISNULL(@dtmf_input, dtmf_input),
              assigned_to = @assigned_to
          WHERE id = @id
        `);
      updatedCount++;
    } else {
      const searchDigits = last10(customerPhone);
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

      const initiatedAt =
        log.startTime && !isNaN(new Date(log.startTime).getTime()) ? new Date(log.startTime) : new Date();

      await pool
        .request()
        .input('ivr_call_id', sql.NVarChar, ivrCallId)
        .input('caller_number', sql.NVarChar, log.callerNumber || log.agentExtension || 'IVR')
        .input('customer_number', sql.NVarChar, log.customerNumber || customerPhone)
        .input('did_number', sql.NVarChar, log.did || null)
        .input('direction', sql.NVarChar, log.direction || 'outbound')
        .input('call_type', sql.NVarChar, log.callType || (log.direction === 'inbound' ? 'Incoming' : 'Outgoing'))
        .input('status', sql.NVarChar, callStatus)
        .input('duration', sql.Int, log.duration || 0)
        .input('recording_url', sql.NVarChar, cleanRecording)
        .input('dtmf_input', sql.NVarChar, log.dtmfInput || null)
        .input('lead_id', sql.UniqueIdentifier, match?.type === 'lead' ? match.id : null)
        .input('customer_id', sql.UniqueIdentifier, match?.type === 'customer' ? match.id : null)
        .input('assigned_to', sql.UniqueIdentifier, assignedUserId)
        .input('initiated_at', sql.DateTime2, initiatedAt)
        .query(`
          INSERT INTO calls (ivr_call_id, caller_number, customer_number, did_number, direction, call_type, status, duration, recording_url, dtmf_input, lead_id, customer_id, assigned_to, initiated_at)
          VALUES (@ivr_call_id, @caller_number, @customer_number, @did_number, @direction, @call_type, @status, @duration, @recording_url, @dtmf_input, @lead_id, @customer_id, @assigned_to, @initiated_at)
        `);
      insertedCount++;
    }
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

  start(intervalMs = 3 * 60 * 1000): void {
    if (this.timer) return;
    logger.info(`🔄 Background IVR sync engine started (every ${Math.round(intervalMs / 1000)}s)`);
    setTimeout(() => {
      void this.runCycle();
    }, 15000);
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

  async runCycle(): Promise<void> {
    if (this.isRunning) return;
    this.isRunning = true;
    try {
      const todayStr = new Date().toISOString().split('T')[0];
      const yesterdayStr = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString().split('T')[0];
      const res = await syncIvrCallLogs({ fromDate: yesterdayStr, toDate: todayStr });
      if (res.insertedCount > 0) {
        logger.info('Background IVR sync stored new calls', res);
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
