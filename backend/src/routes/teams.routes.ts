import { Router, Request, Response } from 'express';
import { getPool, sql } from '../config/database';
import { ensureDefaultOrgStructure } from '../config/ivrSchema';
import { sendSuccess, sendError } from '../utils/response';
import { requirePermission } from '../middleware/permission.middleware';
import { z } from 'zod';

const router = Router();

const uuidParamSchema = z.string().uuid();

const teamSchema = z.object({
  name: z.string().trim().min(1).max(100),
  description: z.string().trim().max(500).nullable().optional(),
  department_id: z.string().uuid().nullable().optional(),
  default_role: z.enum(['Admin', 'Sales', 'Support']).optional(),
});

const departmentSchema = z.object({
  name: z.string().trim().min(1).max(100),
  description: z.string().trim().max(500).nullable().optional(),
});

// Departments (static routes registered before parameterized /:id routes)
router.get('/departments/all', async (_req: Request, res: Response) => {
  const pool = getPool();
  await ensureDefaultOrgStructure(pool).catch(() => {});
  const result = await pool.request().query(`
    SELECT d.*,
      (SELECT COUNT(1) FROM teams t WHERE t.department_id = d.id) as team_count,
      (
        SELECT COUNT(1)
        FROM users u
        LEFT JOIN teams t2 ON u.team_id = t2.id
        WHERE u.deleted_at IS NULL
          AND COALESCE(u.department_id, t2.department_id) = d.id
      ) as member_count
    FROM departments d
    ORDER BY d.name ASC
  `);
  sendSuccess(res, result.recordset);
});

router.post('/departments', requirePermission('users', 'teams', 'create'), async (req: Request, res: Response) => {
  const parsed = departmentSchema.safeParse(req.body);
  if (!parsed.success) {
    sendError(res, 'Validation failed', 400);
    return;
  }
  const pool = getPool();
  await ensureDefaultOrgStructure(pool).catch(() => {});
  const result = await pool.request()
    .input('name', sql.NVarChar, parsed.data.name)
    .input('description', sql.NVarChar, parsed.data.description ?? null)
    .query<{ id: string }>(`
      INSERT INTO departments (name, description)
      OUTPUT INSERTED.id
      VALUES (@name, @description)
    `);
  sendSuccess(res, { id: result.recordset[0].id }, 'Department created', 201);
});

router.put('/departments/:id', requirePermission('users', 'teams', 'edit'), async (req: Request, res: Response) => {
  const idCheck = uuidParamSchema.safeParse(req.params.id);
  if (!idCheck.success) {
    sendError(res, 'Invalid department ID', 400);
    return;
  }
  const parsed = departmentSchema.partial().safeParse(req.body);
  if (!parsed.success) {
    sendError(res, 'Validation failed', 400);
    return;
  }
  const pool = getPool();
  await ensureDefaultOrgStructure(pool).catch(() => {});

  const existing = await pool.request()
    .input('id', sql.UniqueIdentifier, idCheck.data)
    .query('SELECT id FROM departments WHERE id = @id');
  if (existing.recordset.length === 0) {
    sendError(res, 'Department not found', 404);
    return;
  }

  const setClauses: string[] = ['updated_at = GETUTCDATE()'];
  const request = pool.request().input('id', sql.UniqueIdentifier, idCheck.data);

  if (parsed.data.name !== undefined) {
    setClauses.push('name = @name');
    request.input('name', sql.NVarChar, parsed.data.name);
  }
  if (parsed.data.description !== undefined) {
    setClauses.push('description = @description');
    request.input('description', sql.NVarChar, parsed.data.description ?? null);
  }

  await request.query(`UPDATE departments SET ${setClauses.join(', ')} WHERE id = @id`);
  sendSuccess(res, { id: idCheck.data }, 'Department updated');
});

router.delete('/departments/:id', requirePermission('users', 'teams', 'delete'), async (req: Request, res: Response) => {
  const idCheck = uuidParamSchema.safeParse(req.params.id);
  if (!idCheck.success) {
    sendError(res, 'Invalid department ID', 400);
    return;
  }
  const pool = getPool();
  await ensureDefaultOrgStructure(pool).catch(() => {});

  const tx = new sql.Transaction(pool);
  await tx.begin();
  try {
    const existing = await new sql.Request(tx)
      .input('id', sql.UniqueIdentifier, idCheck.data)
      .query('SELECT id FROM departments WHERE id = @id');
    if (existing.recordset.length === 0) {
      await tx.rollback();
      sendError(res, 'Department not found', 404);
      return;
    }

    await new sql.Request(tx)
      .input('id', sql.UniqueIdentifier, idCheck.data)
      .query('UPDATE teams SET department_id = NULL, updated_at = GETUTCDATE() WHERE department_id = @id');

    await new sql.Request(tx)
      .input('id', sql.UniqueIdentifier, idCheck.data)
      .query('UPDATE users SET department_id = NULL, updated_at = GETUTCDATE() WHERE department_id = @id');

    await new sql.Request(tx)
      .input('id', sql.UniqueIdentifier, idCheck.data)
      .query('DELETE FROM departments WHERE id = @id');

    await tx.commit();
    sendSuccess(res, { id: idCheck.data }, 'Department deleted');
  } catch (err) {
    await tx.rollback().catch(() => {});
    throw err;
  }
});

