import { hashPassword, generateToken, encryptSecret, decryptSecret } from '../utils/crypto';
import { userRepository, CreateUserInput } from '../repositories/user.repository';
import { roleRepository } from '../repositories/role.repository';
import { ensureDefaultOrgStructure } from '../config/ivrSchema';
import { ensureCoreCrmPermissions } from '../config/corePermissions';
import { ensureAllPaymentsPermissions } from '../config/allPaymentsPermissions';
import { ensureExternalCrmPermissions } from '../config/externalCrmPermissions';
import { ensureDemoSchema } from '../config/demoSchema';
import { ensureFutureUpdatesSchema } from '../config/futureUpdatesSchema';
import { ensureTaskTrackerSchema } from '../config/taskTrackerSchema';
import { getPool, sql } from '../config/database';
import { authService } from './auth.service';
import { notificationService } from './notification.service';
import { auditService } from './audit.service';
import { logger } from '../utils/logger';
import { getPaginationParams } from '../utils/pagination';

export interface CreateUserDTO {
  email: string;
  phone?: string;
  first_name: string;
  last_name: string;
  roleName: 'Super Admin' | 'Admin' | 'Sales' | 'Support';
  team_id?: string | null;
  department_id?: string | null;
  ivr_agent_id?: string;
  ivr_extension?: string;
  password?: string; // If not provided, generates a temporary one
  createdBy: string;
  modules?: string[];
  permissionIds?: string[];
}

export class UserService {
  /**
   * Persist only user_permissions overrides that differ from the user's role defaults.
   * Supports exact permissionIds (preferred) or module-level fallback.
   */
  private async syncUserModuleOverrides(
    userId: string,
    roleId: string,
    opts: { modules?: string[]; permissionIds?: string[] },
    performedBy: string,
    roleName: string
  ): Promise<void> {
    const pool = getPool();
    await pool
      .request()
      .input('uid', sql.UniqueIdentifier, userId)
      .query('DELETE FROM user_permissions WHERE user_id = @uid');

    await Promise.all([
      ensureCoreCrmPermissions(),
      ensureAllPaymentsPermissions(),
      ensureExternalCrmPermissions(),
      ensureDemoSchema(),
      ensureFutureUpdatesSchema(),
      ensureTaskTrackerSchema(),
    ]).catch(() => {});

    const [allPerms, rolePerms] = await Promise.all([
      roleRepository.getAllPermissions(),
      roleRepository.getRolePermissions(roleId),
    ]);
    const roleGrantedSet = new Set(rolePerms.filter((rp) => Boolean(rp.granted)).map((rp) => rp.permission_id));

    if (Array.isArray(opts.permissionIds)) {
      const selectedPermSet = new Set(opts.permissionIds);
      for (const p of allPerms) {
        if (p.action === 'delete') continue; // Delete is permanently Super Admin only
        const roleGranted = roleGrantedSet.has(p.id);
        const wantsGranted = selectedPermSet.has(p.id);
        if (wantsGranted !== roleGranted) {
          await roleRepository.setUserPermissionOverride(
            userId,
            p.id,
            wantsGranted,
            performedBy,
            `Custom access configured for ${roleName}`
          );
        }
      }
    } else if (Array.isArray(opts.modules)) {
      const modulesSet = new Set(opts.modules);
      for (const p of allPerms) {
        if (p.action === 'delete') continue; // Delete is permanently Super Admin only
        const roleGranted = roleGrantedSet.has(p.id);
        const wantsGranted = modulesSet.has(p.module);
        if (wantsGranted !== roleGranted) {
          await roleRepository.setUserPermissionOverride(
            userId,
            p.id,
            wantsGranted,
            performedBy,
            `Custom access configured for ${roleName}`
          );
        }
      }
    }
    await authService.clearPermissionCache(userId);
  }

