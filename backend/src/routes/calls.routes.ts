import { Router, Request, Response } from 'express';
import crypto from 'crypto';
import { ivrService } from '../integrations/ivr.service';
import { getPool, sql } from '../config/database';
import { getCallsColumnSupport, CallsColumnSupport } from '../config/ivrSchema';
import { sendSuccess, sendError, sendPaginated } from '../utils/response';
import { requirePermission } from '../middleware/permission.middleware';
import { getPaginationParams } from '../utils/pagination';
import { notificationService } from '../services/notification.service';
import { emitToRole, emitToUser } from '../events/socket.server';
import { parseDateFrom, parseDateTo } from '../utils/date';
import { logger } from '../utils/logger';
import { env } from '../config/environment';
import { syncIvrCallLogs, resolveCallAgentUserId, resolveDialedAgents, SyncAgentCandidate, DialedAgentStatus, IvrProviderAgent } from '../jobs/ivrSync.job';
import { getCallAnalyticsCached, invalidateCallAnalyticsCache } from '../utils/callAnalyticsCache';
import {
  canonicalizeAgentCandidate,
  extractAgentNamesFromToken,
  isDurationGarbageToken,
  normalizeAgentWhitespace,
} from '../utils/agentDirectory';
import { z } from 'zod';

const router = Router();

const isUuid = (val?: string | null): boolean => !!val && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val);

// In-flight Click-to-Call lock & short-lived idempotency cache (prevents double-click / concurrent races)
const inFlightCallLocks = new Set<string>();
const idempotencyCallCache = new Map<string, { expiresAt: number; callId: string; status: number; body: any }>();

// Processed webhook event fingerprint cache for replay & duplicate protection (15-min TTL)
const processedWebhookEvents = new Map<string, number>();
const WEBHOOK_DEDUP_TTL_MS = 15 * 60 * 1000;
const WEBHOOK_REPLAY_WINDOW_MS = 5 * 60 * 1000;

// Short-lived cache (30s) for /calls/filter-options and (60s) for merged agent directory
const filterOptionsCache = new Map<string, { expiresAt: number; payload: any }>();
let agentDirectoryCache: { expiresAt: number; directory: MergedAgentDirectory } | null = null;

interface AgentDirectoryEntry {
  name: string;
  ext?: string;
  phone?: string;
  userId?: string;
  agentId?: string;
  email?: string;
  didNumber?: string;
  isOnline?: boolean;
}

interface MergedAgentDirectory {
  list: AgentDirectoryEntry[];
  byUserId: Map<string, AgentDirectoryEntry>;
  byExt: Map<string, AgentDirectoryEntry>;
  byPhone10: Map<string, AgentDirectoryEntry>;
}

const getLast10Digits = (val?: string | null): string => {
  const digits = String(val || '').replace(/\D/g, '');
  return digits.length >= 10 ? digits.slice(-10) : digits;
};

/**
 * Load unified IVR agent lookup directory across live IVR provider agents, `ivr_provider_agents`, and CRM `users`.
 */
async function getMergedAgentDirectory(pool: ReturnType<typeof getPool>): Promise<MergedAgentDirectory> {
  if (agentDirectoryCache && agentDirectoryCache.expiresAt > Date.now()) {
    return agentDirectoryCache.directory;
  }

  const [usersRes, providerRowsRes, liveProviderAgents] = await Promise.all([
    pool.request().query<{
      id: string;
      first_name: string | null;
      last_name: string | null;
      email: string | null;
      phone: string | null;
      ivr_extension: string | null;
      ivr_agent_id: string | null;
      is_active: boolean;
    }>('SELECT id, first_name, last_name, email, phone, ivr_extension, ivr_agent_id, is_active FROM users WHERE deleted_at IS NULL'),
    pool.request().query<any>(`
      IF OBJECT_ID('ivr_provider_agents', 'U') IS NOT NULL
        SELECT agent_id, ext_no, name, phone, email, did_number, user_id, is_online FROM ivr_provider_agents
      ELSE
        SELECT TOP 0 CAST(NULL AS NVARCHAR(50)) AS agent_id
    `).catch(() => ({ recordset: [] as any[] })),
    ivrService.getAgents().catch(() => [] as IvrProviderAgent[]),
  ]);

  const byUserId = new Map<string, AgentDirectoryEntry>();
  const byExt = new Map<string, AgentDirectoryEntry>();
  const byPhone10 = new Map<string, AgentDirectoryEntry>();
  const listMap = new Map<string, AgentDirectoryEntry>();

  const registerIvrAgent = (entry: AgentDirectoryEntry) => {
    const cleanName = normalizeAgentWhitespace(entry.name);
    if (!cleanName) return;
    const ext = entry.ext ? String(entry.ext).trim() : '';
    const p10 = getLast10Digits(entry.phone);
    const dedupKey = ext || p10 || entry.agentId || cleanName.toLowerCase();
    const prev = listMap.get(dedupKey);
    const merged: AgentDirectoryEntry = { ...prev, ...entry, name: cleanName, userId: entry.userId || prev?.userId };
    listMap.set(dedupKey, merged);
    if (ext) byExt.set(ext, merged);
    if (p10.length >= 7) byPhone10.set(p10, merged);
    if (merged.userId) byUserId.set(merged.userId, merged);
  };

  // Use live IVR API agents as the single source of truth; fall back to DB-synced ivr_provider_agents only if API returns empty
  if (liveProviderAgents.length > 0) {
    for (const pa of liveProviderAgents) {
      const name = normalizeAgentWhitespace(pa.name);
      if (!name) continue;
      registerIvrAgent({
        name,
        ext: String(pa.ext_no ?? '').trim() || undefined,
        phone: String(pa.phone ?? '').trim() || undefined,
        agentId: pa.agent_id ? String(pa.agent_id) : undefined,
        didNumber: (pa as any).did_num || undefined,
        isOnline: true,
      });
    }
    // Preserve linked user_id / email metadata from ivr_provider_agents for matched IVR agents
    for (const r of providerRowsRes.recordset || []) {
      const ext = r.ext_no ? String(r.ext_no).trim() : '';
      const p10 = getLast10Digits(r.phone);
      const existing = (ext ? byExt.get(ext) : undefined) || (p10 ? byPhone10.get(p10) : undefined);
      if (existing) {
        if (!existing.userId && r.user_id) existing.userId = r.user_id;
        if (!existing.email && r.email) existing.email = r.email;
        if (!existing.didNumber && r.did_number) existing.didNumber = r.did_number;
        if (existing.userId) byUserId.set(existing.userId, existing);
      }
    }
  } else {
    for (const r of providerRowsRes.recordset || []) {
      if (!r.name) continue;
      registerIvrAgent({
        name: normalizeAgentWhitespace(r.name),
        ext: r.ext_no ? String(r.ext_no).trim() : undefined,
        phone: r.phone ? String(r.phone).trim() : undefined,
        agentId: r.agent_id ? String(r.agent_id).trim() : undefined,
        email: r.email || undefined,
        didNumber: r.did_number || undefined,
        userId: r.user_id || undefined,
        isOnline: Boolean(r.is_online),
      });
    }
  }

  const ivrList = Array.from(listMap.values());

  // Link CRM users onto their canonical IVR agent entry (never introduce duplicate CRM spellings into list)
  for (const u of usersRes.recordset || []) {
    const fullName = normalizeAgentWhitespace(`${u.first_name || ''} ${u.last_name || ''}`);
    const matchedIvr = canonicalizeAgentCandidate(
      { name: fullName, ext: u.ivr_extension, phone: u.phone },
      ivrList
    );
    if (matchedIvr) {
      if (!matchedIvr.userId) matchedIvr.userId = u.id;
      if (!matchedIvr.email && u.email) matchedIvr.email = u.email;
      byUserId.set(u.id, matchedIvr);
    }
  }

  const list = Array.from(listMap.values());
  list.sort((a, b) => a.name.localeCompare(b.name));
  const directory = { list, byUserId, byExt, byPhone10 };
  agentDirectoryCache = { expiresAt: Date.now() + 60000, directory };
  return directory;
}

export function invalidateAgentDirectoryCaches(): void {
  agentDirectoryCache = null;
  filterOptionsCache.clear();
  invalidateCallAnalyticsCache();
}

/** Resolve dialed_agents and primary agent_name reliably even when optional columns are absent on DB. */
function resolveRowAgentInfo(row: any, directory: MergedAgentDirectory): {
  dialedAgents: DialedAgentStatus[];
  agentName: string | null;
  agentExtension: string | null;
} {
  let dialedAgents: DialedAgentStatus[] = [];
  if (row.dialed_agents_json) {
    try {
      const parsed = JSON.parse(row.dialed_agents_json);
      if (Array.isArray(parsed)) {
        const dedup = new Map<string, DialedAgentStatus>();
        for (const item of parsed) {
          const cleanTokens = extractAgentNamesFromToken(String(item?.name || ''));
          const subNames = cleanTokens.length > 0 ? cleanTokens : [{ name: String(item?.name || ''), transferredAway: false }];
          for (const sub of subNames) {
            if (isDurationGarbageToken(sub.name) && !item?.ext && !item?.phone) continue;
            const matched = canonicalizeAgentCandidate(
              { name: sub.name, ext: item?.ext, phone: item?.phone },
              directory.list
            );
            const displayName = matched?.name || normalizeAgentWhitespace(sub.name);
            if (!displayName) continue;
            const key = matched
              ? matched.ext || getLast10Digits(matched.phone) || matched.name.toLowerCase()
              : getLast10Digits(displayName) || displayName.toLowerCase();
            const ansFlag = Boolean(item?.answered) && !sub.transferredAway;
            const prev = dedup.get(key);
            if (prev) {
              if (ansFlag) prev.answered = true;
            } else {
              dedup.set(key, {
                name: displayName,
                ext: matched?.ext || item?.ext,
                phone: matched?.phone || item?.phone,
                answered: ansFlag,
                ...(item?.isClick2Call
                  ? { isClick2Call: true, customerAnswered: item?.customerAnswered }
                  : {}),
              });
            }
          }
        }
        dialedAgents = Array.from(dedup.values());
      }
    } catch {}
  }

  const rawStatus = String(row.status || '').toLowerCase();
  const isAns = ['answered', 'completed'].includes(rawStatus);

  if (dialedAgents.length === 0) {
    const extCandidate = String(row.agent_extension || (row.direction === 'outbound' ? row.caller_number : '') || '').trim();
    const cleanExt = extCandidate.replace(/^u/i, '');
    const p10Candidate = getLast10Digits(row.direction === 'outbound' ? row.caller_number : '');
    const dirMatch =
      (cleanExt ? directory.byExt.get(cleanExt) : undefined) ||
      (p10Candidate.length >= 7 ? directory.byPhone10.get(p10Candidate) : undefined) ||
      (row.assigned_to ? directory.byUserId.get(String(row.assigned_to)) : undefined);

    if (dirMatch?.name) {
      dialedAgents = [{ name: dirMatch.name, ext: dirMatch.ext || cleanExt || undefined, phone: dirMatch.phone, answered: isAns }];
    } else if (row.agent_name) {
      dialedAgents = [{ name: String(row.agent_name).trim(), ext: row.agent_extension || undefined, answered: isAns }];
    }
  }

  const answeredNames = dialedAgents.filter((a) => a.answered).map((a) => a.name).filter(Boolean);
  const allNames = dialedAgents.map((a) => a.name).filter(Boolean);
  const agentName = answeredNames.length > 0
    ? answeredNames.join(', ')
    : allNames.length > 0
      ? allNames.join(', ')
      : (row.agent_name || null);
  const agentExtension = dialedAgents.find((a) => a.ext)?.ext || row.agent_extension || null;

  return { dialedAgents, agentName, agentExtension };
}

export function clearCallSafetyCachesForTest(): void {
  inFlightCallLocks.clear();
  idempotencyCallCache.clear();
  processedWebhookEvents.clear();
}

export function sanitizePhoneDigits(phone?: string | null): string {
  const digits = String(phone || '').replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) return digits.slice(2);
  if (digits.length === 11 && digits.startsWith('0')) return digits.slice(1);
  return digits;
}

export function parseAllowedNumbersList(raw?: string | null): string[] {
  return String(raw || '')
    .split(/[,\s;]+/)
    .map((s) => sanitizePhoneDigits(s))
    .map((d) => (d.length >= 10 ? d.slice(-10) : d))
    .filter((d) => d.length >= 10);
}

export function isDestinationAllowedByConfig(
  customerPhone: string,
  config: { controlledMode: boolean; allowedNumbersRaw?: string | null }
): { allowed: boolean; reason?: string } {
  const clean10 = getLast10(customerPhone);
  const allowedList = parseAllowedNumbersList(config.allowedNumbersRaw);

  if (config.controlledMode || allowedList.length > 0) {
    if (allowedList.length === 0) {
      return {
        allowed: false,
        reason: 'Controlled calling mode is active, but no destination numbers are configured in IVR_ALLOWED_NUMBERS.',
      };
    }
    if (!clean10 || !allowedList.includes(clean10)) {
      return {
        allowed: false,
        reason: 'Destination number is not in the approved Click-to-Call allowlist.',
      };
    }
  }
  return { allowed: true };
}

const clickToCallSchema = z.object({
  customerPhone: z
    .string()
    .trim()
    .refine((v) => {
      const d = sanitizePhoneDigits(v);
      return d.length >= 10 && d.length <= 15;
    }, 'Valid customer phone number (10-15 digits) is required'),
  agentExtension: z.string().trim().optional(),
  did: z.string().trim().optional(),
  leadId: z.string().uuid().optional(),
  customerId: z.string().uuid().optional(),
  ticketId: z.string().uuid().optional(),
  notes: z.string().optional(),
  idempotencyKey: z.string().min(4).max(128).optional(),
  dryRun: z.boolean().optional(),
});

const dispositionValues = [
  'Interested',
  'Not Interested',
  'No Answer',
  'Busy',
  'Call Back Required',
  'Follow-up Required',
  'Converted',
  'Wrong Number',
  'Voicemail',
] as const;

