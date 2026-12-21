import axios from 'axios';
import { getPool } from '../config/database';
import { env } from '../config/environment';
import { logger } from '../utils/logger';
import { extractAgentNamesFromToken, stripPortalDurationAndTransferNoise } from '../utils/agentDirectory';

export interface PortalCredentials {
  url: string;
  email: string;
  password: string;
  configured: boolean;
}

export interface PortalDialedAgent {
  agentName: string;
  answered: boolean;
}

export interface PortalCallEnrichment {
  recordId: string;
  direction: 'inbound' | 'outbound';
  isClick2Call?: boolean;
  customerAnswered?: boolean;
  phone: string | null;
  callFlowName: string | null;
  statusOutcome: 'answered' | 'missed' | 'managedbyivr';
  dialedAgents: PortalDialedAgent[];
  noteStatus: string | null;
  remark: string | null;
  followupAt: string | null;
  ivrDuration: number | null;
  ringDuration: number | null;
  answerDuration: number | null;
  totalDuration: number | null;
  disconnectedBy: string | null;
  callTag: string | null;
  diversionNumber: string | null;
  recordingUrl: string | null;
  callTimeIso: string | null;
}

export interface PortalSettingsSnapshot {
  allowAllIps: boolean;
  allowedIps: Array<{ name: string; ip: string; externalId?: string }>;
  permissionGroups: Array<{ groupName: string; externalId?: string }>;
  smtpConfigs: Array<{ name: string; host: string; username: string; encryption: string; status: string }>;
  notifications: {
    missed: { enabled: boolean; sendTo: string; channel: string };
    received: { enabled: boolean; sendTo: string; channel: string };
    managed_by_ivr: { enabled: boolean; sendTo: string; channel: string };
    ai_conversation: { enabled: boolean; sendTo: string; channel: string };
  };
  noteStatuses: Array<{ externalId?: string; statusName: string; askDatetime: boolean }>;
  callTags: Array<{ externalId?: string; tagName: string }>;
  flowTagMappings: Array<{
    flowId: string;
    flowName: string;
    missedTag: string | null;
    connectedTag: string | null;
    managedTag: string | null;
  }>;
  analysisPrompt: string | null;
  afterCallActions: Array<{
    channel: string;
    triggerStatus: string;
    name: string;
    actionType: string;
    status: string;
  }>;
  dailyReport: { enabled: boolean; sendTo: string; otherEmails: string };
  dedicatedAgent: {
    enabled: boolean;
    preferences: {
      addedByAdmin: number;
      incomingCall: number;
      outgoingCall: number;
      clickToCall: number;
    };
  };
  apiTokenMasked: string | null;
}

const MONTHS_MAP: Record<string, number> = {
  january: 0,
  february: 1,
  march: 2,
  april: 3,
  may: 4,
  june: 5,
  july: 6,
  august: 7,
  september: 8,
  october: 9,
  november: 10,
  december: 11,
};

export function decodeHtmlEntities(input: string): string {
  if (!input) return '';
  return input
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#0*39;/gi, "'")
    .replace(/&apos;/gi, "'")
    .replace(/&nbsp;/gi, ' ');
}

export function stripHtml(input: string): string {
  if (!input) return '';
  return decodeHtmlEntities(input.replace(/<[^>]+>/g, ' '))
    .replace(/[ \t]+/g, ' ')
    .trim();
}

export function parseDurationTextToSeconds(input: unknown): number | null {
  if (input === null || input === undefined) return null;
  if (typeof input === 'number' && Number.isFinite(input)) return Math.max(0, Math.round(input));
  const raw = String(input).trim();
  if (!raw || raw === '-' || raw === '--') return null;
  if (/^\d+$/.test(raw)) return parseInt(raw, 10);

  let total = 0;
  let matched = false;
  const hr = raw.match(/(\d+)\s*(?:hr|hrs|hour|hours)/i);
  const min = raw.match(/(\d+)\s*(?:min|mins|minute|minutes)/i);
  const sec = raw.match(/(\d+)\s*(?:sec|secs|second|seconds)/i);
  if (hr) {
    total += parseInt(hr[1], 10) * 3600;
    matched = true;
  }
  if (min) {
    total += parseInt(min[1], 10) * 60;
    matched = true;
  }
  if (sec) {
    total += parseInt(sec[1], 10);
    matched = true;
  }
  return matched ? total : null;
}

