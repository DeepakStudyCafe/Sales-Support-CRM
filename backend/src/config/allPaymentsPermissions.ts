import { getPool } from './database';
import { logger } from '../utils/logger';

let allPaymentsPermReady = false;
let allPaymentsPermPromise: Promise<void> | null = null;

/**
 * Registers RBAC permission rows for `all-payments-logs` inside the existing
 * `permissions` and `role_permissions` tables only.
 * Never creates any payment tables, schemas, or local payment storage.
 */
export async function ensureAllPaymentsPermissions(force = false): Promise<void> {
  if (allPaymentsPermReady && !force) return;
  if (allPaymentsPermPromise && !force) return allPaymentsPermPromise;

  allPaymentsPermPromise = (async () => {
    try {
      const pool = getPool();

      await pool.request().query(`
        IF NOT EXISTS (SELECT 1 FROM permissions WHERE module = 'all-payments-logs' AND submodule = 'all' AND action = 'view')
          INSERT INTO permissions (id, module, submodule, action, description)
          VALUES (NEWID(), 'all-payments-logs', 'all', 'view', 'View live All Payments Logs and gateway list');

        IF NOT EXISTS (SELECT 1 FROM permissions WHERE module = 'all-payments-logs' AND submodule = 'all' AND action = 'summary')
          INSERT INTO permissions (id, module, submodule, action, description)
          VALUES (NEWID(), 'all-payments-logs', 'all', 'summary', 'View All Payments Logs financial KPI summary totals');

        IF NOT EXISTS (SELECT 1 FROM permissions WHERE module = 'all-payments-logs' AND submodule = 'all' AND action = 'export')
          INSERT INTO permissions (id, module, submodule, action, description)
          VALUES (NEWID(), 'all-payments-logs', 'all', 'export', 'Export All Payments Logs to Excel');

        IF NOT EXISTS (SELECT 1 FROM permissions WHERE module = 'all-payments-logs' AND submodule = 'all' AND action = 'sync')
          INSERT INTO permissions (id, module, submodule, action, description)
          VALUES (NEWID(), 'all-payments-logs', 'all', 'sync', 'Trigger live Razorpay payment sync via external API');

        -- Default grant for Super Admin and Admin roles only; unauthorized roles remain restricted unless granted in RBAC UI
        INSERT INTO role_permissions (role_id, permission_id, granted)
        SELECT r.id, p.id, 1
        FROM roles r
        CROSS JOIN permissions p
        WHERE r.name IN ('Super Admin', 'Admin')
          AND p.module = 'all-payments-logs'
          AND NOT EXISTS (
            SELECT 1 FROM role_permissions rp WHERE rp.role_id = r.id AND rp.permission_id = p.id
          );
      `);

      allPaymentsPermReady = true;
    } catch (err: any) {
      logger.warn('All Payments Logs permissions registration warning', { error: err?.message });
    } finally {
      allPaymentsPermPromise = null;
    }
  })();

  return allPaymentsPermPromise;
}
