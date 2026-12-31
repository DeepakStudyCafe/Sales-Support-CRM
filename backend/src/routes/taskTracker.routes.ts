import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { getPool, sql } from '../config/database';
import { ensureTaskTrackerSchema } from '../config/taskTrackerSchema';
import { requirePermission } from '../middleware/permission.middleware';
import { notificationService } from '../services/notification.service';
import { parseDateFrom, parseDateTo } from '../utils/date';
import { getPaginationParams, buildPaginationMeta } from '../utils/pagination';
import { sendError, sendPaginated, sendSuccess } from '../utils/response';

const router = Router();

const TASK_CATEGORIES = [
  'General',
  'Operations',
  'Support',
  'IT & Systems',
  'HR & Admin',
  'Marketing',
  'Finance',
  'Client Delivery',
] as const;

const TASK_PRIORITIES = ['Low', 'Medium', 'High', 'Urgent'] as const;
const TASK_STATUSES = ['Pending', 'In Progress', 'Completed', 'Cancelled'] as const;

const isUuid = (v?: unknown): v is string =>
  typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);

function getIstDayBounds(): { todayStart: Date; todayEnd: Date; now: Date } {
  const now = new Date();
  const istNowStr = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(now);
  const todayStart = new Date(`${istNowStr}T00:00:00.000+05:30`);
  const todayEnd = new Date(`${istNowStr}T23:59:59.999+05:30`);
  return { todayStart, todayEnd, now };
}

const createTaskSchema = z.object({
  title: z.string().trim().min(1, 'Task title is required').max(255),
  description: z.string().max(5000).optional().nullable(),
  category: z.string().trim().min(1).max(100).optional().default('General'),
  priority: z.enum(TASK_PRIORITIES).optional().default('Medium'),
  status: z.enum(TASK_STATUSES).optional().default('Pending'),
  dueAt: z.string().min(1, 'Due date and time is required'),
  assignedTo: z.string().optional().nullable(),
  remarks: z.string().max(5000).optional().nullable(),
});

const updateTaskSchema = createTaskSchema.partial();

const updateProgressSchema = z.object({
  status: z.enum(TASK_STATUSES).optional(),
  remarks: z.string().max(5000).optional().nullable(),
});

const bulkTaskSchema = z.object({
  ids: z.array(z.string().uuid()).min(1, 'Select at least one task'),
  action: z.enum(['complete', 'reopen', 'assign', 'status', 'delete']),
  assignedTo: z.string().uuid().optional(),
  status: z.enum(TASK_STATUSES).optional(),
});

const ALLOWED_FILTER_TYPES = ['all', 'today', 'upcoming', 'overdue', 'completed'] as const;