  async createUser(input: CreateUserDTO): Promise<{ user: Omit<CreateUserInput, 'password_hash'>; temporaryPassword?: string }> {
    await ensureDefaultOrgStructure().catch(() => {});
    // Check email uniqueness
    const existing = await userRepository.findByEmail(input.email);
    if (existing) {
      throw new Error(`A user with email ${input.email} already exists`);
    }

    // Check phone and IVR mapping uniqueness to avoid duplicate accounts/mappings
    if (input.phone || input.ivr_agent_id || input.ivr_extension) {
      const { getPool, sql } = await import('../config/database');
      const pool = getPool();
      if (input.phone) {
        const dupPhone = await pool.request()
          .input('phone', sql.NVarChar, input.phone.trim())
          .query('SELECT TOP 1 id FROM users WHERE phone = @phone AND deleted_at IS NULL');
        if (dupPhone.recordset[0]) {
          throw new Error(`A user with phone ${input.phone} already exists`);
        }
      }
      if (input.ivr_agent_id) {
        const dupAgent = await pool.request()
          .input('aid', sql.NVarChar, input.ivr_agent_id.trim())
          .query('SELECT TOP 1 id FROM users WHERE ivr_agent_id = @aid AND deleted_at IS NULL');
        if (dupAgent.recordset[0]) {
          throw new Error(`IVR Agent ID ${input.ivr_agent_id} is already mapped to another user`);
        }
      }
      if (input.ivr_extension) {
        const dupExt = await pool.request()
          .input('ext', sql.NVarChar, input.ivr_extension.trim())
          .query('SELECT TOP 1 id FROM users WHERE ivr_extension = @ext AND deleted_at IS NULL');
        if (dupExt.recordset[0]) {
          throw new Error(`IVR Extension ${input.ivr_extension} is already mapped to another user`);
        }
      }
    }

    // Find role
    const role = await roleRepository.findByName(input.roleName);
    if (!role) throw new Error(`Role '${input.roleName}' not found`);

    // Generate or hash password + store encrypted copy for authorized Admin visibility
    const temporaryPassword = input.password ?? `Temp@${generateToken(8)}`;
    const password_hash = await hashPassword(temporaryPassword);
    const password_encrypted = encryptSecret(temporaryPassword);

    const userInput: CreateUserInput = {
      email: input.email.toLowerCase().trim(),
      phone: input.phone,
      password_hash,
      password_encrypted,
      first_name: input.first_name,
      last_name: input.last_name,
      role_id: role.id,
      team_id: input.team_id ?? null,
      department_id: input.department_id ?? null,
      ivr_agent_id: input.ivr_agent_id,
      ivr_extension: input.ivr_extension,
      created_by: input.createdBy,
    };

    const user = await userRepository.createUser(userInput);

    // Apply diff-only overrides when explicit permissionIds or modules are provided
    if ((input.permissionIds || input.modules) && input.roleName !== 'Super Admin') {
      try {
        await this.syncUserModuleOverrides(
          user.id,
          role.id,
          { permissionIds: input.permissionIds, modules: input.modules },
          input.createdBy,
          input.roleName
        );
      } catch (permErr: any) {
        logger.warn('Failed to set initial user module permissions', { userId: user.id, error: permErr.message });
      }
    }

    await auditService.log({
      userId: input.createdBy,
      action: 'CREATE_USER',
      entityType: 'user',
      entityId: user.id,
      newValues: { email: user.email, role: input.roleName },
    });

    logger.info('User created with configured permissions', { userId: user.id, email: user.email, role: input.roleName });

    return {
      user: { ...userInput },
      temporaryPassword: input.password ? undefined : temporaryPassword,
    };
  }

  async updateUser(id: string, input: Partial<Omit<CreateUserDTO, 'email' | 'createdBy'>>, performedBy: string) {
    await ensureDefaultOrgStructure().catch(() => {});
    const existing = await userRepository.findByIdWithRole(id);
    if (!existing) throw new Error('User not found');

    let roleId: string | undefined;
    if (input.roleName) {
      const role = await roleRepository.findByName(input.roleName);
      if (!role) throw new Error(`Role '${input.roleName}' not found`);
      roleId = role.id;
    }

    const updateFields: Parameters<typeof userRepository.updateUser>[1] = {
      phone: input.phone,
      first_name: input.first_name,
      last_name: input.last_name,
      role_id: roleId,
      team_id: input.team_id,
      department_id: input.department_id,
      ivr_agent_id: input.ivr_agent_id,
      ivr_extension: input.ivr_extension,
    };

    if (input.password && input.password.trim().length > 0) {
      const cleanPwd = input.password.trim();
      updateFields.password_hash = await hashPassword(cleanPwd);
      updateFields.password_encrypted = encryptSecret(cleanPwd);
    }

    const updated = await userRepository.updateUser(id, updateFields);

    if (updateFields.password_hash) {
      await userRepository.deleteAllUserSessions(id);
    }

    const targetRoleId = roleId || existing.role_id;
    const targetRoleName = input.roleName || existing.role_name || 'Sales';

    if ((input.permissionIds || input.modules) && targetRoleName !== 'Super Admin') {
      await this.syncUserModuleOverrides(
        id,
        targetRoleId,
        { permissionIds: input.permissionIds, modules: input.modules },
        performedBy,
        targetRoleName
      ).catch((e) => {
        logger.warn('Failed to sync user permission overrides on update', { userId: id, error: (e as Error).message });
      });
    } else if (roleId && roleId !== existing.role_id) {
      await authService.clearPermissionCache(id);
    }

    await auditService.log({
      userId: performedBy,
      action: 'UPDATE_USER',
      entityType: 'user',
      entityId: id,
      oldValues: { role_id: existing.role_id },
      newValues: { role_id: roleId },
    });

    return updated;
  }

