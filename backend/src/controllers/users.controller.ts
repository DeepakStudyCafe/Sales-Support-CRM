import { Request, Response } from 'express';
import { z } from 'zod';
import { userService } from '../services/user.service';
import { userRepository } from '../repositories/user.repository';
import { sendSuccess, sendError, sendPaginated } from '../utils/response';
import { getPaginationParams } from '../utils/pagination';
import { getPool } from '../config/database';
import { syncLiveIvrAgentsToCrm } from '../services/ivrMasterSync.service';
import { invalidateDemoCache } from '../utils/demoCache';

const createUserSchema = z.object({
  email: z.string().email(),
  phone: z.string().optional(),
  first_name: z.string().min(1, 'First name required').max(100),
  last_name: z.string().min(1, 'Last name required').max(100),
  roleName: z.enum(['Super Admin', 'Admin', 'Sales', 'Support']),
  team_id: z.string().uuid().nullable().optional(),
  department_id: z.string().uuid().nullable().optional(),
  ivr_agent_id: z.string().optional(),
  ivr_extension: z.string().optional(),
  password: z.preprocess(
    (v) => (typeof v === 'string' && v.trim() === '' ? undefined : v),
    z.string().min(8, 'Password must be at least 8 characters').optional()
  ),
  modules: z.array(z.string()).optional(),
  permissionIds: z.array(z.string().uuid()).optional(),
});

const updateUserSchema = createUserSchema.partial().omit({ email: true });

export class UsersController {
  async getAssignable(req: Request, res: Response): Promise<void> {
    try {
      const pool = getPool();
      const result = await pool.request().query(`
        SELECT u.id, u.first_name, u.last_name, u.email, u.phone,
          COALESCE(NULLIF(u.ivr_extension, ''), ia.extension) as ivr_extension,
          COALESCE(NULLIF(u.ivr_agent_id, ''), ia.agent_id) as ivr_agent_id,
          ia.did_number as did_number,
          r.name as role_name,
          u.team_id,
          t.name as team_name,
          COALESCE(u.department_id, t.department_id) as department_id,
          d.name as department_name
        FROM users u
        JOIN roles r ON u.role_id = r.id
        LEFT JOIN teams t ON u.team_id = t.id
        LEFT JOIN departments d ON COALESCE(u.department_id, t.department_id) = d.id
        LEFT JOIN ivr_agents ia ON ia.user_id = u.id
        WHERE u.is_active = 1 AND u.deleted_at IS NULL
        ORDER BY u.first_name ASC
      `);
      sendSuccess(res, result.recordset);
    } catch (err: any) {
      sendError(res, err.message, 500);
    }
  }

  async list(req: Request, res: Response): Promise<void> {
    try {
      await syncLiveIvrAgentsToCrm(getPool(), {
        force: req.query.syncIvr === 'true',
      }).catch(() => {});
    } catch {}
    const { page, limit } = getPaginationParams(req.query);
    const isForAssignment = req.query.forAssignment === 'true';
    const result = await userService.listUsers({
      page, limit,
      search: req.query.search as string,
      roleId: req.query.roleId as string,
      isActive: req.query.isActive !== undefined ? req.query.isActive === 'true' : undefined,
      teamId: req.query.teamId as string,
      departmentId: req.query.departmentId as string,
      viewerRoleName: req.user?.roleName,
      includePassword: !isForAssignment,
    });
    sendPaginated(res, result.data, { page, limit, total: result.total, totalPages: Math.ceil(result.total / limit) });
  }

  async getById(req: Request, res: Response): Promise<void> {
    try {
      const user = await userService.getUserById(req.params.id, req.user?.roleName);
      sendSuccess(res, user);
    } catch (err) {
      sendError(res, (err as Error).message, 404);
    }
  }

