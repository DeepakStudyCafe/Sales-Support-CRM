import { hashPassword, generateToken } from '../utils/crypto';
import { userRepository, CreateUserInput } from '../repositories/user.repository';
import { roleRepository } from '../repositories/role.repository';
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
  team_id?: string;
  department_id?: string;
  ivr_agent_id?: string;
  ivr_extension?: string;
  password?: string; // If not provided, generates a temporary one
  createdBy: string;
  modules?: string[];
}

export class UserService {
  async createUser(input: CreateUserDTO): Promise<{ user: Omit<CreateUserInput, 'password_hash'>; temporaryPassword?: string }> {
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

    // Generate or hash password
    const temporaryPassword = input.password ?? `Temp@${generateToken(8)}`;
    const password_hash = await hashPassword(temporaryPassword);

    const userInput: CreateUserInput = {
      email: input.email.toLowerCase().trim(),
      phone: input.phone,
      password_hash,
      first_name: input.first_name,
      last_name: input.last_name,
      role_id: role.id,
      team_id: input.team_id,
      department_id: input.department_id,
      ivr_agent_id: input.ivr_agent_id,
      ivr_extension: input.ivr_extension,
      created_by: input.createdBy,
    };

    const user = await userRepository.createUser(userInput);

    // Apply explicit module overrides only when requested (otherwise use exact role_permissions from CRM RBAC)
    if (input.modules && input.modules.length > 0 && input.roleName !== 'Super Admin') {
      try {
        const allPerms = await roleRepository.getAllPermissions();
        for (const p of allPerms) {
          // STRICT RULE: Non-superadmin users can NEVER delete data
          const isGranted = input.modules.includes(p.module) && p.action !== 'delete';
          await roleRepository.setUserPermissionOverride(
            user.id,
            p.id,
            isGranted,
            input.createdBy,
            `Configured for ${input.roleName} role`
          );
        }
        await authService.clearPermissionCache(user.id);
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
    const existing = await userRepository.findByIdWithRole(id);
    if (!existing) throw new Error('User not found');

    let roleId: string | undefined;
    if (input.roleName) {
      const role = await roleRepository.findByName(input.roleName);
      if (!role) throw new Error(`Role '${input.roleName}' not found`);
      roleId = role.id;
    }

    const updated = await userRepository.updateUser(id, {
      phone: input.phone,
      first_name: input.first_name,
      last_name: input.last_name,
      role_id: roleId,
      team_id: input.team_id,
      department_id: input.department_id,
      ivr_agent_id: input.ivr_agent_id,
      ivr_extension: input.ivr_extension,
    });

    // Clear permission cache if role changed
    if (roleId && roleId !== existing.role_id) {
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
    await userRepository.updateUser(id, { password_hash: hash });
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
  }) {
    return userRepository.findAll(options);
  }

  async getUserById(id: string) {
    const user = await userRepository.findByIdWithRole(id);
    if (!user) throw new Error('User not found');
    // Don't return password hash
    const { password_hash, ...safeUser } = user;
    return safeUser;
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