  async activateUser(id: string, performedBy: string) {
    const user = await userRepository.updateUser(id, { is_active: true });
    if (!user) throw new Error('User not found');
    await auditService.log({ userId: performedBy, action: 'ACTIVATE_USER', entityType: 'user', entityId: id });
    return user;
  }

  async deactivateUser(id: string, performedBy: string) {
    const user = await userRepository.updateUser(id, { is_active: false });
    if (!user) throw new Error('User not found');
    // Invalidate all sessions
    await userRepository.deleteAllUserSessions(id);
    await authService.clearPermissionCache(id);
    await auditService.log({ userId: performedBy, action: 'DEACTIVATE_USER', entityType: 'user', entityId: id });
    return user;
  }

  async resetUserPassword(id: string, performedBy: string): Promise<string> {
    const user = await userRepository.findByIdWithRole(id);
    if (!user) throw new Error('User not found');

    const tempPassword = `Reset@${generateToken(8)}`;
    const hash = await hashPassword(tempPassword);
    await userRepository.updateUser(id, {
      password_hash: hash,
      password_encrypted: encryptSecret(tempPassword),
    });
    await userRepository.deleteAllUserSessions(id);
    await authService.clearPermissionCache(id);

    await auditService.log({
      userId: performedBy,
      action: 'RESET_USER_PASSWORD',
      entityType: 'user',
      entityId: id,
    });

    logger.info('User password reset', { targetUserId: id, performedBy });
    return tempPassword;
  }

  async listUsers(options: {
    page: number;
    limit: number;
    search?: string;
    roleId?: string;
    isActive?: boolean;
    teamId?: string;
    departmentId?: string;
    viewerRoleName?: string;
    includePassword?: boolean;
  }) {
    await ensureDefaultOrgStructure().catch(() => {});
    const res = await userRepository.findAll(options);
    const canSeePasswords =
      Boolean(options.includePassword) &&
      (options.viewerRoleName === 'Super Admin' || options.viewerRoleName === 'Admin');

    const sanitized = res.data.map((u) => {
      const { password_hash, password_encrypted, ...safe } = u;
      const allowRowPwd =
        canSeePasswords &&
        !(u.role_name === 'Super Admin' && options.viewerRoleName !== 'Super Admin');
      return {
        ...safe,
        visible_password: allowRowPwd ? decryptSecret(password_encrypted) : null,
      };
    });
    return { data: sanitized, total: res.total };
  }

  async getUserById(id: string, viewerRoleName?: string) {
    await ensureDefaultOrgStructure().catch(() => {});
    const user = await userRepository.findByIdWithRole(id);
    if (!user) throw new Error('User not found');
    const perms = await userRepository.getUserPermissions(id);
    const grantedPerms = perms.filter((p) => Boolean(p.granted));
    const modules = Array.from(new Set(grantedPerms.map((p) => p.module)));
    const permissionIds = Array.from(new Set(grantedPerms.map((p) => p.permission_id)));

    const canSeePassword =
      (viewerRoleName === 'Super Admin' || viewerRoleName === 'Admin') &&
      !(user.role_name === 'Super Admin' && viewerRoleName !== 'Super Admin');

    const { password_hash, password_encrypted, ...safeUser } = user;
    return {
      ...safeUser,
      modules,
      permissionIds,
      visible_password: canSeePassword ? decryptSecret(password_encrypted) : null,
    };
  }

  async deleteUser(id: string, performedBy: string): Promise<void> {
    const user = await userRepository.findByIdWithRole(id);
    if (!user) throw new Error('User not found');
    await userRepository.softDelete(id);
    await userRepository.deleteAllUserSessions(id);
    await authService.clearPermissionCache(id);
    await auditService.log({
      userId: performedBy,
      action: 'DELETE_USER',
      entityType: 'user',
      entityId: id,
      oldValues: { email: user.email, role: user.role_name },
    });
    logger.info('User soft deleted', { userId: id, performedBy });
  }
}

export const userService = new UserService();