function appendScopeAndFilters(
  req: Request,
  request: ReturnType<ReturnType<typeof getPool>['request']>,
  where: string[],
  options: { includeTabFilter?: boolean } = {}
) {
  const isAdmin = ['Super Admin', 'Admin'].includes(req.user!.roleName);
  const { todayStart, todayEnd, now } = getIstDayBounds();

  where.push('t.deleted_at IS NULL');

  if (!isAdmin) {
    where.push('t.assigned_to = @scopeUserId');
    request.input('scopeUserId', sql.UniqueIdentifier, req.user!.userId);
  } else if (isUuid(req.query.assignedTo)) {
    where.push('t.assigned_to = @filterAssignedTo');
    request.input('filterAssignedTo', sql.UniqueIdentifier, String(req.query.assignedTo));
  }

  const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
  if (search) {
    where.push('(t.title LIKE @search OR t.description LIKE @search OR t.remarks LIKE @search OR t.category LIKE @search)');
    request.input('search', sql.NVarChar, `%${search}%`);
  }

  const status = typeof req.query.status === 'string' && req.query.status !== 'all' ? req.query.status.trim() : '';
  if (status) {
    where.push('t.status = @filterStatus');
    request.input('filterStatus', sql.NVarChar, status);
  }

  const priority = typeof req.query.priority === 'string' && req.query.priority !== 'all' ? req.query.priority.trim() : '';
  if (priority) {
    where.push('t.priority = @filterPriority');
    request.input('filterPriority', sql.NVarChar, priority);
  }

  const category = typeof req.query.category === 'string' && req.query.category !== 'all' ? req.query.category.trim() : '';
  if (category) {
    where.push('t.category = @filterCategory');
    request.input('filterCategory', sql.NVarChar, category);
  }

  const rawDateField = typeof req.query.dateField === 'string' ? req.query.dateField.trim() : 'due_at';
  const dateField = rawDateField === 'created_at' || rawDateField === 'both' ? rawDateField : 'due_at';
  const dateFrom = typeof req.query.dateFrom === 'string' ? req.query.dateFrom.trim() : '';
  const dateTo = typeof req.query.dateTo === 'string' ? req.query.dateTo.trim() : '';
  const parsedFrom = dateFrom ? parseDateFrom(dateFrom) : null;
  const parsedTo = dateTo ? parseDateTo(dateTo) : null;

  if (parsedFrom || parsedTo) {
    if (parsedFrom) request.input('dateFrom', sql.DateTime2, parsedFrom);
    if (parsedTo) request.input('dateTo', sql.DateTime2, parsedTo);

    const buildColRange = (col: string) => {
      const conds: string[] = [];
      if (parsedFrom) conds.push(`${col} >= @dateFrom`);
      if (parsedTo) conds.push(`${col} <= @dateTo`);
      return `(${conds.join(' AND ')})`;
    };

    if (dateField === 'created_at') {
      where.push(buildColRange('t.created_at'));
    } else if (dateField === 'both') {
      where.push(`(${buildColRange('t.due_at')} OR ${buildColRange('t.created_at')})`);
    } else {
      where.push(buildColRange('t.due_at'));
    }
  }

  if (options.includeTabFilter) {
    const rawFilter = typeof req.query.filter === 'string' ? req.query.filter.trim().toLowerCase() : 'all';
    const filter = (ALLOWED_FILTER_TYPES as readonly string[]).includes(rawFilter) ? rawFilter : 'all';

    if (filter === 'today') {
      where.push("t.status NOT IN ('Completed', 'Cancelled') AND t.due_at >= @todayStart AND t.due_at <= @todayEnd");
      request.input('todayStart', sql.DateTime2, todayStart);
      request.input('todayEnd', sql.DateTime2, todayEnd);
    } else if (filter === 'upcoming') {
      where.push("t.status NOT IN ('Completed', 'Cancelled') AND t.due_at > @todayEnd");
      request.input('todayEnd', sql.DateTime2, todayEnd);
    } else if (filter === 'overdue') {
      where.push("t.status NOT IN ('Completed', 'Cancelled') AND t.due_at < @nowTs");
      request.input('nowTs', sql.DateTime2, now);
    } else if (filter === 'completed') {
      where.push("t.status = 'Completed'");
    }
  }
}

router.get('/', requirePermission('task-tracker', 'all', 'view'), async (req: Request, res: Response) => {
  if (!req.user) {
    sendError(res, 'Not authenticated', 401);
    return;
  }

  try {
    await ensureTaskTrackerSchema();
    const pool = getPool();
    const { page, limit } = getPaginationParams(req.query);
    const offset = (page - 1) * limit;

    const countReq = pool.request();
    const countWhere: string[] = [];
    appendScopeAndFilters(req, countReq, countWhere, { includeTabFilter: true });
    const countWhereClause = countWhere.length ? `WHERE ${countWhere.join(' AND ')}` : '';
    const countResult = await countReq.query(`SELECT COUNT(*) AS total FROM crm_tasks t ${countWhereClause}`);
    const total = Number(countResult.recordset[0]?.total || 0);

    const dataReq = pool.request();
    const dataWhere: string[] = [];
    appendScopeAndFilters(req, dataReq, dataWhere, { includeTabFilter: true });
    const dataWhereClause = dataWhere.length ? `WHERE ${dataWhere.join(' AND ')}` : '';

    const result = await dataReq
      .input('offset', sql.Int, offset)
      .input('limit', sql.Int, limit)
      .query(`
        SELECT
          t.id,
          t.title,
          t.description,
          t.category,
          t.priority,
          t.status,
          t.due_at,
          t.assigned_to,
          t.created_by,
          t.completed_at,
          t.completed_by,
          t.remarks,
          t.created_at,
          t.updated_at,
          CONCAT(au.first_name, ' ', ISNULL(au.last_name, '')) AS assigned_to_name,
          COALESCE(NULLIF(LTRIM(RTRIM(tm.name)), ''), ar.name) AS assigned_to_team,
          CONCAT(cu.first_name, ' ', ISNULL(cu.last_name, '')) AS created_by_name,
          CONCAT(cmpu.first_name, ' ', ISNULL(cmpu.last_name, '')) AS completed_by_name
        FROM crm_tasks t
        LEFT JOIN users au ON t.assigned_to = au.id
        LEFT JOIN roles ar ON au.role_id = ar.id
        LEFT JOIN teams tm ON au.team_id = tm.id
        LEFT JOIN users cu ON t.created_by = cu.id
        LEFT JOIN users cmpu ON t.completed_by = cmpu.id
        ${dataWhereClause}
        ORDER BY
          CASE WHEN t.status = 'Completed' THEN 2 WHEN t.status = 'Cancelled' THEN 3 ELSE 1 END ASC,
          t.due_at ASC,
          t.created_at DESC
        OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY
      `);

    sendPaginated(res, result.recordset, buildPaginationMeta(total, page, limit));
  } catch (err) {
    sendError(res, (err as Error).message, 500);
  }
});

