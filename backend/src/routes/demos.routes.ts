import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { getPool, sql } from '../config/database';
import { ensureDemoSchema } from '../config/demoSchema';
import { requirePermission } from '../middleware/permission.middleware';
import { sendSuccess, sendError } from '../utils/response';
import { getPaginationParams } from '../utils/pagination';
import { parseDemoDateTime, formatDemoDisplayDate } from '../utils/demoDate';
import { getDemoCached, invalidateDemoCache } from '../utils/demoCache';
import { CanonicalAgentEntry } from '../utils/agentDirectory';
import {
  DEMO_CLIENT_TYPE_OPTIONS,
  DEMO_STATUS_OPTIONS,
  DemoDropdownOptions,
  dedupCanonicalDemoList,
  formatDemoClientContact,
  getDemoDropdownOptions,
  matchAllowedOption,
  normalizeDemoClientContact,
  resolveCanonicalDemoName,
  resolveDemoPersonToCrmName,
} from '../utils/demoOptions';

function resolveRawVariantsForFilter(
  selectedValue: unknown,
  distinctDbValues: string[],
  preferredUsers: Array<{ id: string; name: string }>,
  dropdownOpts: DemoDropdownOptions
): string[] {
  const selected = String(selectedValue || '').trim();
  const targetCanonical =
    resolveDemoPersonToCrmName(selected, preferredUsers, dropdownOpts.allCrmUsers, dropdownOpts.ivrDir) ||
    resolveCanonicalDemoName(selected, dropdownOpts.ivrDir);
  if (!targetCanonical) return [selected];
  const targetLower = targetCanonical.toLowerCase();
  const matches = new Set<string>([selected, targetCanonical]);
  for (const dbVal of distinctDbValues) {
    const resolved =
      resolveDemoPersonToCrmName(dbVal, preferredUsers, dropdownOpts.allCrmUsers, dropdownOpts.ivrDir) ||
      resolveCanonicalDemoName(dbVal, dropdownOpts.ivrDir);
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
  demoDateText: z.string().trim().max(150).optional(),
  demoDate: z.string().trim().min(1, 'Demo Date is required'),
  demoTimeSlot: z.string().trim().min(1, 'Demo Time Slot is required').max(100),
  clientName: z.string().trim().min(1, 'Client Name is required').max(200),
  clientContact: z.string().trim().min(10, 'Client Contact must be a valid 10-digit mobile number').max(50),
  clientType: z.string().trim().min(1, 'Client Type is required').max(50),
  technicalPerson: z.string().trim().min(1, 'Technical Person is required').max(150),
  status: z.string().trim().min(1, 'Status is required').max(80),
  paymentReceived: z.union([z.number(), z.string()]),
  agentName: z.string().trim().min(1, 'Sales Agent Name is required').max(150),
  source: z.string().trim().min(1, 'Source is required').max(150),
  notes: z.string().trim().max(4000).optional().nullable(),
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
    const payload = await getDemoCached('meta:v3', async () => {
      const pool = getPool();
      const dropdownOpts = await getDemoDropdownOptions(pool);

      return {
        supportUsers: dropdownOpts.supportUsers,
        salesUsers: dropdownOpts.salesUsers,
        technicalPersons: dropdownOpts.supportUsers.map((u) => u.name),
        agentNames: dropdownOpts.salesUsers.map((u) => u.name),
        sources: dropdownOpts.sources,
        statuses: dropdownOpts.statuses,
        clientTypes: dropdownOpts.clientTypes,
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
    const where: string[] = ['d.deleted_at IS NULL'];

    if (query.search && String(query.search).trim()) {
      where.push(`(
        d.client_name LIKE @search OR
        d.client_contact LIKE @search OR
        d.client_type LIKE @search OR
        d.technical_person LIKE @search OR
        d.agent_name LIKE @search OR
        d.source LIKE @search OR
        d.status LIKE @search OR
        d.demo_date_text LIKE @search OR
        d.notes LIKE @search OR
        EXISTS (
          SELECT 1 FROM demo_notes dn
          WHERE dn.demo_id = d.id AND dn.note_text LIKE @search
        )
      )`);
      r.input('search', sql.NVarChar, `%${String(query.search).trim()}%`);
    }
    if (query.clientType && query.clientType !== 'all') {
      if (query.clientType === '__none__') {
        where.push("(d.client_type IS NULL OR LTRIM(RTRIM(d.client_type)) = '')");
      } else {
        where.push('LOWER(LTRIM(RTRIM(d.client_type))) = LOWER(LTRIM(RTRIM(@client_type)))');
        r.input('client_type', sql.NVarChar, String(query.clientType));
      }
    }
    if (query.status && query.status !== 'all') {
      where.push('LOWER(LTRIM(RTRIM(d.status))) = LOWER(LTRIM(RTRIM(@status)))');
      r.input('status', sql.NVarChar, String(query.status));
    }
    if (query.technicalPerson && query.technicalPerson !== 'all') {
      if (query.technicalPerson === '__none__') {
        where.push("(d.technical_person IS NULL OR LTRIM(RTRIM(d.technical_person)) = '')");
      } else {
        const list = techVariants && techVariants.length > 0 ? techVariants : [String(query.technicalPerson)];
        const placeholders = list.map((_, idx) => `LOWER(LTRIM(RTRIM(@tech_${idx})))`);
        list.forEach((v, idx) => r.input(`tech_${idx}`, sql.NVarChar, v));
        where.push(`LOWER(LTRIM(RTRIM(d.technical_person))) IN (${placeholders.join(', ')})`);
      }
    }
    if (query.agentName && query.agentName !== 'all') {
      if (query.agentName === '__none__') {
        where.push("(d.agent_name IS NULL OR LTRIM(RTRIM(d.agent_name)) = '')");
      } else {
        const list = agentVariants && agentVariants.length > 0 ? agentVariants : [String(query.agentName)];
        const placeholders = list.map((_, idx) => `LOWER(LTRIM(RTRIM(@agent_${idx})))`);
        list.forEach((v, idx) => r.input(`agent_${idx}`, sql.NVarChar, v));
        where.push(`LOWER(LTRIM(RTRIM(d.agent_name))) IN (${placeholders.join(', ')})`);
      }
    }
    if (query.source && query.source !== 'all') {
      if (query.source === '__none__') {
        where.push("(d.source IS NULL OR LTRIM(RTRIM(d.source)) = '')");
      } else {
        where.push('LOWER(LTRIM(RTRIM(d.source))) = LOWER(LTRIM(RTRIM(@source)))');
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
      where.push("COALESCE(CAST(d.demo_date AS DATE), CAST(d.created_at AT TIME ZONE 'UTC' AT TIME ZONE 'India Standard Time' AS DATE)) >= CAST(@date_from AS DATE)");
      r.input('date_from', sql.VarChar(10), df);
    }
    const dt = query.dateTo ? toIstDateOnly(query.dateTo) : null;
    if (dt) {
      where.push("COALESCE(CAST(d.demo_date AS DATE), CAST(d.created_at AT TIME ZONE 'UTC' AT TIME ZONE 'India Standard Time' AS DATE)) <= CAST(@date_to AS DATE)");
      r.input('date_to', sql.VarChar(10), dt);
    }

    return { r, whereSql: `WHERE ${where.join(' AND ')}` };
  };
}

// Comprehensive Demo Analytics endpoint (Date & Time, Technical Person, Agent, Source, Status, Payment)
router.get('/analytics', requirePermission('demos', 'all', 'view'), async (req: Request, res: Response) => {
  try {
    await ensureDemoSchema();
    const cacheKey = `analytics:v3:${JSON.stringify({
      search: req.query.search || '',
      status: req.query.status || 'all',
      clientType: req.query.clientType || 'all',
      technicalPerson: req.query.technicalPerson || 'all',
      agentName: req.query.agentName || 'all',
      source: req.query.source || 'all',
      dateFrom: req.query.dateFrom || '',
      dateTo: req.query.dateTo || '',
    })}`;

    const analyticsPayload = await getDemoCached(cacheKey, async () => {
      const pool = getPool();
      const [dropdownOpts, rawTechDistinct, rawAgentDistinct] = await Promise.all([
        getDemoDropdownOptions(pool),
        pool.request().query<{ val: string }>(
          "SELECT DISTINCT LTRIM(RTRIM(technical_person)) as val FROM demos WHERE deleted_at IS NULL AND technical_person IS NOT NULL AND LTRIM(RTRIM(technical_person)) <> ''"
        ),
        pool.request().query<{ val: string }>(
          "SELECT DISTINCT LTRIM(RTRIM(agent_name)) as val FROM demos WHERE deleted_at IS NULL AND agent_name IS NOT NULL AND LTRIM(RTRIM(agent_name)) <> ''"
        ),
      ]);

      const techVariants =
        req.query.technicalPerson && req.query.technicalPerson !== 'all' && req.query.technicalPerson !== '__none__'
          ? resolveRawVariantsForFilter(
              req.query.technicalPerson,
              rawTechDistinct.recordset.map((x) => x.val),
              dropdownOpts.supportUsers,
              dropdownOpts
            )
          : undefined;
      const agentVariants =
        req.query.agentName && req.query.agentName !== 'all' && req.query.agentName !== '__none__'
          ? resolveRawVariantsForFilter(
              req.query.agentName,
              rawAgentDistinct.recordset.map((x) => x.val),
              dropdownOpts.salesUsers,
              dropdownOpts
            )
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

      const dateExpr = "COALESCE(CAST(d.demo_date AS DATE), CAST(d.created_at AT TIME ZONE 'UTC' AT TIME ZONE 'India Standard Time' AS DATE))";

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
            ISNULL(SUM(CASE WHEN LOWER(LTRIM(RTRIM(d.status))) = 'payment done' THEN 1 ELSE 0 END), 0) as payment_done,
            ISNULL(SUM(CASE WHEN LOWER(LTRIM(RTRIM(d.status))) = 'demo done' THEN 1 ELSE 0 END), 0) as demo_done,
            ISNULL(SUM(CASE WHEN LOWER(LTRIM(RTRIM(d.status))) = 'half demo' THEN 1 ELSE 0 END), 0) as half_demo,
            ISNULL(SUM(CASE WHEN LOWER(LTRIM(RTRIM(d.status))) IN ('scheduled', 'rescheduled', 'pending') THEN 1 ELSE 0 END), 0) as scheduled,
            ISNULL(SUM(CASE WHEN LOWER(LTRIM(RTRIM(d.status))) IN ('subscription declined', 'cancelled', 'no show') THEN 1 ELSE 0 END), 0) as declined_or_cancelled,
            ISNULL(SUM(CASE WHEN ISNULL(d.payment_received, 0) > 0 THEN 1 ELSE 0 END), 0) as paid_count,
            ISNULL(SUM(CASE WHEN ISNULL(d.payment_received, 0) <= 0 THEN 1 ELSE 0 END), 0) as unpaid_count,
            ISNULL(SUM(ISNULL(d.payment_received, 0)), 0) as total_payment_received,
            ISNULL(AVG(CASE WHEN ISNULL(d.payment_received, 0) > 0 THEN CAST(d.payment_received AS FLOAT) ELSE NULL END), 0) as avg_payment,
            MIN(${dateExpr}) as min_date,
            MAX(${dateExpr}) as max_date
          FROM demos d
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
            ISNULL(SUM(CASE WHEN LOWER(LTRIM(RTRIM(d.status))) = 'payment done' THEN 1 ELSE 0 END), 0) as payment_done,
            ISNULL(SUM(CASE WHEN LOWER(LTRIM(RTRIM(d.status))) = 'demo done' THEN 1 ELSE 0 END), 0) as demo_done,
            ISNULL(SUM(CASE WHEN LOWER(LTRIM(RTRIM(d.status))) = 'half demo' THEN 1 ELSE 0 END), 0) as half_demo,
            ISNULL(SUM(ISNULL(d.payment_received, 0)), 0) as payment_amount
          FROM demos d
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
            COALESCE(NULLIF(LTRIM(RTRIM(d.demo_time_slot)), ''), 'Unspecified') as time_slot,
            COUNT(1) as total,
            ISNULL(SUM(CASE WHEN LOWER(LTRIM(RTRIM(d.status))) = 'payment done' THEN 1 ELSE 0 END), 0) as payment_done,
            ISNULL(SUM(CASE WHEN LOWER(LTRIM(RTRIM(d.status))) = 'demo done' THEN 1 ELSE 0 END), 0) as demo_done,
            ISNULL(SUM(ISNULL(d.payment_received, 0)), 0) as payment_amount
          FROM demos d
          ${qTime.whereSql}
          GROUP BY COALESCE(NULLIF(LTRIM(RTRIM(d.demo_time_slot)), ''), 'Unspecified')
          ORDER BY total DESC, time_slot ASC
        `),
        qStatus.r.query<{
          status: string;
          total: number;
          payment_amount: number;
        }>(`
          SELECT
            COALESCE(NULLIF(LTRIM(RTRIM(d.status)), ''), 'Unspecified') as status,
            COUNT(1) as total,
            ISNULL(SUM(ISNULL(d.payment_received, 0)), 0) as payment_amount
          FROM demos d
          ${qStatus.whereSql}
          GROUP BY COALESCE(NULLIF(LTRIM(RTRIM(d.status)), ''), 'Unspecified')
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
            COALESCE(NULLIF(LTRIM(RTRIM(d.technical_person)), ''), 'Unassigned') as name,
            COUNT(1) as total,
            ISNULL(SUM(CASE WHEN LOWER(LTRIM(RTRIM(d.status))) = 'payment done' THEN 1 ELSE 0 END), 0) as payment_done,
            ISNULL(SUM(CASE WHEN LOWER(LTRIM(RTRIM(d.status))) = 'demo done' THEN 1 ELSE 0 END), 0) as demo_done,
            ISNULL(SUM(CASE WHEN LOWER(LTRIM(RTRIM(d.status))) = 'half demo' THEN 1 ELSE 0 END), 0) as half_demo,
            ISNULL(SUM(ISNULL(d.payment_received, 0)), 0) as payment_amount
          FROM demos d
          ${qTech.whereSql}
          GROUP BY COALESCE(NULLIF(LTRIM(RTRIM(d.technical_person)), ''), 'Unassigned')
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
            COALESCE(NULLIF(LTRIM(RTRIM(d.agent_name)), ''), 'Unassigned') as name,
            COUNT(1) as total,
            ISNULL(SUM(CASE WHEN LOWER(LTRIM(RTRIM(d.status))) = 'payment done' THEN 1 ELSE 0 END), 0) as payment_done,
            ISNULL(SUM(CASE WHEN LOWER(LTRIM(RTRIM(d.status))) = 'demo done' THEN 1 ELSE 0 END), 0) as demo_done,
            ISNULL(SUM(CASE WHEN LOWER(LTRIM(RTRIM(d.status))) = 'half demo' THEN 1 ELSE 0 END), 0) as half_demo,
            ISNULL(SUM(ISNULL(d.payment_received, 0)), 0) as payment_amount
          FROM demos d
          ${qAgent.whereSql}
          GROUP BY COALESCE(NULLIF(LTRIM(RTRIM(d.agent_name)), ''), 'Unassigned')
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
            COALESCE(NULLIF(LTRIM(RTRIM(d.source)), ''), 'Direct / Blank') as name,
            COUNT(1) as total,
            ISNULL(SUM(CASE WHEN LOWER(LTRIM(RTRIM(d.status))) = 'payment done' THEN 1 ELSE 0 END), 0) as payment_done,
            ISNULL(SUM(CASE WHEN LOWER(LTRIM(RTRIM(d.status))) = 'demo done' THEN 1 ELSE 0 END), 0) as demo_done,
            ISNULL(SUM(ISNULL(d.payment_received, 0)), 0) as payment_amount
          FROM demos d
          ${qSource.whereSql}
          GROUP BY COALESCE(NULLIF(LTRIM(RTRIM(d.source)), ''), 'Direct / Blank')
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
              WHEN ISNULL(d.payment_received, 0) <= 0 THEN N'Unpaid (₹0)'
              WHEN d.payment_received <= 8500 THEN N'₹1 - ₹8,500'
              WHEN d.payment_received <= 11000 THEN N'₹8,501 - ₹11,000'
              ELSE N'₹11,001+'
            END as slab,
            CASE
              WHEN ISNULL(d.payment_received, 0) <= 0 THEN 0
              WHEN d.payment_received <= 8500 THEN 1
              WHEN d.payment_received <= 11000 THEN 2
              ELSE 3
            END as sort_key,
            COUNT(1) as total,
            ISNULL(SUM(ISNULL(d.payment_received, 0)), 0) as payment_amount
          FROM demos d
          ${qPaySlab.whereSql}
          GROUP BY
            CASE
              WHEN ISNULL(d.payment_received, 0) <= 0 THEN N'Unpaid (₹0)'
              WHEN d.payment_received <= 8500 THEN N'₹1 - ₹8,500'
              WHEN d.payment_received <= 11000 THEN N'₹8,501 - ₹11,000'
              ELSE N'₹11,001+'
            END,
            CASE
              WHEN ISNULL(d.payment_received, 0) <= 0 THEN 0
              WHEN d.payment_received <= 8500 THEN 1
              WHEN d.payment_received <= 11000 THEN 2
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
            CAST(d.payment_received AS FLOAT) as amount,
            COUNT(1) as total,
            ISNULL(SUM(ISNULL(d.payment_received, 0)), 0) as payment_amount
          FROM demos d
          ${qPayExact.whereSql} AND ISNULL(d.payment_received, 0) > 0
          GROUP BY CAST(d.payment_received AS FLOAT)
          ORDER BY total DESC, amount DESC
        `),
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
            const canon =
              resolveDemoPersonToCrmName(r.name, dropdownOpts.supportUsers, dropdownOpts.allCrmUsers, dropdownOpts.ivrDir) || r.name;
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
            const canon =
              resolveDemoPersonToCrmName(r.name, dropdownOpts.salesUsers, dropdownOpts.allCrmUsers, dropdownOpts.ivrDir) || r.name;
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
          technicalPersons: dropdownOpts.supportUsers.map((u) => u.name),
          agentNames: dropdownOpts.salesUsers.map((u) => u.name),
          sources: dropdownOpts.sources,
          statuses: dedupCanonicalDemoList([...DEMO_STATUS_OPTIONS, ...statusOpts.recordset.map((r) => r.val)], []),
          clientTypes: [...DEMO_CLIENT_TYPE_OPTIONS],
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
      demo_date_text: 'ISNULL(d.demo_date, CAST(d.created_at AS DATE))',
      client_name: 'd.client_name',
      client_type: 'd.client_type',
      technical_person: 'd.technical_person',
      status: 'd.status',
      payment_received: 'ISNULL(d.payment_received, 0)',
      agent_name: 'd.agent_name',
      source: 'd.source',
      created_at: 'd.created_at',
    };
    const sortKey = String(req.query.sortBy || 'demo_date_text');
    const sortCol = allowedSortCols[sortKey] || 'ISNULL(d.demo_date, CAST(d.created_at AS DATE))';
    const sortDir = String(req.query.sortOrder || 'DESC').toUpperCase() === 'ASC' ? 'ASC' : 'DESC';
    const orderBySql = sortCol === 'd.created_at' ? `d.created_at ${sortDir}` : `${sortCol} ${sortDir}, d.created_at DESC`;

    const cacheKey = `list:v4:${JSON.stringify({
      page,
      limit,
      sortKey,
      sortDir,
      search: req.query.search || '',
      status: req.query.status || 'all',
      clientType: req.query.clientType || 'all',
      technicalPerson: req.query.technicalPerson || 'all',
      agentName: req.query.agentName || 'all',
      source: req.query.source || 'all',
      dateFrom: req.query.dateFrom || '',
      dateTo: req.query.dateTo || '',
    })}`;

    const listPayload = await getDemoCached(cacheKey, async () => {
      const pool = getPool();
      const [dropdownOpts, rawTechDistinct, rawAgentDistinct] = await Promise.all([
        getDemoDropdownOptions(pool),
        pool.request().query<{ val: string }>(
          "SELECT DISTINCT LTRIM(RTRIM(technical_person)) as val FROM demos WHERE deleted_at IS NULL AND technical_person IS NOT NULL AND LTRIM(RTRIM(technical_person)) <> ''"
        ),
        pool.request().query<{ val: string }>(
          "SELECT DISTINCT LTRIM(RTRIM(agent_name)) as val FROM demos WHERE deleted_at IS NULL AND agent_name IS NOT NULL AND LTRIM(RTRIM(agent_name)) <> ''"
        ),
      ]);
      const techVariants =
        req.query.technicalPerson && req.query.technicalPerson !== 'all' && req.query.technicalPerson !== '__none__'
          ? resolveRawVariantsForFilter(
              req.query.technicalPerson,
              rawTechDistinct.recordset.map((x) => x.val),
              dropdownOpts.supportUsers,
              dropdownOpts
            )
          : undefined;
      const agentVariants =
        req.query.agentName && req.query.agentName !== 'all' && req.query.agentName !== '__none__'
          ? resolveRawVariantsForFilter(
              req.query.agentName,
              rawAgentDistinct.recordset.map((x) => x.val),
              dropdownOpts.salesUsers,
              dropdownOpts
            )
          : undefined;

      const bind = buildDemoWhereBinder(pool, req.query, techVariants, agentVariants);
      const statsQ = bind();
      const listQ = bind();
      listQ.r.input('offset', sql.Int, offset);
      listQ.r.input('limit', sql.Int, limit);

      const [statsRes, listRes, statusOpts] = await Promise.all([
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
            ISNULL(SUM(CASE WHEN LOWER(LTRIM(RTRIM(d.status))) = 'payment done' THEN 1 ELSE 0 END), 0) as payment_done,
            ISNULL(SUM(CASE WHEN LOWER(LTRIM(RTRIM(d.status))) = 'demo done' THEN 1 ELSE 0 END), 0) as demo_done,
            ISNULL(SUM(CASE WHEN LOWER(LTRIM(RTRIM(d.status))) = 'half demo' THEN 1 ELSE 0 END), 0) as half_demo,
            ISNULL(SUM(CASE WHEN LOWER(LTRIM(RTRIM(d.status))) IN ('scheduled', 'rescheduled', 'pending') THEN 1 ELSE 0 END), 0) as scheduled,
            ISNULL(SUM(ISNULL(d.payment_received, 0)), 0) as total_payment_received
          FROM demos d
          ${statsQ.whereSql}
        `),
        listQ.r.query(`
          SELECT d.*,
                 NULLIF(LTRIM(RTRIM(CONCAT(cu.first_name, ' ', ISNULL(cu.last_name, '')))), '') AS created_by_name
          FROM demos d
          LEFT JOIN users cu ON d.created_by = cu.id
          ${listQ.whereSql}
          ORDER BY ${orderBySql}
          OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY
        `),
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
      const rows = listRes.recordset || [];
      const demoIds = rows.map((r: any) => r.id).filter(Boolean);
      const notesByDemo = new Map<
        string,
        Array<{ id: string; note_text: string; created_by_name: string | null; created_by_team: string | null; created_at: Date }>
      >();

      if (demoIds.length > 0) {
        const notesReq = pool.request();
        const placeholders = demoIds.map((id: string, idx: number) => {
          notesReq.input(`did_${idx}`, sql.UniqueIdentifier, id);
          return `@did_${idx}`;
        });
        const notesRes = await notesReq.query<{
          id: string;
          demo_id: string;
          note_text: string;
          created_by_name: string | null;
          created_by_team: string | null;
          created_at: Date;
        }>(`
          SELECT dn.id,
                 dn.demo_id,
                 dn.note_text,
                 NULLIF(LTRIM(RTRIM(CONCAT(u.first_name, ' ', ISNULL(u.last_name, '')))), '') AS created_by_name,
                 COALESCE(NULLIF(LTRIM(RTRIM(tm.name)), ''), r.name) AS created_by_team,
                 dn.created_at
          FROM demo_notes dn
          LEFT JOIN users u ON dn.created_by = u.id
          LEFT JOIN teams tm ON u.team_id = tm.id
          LEFT JOIN roles r ON u.role_id = r.id
          WHERE dn.demo_id IN (${placeholders.join(', ')})
          ORDER BY dn.created_at ASC
        `);

        for (const nr of notesRes.recordset || []) {
          const list = notesByDemo.get(nr.demo_id) || [];
          list.push({
            id: nr.id,
            note_text: nr.note_text,
            created_by_name: nr.created_by_name,
            created_by_team: nr.created_by_team,
            created_at: nr.created_at,
          });
          notesByDemo.set(nr.demo_id, list);
        }
      }

      return {
        success: true,
        data: rows.map((row: any) => {
          const timeline = notesByDemo.get(row.id) || [];
          const fallbackTimeline =
            timeline.length === 0 && row.notes && String(row.notes).trim()
              ? [
                  {
                    id: `initial-${row.id}`,
                    note_text: String(row.notes).trim(),
                    created_by_name: row.created_by_name || 'System',
                    created_by_team: null,
                    created_at: row.updated_at || row.created_at,
                  },
                ]
              : timeline;
          const latestNote =
            fallbackTimeline.length > 0
              ? fallbackTimeline[fallbackTimeline.length - 1].note_text
              : row.notes || null;

          return {
            ...row,
            notes: latestNote,
            notes_timeline: fallbackTimeline,
            client_contact: formatDemoClientContact(row.client_contact),
            technical_person:
              resolveDemoPersonToCrmName(row.technical_person, dropdownOpts.supportUsers, dropdownOpts.allCrmUsers, dropdownOpts.ivrDir) ||
              row.technical_person,
            agent_name:
              resolveDemoPersonToCrmName(row.agent_name, dropdownOpts.salesUsers, dropdownOpts.allCrmUsers, dropdownOpts.ivrDir) ||
              row.agent_name,
          };
        }),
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
          technicalPersons: dropdownOpts.supportUsers.map((u) => u.name),
          agentNames: dropdownOpts.salesUsers.map((u) => u.name),
          sources: dropdownOpts.sources,
          statuses: dedupCanonicalDemoList([...DEMO_STATUS_OPTIONS, ...statusOpts.recordset.map((r) => r.val)], []),
          clientTypes: [...DEMO_CLIENT_TYPE_OPTIONS],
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

    const normalizedContact = normalizeDemoClientContact(d.clientContact);
    if (!normalizedContact) {
      sendError(res, 'Client Contact must be a valid 10-digit mobile number (+91)', 400);
      return;
    }

    const payment = parsePaymentAmount(d.paymentReceived);
    if (payment === null) {
      sendError(res, 'Payment received is required (enter 0 if unpaid)', 400);
      return;
    }

    const canonicalClientType = matchAllowedOption(d.clientType, DEMO_CLIENT_TYPE_OPTIONS);
    if (!canonicalClientType) {
      sendError(res, `Invalid Client Type. Allowed values: ${DEMO_CLIENT_TYPE_OPTIONS.join(', ')}`, 400);
      return;
    }

    if (d.source.trim().toLowerCase() === 'demo side') {
      sendError(res, 'Source "Demo side" is no longer allowed. Please choose a valid source.', 400);
      return;
    }

    const parsedDt = parseDemoDateTime(rawDateInput, d.demoTimeSlot);
    const displayDateText =
      d.demoDateText?.trim() ||
      (d.demoDate ? formatDemoDisplayDate(d.demoDate, d.demoTimeSlot) : parsedDt.demoDateText);

    const pool = getPool();
    const dropdownOpts = await getDemoDropdownOptions(pool);
    const canonicalTech = resolveDemoPersonToCrmName(
      d.technicalPerson,
      dropdownOpts.supportUsers,
      dropdownOpts.allCrmUsers,
      dropdownOpts.ivrDir
    );
    const canonicalAgent = resolveDemoPersonToCrmName(
      d.agentName,
      dropdownOpts.salesUsers,
      dropdownOpts.allCrmUsers,
      dropdownOpts.ivrDir
    );
    const inserted = await pool
      .request()
      .input('demo_date_text', sql.NVarChar, displayDateText)
      .input('demo_date', sql.Date, parsedDt.demoDate)
      .input('demo_time_slot', sql.NVarChar, parsedDt.demoTimeSlot || null)
      .input('client_name', sql.NVarChar, d.clientName.trim())
      .input('client_contact', sql.NVarChar, normalizedContact)
      .input('client_type', sql.NVarChar, canonicalClientType)
      .input('technical_person', sql.NVarChar, canonicalTech)
      .input('status', sql.NVarChar, d.status.trim())
      .input('payment_received', sql.Decimal(14, 2), payment)
      .input('agent_name', sql.NVarChar, canonicalAgent)
      .input('source', sql.NVarChar, d.source.trim())
      .input('notes', sql.NVarChar, d.notes?.trim() || null)
      .input('created_by', sql.UniqueIdentifier, req.user.userId)
      .query(`
        INSERT INTO demos (
          demo_date_text, demo_date, demo_time_slot, client_name, client_contact, client_type,
          technical_person, status, payment_received, agent_name, source, notes, created_by
        )
        OUTPUT INSERTED.*
        VALUES (
          @demo_date_text, @demo_date, @demo_time_slot, @client_name, @client_contact, @client_type,
          @technical_person, @status, @payment_received, @agent_name, @source, @notes, @created_by
        )
      `);

    const insertedDemo = inserted.recordset[0];
    if (d.notes && d.notes.trim() && insertedDemo?.id) {
      await pool
        .request()
        .input('demo_id', sql.UniqueIdentifier, insertedDemo.id)
        .input('note_text', sql.NVarChar, d.notes.trim())
        .input('created_by', sql.UniqueIdentifier, req.user.userId)
        .query('INSERT INTO demo_notes (demo_id, note_text, created_by) VALUES (@demo_id, @note_text, @created_by)');
    }

    await invalidateDemoCache();
    sendSuccess(res, insertedDemo, 'Demo created successfully', 201);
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
      .query('SELECT id, notes FROM demos WHERE id = @id AND deleted_at IS NULL');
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

    const normalizedContact = normalizeDemoClientContact(d.clientContact);
    if (!normalizedContact) {
      sendError(res, 'Client Contact must be a valid 10-digit mobile number (+91)', 400);
      return;
    }

    const payment = parsePaymentAmount(d.paymentReceived);
    if (payment === null) {
      sendError(res, 'Payment received is required (enter 0 if unpaid)', 400);
      return;
    }

    const canonicalClientType = matchAllowedOption(d.clientType, DEMO_CLIENT_TYPE_OPTIONS);
    if (!canonicalClientType) {
      sendError(res, `Invalid Client Type. Allowed values: ${DEMO_CLIENT_TYPE_OPTIONS.join(', ')}`, 400);
      return;
    }

    if (d.source.trim().toLowerCase() === 'demo side') {
      sendError(res, 'Source "Demo side" is no longer allowed. Please choose a valid source.', 400);
      return;
    }

    const parsedDt = parseDemoDateTime(rawDateInput, d.demoTimeSlot);
    const displayDateText =
      d.demoDateText?.trim() ||
      (d.demoDate ? formatDemoDisplayDate(d.demoDate, d.demoTimeSlot) : parsedDt.demoDateText);

    const dropdownOpts = await getDemoDropdownOptions(pool);
    const canonicalTech = resolveDemoPersonToCrmName(
      d.technicalPerson,
      dropdownOpts.supportUsers,
      dropdownOpts.allCrmUsers,
      dropdownOpts.ivrDir
    );
    const canonicalAgent = resolveDemoPersonToCrmName(
      d.agentName,
      dropdownOpts.salesUsers,
      dropdownOpts.allCrmUsers,
      dropdownOpts.ivrDir
    );

    const updated = await pool
      .request()
      .input('id', sql.UniqueIdentifier, req.params.id)
      .input('demo_date_text', sql.NVarChar, displayDateText)
      .input('demo_date', sql.Date, parsedDt.demoDate)
      .input('demo_time_slot', sql.NVarChar, parsedDt.demoTimeSlot || null)
      .input('client_name', sql.NVarChar, d.clientName.trim())
      .input('client_contact', sql.NVarChar, normalizedContact)
      .input('client_type', sql.NVarChar, canonicalClientType)
      .input('technical_person', sql.NVarChar, canonicalTech)
      .input('status', sql.NVarChar, d.status.trim())
      .input('payment_received', sql.Decimal(14, 2), payment)
      .input('agent_name', sql.NVarChar, canonicalAgent)
      .input('source', sql.NVarChar, d.source.trim())
      .input('notes', sql.NVarChar, d.notes?.trim() || null)
      .input('updated_by', sql.UniqueIdentifier, req.user.userId)
      .query(`
        UPDATE demos
        SET demo_date_text = @demo_date_text,
            demo_date = @demo_date,
            demo_time_slot = @demo_time_slot,
            client_name = @client_name,
            client_contact = @client_contact,
            client_type = @client_type,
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

    const updatedDemo = updated.recordset[0];
    const nextNote = d.notes?.trim() || '';
    const prevNote = String(existsRes.recordset[0]?.notes || '').trim();
    if (nextNote && nextNote !== prevNote) {
      await pool
        .request()
        .input('demo_id', sql.UniqueIdentifier, req.params.id)
        .input('note_text', sql.NVarChar, nextNote)
        .input('created_by', sql.UniqueIdentifier, req.user.userId)
        .query('INSERT INTO demo_notes (demo_id, note_text, created_by) VALUES (@demo_id, @note_text, @created_by)');
    }

    await invalidateDemoCache();
    sendSuccess(res, updatedDemo, 'Demo updated successfully');
  } catch (err: any) {
    sendError(res, err.message, 500);
  }
});

// Get full Notes / Remarks timeline for a demo
router.get('/:id/notes', requirePermission('demos', 'all', 'view'), async (req: Request, res: Response) => {
  if (!isUuid(req.params.id)) {
    sendError(res, 'Invalid demo ID', 400);
    return;
  }
  try {
    await ensureDemoSchema();
    const pool = getPool();
    const demoRes = await pool
      .request()
      .input('id', sql.UniqueIdentifier, req.params.id)
      .query(`
        SELECT d.id, d.notes, d.created_at, d.updated_at,
               NULLIF(LTRIM(RTRIM(CONCAT(cu.first_name, ' ', ISNULL(cu.last_name, '')))), '') AS created_by_name
        FROM demos d
        LEFT JOIN users cu ON d.created_by = cu.id
        WHERE d.id = @id AND d.deleted_at IS NULL
      `);
    const demo = demoRes.recordset[0];
    if (!demo) {
      sendError(res, 'Demo record not found', 404);
      return;
    }

    const notesRes = await pool
      .request()
      .input('demo_id', sql.UniqueIdentifier, req.params.id)
      .query(`
        SELECT dn.id,
               dn.note_text,
               NULLIF(LTRIM(RTRIM(CONCAT(u.first_name, ' ', ISNULL(u.last_name, '')))), '') AS created_by_name,
               COALESCE(NULLIF(LTRIM(RTRIM(tm.name)), ''), r.name) AS created_by_team,
               dn.created_at
        FROM demo_notes dn
        LEFT JOIN users u ON dn.created_by = u.id
        LEFT JOIN teams tm ON u.team_id = tm.id
        LEFT JOIN roles r ON u.role_id = r.id
        WHERE dn.demo_id = @demo_id
        ORDER BY dn.created_at ASC
      `);

    let timeline: any[] = [...(notesRes.recordset || [])];
    if (timeline.length === 0 && demo.notes && String(demo.notes).trim()) {
      timeline = [
        {
          id: `initial-${demo.id}`,
          note_text: String(demo.notes).trim(),
          created_by_name: demo.created_by_name || 'System',
          created_by_team: null,
          created_at: demo.updated_at || demo.created_at,
        },
      ];
    }

    sendSuccess(res, { timeline });
  } catch (err: any) {
    sendError(res, err.message, 500);
  }
});

// Append a new Note / Remark entry to demo timeline and update latest note on demo
router.post('/:id/notes', requirePermission('demos', 'all', 'edit'), async (req: Request, res: Response) => {
  if (!req.user) { sendError(res, 'Not authenticated', 401); return; }
  if (!isUuid(req.params.id)) {
    sendError(res, 'Invalid demo ID', 400);
    return;
  }
  const noteSchema = z.object({
    note: z.string().trim().min(1, 'Note / Remark cannot be empty').max(4000),
  });
  const parsed = noteSchema.safeParse(req.body);
  if (!parsed.success) {
    sendError(res, parsed.error.errors[0]?.message || 'Validation failed', 400);
    return;
  }

  try {
    await ensureDemoSchema();
    const pool = getPool();
    const demoRes = await pool
      .request()
      .input('id', sql.UniqueIdentifier, req.params.id)
      .query(`
        SELECT d.id, d.notes, d.created_at, d.updated_at,
               NULLIF(LTRIM(RTRIM(CONCAT(cu.first_name, ' ', ISNULL(cu.last_name, '')))), '') AS created_by_name
        FROM demos d
        LEFT JOIN users cu ON d.created_by = cu.id
        WHERE d.id = @id AND d.deleted_at IS NULL
      `);
    const existing = demoRes.recordset[0];
    if (!existing) {
      sendError(res, 'Demo record not found', 404);
      return;
    }

    // Preserve any legacy initial note in demo_notes before appending the new update
    const existingCountRes = await pool
      .request()
      .input('demo_id', sql.UniqueIdentifier, req.params.id)
      .query<{ cnt: number }>('SELECT COUNT(1) AS cnt FROM demo_notes WHERE demo_id = @demo_id');
    if (Number(existingCountRes.recordset[0]?.cnt || 0) === 0 && existing.notes && String(existing.notes).trim()) {
      await pool
        .request()
        .input('demo_id', sql.UniqueIdentifier, req.params.id)
        .input('note_text', sql.NVarChar, String(existing.notes).trim())
        .input('created_at', sql.DateTime2, existing.updated_at || existing.created_at || new Date())
        .query('INSERT INTO demo_notes (demo_id, note_text, created_at) VALUES (@demo_id, @note_text, @created_at)');
    }

    const noteText = parsed.data.note;
    await pool
      .request()
      .input('demo_id', sql.UniqueIdentifier, req.params.id)
      .input('note_text', sql.NVarChar, noteText)
      .input('created_by', sql.UniqueIdentifier, req.user.userId)
      .query('INSERT INTO demo_notes (demo_id, note_text, created_by) VALUES (@demo_id, @note_text, @created_by)');

    await pool
      .request()
      .input('id', sql.UniqueIdentifier, req.params.id)
      .input('notes', sql.NVarChar, noteText)
      .input('updated_by', sql.UniqueIdentifier, req.user.userId)
      .query('UPDATE demos SET notes = @notes, updated_by = @updated_by, updated_at = GETUTCDATE() WHERE id = @id');

    const timelineRes = await pool
      .request()
      .input('demo_id', sql.UniqueIdentifier, req.params.id)
      .query(`
        SELECT dn.id,
               dn.note_text,
               NULLIF(LTRIM(RTRIM(CONCAT(u.first_name, ' ', ISNULL(u.last_name, '')))), '') AS created_by_name,
               COALESCE(NULLIF(LTRIM(RTRIM(tm.name)), ''), r.name) AS created_by_team,
               dn.created_at
        FROM demo_notes dn
        LEFT JOIN users u ON dn.created_by = u.id
        LEFT JOIN teams tm ON u.team_id = tm.id
        LEFT JOIN roles r ON u.role_id = r.id
        WHERE dn.demo_id = @demo_id
        ORDER BY dn.created_at ASC
      `);

    await invalidateDemoCache();
    sendSuccess(res, { timeline: timelineRes.recordset || [], latestNote: noteText }, 'Note / Remark saved successfully', 201);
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
