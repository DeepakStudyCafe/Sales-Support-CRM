import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { getPool, sql } from '../config/database';
import { ensureFutureUpdatesSchema } from '../config/futureUpdatesSchema';
import { requirePermission } from '../middleware/permission.middleware';
import { sendSuccess, sendError } from '../utils/response';
import { getPaginationParams } from '../utils/pagination';
import { parseDateFrom, parseDateTo } from '../utils/date';

const router = Router();

const isUuid = (v?: string): boolean =>
  !!v && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);

const futureUpdateInputSchema = z.object({
  serialNo: z.union([z.number(), z.string(), z.null()]).optional(),
  toolName: z.string().min(1, 'Tools to be added is required').max(1000),
  status: z.string().min(1).max(120).default('Pending'),
  website: z.string().max(255).optional().nullable(),
  assignedToName: z.string().max(150).optional().nullable(),
  priority: z.string().max(50).optional().nullable(),
  notes: z.string().max(4000).optional().nullable(),
});

function parseSerialNo(raw: unknown): number | null {
  if (raw === undefined || raw === null || String(raw).trim() === '') return null;
  const n = Math.floor(Number(String(raw).trim()));
  return Number.isFinite(n) && n > 0 ? n : null;
}

// Metadata / dropdown suggestions + next serial number for Create/Edit form
router.get('/meta', requirePermission('future_updates', 'all', 'view'), async (_req: Request, res: Response) => {
  try {
    await ensureFutureUpdatesSchema();
    const pool = getPool();
    const [statusRes, websiteRes, assignedRes, priorityRes, maxRes, usersRes] = await Promise.all([
      pool.request().query<{ val: string }>(
        "SELECT DISTINCT LTRIM(RTRIM(status)) as val FROM future_updates WHERE deleted_at IS NULL AND status IS NOT NULL AND LTRIM(RTRIM(status)) <> '' ORDER BY val ASC"
      ),
      pool.request().query<{ val: string }>(
        "SELECT DISTINCT LTRIM(RTRIM(website)) as val FROM future_updates WHERE deleted_at IS NULL AND website IS NOT NULL AND LTRIM(RTRIM(website)) <> '' ORDER BY val ASC"
      ),
      pool.request().query<{ val: string }>(
        "SELECT DISTINCT LTRIM(RTRIM(assigned_to_name)) as val FROM future_updates WHERE deleted_at IS NULL AND assigned_to_name IS NOT NULL AND LTRIM(RTRIM(assigned_to_name)) <> '' ORDER BY val ASC"
      ),
      pool.request().query<{ val: string }>(
        "SELECT DISTINCT LTRIM(RTRIM(priority)) as val FROM future_updates WHERE deleted_at IS NULL AND priority IS NOT NULL AND LTRIM(RTRIM(priority)) <> '' ORDER BY val ASC"
      ),
      pool.request().query<{ next_sno: number }>(
        'SELECT ISNULL(MAX(serial_no), 0) + 1 as next_sno FROM future_updates WHERE deleted_at IS NULL'
      ),
      pool.request().query<{ full_name: string }>(
        "SELECT DISTINCT LTRIM(RTRIM(CONCAT(first_name, ' ', ISNULL(last_name, '')))) as full_name FROM users WHERE deleted_at IS NULL AND is_active = 1 ORDER BY full_name ASC"
      ),
    ]);

    sendSuccess(res, {
      nextSerialNo: maxRes.recordset[0]?.next_sno ?? 1,
      statuses: statusRes.recordset.map((r) => r.val),
      websites: websiteRes.recordset.map((r) => r.val),
      crmUsers: usersRes.recordset.map((u) => u.full_name).filter(Boolean),
      assignedNames: Array.from(
        new Set([...assignedRes.recordset.map((r) => r.val), ...usersRes.recordset.map((u) => u.full_name)].filter(Boolean))
      ),
      priorities: priorityRes.recordset.map((r) => r.val),
    });
  } catch (err: any) {
    sendError(res, err.message, 500);
  }
});

