import * as sql from 'mssql';
import { ivrService } from '../integrations/ivr.service';
import { parseDemoDateTime } from './demoDate';
import {
  CanonicalAgentEntry,
  canonicalizeAgentCandidate,
  normalizeAgentWhitespace,
} from './agentDirectory';

export const DEMO_STATUS_OPTIONS = [
  'Demo Done',
  'Payment done',
  'Half Demo',
  'Token Amount',
  'Scheduled',
  'Rescheduled',
  'Pending',
  'No Show',
  'Subscription Declined',
  'Cancelled',
] as const;

export const DEMO_CLIENT_TYPE_OPTIONS = [
  'Trial',
  'New',
  'Existing',
] as const;

export type DemoClientType = (typeof DEMO_CLIENT_TYPE_OPTIONS)[number];

let demoIvrDirCache: { expiresAt: number; list: CanonicalAgentEntry[] } | null = null;

export async function getDemoCanonicalIvrDirectory(pool: sql.ConnectionPool): Promise<CanonicalAgentEntry[]> {
  if (demoIvrDirCache && demoIvrDirCache.expiresAt > Date.now()) {
    return demoIvrDirCache.list;
  }

  const liveAgents = await ivrService.getAgents().catch(() => [] as any[]);
  const map = new Map<string, CanonicalAgentEntry>();

  if (liveAgents.length > 0) {
    for (const pa of liveAgents) {
      const name = normalizeAgentWhitespace(pa.name);
      if (!name) continue;
      const ext = String(pa.ext_no ?? '').trim() || undefined;
      const phone = String(pa.phone ?? '').trim() || undefined;
      map.set(ext || name.toLowerCase(), { name, ext, phone });
    }
  } else {
    try {
      const provRes = await pool.request().query<{ name: string | null; ext_no: string | null; phone: string | null }>(`
        IF OBJECT_ID('ivr_provider_agents', 'U') IS NOT NULL
          SELECT name, ext_no, phone FROM ivr_provider_agents
        ELSE
          SELECT TOP 0 CAST(NULL AS NVARCHAR(100)) AS name, CAST(NULL AS NVARCHAR(50)) AS ext_no, CAST(NULL AS NVARCHAR(50)) AS phone
      `);
      for (const r of provRes.recordset || []) {
        const name = normalizeAgentWhitespace(r.name);
        if (!name) continue;
        map.set(r.ext_no || name.toLowerCase(), {
          name,
          ext: r.ext_no || undefined,
          phone: r.phone || undefined,
        });
      }
    } catch {
      // Non-fatal
    }
  }

  const list = Array.from(map.values());
  demoIvrDirCache = { expiresAt: Date.now() + 60000, list };
  return list;
}

export function resolveCanonicalDemoName(raw: string | null | undefined, ivrDir: CanonicalAgentEntry[]): string | null {
  const clean = normalizeAgentWhitespace(raw);
  if (!clean) return null;
  if (clean.toLowerCase() === 'unassigned') return 'Unassigned';
  const matched = canonicalizeAgentCandidate({ name: clean }, ivrDir);
  return matched ? matched.name : clean;
}

export function dedupCanonicalDemoList(values: Array<string | null | undefined>, ivrDir: CanonicalAgentEntry[]): string[] {
  const seen = new Map<string, string>();
  for (const v of values) {
    const resolved = resolveCanonicalDemoName(v, ivrDir);
    if (!resolved) continue;
    const key = resolved.toLowerCase();
    if (!seen.has(key)) seen.set(key, resolved);
  }
  return Array.from(seen.values()).sort((a, b) => a.localeCompare(b));
}

export interface DemoDropdownOptions {
  supportUsers: Array<{ id: string; name: string }>;
  salesUsers: Array<{ id: string; name: string }>;
  allCrmUsers: Array<{ id: string; name: string; role: string }>;
  sources: string[];
  statuses: string[];
  clientTypes: string[];
  ivrDir: CanonicalAgentEntry[];
}

/**
 * Normalize Indian mobile contact to uniform "+91XXXXXXXXXX" (10 digits, zero gaps).
 * Returns null if the digits cannot be normalized to an exact 10-digit mobile number.
 */
