import { Router, Request, Response } from 'express';
import { getPool, sql } from '../config/database';
import { ensureDefaultOrgStructure } from '../config/ivrSchema';
import { sendSuccess, sendError } from '../utils/response';
import { requirePermission } from '../middleware/permission.middleware';
import { z } from 'zod';

const router = Router();

const teamSchema = z.object({
  name: z.string().min(1).max(100),
  description: z.string().max(500).optional(),
  department_id: z.string().uuid().optional(),
  default_role: z.enum(['Admin', 'Sales', 'Support']).optional(),
});

const departmentSchema = z.object({
  name: z.string().min(1).max(100),
  description: z.string().max(500).optional(),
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
  const parsed = teamSchema.partial().safeParse(req.body);
  if (!parsed.success) {
    sendError(res, 'Validation failed', 400);
    return;
  }
  const pool = getPool();
  await ensureDefaultOrgStructure(pool).catch(() => {});
  const setClauses: string[] = ['updated_at = GETUTCDATE()'];
  const request = pool.request().input('id', sql.UniqueIdentifier, req.params.id);

  if (parsed.data.name) {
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
  sendSuccess(res, null, 'Team updated');
});

// Departments (read accessible to authenticated users for user/assignment dropdowns)
router.get('/departments/all', async (_req: Request, res: Response) => {
  const pool = getPool();
  await ensureDefaultOrgStructure(pool).catch(() => {});
  const result = await pool.request().query('SELECT * FROM departments ORDER BY name ASC');
  sendSuccess(res, result.recordset);
});

router.post('/departments', requirePermission('users', 'teams', 'create'), async (req: Request, res: Response) => {
  const parsed = departmentSchema.safeParse(req.body);
  if (!parsed.success) {
    sendError(res, 'Validation failed', 400);
    return;
  }
  const pool = getPool();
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

export default router;