// List future updates with pagination, filters, and full DB stats
router.get('/', requirePermission('future_updates', 'all', 'view'), async (req: Request, res: Response) => {
  try {
    await ensureFutureUpdatesSchema();
    const pool = getPool();
    const { page, limit } = getPaginationParams(req.query);
    const offset = (page - 1) * limit;

    const bind = () => {
      const r = pool.request();
      const where: string[] = ['deleted_at IS NULL'];

      if (req.query.search && String(req.query.search).trim()) {
        where.push(`(
          tool_name LIKE @search OR
          status LIKE @search OR
          website LIKE @search OR
          assigned_to_name LIKE @search OR
          priority LIKE @search OR
          CAST(serial_no AS NVARCHAR(20)) LIKE @search
        )`);
        r.input('search', sql.NVarChar, `%${String(req.query.search).trim()}%`);
      }
      if (req.query.status && req.query.status !== 'all') {
        where.push('LOWER(LTRIM(RTRIM(status))) = LOWER(LTRIM(RTRIM(@status)))');
        r.input('status', sql.NVarChar, String(req.query.status));
      }
      if (req.query.website && req.query.website !== 'all') {
        if (req.query.website === '__none__') {
          where.push("(website IS NULL OR LTRIM(RTRIM(website)) = '')");
        } else {
          where.push('LOWER(LTRIM(RTRIM(website))) = LOWER(LTRIM(RTRIM(@website)))');
          r.input('website', sql.NVarChar, String(req.query.website));
        }
      }
      if (req.query.assignedTo && req.query.assignedTo !== 'all') {
        if (req.query.assignedTo === '__none__') {
          where.push("(assigned_to_name IS NULL OR LTRIM(RTRIM(assigned_to_name)) = '')");
        } else {
          where.push('LOWER(LTRIM(RTRIM(assigned_to_name))) = LOWER(LTRIM(RTRIM(@assigned_to)))');
          r.input('assigned_to', sql.NVarChar, String(req.query.assignedTo));
        }
      }
      if (req.query.priority && req.query.priority !== 'all') {
        if (req.query.priority === '__none__') {
          where.push("(priority IS NULL OR LTRIM(RTRIM(priority)) = '')");
        } else {
          where.push('LOWER(LTRIM(RTRIM(priority))) = LOWER(LTRIM(RTRIM(@priority)))');
          r.input('priority', sql.NVarChar, String(req.query.priority));
        }
      }
      if (req.query.dateFrom) {
        where.push('created_at >= @date_from');
        r.input('date_from', sql.DateTime2, parseDateFrom(req.query.dateFrom));
      }
      if (req.query.dateTo) {
        where.push('created_at <= @date_to');
        r.input('date_to', sql.DateTime2, parseDateTo(req.query.dateTo));
      }

      return { r, whereSql: `WHERE ${where.join(' AND ')}` };
    };

    const allowedSortCols: Record<string, string> = {
      serial_no: 'serial_no',
      tool_name: 'tool_name',
      status: 'status',
      website: 'website',
      assigned_to_name: 'assigned_to_name',
      priority: 'priority',
      created_at: 'created_at',
    };
    const sortKey = String(req.query.sortBy || 'serial_no');
    const sortCol = allowedSortCols[sortKey] || 'serial_no';
    const sortDir = String(req.query.sortOrder || 'ASC').toUpperCase() === 'DESC' ? 'DESC' : 'ASC';
    const orderBySql = sortCol === 'created_at' ? `created_at ${sortDir}` : `${sortCol} ${sortDir}, created_at DESC`;

    const statsQ = bind();
    const listQ = bind();
    listQ.r.input('offset', sql.Int, offset);
    listQ.r.input('limit', sql.Int, limit);

    const [statsRes, listRes, statusOpts, websiteOpts, assignedOpts, priorityOpts] = await Promise.all([
      statsQ.r.query<{
        total: number;
        done_count: number;
        in_progress_count: number;
        pending_count: number;
        high_priority_count: number;
      }>(`
        SELECT
          COUNT(1) as total,
          ISNULL(SUM(CASE WHEN LOWER(LTRIM(RTRIM(status))) LIKE 'done%' OR LOWER(LTRIM(RTRIM(status))) = 'completed' THEN 1 ELSE 0 END), 0) as done_count,
          ISNULL(SUM(CASE WHEN LOWER(LTRIM(RTRIM(status))) IN ('in progress', 'testing', 'active') THEN 1 ELSE 0 END), 0) as in_progress_count,
          ISNULL(SUM(CASE WHEN LOWER(LTRIM(RTRIM(status))) IN ('pending', 'planned', 'todo', 'open', 'on hold', 'blocked') THEN 1 ELSE 0 END), 0) as pending_count,
          ISNULL(SUM(CASE WHEN LOWER(LTRIM(RTRIM(ISNULL(priority, '')))) IN ('high', 'urgent', 'critical') THEN 1 ELSE 0 END), 0) as high_priority_count
        FROM future_updates
        ${statsQ.whereSql}
      `),
      listQ.r.query(`
        SELECT *
        FROM future_updates
        ${listQ.whereSql}
        ORDER BY ${orderBySql}
        OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY
      `),
      pool.request().query<{ val: string }>(
        "SELECT DISTINCT LTRIM(RTRIM(status)) as val FROM future_updates WHERE deleted_at IS NULL AND status IS NOT NULL AND LTRIM(RTRIM(status)) <> '' ORDER BY val ASC"
      ),
      pool.request().query<{ val: string }>(
        "SELECT DISTINCT LTRIM(RTRIM(website)) as val FROM future_updates WHERE deleted_at IS NULL AND website IS NOT NULL AND LTRIM(RTRIM(website)) <> '' ORDER BY val ASC"
      ),
      pool.request().query<{ val: string }>(
        "SELECT DISTINCT LTRIM(RTRIM(assigned_to_name)) as val FROM future_updates WHERE deleted_at IS NULL AND assigned_to_name IS NOT NULL AND LTRIM(RTRIM(assigned_to_name)) <> '' ORDER BY val ASC"
      ),
      pool.request().query<{ val: string }>(
        "SELECT DISTINCT LTRIM(RTRIM(priority)) as val FROM future_updates WHERE deleted_at IS NULL AND priority IS NOT NULL AND LTRIM(RTRIM(priority)) <> '' ORDER BY val ASC"
      ),
    ]);

    const s = statsRes.recordset[0] ?? {
      total: 0,
      done_count: 0,
      in_progress_count: 0,
      pending_count: 0,
      high_priority_count: 0,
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
        statuses: statusOpts.recordset.map((r) => r.val),
        websites: websiteOpts.recordset.map((r) => r.val),
        assignedNames: assignedOpts.recordset.map((r) => r.val),
        priorities: priorityOpts.recordset.map((r) => r.val),
      },
    });
  } catch (err: any) {
    sendError(res, err.message, 500);
  }
});

