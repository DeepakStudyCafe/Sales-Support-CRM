import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { getPool, sql } from '../config/database';
import { ensureDemoSchema } from '../config/demoSchema';
import { requirePermission } from '../middleware/permission.middleware';
import { sendSuccess, sendError } from '../utils/response';
import { getPaginationParams } from '../utils/pagination';
import { parseDemoDateTime, formatDemoDisplayDate } from '../utils/demoDate';
import { getDemoCached, invalidateDemoCache } from '../utils/demoCache';
import { ivrService } from '../integrations/ivr.service';
import {
  CanonicalAgentEntry,
  canonicalizeAgentCandidate,
  normalizeAgentWhitespace,
} from '../utils/agentDirectory';

let demoIvrDirCache: { expiresAt: number; list: CanonicalAgentEntry[] } | null = null;

async function getDemoCanonicalIvrDirectory(pool: ReturnType<typeof getPool>): Promise<CanonicalAgentEntry[]> {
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

function resolveCanonicalDemoName(raw: string | null | undefined, ivrDir: CanonicalAgentEntry[]): string | null {
  const clean = normalizeAgentWhitespace(raw);
  if (!clean) return null;
  if (clean.toLowerCase() === 'unassigned') return 'Unassigned';
  const matched = canonicalizeAgentCandidate({ name: clean }, ivrDir);
  return matched ? matched.name : clean;
}

function dedupCanonicalDemoList(values: Array<string | null | undefined>, ivrDir: CanonicalAgentEntry[]): string[] {
  const seen = new Map<string, string>();
  for (const v of values) {
    const resolved = resolveCanonicalDemoName(v, ivrDir);
    if (!resolved) continue;
    const key = resolved.toLowerCase();
    if (!seen.has(key)) seen.set(key, resolved);
  }
  return Array.from(seen.values()).sort((a, b) => a.localeCompare(b));
}

function resolveRawVariantsForFilter(
  selectedValue: unknown,
  distinctDbValues: string[],
  ivrDir: CanonicalAgentEntry[]
): string[] {
  const selected = String(selectedValue || '').trim();
  const targetCanonical = resolveCanonicalDemoName(selected, ivrDir);
  if (!targetCanonical) return [selected];
  const targetLower = targetCanonical.toLowerCase();
  const matches = new Set<string>([selected, targetCanonical]);
  for (const dbVal of distinctDbValues) {
    const resolved = resolveCanonicalDemoName(dbVal, ivrDir);
    if (resolved && resolved.toLowerCase() === targetLower) {
      matches.add(dbVal);
    }
  }
  return Array.from(matches);
}

const router = Router();

const isUuid = (v?: string): boolean =>
  !!v && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);

const demoInputSchema = z.object({
  demoDateText: z.string().max(150).optional(),
  demoDate: z.string().optional().nullable(),
  demoTimeSlot: z.string().max(100).optional().nullable(),
  clientName: z.string().min(1, 'Client Name is required').max(200),
  clientContact: z.string().min(5, 'Client Contact is required').max(50),
  technicalPerson: z.string().max(150).optional().nullable(),
  status: z.string().min(1).max(80).default('Demo Done'),
  paymentReceived: z.union([z.number(), z.string(), z.null()]).optional(),
  agentName: z.string().max(150).optional().nullable(),
  source: z.string().max(150).optional().nullable(),
  notes: z.string().max(4000).optional().nullable(),
});

function parsePaymentAmount(raw: unknown): number | null {
  if (raw === undefined || raw === null) return null;
  const cleaned = String(raw).replace(/[₹,\s]/g, '').trim();
  if (!cleaned) return null;
  const num = Number(cleaned);
  return Number.isFinite(num) && num >= 0 ? Math.round(num * 100) / 100 : null;
}