  async create(req: Request, res: Response): Promise<void> {
    if (!req.user) { sendError(res, 'Not authenticated', 401); return; }
    const parsed = createUserSchema.safeParse(req.body);
    if (!parsed.success) {
      sendError(res, 'Validation failed', 400, parsed.error.flatten().fieldErrors as Record<string, string[]>);
      return;
    }
    if (parsed.data.roleName === 'Super Admin' && req.user.roleName !== 'Super Admin') {
      sendError(res, 'Only Super Admin can assign the Super Admin role', 403);
      return;
    }
    try {
      const result = await userService.createUser({ ...parsed.data, createdBy: req.user.userId });
      await invalidateDemoCache().catch(() => {});
      sendSuccess(res, result, 'User created successfully', 201);
    } catch (err) {
      sendError(res, (err as Error).message, 400);
    }
  }

  async update(req: Request, res: Response): Promise<void> {
    if (!req.user) { sendError(res, 'Not authenticated', 401); return; }
    const parsed = updateUserSchema.safeParse(req.body);
    if (!parsed.success) {
      sendError(res, 'Validation failed', 400, parsed.error.flatten().fieldErrors as Record<string, string[]>);
      return;
    }
    if (parsed.data.roleName === 'Super Admin' && req.user.roleName !== 'Super Admin') {
      sendError(res, 'Only Super Admin can assign the Super Admin role', 403);
      return;
    }
    try {
      const targetUser = await userRepository.findByIdWithRole(req.params.id);
      if (!targetUser) { sendError(res, 'User not found', 404); return; }
      if (targetUser.role_name === 'Super Admin' && req.user.roleName !== 'Super Admin') {
        sendError(res, 'Only Super Admin can modify a Super Admin account', 403);
        return;
      }
      const user = await userService.updateUser(req.params.id, parsed.data, req.user.userId);
      await invalidateDemoCache().catch(() => {});
      sendSuccess(res, user, 'User updated successfully');
    } catch (err) {
      sendError(res, (err as Error).message, 400);
    }
  }

  async activate(req: Request, res: Response): Promise<void> {
    if (!req.user) { sendError(res, 'Not authenticated', 401); return; }
    try {
      const user = await userService.activateUser(req.params.id, req.user.userId);
      await invalidateDemoCache().catch(() => {});
      sendSuccess(res, user, 'User activated');
    } catch (err) {
      sendError(res, (err as Error).message, 400);
    }
  }

  async deactivate(req: Request, res: Response): Promise<void> {
    if (!req.user) { sendError(res, 'Not authenticated', 401); return; }
    try {
      const user = await userService.deactivateUser(req.params.id, req.user.userId);
      await invalidateDemoCache().catch(() => {});
      sendSuccess(res, user, 'User deactivated');
    } catch (err) {
      sendError(res, (err as Error).message, 400);
    }
  }

  async resetPassword(req: Request, res: Response): Promise<void> {
    if (!req.user) { sendError(res, 'Not authenticated', 401); return; }
    try {
      const tempPassword = await userService.resetUserPassword(req.params.id, req.user.userId);
      sendSuccess(res, { temporaryPassword: tempPassword }, 'Password reset successfully');
    } catch (err) {
      sendError(res, (err as Error).message, 400);
    }
  }

  async delete(req: Request, res: Response): Promise<void> {
    if (!req.user) { sendError(res, 'Not authenticated', 401); return; }
    try {
      await userService.deleteUser(req.params.id, req.user.userId);
      await invalidateDemoCache().catch(() => {});
      sendSuccess(res, null, 'User deleted successfully');
    } catch (err) {
      sendError(res, (err as Error).message, 400);
    }
  }

  async getLoginHistory(req: Request, res: Response): Promise<void> {
    const { page, limit } = getPaginationParams(req.query);
    const result = await userRepository.getLoginHistory(req.params.id, { page, limit });
    sendPaginated(res, result.data, { page, limit, total: result.total, totalPages: Math.ceil(result.total / limit) });
  }

  async getMyLoginHistory(req: Request, res: Response): Promise<void> {
    if (!req.user) { sendError(res, 'Not authenticated', 401); return; }
    const { page, limit } = getPaginationParams(req.query);
    const result = await userRepository.getLoginHistory(req.user.userId, { page, limit });
    sendPaginated(res, result.data, { page, limit, total: result.total, totalPages: Math.ceil(result.total / limit) });
  }
}

export const usersController = new UsersController();