router.get('/meta', requirePermission('task-tracker', 'all', 'view'), (_req: Request, res: Response) => {
  sendSuccess(res, {
    categories: TASK_CATEGORIES,
    priorities: TASK_PRIORITIES,
    statuses: TASK_STATUSES,
  });
});

router.get('/stats', requirePermission('task-tracker', 'all', 'view'), async (req: Request, res: Response) => {
  if (!req.user) {
    sendError(res, 'Not authenticated', 401);
    return;
  }

  try {
    await ensureTaskTrackerSchema();
    const pool = getPool();
    const { todayStart, todayEnd, now } = getIstDayBounds();

    const statsReq = pool.request();
    const where: string[] = [];
    appendScopeAndFilters(req, statsReq, where, { includeTabFilter: false });
    const whereClause = where.length ? `WHERE ${where.join(' AND ')}` : '';

    const result = await statsReq
      .input('todayStart', sql.DateTime2, todayStart)
      .input('todayEnd', sql.DateTime2, todayEnd)
      .input('nowTs', sql.DateTime2, now)
      .query(`
        SELECT
          COUNT(*) AS all_count,
          SUM(CASE WHEN t.status NOT IN ('Completed', 'Cancelled') AND t.due_at >= @todayStart AND t.due_at <= @todayEnd THEN 1 ELSE 0 END) AS today_count,
          SUM(CASE WHEN t.status NOT IN ('Completed', 'Cancelled') AND t.due_at > @todayEnd THEN 1 ELSE 0 END) AS upcoming_count,
          SUM(CASE WHEN t.status NOT IN ('Completed', 'Cancelled') AND t.due_at < @nowTs THEN 1 ELSE 0 END) AS overdue_count,
          SUM(CASE WHEN t.status = 'Completed' THEN 1 ELSE 0 END) AS completed_count,
          SUM(CASE WHEN t.status = 'In Progress' THEN 1 ELSE 0 END) AS in_progress_count
        FROM crm_tasks t
        ${whereClause}
      `);

    const row = result.recordset[0] || {};
    sendSuccess(res, {
      all: Number(row.all_count || 0),
      today: Number(row.today_count || 0),
      upcoming: Number(row.upcoming_count || 0),
      overdue: Number(row.overdue_count || 0),
      completed: Number(row.completed_count || 0),
      inProgress: Number(row.in_progress_count || 0),
    });
  } catch (err) {
    sendError(res, (err as Error).message, 500);
  }
});