export function parseStatusHtml(
  statusHtml: string,
  direction: 'inbound' | 'outbound',
  fallbackAgentName?: string
): { outcome: 'answered' | 'missed' | 'managedbyivr'; dialedAgents: PortalDialedAgent[] } {
  const html = String(statusHtml || '');
  const plain = stripHtml(html);

  let outcome: 'answered' | 'missed' | 'managedbyivr' = 'missed';
  if (/managed\s+by\s+ivr/i.test(plain)) {
    outcome = 'managedbyivr';
  } else if (/\banswered\b/i.test(plain)) {
    outcome = 'answered';
  } else {
    outcome = 'missed';
  }

  const dialedAgents: PortalDialedAgent[] = [];
  if (outcome === 'managedbyivr') {
    return { outcome, dialedAgents };
  }

  const byMatch = html.match(/\bby\b([\s\S]*)$/i);
  const rawAgentsSegment = byMatch ? byMatch[1] : '';
  // Preserve <del>...</del> tags while stripping outer anchor/span tags, and remove parenthetical durations before comma split
  const agentsSegment = stripPortalDurationAndTransferNoise(
    rawAgentsSegment.replace(/<(?!\/?del\b)[^>]+>/gi, ' ')
  );

  const pushAgentToken = (rawToken: string, canBeAnswered: boolean) => {
    const parsedTokens = extractAgentNamesFromToken(rawToken);
    for (const pt of parsedTokens) {
      dialedAgents.push({
        agentName: pt.name,
        answered: canBeAnswered && !pt.transferredAway && outcome === 'answered',
      });
    }
  };

  if (agentsSegment) {
    // Preserve ring order while respecting <del>Name</del> for missed/unanswered ring attempts
    const tokenRegex = /<del[^>]*>([\s\S]*?)<\/del>|([^<,]+)/gi;
    let match: RegExpExecArray | null;
    while ((match = tokenRegex.exec(agentsSegment)) !== null) {
      if (match[1] !== undefined) {
        const name = stripHtml(match[1]);
        if (name) pushAgentToken(name, false);
      } else if (match[2] !== undefined) {
        const cleaned = decodeHtmlEntities(match[2]).replace(/^[,;\s]+|[,;\s]+$/g, '').trim();
        if (cleaned && !/^javascript:/i.test(cleaned)) {
          pushAgentToken(cleaned, true);
        }
      }
    }
  } else if (direction === 'outbound' && fallbackAgentName) {
    const cleanAgent = stripHtml(fallbackAgentName);
    if (cleanAgent) {
      pushAgentToken(cleanAgent, true);
    }
  }

  return { outcome, dialedAgents };
}

export function parsePortalCallTime(rawTime: string): string | null {
  const clean = stripHtml(rawTime);
  if (!clean) return null;
  // Format: "05:58pm 14 December" or "02:36pm 14 December 2026"
  const m = clean.match(/^(\d{1,2}):(\d{2})\s*(am|pm)\s+(\d{1,2})\s+([A-Za-z]+)(?:\s+(\d{4}))?/i);
  if (!m) return null;
  let hour = parseInt(m[1], 10);
  const minute = parseInt(m[2], 10);
  const ampm = m[3].toLowerCase();
  const day = parseInt(m[4], 10);
  const monthIdx = MONTHS_MAP[m[5].toLowerCase()];
  if (monthIdx === undefined) return null;
  if (ampm === 'pm' && hour < 12) hour += 12;
  if (ampm === 'am' && hour === 12) hour = 0;

  const nowIst = new Date(Date.now() + 5.5 * 3600 * 1000);
  let year = m[6] ? parseInt(m[6], 10) : nowIst.getUTCFullYear();
  if (!m[6] && monthIdx > nowIst.getUTCMonth() + 2) {
    year -= 1;
  }

  const mm = String(monthIdx + 1).padStart(2, '0');
  const dd = String(day).padStart(2, '0');
  const hh = String(hour).padStart(2, '0');
  const minStr = String(minute).padStart(2, '0');
  const dt = new Date(`${year}-${mm}-${dd}T${hh}:${minStr}:00+05:30`);
  return Number.isNaN(dt.getTime()) ? null : dt.toISOString();
}

