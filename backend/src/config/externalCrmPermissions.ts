import { getPool } from './database';
import { logger } from '../utils/logger';

let externalPermsReady = false;
let externalPermsPromise: Promise<void> | null = null;

/**
 * Registers RBAC permission rows for AutomationCafe External CRM modules:
 * - external-devices
 * - external-users
 * - tally-enquire
 * - partner-enquire
 *
 * Strictly zero local DB tables or schemas are created for module data.
 */
export async function ensureExternalCrmPermissions(force = false): Promise<void> {
  if (externalPermsReady && !force) return;
  if (externalPermsPromise && !force) return externalPermsPromise;

  externalPermsPromise = (async () => {
    try {
      const pool = getPool();

      await pool.request().query(`
        -- 1. Device Management (external-devices)
        IF NOT EXISTS (SELECT 1 FROM permissions WHERE module = 'external-devices' AND submodule = 'all' AND action = 'view')
          INSERT INTO permissions (id, module, submodule, action, description)
          VALUES (NEWID(), 'external-devices', 'all', 'view', 'View external devices, stats, and version breakdown');
        IF NOT EXISTS (SELECT 1 FROM permissions WHERE module = 'external-devices' AND submodule = 'all' AND action = 'edit')
          INSERT INTO permissions (id, module, submodule, action, description)
          VALUES (NEWID(), 'external-devices', 'all', 'edit', 'Change device role (Server / Client / Remote)');
        IF NOT EXISTS (SELECT 1 FROM permissions WHERE module = 'external-devices' AND submodule = 'all' AND action = 'export')
          INSERT INTO permissions (id, module, submodule, action, description)
          VALUES (NEWID(), 'external-devices', 'all', 'export', 'Export registered devices to Excel');
        IF NOT EXISTS (SELECT 1 FROM permissions WHERE module = 'external-devices' AND submodule = 'all' AND action = 'delete')
          INSERT INTO permissions (id, module, submodule, action, description)
          VALUES (NEWID(), 'external-devices', 'all', 'delete', 'Unlink/delete registered devices (Super Admin only)');

        -- 2. User Management (external-users)
        IF NOT EXISTS (SELECT 1 FROM permissions WHERE module = 'external-users' AND submodule = 'all' AND action = 'view')
          INSERT INTO permissions (id, module, submodule, action, description)
          VALUES (NEWID(), 'external-users', 'all', 'view', 'View AutomationCafe users, devices, and telemetry');
        IF NOT EXISTS (SELECT 1 FROM permissions WHERE module = 'external-users' AND submodule = 'all' AND action = 'create')
          INSERT INTO permissions (id, module, submodule, action, description)
          VALUES (NEWID(), 'external-users', 'all', 'create', 'Create new AutomationCafe users');
        IF NOT EXISTS (SELECT 1 FROM permissions WHERE module = 'external-users' AND submodule = 'all' AND action = 'edit')
          INSERT INTO permissions (id, module, submodule, action, description)
          VALUES (NEWID(), 'external-users', 'all', 'edit', 'Edit AutomationCafe user profiles, status, and device roles');
        IF NOT EXISTS (SELECT 1 FROM permissions WHERE module = 'external-users' AND submodule = 'all' AND action = 'membership')
          INSERT INTO permissions (id, module, submodule, action, description)
          VALUES (NEWID(), 'external-users', 'all', 'membership', 'Grant membership, toggle premium, and extend trials/quotas');
        IF NOT EXISTS (SELECT 1 FROM permissions WHERE module = 'external-users' AND submodule = 'all' AND action = 'export')
          INSERT INTO permissions (id, module, submodule, action, description)
          VALUES (NEWID(), 'external-users', 'all', 'export', 'Export AutomationCafe users to Excel');
        IF NOT EXISTS (SELECT 1 FROM permissions WHERE module = 'external-users' AND submodule = 'all' AND action = 'delete')
          INSERT INTO permissions (id, module, submodule, action, description)
          VALUES (NEWID(), 'external-users', 'all', 'delete', 'Unlink devices from AutomationCafe user (Super Admin only)');

        -- 3. Tally Enquire (tally-enquire)
        IF NOT EXISTS (SELECT 1 FROM permissions WHERE module = 'tally-enquire' AND submodule = 'all' AND action = 'view')
          INSERT INTO permissions (id, module, submodule, action, description)
          VALUES (NEWID(), 'tally-enquire', 'all', 'view', 'View Tally Partner inquiries');
        IF NOT EXISTS (SELECT 1 FROM permissions WHERE module = 'tally-enquire' AND submodule = 'all' AND action = 'edit')
          INSERT INTO permissions (id, module, submodule, action, description)
          VALUES (NEWID(), 'tally-enquire', 'all', 'edit', 'Update Tally inquiry contacted status and response notes');
        IF NOT EXISTS (SELECT 1 FROM permissions WHERE module = 'tally-enquire' AND submodule = 'all' AND action = 'delete')
          INSERT INTO permissions (id, module, submodule, action, description)
          VALUES (NEWID(), 'tally-enquire', 'all', 'delete', 'Delete Tally Partner inquiries (Super Admin only)');

        -- 4. Partner Enquire (partner-enquire)
        IF NOT EXISTS (SELECT 1 FROM permissions WHERE module = 'partner-enquire' AND submodule = 'all' AND action = 'view')
          INSERT INTO permissions (id, module, submodule, action, description)
          VALUES (NEWID(), 'partner-enquire', 'all', 'view', 'View Partner inquiries');
        IF NOT EXISTS (SELECT 1 FROM permissions WHERE module = 'partner-enquire' AND submodule = 'all' AND action = 'edit')
          INSERT INTO permissions (id, module, submodule, action, description)
          VALUES (NEWID(), 'partner-enquire', 'all', 'edit', 'Toggle Partner inquiry contacted/pending status');

        -- Grant full access on these 4 modules to Super Admin
        INSERT INTO role_permissions (role_id, permission_id, granted)
        SELECT r.id, p.id, 1
        FROM roles r
        CROSS JOIN permissions p
        WHERE r.name = 'Super Admin'
          AND p.module IN ('external-devices', 'external-users', 'tally-enquire', 'partner-enquire')
          AND NOT EXISTS (
            SELECT 1 FROM role_permissions rp WHERE rp.role_id = r.id AND rp.permission_id = p.id
          );

        -- Grant non-delete actions to Admin by default; Sales & Support remain unauthorized unless granted in RBAC UI
        INSERT INTO role_permissions (role_id, permission_id, granted)
        SELECT r.id, p.id, 1
        FROM roles r
        CROSS JOIN permissions p
        WHERE r.name = 'Admin'
          AND p.module IN ('external-devices', 'external-users', 'tally-enquire', 'partner-enquire')
          AND p.action <> 'delete'
          AND NOT EXISTS (
            SELECT 1 FROM role_permissions rp WHERE rp.role_id = r.id AND rp.permission_id = p.id
          );
      `);

      externalPermsReady = true;
    } catch (err: any) {
      logger.warn('External CRM permissions registration warning', { error: err?.message });
    } finally {
      externalPermsPromise = null;
    }
  })();

  return externalPermsPromise;
}