router.post('/', requirePermission('task-tracker', 'all', 'create'), async (req: Request, res: Response) => {
  if (!req.user) {
    sendError(res, 'Not authenticated', 401);
    return;
  }

  const parsed = createTaskSchema.safeParse(req.body);
  if (!parsed.success) {
    sendError(res, parsed.error.errors[0]?.message || 'Validation failed', 400);
    return;
  }

  try {
    await ensureTaskTrackerSchema();
    const pool = getPool();
    const data = parsed.data;
    const dueDate = new Date(data.dueAt);
    if (Number.isNaN(dueDate.getTime())) {
      sendError(res, 'Valid due date and time is required', 400);
      return;
    }

    const assignedTo = isUuid(data.assignedTo) ? data.assignedTo : req.user.userId;
    const completedAt = data.status === 'Completed' ? new Date() : null;
    const completedBy = data.status === 'Completed' ? req.user.userId : null;

    const result = await pool
      .request()
      .input('title', sql.NVarChar, data.title)
      .input('description', sql.NVarChar, data.description || null)
      .input('category', sql.NVarChar, data.category || 'General')
      .input('priority', sql.NVarChar, data.priority || 'Medium')
      .input('status', sql.NVarChar, data.status || 'Pending')
      .input('due_at', sql.DateTime2, dueDate)
      .input('assigned_to', sql.UniqueIdentifier, assignedTo)
      .input('created_by', sql.UniqueIdentifier, req.user.userId)
      .input('completed_at', sql.DateTime2, completedAt)
      .input('completed_by', sql.UniqueIdentifier, completedBy)
      .input('remarks', sql.NVarChar, data.remarks || null)
      .query(`
        INSERT INTO crm_tasks (
          id, title, description, category, priority, status, due_at,
          assigned_to, created_by, completed_at, completed_by, remarks
        )
        OUTPUT INSERTED.*
        VALUES (
          NEWID(), @title, @description, @category, @priority, @status, @due_at,
          @assigned_to, @created_by, @completed_at, @completed_by, @remarks
        )
      `);

    const created = result.recordset[0];
    const creatorRes = await pool
      .request()
      .input('uid', sql.UniqueIdentifier, req.user.userId)
      .query<{ full_name?: string }>(
        "SELECT LTRIM(RTRIM(CONCAT(first_name, ' ', ISNULL(last_name, '')))) AS full_name FROM users WHERE id = @uid"
      )
      .catch(() => null);
    const creatorName = creatorRes?.recordset?.[0]?.full_name?.trim() || req.user.email || 'Team member';
    const dueLabel = new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata',
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    }).format(dueDate);

    await notificationService
      .create({
        userId: assignedTo,
        type: 'task_assigned',
        title: `New Task Assigned: ${data.title}`,
        body: `Assigned by ${creatorName} • ${data.category || 'General'} • Due ${dueLabel}`,
        data: { url: '/task-tracker', entityType: 'crm_task', entityId: created?.id },
      })
      .catch(() => {});

    sendSuccess(res, created, 'Task created successfully', 201);
  } catch (err) {
    sendError(res, (err as Error).message, 500);
  }
});

