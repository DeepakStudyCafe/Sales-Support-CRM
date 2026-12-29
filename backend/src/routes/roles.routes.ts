import { Router, Request, Response, NextFunction } from 'express';
import { roleRepository } from '../repositories/role.repository';
import { authService } from '../services/auth.service';
import { ensureAllPaymentsPermissions } from '../config/allPaymentsPermissions';
import { ensureExternalCrmPermissions } from '../config/externalCrmPermissions';
import { ensureCoreCrmPermissions } from '../config/corePermissions';
import { ensureDemoSchema } from '../config/demoSchema';
import { ensureFutureUpdatesSchema } from '../config/futureUpdatesSchema';
import { ensureTaskTrackerSchema } from '../config/taskTrackerSchema';
import { getPool, sql } from '../config/database';
import { requirePermission } from '../middleware/permission.middleware';
import { sendSuccess, sendError } from '../utils/response';
import { z } from 'zod';

const router = Router();

/**
 * Allows reading permission catalogs/defaults for Super Admin, Admin, or users permitted to create/edit/manage agents.
 */
function requirePermissionCatalogAccess(req: Request, res: Response, next: NextFunction) {
  if (!req.user) {
    sendError(res, 'Authentication required', 401);
    return;
  }
  if (req.user.roleName === 'Super Admin' || req.user.roleName === 'Admin') {
    next();
    return;
  }
  return requirePermission('users', 'all', 'edit')(req, res, next);
}

// Get all roles
router.get('/', (req: Request, res: Response) => {
  roleRepository.findAll()
    .then(roles => sendSuccess(res, roles))
    .catch(err => sendError(res, (err as Error).message, 500));
});

// Get all permissions
router.get('/permissions', requirePermissionCatalogAccess, async (_req: Request, res: Response) => {
  try {
    await Promise.all([
      ensureCoreCrmPermissions(),
      ensureAllPaymentsPermissions(),
      ensureExternalCrmPermissions(),
      ensureDemoSchema(),
      ensureFutureUpdatesSchema(),
      ensureTaskTrackerSchema(),
    ]);
    const perms = await roleRepository.getAllPermissions();
    sendSuccess(res, perms);
  } catch (err) {
    sendError(res, (err as Error).message, 500);
  }
});

// Get permission matrix
router.get('/matrix', requirePermissionCatalogAccess, async (_req: Request, res: Response) => {
  try {
    await Promise.all([
      ensureCoreCrmPermissions(),
      ensureAllPaymentsPermissions(),
      ensureExternalCrmPermissions(),
      ensureDemoSchema(),
      ensureFutureUpdatesSchema(),
      ensureTaskTrackerSchema(),
    ]);
    const matrix = await roleRepository.getFullPermissionMatrix();
    sendSuccess(res, matrix);
  } catch (err) {
    sendError(res, (err as Error).message, 500);
  }
});

// Get role permissions
router.get('/:roleId/permissions', requirePermissionCatalogAccess, async (req: Request, res: Response) => {
  try {
    await Promise.all([
      ensureCoreCrmPermissions(),
      ensureAllPaymentsPermissions(),
      ensureExternalCrmPermissions(),
      ensureDemoSchema(),
      ensureFutureUpdatesSchema(),
      ensureTaskTrackerSchema(),
    ]);
    const perms = await roleRepository.getRolePermissions(req.params.roleId);
    sendSuccess(res, perms);
  } catch (err) {
    sendError(res, (err as Error).message, 500);
  }
});

// Set role permissions (Super Admin only)
const setPermissionsSchema = z.object({
  permissions: z.array(z.object({
    permissionId: z.string().uuid(),
    granted: z.boolean(),
  })),
});