// Get single Future Update by ID (for Edit form)
router.get('/:id', requirePermission('future_updates', 'all', 'view'), async (req: Request, res: Response) => {
  if (!isUuid(req.params.id)) {
    sendError(res, 'Invalid Future Update ID', 400);
    return;
  }
  try {
    await ensureFutureUpdatesSchema();
    const pool = getPool();
    const r = await pool
      .request()
      .input('id', sql.UniqueIdentifier, req.params.id)
      .query('SELECT * FROM future_updates WHERE id = @id AND deleted_at IS NULL');
    if (!r.recordset[0]) {
      sendError(res, 'Future Update record not found', 404);
      return;
    }
    sendSuccess(res, r.recordset[0]);
  } catch (err: any) {
    sendError(res, err.message, 500);
  }
});

// Create single Future Update
router.post('/', requirePermission('future_updates', 'all', 'create'), async (req: Request, res: Response) => {
  if (!req.user) { sendError(res, 'Not authenticated', 401); return; }
  const parsed = futureUpdateInputSchema.safeParse(req.body);
  if (!parsed.success) {
    sendError(res, 'Validation failed', 400, parsed.error.flatten().fieldErrors as Record<string, string[]>);
    return;
  }

  try {
    await ensureFutureUpdatesSchema();
    const d = parsed.data;
    const pool = getPool();

    let serialNo = parseSerialNo(d.serialNo);
    if (!serialNo) {
      const maxRes = await pool.request().query<{ next_sno: number }>(
        'SELECT ISNULL(MAX(serial_no), 0) + 1 as next_sno FROM future_updates WHERE deleted_at IS NULL'
      );
      serialNo = maxRes.recordset[0]?.next_sno ?? 1;
    }

    const inserted = await pool
      .request()
      .input('serial_no', sql.Int, serialNo)
      .input('tool_name', sql.NVarChar, d.toolName.trim())
      .input('status', sql.NVarChar, d.status.trim())
      .input('website', sql.NVarChar, d.website?.trim() || null)
      .input('assigned_to_name', sql.NVarChar, d.assignedToName?.trim() || null)
      .input('priority', sql.NVarChar, d.priority?.trim() || null)
      .input('notes', sql.NVarChar, d.notes?.trim() || null)
      .input('created_by', sql.UniqueIdentifier, req.user.userId)
      .query(`
        INSERT INTO future_updates (
          serial_no, tool_name, status, website, assigned_to_name, priority, notes, created_by
        )
        OUTPUT INSERTED.*
        VALUES (
          @serial_no, @tool_name, @status, @website, @assigned_to_name, @priority, @notes, @created_by
        )
      `);

    sendSuccess(res, inserted.recordset[0], 'Future Update created successfully', 201);
  } catch (err: any) {
    sendError(res, err.message, 500);
  }
});