router.put('/:id', requirePermission('task-tracker', 'all', 'edit'), async (req: Request, res: Response) => {
  if (!req.user) {
    sendError(res, 'Not authenticated', 401);
    return;
  }
  const isAdmin = ['Super Admin', 'Admin'].includes(req.user.roleName);
  if (!isAdmin) {
    sendError(res, 'Access denied: Only Super Admin or Admin can edit tasks.', 403);
    return;
  }
  if (!isUuid(req.params.id)) {
    sendError(res, 'Invalid task ID', 400);
    return;
  }

  const parsed = updateTaskSchema.safeParse(req.body);
  if (!parsed.success) {
    sendError(res, parsed.error.errors[0]?.message || 'Validation failed', 400);
    return;
  }

  try {
    await ensureTaskTrackerSchema();
    const pool = getPool();
    const existingRes = await pool
      .request()
      .input('id', sql.UniqueIdentifier, req.params.id)
      .query('SELECT * FROM crm_tasks WHERE id = @id AND deleted_at IS NULL');

    const existing = existingRes.recordset[0];
    if (!existing) {
      sendError(res, 'Task not found', 404);
      return;
    }

    const d = parsed.data;
    const reqDb = pool.request().input('id', sql.UniqueIdentifier, req.params.id);
    const sets: string[] = ['updated_at = GETUTCDATE()'];

    if (d.title !== undefined) {
      sets.push('title = @title');
      reqDb.input('title', sql.NVarChar, d.title);
    }
    if (d.description !== undefined) {
      sets.push('description = @description');
      reqDb.input('description', sql.NVarChar, d.description || null);
    }
    if (d.category !== undefined) {
      sets.push('category = @category');
      reqDb.input('category', sql.NVarChar, d.category);
    }
    if (d.priority !== undefined) {
      sets.push('priority = @priority');
      reqDb.input('priority', sql.NVarChar, d.priority);
    }
    if (d.dueAt !== undefined) {
      const nextDue = new Date(d.dueAt);
      if (Number.isNaN(nextDue.getTime())) {
        sendError(res, 'Invalid due date and time', 400);
        return;
      }
      sets.push('due_at = @due_at');
      reqDb.input('due_at', sql.DateTime2, nextDue);
    }
    if (d.assignedTo !== undefined && isAdmin && isUuid(d.assignedTo)) {
      sets.push('assigned_to = @assigned_to');
      reqDb.input('assigned_to', sql.UniqueIdentifier, d.assignedTo);
    }
    if (d.remarks !== undefined) {
      sets.push('remarks = @remarks');
      reqDb.input('remarks', sql.NVarChar, d.remarks || null);
    }
    if (d.status !== undefined) {
      sets.push('status = @status');
      reqDb.input('status', sql.NVarChar, d.status);
      if (d.status === 'Completed' && existing.status !== 'Completed') {
        sets.push('completed_at = GETUTCDATE()', 'completed_by = @completed_by');
        reqDb.input('completed_by', sql.UniqueIdentifier, req.user.userId);
      } else if (d.status !== 'Completed' && existing.status === 'Completed') {
        sets.push('completed_at = NULL', 'completed_by = NULL');
      }
    }

    const updatedRes = await reqDb.query(`
      UPDATE crm_tasks
      SET ${sets.join(', ')}
      OUTPUT INSERTED.*
      WHERE id = @id AND deleted_at IS NULL
    `);

    const updated = updatedRes.recordset[0];
    if (d.assignedTo !== undefined && isAdmin && isUuid(d.assignedTo) && d.assignedTo !== existing.assigned_to) {
      const effectiveDue = d.dueAt ? new Date(d.dueAt) : existing.due_at ? new Date(existing.due_at) : new Date();
      const dueLabel = !Number.isNaN(effectiveDue.getTime())
        ? new Intl.DateTimeFormat('en-IN', {
            timeZone: 'Asia/Kolkata',
            day: '2-digit',
            month: 'short',
            hour: '2-digit',
            minute: '2-digit',
            hour12: true,
          }).format(effectiveDue)
        : '';
      await notificationService
        .create({
          userId: d.assignedTo,
          type: 'task_assigned',
          title: `Task Assigned: ${updated?.title || existing.title}`,
          body: `${updated?.category || existing.category || 'General'}${dueLabel ? ` • Due ${dueLabel}` : ''}`,
          data: { url: '/task-tracker', entityType: 'crm_task', entityId: req.params.id },
        })
        .catch(() => {});
    }

    sendSuccess(res, updated, 'Task updated successfully');
  } catch (err) {
    sendError(res, (err as Error).message, 500);
  }
});

router.patch('/:id/progress', requirePermission('task-tracker', 'all', 'view'), async (req: Request, res: Response) => {
  if (!req.user) {
    sendError(res, 'Not authenticated', 401);
    return;
  }
  if (!isUuid(req.params.id)) {
    sendError(res, 'Invalid task ID', 400);
    return;
  }

  const parsed = updateProgressSchema.safeParse(req.body);
  if (!parsed.success) {
    sendError(res, parsed.error.errors[0]?.message || 'Validation failed', 400);
    return;
  }

  try {
    await ensureTaskTrackerSchema();
    const pool = getPool();
    const existingRes = await pool
      .request()
      .input('id', sql.UniqueIdentifier, req.params.id)
      .query('SELECT * FROM crm_tasks WHERE id = @id AND deleted_at IS NULL');

    const existing = existingRes.recordset[0];
    if (!existing) {
      sendError(res, 'Task not found', 404);
      return;
    }

    const isAdmin = ['Super Admin', 'Admin'].includes(req.user.roleName);
    if (!isAdmin && existing.assigned_to !== req.user.userId) {
      sendError(res, 'You can only update progress on your own tasks', 403);
      return;
    }

    const { status, remarks } = parsed.data;
    const reqDb = pool.request().input('id', sql.UniqueIdentifier, req.params.id);
    const sets: string[] = ['updated_at = GETUTCDATE()'];

    if (remarks !== undefined) {
      sets.push('remarks = @remarks');
      reqDb.input('remarks', sql.NVarChar, remarks || null);
    }
    if (status !== undefined) {
      sets.push('status = @status');
      reqDb.input('status', sql.NVarChar, status);
      if (status === 'Completed' && existing.status !== 'Completed') {
        sets.push('completed_at = GETUTCDATE()', 'completed_by = @completed_by');
        reqDb.input('completed_by', sql.UniqueIdentifier, req.user.userId);
      } else if (status !== 'Completed' && existing.status === 'Completed') {
        sets.push('completed_at = NULL', 'completed_by = NULL');
      }
    }

    const result = await reqDb.query(`
      UPDATE crm_tasks
      SET ${sets.join(', ')}
      OUTPUT INSERTED.*
      WHERE id = @id AND deleted_at IS NULL
    `);

    sendSuccess(res, result.recordset[0], 'Progress note updated successfully');
  } catch (err) {
    sendError(res, (err as Error).message, 500);
  }
});