router.put('/:roleId/permissions', requirePermission('users', 'permissions', 'edit'), async (req: Request, res: Response) => {
  const parsed = setPermissionsSchema.safeParse(req.body);
  if (!parsed.success) {
    sendError(res, 'Validation failed', 400);
    return;
  }

  // Prevent modifying Super Admin permissions
  const role = await roleRepository.findById(req.params.roleId);
  if (role?.name === 'Super Admin') {
    sendError(res, 'Super Admin permissions cannot be modified', 403);
    return;
  }

  try {
    await roleRepository.setRolePermissions(req.params.roleId, parsed.data.permissions);

    // Clear cached permissions for users holding this role so RBAC updates take effect immediately
    try {
      const pool = getPool();
      const usersRes = await pool
        .request()
        .input('roleId', sql.UniqueIdentifier, req.params.roleId)
        .query<{ id: string }>('SELECT id FROM users WHERE role_id = @roleId AND deleted_at IS NULL');
      const { getRedis } = await import('../config/redis');
      const redis = getRedis();
      await Promise.all(
        (usersRes.recordset || []).flatMap((u) => [
          authService.clearPermissionCache(u.id),
          redis.del(`permissions:${u.id}`).catch(() => {}),
        ])
      );
    } catch {
      // Non-fatal if cache clear fails
    }

    sendSuccess(res, null, 'Permissions updated successfully');
  } catch (err) {
    sendError(res, (err as Error).message, 500);
  }
});

// Get user permission overrides
router.get('/users/:userId/overrides', requirePermission('users', 'permissions', 'view'), async (req: Request, res: Response) => {
  try {
    const overrides = await roleRepository.getUserPermissionOverrides(req.params.userId);
    sendSuccess(res, overrides);
  } catch (err) {
    sendError(res, (err as Error).message, 500);
  }
});

// Set user permission override
const overrideSchema = z.object({
  permissionId: z.string().uuid(),
  granted: z.boolean(),
  reason: z.string().optional(),
});

router.post('/users/:userId/overrides', requirePermission('users', 'permissions', 'edit'), async (req: Request, res: Response) => {
  if (!req.user) { sendError(res, 'Not authenticated', 401); return; }
  const parsed = overrideSchema.safeParse(req.body);
  if (!parsed.success) {
    sendError(res, 'Validation failed', 400);
    return;
  }

  try {
    await roleRepository.setUserPermissionOverride(
      req.params.userId,
      parsed.data.permissionId,
      parsed.data.granted,
      req.user.userId,
      parsed.data.reason
    );
    // Clear the user's permission cache
    await authService.clearPermissionCache(req.params.userId);
    sendSuccess(res, null, 'Permission override applied');
  } catch (err) {
    sendError(res, (err as Error).message, 500);
  }
});

// Bulk update user permission overrides (granted: true/false sets override; null removes override -> inherit role default)
const bulkOverrideSchema = z.object({
  overrides: z.array(z.object({
    permissionId: z.string().uuid(),
    granted: z.boolean().nullable(),
  })),
});

router.put('/users/:userId/overrides/bulk', requirePermission('users', 'permissions', 'edit'), async (req: Request, res: Response) => {
  if (!req.user) { sendError(res, 'Not authenticated', 401); return; }
  const parsed = bulkOverrideSchema.safeParse(req.body);
  if (!parsed.success) {
    sendError(res, 'Validation failed', 400);
    return;
  }

  try {
    for (const item of parsed.data.overrides) {
      if (item.granted === null) {
        await roleRepository.removeUserPermissionOverride(req.params.userId, item.permissionId);
      } else {
        await roleRepository.setUserPermissionOverride(
          req.params.userId,
          item.permissionId,
          item.granted,
          req.user.userId,
          'Updated via Roles & Permissions Matrix'
        );
      }
    }
    await authService.clearPermissionCache(req.params.userId);
    sendSuccess(res, null, 'Agent permissions updated successfully');
  } catch (err) {
    sendError(res, (err as Error).message, 500);
  }
});

// Remove user permission override
router.delete('/users/:userId/overrides/:permissionId', requirePermission('users', 'permissions', 'edit'), async (req: Request, res: Response) => {
  try {
    await roleRepository.removeUserPermissionOverride(req.params.userId, req.params.permissionId);
    await authService.clearPermissionCache(req.params.userId);
    sendSuccess(res, null, 'Permission override removed');
  } catch (err) {
    sendError(res, (err as Error).message, 500);
  }
});

export default router;