// Metadata / dropdown suggestions for Create & Edit Demo forms
router.get('/meta', requirePermission('demos', 'all', 'view'), async (_req: Request, res: Response) => {
  try {
    await ensureDemoSchema();
    const payload = await getDemoCached('meta', async () => {
      const pool = getPool();
      const [ivrDir, techRes, agentRes, sourceRes, leadSourcesRes, statusRes, crmUsersRes] = await Promise.all([
        getDemoCanonicalIvrDirectory(pool),
        pool.request().query<{ val: string }>(
          "SELECT DISTINCT LTRIM(RTRIM(technical_person)) as val FROM demos WHERE deleted_at IS NULL AND technical_person IS NOT NULL AND LTRIM(RTRIM(technical_person)) <> '' ORDER BY val ASC"
        ),
        pool.request().query<{ val: string }>(
          "SELECT DISTINCT LTRIM(RTRIM(agent_name)) as val FROM demos WHERE deleted_at IS NULL AND agent_name IS NOT NULL AND LTRIM(RTRIM(agent_name)) <> '' ORDER BY val ASC"
        ),
        pool.request().query<{ val: string }>(
          "SELECT DISTINCT LTRIM(RTRIM(source)) as val FROM demos WHERE deleted_at IS NULL AND source IS NOT NULL AND LTRIM(RTRIM(source)) <> '' ORDER BY val ASC"
        ),
        pool.request().query<{ val: string }>(
          "SELECT DISTINCT LTRIM(RTRIM(name)) as val FROM lead_sources WHERE is_active = 1 AND name IS NOT NULL AND LTRIM(RTRIM(name)) <> '' ORDER BY val ASC"
        ).catch(() => ({ recordset: [] as Array<{ val: string }> })),
        pool.request().query<{ val: string }>(
          "SELECT DISTINCT LTRIM(RTRIM(status)) as val FROM demos WHERE deleted_at IS NULL AND status IS NOT NULL AND LTRIM(RTRIM(status)) <> '' ORDER BY val ASC"
        ),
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
      for (const u of crmUsersRes.recordset || []) {
        const canonical = resolveCanonicalDemoName(u.full_name, ivrDir);
        if (!canonical) continue;
        const roleLower = String(u.role_name || '').trim().toLowerCase();
        if (roleLower === 'support' && !supportUsersDedupMap.has(canonical.toLowerCase())) {
          supportUsersDedupMap.set(canonical.toLowerCase(), { id: u.id, name: canonical });
        }
        if (['sales', 'support', 'admin'].includes(roleLower) && !salesUsersDedupMap.has(canonical.toLowerCase())) {
          salesUsersDedupMap.set(canonical.toLowerCase(), { id: u.id, name: canonical });
        }
      }

      const mergedSources = Array.from(
        new Set([
          ...(leadSourcesRes.recordset || []).map((r) => r.val),
          ...sourceRes.recordset.map((r) => r.val),
        ].filter(Boolean))
      ).sort((a, b) => a.localeCompare(b));

      return {
        supportUsers: Array.from(supportUsersDedupMap.values()),
        salesUsers: Array.from(salesUsersDedupMap.values()),
        technicalPersons: dedupCanonicalDemoList(techRes.recordset.map((r) => r.val), ivrDir),
        agentNames: dedupCanonicalDemoList(agentRes.recordset.map((r) => r.val), ivrDir),
        sources: mergedSources,
        statuses: statusRes.recordset.map((r) => r.val),
      };
    });

    sendSuccess(res, payload);
  } catch (err: any) {
    sendError(res, err.message, 500);
  }
});

function buildDemoWhereBinder(
  pool: ReturnType<typeof getPool>,
  query: Request['query'],
  techVariants?: string[],
  agentVariants?: string[]
) {
  return () => {
    const r = pool.request();
    const where: string[] = ['deleted_at IS NULL'];

    if (query.search && String(query.search).trim()) {
      where.push(`(
        client_name LIKE @search OR
        client_contact LIKE @search OR
        technical_person LIKE @search OR
        agent_name LIKE @search OR
        source LIKE @search OR
        status LIKE @search OR
        demo_date_text LIKE @search
      )`);
      r.input('search', sql.NVarChar, `%${String(query.search).trim()}%`);
    }
    if (query.status && query.status !== 'all') {
      where.push('LOWER(LTRIM(RTRIM(status))) = LOWER(LTRIM(RTRIM(@status)))');
      r.input('status', sql.NVarChar, String(query.status));
    }
    if (query.technicalPerson && query.technicalPerson !== 'all') {
      if (query.technicalPerson === '__none__') {
        where.push("(technical_person IS NULL OR LTRIM(RTRIM(technical_person)) = '')");
      } else {
        const list = techVariants && techVariants.length > 0 ? techVariants : [String(query.technicalPerson)];
        const placeholders = list.map((_, idx) => `LOWER(LTRIM(RTRIM(@tech_${idx})))`);
        list.forEach((v, idx) => r.input(`tech_${idx}`, sql.NVarChar, v));
        where.push(`LOWER(LTRIM(RTRIM(technical_person))) IN (${placeholders.join(', ')})`);
      }
    }
    if (query.agentName && query.agentName !== 'all') {
      if (query.agentName === '__none__') {
        where.push("(agent_name IS NULL OR LTRIM(RTRIM(agent_name)) = '')");
      } else {
        const list = agentVariants && agentVariants.length > 0 ? agentVariants : [String(query.agentName)];
        const placeholders = list.map((_, idx) => `LOWER(LTRIM(RTRIM(@agent_${idx})))`);
        list.forEach((v, idx) => r.input(`agent_${idx}`, sql.NVarChar, v));
        where.push(`LOWER(LTRIM(RTRIM(agent_name))) IN (${placeholders.join(', ')})`);
      }
    }
    if (query.source && query.source !== 'all') {
      if (query.source === '__none__') {
        where.push("(source IS NULL OR LTRIM(RTRIM(source)) = '')");
      } else {
        where.push('LOWER(LTRIM(RTRIM(source))) = LOWER(LTRIM(RTRIM(@source)))');
        r.input('source', sql.NVarChar, String(query.source));
      }
    }
    const toIstDateOnly = (raw: unknown): string | null => {
      const s = String(raw || '').trim();
      if (!s) return null;
      if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
      const d = new Date(s);
      if (Number.isNaN(d.getTime())) return null;
      return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(d);
    };

    const df = query.dateFrom ? toIstDateOnly(query.dateFrom) : null;
    if (df) {
      where.push("COALESCE(CAST(demo_date AS DATE), CAST(created_at AT TIME ZONE 'UTC' AT TIME ZONE 'India Standard Time' AS DATE)) >= CAST(@date_from AS DATE)");
      r.input('date_from', sql.VarChar(10), df);
    }
    const dt = query.dateTo ? toIstDateOnly(query.dateTo) : null;
    if (dt) {
      where.push("COALESCE(CAST(demo_date AS DATE), CAST(created_at AT TIME ZONE 'UTC' AT TIME ZONE 'India Standard Time' AS DATE)) <= CAST(@date_to AS DATE)");
      r.input('date_to', sql.VarChar(10), dt);
    }

    return { r, whereSql: `WHERE ${where.join(' AND ')}` };
  };
}

// Comprehensive Demo Analytics endpoint (Date & Time, Technical Person, Agent, Source, Status, Payment)
router.get('/analytics', requirePermission('demos', 'all', 'view'), async (req: Request, res: Response) => {
  try {
    await ensureDemoSchema();
    const cacheKey = `analytics:${JSON.stringify({
      search: req.query.search || '',
      status: req.query.status || 'all',
      technicalPerson: req.query.technicalPerson || 'all',
      agentName: req.query.agentName || 'all',
      source: req.query.source || 'all',
      dateFrom: req.query.dateFrom || '',
      dateTo: req.query.dateTo || '',
    })}`;

    const analyticsPayload = await getDemoCached(cacheKey, async () => {
      const pool = getPool();
      const [ivrDir, rawTechDistinct, rawAgentDistinct] = await Promise.all([
        getDemoCanonicalIvrDirectory(pool),
        pool.request().query<{ val: string }>(
          "SELECT DISTINCT LTRIM(RTRIM(technical_person)) as val FROM demos WHERE deleted_at IS NULL AND technical_person IS NOT NULL AND LTRIM(RTRIM(technical_person)) <> ''"
        ),
        pool.request().query<{ val: string }>(
          "SELECT DISTINCT LTRIM(RTRIM(agent_name)) as val FROM demos WHERE deleted_at IS NULL AND agent_name IS NOT NULL AND LTRIM(RTRIM(agent_name)) <> ''"
        ),
      ]);

      const techVariants =
        req.query.technicalPerson && req.query.technicalPerson !== 'all' && req.query.technicalPerson !== '__none__'
          ? resolveRawVariantsForFilter(req.query.technicalPerson, rawTechDistinct.recordset.map((x) => x.val), ivrDir)
          : undefined;
      const agentVariants =
        req.query.agentName && req.query.agentName !== 'all' && req.query.agentName !== '__none__'
          ? resolveRawVariantsForFilter(req.query.agentName, rawAgentDistinct.recordset.map((x) => x.val), ivrDir)
          : undefined;

      const bind = buildDemoWhereBinder(pool, req.query, techVariants, agentVariants);
      const qSummary = bind();
      const qDate = bind();
      const qTime = bind();
      const qStatus = bind();
      const qTech = bind();
      const qAgent = bind();
      const qSource = bind();
      const qPaySlab = bind();
      const qPayExact = bind();

      const dateExpr = "COALESCE(CAST(demo_date AS DATE), CAST(created_at AT TIME ZONE 'UTC' AT TIME ZONE 'India Standard Time' AS DATE))";

      const [
        summaryRes,
        dateRes,
        timeRes,
        statusRes,
        techRes,
        agentRes,
        sourceRes,
        paySlabRes,
        payExactRes,
        techOpts,
        agentOpts,
        sourceOpts,
        statusOpts,
      ] = await Promise.all([
        qSummary.r.query<{
          total: number;
          payment_done: number;
          demo_done: number;
          half_demo: number;
          scheduled: number;
          declined_or_cancelled: number;
          paid_count: number;
          unpaid_count: number;
          total_payment_received: number;
          avg_payment: number;
          min_date: Date | null;
          max_date: Date | null;
        }>(`
          SELECT
            COUNT(1) as total,
            ISNULL(SUM(CASE WHEN LOWER(LTRIM(RTRIM(status))) = 'payment done' THEN 1 ELSE 0 END), 0) as payment_done,
            ISNULL(SUM(CASE WHEN LOWER(LTRIM(RTRIM(status))) = 'demo done' THEN 1 ELSE 0 END), 0) as demo_done,
            ISNULL(SUM(CASE WHEN LOWER(LTRIM(RTRIM(status))) = 'half demo' THEN 1 ELSE 0 END), 0) as half_demo,
            ISNULL(SUM(CASE WHEN LOWER(LTRIM(RTRIM(status))) IN ('scheduled', 'rescheduled', 'pending') THEN 1 ELSE 0 END), 0) as scheduled,
            ISNULL(SUM(CASE WHEN LOWER(LTRIM(RTRIM(status))) IN ('subscription declined', 'cancelled', 'no show') THEN 1 ELSE 0 END), 0) as declined_or_cancelled,
            ISNULL(SUM(CASE WHEN ISNULL(payment_received, 0) > 0 THEN 1 ELSE 0 END), 0) as paid_count,
            ISNULL(SUM(CASE WHEN ISNULL(payment_received, 0) <= 0 THEN 1 ELSE 0 END), 0) as unpaid_count,
            ISNULL(SUM(ISNULL(payment_received, 0)), 0) as total_payment_received,
            ISNULL(AVG(CASE WHEN ISNULL(payment_received, 0) > 0 THEN CAST(payment_received AS FLOAT) ELSE NULL END), 0) as avg_payment,
            MIN(${dateExpr}) as min_date,
            MAX(${dateExpr}) as max_date
          FROM demos
          ${qSummary.whereSql}
        `),
        qDate.r.query<{
          iso_date: Date;
          total: number;
          payment_done: number;
          demo_done: number;
          half_demo: number;
          payment_amount: number;
        }>(`
          SELECT
            ${dateExpr} as iso_date,
            COUNT(1) as total,
            ISNULL(SUM(CASE WHEN LOWER(LTRIM(RTRIM(status))) = 'payment done' THEN 1 ELSE 0 END), 0) as payment_done,
            ISNULL(SUM(CASE WHEN LOWER(LTRIM(RTRIM(status))) = 'demo done' THEN 1 ELSE 0 END), 0) as demo_done,
            ISNULL(SUM(CASE WHEN LOWER(LTRIM(RTRIM(status))) = 'half demo' THEN 1 ELSE 0 END), 0) as half_demo,
            ISNULL(SUM(ISNULL(payment_received, 0)), 0) as payment_amount
          FROM demos
          ${qDate.whereSql}
          GROUP BY ${dateExpr}
          ORDER BY ${dateExpr} ASC
        `),
        qTime.r.query<{
          time_slot: string;
          total: number;
          payment_done: number;
          demo_done: number;
          payment_amount: number;
        }>(`
          SELECT
            COALESCE(NULLIF(LTRIM(RTRIM(demo_time_slot)), ''), 'Unspecified') as time_slot,
            COUNT(1) as total,
            ISNULL(SUM(CASE WHEN LOWER(LTRIM(RTRIM(status))) = 'payment done' THEN 1 ELSE 0 END), 0) as payment_done,
            ISNULL(SUM(CASE WHEN LOWER(LTRIM(RTRIM(status))) = 'demo done' THEN 1 ELSE 0 END), 0) as demo_done,
            ISNULL(SUM(ISNULL(payment_received, 0)), 0) as payment_amount
          FROM demos
          ${qTime.whereSql}
          GROUP BY COALESCE(NULLIF(LTRIM(RTRIM(demo_time_slot)), ''), 'Unspecified')
          ORDER BY total DESC, time_slot ASC
        `),
        qStatus.r.query<{
          status: string;
          total: number;
          payment_amount: number;
        }>(`
          SELECT
            COALESCE(NULLIF(LTRIM(RTRIM(status)), ''), 'Unspecified') as status,
            COUNT(1) as total,
            ISNULL(SUM(ISNULL(payment_received, 0)), 0) as payment_amount
          FROM demos
          ${qStatus.whereSql}
          GROUP BY COALESCE(NULLIF(LTRIM(RTRIM(status)), ''), 'Unspecified')
          ORDER BY total DESC
        `),
        qTech.r.query<{
          name: string;
          total: number;
          payment_done: number;
          demo_done: number;
          half_demo: number;
          payment_amount: number;
        }>(`
          SELECT
            COALESCE(NULLIF(LTRIM(RTRIM(technical_person)), ''), 'Unassigned') as name,
            COUNT(1) as total,
            ISNULL(SUM(CASE WHEN LOWER(LTRIM(RTRIM(status))) = 'payment done' THEN 1 ELSE 0 END), 0) as payment_done,
            ISNULL(SUM(CASE WHEN LOWER(LTRIM(RTRIM(status))) = 'demo done' THEN 1 ELSE 0 END), 0) as demo_done,
            ISNULL(SUM(CASE WHEN LOWER(LTRIM(RTRIM(status))) = 'half demo' THEN 1 ELSE 0 END), 0) as half_demo,
            ISNULL(SUM(ISNULL(payment_received, 0)), 0) as payment_amount
          FROM demos
          ${qTech.whereSql}
          GROUP BY COALESCE(NULLIF(LTRIM(RTRIM(technical_person)), ''), 'Unassigned')
          ORDER BY total DESC, payment_amount DESC
        `),
        qAgent.r.query<{
          name: string;
          total: number;
          payment_done: number;
          demo_done: number;
          half_demo: number;
          payment_amount: number;
        }>(`
          SELECT
            COALESCE(NULLIF(LTRIM(RTRIM(agent_name)), ''), 'Unassigned') as name,
            COUNT(1) as total,
            ISNULL(SUM(CASE WHEN LOWER(LTRIM(RTRIM(status))) = 'payment done' THEN 1 ELSE 0 END), 0) as payment_done,
            ISNULL(SUM(CASE WHEN LOWER(LTRIM(RTRIM(status))) = 'demo done' THEN 1 ELSE 0 END), 0) as demo_done,
            ISNULL(SUM(CASE WHEN LOWER(LTRIM(RTRIM(status))) = 'half demo' THEN 1 ELSE 0 END), 0) as half_demo,
            ISNULL(SUM(ISNULL(payment_received, 0)), 0) as payment_amount
          FROM demos
          ${qAgent.whereSql}
          GROUP BY COALESCE(NULLIF(LTRIM(RTRIM(agent_name)), ''), 'Unassigned')
          ORDER BY total DESC, payment_amount DESC
        `),
        qSource.r.query<{
          name: string;
          total: number;
          payment_done: number;
          demo_done: number;
          payment_amount: number;
        }>(`
          SELECT
            COALESCE(NULLIF(LTRIM(RTRIM(source)), ''), 'Direct / Blank') as name,
            COUNT(1) as total,
            ISNULL(SUM(CASE WHEN LOWER(LTRIM(RTRIM(status))) = 'payment done' THEN 1 ELSE 0 END), 0) as payment_done,
            ISNULL(SUM(CASE WHEN LOWER(LTRIM(RTRIM(status))) = 'demo done' THEN 1 ELSE 0 END), 0) as demo_done,
            ISNULL(SUM(ISNULL(payment_received, 0)), 0) as payment_amount
          FROM demos
          ${qSource.whereSql}
          GROUP BY COALESCE(NULLIF(LTRIM(RTRIM(source)), ''), 'Direct / Blank')
          ORDER BY total DESC, payment_amount DESC
        `),
        qPaySlab.r.query<{
          slab: string;
          sort_key: number;
          total: number;
          payment_amount: number;
        }>(`
          SELECT
            CASE
              WHEN ISNULL(payment_received, 0) <= 0 THEN N'Unpaid (₹0)'
              WHEN payment_received <= 8500 THEN N'₹1 - ₹8,500'
              WHEN payment_received <= 11000 THEN N'₹8,501 - ₹11,000'
              ELSE N'₹11,001+'
            END as slab,
            CASE
              WHEN ISNULL(payment_received, 0) <= 0 THEN 0
              WHEN payment_received <= 8500 THEN 1
              WHEN payment_received <= 11000 THEN 2
              ELSE 3
            END as sort_key,
            COUNT(1) as total,
            ISNULL(SUM(ISNULL(payment_received, 0)), 0) as payment_amount
          FROM demos
          ${qPaySlab.whereSql}
          GROUP BY
            CASE
              WHEN ISNULL(payment_received, 0) <= 0 THEN N'Unpaid (₹0)'
              WHEN payment_received <= 8500 THEN N'₹1 - ₹8,500'
              WHEN payment_received <= 11000 THEN N'₹8,501 - ₹11,000'
              ELSE N'₹11,001+'
            END,
            CASE
              WHEN ISNULL(payment_received, 0) <= 0 THEN 0
              WHEN payment_received <= 8500 THEN 1
              WHEN payment_received <= 11000 THEN 2
              ELSE 3
            END
          ORDER BY sort_key ASC
        `),
        qPayExact.r.query<{
          amount: number;
          total: number;
          payment_amount: number;
        }>(`
          SELECT
            CAST(payment_received AS FLOAT) as amount,
            COUNT(1) as total,
            ISNULL(SUM(ISNULL(payment_received, 0)), 0) as payment_amount
          FROM demos
          ${qPayExact.whereSql} AND ISNULL(payment_received, 0) > 0
          GROUP BY CAST(payment_received AS FLOAT)
          ORDER BY total DESC, amount DESC
        `),
        pool.request().query<{ val: string }>(
          "SELECT DISTINCT LTRIM(RTRIM(technical_person)) as val FROM demos WHERE deleted_at IS NULL AND technical_person IS NOT NULL AND LTRIM(RTRIM(technical_person)) <> '' ORDER BY val ASC"
        ),
        pool.request().query<{ val: string }>(
          "SELECT DISTINCT LTRIM(RTRIM(agent_name)) as val FROM demos WHERE deleted_at IS NULL AND agent_name IS NOT NULL AND LTRIM(RTRIM(agent_name)) <> '' ORDER BY val ASC"
        ),
        pool.request().query<{ val: string }>(
          "SELECT DISTINCT LTRIM(RTRIM(source)) as val FROM demos WHERE deleted_at IS NULL AND source IS NOT NULL AND LTRIM(RTRIM(source)) <> '' ORDER BY val ASC"
        ),
        pool.request().query<{ val: string }>(
          "SELECT DISTINCT LTRIM(RTRIM(status)) as val FROM demos WHERE deleted_at IS NULL AND status IS NOT NULL AND LTRIM(RTRIM(status)) <> '' ORDER BY val ASC"
        ),
      ]);

      const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
      const formatDateColLabel = (rawDate: Date | string) => {
        const iso = new Date(rawDate).toISOString().slice(0, 10);
        const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
        if (!m) return iso;
        return `${Number(m[3])} ${months[Number(m[2]) - 1] || m[2]}`;
      };

      const s = summaryRes.recordset[0] ?? {
        total: 0,
        payment_done: 0,
        demo_done: 0,
        half_demo: 0,
        scheduled: 0,
        declined_or_cancelled: 0,
        paid_count: 0,
        unpaid_count: 0,
        total_payment_received: 0,
        avg_payment: 0,
        min_date: null,
        max_date: null,
      };

      return {
        summary: {
          ...s,
          total: Number(s.total || 0),
          payment_done: Number(s.payment_done || 0),
          demo_done: Number(s.demo_done || 0),
          half_demo: Number(s.half_demo || 0),
          scheduled: Number(s.scheduled || 0),
          declined_or_cancelled: Number(s.declined_or_cancelled || 0),
          paid_count: Number(s.paid_count || 0),
          unpaid_count: Number(s.unpaid_count || 0),
          total_payment_received: Math.round(Number(s.total_payment_received || 0) * 100) / 100,
          avg_payment: Math.round(Number(s.avg_payment || 0) * 100) / 100,
        },
        byDate: dateRes.recordset.map((r) => ({
          isoDate: new Date(r.iso_date).toISOString().slice(0, 10),
          label: formatDateColLabel(r.iso_date),
          total: Number(r.total || 0),
          paymentDone: Number(r.payment_done || 0),
          demoDone: Number(r.demo_done || 0),
          halfDemo: Number(r.half_demo || 0),
          paymentAmount: Math.round(Number(r.payment_amount || 0) * 100) / 100,
        })),
        byTimeSlot: timeRes.recordset.map((r) => ({
          timeSlot: r.time_slot,
          total: Number(r.total || 0),
          paymentDone: Number(r.payment_done || 0),
          demoDone: Number(r.demo_done || 0),
          paymentAmount: Math.round(Number(r.payment_amount || 0) * 100) / 100,
        })),
        byStatus: statusRes.recordset.map((r) => ({
          status: r.status,
          total: Number(r.total || 0),
          paymentAmount: Math.round(Number(r.payment_amount || 0) * 100) / 100,
        })),
        byTechnicalPerson: (() => {
          const merged = new Map<string, { name: string; total: number; paymentDone: number; demoDone: number; halfDemo: number; paymentAmount: number }>();
          for (const r of techRes.recordset) {
            const canon = resolveCanonicalDemoName(r.name, ivrDir) || r.name;
            const k = canon.toLowerCase();
            const prev = merged.get(k) || { name: canon, total: 0, paymentDone: 0, demoDone: 0, halfDemo: 0, paymentAmount: 0 };
            prev.total += Number(r.total || 0);
            prev.paymentDone += Number(r.payment_done || 0);
            prev.demoDone += Number(r.demo_done || 0);
            prev.halfDemo += Number(r.half_demo || 0);
            prev.paymentAmount = Math.round((prev.paymentAmount + Number(r.payment_amount || 0)) * 100) / 100;
            merged.set(k, prev);
          }
          return Array.from(merged.values()).sort((a, b) => b.total - a.total || b.paymentAmount - a.paymentAmount);
        })(),
        byAgent: (() => {
          const merged = new Map<string, { name: string; total: number; paymentDone: number; demoDone: number; halfDemo: number; paymentAmount: number }>();
          for (const r of agentRes.recordset) {
            const canon = resolveCanonicalDemoName(r.name, ivrDir) || r.name;
            const k = canon.toLowerCase();
            const prev = merged.get(k) || { name: canon, total: 0, paymentDone: 0, demoDone: 0, halfDemo: 0, paymentAmount: 0 };
            prev.total += Number(r.total || 0);
            prev.paymentDone += Number(r.payment_done || 0);
            prev.demoDone += Number(r.demo_done || 0);
            prev.halfDemo += Number(r.half_demo || 0);
            prev.paymentAmount = Math.round((prev.paymentAmount + Number(r.payment_amount || 0)) * 100) / 100;
            merged.set(k, prev);
          }
          return Array.from(merged.values()).sort((a, b) => b.total - a.total || b.paymentAmount - a.paymentAmount);
        })(),
        bySource: sourceRes.recordset.map((r) => ({
          name: r.name,
          total: Number(r.total || 0),
          paymentDone: Number(r.payment_done || 0),
          demoDone: Number(r.demo_done || 0),
          paymentAmount: Math.round(Number(r.payment_amount || 0) * 100) / 100,
        })),
        byPaymentSlab: paySlabRes.recordset.map((r) => ({
          label: r.slab,
          total: Number(r.total || 0),
          paymentAmount: Math.round(Number(r.payment_amount || 0) * 100) / 100,
        })),
        byExactAmount: payExactRes.recordset.map((r) => ({
          amount: Number(r.amount || 0),
          total: Number(r.total || 0),
          paymentAmount: Math.round(Number(r.payment_amount || 0) * 100) / 100,
        })),
        filterOptions: {
          technicalPersons: dedupCanonicalDemoList(
            techOpts.recordset.map((r) => r.val),
            ivrDir
          ),
          agentNames: dedupCanonicalDemoList(agentOpts.recordset.map((r) => r.val), ivrDir),
          sources: sourceOpts.recordset.map((r) => r.val),
          statuses: statusOpts.recordset.map((r) => r.val),
        },
      };
    });

    sendSuccess(res, analyticsPayload);
  } catch (err: any) {
    sendError(res, err.message, 500);
  }
});

// List demos with pagination, filters, and full DB stats (cached)
router.get('/', requirePermission('demos', 'all', 'view'), async (req: Request, res: Response) => {
  try {
    await ensureDemoSchema();
    const { page, limit } = getPaginationParams(req.query);
    const offset = (page - 1) * limit;

    const allowedSortCols: Record<string, string> = {
      demo_date_text: 'ISNULL(demo_date, CAST(created_at AS DATE))',
      client_name: 'client_name',
      technical_person: 'technical_person',
      status: 'status',
      payment_received: 'ISNULL(payment_received, 0)',
      agent_name: 'agent_name',
      source: 'source',
      created_at: 'created_at',
    };
    const sortKey = String(req.query.sortBy || 'demo_date_text');
    const sortCol = allowedSortCols[sortKey] || 'ISNULL(demo_date, CAST(created_at AS DATE))';
    const sortDir = String(req.query.sortOrder || 'DESC').toUpperCase() === 'ASC' ? 'ASC' : 'DESC';
    const orderBySql = sortCol === 'created_at' ? `created_at ${sortDir}` : `${sortCol} ${sortDir}, created_at DESC`;

    const cacheKey = `list:${JSON.stringify({
      page,
      limit,
      sortKey,
      sortDir,
      search: req.query.search || '',
      status: req.query.status || 'all',
      technicalPerson: req.query.technicalPerson || 'all',
      agentName: req.query.agentName || 'all',
      source: req.query.source || 'all',
      dateFrom: req.query.dateFrom || '',
      dateTo: req.query.dateTo || '',
    })}`;

    const listPayload = await getDemoCached(cacheKey, async () => {
      const pool = getPool();
      const [ivrDir, rawTechDistinct, rawAgentDistinct] = await Promise.all([
        getDemoCanonicalIvrDirectory(pool),
        pool.request().query<{ val: string }>(
          "SELECT DISTINCT LTRIM(RTRIM(technical_person)) as val FROM demos WHERE deleted_at IS NULL AND technical_person IS NOT NULL AND LTRIM(RTRIM(technical_person)) <> ''"
        ),
        pool.request().query<{ val: string }>(
          "SELECT DISTINCT LTRIM(RTRIM(agent_name)) as val FROM demos WHERE deleted_at IS NULL AND agent_name IS NOT NULL AND LTRIM(RTRIM(agent_name)) <> ''"
        ),
      ]);
      const techVariants =
        req.query.technicalPerson && req.query.technicalPerson !== 'all' && req.query.technicalPerson !== '__none__'
          ? resolveRawVariantsForFilter(req.query.technicalPerson, rawTechDistinct.recordset.map((x) => x.val), ivrDir)
          : undefined;
      const agentVariants =
        req.query.agentName && req.query.agentName !== 'all' && req.query.agentName !== '__none__'
          ? resolveRawVariantsForFilter(req.query.agentName, rawAgentDistinct.recordset.map((x) => x.val), ivrDir)
          : undefined;

      const bind = buildDemoWhereBinder(pool, req.query, techVariants, agentVariants);
      const statsQ = bind();
      const listQ = bind();
      listQ.r.input('offset', sql.Int, offset);
      listQ.r.input('limit', sql.Int, limit);

      const [statsRes, listRes, techOpts, agentOpts, sourceOpts, statusOpts] = await Promise.all([
        statsQ.r.query<{
          total: number;
          payment_done: number;
          demo_done: number;
          half_demo: number;
          scheduled: number;
          total_payment_received: number;
        }>(`
          SELECT
            COUNT(1) as total,
            ISNULL(SUM(CASE WHEN LOWER(LTRIM(RTRIM(status))) = 'payment done' THEN 1 ELSE 0 END), 0) as payment_done,
            ISNULL(SUM(CASE WHEN LOWER(LTRIM(RTRIM(status))) = 'demo done' THEN 1 ELSE 0 END), 0) as demo_done,
            ISNULL(SUM(CASE WHEN LOWER(LTRIM(RTRIM(status))) = 'half demo' THEN 1 ELSE 0 END), 0) as half_demo,
            ISNULL(SUM(CASE WHEN LOWER(LTRIM(RTRIM(status))) IN ('scheduled', 'rescheduled', 'pending') THEN 1 ELSE 0 END), 0) as scheduled,
            ISNULL(SUM(ISNULL(payment_received, 0)), 0) as total_payment_received
          FROM demos
          ${statsQ.whereSql}
        `),
        listQ.r.query(`
          SELECT *
          FROM demos
          ${listQ.whereSql}
          ORDER BY ${orderBySql}
          OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY
        `),
        pool.request().query<{ val: string }>(
          "SELECT DISTINCT LTRIM(RTRIM(technical_person)) as val FROM demos WHERE deleted_at IS NULL AND technical_person IS NOT NULL AND LTRIM(RTRIM(technical_person)) <> '' ORDER BY val ASC"
        ),
        pool.request().query<{ val: string }>(
          "SELECT DISTINCT LTRIM(RTRIM(agent_name)) as val FROM demos WHERE deleted_at IS NULL AND agent_name IS NOT NULL AND LTRIM(RTRIM(agent_name)) <> '' ORDER BY val ASC"
        ),
        pool.request().query<{ val: string }>(
          "SELECT DISTINCT LTRIM(RTRIM(source)) as val FROM demos WHERE deleted_at IS NULL AND source IS NOT NULL AND LTRIM(RTRIM(source)) <> '' ORDER BY val ASC"
        ),
        pool.request().query<{ val: string }>(
          "SELECT DISTINCT LTRIM(RTRIM(status)) as val FROM demos WHERE deleted_at IS NULL AND status IS NOT NULL AND LTRIM(RTRIM(status)) <> '' ORDER BY val ASC"
        ),
      ]);

      const s = statsRes.recordset[0] ?? {
        total: 0,
        payment_done: 0,
        demo_done: 0,
        half_demo: 0,
        scheduled: 0,
        total_payment_received: 0,
      };

      const totalPages = Math.max(1, Math.ceil((s.total || 0) / limit));

      return {
        success: true,
        data: (listRes.recordset || []).map((row: any) => ({
          ...row,
          technical_person: resolveCanonicalDemoName(row.technical_person, ivrDir) || row.technical_person,
          agent_name: resolveCanonicalDemoName(row.agent_name, ivrDir) || row.agent_name,
        })),
        pagination: {
          page,
          limit,
          total: s.total,
          totalPages,
          hasNextPage: page < totalPages,
          hasPrevPage: page > 1,
        },
        stats: s,
        filterOptions: {
          technicalPersons: dedupCanonicalDemoList(
            techOpts.recordset.map((r) => r.val),
            ivrDir
          ),
          agentNames: dedupCanonicalDemoList(agentOpts.recordset.map((r) => r.val), ivrDir),
          sources: sourceOpts.recordset.map((r) => r.val),
          statuses: statusOpts.recordset.map((r) => r.val),
        },
      };
    });

    res.status(200).json(listPayload);
  } catch (err: any) {
    sendError(res, err.message, 500);
  }
});

// Get single demo by ID (for Edit form)
router.get('/:id', requirePermission('demos', 'all', 'view'), async (req: Request, res: Response) => {
  if (!isUuid(req.params.id)) {
    sendError(res, 'Invalid demo ID', 400);
    return;
  }
  try {
    await ensureDemoSchema();
    const pool = getPool();
    const r = await pool
      .request()
      .input('id', sql.UniqueIdentifier, req.params.id)
      .query('SELECT * FROM demos WHERE id = @id AND deleted_at IS NULL');
    if (!r.recordset[0]) {
      sendError(res, 'Demo record not found', 404);
      return;
    }
    sendSuccess(res, r.recordset[0]);
  } catch (err: any) {
    sendError(res, err.message, 500);
  }
});

// Create single demo
router.post('/', requirePermission('demos', 'all', 'create'), async (req: Request, res: Response) => {
  if (!req.user) { sendError(res, 'Not authenticated', 401); return; }
  const parsed = demoInputSchema.safeParse(req.body);
  if (!parsed.success) {
    sendError(res, 'Validation failed', 400, parsed.error.flatten().fieldErrors as Record<string, string[]>);
    return;
  }

  try {
    await ensureDemoSchema();
    const d = parsed.data;
    const rawDateInput = d.demoDateText?.trim() || d.demoDate || '';
    if (!rawDateInput) {
      sendError(res, 'Demo Date & Time is required', 400);
      return;
    }

    const parsedDt = parseDemoDateTime(rawDateInput, d.demoTimeSlot);
    const displayDateText =
      d.demoDateText?.trim() ||
      (d.demoDate ? formatDemoDisplayDate(d.demoDate, d.demoTimeSlot) : parsedDt.demoDateText);

    const payment = parsePaymentAmount(d.paymentReceived);
    const pool = getPool();
    const ivrDir = await getDemoCanonicalIvrDirectory(pool);
    const canonicalTech = resolveCanonicalDemoName(d.technicalPerson, ivrDir);
    const canonicalAgent = resolveCanonicalDemoName(d.agentName, ivrDir);
    const inserted = await pool
      .request()
      .input('demo_date_text', sql.NVarChar, displayDateText)
      .input('demo_date', sql.Date, parsedDt.demoDate)
      .input('demo_time_slot', sql.NVarChar, parsedDt.demoTimeSlot || null)
      .input('client_name', sql.NVarChar, d.clientName.trim())
      .input('client_contact', sql.NVarChar, d.clientContact.trim())
      .input('technical_person', sql.NVarChar, canonicalTech)
      .input('status', sql.NVarChar, d.status.trim())
      .input('payment_received', sql.Decimal(14, 2), payment)
      .input('agent_name', sql.NVarChar, canonicalAgent)
      .input('source', sql.NVarChar, d.source?.trim() || null)
      .input('notes', sql.NVarChar, d.notes?.trim() || null)
      .input('created_by', sql.UniqueIdentifier, req.user.userId)
      .query(`
        INSERT INTO demos (
          demo_date_text, demo_date, demo_time_slot, client_name, client_contact,
          technical_person, status, payment_received, agent_name, source, notes, created_by
        )
        OUTPUT INSERTED.*
        VALUES (
          @demo_date_text, @demo_date, @demo_time_slot, @client_name, @client_contact,
          @technical_person, @status, @payment_received, @agent_name, @source, @notes, @created_by
        )
      `);

    await invalidateDemoCache();
    sendSuccess(res, inserted.recordset[0], 'Demo created successfully', 201);
  } catch (err: any) {
    sendError(res, err.message, 500);
  }
});

// Update existing demo (via Edit on Create Demo page)
router.put('/:id', requirePermission('demos', 'all', 'edit'), async (req: Request, res: Response) => {
  if (!req.user) { sendError(res, 'Not authenticated', 401); return; }
  if (!isUuid(req.params.id)) { sendError(res, 'Invalid demo ID', 400); return; }

  const parsed = demoInputSchema.safeParse(req.body);
  if (!parsed.success) {
    sendError(res, 'Validation failed', 400, parsed.error.flatten().fieldErrors as Record<string, string[]>);
    return;
  }

  try {
    await ensureDemoSchema();
    const pool = getPool();
    const existsRes = await pool
      .request()
      .input('id', sql.UniqueIdentifier, req.params.id)
      .query('SELECT id FROM demos WHERE id = @id AND deleted_at IS NULL');
    if (!existsRes.recordset[0]) {
      sendError(res, 'Demo record not found', 404);
      return;
    }

    const d = parsed.data;
    const rawDateInput = d.demoDateText?.trim() || d.demoDate || '';
    if (!rawDateInput) {
      sendError(res, 'Demo Date & Time is required', 400);
      return;
    }

    const parsedDt = parseDemoDateTime(rawDateInput, d.demoTimeSlot);
    const displayDateText =
      d.demoDateText?.trim() ||
      (d.demoDate ? formatDemoDisplayDate(d.demoDate, d.demoTimeSlot) : parsedDt.demoDateText);
    const payment = parsePaymentAmount(d.paymentReceived);
    const ivrDir = await getDemoCanonicalIvrDirectory(pool);
    const canonicalTech = resolveCanonicalDemoName(d.technicalPerson, ivrDir);
    const canonicalAgent = resolveCanonicalDemoName(d.agentName, ivrDir);

    const updated = await pool
      .request()
      .input('id', sql.UniqueIdentifier, req.params.id)
      .input('demo_date_text', sql.NVarChar, displayDateText)
      .input('demo_date', sql.Date, parsedDt.demoDate)
      .input('demo_time_slot', sql.NVarChar, parsedDt.demoTimeSlot || null)
      .input('client_name', sql.NVarChar, d.clientName.trim())
      .input('client_contact', sql.NVarChar, d.clientContact.trim())
      .input('technical_person', sql.NVarChar, canonicalTech)
      .input('status', sql.NVarChar, d.status.trim())
      .input('payment_received', sql.Decimal(14, 2), payment)
      .input('agent_name', sql.NVarChar, canonicalAgent)
      .input('source', sql.NVarChar, d.source?.trim() || null)
      .input('notes', sql.NVarChar, d.notes?.trim() || null)
      .input('updated_by', sql.UniqueIdentifier, req.user.userId)
      .query(`
        UPDATE demos
        SET demo_date_text = @demo_date_text,
            demo_date = @demo_date,
            demo_time_slot = @demo_time_slot,
            client_name = @client_name,
            client_contact = @client_contact,
            technical_person = @technical_person,
            status = @status,
            payment_received = @payment_received,
            agent_name = @agent_name,
            source = @source,
            notes = @notes,
            updated_by = @updated_by,
            updated_at = GETUTCDATE()
        OUTPUT INSERTED.*
        WHERE id = @id AND deleted_at IS NULL
      `);

    await invalidateDemoCache();
    sendSuccess(res, updated.recordset[0], 'Demo updated successfully');
  } catch (err: any) {
    sendError(res, err.message, 500);
  }
});

// Soft delete demo (Super Admin only)
router.delete('/:id', requirePermission('demos', 'all', 'delete'), async (req: Request, res: Response) => {
  if (!isUuid(req.params.id)) { sendError(res, 'Invalid demo ID', 400); return; }
  try {
    await ensureDemoSchema();
    const pool = getPool();
    const r = await pool
      .request()
      .input('id', sql.UniqueIdentifier, req.params.id)
      .query('UPDATE demos SET deleted_at = GETUTCDATE(), updated_at = GETUTCDATE() WHERE id = @id AND deleted_at IS NULL');
    if (r.rowsAffected[0] === 0) {
      sendError(res, 'Demo record not found', 404);
      return;
    }
    await invalidateDemoCache();
    sendSuccess(res, null, 'Demo deleted successfully');
  } catch (err: any) {
    sendError(res, err.message, 500);
  }
});

export default router;