router.patch('/:id/complete', requirePermission('task-tracker', 'all', 'view'), async (req: Request, res: Response) => {
  if (!req.user) {
    sendError(res, 'Not authenticated', 401);
    return;
  }
  if (!isUuid(req.params.id)) {
    sendError(res, 'Invalid task ID', 400);
    return;
  }

  try {
    await ensureTaskTrackerSchema();
    const pool = getPool();
    const existingRes = await pool
      .request()
      .input('id', sql.UniqueIdentifier, req.params.id)
      .query('SELECT * FROM crm_tasks WHERE id = @id AND deleted_at IS NULL');

    const existing = existingRes.recordset[0];
    if (!existing) {
      sendError(res, 'Task not found', 404);
      return;
    }

    const isAdmin = ['Super Admin', 'Admin'].includes(req.user.roleName);
    if (!isAdmin && existing.assigned_to !== req.user.userId) {
      sendError(res, 'You can only complete your own tasks', 403);
      return;
    }

    const remarks = typeof req.body?.remarks === 'string' ? req.body.remarks.trim() : undefined;
    const reqDb = pool
      .request()
      .input('id', sql.UniqueIdentifier, req.params.id)
      .input('completed_by', sql.UniqueIdentifier, req.user.userId);

    const setRemarks = remarks !== undefined ? ', remarks = @remarks' : '';
    if (remarks !== undefined) {
      reqDb.input('remarks', sql.NVarChar, remarks || null);
    }

    const result = await reqDb.query(`
      UPDATE crm_tasks
      SET status = 'Completed',
          completed_at = GETUTCDATE(),
          completed_by = @completed_by,
          updated_at = GETUTCDATE()
          ${setRemarks}
      OUTPUT INSERTED.*
      WHERE id = @id AND deleted_at IS NULL
    `);

    sendSuccess(res, result.recordset[0], 'Task marked as completed');
  } catch (err) {
    sendError(res, (err as Error).message, 500);
  }
});