const dispositionSchema = z
  .object({
    disposition: z.enum(dispositionValues).optional(),
    outcome: z.enum(dispositionValues).optional(),
    notes: z.string().optional(),
    followUpRequired: z.boolean().optional(),
    followUpDatetime: z.string().optional(),
    followUpDate: z.string().optional(),
    followUpAssignedTo: z.string().uuid().optional(),
  })
  .refine((d) => Boolean(d.disposition || d.outcome), {
    message: 'Call disposition or outcome is required',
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

// Current authenticated agent's exact mapped IVR agent ID, extension & DID (read-only, no silent fallback)
router.get('/my-agent-config', async (req: Request, res: Response) => {
  if (!req.user) { sendError(res, 'Not authenticated', 401); return; }
  const pool = getPool();
  const [agentRes, userRes] = await Promise.all([
    pool.request().input('user_id', sql.UniqueIdentifier, req.user.userId).query<{
      agent_id: string | null; extension: string | null; did_number: string | null; is_active: boolean;
    }>('SELECT agent_id, extension, did_number, is_active FROM ivr_agents WHERE user_id = @user_id'),
    pool.request().input('user_id', sql.UniqueIdentifier, req.user.userId).query<{
      ivr_agent_id: string | null; ivr_extension: string | null; phone: string | null;
    }>('SELECT ivr_agent_id, ivr_extension, phone FROM users WHERE id = @user_id AND deleted_at IS NULL'),
  ]);
  const ag = agentRes.recordset[0];
  const u = userRes.recordset[0];
  sendSuccess(res, {
    ivrAgentId: ag?.agent_id || u?.ivr_agent_id || null,
    ivrExtension: ag?.extension || u?.ivr_extension || null,
    didNumber: ag?.did_number || null,
    isActive: ag?.is_active ?? false,
  });
});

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
  if (last10.length < 10) {
    sendError(res, 'Valid 10-digit destination phone number is required.', 400);
    return;
  }

  // Idempotency key deduplication
  const rawIdemKey = String(req.headers['idempotency-key'] || parsed.data.idempotencyKey || '').trim();
  const idemCacheKey = rawIdemKey ? `${req.user.userId}:${rawIdemKey}` : '';
  if (idemCacheKey) {
    const cached = idempotencyCallCache.get(idemCacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      res.status(cached.status).json(cached.body);
      return;
    }
  }

  // 0. Enforce configurable destination allowlist (controlled testing / restricted calling)
  let controlledMode = env.IVR_CONTROLLED_MODE || process.env.IVR_CONTROLLED_MODE === 'true';
  let allowedNumbersRaw = process.env.IVR_ALLOWED_NUMBERS ?? env.IVR_ALLOWED_NUMBERS ?? '';
  try {
    const allowSett = await pool.request().query<{ key: string; value: string }>(`
      SELECT [key], [value] FROM settings WHERE [key] IN ('ivr_controlled_mode', 'ivr_allowed_numbers')
    `);
    for (const row of allowSett.recordset) {
      if (row.key === 'ivr_controlled_mode' && row.value === 'true') controlledMode = true;
      if (row.key === 'ivr_allowed_numbers' && row.value?.trim()) {
        allowedNumbersRaw = allowedNumbersRaw ? `${allowedNumbersRaw},${row.value}` : row.value;
      }
    }
  } catch {}

  const allowCheck = isDestinationAllowedByConfig(parsed.data.customerPhone, { controlledMode, allowedNumbersRaw });
  if (!allowCheck.allowed) {
    sendError(res, allowCheck.reason || 'Destination number not allowed', 403);
    return;
  }

  // Check caller blocklist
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

  // 1. Validate mapped agent ownership & extension (never fall back to mobile phone or '101')
  const agentResult = await pool
    .request()
    .input('user_id', sql.UniqueIdentifier, req.user.userId)
    .query<{ agent_id: string | null; extension: string | null; did_number: string | null; is_active: boolean }>(`
      SELECT agent_id, extension, did_number, is_active FROM ivr_agents WHERE user_id = @user_id
    `);

  const agent = agentResult.recordset[0];
  if (agent && agent.is_active === false) {
    sendError(res, 'Your IVR agent profile is inactive. Activate your agent status before placing calls.', 403);
    return;
  }

  const userRes = await pool
    .request()
    .input('user_id', sql.UniqueIdentifier, req.user.userId)
    .query<{ ivr_extension: string | null; ivr_agent_id: string | null; first_name: string; last_name: string }>(
      'SELECT ivr_extension, ivr_agent_id, first_name, last_name FROM users WHERE id = @user_id AND deleted_at IS NULL'
    );
  const userRow = userRes.recordset[0];
  const agentName = userRow ? `${userRow.first_name || ''} ${userRow.last_name || ''}`.trim() : '';
  const mappedExtension = (agent?.extension || userRow?.ivr_extension || '').trim();
  const requestedExtension = parsed.data.agentExtension?.trim() || '';
  const isAdmin = ['Super Admin', 'Admin'].includes(req.user.roleName);

  if (requestedExtension && !isAdmin && mappedExtension && requestedExtension !== mappedExtension) {
    sendError(res, 'Forbidden: You can only initiate calls from your own assigned IVR extension.', 403);
    return;
  }

  const agentExtension = requestedExtension || mappedExtension;
  if (!agentExtension || !/^\d{3,12}$/.test(agentExtension)) {
    sendError(res, 'Valid IVR extension is not assigned to your user account. Map an IVR agent extension before placing calls.', 400);
    return;
  }

  // 2. Resolve and validate DID number (no silent hardcoded fallback)
  let did = parsed.data.did?.trim() || '';
  if (!did || did === 'DEFAULT_DID') {
    did = agent?.did_number?.trim() || '';
    if (!did) {
      try {
        const settRes = await pool.request().query<{ value: string }>(`
          SELECT value FROM settings WHERE [key] = 'ivr_did_number'
        `);
        if (settRes.recordset[0]?.value) {
          did = settRes.recordset[0].value.trim();
        }
      } catch {}
    }
    if (!did) {
      try {
        const didRes = await pool.request().query<{ did_number: string }>(`
          SELECT TOP 1 did_number FROM ivr_dids WHERE is_active = 1 ORDER BY created_at ASC
        `);
        if (didRes.recordset[0]?.did_number) {
          did = didRes.recordset[0].did_number.trim();
        }
      } catch {}
    }
    if (!did && process.env.IVR_DID_NUMBER?.trim()) {
      did = process.env.IVR_DID_NUMBER.trim();
    }
  }
  if (!did || did === '01140005000' || !/^\+?\d{8,15}$/.test(did)) {
    sendError(res, 'Valid DID number is not configured for this agent or system.', 400);
    return;
  }

  // 2b. Atomic in-flight & short-window duplicate-call protection
  const lockKey = `${req.user.userId}:${last10}`;
  if (inFlightCallLocks.has(lockKey)) {
    sendError(res, 'A call to this destination number is already in progress. Duplicate call blocked.', 409);
    return;
  }
  inFlightCallLocks.add(lockKey);

  try {
    const activeDupRes = await pool
      .request()
      .input('assigned_to', sql.UniqueIdentifier, req.user.userId)
      .input('last10', sql.NVarChar, `%${last10}`)
      .query<{ id: string }>(`
        SELECT TOP 1 id FROM calls
        WHERE assigned_to = @assigned_to
          AND customer_number LIKE @last10
          AND status IN ('initiated', 'ringing', 'in-progress')
          AND initiated_at >= DATEADD(second, -30, GETUTCDATE())
      `);
    if (activeDupRes.recordset[0]) {
      sendError(res, 'Duplicate call blocked: an active or recent call to this destination was already initiated within 30 seconds.', 409);
      return;
    }

    // Optional dry-run / safe test mode (never triggers real provider HTTP request)
    const allowDryRun =
      process.env.NODE_ENV === 'test' ||
      process.env.IVR_ALLOW_DRY_RUN === 'true';
    const isDryRun = Boolean(parsed.data.dryRun) && allowDryRun;
    if (parsed.data.dryRun && !allowDryRun) {
      sendError(res, 'Dry-run mode is disabled in this environment.', 400);
      return;
    }

    // 3. Create call record (schema-adaptive for optional columns)
    const cols = await getCallsColumnSupport();
    const c2cCols = ['caller_number', 'customer_number', 'direction', 'assigned_to', 'lead_id', 'customer_id', 'ticket_id', 'status', 'notes', 'initiated_at'];
    const c2cReq = pool
      .request()
      .input('caller_number', sql.NVarChar, agentExtension)
      .input('customer_number', sql.NVarChar, parsed.data.customerPhone)
      .input('direction', sql.NVarChar, 'outbound')
      .input('assigned_to', sql.UniqueIdentifier, req.user.userId)
      .input('lead_id', sql.UniqueIdentifier, parsed.data.leadId ?? null)
      .input('customer_id', sql.UniqueIdentifier, parsed.data.customerId ?? null)
      .input('ticket_id', sql.UniqueIdentifier, parsed.data.ticketId ?? null)
      .input('status', sql.NVarChar, 'initiated')
      .input('notes', sql.NVarChar, parsed.data.notes ?? (isDryRun ? 'Dry-run verification call (no provider request sent)' : null))
      .input('initiated_at', sql.DateTime2, new Date());
    if (cols.did_number) {
      c2cCols.push('did_number');
      c2cReq.input('did_number', sql.NVarChar, did);
    }
    if (cols.call_type) {
      c2cCols.push('call_type');
      c2cReq.input('call_type', sql.NVarChar, isDryRun ? 'Click2Call-DryRun' : 'Click2Call');
    }

    const callResult = await c2cReq.query<{ id: string }>(`
        INSERT INTO calls (${c2cCols.join(', ')})
        OUTPUT INSERTED.id
        VALUES (${c2cCols.map((c) => `@${c}`).join(', ')})
      `);

    const callId = callResult.recordset[0].id;

    // Broadcast live initiating call
    broadcastCallEvent(
      {
        id: callId,
        direction: 'outbound',
        call_type: isDryRun ? 'Click2Call-DryRun' : 'Click2Call',
        did_number: did,
        caller_number: agentExtension,
        customer_number: parsed.data.customerPhone,
        agent_name: agentName,
        status: 'initiated',
        initiated_at: new Date().toISOString(),
      },
      req.user.userId
    );

    // 4. Initiate IVR Solutions call (or return simulated success cleanly in dry-run test mode)
    const ivrResult = isDryRun
      ? {
          success: true,
          callId: `dryrun_${callId.slice(0, 8)}`,
          message: 'Dry-run Click-to-Call validated cleanly (no real provider call placed)',
        }
      : await ivrService.initiateClickToCall({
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

    const successBody = {
      success: true,
      message: ivrResult.message || 'Call initiated successfully via IVR Solutions bridge',
      data: { callId, ivrCallId: ivrResult.callId, did, agentExtension, dryRun: isDryRun, message: ivrResult.message },
    };
    if (idemCacheKey) {
      idempotencyCallCache.set(idemCacheKey, { expiresAt: Date.now() + 60_000, callId, status: 200, body: successBody });
    }
    res.status(200).json(successBody);
  } finally {
    inFlightCallLocks.delete(lockKey);
  }
});

// Add call disposition
router.post('/:callId/disposition', requirePermission('calling', 'click-to-call', 'create'), async (req: Request, res: Response) => {
  if (!req.user) { sendError(res, 'Not authenticated', 401); return; }
  if (!isUuid(req.params.callId)) { sendError(res, 'Invalid call ID', 400); return; }
  const parsed = dispositionSchema.safeParse(req.body);
  if (!parsed.success) {
    sendError(res, 'Validation failed', 400, parsed.error.flatten().fieldErrors as Record<string, string[]>);
    return;
  }

  const resolvedDisposition = (parsed.data.disposition || parsed.data.outcome)!;
  const resolvedFollowUpAt = parsed.data.followUpDatetime || parsed.data.followUpDate;
  const pool = getPool();

  await pool
    .request()
    .input('call_id', sql.UniqueIdentifier, req.params.callId)
    .input('disposition', sql.NVarChar, resolvedDisposition)
    .input('notes', sql.NVarChar, parsed.data.notes ?? null)
    .input('follow_up_required', sql.Bit, parsed.data.followUpRequired ? 1 : 0)
    .input('follow_up_datetime', sql.DateTime2, resolvedFollowUpAt ? new Date(resolvedFollowUpAt) : null)
    .input('follow_up_assigned_to', sql.UniqueIdentifier, parsed.data.followUpAssignedTo ?? null)
    .input('created_by', sql.UniqueIdentifier, req.user.userId)
    .query(`
      INSERT INTO call_dispositions (call_id, disposition, notes, follow_up_required, follow_up_datetime, follow_up_assigned_to, created_by)
      VALUES (@call_id, @disposition, @notes, @follow_up_required, @follow_up_datetime, @follow_up_assigned_to, @created_by)
    `);

  await pool
    .request()
    .input('id', sql.UniqueIdentifier, req.params.callId)
    .input('outcome', sql.NVarChar, resolvedDisposition)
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
        noteStatus: resolvedDisposition,
        notes: parsed.data.notes || resolvedDisposition,
      });
    }
  } catch {}

  // Auto-create follow-up if required
  if (parsed.data.followUpRequired && resolvedFollowUpAt) {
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
      .input('description', sql.NVarChar, `Auto-created from call disposition: ${resolvedDisposition}${parsed.data.notes ? ' — ' + parsed.data.notes : ''}`)
      .input('scheduled_at', sql.DateTime2, new Date(resolvedFollowUpAt))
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
        body: `Follow-up call scheduled for ${new Date(resolvedFollowUpAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}`,
        data: { entityType: 'followup', action: 'created' },
      });
    } catch {}
  }

  await invalidateCallAnalyticsCache();
  sendSuccess(res, null, 'Disposition saved successfully');
});

// Update call note/disposition inline from call logs
router.patch('/:callId/note', requirePermission('calling', 'history', 'view'), async (req: Request, res: Response) => {
  if (!req.user) { sendError(res, 'Not authenticated', 401); return; }
  if (!isUuid(req.params.callId)) { sendError(res, 'Invalid call ID', 400); return; }
  const { outcome, notes, callTag, call_tag, followupAt, followup_at } = req.body;
  const resolvedTag = callTag !== undefined ? callTag : call_tag;
  const resolvedFollowup = followupAt !== undefined ? followupAt : followup_at;
  const pool = getPool();

  try {
    const cols = await getCallsColumnSupport();
    const sets: string[] = [];
    const reqDb = pool.request().input('id', sql.UniqueIdentifier, req.params.callId);
    if (outcome !== undefined) { sets.push('outcome = @outcome'); reqDb.input('outcome', sql.NVarChar, outcome); }
    if (notes !== undefined) { sets.push('notes = @notes'); reqDb.input('notes', sql.NVarChar, notes); }
    if (resolvedTag !== undefined && cols.call_tag) { sets.push('call_tag = @call_tag'); reqDb.input('call_tag', sql.NVarChar, resolvedTag); }
    if (resolvedFollowup !== undefined && cols.followup_at) {
      const parsedDt = resolvedFollowup ? new Date(String(resolvedFollowup)) : null;
      sets.push('followup_at = @followup_at');
      reqDb.input('followup_at', sql.DateTime2, parsedDt && !isNaN(parsedDt.getTime()) ? parsedDt : null);
    }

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

    await invalidateCallAnalyticsCache();
    sendSuccess(res, null, 'Call note updated');
  } catch (err: any) {
    sendError(res, err.message, 500);
  }
});