export function normalizeDemoClientContact(raw: unknown): string | null {
  const digits = String(raw ?? '').replace(/\D/g, '');
  let tenDigits = '';
  if (digits.length === 10) {
    tenDigits = digits;
  } else if (digits.length === 12 && digits.startsWith('91')) {
    tenDigits = digits.slice(2);
  } else if (digits.length === 11 && digits.startsWith('0')) {
    tenDigits = digits.slice(1);
  } else {
    return null;
  }
  return /^\d{10}$/.test(tenDigits) ? `+91${tenDigits}` : null;
}

/**
 * Format any client_contact for uniform table/API display ("+91XXXXXXXXXX" when 10 digits resolve).
 */
export function formatDemoClientContact(raw: unknown): string {
  const normalized = normalizeDemoClientContact(raw);
  if (normalized) return normalized;
  return String(raw ?? '').replace(/\s+/g, '').trim();
}

/**
 * Resolve a raw person name (e.g. "Mahima", "Rahul patel") dynamically to its exact
 * CRM Agent Management user full name from `preferredUsers` (or `allCrmUsers`), without hardcoding.
 */
export function resolveDemoPersonToCrmName(
  raw: string | null | undefined,
  preferredUsers: Array<{ id: string; name: string }>,
  allCrmUsers: Array<{ id: string; name: string; role?: string }> = [],
  ivrDir: CanonicalAgentEntry[] = []
): string | null {
  const clean = normalizeAgentWhitespace(raw);
  if (!clean) return null;
  if (clean.toLowerCase() === 'unassigned') return 'Unassigned';

  const matchInList = (list: Array<{ name: string }>): string | null => {
    if (!list || list.length === 0) return null;
    const lower = clean.toLowerCase();
    const exact = list.find((u) => normalizeAgentWhitespace(u.name).toLowerCase() === lower);
    if (exact) return exact.name;

    const strippedBrand = lower.replace(/\s+study\s*cafe$/i, '').trim();
    if (strippedBrand && strippedBrand !== lower) {
      const brandMatch = list.find((u) => normalizeAgentWhitespace(u.name).toLowerCase() === strippedBrand);
      if (brandMatch) return brandMatch.name;
    }

    const firstWord = strippedBrand.split(' ')[0];
    if (firstWord && firstWord.length >= 3) {
      const firstMatches = list.filter((u) => {
        const uFirst = normalizeAgentWhitespace(u.name).toLowerCase().split(' ')[0];
        return uFirst === firstWord;
      });
      if (firstMatches.length === 1) return firstMatches[0].name;
    }
    return null;
  };

  const fromPreferred = matchInList(preferredUsers);
  if (fromPreferred) return fromPreferred;

  const fromAllCrm = matchInList(allCrmUsers);
  if (fromAllCrm) return fromAllCrm;

  // Try resolving via IVR alias first, then map back into CRM Agent Management name
  const ivrCanonical = resolveCanonicalDemoName(clean, ivrDir);
  if (ivrCanonical && ivrCanonical.toLowerCase() !== clean.toLowerCase()) {
    const ivrMatchedPreferred = preferredUsers.find(
      (u) => normalizeAgentWhitespace(u.name).toLowerCase() === ivrCanonical.toLowerCase()
    );
    if (ivrMatchedPreferred) return ivrMatchedPreferred.name;
    const ivrMatchedAll = allCrmUsers.find(
      (u) => normalizeAgentWhitespace(u.name).toLowerCase() === ivrCanonical.toLowerCase()
    );
    if (ivrMatchedAll) return ivrMatchedAll.name;
    return ivrCanonical;
  }

  return clean;
}

