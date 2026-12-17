import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { getPool, sql } from '../config/database';
import { ensureDemoSchema } from '../config/demoSchema';
import { requirePermission } from '../middleware/permission.middleware';
import { sendSuccess, sendError, sendPaginated } from '../utils/response';
import { getPaginationParams } from '../utils/pagination';
import { parseDemoDateTime, formatDemoDisplayDate } from '../utils/demoDate';
import { parseDateFrom, parseDateTo } from '../utils/date';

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
    const pool = getPool();
    const [techRes, agentRes, sourceRes, statusRes, supportUsersRes] = await Promise.all([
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
      pool.request().query<{ id: string; full_name: string }>(
        `SELECT u.id, LTRIM(RTRIM(CONCAT(u.first_name, ' ', ISNULL(u.last_name, '')))) as full_name
         FROM users u
         JOIN roles r ON u.role_id = r.id
         WHERE u.deleted_at IS NULL AND u.is_active = 1 AND LOWER(LTRIM(RTRIM(r.name))) = 'support'
         ORDER BY full_name ASC`
      ),
    ]);

    sendSuccess(res, {
      supportUsers: supportUsersRes.recordset.map((u) => ({ id: u.id, name: u.full_name })),
      technicalPersons: techRes.recordset.map((r) => r.val),
      agentNames: agentRes.recordset.map((r) => r.val),
      sources: sourceRes.recordset.map((r) => r.val),
      statuses: statusRes.recordset.map((r) => r.val),
    });
  } catch (err: any) {
    sendError(res, err.message, 500);
  }
});

// List demos with pagination, filters, and full DB stats
router.get('/', requirePermission('demos', 'all', 'view'), async (req: Request, res: Response) => {
  try {
    await ensureDemoSchema();
    const pool = getPool();
    const { page, limit } = getPaginationParams(req.query);
    const offset = (page - 1) * limit;

    const bind = () => {
      const r = pool.request();
      const where: string[] = ['deleted_at IS NULL'];

      if (req.query.search && String(req.query.search).trim()) {
        where.push(`(
          client_name LIKE @search OR
          client_contact LIKE @search OR
          technical_person LIKE @search OR
          agent_name LIKE @search OR
          source LIKE @search OR
          status LIKE @search OR
          demo_date_text LIKE @search
        )`);
        r.input('search', sql.NVarChar, `%${String(req.query.search).trim()}%`);
      }
      if (req.query.status && req.query.status !== 'all') {
        where.push('LOWER(LTRIM(RTRIM(status))) = LOWER(LTRIM(RTRIM(@status)))');
        r.input('status', sql.NVarChar, String(req.query.status));
      }
      if (req.query.technicalPerson && req.query.technicalPerson !== 'all') {
        where.push('LOWER(LTRIM(RTRIM(technical_person))) = LOWER(LTRIM(RTRIM(@tech)))');
        r.input('tech', sql.NVarChar, String(req.query.technicalPerson));
      }
      if (req.query.agentName && req.query.agentName !== 'all') {
        where.push('LOWER(LTRIM(RTRIM(agent_name))) = LOWER(LTRIM(RTRIM(@agent)))');
        r.input('agent', sql.NVarChar, String(req.query.agentName));
      }
      if (req.query.source && req.query.source !== 'all') {
        if (req.query.source === '__none__') {
          where.push("(source IS NULL OR LTRIM(RTRIM(source)) = '')");
        } else {
          where.push('LOWER(LTRIM(RTRIM(source))) = LOWER(LTRIM(RTRIM(@source)))');
          r.input('source', sql.NVarChar, String(req.query.source));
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

      const df = req.query.dateFrom ? toIstDateOnly(req.query.dateFrom) : null;
      if (df) {
        where.push("COALESCE(CAST(demo_date AS DATE), CAST(created_at AT TIME ZONE 'UTC' AT TIME ZONE 'India Standard Time' AS DATE)) >= CAST(@date_from AS DATE)");
        r.input('date_from', sql.VarChar(10), df);
      }
      const dt = req.query.dateTo ? toIstDateOnly(req.query.dateTo) : null;
      if (dt) {
        where.push("COALESCE(CAST(demo_date AS DATE), CAST(created_at AT TIME ZONE 'UTC' AT TIME ZONE 'India Standard Time' AS DATE)) <= CAST(@date_to AS DATE)");
        r.input('date_to', sql.VarChar(10), dt);
      }

      return { r, whereSql: `WHERE ${where.join(' AND ')}` };
    };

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

    const statsQ = bind();
    const listQ = bind();
    listQ.r.input('offset', sql.Int, offset);
    listQ.r.input('limit', sql.Int, limit);

    const [statsRes, listRes, techOpts, supportOpts, agentOpts, sourceOpts, statusOpts] = await Promise.all([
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
        `SELECT DISTINCT LTRIM(RTRIM(CONCAT(u.first_name, ' ', ISNULL(u.last_name, '')))) as val
         FROM users u
         JOIN roles r ON u.role_id = r.id
         WHERE u.deleted_at IS NULL AND u.is_active = 1 AND LOWER(LTRIM(RTRIM(r.name))) = 'support'
         ORDER BY val ASC`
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

    res.status(200).json({
      success: true,
      data: listRes.recordset,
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
        technicalPersons: Array.from(new Set([...supportOpts.recordset.map((r) => r.val), ...techOpts.recordset.map((r) => r.val)])),
        agentNames: agentOpts.recordset.map((r) => r.val),
        sources: sourceOpts.recordset.map((r) => r.val),
        statuses: statusOpts.recordset.map((r) => r.val),
      },
    });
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
    const inserted = await pool
      .request()
      .input('demo_date_text', sql.NVarChar, displayDateText)
      .input('demo_date', sql.Date, parsedDt.demoDate)
      .input('demo_time_slot', sql.NVarChar, parsedDt.demoTimeSlot || null)
      .input('client_name', sql.NVarChar, d.clientName.trim())
      .input('client_contact', sql.NVarChar, d.clientContact.trim())
      .input('technical_person', sql.NVarChar, d.technicalPerson?.trim() || null)
      .input('status', sql.NVarChar, d.status.trim())
      .input('payment_received', sql.Decimal(14, 2), payment)
      .input('agent_name', sql.NVarChar, d.agentName?.trim() || null)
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

    const updated = await pool
      .request()
      .input('id', sql.UniqueIdentifier, req.params.id)
      .input('demo_date_text', sql.NVarChar, displayDateText)
      .input('demo_date', sql.Date, parsedDt.demoDate)
      .input('demo_time_slot', sql.NVarChar, parsedDt.demoTimeSlot || null)
      .input('client_name', sql.NVarChar, d.clientName.trim())
      .input('client_contact', sql.NVarChar, d.clientContact.trim())
      .input('technical_person', sql.NVarChar, d.technicalPerson?.trim() || null)
      .input('status', sql.NVarChar, d.status.trim())
      .input('payment_received', sql.Decimal(14, 2), payment)
      .input('agent_name', sql.NVarChar, d.agentName?.trim() || null)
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
    sendSuccess(res, null, 'Demo deleted successfully');
  } catch (err: any) {
    sendError(res, err.message, 500);
  }
});

export default router;