router.post('/bulk', requirePermission('task-tracker', 'all', 'view'), async (req: Request, res: Response) => {
  if (!req.user) {
    sendError(res, 'Not authenticated', 401);
    return;
  }

  const parsed = bulkTaskSchema.safeParse(req.body);
  if (!parsed.success) {
    sendError(res, parsed.error.errors[0]?.message || 'Validation failed', 400);
    return;
  }

  const { ids, action, assignedTo, status } = parsed.data;
  const isAdmin = ['Super Admin', 'Admin'].includes(req.user.roleName);

  if (action === 'delete' && !isAdmin) {
    sendError(res, 'Access denied: Only Super Admin or Admin can delete tasks.', 403);
    return;
  }
  if (action === 'assign' && !isAdmin) {
    sendError(res, 'Only Super Admin or Admin can reassign tasks in bulk', 403);
    return;
  }
  if (action === 'assign' && !assignedTo) {
    sendError(res, 'Target employee is required', 400);
    return;
  }
  if (action === 'status' && !status) {
    sendError(res, 'Target status is required', 400);
    return;
  }

  try {
    await ensureTaskTrackerSchema();
    const pool = getPool();
    const reqDb = pool.request();
    const idParams: string[] = [];
    ids.forEach((id, i) => {
      const p = `id_${i}`;
      idParams.push(`@${p}`);
      reqDb.input(p, sql.UniqueIdentifier, id);
    });

    const scopeClause = isAdmin ? '' : 'AND assigned_to = @scopeUser';
    if (!isAdmin) {
      reqDb.input('scopeUser', sql.UniqueIdentifier, req.user.userId);
    }

    if (action === 'delete') {
      await reqDb.query(`UPDATE crm_tasks SET deleted_at = GETUTCDATE(), updated_at = GETUTCDATE() WHERE id IN (${idParams.join(', ')}) AND deleted_at IS NULL`);
    } else if (action === 'complete') {
      reqDb.input('completedBy', sql.UniqueIdentifier, req.user.userId);
      await reqDb.query(`UPDATE crm_tasks SET status = 'Completed', completed_at = GETUTCDATE(), completed_by = @completedBy, updated_at = GETUTCDATE() WHERE id IN (${idParams.join(', ')}) AND deleted_at IS NULL ${scopeClause}`);
    } else if (action === 'reopen') {
      await reqDb.query(`UPDATE crm_tasks SET status = 'Pending', completed_at = NULL, completed_by = NULL, updated_at = GETUTCDATE() WHERE id IN (${idParams.join(', ')}) AND deleted_at IS NULL ${scopeClause}`);
    } else if (action === 'assign') {
      reqDb.input('assignedTo', sql.UniqueIdentifier, assignedTo!);
      await reqDb.query(`UPDATE crm_tasks SET assigned_to = @assignedTo, updated_at = GETUTCDATE() WHERE id IN (${idParams.join(', ')}) AND deleted_at IS NULL`);
      await notificationService
        .create({
          userId: assignedTo!,
          type: 'task_assigned',
          title: `${ids.length} Task${ids.length > 1 ? 's' : ''} Assigned to You`,
          body: `You have been assigned ${ids.length} task${ids.length > 1 ? 's' : ''} in Task Tracker.`,
          data: { url: '/task-tracker', entityType: 'crm_task' },
        })
        .catch(() => {});
    } else if (action === 'status') {
      reqDb.input('nextStatus', sql.NVarChar, status!);
      if (status === 'Completed') {
        reqDb.input('completedBy', sql.UniqueIdentifier, req.user.userId);
        await reqDb.query(`UPDATE crm_tasks SET status = @nextStatus, completed_at = GETUTCDATE(), completed_by = @completedBy, updated_at = GETUTCDATE() WHERE id IN (${idParams.join(', ')}) AND deleted_at IS NULL ${scopeClause}`);
      } else {
        await reqDb.query(`UPDATE crm_tasks SET status = @nextStatus, completed_at = NULL, completed_by = NULL, updated_at = GETUTCDATE() WHERE id IN (${idParams.join(', ')}) AND deleted_at IS NULL ${scopeClause}`);
      }
    }

    sendSuccess(res, { affected: ids.length }, 'Bulk task update successful');
  } catch (err) {
    sendError(res, (err as Error).message, 500);
  }
});

router.delete('/:id', requirePermission('task-tracker', 'all', 'view'), async (req: Request, res: Response) => {
  if (!req.user) {
    sendError(res, 'Not authenticated', 401);
    return;
  }
  if (!['Super Admin', 'Admin'].includes(req.user.roleName)) {
    sendError(res, 'Access denied: Only Super Admin or Admin can delete tasks.', 403);
    return;
  }
  if (!isUuid(req.params.id)) {
    sendError(res, 'Invalid task ID', 400);
    return;
  }

  try {
    await ensureTaskTrackerSchema();
    const pool = getPool();
    const result = await pool
      .request()
      .input('id', sql.UniqueIdentifier, req.params.id)
      .query('UPDATE crm_tasks SET deleted_at = GETUTCDATE(), updated_at = GETUTCDATE() OUTPUT INSERTED.id WHERE id = @id AND deleted_at IS NULL');

    if (!result.recordset[0]) {
      sendError(res, 'Task not found', 404);
      return;
    }
    sendSuccess(res, null, 'Task deleted successfully');
  } catch (err) {
    sendError(res, (err as Error).message, 500);
  }
});

export default router;