export async function getDemoDropdownOptions(pool: sql.ConnectionPool): Promise<DemoDropdownOptions> {
  const [ivrDir, sourceRes, leadSourcesRes, crmUsersRes] = await Promise.all([
    getDemoCanonicalIvrDirectory(pool),
    pool.request().query<{ val: string }>(
      "SELECT DISTINCT LTRIM(RTRIM(source)) as val FROM demos WHERE deleted_at IS NULL AND source IS NOT NULL AND LTRIM(RTRIM(source)) <> '' AND LOWER(LTRIM(RTRIM(source))) <> 'demo side' ORDER BY val ASC"
    ).catch(() => ({ recordset: [] as Array<{ val: string }> })),
    pool.request().query<{ val: string }>(
      "SELECT DISTINCT LTRIM(RTRIM(name)) as val FROM lead_sources WHERE is_active = 1 AND name IS NOT NULL AND LTRIM(RTRIM(name)) <> '' AND LOWER(LTRIM(RTRIM(name))) <> 'demo side' ORDER BY val ASC"
    ).catch(() => ({ recordset: [] as Array<{ val: string }> })),
    pool.request().query<{ id: string; full_name: string; role_name: string }>(
      `SELECT u.id, LTRIM(RTRIM(CONCAT(u.first_name, ' ', ISNULL(u.last_name, '')))) as full_name, r.name as role_name
       FROM users u
       JOIN roles r ON u.role_id = r.id
       WHERE u.deleted_at IS NULL AND u.is_active = 1
       ORDER BY full_name ASC`
    ),
  ]);

  const supportUsersDedupMap = new Map<string, { id: string; name: string }>();
  const salesUsersDedupMap = new Map<string, { id: string; name: string }>();
  const allCrmUsers: Array<{ id: string; name: string; role: string }> = [];

  for (const u of crmUsersRes.recordset || []) {
    const exactCrmName = normalizeAgentWhitespace(u.full_name);
    if (!exactCrmName) continue;
    const roleLower = String(u.role_name || '').trim().toLowerCase();
    allCrmUsers.push({ id: u.id, name: exactCrmName, role: roleLower });

    if (roleLower === 'support' && !supportUsersDedupMap.has(exactCrmName.toLowerCase())) {
      supportUsersDedupMap.set(exactCrmName.toLowerCase(), { id: u.id, name: exactCrmName });
    }
    if (roleLower === 'sales' && !salesUsersDedupMap.has(exactCrmName.toLowerCase())) {
      salesUsersDedupMap.set(exactCrmName.toLowerCase(), { id: u.id, name: exactCrmName });
    }
  }

  const mergedSources = Array.from(
    new Set([
      ...(leadSourcesRes.recordset || []).map((r) => normalizeAgentWhitespace(r.val)),
      ...(sourceRes.recordset || []).map((r) => normalizeAgentWhitespace(r.val)),
    ].filter((s) => Boolean(s) && s.toLowerCase() !== 'demo side'))
  ).sort((a, b) => a.localeCompare(b));

  return {
    supportUsers: Array.from(supportUsersDedupMap.values()),
    salesUsers: Array.from(salesUsersDedupMap.values()),
    allCrmUsers,
    sources: mergedSources,
    statuses: [...DEMO_STATUS_OPTIONS],
    clientTypes: [...DEMO_CLIENT_TYPE_OPTIONS],
    ivrDir,
  };
}

export function matchAllowedOption(rawVal: string | null | undefined, allowedList: readonly string[]): string | null {
  const clean = normalizeAgentWhitespace(rawVal);
  if (!clean) return null;
  const targetLower = clean.toLowerCase();
  const found = allowedList.find((item) => item.trim().toLowerCase() === targetLower);
  return found ?? null;
}

export function matchCanonicalPersonOption(
  rawVal: string | null | undefined,
  allowedNames: readonly string[],
  ivrDir: CanonicalAgentEntry[]
): string | null {
  const clean = normalizeAgentWhitespace(rawVal);
  if (!clean) return null;
  const direct = matchAllowedOption(clean, allowedNames);
  if (direct) return direct;
  const canonical = resolveCanonicalDemoName(clean, ivrDir);
  if (!canonical) return null;
  return matchAllowedOption(canonical, allowedNames);
}

export interface ValidatedDemoImportRow {
  rowNum: number;
  demoDateText: string;
  demoDate: Date | null;
  demoTimeSlot: string | null;
  clientName: string;
  clientContact: string;
  clientType: string;
  technicalPerson: string | null;
  status: string;
  paymentReceived: number | null;
  agentName: string;
  source: string;
}

