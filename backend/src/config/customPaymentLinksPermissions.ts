import { getPool } from './database';
import { logger } from '../utils/logger';

let customLinksPermReady = false;
let customLinksPermPromise: Promise<void> | null = null;

/**
 * Registers RBAC permission rows for `custom-payment-links` inside the existing
 * `permissions` and `role_permissions` tables only.
 * Never creates any local payment link tables or local data storage.
 */
export async function ensureCustomPaymentLinksPermissions(force = false): Promise<void> {
  if (customLinksPermReady && !force) return;
  if (customLinksPermPromise && !force) return customLinksPermPromise;

  customLinksPermPromise = (async () => {
    try {
      const pool = getPool();

      await pool.request().query(`
        IF NOT EXISTS (SELECT 1 FROM permissions WHERE module = 'custom-payment-links' AND submodule = 'all' AND action = 'view')
          INSERT INTO permissions (id, module, submodule, action, description)
          VALUES (NEWID(), 'custom-payment-links', 'all', 'view', 'View custom payment links, customer attempts, and creator summary reports');

        IF NOT EXISTS (SELECT 1 FROM permissions WHERE module = 'custom-payment-links' AND submodule = 'all' AND action = 'create')
          INSERT INTO permissions (id, module, submodule, action, description)
          VALUES (NEWID(), 'custom-payment-links', 'all', 'create', 'Create new custom payment links');

        IF NOT EXISTS (SELECT 1 FROM permissions WHERE module = 'custom-payment-links' AND submodule = 'all' AND action = 'cancel')
          INSERT INTO permissions (id, module, submodule, action, description)
          VALUES (NEWID(), 'custom-payment-links', 'all', 'cancel', 'Cancel active custom payment links');

        IF NOT EXISTS (SELECT 1 FROM permissions WHERE module = 'custom-payment-links' AND submodule = 'all' AND action = 'export')
          INSERT INTO permissions (id, module, submodule, action, description)
          VALUES (NEWID(), 'custom-payment-links', 'all', 'export', 'Export custom payment link customer payment records');

        -- Default grant for Super Admin and Admin roles only; Sales & Support remain restricted unless granted in RBAC UI
        INSERT INTO role_permissions (role_id, permission_id, granted)
        SELECT r.id, p.id, 1
        FROM roles r
        CROSS JOIN permissions p
        WHERE r.name IN ('Super Admin', 'Admin')
          AND p.module = 'custom-payment-links'
          AND NOT EXISTS (
            SELECT 1 FROM role_permissions rp WHERE rp.role_id = r.id AND rp.permission_id = p.id
          );
      `);

      customLinksPermReady = true;
    } catch (err: any) {
      logger.warn('Custom Payment Links permissions registration warning', { error: err?.message });
    } finally {
      customLinksPermPromise = null;
    }
  })();

  return customLinksPermPromise;
}