export function extractCallStatusBadgeText(statusCell: string): string | null {
  const withoutSmall = String(statusCell || '').replace(/<small\b(?:[^>"']|"[^"]*"|'[^']*')*>[\s\S]*?<\/small>/gi, '');
  const spanMatch = withoutSmall.match(/<span\b(?:[^>"']|"[^"]*"|'[^']*')*>([\s\S]*?)<\/span>/i);
  const raw = spanMatch ? stripHtml(spanMatch[1]) : stripHtml(withoutSmall);
  const clean = raw.replace(/\s+/g, ' ').trim();
  if (!clean || clean === '-') return null;
  return clean.slice(0, 95);
}

function toUsDateRange(fromDate?: string, toDate?: string): string {
  const fmt = (iso: string): string => {
    const parts = iso.slice(0, 10).split('-');
    if (parts.length !== 3) return iso;
    return `${parts[1]}/${parts[2]}/${parts[0]}`;
  };
  const now = new Date(Date.now() + 5.5 * 3600 * 1000);
  const endIso = toDate || now.toISOString().slice(0, 10);
  const startDt = new Date(now.getTime() - 14 * 86400000);
  const startIso = fromDate || startDt.toISOString().slice(0, 10);
  return `${fmt(startIso)} - ${fmt(endIso)}`;
}

function extractAttr(tagOrHtml: string, attrName: string): string | null {
  const re = new RegExp(`${attrName}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i');
  const m = tagOrHtml.match(re);
  if (!m) return null;
  const raw = m[1] !== undefined ? m[1] : m[2] || '';
  const decoded = decodeHtmlEntities(raw).trim();
  return decoded || null;
}

class IVRPortalSyncService {
  private sessionCache: {
    cacheKey: string;
    cookieHeader: string;
    expiresAt: number;
  } | null = null;

  async getCredentials(): Promise<PortalCredentials> {
    let url = (env.IVR_PORTAL_URL || '').trim();
    let email = (env.IVR_PORTAL_EMAIL || '').trim();
    let password = (env.IVR_PORTAL_PASSWORD || '').trim();

    try {
      const pool = getPool();
      const res = await pool.request().query(`
        SELECT [key], value FROM settings
        WHERE [key] IN ('ivr_portal_url', 'ivr_portal_email', 'ivr_portal_password')
      `);
      for (const row of res.recordset) {
        const k = String(row.key || '').trim();
        const v = String(row.value || '').trim();
        if (!v) continue;
        if (k === 'ivr_portal_url') url = v;
        if (k === 'ivr_portal_email') email = v;
        if (k === 'ivr_portal_password') password = v;
      }
    } catch {
      // Fall back to environment values when DB isn't ready
    }

    url = url.replace(/\/+$/, '');
    return {
      url,
      email,
      password,
      configured: Boolean(url && email && password),
    };
  }

  invalidateSession(): void {
    this.sessionCache = null;
  }

  private async authenticate(forceRefresh = false): Promise<{ url: string; cookieHeader: string } | null> {
    const creds = await this.getCredentials();
    if (!creds.configured) return null;

    const cacheKey = `${creds.url}|${creds.email}|${creds.password}`;
    if (
      !forceRefresh &&
      this.sessionCache &&
      this.sessionCache.cacheKey === cacheKey &&
      this.sessionCache.expiresAt > Date.now()
    ) {
      return { url: creds.url, cookieHeader: this.sessionCache.cookieHeader };
    }

    const cookieMap = new Map<string, string>();
    const absorbCookies = (hdrs?: string[]) => {
      for (const item of hdrs || []) {
        const firstSemi = item.indexOf(';');
        const kv = firstSemi >= 0 ? item.slice(0, firstSemi) : item;
        const eq = kv.indexOf('=');
        if (eq > 0) {
          cookieMap.set(kv.slice(0, eq).trim(), kv.slice(eq + 1).trim());
        }
      }
    };

    const serializeCookies = () =>
      Array.from(cookieMap.entries())
        .map(([k, v]) => `${k}=${v}`)
        .join('; ');

    const loginPage = await axios.get(`${creds.url}/login`, { timeout: 15000 });
    absorbCookies(loginPage.headers['set-cookie']);

    const body = new URLSearchParams({
      email: creds.email,
      password: creds.password,
    }).toString();

    const loginRes = await axios.post(`${creds.url}/login`, body, {
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Cookie: serializeCookies(),
        Referer: `${creds.url}/login`,
      },
      maxRedirects: 0,
      validateStatus: () => true,
      timeout: 15000,
    });
    absorbCookies(loginRes.headers['set-cookie']);

    const location = String(loginRes.headers.location || '');
    const cookieHeader = serializeCookies();
    if (
      (loginRes.status === 302 || loginRes.status === 303) &&
      location &&
      !location.endsWith('/login') &&
      cookieMap.has('ci_session')
    ) {
      this.sessionCache = {
        cacheKey,
        cookieHeader,
        expiresAt: Date.now() + 12 * 60 * 1000,
      };
      return { url: creds.url, cookieHeader };
    }

    logger.warn('IVR portal authentication did not redirect to dashboard', {
      status: loginRes.status,
      location,
    });
    return null;
  }

  private async fetchAjaxTable(
    endpoint: string,
    searchByDate?: string,
    maxRows = 1500,
    options?: { minCallTimeMs?: number }
  ): Promise<{ rows: any[]; timedOut: boolean }> {
    const auth = await this.authenticate();
    if (!auth) return { rows: [], timedOut: false };

    const allRows: any[] = [];
    const pageSize = 100;
    let start = 0;
    let draw = 1;
    let timedOut = false;

    while (allRows.length < maxRows) {
      const paramMap: Record<string, string> = {
        draw: String(draw),
        start: String(start),
        length: String(pageSize),
      };
      if (searchByDate && searchByDate.trim()) {
        paramMap.searchByDate = searchByDate.trim();
      }
      const params = new URLSearchParams(paramMap).toString();

      let res;
      try {
        res = await axios.post(`${auth.url}${endpoint}`, params, {
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
            'X-Requested-With': 'XMLHttpRequest',
            Cookie: auth.cookieHeader,
          },
          maxRedirects: 0,
          validateStatus: () => true,
          timeout: 15000,
        });

        if (res.status === 302 || res.status === 303 || res.status === 401 || typeof res.data === 'string') {
          const refreshed = await this.authenticate(true);
          if (!refreshed) break;
          res = await axios.post(`${refreshed.url}${endpoint}`, params, {
            headers: {
              'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
              'X-Requested-With': 'XMLHttpRequest',
              Cookie: refreshed.cookieHeader,
            },
            maxRedirects: 0,
            validateStatus: () => true,
            timeout: 15000,
          });
        }
      } catch (pageErr: any) {
        timedOut = true;
        logger.warn('IVR portal ajax page fetch interrupted', {
          endpoint,
          searchByDate,
          start,
          collected: allRows.length,
          error: pageErr?.message,
        });
        break;
      }

      if (res.status >= 400 || !res.data || !Array.isArray(res.data.aaData)) {
        break;
      }

      const pageRows = res.data.aaData as any[];
      if (pageRows.length === 0) break;
      allRows.push(...pageRows);

      if (options?.minCallTimeMs && !searchByDate) {
        const lastRow = pageRows[pageRows.length - 1];
        const lastIso = parsePortalCallTime(String(lastRow?.call_time || ''));
        if (lastIso) {
          const lastMs = new Date(lastIso).getTime();
          if (Number.isFinite(lastMs) && lastMs < options.minCallTimeMs) {
            break;
          }
        }
      }

      const totalDisplay = Number(res.data.iTotalDisplayRecords || res.data.iTotalRecords || 0);
      if (allRows.length >= totalDisplay || pageRows.length < pageSize) break;
      start += pageSize;
      draw += 1;
    }

    return { rows: allRows, timedOut };
  }

  private parseRow(row: any, direction: 'inbound' | 'outbound'): PortalCallEnrichment | null {
    const statusCell = String(row.call_status || '');
    const recordId = extractAttr(statusCell, 'data-id');
    if (!recordId) return null;

    const remark = extractAttr(statusCell, 'data-remark') || extractAttr(statusCell, 'title');
    const rawFollowup = extractAttr(statusCell, 'data-followup');
    const followupAt = rawFollowup && !rawFollowup.startsWith('0000-00-00') ? rawFollowup : null;

    // Note status pill text (quote-aware tag boundary so unescaped '>' inside data-remark cannot truncate pill text)
    const noteStatus = extractCallStatusBadgeText(statusCell);

    // Phone & Last Flow
    let phone: string | null = null;
    if (direction === 'inbound') {
      phone = extractAttr(String(row.caller_id || ''), 'data-caller') || stripHtml(String(row.caller_id || '')) || null;
    } else {
      phone =
        extractAttr(String(row.outgoing_ext || ''), 'data-caller') ||
        stripHtml(String(row.outgoing_ext || '')) ||
        null;
    }

    let callFlowName: string | null = null;
    if (row.last_flow_name) {
      const flowBeforeIcon = String(row.last_flow_name).split(/<span|<br/i)[0] || '';
      const cleanFlow = stripHtml(flowBeforeIcon);
      callFlowName = cleanFlow || null;
    }

    const { outcome, dialedAgents } = parseStatusHtml(
      String(row.status || ''),
      direction,
      direction === 'outbound' ? String(row.caller_id || '') : undefined
    );

    const recMatch = String(row.recording || '').match(/src\s*=\s*["']([^"']+)["']/i);
    const recordingUrl = recMatch ? decodeHtmlEntities(recMatch[1]).trim() : null;

    const ivrDuration = parseDurationTextToSeconds(row.total_ivr_duration);
    const ringDuration = parseDurationTextToSeconds(
      direction === 'inbound' ? row.total_ringing_duration : row.ring_duration
    );
    const answerDuration = parseDurationTextToSeconds(row.call_duration);
    const parsedTotal = parseDurationTextToSeconds(row.total_call_duration);
    const totalDuration =
      parsedTotal !== null
        ? parsedTotal
        : (ivrDuration || 0) + (ringDuration || 0) + (answerDuration || 0) || null;

    const disconnectedBy = stripHtml(String(row.disconnected_by || '')) || null;
    const callTag = stripHtml(String(row.tagname || '')) || null;
    const diversionNumber = stripHtml(String(row.diversion_number || '')) || null;
    const callTimeIso = parsePortalCallTime(String(row.call_time || ''));

    return {
      recordId,
      direction,
      phone,
      callFlowName: callFlowName ? callFlowName.slice(0, 150) : null,
      statusOutcome: outcome,
      dialedAgents,
      noteStatus,
      remark,
      followupAt,
      ivrDuration,
      ringDuration,
      answerDuration,
      totalDuration,
      disconnectedBy: disconnectedBy ? disconnectedBy.slice(0, 50) : null,
      callTag: callTag ? callTag.slice(0, 95) : null,
      diversionNumber: diversionNumber ? diversionNumber.slice(0, 50) : null,
      recordingUrl,
      callTimeIso,
    };
  }

  private parseC2CRow(row: any): PortalCallEnrichment | null {
    const statusCell = String(row.call_status || '');
    const recordId = extractAttr(statusCell, 'data-id');
    if (!recordId) return null;

    const remark = extractAttr(statusCell, 'data-remark') || extractAttr(statusCell, 'title');
    const rawFollowup = extractAttr(statusCell, 'data-followup');
    const followupAt = rawFollowup && !rawFollowup.startsWith('0000-00-00') ? rawFollowup : null;
    const noteStatus = extractCallStatusBadgeText(statusCell);
    const phone = extractAttr(String(row.caller_id || ''), 'data-caller') || stripHtml(String(row.caller_id || '')) || null;
    const agentName = stripHtml(String(row.agent || ''));
    const agentAnswered = String(row.agent_status || '').toLowerCase() === 'answered';
    const customerAnswered = String(row.client_status || '').toLowerCase() === 'answered';
    const statusOutcome: 'answered' | 'missed' = agentAnswered && customerAnswered ? 'answered' : 'missed';

    const ringDuration =
      Number(row.customer_ring_duration_sec ?? parseDurationTextToSeconds(row.customer_ring_duration) ?? row.agent_ring_duration_sec ?? 0) || 0;
    const answerDuration =
      Number(row.customer_call_duration_sec ?? parseDurationTextToSeconds(row.customer_call_duration) ?? 0) || 0;
    const totalDuration =
      Number(row.total_duration_sec ?? parseDurationTextToSeconds(row.total_duration) ?? 0) || answerDuration + ringDuration;
    const rawDisc = stripHtml(String(row.disconnected_by || '')).slice(0, 50);
    const disconnectedBy = rawDisc && rawDisc !== '-' ? rawDisc : null;

    // Unattempted Click2Call rows without agent/client leg durations emit PHP current server time ("NOW()")
    // instead of an actual call timestamp; ignore their synthetic timestamp unless real call activity occurred.
    const isUnattemptedStub =
      !disconnectedBy &&
      totalDuration === 0 &&
      !agentAnswered &&
      !customerAnswered &&
      !String(row.client_status || '').trim();

    let callTimeIso: string | null = null;
    if (!isUnattemptedStub) {
      const ctimeMatch = String(row.call_time || '').trim().match(/^(\d{2})-(\d{2})-(\d{4})\s+(\d{2}):(\d{2})$/);
      if (ctimeMatch) {
        const dt = new Date(`${ctimeMatch[3]}-${ctimeMatch[2]}-${ctimeMatch[1]}T${ctimeMatch[4]}:${ctimeMatch[5]}:00+05:30`);
        if (!Number.isNaN(dt.getTime())) callTimeIso = dt.toISOString();
      }
    }

    return {
      recordId,
      direction: 'outbound',
      isClick2Call: true,
      customerAnswered,
      phone,
      callFlowName: null,
      statusOutcome,
      dialedAgents: agentName ? [{ agentName, answered: agentAnswered }] : [],
      noteStatus,
      remark,
      followupAt,
      ivrDuration: 0,
      ringDuration,
      answerDuration,
      totalDuration,
      disconnectedBy,
      callTag: null,
      diversionNumber: null,
      recordingUrl: null,
      callTimeIso,
    };
  }

  private async fetchClick2CallExport(searchByDate?: string): Promise<any[]> {
    const auth = await this.authenticate();
    if (!auth) return [];
    try {
      const params = searchByDate && searchByDate.trim() ? new URLSearchParams({ searchByDate: searchByDate.trim() }).toString() : '';
      const res = await axios.post(`${auth.url}/call_logs/c2cexport_logs`, params, {
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
          'X-Requested-With': 'XMLHttpRequest',
          Cookie: auth.cookieHeader,
        },
        maxRedirects: 0,
        validateStatus: () => true,
        timeout: 15000,
      });
      return Array.isArray(res.data) ? res.data : [];
    } catch {
      return [];
    }
  }

  private isInRequestedWindow(callTimeIso: string | null, minMs: number, maxMs: number): boolean {
    if (!callTimeIso) return true;
    const ms = new Date(callTimeIso).getTime();
    if (!Number.isFinite(ms)) return true;
    return ms >= minMs && ms <= maxMs;
  }

  async fetchPortalCallLogs(options?: {
    fromDate?: string;
    toDate?: string;
    maxRows?: number;
  }): Promise<Map<string, PortalCallEnrichment>> {
    const result = new Map<string, PortalCallEnrichment>();
    const creds = await this.getCredentials();
    if (!creds.configured) return result;

    const nowIst = new Date(Date.now() + 5.5 * 3600 * 1000);
    const endIso = (options?.toDate || nowIst.toISOString().slice(0, 10)).slice(0, 10);
    const startDtDefault = new Date(nowIst.getTime() - 7 * 86400000);
    const startIso = (options?.fromDate || startDtDefault.toISOString().slice(0, 10)).slice(0, 10);
    const maxRows = options?.maxRows || 3000;

    const startMs = new Date(`${startIso}T00:00:00Z`).getTime();
    const endMs = new Date(`${endIso}T23:59:59Z`).getTime();
    const filterMinMs = Number.isFinite(startMs) ? startMs - 86400000 : 0;
    const filterMaxMs = Number.isFinite(endMs) ? endMs + 86400000 : Number.MAX_SAFE_INTEGER;
    const daysSpan = Number.isFinite(startMs) && Number.isFinite(endMs) ? (endMs - startMs) / 86400000 : 99;
    const daysFromNow = Number.isFinite(startMs) ? (nowIst.getTime() - startMs) / 86400000 : 99;

    // Split recent <=4-day ranges into 2-day slices; older/wide ranges use fast unfiltered pagination
    // (because IVR Portal PHP searchByDate times out on dates >~5 days old while unfiltered ajaxdata finishes in ~350ms/page)
    const slices: Array<{ s: string; e: string }> = [];
    if (Number.isNaN(startMs) || Number.isNaN(endMs) || startMs > endMs) {
      slices.push({ s: startIso, e: endIso });
    } else {
      let cursor = new Date(`${startIso}T00:00:00Z`).getTime();
      const endDayMs = new Date(`${endIso}T00:00:00Z`).getTime();
      while (cursor <= endDayMs) {
        const sliceEnd = Math.min(endDayMs, cursor + 1 * 86400000);
        slices.push({
          s: new Date(cursor).toISOString().slice(0, 10),
          e: new Date(sliceEnd).toISOString().slice(0, 10),
        });
        cursor = sliceEnd + 86400000;
      }
    }

    let totalIn = 0;
    let totalOut = 0;
    let totalC2c = 0;
    let needsUnfilteredFallback = daysSpan > 4.5 || daysFromNow > 4.5;

    try {
      if (!needsUnfilteredFallback) {
        // Process most recent date slices first so recent calls are always prioritized
        for (const slice of slices.reverse()) {
          if (result.size >= maxRows) break;
          const dateRange = toUsDateRange(slice.s, slice.e);
          const remaining = maxRows - result.size;

          // Sequential fetch prevents CodeIgniter ci_session lock contention across concurrent requests
          const inRes = await this.fetchAjaxTable('/call_logs/ajaxdata', dateRange, remaining);
          for (const row of inRes.rows) {
            const parsed = this.parseRow(row, 'inbound');
            if (parsed) result.set(parsed.recordId, parsed);
          }
          totalIn += inRes.rows.length;

          if (inRes.timedOut) {
            needsUnfilteredFallback = true;
            break;
          }

          const outRes = await this.fetchAjaxTable('/call_logs/ajaxdata_outgoing', dateRange, remaining);
          for (const row of outRes.rows) {
            const parsed = this.parseRow(row, 'outbound');
            if (parsed && !result.has(parsed.recordId)) {
              result.set(parsed.recordId, parsed);
            }
          }
          totalOut += outRes.rows.length;

          if (outRes.timedOut) {
            needsUnfilteredFallback = true;
            break;
          }

          const c2cRows = await this.fetchClick2CallExport(dateRange);
          for (const row of c2cRows) {
            const parsed = this.parseC2CRow(row);
            if (parsed && !result.has(parsed.recordId)) {
              result.set(parsed.recordId, parsed);
            }
          }
          totalC2c += c2cRows.length;
        }
      }

      if (needsUnfilteredFallback && result.size < maxRows) {
        const remaining = maxRows - result.size;
        const inRes = await this.fetchAjaxTable('/call_logs/ajaxdata', undefined, remaining, {
          minCallTimeMs: filterMinMs > 0 ? filterMinMs : undefined,
        });
        for (const row of inRes.rows) {
          const parsed = this.parseRow(row, 'inbound');
          if (parsed && this.isInRequestedWindow(parsed.callTimeIso, filterMinMs, filterMaxMs) && !result.has(parsed.recordId)) {
            result.set(parsed.recordId, parsed);
          }
        }
        totalIn += inRes.rows.length;

        const outRes = await this.fetchAjaxTable('/call_logs/ajaxdata_outgoing', undefined, remaining, {
          minCallTimeMs: filterMinMs > 0 ? filterMinMs : undefined,
        });
        for (const row of outRes.rows) {
          const parsed = this.parseRow(row, 'outbound');
          if (parsed && this.isInRequestedWindow(parsed.callTimeIso, filterMinMs, filterMaxMs) && !result.has(parsed.recordId)) {
            result.set(parsed.recordId, parsed);
          }
        }
        totalOut += outRes.rows.length;

        const c2cRows = await this.fetchClick2CallExport();
        for (const row of c2cRows) {
          const parsed = this.parseC2CRow(row);
          if (parsed && this.isInRequestedWindow(parsed.callTimeIso, filterMinMs, filterMaxMs) && !result.has(parsed.recordId)) {
            result.set(parsed.recordId, parsed);
          }
        }
        totalC2c += c2cRows.length;
      }

      logger.info('IVR portal call log enrichment fetched', {
        inboundCount: totalIn,
        outboundCount: totalOut,
        c2cCount: totalC2c,
        mappedTotal: result.size,
        unfilteredFallback: needsUnfilteredFallback,
        slices: slices.length,
        range: `${startIso}..${endIso}`,
      });
    } catch (err: any) {
      logger.warn('IVR portal call log fetch failed', { error: err?.message, collected: result.size });
    }

    return result;
  }

  private getTabChunk(html: string, tabId: string): string {
    const marker = `id="${tabId}"`;
    const start = html.indexOf(marker);
    if (start < 0) return '';
    const nextIdx = html.indexOf('id="tab-faq-', start + marker.length);
    return nextIdx > start ? html.slice(start, nextIdx) : html.slice(start);
  }

  private getSelectedOption(chunk: string, selectName: string): { value: string; label: string } | null {
    const escaped = selectName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`<select[^>]*name=["']${escaped}["'][^>]*>([\\s\\S]*?)<\\/select>`, 'i');
    const m = chunk.match(re);
    if (!m) return null;
    const opts = [...m[1].matchAll(/<option([^>]*)>([\s\S]*?)<\/option>/gi)];
    for (const o of opts) {
      if (/\bselected\b/i.test(o[1])) {
        const val = (o[1].match(/value=["']([^"']*)["']/i) || [])[1] ?? '';
        const lbl = stripHtml(o[2]);
        return { value: val, label: lbl };
      }
    }
    return null;
  }

  private isCheckboxChecked(chunk: string, inputNameOrId: string): boolean {
    const escaped = inputNameOrId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`<input[^>]*(?:name|id)=["']${escaped}["'][^>]*>`, 'i');
    const m = chunk.match(re);
    return m ? /\bchecked\b/i.test(m[0]) : false;
  }

  async fetchPortalSettingsSnapshot(): Promise<PortalSettingsSnapshot | null> {
    const auth = await this.authenticate();
    if (!auth) return null;

    let res = await axios.get(`${auth.url}/admin/settings`, {
      headers: { Cookie: auth.cookieHeader },
      maxRedirects: 0,
      validateStatus: () => true,
      timeout: 20000,
    });
    if (res.status === 302 || res.status === 303 || String(res.headers.location || '').includes('login')) {
      const refreshed = await this.authenticate(true);
      if (!refreshed) return null;
      res = await axios.get(`${refreshed.url}/admin/settings`, {
        headers: { Cookie: refreshed.cookieHeader },
        maxRedirects: 0,
        validateStatus: () => true,
        timeout: 20000,
      });
    }

    const html = String(res.data || '');
    if (!html || !html.includes('tab-faq-')) return null;

    // 1. Allowed IPs
    const ipChunk = this.getTabChunk(html, 'tab-faq-1');
    const allowAllIps = this.isCheckboxChecked(ipChunk, 'checkall');
    const allowedIps: PortalSettingsSnapshot['allowedIps'] = [];
    for (const tr of ipChunk.matchAll(/<tbody[\s\S]*?<\/tbody>/gi)) {
      for (const row of tr[0].matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)) {
        const tds = [...row[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map((m) => stripHtml(m[1]));
        if (tds.length >= 2 && tds[1]) {
          allowedIps.push({ name: tds[0] || 'Office', ip: tds[1] });
        }
      }
    }

    // 2. Permission groups
    const permChunk = this.getTabChunk(html, 'tab-faq-2');
    const permissionGroups: PortalSettingsSnapshot['permissionGroups'] = [];
    for (const row of permChunk.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)) {
      const tds = [...row[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)];
      if (tds.length >= 2) {
        const groupName = stripHtml(tds[0][1]);
        const externalId = extractAttr(tds[1][1], 'data-id') || undefined;
        if (groupName && groupName.toLowerCase() !== 'permission name') {
          permissionGroups.push({ groupName, externalId });
        }
      }
    }

    // 3. SMTP configs
    const smtpChunk = this.getTabChunk(html, 'tab-faq-3');
    const smtpConfigs: PortalSettingsSnapshot['smtpConfigs'] = [];
    for (const tbody of smtpChunk.matchAll(/<tbody[^>]*>([\s\S]*?)<\/tbody>/gi)) {
      for (const row of tbody[1].matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)) {
        const tds = [...row[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map((m) => stripHtml(m[1]));
        if (tds.length >= 4 && tds[1]) {
          smtpConfigs.push({
            name: tds[0],
            host: tds[1],
            username: tds[2],
            encryption: tds[3],
            status: tds[4] || 'active',
          });
        }
      }
    }

    // 4. Call Notification
    const notiChunk = this.getTabChunk(html, 'tab-faq-4');
    const notifications = {
      missed: {
        enabled: this.isCheckboxChecked(notiChunk, 'missed_call'),
        sendTo: this.getSelectedOption(notiChunk, 'send_missed_to')?.label || 'Dept Agent',
        channel: this.getSelectedOption(notiChunk, 'missed_noti_method[]')?.label || 'Email',
      },
      received: {
        enabled: this.isCheckboxChecked(notiChunk, 'received_call'),
        sendTo: this.getSelectedOption(notiChunk, 'send_received_to')?.label || 'Related Agent',
        channel: this.getSelectedOption(notiChunk, 'received_noti_method[]')?.label || 'Email',
      },
      managed_by_ivr: {
        enabled: this.isCheckboxChecked(notiChunk, 'managed_by_ivr'),
        sendTo: this.getSelectedOption(notiChunk, 'send_managed_by_ivr_to')?.label || 'Dept Agent',
        channel: this.getSelectedOption(notiChunk, 'managed_by_ivr_method[]')?.label || 'Email',
      },
      ai_conversation: {
        enabled: this.isCheckboxChecked(notiChunk, 'ai_conversation'),
        sendTo: this.getSelectedOption(notiChunk, 'send_ai_conversation_to')?.label || 'All Agents',
        channel: 'Email',
      },
    };

    // 5. Call Note Status
    const noteChunk = this.getTabChunk(html, 'tab-faq-5');
    const noteStatuses: PortalSettingsSnapshot['noteStatuses'] = [];
    for (const tbody of noteChunk.matchAll(/<tbody[^>]*>([\s\S]*?)<\/tbody>/gi)) {
      for (const row of tbody[1].matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)) {
        const tds = [...row[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)];
        if (tds.length >= 2) {
          const statusName = stripHtml(tds[0][1]);
          const askText = stripHtml(tds[1][1]).toLowerCase();
          const externalId = tds[2] ? extractAttr(tds[2][1], 'data-id') || undefined : undefined;
          if (statusName && statusName.toLowerCase() !== 'new') {
            noteStatuses.push({
              externalId,
              statusName,
              askDatetime: askText === 'yes' || askText === '1' || askText === 'true',
            });
          }
        }
      }
    }

    // 6. Call Tags
    const tagChunk = this.getTabChunk(html, 'tab-faq-9');
    const callTags: PortalSettingsSnapshot['callTags'] = [];
    for (const tbody of tagChunk.matchAll(/<tbody[^>]*>([\s\S]*?)<\/tbody>/gi)) {
      for (const row of tbody[1].matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)) {
        const tds = [...row[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)];
        if (tds.length >= 1) {
          const tagName = stripHtml(tds[0][1]);
          const externalId = tds[1] ? extractAttr(tds[1][1], 'data-id') || undefined : undefined;
          if (tagName) callTags.push({ externalId, tagName });
        }
      }
    }

    // 7. Map call tags and call flow
    const mapChunk = this.getTabChunk(html, 'tab-faq-10');
    const flowTagMappings: PortalSettingsSnapshot['flowTagMappings'] = [];
    for (const tbody of mapChunk.matchAll(/<tbody[^>]*>([\s\S]*?)<\/tbody>/gi)) {
      for (const row of tbody[1].matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)) {
        const flowId = (row[1].match(/name=["']flowid\[\]["'][^>]*value=["']([^"']+)["']/i) || [])[1] || '';
        const tds = [...row[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)];
        if (tds.length >= 4 && flowId) {
          const flowName = stripHtml(tds[0][1]);
          const pickSelectedLabel = (cellHtml: string): string | null => {
            const m = cellHtml.match(/<option[^>]*\bselected\b[^>]*>([\s\S]*?)<\/option>/i);
            const lbl = m ? stripHtml(m[1]) : '';
            return lbl && lbl.toLowerCase() !== 'select' ? lbl : null;
          };
          flowTagMappings.push({
            flowId,
            flowName,
            missedTag: pickSelectedLabel(tds[1][1]),
            connectedTag: pickSelectedLabel(tds[2][1]),
            managedTag: pickSelectedLabel(tds[3][1]),
          });
        }
      }
    }

    // 8. Call Analysis Prompt
    const promptChunk = this.getTabChunk(html, 'tab-faq-12');
    const promptMatch = promptChunk.match(/<textarea[^>]*id=["']analysis_prompt["'][^>]*>([\s\S]*?)<\/textarea>/i);
    const analysisPrompt = promptMatch ? decodeHtmlEntities(promptMatch[1]).trim() : null;

    // 9. After Call Action
    const afterChunk = this.getTabChunk(html, 'tab-faq-7');
    const afterCallActions: PortalSettingsSnapshot['afterCallActions'] = [];
    const subPanes: Array<{ id: string; channel: string; triggerStatus: string }> = [
      { id: 'tab-incoming-received', channel: 'incoming', triggerStatus: 'received' },
      { id: 'tab-incoming-missed', channel: 'incoming', triggerStatus: 'missed' },
      { id: 'tab-incoming-ivr', channel: 'incoming', triggerStatus: 'managed_by_ivr' },
      { id: 'tab-outgoing-received', channel: 'outgoing', triggerStatus: 'received' },
      { id: 'tab-outgoing-missed', channel: 'outgoing', triggerStatus: 'missed' },
      { id: 'tab-dialer-received', channel: 'dialer', triggerStatus: 'received' },
      { id: 'tab-dialer-missed', channel: 'dialer', triggerStatus: 'missed' },
      { id: 'tab-clicktocall-received', channel: 'click_to_call', triggerStatus: 'received' },
      { id: 'tab-clicktocall-missed', channel: 'click_to_call', triggerStatus: 'missed' },
    ];
    for (const sp of subPanes) {
      const idx = afterChunk.indexOf(`id="${sp.id}"`);
      if (idx < 0) continue;
      const slice = afterChunk.slice(idx, idx + 4000);
      const tbody = slice.match(/<tbody[^>]*>([\s\S]*?)<\/tbody>/i);
      if (!tbody) continue;
      for (const row of tbody[1].matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)) {
        const tds = [...row[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map((m) => stripHtml(m[1]));
        if (tds.length >= 2 && tds[0] && tds[0].toLowerCase() !== 'no data available') {
          afterCallActions.push({
            channel: sp.channel,
            triggerStatus: sp.triggerStatus,
            name: tds[0],
            actionType: tds[1] || 'Webhook',
            status: tds[3] || tds[2] || 'active',
          });
        }
      }
    }

    // 10. Daily Report
    const dailyChunk = this.getTabChunk(html, 'tab-faq-8');
    const otherEmailsMatch = dailyChunk.match(/name=["']others_email["'][^>]*value=["']([^"']*)["']/i);
    const dailyReport = {
      enabled: this.isCheckboxChecked(dailyChunk, 'send_daily_report'),
      sendTo: this.getSelectedOption(dailyChunk, 'send_report_to')?.label || 'Only Admin',
      otherEmails: otherEmailsMatch ? decodeHtmlEntities(otherEmailsMatch[1]).trim() : '',
    };

    // 11. Dedicated Agent
    const dedChunk = this.getTabChunk(html, 'tab-faq-11');
    const toNum = (s: { value: string } | null, def = 1) => {
      const n = Number(s?.value);
      return Number.isFinite(n) && n >= 1 ? n : def;
    };
    const dedicatedAgent = {
      enabled: this.isCheckboxChecked(dedChunk, 'dedicated_agent'),
      preferences: {
        addedByAdmin: toNum(this.getSelectedOption(dedChunk, 'added_by_admin')),
        incomingCall: toNum(this.getSelectedOption(dedChunk, 'incoming_call')),
        outgoingCall: toNum(this.getSelectedOption(dedChunk, 'outgoing_call')),
        clickToCall: toNum(this.getSelectedOption(dedChunk, 'click_to_call')),
      },
    };

    // 12. API Token (return masked suffix only)
    const tokenChunk = this.getTabChunk(html, 'tab-faq-13');
    const tokenMatch = tokenChunk.match(/id=["']apiTokenField["'][^>]*value=["']([^"']+)["']/i);
    const rawToken = tokenMatch ? tokenMatch[1].trim() : '';
    const apiTokenMasked = rawToken
      ? `${rawToken.slice(0, 4)}${'*'.repeat(Math.max(4, rawToken.length - 8))}${rawToken.slice(-4)}`
      : null;

    return {
      allowAllIps,
      allowedIps,
      permissionGroups,
      smtpConfigs,
      notifications,
      noteStatuses,
      callTags,
      flowTagMappings,
      analysisPrompt,
      afterCallActions,
      dailyReport,
      dedicatedAgent,
      apiTokenMasked,
    };
  }
}

export const ivrPortalSyncService = new IVRPortalSyncService();