// Update / save call transcript text
router.patch('/:callId/transcript', requirePermission('calling', 'history', 'view'), async (req: Request, res: Response) => {
  if (!req.user) { sendError(res, 'Not authenticated', 401); return; }
  if (!isUuid(req.params.callId)) { sendError(res, 'Invalid call ID', 400); return; }
  const transcript = typeof req.body?.transcript === 'string' ? req.body.transcript.trim() : '';
  const pool = getPool();

  try {
    const cols = await getCallsColumnSupport();
    if (cols.transcript) {
      await pool
        .request()
        .input('id', sql.UniqueIdentifier, req.params.callId)
        .input('transcript', sql.NVarChar, transcript || null)
        .query('UPDATE calls SET transcript = @transcript WHERE id = @id');
    }

    sendSuccess(res, { transcript }, 'Call transcript updated');
  } catch (err: any) {
    sendError(res, err.message, 500);
  }
});

// Generate / store structured call analysis
router.post('/:callId/analyze', requirePermission('calling', 'history', 'view'), async (req: Request, res: Response) => {
  if (!isUuid(req.params.callId)) { sendError(res, 'Invalid call ID', 400); return; }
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

    const cols = await getCallsColumnSupport();
    if (cols.analysis_json) {
      await pool
        .request()
        .input('id', sql.UniqueIdentifier, req.params.callId)
        .input('analysis_json', sql.NVarChar, JSON.stringify(analysis))
        .query('UPDATE calls SET analysis_json = @analysis_json WHERE id = @id');
    }

    sendSuccess(res, analysis, 'Call analysis generated');
  } catch (err: any) {
    sendError(res, err.message, 500);
  }
});

// Read-only Flow Details & Step Timeline for an individual call (Eye icon on Call Logs)
router.get('/:callId/flow-details', requirePermission('calling', 'history', 'view'), async (req: Request, res: Response) => {
  if (!req.user) { sendError(res, 'Not authenticated', 401); return; }
  if (!isUuid(req.params.callId)) { sendError(res, 'Invalid call ID', 400); return; }
  const pool = getPool();

  try {
    const callRes = await pool
      .request()
      .input('id', sql.UniqueIdentifier, req.params.callId)
      .query<any>(`
        SELECT c.*,
          NULLIF(LTRIM(RTRIM(CONCAT(u.first_name, ' ', ISNULL(u.last_name, '')))), '') as agent_name,
          u.ivr_extension as agent_extension
        FROM calls c
        LEFT JOIN users u ON c.assigned_to = u.id
        WHERE c.id = @id
      `);

    const call = callRes.recordset[0];
    if (!call) {
      sendError(res, 'Call record not found', 404);
      return;
    }

    const directory = await getMergedAgentDirectory(pool);
    const { dialedAgents, agentName } = resolveRowAgentInfo(call, directory);

    const steps: Array<{ step: string; timestamp: string | null; detail?: string }> = [];
    const initTs = call.initiated_at ? new Date(call.initiated_at).toISOString() : null;
    if (call.did_number) {
      steps.push({ step: `Received on DID ${call.did_number}`, timestamp: initTs });
    }
    if (call.call_flow_name) {
      steps.push({
        step: `Entered Flow: ${call.call_flow_name}`,
        timestamp: initTs,
        detail: call.dtmf_input ? `DTMF Input: ${call.dtmf_input}` : undefined,
      });
    }
    if (dialedAgents.length > 0) {
      steps.push({
        step: `Dialed Agents: ${dialedAgents.map((a) => `${a.name}${a.answered ? ' (Answered)' : ' (Missed)'}`).join(', ')}`,
        timestamp: call.answered_at ? new Date(call.answered_at).toISOString() : initTs,
      });
    } else if (call.direction === 'inbound') {
      steps.push({ step: 'Managed by IVR Flow', timestamp: initTs });
    }
    if (call.ended_at || call.disconnected_by) {
      steps.push({
        step: call.disconnected_by ? `Disconnected by ${call.disconnected_by}` : `Call ${call.status || 'ended'}`,
        timestamp: call.ended_at ? new Date(call.ended_at).toISOString() : initTs,
      });
    }

    sendSuccess(res, {
      id: call.id,
      ivr_call_id: call.ivr_call_id,
      did_number: call.did_number,
      call_flow_name: call.call_flow_name,
      dtmf_input: call.dtmf_input,
      diversion_number: call.diversion_number,
      disconnected_by: call.disconnected_by,
      agent_name: agentName,
      dialed_agents: dialedAgents,
      steps,
    });
  } catch (err: any) {
    sendError(res, err.message, 500);
  }
});