export interface DemoImportValidationError {
  row: number;
  field: string;
  message: string;
}

const normalizeImportKey = (k: string): string => k.trim().toLowerCase().replace(/[\s_-]+/g, '');

function readImportField(row: Record<string, any>, candidates: string[]): string {
  for (const key of candidates) {
    const val = row?.[key];
    if (val !== undefined && val !== null && String(val).trim() !== '') {
      return String(val).trim();
    }
  }
  const set = new Set(candidates.map(normalizeImportKey));
  for (const [rawKey, val] of Object.entries(row || {})) {
    if (val !== undefined && val !== null && set.has(normalizeImportKey(rawKey))) {
      const s = String(val).trim();
      if (s !== '') return s;
    }
  }
  return '';
}

function formatAllowedList(items: readonly string[]): string {
  return items.length > 0 ? items.join(', ') : '(None configured in CRM)';
}

/**
 * Validates every Demo Excel row against live CRM dropdown values before any DB insert.
 * Ensures all-or-nothing integrity with crystal-clear row/column error descriptions.
 */
export function validateDemoImportRows(
  rows: Record<string, any>[],
  options: Pick<DemoDropdownOptions, 'supportUsers' | 'salesUsers' | 'sources' | 'statuses' | 'clientTypes' | 'ivrDir'>
): {
  validatedRows: ValidatedDemoImportRow[];
  errors: DemoImportValidationError[];
} {
  const validatedRows: ValidatedDemoImportRow[] = [];
  const errors: DemoImportValidationError[] = [];

  const supportNames = options.supportUsers.map((u) => u.name);
  const salesNames = options.salesUsers.map((u) => u.name);

  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    const rowNum = Number(r._rowNumber) || i + 2;

    const rawDateVal =
      r['Demo Date & Time'] ??
      r['demo_date_text'] ??
      r['Date'] ??
      r['Demo Date'] ??
      readImportField(r, ['Demo Date & Time', 'Demo Date', 'Date', 'Date & Time', 'demo_date_text']);
    const clientName = readImportField(r, ['Client Name', 'Client', 'Name', 'client_name']);
    const clientContact = readImportField(r, ['Client Contact', 'Contact', 'Phone', 'Mobile', 'client_contact']);
    const rawClientType = readImportField(r, ['Client Type', 'Type', 'Customer Type', 'Demo Type', 'client_type']);
    const rawTechPerson = readImportField(r, ['Technical Person', 'Technical', 'Tech Person', 'technical_person']);
    const rawStatus = readImportField(r, ['Status', 'Demo Status', 'status']);
    const rawPayment = readImportField(r, ['Payment received', 'Payment Received', 'Payment', 'Amount', 'payment_received']);
    const rawAgentName = readImportField(r, ['Sales Agent Name', 'Agent Name', 'Agent', 'agent_name']);
    const rawSource = readImportField(r, ['Source', 'Lead Source', 'source']);

    let rowHasError = false;

    const parsedDt = parseDemoDateTime(rawDateVal);
    if (!parsedDt.demoDateText) {
      errors.push({ row: rowNum, field: 'Demo Date & Time', message: 'Demo Date & Time is required' });
      rowHasError = true;
    }

    if (!clientName) {
      errors.push({ row: rowNum, field: 'Client Name', message: 'Client Name is required' });
      rowHasError = true;
    }

    const normalizedContact = normalizeDemoClientContact(clientContact);
    if (!normalizedContact) {
      errors.push({
        row: rowNum,
        field: 'Client Contact',
        message: 'Client Contact is required and must be a valid 10-digit mobile number (+91)',
      });
      rowHasError = true;
    }

    // 1. Client Type dropdown validation (Required: Trial, New, Existing)
    const matchedClientType = matchAllowedOption(rawClientType, options.clientTypes);
    if (!rawClientType) {
      errors.push({
        row: rowNum,
        field: 'Client Type',
        message: `Client Type is required. Allowed dropdown values: ${formatAllowedList(options.clientTypes)}`,
      });
      rowHasError = true;
    } else if (!matchedClientType) {
      errors.push({
        row: rowNum,
        field: 'Client Type',
        message: `Invalid Client Type "${rawClientType}". Must match dropdown exactly: ${formatAllowedList(options.clientTypes)}`,
      });
      rowHasError = true;
    }

    // 2. Technical Person dropdown validation (Optional if blank/'Unassigned'; else must match Support team)
    let matchedTechPerson: string | null = null;
    if (rawTechPerson && rawTechPerson.toLowerCase() !== 'unassigned') {
      matchedTechPerson = matchCanonicalPersonOption(rawTechPerson, supportNames, options.ivrDir);
      if (!matchedTechPerson) {
        errors.push({
          row: rowNum,
          field: 'Technical Person',
          message: `Invalid Technical Person "${rawTechPerson}". Allowed CRM Support Team names: ${formatAllowedList(supportNames)} (or leave blank)`,
        });
        rowHasError = true;
      }
    }

    // 3. Status dropdown validation (Required)
    const matchedStatus = matchAllowedOption(rawStatus, options.statuses);
    if (!rawStatus) {
      errors.push({
        row: rowNum,
        field: 'Status',
        message: `Status is required. Allowed dropdown values: ${formatAllowedList(options.statuses)}`,
      });
      rowHasError = true;
    } else if (!matchedStatus) {
      errors.push({
        row: rowNum,
        field: 'Status',
        message: `Invalid Status "${rawStatus}". Allowed dropdown values: ${formatAllowedList(options.statuses)}`,
      });
      rowHasError = true;
    }

    // 4. Payment received validation (Optional numeric >= 0)
    let paymentVal: number | null = null;
    if (rawPayment) {
      const cleaned = rawPayment.replace(/[₹,\s]/g, '');
      if (cleaned) {
        const num = Number(cleaned);
        if (Number.isNaN(num) || !Number.isFinite(num) || num < 0) {
          errors.push({
            row: rowNum,
            field: 'Payment received',
            message: `Invalid Payment received "${rawPayment}". Enter a valid positive numeric amount or leave blank`,
          });
          rowHasError = true;
        } else {
          paymentVal = Math.round(num * 100) / 100;
        }
      }
    }

    // 5. Sales Agent Name dropdown validation (Required & must exist in CRM Sales/Support/Admin users)
    const matchedAgentName = matchCanonicalPersonOption(rawAgentName, salesNames, options.ivrDir);
    if (!rawAgentName) {
      errors.push({
        row: rowNum,
        field: 'Sales Agent Name',
        message: `Sales Agent Name is required. Allowed CRM names: ${formatAllowedList(salesNames)}`,
      });
      rowHasError = true;
    } else if (!matchedAgentName) {
      errors.push({
        row: rowNum,
        field: 'Sales Agent Name',
        message: `Invalid Sales Agent Name "${rawAgentName}". Allowed CRM names: ${formatAllowedList(salesNames)}`,
      });
      rowHasError = true;
    }

    // 6. Source dropdown validation (Required & must match CRM Source dropdown)
    const matchedSource = matchAllowedOption(rawSource, options.sources);
    if (!rawSource) {
      errors.push({
        row: rowNum,
        field: 'Source',
        message: `Source is required. Allowed CRM sources: ${formatAllowedList(options.sources)}`,
      });
      rowHasError = true;
    } else if (!matchedSource) {
      errors.push({
        row: rowNum,
        field: 'Source',
        message: `Invalid Source "${rawSource}". Allowed CRM sources: ${formatAllowedList(options.sources)}`,
      });
      rowHasError = true;
    }

    if (!rowHasError && matchedClientType && matchedStatus && matchedAgentName && matchedSource && normalizedContact) {
      validatedRows.push({
        rowNum,
        demoDateText: parsedDt.demoDateText,
        demoDate: parsedDt.demoDate,
        demoTimeSlot: parsedDt.demoTimeSlot || null,
        clientName,
        clientContact: normalizedContact,
        clientType: matchedClientType,
        technicalPerson: matchedTechPerson,
        status: matchedStatus,
        paymentReceived: paymentVal,
        agentName: matchedAgentName,
        source: matchedSource,
      });
    }
  }

  return { validatedRows, errors };
}
