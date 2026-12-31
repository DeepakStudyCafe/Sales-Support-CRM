import { getPool } from './database';
import { logger } from '../utils/logger';

let corePermsReady = false;
let corePermsPromise: Promise<void> | null = null;

/**
 * Idempotently guarantees that all core CRM sidebar module permissions (including `notifications`)
 * exist in `permissions` so the Module Access Permissions selector never omits any dashboard module.
 */
export async function ensureCoreCrmPermissions(force = false): Promise<void> {
  if (corePermsReady && !force) return;
  if (corePermsPromise && !force) return corePermsPromise;

  corePermsPromise = (async () => {
    try {
      const pool = getPool();

      await pool.request().query(`
        INSERT INTO permissions (id, module, submodule, action, description)
        SELECT NEWID(), src.module, src.submodule, src.action, src.description
        FROM (VALUES
          ('dashboard', 'overview', 'view', 'View overview dashboard'),
          ('dashboard', 'sales', 'view', 'View sales dashboard'),
          ('dashboard', 'calling', 'view', 'View calling dashboard'),
          ('dashboard', 'support', 'view', 'View support dashboard'),

          ('users', 'all', 'view', 'View all agents'),
          ('users', 'all', 'create', 'Create agents'),
          ('users', 'all', 'edit', 'Edit agents'),
          ('users', 'all', 'delete', 'Delete agents'),
          ('users', 'teams', 'view', 'View teams and departments'),
          ('users', 'teams', 'create', 'Create teams and departments'),
          ('users', 'teams', 'edit', 'Edit teams and departments'),
          ('users', 'teams', 'delete', 'Delete teams and departments'),
          ('users', 'permissions', 'view', 'View permissions'),
          ('users', 'permissions', 'edit', 'Edit permissions'),
          ('users', 'activity', 'view', 'View user login activity'),

          ('leads', 'all', 'view', 'View all leads'),
          ('leads', 'all', 'create', 'Create leads'),
          ('leads', 'all', 'edit', 'Edit leads'),
          ('leads', 'all', 'delete', 'Delete leads'),
          ('leads', 'all', 'export', 'Export leads'),
          ('leads', 'assignment', 'assign', 'Assign leads'),
          ('leads', 'pipeline', 'view', 'View lead pipeline'),
          ('leads', 'sources', 'manage', 'Manage lead sources'),
          ('leads', 'import', 'create', 'Import leads from CSV/Excel'),

          ('customers', 'all', 'view', 'View all customers'),
          ('customers', 'all', 'create', 'Create customers'),
          ('customers', 'all', 'edit', 'Edit customers'),
          ('customers', 'all', 'delete', 'Delete customers'),
          ('customers', 'all', 'export', 'Export customers'),

          ('opportunities', 'all', 'view', 'View opportunities'),
          ('opportunities', 'all', 'create', 'Create opportunities'),
          ('opportunities', 'all', 'edit', 'Edit opportunities'),
          ('opportunities', 'all', 'delete', 'Delete opportunities'),

          ('quotations', 'all', 'view', 'View quotations'),
          ('quotations', 'all', 'create', 'Create quotations'),
          ('quotations', 'all', 'edit', 'Edit quotations'),
          ('quotations', 'all', 'approve', 'Approve quotations'),

          ('calling', 'click-to-call', 'create', 'Make click-to-call'),
          ('calling', 'history', 'view', 'View call history'),
          ('calling', 'recordings', 'view', 'View call recordings'),
          ('calling', 'campaigns', 'view', 'View campaigns'),
          ('calling', 'campaigns', 'create', 'Create campaigns'),
          ('calling', 'campaigns', 'edit', 'Edit campaigns'),
          ('calling', 'campaigns', 'delete', 'Delete campaigns'),
          ('calling', 'ivr-settings', 'view', 'View IVR settings'),
          ('calling', 'ivr-settings', 'edit', 'Edit IVR settings'),
          ('calling', 'agents', 'manage', 'Manage IVR agents'),

          ('followups', 'all', 'view', 'View follow-ups'),
          ('followups', 'all', 'create', 'Create follow-ups'),
          ('followups', 'all', 'edit', 'Edit follow-ups'),
          ('followups', 'all', 'delete', 'Delete follow-ups'),

          ('task-tracker', 'all', 'view', 'View Task Tracker tasks'),
          ('task-tracker', 'all', 'create', 'Create internal tasks'),
          ('task-tracker', 'all', 'edit', 'Update internal tasks & status'),
          ('task-tracker', 'all', 'delete', 'Delete internal tasks'),

          ('tickets', 'all', 'view', 'View all tickets'),
          ('tickets', 'all', 'create', 'Create tickets'),
          ('tickets', 'all', 'edit', 'Edit tickets'),
          ('tickets', 'all', 'delete', 'Delete tickets'),
          ('tickets', 'all', 'assign', 'Assign tickets'),
          ('tickets', 'categories', 'manage', 'Manage ticket categories'),
          ('tickets', 'sla', 'manage', 'Manage SLA configurations'),
          ('tickets', 'escalations', 'view', 'View escalations'),

          ('notifications', 'all', 'view', 'View notifications and alerts'),
          ('notifications', 'all', 'edit', 'Manage notification preferences'),

          ('automation', 'workflows', 'view', 'View automation workflows'),
          ('automation', 'workflows', 'create', 'Create automation workflows'),
          ('automation', 'workflows', 'edit', 'Edit automation workflows'),
          ('automation', 'workflows', 'delete', 'Delete automation workflows'),

          ('reports', 'leads', 'view', 'View lead reports'),
          ('reports', 'leads', 'export', 'Export lead reports'),
          ('reports', 'sales', 'view', 'View sales reports'),
          ('reports', 'sales', 'export', 'Export sales reports'),
          ('reports', 'calling', 'view', 'View calling reports'),
          ('reports', 'support', 'view', 'View support reports'),
          ('reports', 'performance', 'view', 'View performance reports'),

          ('audit', 'all', 'view', 'View audit logs and activity history'),

          ('settings', 'general', 'view', 'View general settings'),
          ('settings', 'general', 'edit', 'Edit general settings'),
          ('settings', 'company', 'edit', 'Edit company settings'),
          ('settings', 'calling', 'edit', 'Edit calling settings')
        ) AS src(module, submodule, action, description)
        WHERE NOT EXISTS (
          SELECT 1 FROM permissions p
          WHERE p.module = src.module
            AND ISNULL(p.submodule, '') = src.submodule
            AND p.action = src.action
        );

        -- Ensure Super Admin & Admin retain role grants on missing core permissions (never touches existing custom grants)
        INSERT INTO role_permissions (role_id, permission_id, granted)
        SELECT r.id, p.id, 1
        FROM roles r
        CROSS JOIN permissions p
        WHERE r.name = 'Super Admin'
          AND NOT EXISTS (
            SELECT 1 FROM role_permissions rp WHERE rp.role_id = r.id AND rp.permission_id = p.id
          );

        INSERT INTO role_permissions (role_id, permission_id, granted)
        SELECT r.id, p.id, 1
        FROM roles r
        CROSS JOIN permissions p
        WHERE r.name = 'Admin'
          AND p.action <> 'delete'
          AND NOT EXISTS (
            SELECT 1 FROM role_permissions rp WHERE rp.role_id = r.id AND rp.permission_id = p.id
          );

        -- Ensure newly added notifications permission defaults to granted for Sales & Support only if unset
        INSERT INTO role_permissions (role_id, permission_id, granted)
        SELECT r.id, p.id, 1
        FROM roles r
        CROSS JOIN permissions p
        WHERE r.name IN ('Sales', 'Support')
          AND p.module = 'notifications'
          AND NOT EXISTS (
            SELECT 1 FROM role_permissions rp WHERE rp.role_id = r.id AND rp.permission_id = p.id
          );
      `);

      corePermsReady = true;
    } catch (err: any) {
      logger.warn('Core CRM permissions registration warning', { error: err?.message });
    } finally {
      corePermsPromise = null;
    }
  })();

  return corePermsPromise;
}