// Distinct dropdown filter options for Call Logs filters (real DB values only, 30s cache)
router.get('/filter-options', requirePermission('calling', 'history', 'view'), async (req: Request, res: Response) => {
  const cols = await getCallsColumnSupport();
  const pool = getPool();
  const isAdmin = req.user ? ['Super Admin', 'Admin'].includes(req.user.roleName) : true;
  const cacheKey = `${isAdmin ? 'admin' : req.user?.userId || 'anon'}:${req.query.direction || 'all'}:${req.query.missedOnly === 'true' ? 'missed' : 'any'}`;
  const cached = filterOptionsCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    sendSuccess(res, cached.payload);
    return;
  }

  const scopeWhere: string[] = [];
  if (!isAdmin && req.user) {
    if (cols.dialed_agents_json) {
      scopeWhere.push("(c.assigned_to = @user_id OR EXISTS (SELECT 1 FROM users u_me WHERE u_me.id = @user_id AND ((u_me.ivr_extension IS NOT NULL AND (c.caller_number = u_me.ivr_extension OR c.dialed_agents_json LIKE '%' + u_me.ivr_extension + '%')) OR (u_me.first_name IS NOT NULL AND c.dialed_agents_json LIKE '%' + u_me.first_name + '%'))))");
    } else {
      scopeWhere.push('c.assigned_to = @user_id');
    }
  }
  if (req.query.direction) scopeWhere.push('c.direction = @direction');
  if (req.query.missedOnly === 'true') scopeWhere.push(MISSED_STATUS_SQL);
  const scopeAnd = scopeWhere.length > 0 ? `WHERE ${scopeWhere.join(' AND ')} AND ` : 'WHERE ';

  try {
    const r = pool.request();
    if (!isAdmin && req.user) r.input('user_id', sql.UniqueIdentifier, req.user.userId);
    if (req.query.direction) r.input('direction', sql.NVarChar, String(req.query.direction));

    const unionParts: string[] = [
      `SELECT 'status' as kind, LOWER(LTRIM(RTRIM(c.status))) as val FROM calls c ${scopeAnd} c.status IS NOT NULL AND LTRIM(RTRIM(c.status)) <> '' GROUP BY LOWER(LTRIM(RTRIM(c.status)))`,
      `SELECT 'note' as kind, LTRIM(RTRIM(c.outcome)) as val FROM calls c ${scopeAnd} c.outcome IS NOT NULL AND LTRIM(RTRIM(c.outcome)) <> '' GROUP BY LTRIM(RTRIM(c.outcome))`,
    ];
    if (cols.did_number) {
      unionParts.push(`SELECT 'did' as kind, LTRIM(RTRIM(c.did_number)) as val FROM calls c ${scopeAnd} c.did_number IS NOT NULL AND LTRIM(RTRIM(c.did_number)) <> '' GROUP BY LTRIM(RTRIM(c.did_number))`);
    }
    if (cols.call_flow_name) {
      unionParts.push(`SELECT 'flow' as kind, LTRIM(RTRIM(c.call_flow_name)) as val FROM calls c ${scopeAnd} c.call_flow_name IS NOT NULL AND LTRIM(RTRIM(c.call_flow_name)) <> '' GROUP BY LTRIM(RTRIM(c.call_flow_name))`);
    }
    if (cols.call_tag) {
      unionParts.push(`SELECT 'tag' as kind, LTRIM(RTRIM(c.call_tag)) as val FROM calls c ${scopeAnd} c.call_tag IS NOT NULL AND LTRIM(RTRIM(c.call_tag)) <> '' GROUP BY LTRIM(RTRIM(c.call_tag))`);
    }

    const [optsRes, agentDirectory] = await Promise.all([
      r.query<{ kind: string; val: string }>(unionParts.join('\nUNION ALL\n')),
      getMergedAgentDirectory(pool),
    ]);

    const grouped = {
      dids: [] as string[],
      flows: [] as string[],
      statuses: [] as string[],
      noteStatuses: [] as string[],
      tags: [] as string[],
      agents: agentDirectory.list.map((a) => ({
        name: a.name,
        ext: a.ext || '',
        phone: a.phone || '',
        userId: a.userId || '',
      })),
    };
    for (const row of optsRes.recordset || []) {
      if (row.kind === 'did') grouped.dids.push(row.val);
      else if (row.kind === 'flow') grouped.flows.push(row.val);
      else if (row.kind === 'status') grouped.statuses.push(row.val);
      else if (row.kind === 'note') grouped.noteStatuses.push(row.val);
      else if (row.kind === 'tag') grouped.tags.push(row.val);
    }
    grouped.dids.sort((a, b) => a.localeCompare(b));
    grouped.flows.sort((a, b) => a.localeCompare(b));
    grouped.statuses.sort((a, b) => a.localeCompare(b));
    grouped.noteStatuses.sort((a, b) => a.localeCompare(b));
    grouped.tags.sort((a, b) => a.localeCompare(b));

    filterOptionsCache.set(cacheKey, { expiresAt: Date.now() + 30000, payload: grouped });
    sendSuccess(res, grouped);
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
        NULLIF(LTRIM(RTRIM(CONCAT(u.first_name, ' ', ISNULL(u.last_name, '')))), '') as agent_name,
        u.ivr_extension as agent_extension,
        COALESCE(LTRIM(RTRIM(CONCAT(cu.first_name, ' ', ISNULL(cu.last_name, '')))), LTRIM(RTRIM(CONCAT(l.first_name, ' ', ISNULL(l.last_name, ''))))) as contact_name
      FROM calls c
      LEFT JOIN users u ON c.assigned_to = u.id
      LEFT JOIN customers cu ON c.customer_id = cu.id
      LEFT JOIN leads l ON c.lead_id = l.id
      WHERE (
        c.status IN ('initiated', 'ringing', 'in-progress', 'active', 'live')
        OR (c.status = 'answered' AND c.ended_at IS NULL)
      )
        AND c.initiated_at >= DATEADD(minute, -15, GETUTCDATE())
      ORDER BY c.initiated_at DESC
    `);

    // 2. Recent calls in last 30 mins for live monitor context
    const recentCallsRes = await pool.request().query(`
      SELECT TOP 15 c.*,
        NULLIF(LTRIM(RTRIM(CONCAT(u.first_name, ' ', ISNULL(u.last_name, '')))), '') as agent_name,
        u.ivr_extension as agent_extension,
        COALESCE(LTRIM(RTRIM(CONCAT(cu.first_name, ' ', ISNULL(cu.last_name, '')))), LTRIM(RTRIM(CONCAT(l.first_name, ' ', ISNULL(l.last_name, ''))))) as contact_name
      FROM calls c
      LEFT JOIN users u ON c.assigned_to = u.id
      LEFT JOIN customers cu ON c.customer_id = cu.id
      LEFT JOIN leads l ON c.lead_id = l.id
      ORDER BY c.initiated_at DESC
    `);

    // 3. Agent presence list merged across live IVR agents and CRM users
    const directory = await getMergedAgentDirectory(pool);
    const activeMap = new Map<string, string>();
    for (const lc of liveCallsRes.recordset || []) {
      const { dialedAgents } = resolveRowAgentInfo(lc, directory);
      for (const a of dialedAgents) {
        if (a.name) activeMap.set(a.name.toLowerCase(), lc.status || 'active');
      }
      if (lc.assigned_to) activeMap.set(String(lc.assigned_to), lc.status || 'active');
    }

    // 4. Optional live status from IVR provider
    let providerLiveCalls: any[] = [];
    try {
      providerLiveCalls = await ivrService.getLiveCallStatus();
    } catch {}

    sendSuccess(res, {
      liveCalls: (liveCallsRes.recordset || []).map((row: any) => {
        const info = resolveRowAgentInfo(row, directory);
        return { ...row, agent_name: info.agentName, agent_extension: info.agentExtension, dialed_agents: info.dialedAgents };
      }),
      providerLiveCalls,
      recentCalls: (recentCallsRes.recordset || []).map((row: any) => {
        const info = resolveRowAgentInfo(row, directory);
        return { ...row, agent_name: info.agentName, agent_extension: info.agentExtension, dialed_agents: info.dialedAgents };
      }),
      agents: directory.list.map((a) => {
        const activeCallStatus = (a.userId ? activeMap.get(a.userId) : undefined) || activeMap.get(a.name.toLowerCase()) || null;
        return {
          id: a.userId || a.agentId || a.ext || a.name,
          name: a.name,
          full_name: a.name,
          email: a.email || '',
          phone: a.phone || '',
          extension: a.ext || '',
          agent_extension: a.ext || '',
          did_number: a.didNumber || '',
          is_online: Boolean(a.isOnline),
          active_call_status: activeCallStatus,
          ivr_online_status: activeCallStatus ? 'on call' : a.isOnline ? 'online' : 'offline',
          presence: activeCallStatus ? 'ON_CALL' : a.isOnline ? 'IDLE' : 'OFFLINE',
        };
      }),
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

    const cols = await getCallsColumnSupport();
    const dataResult = await reqDb.query(`
      WITH Grouped AS (
        SELECT
          c.caller_number as phone,
          COUNT(1) as call_count,
          ISNULL(SUM(c.duration), 0) as total_duration,
          MAX(c.initiated_at) as last_call_at,
          ${cols.call_flow_name ? 'MAX(c.call_flow_name)' : 'NULL'} as last_flow,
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
         ORDER BY c2.initiated_at DESC) as last_attended_user,
        ${cols.dialed_agents_json ? `(SELECT TOP 1 c2.dialed_agents_json FROM calls c2 WHERE c2.caller_number = g.phone AND c2.status IN ('answered', 'completed') AND c2.dialed_agents_json IS NOT NULL ORDER BY c2.initiated_at DESC)` : 'NULL'} as last_attended_json,
        CASE
          WHEN EXISTS (
            SELECT 1 FROM calls c_out
            WHERE c_out.direction = 'outbound'
              AND (c_out.customer_number = g.phone OR RIGHT(REPLACE(REPLACE(c_out.customer_number, '+', ''), ' ', ''), 10) = RIGHT(REPLACE(REPLACE(g.phone, '+', ''), ' ', ''), 10))
              AND c_out.initiated_at >= g.last_call_at
          ) OR g.was_answered = 1 THEN 'Attended'
          ELSE 'Not called back'
        END as callback_status,
        CASE WHEN EXISTS (
          SELECT 1 FROM ivr_blocked_numbers b
          WHERE b.is_active = 1
            AND RIGHT(REPLACE(REPLACE(b.phone, '+', ''), ' ', ''), 10) = RIGHT(REPLACE(REPLACE(g.phone, '+', ''), ' ', ''), 10)
        ) THEN 1 ELSE 0 END as is_blocked
      FROM Grouped g
      ORDER BY g.last_call_at DESC
      OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY
    `);

    // Resolve contact names/emails & accurate last_attended_by across dialed_agents_json + users
    const directory = await getMergedAgentDirectory(pool);
    const rows = await Promise.all(
      dataResult.recordset.map(async (r: any) => {
        let lastAttended = r.last_attended_user && String(r.last_attended_user).trim() ? String(r.last_attended_user).trim() : null;
        if (r.last_attended_json) {
          try {
            const parsed = JSON.parse(r.last_attended_json);
            if (Array.isArray(parsed)) {
              const ans = parsed.find((a: any) => a.answered);
              if (ans?.name) lastAttended = ans.name;
            }
          } catch {}
        }
        if (lastAttended) {
          const match = directory.byPhone10.get(getLast10Digits(lastAttended));
          if (match?.name) lastAttended = match.name;
        }
        const enrichedRow = { ...r, last_attended_by: lastAttended };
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
                ...enrichedRow,
                contact_name: m.recordset[0].name,
                contact_email: m.recordset[0].email,
                resolved_customer_id: m.recordset[0].type === 'Customer' ? m.recordset[0].id : r.customer_id,
                resolved_lead_id: m.recordset[0].type === 'Lead' ? m.recordset[0].id : r.lead_id,
              };
            }
          } catch {}
        }
        return enrichedRow;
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
          NULLIF(LTRIM(RTRIM(CONCAT(u.first_name, ' ', ISNULL(u.last_name, '')))), '') as agent_name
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
        SELECT TOP 1 'Customer' as type, id, first_name, last_name, LTRIM(RTRIM(CONCAT(first_name, ' ', ISNULL(last_name, '')))) as name, email, phone, company FROM customers WHERE deleted_at IS NULL AND phone LIKE @last10
        UNION ALL
        SELECT TOP 1 'Lead' as type, id, first_name, last_name, LTRIM(RTRIM(CONCAT(first_name, ' ', ISNULL(last_name, '')))) as name, email, phone, company FROM leads WHERE deleted_at IS NULL AND phone LIKE @last10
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

const MISSED_STATUS_SQL =
  "(LOWER(ISNULL(c.status, '')) IN ('missed', 'no-answer', 'no_answer', 'no answer', 'unanswered', 'busy', 'cancelled', 'canceled') OR (c.direction = 'inbound' AND ISNULL(c.duration, 0) = 0 AND LOWER(ISNULL(c.status, '')) NOT IN ('ringing', 'initiated', 'in-progress', 'active', 'live')))";

const BLOCKED_CALL_EXISTS_SQL =
  "EXISTS (SELECT 1 FROM ivr_blocked_numbers b WHERE b.is_active = 1 AND RIGHT(REPLACE(REPLACE(b.phone, '+', ''), ' ', ''), 10) = RIGHT(REPLACE(REPLACE(CASE WHEN c.direction = 'outbound' THEN ISNULL(c.customer_number, c.caller_number) ELSE ISNULL(c.caller_number, c.customer_number) END, '+', ''), ' ', ''), 10))";

/** Build a schema-safe SQL expression for total call duration even when optional IVR duration columns are absent. */
export function buildCallsTotalDurationSql(cols: CallsColumnSupport): string {
  const sumParts = [
    cols.ivr_duration ? 'ISNULL(c.ivr_duration, 0)' : null,
    cols.ring_duration ? 'ISNULL(c.ring_duration, 0)' : null,
    'ISNULL(c.duration, 0)',
  ].filter(Boolean).join(' + ');

  return cols.total_duration
    ? `ISNULL(NULLIF(c.total_duration, 0), ${sumParts})`
    : `(${sumParts})`;
}

/** Build WHERE clause and SQL parameters for call history using only columns present in the target DB schema. */
export function buildCallHistoryFilter(req: Request, isAdmin: boolean, cols: CallsColumnSupport) {
  const where: string[] = [];
  const params: Array<{ name: string; type: any; value: any }> = [];

  if (!isAdmin && req.user) {
    if (cols.dialed_agents_json) {
      where.push("(c.assigned_to = @user_id OR EXISTS (SELECT 1 FROM users u_me WHERE u_me.id = @user_id AND ((u_me.ivr_extension IS NOT NULL AND (c.caller_number = u_me.ivr_extension OR c.dialed_agents_json LIKE '%' + u_me.ivr_extension + '%')) OR (u_me.first_name IS NOT NULL AND c.dialed_agents_json LIKE '%' + u_me.first_name + '%'))))");
    } else {
      where.push('c.assigned_to = @user_id');
    }
    params.push({ name: 'user_id', type: sql.UniqueIdentifier, value: req.user.userId });
  }
  if (req.query.search) {
    const searchExprs = [
      'c.customer_number LIKE @search',
      'c.caller_number LIKE @search',
      cols.did_number ? 'c.did_number LIKE @search' : null,
      cols.diversion_number ? 'c.diversion_number LIKE @search' : null,
      cols.call_flow_name ? 'c.call_flow_name LIKE @search' : null,
      cols.call_tag ? 'c.call_tag LIKE @search' : null,
      'c.notes LIKE @search',
      cols.transcript ? 'c.transcript LIKE @search' : null,
      cols.dialed_agents_json ? 'c.dialed_agents_json LIKE @search' : null,
      'u.first_name LIKE @search',
      'u.last_name LIKE @search',
      'l.first_name LIKE @search',
      'l.last_name LIKE @search',
      'l.email LIKE @search',
      'cu.first_name LIKE @search',
      'cu.last_name LIKE @search',
      'cu.email LIKE @search',
    ].filter(Boolean);
    where.push(`(\n      ${searchExprs.join(' OR\n      ')}\n    )`);
    params.push({ name: 'search', type: sql.NVarChar, value: `%${req.query.search}%` });
  }
  if (req.query.direction) {
    where.push('c.direction = @direction');
    params.push({ name: 'direction', type: sql.NVarChar, value: String(req.query.direction) });
  }
  if (req.query.excludeClick2Call === 'true' && cols.call_type) {
    where.push("(c.call_type IS NULL OR c.call_type NOT IN ('Click2Call', 'CTC', 'click_to_call'))");
  }
  if (req.query.callType) {
    const ct = String(req.query.callType);
    if (!cols.call_type) {
      where.push('1 = 0');
    } else if (ct === 'CTC' || ct === 'Click2Call') {
      where.push("c.call_type IN ('Click2Call', 'CTC', 'click_to_call')");
    } else {
      where.push('c.call_type = @call_type');
      params.push({ name: 'call_type', type: sql.NVarChar, value: ct });
    }
  }
  if (req.query.did) {
    if (cols.did_number) {
      where.push('c.did_number = @did_number');
      params.push({ name: 'did_number', type: sql.NVarChar, value: String(req.query.did) });
    } else {
      where.push('1 = 0');
    }
  }
  if (req.query.missedOnly === 'true') {
    where.push(MISSED_STATUS_SQL);
  }
  if (req.query.flow) {
    const flowVal = String(req.query.flow);
    if (flowVal === '__direct__') {
      if (cols.call_flow_name) {
        where.push("(c.call_flow_name IS NULL OR LTRIM(RTRIM(c.call_flow_name)) = '')");
      }
    } else if (cols.call_flow_name) {
      where.push('c.call_flow_name = @call_flow_name');
      params.push({ name: 'call_flow_name', type: sql.NVarChar, value: flowVal });
    } else {
      where.push('1 = 0');
    }
  }
  if (req.query.status) {
    const st = String(req.query.status).toLowerCase();
    if (st === 'missed') {
      where.push(MISSED_STATUS_SQL);
    } else if (st === 'managedbyivr' || st === 'managed_by_ivr') {
      const noDialedAgentsExpr = cols.dialed_agents_json
        ? "AND (c.dialed_agents_json IS NULL OR LTRIM(RTRIM(c.dialed_agents_json)) IN ('', '[]'))"
        : '';
      where.push(`(c.direction = 'inbound' AND ISNULL(c.duration, 0) = 0 AND c.assigned_to IS NULL ${noDialedAgentsExpr} AND LOWER(ISNULL(c.status, '')) NOT IN ('ringing', 'initiated', 'in-progress', 'active', 'live'))`);
    } else {
      where.push('LOWER(c.status) = LOWER(@status)');
      params.push({ name: 'status', type: sql.NVarChar, value: st });
    }
  }
  if (req.query.agent) {
    const agRaw = String(req.query.agent).trim();
    if (agRaw) {
      const agClauses: string[] = [
        'c.caller_number = @agent_exact',
        'c.caller_number = @agent_u',
        "u.first_name LIKE @agent_like",
        "CONCAT(u.first_name, ' ', ISNULL(u.last_name, '')) LIKE @agent_like",
      ];
      params.push({ name: 'agent_exact', type: sql.NVarChar, value: agRaw });
      params.push({ name: 'agent_u', type: sql.NVarChar, value: `u${agRaw}` });
      params.push({ name: 'agent_like', type: sql.NVarChar, value: `%${agRaw}%` });
      if (isUuid(agRaw)) {
        agClauses.push('c.assigned_to = @agent_uid');
        params.push({ name: 'agent_uid', type: sql.UniqueIdentifier, value: agRaw });
      }
      if (cols.dialed_agents_json) {
        agClauses.push('c.dialed_agents_json LIKE @agent_like');
      }
      where.push(`(${agClauses.join(' OR ')})`);
    }
  }
  if (req.query.noteStatus) {
    const ns = String(req.query.noteStatus);
    if (ns === 'with_notes') {
      where.push("((c.notes IS NOT NULL AND LTRIM(RTRIM(c.notes)) <> '') OR (c.outcome IS NOT NULL AND LTRIM(RTRIM(c.outcome)) <> ''))");
    } else if (ns === 'missing_notes') {
      where.push("((c.notes IS NULL OR LTRIM(RTRIM(c.notes)) = '') AND (c.outcome IS NULL OR LTRIM(RTRIM(c.outcome)) = ''))");
    } else {
      where.push('c.outcome = @outcome');
      params.push({ name: 'outcome', type: sql.NVarChar, value: ns });
    }
  }
  const tagParam = req.query.tag || req.query.callTag;
  if (tagParam) {
    const tagVal = String(tagParam);
    if (tagVal === '__blocked__') {
      where.push(BLOCKED_CALL_EXISTS_SQL);
    } else if (cols.call_tag) {
      where.push('c.call_tag = @call_tag');
      params.push({ name: 'call_tag', type: sql.NVarChar, value: tagVal });
    } else {
      where.push('1 = 0');
    }
  }
  if (req.query.quickFilter) {
    const qf = String(req.query.quickFilter);
    if (qf === 'with_recording') where.push("c.recording_url IS NOT NULL AND LTRIM(RTRIM(c.recording_url)) <> '' AND c.recording_url NOT LIKE '%/'");
    else if (qf === 'with_transcript') where.push(cols.transcript ? "c.transcript IS NOT NULL AND LTRIM(RTRIM(c.transcript)) <> ''" : '1 = 0');
    else if (qf === 'with_analysis') where.push(cols.analysis_json ? "c.analysis_json IS NOT NULL AND LTRIM(RTRIM(c.analysis_json)) <> ''" : '1 = 0');
    else if (qf === 'blocked') where.push(BLOCKED_CALL_EXISTS_SQL);
    else if (qf === 'attended') where.push("(ISNULL(c.duration, 0) > 0 OR LOWER(ISNULL(c.status, '')) IN ('answered', 'completed'))");
    else if (qf === 'unattended') where.push('ISNULL(c.duration, 0) = 0');
    else if (qf === 'inbound' || qf === 'outbound') {
      where.push('c.direction = @qf_direction');
      params.push({ name: 'qf_direction', type: sql.NVarChar, value: qf });
    } else if (qf === 'Click2Call') {
      where.push(cols.call_type ? "c.call_type IN ('Click2Call', 'CTC', 'click_to_call')" : '1 = 0');
    } else if (qf === 'Dialer') {
      where.push(cols.call_type ? "c.call_type = 'Dialer'" : '1 = 0');
    }
  }
  if (req.query.hasRecording === 'true') {
    where.push("c.recording_url IS NOT NULL AND LTRIM(RTRIM(c.recording_url)) <> '' AND c.recording_url NOT LIKE '%/'");
  }
  if (req.query.dateFrom) {
    where.push('c.initiated_at >= @date_from');
    params.push({ name: 'date_from', type: sql.DateTime2, value: parseDateFrom(req.query.dateFrom) });
  }
  if (req.query.dateTo) {
    where.push('c.initiated_at <= @date_to');
    params.push({ name: 'date_to', type: sql.DateTime2, value: parseDateTo(req.query.dateTo) });
  }

  return { whereClause: where.length > 0 ? `WHERE ${where.join(' AND ')}` : '', params };
}

// Shared call history handler for GET /calls and GET /calls/history
const handleGetCallHistory = async (req: Request, res: Response) => {
  if (!req.user) { sendError(res, 'Not authenticated', 401); return; }
  try {
  const cols = await getCallsColumnSupport();
  const totalDurationExpr = buildCallsTotalDurationSql(cols);
  const { page, limit } = getPaginationParams(req.query);
  const offset = (page - 1) * limit;
  const pool = getPool();
  const isAdmin = ['Super Admin', 'Admin'].includes(req.user.roleName);
  const { whereClause, params } = buildCallHistoryFilter(req, isAdmin, cols);

  const baseWhere: string[] = [];
  const baseParams: Array<{ name: string; type: any; value: any }> = [];
  if (!isAdmin && req.user) {
    if (cols.dialed_agents_json) {
      baseWhere.push("(c.assigned_to = @user_id OR EXISTS (SELECT 1 FROM users u_me WHERE u_me.id = @user_id AND ((u_me.ivr_extension IS NOT NULL AND (c.caller_number = u_me.ivr_extension OR c.dialed_agents_json LIKE '%' + u_me.ivr_extension + '%')) OR (u_me.first_name IS NOT NULL AND c.dialed_agents_json LIKE '%' + u_me.first_name + '%'))))");
    } else {
      baseWhere.push('c.assigned_to = @user_id');
    }
    baseParams.push({ name: 'user_id', type: sql.UniqueIdentifier, value: req.user.userId });
  }
  if (req.query.direction) {
    baseWhere.push('c.direction = @direction');
    baseParams.push({ name: 'direction', type: sql.NVarChar, value: String(req.query.direction) });
  }
  if (req.query.excludeClick2Call === 'true' && cols.call_type) {
    baseWhere.push("(c.call_type IS NULL OR c.call_type NOT IN ('Click2Call', 'CTC', 'click_to_call'))");
  }
  if (req.query.missedOnly === 'true') {
    baseWhere.push(MISSED_STATUS_SQL);
  }
  const baseWhereClause = baseWhere.length > 0 ? `WHERE ${baseWhere.join(' AND ')}` : '';
  const hasExtraFilters = whereClause !== baseWhereClause;

  const countRequest = pool.request();
  const request = pool.request();
  for (const p of params) {
    countRequest.input(p.name, p.type, p.value);
    request.input(p.name, p.type, p.value);
  }
  request.input('limit', sql.Int, limit);
  request.input('offset', sql.Int, offset);

  const baseCountPromise = hasExtraFilters
    ? (() => {
        const baseCountRequest = pool.request();
        for (const bp of baseParams) baseCountRequest.input(bp.name, bp.type, bp.value);
        return baseCountRequest.query<{ total: number }>(`SELECT COUNT(1) as total FROM calls c ${baseWhereClause}`);
      })()
    : Promise.resolve(null);

  const [countResult, baseCountResult, dataResult, agentDirectory] = await Promise.all([
    countRequest.query<{
      total: number;
      answeredCount: number;
      missedCount: number;
      recordingCount: number;
      notedCount: number;
      transcriptCount: number;
      totalDurationSeconds: number;
      answerDurationSeconds: number;
    }>(`
      SELECT
        COUNT(1) as total,
        ISNULL(SUM(CASE WHEN (LOWER(ISNULL(c.status, '')) IN ('answered', 'completed') OR ISNULL(c.duration, 0) > 0) AND NOT ${MISSED_STATUS_SQL} THEN 1 ELSE 0 END), 0) as answeredCount,
        ISNULL(SUM(CASE WHEN ${MISSED_STATUS_SQL} THEN 1 ELSE 0 END), 0) as missedCount,
        ISNULL(SUM(CASE WHEN c.recording_url IS NOT NULL AND LTRIM(RTRIM(c.recording_url)) <> '' AND c.recording_url NOT LIKE '%/' THEN 1 ELSE 0 END), 0) as recordingCount,
        ISNULL(SUM(CASE WHEN (c.notes IS NOT NULL AND LTRIM(RTRIM(c.notes)) <> '') OR (c.outcome IS NOT NULL AND LTRIM(RTRIM(c.outcome)) <> '') THEN 1 ELSE 0 END), 0) as notedCount,
        ${cols.transcript ? "ISNULL(SUM(CASE WHEN c.transcript IS NOT NULL AND LTRIM(RTRIM(c.transcript)) <> '' THEN 1 ELSE 0 END), 0)" : '0'} as transcriptCount,
        ISNULL(SUM(${totalDurationExpr}), 0) as totalDurationSeconds,
        ISNULL(SUM(ISNULL(c.duration, 0)), 0) as answerDurationSeconds
      FROM calls c
      LEFT JOIN users u ON c.assigned_to = u.id
      LEFT JOIN leads l ON c.lead_id = l.id
      LEFT JOIN customers cu ON c.customer_id = cu.id
      ${whereClause}
    `),
    baseCountPromise,
    request.query(`
      SELECT c.*,
        ${totalDurationExpr} as computed_total_duration,
        NULLIF(LTRIM(RTRIM(CONCAT(u.first_name, ' ', ISNULL(u.last_name, '')))), '') as agent_name,
        u.ivr_extension as agent_extension,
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
    `),
    getMergedAgentDirectory(pool),
  ]);

  const pageRows = dataResult.recordset || [];
  const uniqueLast10 = Array.from(
    new Set(
      pageRows
        .map((r: any) =>
          getLast10(r.direction === 'outbound' ? r.customer_number || r.caller_number : r.caller_number || r.customer_number)
        )
        .filter((d: string) => d.length >= 7)
    )
  );
  const missingContactLast10 = Array.from(
    new Set(
      pageRows
        .filter((r: any) => !r.contact_name || !r.contact_email)
        .map((r: any) =>
          getLast10(r.direction === 'outbound' ? r.customer_number || r.caller_number : r.caller_number || r.customer_number)
        )
        .filter((d: string) => d.length >= 7)
    )
  );

  let blockedLast10Set = new Set<string>();
  const countByPhone = new Map<string, number>();
  const contactByPhone = new Map<string, { type: string; id: string; full_name: string; email: string }>();

  const buildPhoneValuesCte = (reqDb: ReturnType<typeof pool.request>, phones: string[]) => {
    const selects = phones.map((p, idx) => {
      reqDb.input(`ph${idx}`, sql.NVarChar, p);
      return `SELECT @ph${idx} as p`;
    });
    return `WITH PagePhones(p) AS (${selects.join(' UNION ALL ')})`;
  };

  if (pageRows.length > 0) {
    try {
      const blockedPromise = pool
        .request()
        .query<{ phone: string }>('SELECT phone FROM ivr_blocked_numbers WHERE is_active = 1');

      const countPhonesPromise =
        uniqueLast10.length > 0
          ? (() => {
              const r = pool.request();
              const cte = buildPhoneValuesCte(r, uniqueLast10);
              return r.query<{ p: string; cnt: number }>(`
                ${cte}
                SELECT pp.p, COUNT(c.id) as cnt
                FROM PagePhones pp
                JOIN calls c ON (c.caller_number LIKE '%' + pp.p OR c.customer_number LIKE '%' + pp.p)
                GROUP BY pp.p
              `);
            })()
          : Promise.resolve({ recordset: [] as Array<{ p: string; cnt: number }> });

      const contactLookupPromise =
        missingContactLast10.length > 0
          ? (() => {
              const r = pool.request();
              const cte = buildPhoneValuesCte(r, missingContactLast10);
              return r.query<{ p: string; type: string; id: string; full_name: string; email: string }>(`
                ${cte}
                SELECT pp.p, m.type, m.id, m.full_name, m.email
                FROM PagePhones pp
                CROSS APPLY (
                  SELECT TOP 1 type, id, full_name, email FROM (
                    SELECT 'Customer' as type, id, LTRIM(RTRIM(CONCAT(first_name, ' ', ISNULL(last_name, '')))) as full_name, email
                    FROM customers WHERE deleted_at IS NULL AND phone LIKE '%' + pp.p
                    UNION ALL
                    SELECT 'Lead' as type, id, LTRIM(RTRIM(CONCAT(first_name, ' ', ISNULL(last_name, '')))) as full_name, email
                    FROM leads WHERE deleted_at IS NULL AND phone LIKE '%' + pp.p
                  ) u
                ) m
              `);
            })()
          : Promise.resolve({ recordset: [] as Array<{ p: string; type: string; id: string; full_name: string; email: string }> });

      const [blockedRes, countPhonesRes, contactLookupRes] = await Promise.all([
        blockedPromise,
        countPhonesPromise,
        contactLookupPromise,
      ]);

      blockedLast10Set = new Set(blockedRes.recordset.map((b) => getLast10(b.phone)).filter((d) => d.length >= 7));
      for (const row of countPhonesRes.recordset) countByPhone.set(row.p, Number(row.cnt || 0));
      for (const row of contactLookupRes.recordset) contactByPhone.set(row.p, row);
    } catch (enrichErr: any) {
      logger.debug('Call row enrichment warning', { error: enrichErr?.message });
    }
  }

  const enrichedCalls = pageRows.map((row: any) => {
    const rawTotal = Number(row.total_duration || 0);
    const totalDuration = rawTotal > 0 ? rawTotal : Number(row.computed_total_duration || 0);
    const rawPhone =
      row.direction === 'outbound'
        ? row.customer_number || row.caller_number || ''
        : row.caller_number || row.customer_number || '';
    const last10 = getLast10(rawPhone);
    const isBlocked = Boolean(last10 && blockedLast10Set.has(last10));
    const callerCallCount = last10 ? countByPhone.get(last10) || 0 : 0;
    const matched = last10 ? contactByPhone.get(last10) : undefined;

    const resolvedContact = matched
      ? {
          resolved_customer_id: matched.type === 'Customer' ? matched.id : row.customer_id,
          resolved_lead_id: matched.type === 'Lead' ? matched.id : row.lead_id,
          contact_name: row.contact_name || matched.full_name,
          contact_email: row.contact_email || matched.email,
          customer_name: matched.type === 'Customer' && !row.customer_name ? matched.full_name : row.customer_name,
          customer_email: matched.type === 'Customer' && !row.customer_email ? matched.email : row.customer_email,
          lead_name: matched.type === 'Lead' && !row.lead_name ? matched.full_name : row.lead_name,
          lead_email: matched.type === 'Lead' && !row.lead_email ? matched.email : row.lead_email,
        }
      : {
          resolved_customer_id: row.customer_id,
          resolved_lead_id: row.lead_id,
          contact_name: row.contact_name,
          contact_email: row.contact_email,
          customer_name: row.customer_name,
          customer_email: row.customer_email,
          lead_name: row.lead_name,
          lead_email: row.lead_email,
        };

    const { dialedAgents, agentName, agentExtension } = resolveRowAgentInfo(row, agentDirectory);

    const cleanRec =
      row.recording_url && !/\/$/i.test(String(row.recording_url).trim())
        ? String(row.recording_url).trim()
        : null;

    return {
      ...row,
      recording_url: cleanRec,
      agent_name: agentName,
      agent_extension: agentExtension,
      total_duration: totalDuration,
      is_blocked: isBlocked,
      caller_call_count: callerCallCount,
      dialed_agents: dialedAgents,
      ...resolvedContact,
    };
  });

  const statsRow = countResult.recordset[0] || {
    total: 0,
    answeredCount: 0,
    missedCount: 0,
    recordingCount: 0,
    notedCount: 0,
    transcriptCount: 0,
    totalDurationSeconds: 0,
    answerDurationSeconds: 0,
  };
  const totalMatching = Number(statsRow.total || 0);
  const baselineTotal = baseCountResult ? Number(baseCountResult.recordset[0]?.total || 0) : totalMatching;
  const pctOf = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 1000) / 10 : 0);

  const summary = {
    filteredTotal: totalMatching,
    baselineTotal,
    filteredSharePct: pctOf(totalMatching, baselineTotal),
    answeredCount: Number(statsRow.answeredCount || 0),
    answeredPct: pctOf(Number(statsRow.answeredCount || 0), totalMatching),
    missedCount: Number(statsRow.missedCount || 0),
    missedPct: pctOf(Number(statsRow.missedCount || 0), totalMatching),
    recordingCount: Number(statsRow.recordingCount || 0),
    recordingPct: pctOf(Number(statsRow.recordingCount || 0), totalMatching),
    notedCount: Number(statsRow.notedCount || 0),
    notedPct: pctOf(Number(statsRow.notedCount || 0), totalMatching),
    transcriptCount: Number(statsRow.transcriptCount || 0),
    totalDurationSeconds: Number(statsRow.totalDurationSeconds || 0),
    answerDurationSeconds: Number(statsRow.answerDurationSeconds || 0),
    avgAnswerSeconds: totalMatching > 0 ? Math.round(Number(statsRow.answerDurationSeconds || 0) / totalMatching) : 0,
  };

  sendPaginated(
    res,
    enrichedCalls,
    {
      page,
      limit,
      total: totalMatching,
      totalPages: Math.ceil(totalMatching / limit),
    },
    'Success',
    { summary }
  );
  } catch (err: any) {
    logger.error('Failed to load call history', { error: err?.message, stack: err?.stack });
    sendError(res, err?.message || 'Failed to load call logs', 500);
  }
};

// Comprehensive Call Analytics (Incoming / Outbound) with IST grouping, role scoping & caching
router.get('/analytics', requirePermission('calling', 'history', 'view'), async (req: Request, res: Response) => {
  if (!req.user) { sendError(res, 'Not authenticated', 401); return; }

  try {
    const isAdmin = ['Super Admin', 'Admin'].includes(req.user.roleName);
    const cols = await getCallsColumnSupport();
    const directionParam = String(req.query.direction || 'inbound').toLowerCase();
    const dateFromRaw = req.query.dateFrom ? String(req.query.dateFrom).trim() : '';
    const dateToRaw = req.query.dateTo ? String(req.query.dateTo).trim() : '';

    // Ensure direction defaults to 'inbound' for Incoming Calls Analytics unless explicitly overridden
    const effectiveReq = {
      ...req,
      query: {
        ...req.query,
        direction: directionParam === 'all' ? undefined : directionParam,
      },
    } as unknown as Request;

    const cacheKey = `analytics:${JSON.stringify({
      scope: isAdmin ? 'admin' : req.user.userId,
      direction: directionParam,
      dateFrom: dateFromRaw,
      dateTo: dateToRaw,
    })}`;

    const payload = await getCallAnalyticsCached(cacheKey, async () => {
      const pool = getPool();
      const { whereClause, params } = buildCallHistoryFilter(effectiveReq, isAdmin, cols);
      const totalDurationExpr = buildCallsTotalDurationSql(cols);

      const bindQuery = () => {
        const r = pool.request();
        for (const p of params) r.input(p.name, p.type, p.value);
        return r;
      };

      const noDialedExpr = cols.dialed_agents_json
        ? "AND (c.dialed_agents_json IS NULL OR LTRIM(RTRIM(c.dialed_agents_json)) IN ('', '[]'))"
        : '';
      const isAnsweredExpr = `(LOWER(ISNULL(c.status, '')) IN ('answered', 'completed') OR ISNULL(c.duration, 0) > 0) AND NOT ${MISSED_STATUS_SQL}`;
      const isManagedByIvrExpr = `NOT (${isAnsweredExpr}) AND (LOWER(ISNULL(c.status, '')) = 'managedbyivr' OR (c.direction = 'inbound' AND ISNULL(c.duration, 0) = 0 AND c.assigned_to IS NULL ${noDialedExpr} AND LOWER(ISNULL(c.status, '')) NOT IN ('missed', 'no-answer', 'no_answer', 'no answer', 'unanswered', 'busy', 'cancelled', 'canceled', 'ringing', 'initiated', 'in-progress', 'active', 'live')))`;
      const isMissedExpr = `NOT (${isAnsweredExpr}) AND NOT (${isManagedByIvrExpr})`;

      const istDateExpr = "CAST(c.initiated_at AT TIME ZONE 'UTC' AT TIME ZONE 'India Standard Time' AS DATE)";
      const istHourExpr = "DATEPART(HOUR, c.initiated_at AT TIME ZONE 'UTC' AT TIME ZONE 'India Standard Time')";
      const flowColExpr = cols.call_flow_name
        ? "COALESCE(NULLIF(NULLIF(LTRIM(RTRIM(c.call_flow_name)), ''), '-'), 'Direct / Unassigned')"
        : "'Direct / Unassigned'";
      const discColExpr = cols.disconnected_by
        ? "COALESCE(NULLIF(NULLIF(LTRIM(RTRIM(c.disconnected_by)), ''), '-'), 'Unspecified')"
        : "'Unspecified'";
      const noteStatusExpr = "COALESCE(NULLIF(NULLIF(LTRIM(RTRIM(c.outcome)), ''), '-'), 'Unspecified')";
      const ivrDurCol = cols.ivr_duration ? 'ISNULL(c.ivr_duration, 0)' : '0';
      const ringDurCol = cols.ring_duration ? 'ISNULL(c.ring_duration, 0)' : '0';

      const baseFrom = `
        FROM calls c
        LEFT JOIN users u ON c.assigned_to = u.id
        LEFT JOIN leads l ON c.lead_id = l.id
        LEFT JOIN customers cu ON c.customer_id = cu.id
        ${whereClause}
      `;

      const [
        summaryRes,
        dateRes,
        flowRes,
        discRes,
        noteRes,
        hourRes,
        agentRowsRes,
      ] = await Promise.all([
        bindQuery().query<{
          total: number;
          answered: number;
          managedbyivr: number;
          missed: number;
          with_recording: number;
          with_notes: number;
          total_duration: number;
          avg_duration: number;
          avg_ivr_duration: number;
          avg_ring_duration: number;
          min_date: Date | null;
          max_date: Date | null;
        }>(`
          SELECT
            COUNT(1) as total,
            ISNULL(SUM(CASE WHEN ${isAnsweredExpr} THEN 1 ELSE 0 END), 0) as answered,
            ISNULL(SUM(CASE WHEN ${isManagedByIvrExpr} THEN 1 ELSE 0 END), 0) as managedbyivr,
            ISNULL(SUM(CASE WHEN ${isMissedExpr} THEN 1 ELSE 0 END), 0) as missed,
            ISNULL(SUM(CASE WHEN c.recording_url IS NOT NULL AND LTRIM(RTRIM(c.recording_url)) <> '' AND c.recording_url NOT LIKE '%/' THEN 1 ELSE 0 END), 0) as with_recording,
            ISNULL(SUM(CASE WHEN (c.notes IS NOT NULL AND LTRIM(RTRIM(c.notes)) <> '') OR (c.outcome IS NOT NULL AND LTRIM(RTRIM(c.outcome)) <> '' AND LOWER(LTRIM(RTRIM(c.outcome))) <> 'new') THEN 1 ELSE 0 END), 0) as with_notes,
            ISNULL(SUM(${totalDurationExpr}), 0) as total_duration,
            ISNULL(AVG(CASE WHEN ISNULL(c.duration, 0) > 0 THEN CAST(c.duration AS FLOAT) ELSE NULL END), 0) as avg_duration,
            ISNULL(AVG(CAST(${ivrDurCol} AS FLOAT)), 0) as avg_ivr_duration,
            ISNULL(AVG(CAST(${ringDurCol} AS FLOAT)), 0) as avg_ring_duration,
            MIN(${istDateExpr}) as min_date,
            MAX(${istDateExpr}) as max_date
          ${baseFrom}
        `),
        bindQuery().query<{
          iso_date: Date;
          total: number;
          answered: number;
          managedbyivr: number;
          missed: number;
        }>(`
          SELECT
            ${istDateExpr} as iso_date,
            COUNT(1) as total,
            ISNULL(SUM(CASE WHEN ${isAnsweredExpr} THEN 1 ELSE 0 END), 0) as answered,
            ISNULL(SUM(CASE WHEN ${isManagedByIvrExpr} THEN 1 ELSE 0 END), 0) as managedbyivr,
            ISNULL(SUM(CASE WHEN ${isMissedExpr} THEN 1 ELSE 0 END), 0) as missed
          ${baseFrom}
          GROUP BY ${istDateExpr}
          ORDER BY ${istDateExpr} ASC
        `),
        bindQuery().query<{
          name: string;
          total: number;
          answered: number;
          managedbyivr: number;
          missed: number;
          avg_ivr_duration: number;
        }>(`
          SELECT
            ${flowColExpr} as name,
            COUNT(1) as total,
            ISNULL(SUM(CASE WHEN ${isAnsweredExpr} THEN 1 ELSE 0 END), 0) as answered,
            ISNULL(SUM(CASE WHEN ${isManagedByIvrExpr} THEN 1 ELSE 0 END), 0) as managedbyivr,
            ISNULL(SUM(CASE WHEN ${isMissedExpr} THEN 1 ELSE 0 END), 0) as missed,
            ISNULL(AVG(CAST(${ivrDurCol} AS FLOAT)), 0) as avg_ivr_duration
          ${baseFrom}
          GROUP BY ${flowColExpr}
          ORDER BY total DESC, answered DESC
        `),
        bindQuery().query<{
          name: string;
          total: number;
          answered: number;
          managedbyivr: number;
          missed: number;
        }>(`
          SELECT
            ${discColExpr} as name,
            COUNT(1) as total,
            ISNULL(SUM(CASE WHEN ${isAnsweredExpr} THEN 1 ELSE 0 END), 0) as answered,
            ISNULL(SUM(CASE WHEN ${isManagedByIvrExpr} THEN 1 ELSE 0 END), 0) as managedbyivr,
            ISNULL(SUM(CASE WHEN ${isMissedExpr} THEN 1 ELSE 0 END), 0) as missed
          ${baseFrom}
          GROUP BY ${discColExpr}
          ORDER BY total DESC
        `),
        bindQuery().query<{
          name: string;
          total: number;
          answered: number;
          managedbyivr: number;
          missed: number;
        }>(`
          SELECT
            ${noteStatusExpr} as name,
            COUNT(1) as total,
            ISNULL(SUM(CASE WHEN ${isAnsweredExpr} THEN 1 ELSE 0 END), 0) as answered,
            ISNULL(SUM(CASE WHEN ${isManagedByIvrExpr} THEN 1 ELSE 0 END), 0) as managedbyivr,
            ISNULL(SUM(CASE WHEN ${isMissedExpr} THEN 1 ELSE 0 END), 0) as missed
          ${baseFrom}
          GROUP BY ${noteStatusExpr}
          ORDER BY total DESC
        `),
        bindQuery().query<{
          ist_hour: number;
          total: number;
          answered: number;
          managedbyivr: number;
          missed: number;
        }>(`
          SELECT
            ${istHourExpr} as ist_hour,
            COUNT(1) as total,
            ISNULL(SUM(CASE WHEN ${isAnsweredExpr} THEN 1 ELSE 0 END), 0) as answered,
            ISNULL(SUM(CASE WHEN ${isManagedByIvrExpr} THEN 1 ELSE 0 END), 0) as managedbyivr,
            ISNULL(SUM(CASE WHEN ${isMissedExpr} THEN 1 ELSE 0 END), 0) as missed
          ${baseFrom}
          GROUP BY ${istHourExpr}
          ORDER BY ${istHourExpr} ASC
        `),
        bindQuery().query<{
          status: string | null;
          duration: number | null;
          assigned_to: string | null;
          agent_name: string | null;
          agent_ext: string | null;
          dialed_agents_json: string | null;
        }>(`
          SELECT
            c.status,
            c.duration,
            c.assigned_to,
            NULLIF(LTRIM(RTRIM(CONCAT(u.first_name, ' ', ISNULL(u.last_name, '')))), '') as agent_name,
            u.ivr_extension as agent_ext,
            ${cols.dialed_agents_json ? 'c.dialed_agents_json' : 'NULL'} as dialed_agents_json
          ${baseFrom}
        `),
      ]);

      const agentDirectory = await getMergedAgentDirectory(pool);

      // Aggregate per-agent call participation strictly over canonical IVR/CRM directory agents
      const agentStatsMap = new Map<
        string,
        { name: string; ext?: string; didNumber?: string; total: number; answered: number; missed: number }
      >();

      const recordCanonicalStat = (
        entry: AgentDirectoryEntry,
        isAns: boolean,
        seenKeys: Set<string>
      ) => {
        const key = entry.ext || getLast10Digits(entry.phone) || entry.userId || entry.name.toLowerCase();
        if (seenKeys.has(key)) {
          if (isAns) {
            const existingStat = agentStatsMap.get(key);
            if (existingStat) {
              // If already counted as missed in same call (e.g. self-transfer), upgrade to answered
              existingStat.answered += 1;
              existingStat.missed = Math.max(0, existingStat.missed - 1);
            }
          }
          return;
        }
        seenKeys.add(key);
        const prev = agentStatsMap.get(key) || {
          name: entry.name,
          ext: entry.ext,
          didNumber: entry.didNumber,
          total: 0,
          answered: 0,
          missed: 0,
        };
        prev.total += 1;
        if (isAns) prev.answered += 1;
        else prev.missed += 1;
        agentStatsMap.set(key, prev);
      };

      for (const row of agentRowsRes.recordset || []) {
        let parsedAgents: Array<{ name?: string; ext?: string; phone?: string; answered?: boolean }> = [];
        if (row.dialed_agents_json) {
          try {
            const arr = JSON.parse(row.dialed_agents_json);
            if (Array.isArray(arr)) parsedAgents = arr;
          } catch {}
        }
        const rowAnswered =
          ['answered', 'completed'].includes(String(row.status || '').toLowerCase()) || Number(row.duration || 0) > 0;

        const seenCallKeys = new Set<string>();
        if (parsedAgents.length > 0) {
          for (const ag of parsedAgents) {
            const cleanTokens = extractAgentNamesFromToken(String(ag?.name || ''));
            const subItems =
              cleanTokens.length > 0
                ? cleanTokens
                : [{ name: String(ag?.name || ''), transferredAway: false }];
            for (const sub of subItems) {
              const matched = canonicalizeAgentCandidate(
                { name: sub.name, ext: ag?.ext, phone: ag?.phone },
                agentDirectory.list
              );
              if (!matched) continue;
              recordCanonicalStat(matched, Boolean(ag?.answered) && !sub.transferredAway, seenCallKeys);
            }
          }
        }

        if (seenCallKeys.size === 0 && (row.assigned_to || row.agent_name || row.agent_ext)) {
          const matchedFallback =
            (row.assigned_to ? agentDirectory.byUserId.get(String(row.assigned_to)) : undefined) ||
            canonicalizeAgentCandidate(
              { name: row.agent_name, ext: row.agent_ext },
              agentDirectory.list
            );
          if (matchedFallback) {
            recordCanonicalStat(matchedFallback, rowAnswered, seenCallKeys);
          }
        }
      }

      const byAgent = Array.from(agentStatsMap.values()).sort(
        (a, b) => b.total - a.total || b.answered - a.answered || a.name.localeCompare(b.name)
      );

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
        answered: 0,
        managedbyivr: 0,
        missed: 0,
        with_recording: 0,
        with_notes: 0,
        total_duration: 0,
        avg_duration: 0,
        avg_ivr_duration: 0,
        avg_ring_duration: 0,
        min_date: null,
        max_date: null,
      };

      const answeredTotal = Number(s.answered || 0);
      const managedTotal = Number(s.managedbyivr || 0);
      const missedTotal = Number(s.missed || 0);

      const byStatus = [
        { status: 'Answered', total: answeredTotal },
        { status: 'Managed by IVR', total: managedTotal },
        { status: 'Missed', total: missedTotal },
      ].filter((x) => x.total > 0);

      const capitalizeLabel = (val: string) =>
        val === 'customer' ? 'Customer' : val === 'agent' ? 'Agent' : val;

      return {
        summary: {
          total: Number(s.total || 0),
          answered: answeredTotal,
          managedbyivr: managedTotal,
          missed: missedTotal,
          with_recording: Number(s.with_recording || 0),
          with_notes: Number(s.with_notes || 0),
          total_duration: Number(s.total_duration || 0),
          avg_duration: Math.round(Number(s.avg_duration || 0) * 10) / 10,
          avg_ivr_duration: Math.round(Number(s.avg_ivr_duration || 0) * 10) / 10,
          avg_ring_duration: Math.round(Number(s.avg_ring_duration || 0) * 10) / 10,
          min_date: s.min_date,
          max_date: s.max_date,
        },
        byDate: dateRes.recordset.map((r) => ({
          isoDate: new Date(r.iso_date).toISOString().slice(0, 10),
          label: formatDateLabel(r.iso_date),
          total: Number(r.total || 0),
          answered: Number(r.answered || 0),
          managedbyivr: Number(r.managedbyivr || 0),
          missed: Number(r.missed || 0),
        })),
        byStatus,
        byFlow: flowRes.recordset.map((r) => ({
          name: r.name,
          total: Number(r.total || 0),
          answered: Number(r.answered || 0),
          managedbyivr: Number(r.managedbyivr || 0),
          missed: Number(r.missed || 0),
          avgIvrDuration: Math.round(Number(r.avg_ivr_duration || 0) * 10) / 10,
        })),
        byDisconnectedBy: discRes.recordset.map((r) => ({
          name: capitalizeLabel(r.name),
          total: Number(r.total || 0),
          answered: Number(r.answered || 0),
          managedbyivr: Number(r.managedbyivr || 0),
          missed: Number(r.missed || 0),
        })),
        byNoteStatus: noteRes.recordset.map((r) => ({
          name: r.name,
          total: Number(r.total || 0),
          answered: Number(r.answered || 0),
          managedbyivr: Number(r.managedbyivr || 0),
          missed: Number(r.missed || 0),
        })),
        byAgent,
        byHour: hourRes.recordset.map((r) => ({
          hour: Number(r.ist_hour || 0),
          hourSlot: formatHourLabel(Number(r.ist_hour || 0)),
          total: Number(r.total || 0),
          answered: Number(r.answered || 0),
          managedbyivr: Number(r.managedbyivr || 0),
          missed: Number(r.missed || 0),
        })),
      };
    });

    sendSuccess(res, payload);
  } catch (err: any) {
    logger.error('Failed to load call analytics', { error: err?.message });
    sendError(res, err?.message || 'Failed to compute call analytics', 500);
  }
});

router.get('/', requirePermission('calling', 'history', 'view'), handleGetCallHistory);
router.get('/history', requirePermission('calling', 'history', 'view'), handleGetCallHistory);

// Synchronize Call Detail Records (CDR), Click2Call Logs, Dialer Logs & Recordings from https://api.ivrsolutions.in
router.post('/sync-logs', requirePermission('calling', 'history', 'view'), async (req: Request, res: Response) => {
  if (!req.user) { sendError(res, 'Not authenticated', 401); return; }

  try {
    const result = await syncIvrCallLogs({
      fromDate: req.body?.fromDate,
      toDate: req.body?.toDate,
      fullHistory: Boolean(req.body?.fullHistory),
    });
    filterOptionsCache.clear();

    sendSuccess(
      res,
      { syncedCount: result.syncedCount, insertedCount: result.insertedCount, updatedCount: result.updatedCount, totalFetched: result.totalFetched },
      `Successfully synced ${result.syncedCount} call records & recordings (${result.counts.cdr} CDR, ${result.counts.ctc} C2C, ${result.counts.dialer} Dialer)`
    );
  } catch (err: any) {
    sendError(res, 'Failed to sync call logs: ' + err.message, 500);
  }
});

// Register Webhook URL with IVR Solutions
router.post('/register-webhook', requirePermission('calling', 'ivr-settings', 'edit'), async (req: Request, res: Response) => {
  const defaultWebhookUrl = `${env.FRONTEND_URL.replace(/\/$/, '')}/api/v1/calls/webhook`;
  const webhookUrl = req.body.webhookUrl || defaultWebhookUrl;
  const secretKey = req.body.secretKey || process.env.IVR_WEBHOOK_SECRET || env.IVR_WEBHOOK_SECRET || undefined;
  const result = await ivrService.registerWebhook(webhookUrl, secretKey);
  if (result.success) {
    sendSuccess(res, result, result.message);
  } else {
    sendError(res, result.message, 400);
  }
});

function safeTimingCompare(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function verifyWebhookSignatureOrSecret(
  params: {
    rawBody?: string;
    body?: any;
    headers: Record<string, string | string[] | undefined>;
  },
  secrets: string[]
): { ok: boolean; status: number; reason?: string; method?: 'hmac' | 'shared_secret' } {
  const validSecrets = secrets.map((s) => s.trim()).filter((s) => s.length >= 6);
  if (validSecrets.length === 0) {
    return { ok: false, status: 401, reason: 'Webhook secret is not configured. Configure IVR_WEBHOOK_SECRET or an active webhook secret.' };
  }

  const getHeader = (name: string): string => {
    const v = params.headers[name] ?? params.headers[name.toLowerCase()];
    return Array.isArray(v) ? String(v[0] || '').trim() : String(v || '').trim();
  };

  const sigHeaderRaw =
    getHeader('x-ivr-signature') ||
    getHeader('x-ivrs-signature') ||
    getHeader('x-webhook-signature') ||
    getHeader('x-signature') ||
    getHeader('signature');

  const secretHeader =
    getHeader('x-webhook-secret') ||
    getHeader('x-ivr-secret') ||
    getHeader('authorization').replace(/^Bearer\s+/i, '').trim();

  if (!sigHeaderRaw && !secretHeader) {
    return { ok: false, status: 401, reason: 'Missing webhook authentication header (signature or secret required).' };
  }

  if (sigHeaderRaw) {
    const normalizedSig = sigHeaderRaw.replace(/^sha256=/i, '').toLowerCase();
    const rawCandidate = params.rawBody && params.rawBody.length > 0 ? params.rawBody : JSON.stringify(params.body ?? {});
    const jsonCandidate = JSON.stringify(params.body ?? {});

    for (const secret of validSecrets) {
      const hmacRaw = crypto.createHmac('sha256', secret).update(rawCandidate).digest('hex').toLowerCase();
      const hmacJson = crypto.createHmac('sha256', secret).update(jsonCandidate).digest('hex').toLowerCase();
      if (safeTimingCompare(normalizedSig, hmacRaw) || safeTimingCompare(normalizedSig, hmacJson)) {
        return { ok: true, status: 200, method: 'hmac' };
      }
    }
    return { ok: false, status: 403, reason: 'Invalid webhook HMAC signature.' };
  }

  for (const secret of validSecrets) {
    if (safeTimingCompare(secretHeader, secret)) {
      return { ok: true, status: 200, method: 'shared_secret' };
    }
  }
  return { ok: false, status: 403, reason: 'Invalid webhook secret credential.' };
}

const webhookPayloadSchema = z
  .object({
    call_id: z.union([z.string(), z.number()]).optional(),
    recordid: z.union([z.string(), z.number()]).optional(),
    logid: z.union([z.string(), z.number()]).optional(),
    unique_id: z.union([z.string(), z.number()]).optional(),
    CallId: z.union([z.string(), z.number()]).optional(),
    custom_id: z.string().optional(),
    event_id: z.union([z.string(), z.number()]).optional(),
    timestamp: z.union([z.string(), z.number()]).optional(),
    call_status: z.string().optional(),
    status: z.string().optional(),
    event: z.string().optional(),
    disposition: z.string().optional(),
    direction: z.string().optional(),
    call_type: z.string().optional(),
    did: z.string().optional(),
    did_no: z.string().optional(),
    did_number: z.string().optional(),
    client_no: z.string().optional(),
    customer_no: z.string().optional(),
    phone: z.string().optional(),
    caller_no: z.string().optional(),
    from: z.string().optional(),
    caller: z.string().optional(),
    to: z.string().optional(),
    ext_no: z.union([z.string(), z.number()]).optional(),
    agent_ext: z.union([z.string(), z.number()]).optional(),
    duration: z.union([z.number().int().min(0), z.string().regex(/^\d+$/)]).optional(),
    call_duration: z.union([z.number().int().min(0), z.string().regex(/^\d+$/)]).optional(),
    ivr_duration: z.union([z.number().int().min(0), z.string().regex(/^\d+$/)]).optional(),
    ring_duration: z.union([z.number().int().min(0), z.string().regex(/^\d+$/)]).optional(),
    recording_url: z.string().optional(),
    recording: z.string().optional(),
    record_file: z.string().optional(),
    dtmf_input: z.string().optional(),
    dtmf: z.string().optional(),
    disconnected_by: z.string().optional(),
    call_flow: z.string().optional(),
    last_flow: z.string().optional(),
  })
  .passthrough()
  .refine(
    (p) => Boolean(p.call_id || p.recordid || p.logid || p.unique_id || p.CallId || p.custom_id),
    { message: 'Malformed webhook payload: missing call identifier (call_id or custom_id)' }
  )
  .refine(
    (p) =>
      Boolean(
        p.call_status ||
          p.status ||
          p.event ||
          p.disposition ||
          p.recording_url ||
          p.recording ||
          p.record_file ||
          p.duration !== undefined ||
          p.call_duration !== undefined ||
          p.dtmf_input ||
          p.dtmf
      ),
    { message: 'Malformed webhook payload: missing event status or telemetry fields' }
  );

export function inferWebhookCallStatus(
  p: Record<string, any>,
  duration: number
): string {
  const explicit = p.call_status || p.status || p.event || p.disposition;
  if (explicit !== undefined && explicit !== null && String(explicit).trim() !== '') {
    return String(explicit).trim().toLowerCase();
  }
  if (duration > 0) return 'completed';
  const attended = String(p.attended_by || p.agent_name || '').trim();
  const hasCdrStamp = Boolean(p.recording_url || p.recording || p.record_file || p.call_time || p.sip_call_id);
  if (!attended && hasCdrStamp) return 'missed';
  return 'ringing';
}

// IVR Solutions Real-Time Webhook (Handles Inbound calls, Hangup events, DTMF, Recordings, and CDR updates)
export const handleWebhook = async (req: Request, res: Response) => {
  const pool = getPool();
  const payload = { ...(req.query || {}), ...(req.body && typeof req.body === 'object' ? req.body : {}) };

  // 1. Resolve configured secrets & verify webhook HMAC signature / shared secret
  const secrets: string[] = [];
  const envSecret = (process.env.IVR_WEBHOOK_SECRET || env.IVR_WEBHOOK_SECRET || '').trim();
  if (envSecret) secrets.push(envSecret);
  try {
    const [whRes, cfgRes, settRes] = await Promise.all([
      pool.request().query<{ secret_key: string | null }>('SELECT secret_key FROM ivr_webhooks WHERE is_active = 1 AND secret_key IS NOT NULL'),
      pool.request().query<{ webhook_secret: string | null }>('SELECT webhook_secret FROM ivr_configurations WHERE is_active = 1 AND webhook_secret IS NOT NULL'),
      pool.request().query<{ value: string | null }>("SELECT value FROM settings WHERE [key] = 'ivr_webhook_secret' AND value IS NOT NULL"),
    ]);
    for (const r of whRes.recordset) if (r.secret_key?.trim()) secrets.push(r.secret_key.trim());
    for (const r of cfgRes.recordset) if (r.webhook_secret?.trim()) secrets.push(r.webhook_secret.trim());
    for (const r of settRes.recordset) if (r.value?.trim()) secrets.push(r.value.trim());
  } catch {}

  const authCheck = verifyWebhookSignatureOrSecret(
    { rawBody: (req as any).rawBody, body: req.body, headers: req.headers },
    secrets
  );
  if (!authCheck.ok) {
    logger.warn('Rejected unauthenticated IVR webhook request', { status: authCheck.status, reason: authCheck.reason });
    res.status(authCheck.status).json({ received: false, error: authCheck.reason });
    return;
  }

  // 2. Replay protection: validate timestamp window (max 5 min old / 60s skew)
  const rawTs = req.headers['x-webhook-timestamp'] || payload.timestamp;
  if (rawTs !== undefined && rawTs !== null && String(rawTs).trim() !== '') {
    const strTs = String(rawTs).trim();
    const parsedMs = /^\d+$/.test(strTs)
      ? (strTs.length <= 10 ? Number(strTs) * 1000 : Number(strTs))
      : Date.parse(strTs);
    if (!Number.isFinite(parsedMs)) {
      res.status(400).json({ received: false, error: 'Invalid webhook timestamp format' });
      return;
    }
    const nowMs = Date.now();
    if (nowMs - parsedMs > WEBHOOK_REPLAY_WINDOW_MS || parsedMs - nowMs > 60_000) {
      res.status(401).json({ received: false, error: 'Webhook replay timestamp outside allowed 5-minute window' });
      return;
    }
  }

  // 3. Validate webhook payload schema strictly
  const parsedPayload = webhookPayloadSchema.safeParse(payload);
  if (!parsedPayload.success) {
    res.status(400).json({
      received: false,
      error: parsedPayload.error.issues[0]?.message || 'Malformed webhook payload',
    });
    return;
  }

  const p = parsedPayload.data as Record<string, any>;
  const did = (p.did || p.did_no || p.did_number || '').toString().trim();
  const rawClient = (p.client_no || p.customer_no || p.phone || p.caller_no || p.from || p.caller || '').toString().trim();
  const extNo = (p.ext_no ?? p.agent_ext ?? p.outgoing_ext ?? '').toString().trim();
  const attendedBy = (p.attended_by ?? p.agent_name ?? '').toString().trim();
  const agentPhone = (p.agent_no ?? p.agent_phone ?? '').toString().trim();
  const directionRaw = (p.direction || (String(p.call_type || '').toLowerCase().includes('out') ? 'outbound' : 'inbound')).toString().toLowerCase();
  const direction = directionRaw.includes('out') ? 'outbound' : 'inbound';
  const callerNumber = direction === 'outbound' ? (extNo || did || p.caller_no || '').toString().trim() : rawClient;
  const customerNumber = direction === 'outbound' ? rawClient : (did || p.to || '').toString().trim();
  const contactLookupPhone = direction === 'outbound' ? customerNumber : callerNumber;
  const ivrCallId = p.recordid ?? p.logid ?? p.call_id ?? p.unique_id ?? p.CallId ?? null;
  const customId = p.custom_id ? String(p.custom_id).trim() : null;
  const duration = typeof p.duration === 'number'
    ? p.duration
    : parseInt(String(p.answer_duration ?? p.duration ?? p.call_duration ?? '0'), 10) || 0;
  const ivrDuration = parseInt(String(p.ivr_duration ?? p.ivr_dur ?? p.ivr_time ?? '0'), 10) || 0;
  const ringDuration = parseInt(String(p.ring_duration ?? p.ring_dur ?? p.ring_time ?? '0'), 10) || 0;
  const rawTotalDuration = parseInt(String(p.total_duration ?? '0'), 10) || 0;
  const totalDuration = rawTotalDuration > 0 ? rawTotalDuration : ivrDuration + ringDuration + duration;
  const rawRec = String(p.recording_url || p.recording || p.record_file || '').trim();
  const recordingUrl = rawRec && !/\/$/i.test(rawRec) ? rawRec : null;
  const status = inferWebhookCallStatus(p, duration);
  const callType = (p.call_type || (direction === 'inbound' ? 'Incoming' : 'Outgoing')).toString();
  const dtmfInput = p.dtmf_input || p.dtmf || null;
  const rawDisc = (p.disconnected_by || p.hangup_by || p.disconnect_by || p.terminated_by || '').toString().trim();
  const disconnectedBy = rawDisc && rawDisc !== '-' ? rawDisc : null;
  const rawFlow = (p.last_flow || p.call_flow || p.call_flow_name || p.flow_name || p.route_name || '').toString().trim();
  const callFlowName = rawFlow && rawFlow !== '-' ? rawFlow : null;
  const diversionNumber = (p.diversion_number || p.diversion_no || p.diversion || p.forwarded_to || '').toString().trim() || null;
  const webhookTranscript = (p.transcript || p.call_transcript || p.transcript_text || '').toString().trim() || null;
  const webhookTag = (p.call_tag || p.tag || '').toString().trim() || null;
  const webhookOutcome = (p.note_status || p.outcome || '').toString().trim() || null;
  const webhookNotes = (p.notes || p.note || p.remarks || '').toString().trim() || null;
  const rawCallTime = p.call_time || p.start_time;
  const parseWebhookTimestamp = (val: unknown): Date => {
    const s = String(val || '').trim();
    if (!s) return new Date();
    // If bare date/time without TZ offset (e.g. '2026-12-21 14:00:46'), interpret as IST (+05:30)
    const normalized = /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(:\d{2})?$/.test(s)
      ? `${s.replace(' ', 'T')}${s.length === 16 ? ':00' : ''}+05:30`
      : s;
    const d = new Date(normalized);
    return Number.isNaN(d.getTime()) ? new Date() : d;
  };
  const initiatedAt = rawCallTime ? parseWebhookTimestamp(rawCallTime) : new Date();

  // 4. Idempotent duplicate event protection (same event_id or exact call event fingerprint)
  const nowTs = Date.now();
  for (const [k, exp] of processedWebhookEvents.entries()) {
    if (exp <= nowTs) processedWebhookEvents.delete(k);
  }
  const dedupSource = p.event_id
    ? `event:${String(p.event_id)}`
    : JSON.stringify({
        ivrCallId: ivrCallId ? String(ivrCallId) : null,
        customId,
        status,
        duration,
        recordingUrl,
        dtmfInput,
        extNo,
      });
  const dedupHash = crypto.createHash('sha256').update(dedupSource).digest('hex');
  if (processedWebhookEvents.has(dedupHash)) {
    res.status(200).json({ received: true, duplicate: true });
    return;
  }

  try {
    // Match assigned agent across extension, 3-digit suffix, attended_by (phone/name/ext), and agent phone
    const webhookDialedExts: string[] = [];
    for (let i = 1; i <= 5; i++) {
      const val = String(p[`extn_${i}_phone`] || p[`extn_${i}`] || '').trim();
      if (val && !webhookDialedExts.includes(val)) webhookDialedExts.push(val);
    }
    if (extNo && !webhookDialedExts.includes(extNo)) webhookDialedExts.push(extNo);
    if (agentPhone && !webhookDialedExts.includes(agentPhone)) webhookDialedExts.push(agentPhone);

    let matchedAgentId: string | null = null;
    let matchedAgentName: string | null = null;
    let matchedAgentExt: string | null = extNo || null;
    let dialedAgentsJson: string | null = null;
    if (extNo || attendedBy || agentPhone || webhookDialedExts.length > 0) {
      const [usersRes, ivrAgents] = await Promise.all([
        pool.request().query<SyncAgentCandidate>(
          'SELECT id, first_name, last_name, phone, ivr_agent_id, ivr_extension FROM users WHERE deleted_at IS NULL AND is_active = 1'
        ),
        ivrService.getAgents().catch(() => [] as IvrProviderAgent[]),
      ]);
      const users = usersRes.recordset || [];
      matchedAgentId = resolveCallAgentUserId({ agentExtension: extNo, agentNumber: agentPhone, attendedBy }, users);
      if (matchedAgentId) {
        const matchedUser = users.find((u) => u.id === matchedAgentId);
        if (matchedUser) {
          matchedAgentName = `${matchedUser.first_name || ''} ${matchedUser.last_name || ''}`.trim() || null;
          matchedAgentExt = matchedUser.ivr_extension || matchedAgentExt;
        }
      }
      const resolvedDialed = resolveDialedAgents(
        {
          dialedExtensions: webhookDialedExts,
          attendedBy,
          agentExtension: extNo,
          agentNumber: agentPhone,
          status,
        },
        users,
        ivrAgents
      );
      if (resolvedDialed.length > 0) {
        dialedAgentsJson = JSON.stringify(resolvedDialed);
      }
    }

    // 5. Correlate existing call: custom_id UUID -> calls.id, OR ivr_call_id -> calls.ivr_call_id
    let existingRow: { id: string; assigned_to: string; status: string } | undefined;
    if (customId) {
      if (!isUuid(customId)) {
        res.status(404).json({ received: false, error: 'Unknown call ID (invalid custom_id)' });
        return;
      }
      const byCustomId = await pool
        .request()
        .input('id', sql.UniqueIdentifier, customId)
        .query<{ id: string; assigned_to: string; status: string }>('SELECT id, assigned_to, status FROM calls WHERE id = @id');
      existingRow = byCustomId.recordset[0];
      if (!existingRow) {
        res.status(404).json({ received: false, error: 'Unknown call ID' });
        return;
      }
    } else if (ivrCallId) {
      const byProviderId = await pool
        .request()
        .input('ivr_call_id', sql.NVarChar, String(ivrCallId))
        .query<{ id: string; assigned_to: string; status: string }>('SELECT id, assigned_to, status FROM calls WHERE ivr_call_id = @ivr_call_id');
      existingRow = byProviderId.recordset[0];
    }

    // Correlate webhook events that arrive with a sip/temp call_id when a canonical row already exists within ±300s
    if (!existingRow && contactLookupPhone) {
      const l10Phone = getLast10(contactLookupPhone);
      if (l10Phone.length >= 7) {
        const byPhoneWindow = await pool
          .request()
          .input('p10', sql.NVarChar, `%${l10Phone}`)
          .input('dir', sql.NVarChar, direction)
          .input('initAt', sql.DateTime2, initiatedAt)
          .query<{ id: string; assigned_to: string; status: string }>(`
            SELECT TOP 1 id, assigned_to, status
            FROM calls
            WHERE direction = @dir
              AND (caller_number LIKE @p10 OR customer_number LIKE @p10)
              AND ABS(DATEDIFF(second, initiated_at, @initAt)) <= 300
            ORDER BY CASE WHEN ivr_call_id NOT LIKE '%[^0-9]%' THEN 0 ELSE 1 END ASC,
                     ABS(DATEDIFF(second, initiated_at, @initAt)) ASC
          `);
        existingRow = byPhoneWindow.recordset[0];
      }
    }

    const cols = await getCallsColumnSupport();
    const bindOptionalWebhookInputs = (
      reqDb: ReturnType<typeof pool.request>,
      optionalFields: Array<{ col: keyof CallsColumnSupport; type: any; value: any }>
    ) => {
      for (const f of optionalFields) {
        if (cols[f.col]) reqDb.input(f.col, f.type, f.value);
      }
      return reqDb;
    };

    if (existingRow) {
      const callRecordId = existingRow.id;
      const currStatus = (existingRow.status || '').toLowerCase();
      const isTerminalStatus = (s: string, dur: number) =>
        ['completed', 'ended', 'missed', 'failed', 'hangup'].includes(s) || (s === 'answered' && dur > 0);
      const isTerminalCurrent = ['completed', 'ended', 'missed', 'failed', 'hangup'].includes(currStatus);
      const isNonTerminalIncoming = ['initiated', 'ringing', 'in-progress', 'active', 'live'].includes(status);
      const effectiveStatus = isTerminalCurrent && isNonTerminalIncoming ? currStatus : status;
      const endedAt = isTerminalStatus(effectiveStatus, duration) ? new Date() : null;

      const updateSets: string[] = [
        `ivr_call_id = CASE
          WHEN @ivr_call_id IS NOT NULL AND (
            ivr_call_id IS NULL OR ivr_call_id = '' OR ivr_call_id LIKE 'dryrun[_]%' OR ivr_call_id LIKE 'c2c[_]%' OR ivr_call_id LIKE 'cc[_]%'
          ) THEN @ivr_call_id
          ELSE COALESCE(NULLIF(ivr_call_id, ''), @ivr_call_id)
        END`,
        'status = @status',
        'duration = CASE WHEN @duration > 0 THEN @duration ELSE duration END',
        'recording_url = ISNULL(@recording_url, recording_url)',
        "outcome = COALESCE(NULLIF(outcome, ''), @outcome)",
        "notes = COALESCE(NULLIF(notes, ''), @notes)",
        'assigned_to = COALESCE(@assigned_to, assigned_to)',
        'ended_at = ISNULL(@ended_at, ended_at)',
      ];
      const optionalUpdates: Array<{ col: keyof CallsColumnSupport; type: any; value: any; expr: string }> = [
        { col: 'ivr_duration', type: sql.Int, value: ivrDuration, expr: 'ivr_duration = CASE WHEN @ivr_duration > 0 THEN @ivr_duration ELSE ivr_duration END' },
        { col: 'ring_duration', type: sql.Int, value: ringDuration, expr: 'ring_duration = CASE WHEN @ring_duration > 0 THEN @ring_duration ELSE ring_duration END' },
        { col: 'total_duration', type: sql.Int, value: totalDuration, expr: 'total_duration = CASE WHEN @total_duration > 0 THEN @total_duration ELSE total_duration END' },
        { col: 'dtmf_input', type: sql.NVarChar, value: dtmfInput, expr: 'dtmf_input = ISNULL(@dtmf_input, dtmf_input)' },
        { col: 'disconnected_by', type: sql.NVarChar, value: disconnectedBy, expr: 'disconnected_by = ISNULL(@disconnected_by, disconnected_by)' },
        { col: 'call_flow_name', type: sql.NVarChar, value: callFlowName, expr: 'call_flow_name = ISNULL(@call_flow_name, call_flow_name)' },
        { col: 'diversion_number', type: sql.NVarChar, value: diversionNumber, expr: 'diversion_number = ISNULL(@diversion_number, diversion_number)' },
        { col: 'transcript', type: sql.NVarChar, value: webhookTranscript, expr: 'transcript = ISNULL(@transcript, transcript)' },
        { col: 'call_tag', type: sql.NVarChar, value: webhookTag, expr: "call_tag = COALESCE(NULLIF(call_tag, ''), @call_tag)" },
        { col: 'dialed_agents_json', type: sql.NVarChar, value: dialedAgentsJson, expr: 'dialed_agents_json = COALESCE(@dialed_agents_json, dialed_agents_json)' },
      ];
      for (const u of optionalUpdates) {
        if (cols[u.col]) updateSets.push(u.expr);
      }

      const updateReq = pool
        .request()
        .input('id', sql.UniqueIdentifier, callRecordId)
        .input('ivr_call_id', sql.NVarChar, ivrCallId ? String(ivrCallId) : null)
        .input('status', sql.NVarChar, effectiveStatus)
        .input('duration', sql.Int, duration)
        .input('recording_url', sql.NVarChar, recordingUrl)
        .input('outcome', sql.NVarChar, webhookOutcome)
        .input('notes', sql.NVarChar, webhookNotes)
        .input('assigned_to', sql.UniqueIdentifier, matchedAgentId || existingRow.assigned_to || null)
        .input('ended_at', sql.DateTime2, endedAt);
      bindOptionalWebhookInputs(updateReq, optionalUpdates);

      await updateReq.query(`UPDATE calls SET ${updateSets.join(',\n              ')} WHERE id = @id`);

      processedWebhookEvents.set(dedupHash, nowTs + WEBHOOK_DEDUP_TTL_MS);

      try {
        await pool
          .request()
          .input('log_type', sql.NVarChar, 'Webhook')
          .input('endpoint', sql.NVarChar, '/api/v1/calls/webhook')
          .input('method', sql.NVarChar, req.method)
          .input('request_payload', sql.NVarChar, JSON.stringify(p).slice(0, 4000))
          .input('response_payload', sql.NVarChar, JSON.stringify({ received: true, updated: true, callId: callRecordId }))
          .input('status_code', sql.Int, 200)
          .query(`
            INSERT INTO ivr_api_logs (log_type, endpoint, method, request_payload, response_payload, status_code)
            VALUES (@log_type, @endpoint, @method, @request_payload, @response_payload, @status_code)
          `);
      } catch {}

      const eventPayload = {
        id: callRecordId,
        ivr_call_id: ivrCallId,
        direction,
        call_type: callType,
        did_number: did,
        caller_number: callerNumber,
        customer_number: customerNumber,
        agent_name: matchedAgentName,
        agent_extension: matchedAgentExt,
        status: effectiveStatus,
        duration,
        recording_url: recordingUrl,
        dtmf_input: dtmfInput,
        initiated_at: initiatedAt.toISOString(),
      };
      await invalidateCallAnalyticsCache();
      broadcastCallEvent(eventPayload, matchedAgentId || existingRow.assigned_to);
      void ivrService.dispatchOutgoingWebhooks(`call.${effectiveStatus}`, eventPayload);

      res.status(200).json({ received: true, updated: true, outOfOrderIgnored: isTerminalCurrent && isNonTerminalIncoming });
      return;
    }

    // 6. Unknown outbound call update or webhook without inbound DID + caller context -> reject 404 (no orphan rows)
    if (direction === 'outbound' || !ivrCallId || (!rawClient && !did)) {
      res.status(404).json({ received: false, error: 'Unknown call ID' });
      return;
    }

    // 7. Genuine new inbound call with valid ivrCallId + party numbers
    const searchDigits = getLast10(contactLookupPhone);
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

    let isBlocked = false;
    if (searchDigits.length >= 7) {
      const bRes = await pool
        .request()
        .input('phone', sql.NVarChar, searchDigits)
        .query<{ id: string }>("SELECT TOP 1 id FROM ivr_blocked_numbers WHERE is_active = 1 AND phone LIKE '%' + @phone");
      isBlocked = Boolean(bRes.recordset[0]);
    }

    const insertEndedAt = ['completed', 'ended', 'missed', 'failed', 'hangup'].includes(status) || (status === 'answered' && duration > 0) ? new Date() : null;
    const insertCols = [
      'ivr_call_id',
      'caller_number',
      'customer_number',
      'direction',
      'status',
      'duration',
      'recording_url',
      'outcome',
      'notes',
      'lead_id',
      'customer_id',
      'assigned_to',
      'initiated_at',
      'ended_at',
    ];
    const optionalInserts: Array<{ col: keyof CallsColumnSupport; type: any; value: any }> = [
      { col: 'did_number', type: sql.NVarChar, value: did || null },
      { col: 'call_type', type: sql.NVarChar, value: callType },
      { col: 'ivr_duration', type: sql.Int, value: ivrDuration },
      { col: 'ring_duration', type: sql.Int, value: ringDuration },
      { col: 'total_duration', type: sql.Int, value: totalDuration },
      { col: 'dtmf_input', type: sql.NVarChar, value: dtmfInput },
      { col: 'disconnected_by', type: sql.NVarChar, value: disconnectedBy },
      { col: 'call_flow_name', type: sql.NVarChar, value: callFlowName },
      { col: 'diversion_number', type: sql.NVarChar, value: diversionNumber },
      { col: 'transcript', type: sql.NVarChar, value: webhookTranscript },
      { col: 'dialed_agents_json', type: sql.NVarChar, value: dialedAgentsJson },
      { col: 'call_tag', type: sql.NVarChar, value: isBlocked ? 'Blocked' : webhookTag },
    ];
    for (const f of optionalInserts) {
      if (cols[f.col]) insertCols.push(f.col);
    }

    const insertReq = pool
      .request()
      .input('ivr_call_id', sql.NVarChar, String(ivrCallId))
      .input('caller_number', sql.NVarChar, callerNumber || null)
      .input('customer_number', sql.NVarChar, customerNumber || null)
      .input('direction', sql.NVarChar, direction)
      .input('status', sql.NVarChar, status)
      .input('duration', sql.Int, duration)
      .input('recording_url', sql.NVarChar, recordingUrl)
      .input('outcome', sql.NVarChar, webhookOutcome)
      .input('notes', sql.NVarChar, webhookNotes)
      .input('lead_id', sql.UniqueIdentifier, match?.type === 'lead' ? match.id : null)
      .input('customer_id', sql.UniqueIdentifier, match?.type === 'customer' ? match.id : null)
      .input('assigned_to', sql.UniqueIdentifier, matchedAgentId)
      .input('initiated_at', sql.DateTime2, initiatedAt)
      .input('ended_at', sql.DateTime2, insertEndedAt);
    bindOptionalWebhookInputs(insertReq, optionalInserts);

    const inserted = await insertReq.query<{ id: string }>(`
        INSERT INTO calls (${insertCols.join(', ')})
        OUTPUT INSERTED.id
        VALUES (${insertCols.map((c) => `@${c}`).join(', ')})
      `);

    processedWebhookEvents.set(dedupHash, nowTs + WEBHOOK_DEDUP_TTL_MS);

    try {
      await pool
        .request()
        .input('log_type', sql.NVarChar, 'Webhook')
        .input('endpoint', sql.NVarChar, '/api/v1/calls/webhook')
        .input('method', sql.NVarChar, req.method)
        .input('request_payload', sql.NVarChar, JSON.stringify(p).slice(0, 4000))
        .input('response_payload', sql.NVarChar, JSON.stringify({ received: true, inserted: true, callId: inserted.recordset[0]?.id }))
        .input('status_code', sql.Int, 200)
        .query(`
          INSERT INTO ivr_api_logs (log_type, endpoint, method, request_payload, response_payload, status_code)
          VALUES (@log_type, @endpoint, @method, @request_payload, @response_payload, @status_code)
        `);
    } catch {}

    const eventPayload = {
      id: inserted.recordset[0]?.id,
      ivr_call_id: ivrCallId,
      direction,
      call_type: callType,
      did_number: did,
      caller_number: callerNumber,
      customer_number: customerNumber,
      contact_name: match?.name || contactLookupPhone,
      agent_name: matchedAgentName,
      agent_extension: matchedAgentExt,
      status,
      duration,
      recording_url: recordingUrl,
      initiated_at: initiatedAt.toISOString(),
    };
    await invalidateCallAnalyticsCache();
    broadcastCallEvent(eventPayload, matchedAgentId);
    void ivrService.dispatchOutgoingWebhooks(`call.${status}`, eventPayload);

    res.status(200).json({ received: true, inserted: true, callId: inserted.recordset[0]?.id });
  } catch (err: any) {
    logger.error('IVR Webhook processing error', { error: err.message });
    res.status(500).json({ received: false, error: 'Webhook processing error' });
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