// Update Future Update
router.put('/:id', requirePermission('future_updates', 'all', 'edit'), async (req: Request, res: Response) => {
  if (!req.user) { sendError(res, 'Not authenticated', 401); return; }
  if (!isUuid(req.params.id)) { sendError(res, 'Invalid Future Update ID', 400); return; }

  const parsed = futureUpdateInputSchema.safeParse(req.body);
  if (!parsed.success) {
    sendError(res, 'Validation failed', 400, parsed.error.flatten().fieldErrors as Record<string, string[]>);
    return;
  }

  try {
    await ensureFutureUpdatesSchema();
    const pool = getPool();
    const existsRes = await pool
      .request()
      .input('id', sql.UniqueIdentifier, req.params.id)
      .query('SELECT id, serial_no FROM future_updates WHERE id = @id AND deleted_at IS NULL');
    if (!existsRes.recordset[0]) {
      sendError(res, 'Future Update record not found', 404);
      return;
    }

    const d = parsed.data;
    const serialNo = parseSerialNo(d.serialNo) ?? existsRes.recordset[0].serial_no;

    const updated = await pool
      .request()
      .input('id', sql.UniqueIdentifier, req.params.id)
      .input('serial_no', sql.Int, serialNo)
      .input('tool_name', sql.NVarChar, d.toolName.trim())
      .input('status', sql.NVarChar, d.status.trim())
      .input('website', sql.NVarChar, d.website?.trim() || null)
      .input('assigned_to_name', sql.NVarChar, d.assignedToName?.trim() || null)
      .input('priority', sql.NVarChar, d.priority?.trim() || null)
      .input('notes', sql.NVarChar, d.notes?.trim() || null)
      .input('updated_by', sql.UniqueIdentifier, req.user.userId)
      .query(`
        UPDATE future_updates
        SET serial_no = @serial_no,
            tool_name = @tool_name,
            status = @status,
            website = @website,
            assigned_to_name = @assigned_to_name,
            priority = @priority,
            notes = @notes,
            updated_by = @updated_by,
            updated_at = GETUTCDATE()
        OUTPUT INSERTED.*
        WHERE id = @id AND deleted_at IS NULL
      `);

    sendSuccess(res, updated.recordset[0], 'Future Update saved successfully');
  } catch (err: any) {
    sendError(res, err.message, 500);
  }
});

// Soft delete Future Update (Super Admin only)
router.delete('/:id', requirePermission('future_updates', 'all', 'delete'), async (req: Request, res: Response) => {
  if (!isUuid(req.params.id)) { sendError(res, 'Invalid Future Update ID', 400); return; }
  try {
    await ensureFutureUpdatesSchema();
    const pool = getPool();
    const r = await pool
      .request()
      .input('id', sql.UniqueIdentifier, req.params.id)
      .query('UPDATE future_updates SET deleted_at = GETUTCDATE(), updated_at = GETUTCDATE() WHERE id = @id AND deleted_at IS NULL');
    if (r.rowsAffected[0] === 0) {
      sendError(res, 'Future Update record not found', 404);
      return;
    }
    sendSuccess(res, null, 'Future Update deleted successfully');
  } catch (err: any) {
    sendError(res, err.message, 500);
  }
});

export default router;