// Teams (read accessible to authenticated users; supports optional ?departmentId= filter)
router.get('/', async (req: Request, res: Response) => {
  const pool = getPool();
  await ensureDefaultOrgStructure(pool).catch(() => {});
  const departmentId = typeof req.query.departmentId === 'string' && req.query.departmentId.trim()
    ? req.query.departmentId.trim()
    : null;
  const request = pool.request();
  let whereSql = '';
  if (departmentId) {
    whereSql = 'WHERE t.department_id = @department_id';
    request.input('department_id', sql.UniqueIdentifier, departmentId);
  }
  const result = await request.query(`
    SELECT t.*, d.name as department_name,
      (SELECT COUNT(1) FROM users WHERE team_id = t.id AND deleted_at IS NULL) as member_count
    FROM teams t
    LEFT JOIN departments d ON t.department_id = d.id
    ${whereSql}
    ORDER BY t.name ASC
  `);
  sendSuccess(res, result.recordset);
});

router.post('/', requirePermission('users', 'teams', 'create'), async (req: Request, res: Response) => {
  const parsed = teamSchema.safeParse(req.body);
  if (!parsed.success) {
    sendError(res, 'Validation failed', 400);
    return;
  }
  const pool = getPool();
  await ensureDefaultOrgStructure(pool).catch(() => {});
  const result = await pool.request()
    .input('name', sql.NVarChar, parsed.data.name)
    .input('description', sql.NVarChar, parsed.data.description ?? null)
    .input('department_id', sql.UniqueIdentifier, parsed.data.department_id ?? null)
    .input('default_role', sql.NVarChar, parsed.data.default_role ?? 'Sales')
    .query<{ id: string }>(`
      INSERT INTO teams (name, description, department_id, default_role)
      OUTPUT INSERTED.id
      VALUES (@name, @description, @department_id, @default_role)
    `);
  sendSuccess(res, { id: result.recordset[0].id }, 'Team created', 201);
});

router.put('/:id', requirePermission('users', 'teams', 'edit'), async (req: Request, res: Response) => {
  const idCheck = uuidParamSchema.safeParse(req.params.id);
  if (!idCheck.success) {
    sendError(res, 'Invalid team ID', 400);
    return;
  }
  const parsed = teamSchema.partial().safeParse(req.body);
  if (!parsed.success) {
    sendError(res, 'Validation failed', 400);
    return;
  }
  const pool = getPool();
  await ensureDefaultOrgStructure(pool).catch(() => {});

  const existing = await pool.request()
    .input('id', sql.UniqueIdentifier, idCheck.data)
    .query('SELECT id FROM teams WHERE id = @id');
  if (existing.recordset.length === 0) {
    sendError(res, 'Team not found', 404);
    return;
  }

  const setClauses: string[] = ['updated_at = GETUTCDATE()'];
  const request = pool.request().input('id', sql.UniqueIdentifier, idCheck.data);

  if (parsed.data.name !== undefined) {
    setClauses.push('name = @name');
    request.input('name', sql.NVarChar, parsed.data.name);
  }
  if (parsed.data.description !== undefined) {
    setClauses.push('description = @description');
    request.input('description', sql.NVarChar, parsed.data.description ?? null);
  }
  if (parsed.data.department_id !== undefined) {
    setClauses.push('department_id = @department_id');
    request.input('department_id', sql.UniqueIdentifier, parsed.data.department_id ?? null);
  }
  if (parsed.data.default_role !== undefined) {
    setClauses.push('default_role = @default_role');
    request.input('default_role', sql.NVarChar, parsed.data.default_role);
  }

  await request.query(`UPDATE teams SET ${setClauses.join(', ')} WHERE id = @id`);
  sendSuccess(res, { id: idCheck.data }, 'Team updated');
});

router.delete('/:id', requirePermission('users', 'teams', 'delete'), async (req: Request, res: Response) => {
  const idCheck = uuidParamSchema.safeParse(req.params.id);
  if (!idCheck.success) {
    sendError(res, 'Invalid team ID', 400);
    return;
  }
  const pool = getPool();
  await ensureDefaultOrgStructure(pool).catch(() => {});

  const tx = new sql.Transaction(pool);
  await tx.begin();
  try {
    const existing = await new sql.Request(tx)
      .input('id', sql.UniqueIdentifier, idCheck.data)
      .query('SELECT id FROM teams WHERE id = @id');
    if (existing.recordset.length === 0) {
      await tx.rollback();
      sendError(res, 'Team not found', 404);
      return;
    }

    await new sql.Request(tx)
      .input('id', sql.UniqueIdentifier, idCheck.data)
      .query('UPDATE users SET team_id = NULL, updated_at = GETUTCDATE() WHERE team_id = @id');

    await new sql.Request(tx)
      .input('id', sql.UniqueIdentifier, idCheck.data)
      .query(`
        IF OBJECT_ID('tickets', 'U') IS NOT NULL AND COL_LENGTH('tickets', 'team_id') IS NOT NULL
          UPDATE tickets SET team_id = NULL, updated_at = GETUTCDATE() WHERE team_id = @id
      `);

    await new sql.Request(tx)
      .input('id', sql.UniqueIdentifier, idCheck.data)
      .query('DELETE FROM teams WHERE id = @id');

    await tx.commit();
    sendSuccess(res, { id: idCheck.data }, 'Team deleted');
  } catch (err) {
    await tx.rollback().catch(() => {});
    throw err;
  }
});

export default router;
