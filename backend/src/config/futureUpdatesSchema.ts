import { getPool } from './database';
import { logger } from '../utils/logger';

let futureUpdatesSchemaReady = false;
let futureUpdatesSchemaPromise: Promise<void> | null = null;

export async function ensureFutureUpdatesSchema(force = false): Promise<void> {
  if (futureUpdatesSchemaReady && !force) return;
  if (futureUpdatesSchemaPromise && !force) return futureUpdatesSchemaPromise;

  futureUpdatesSchemaPromise = (async () => {
    try {
      const pool = getPool();

      await pool.request().query(`
        IF OBJECT_ID('future_updates', 'U') IS NULL
        BEGIN
          CREATE TABLE future_updates (
            id UNIQUEIDENTIFIER PRIMARY KEY DEFAULT NEWID(),
            serial_no INT NOT NULL DEFAULT 1,
            tool_name NVARCHAR(1000) NOT NULL,
            status NVARCHAR(120) NOT NULL DEFAULT 'Pending',
            website NVARCHAR(255) NULL,
            assigned_to_name NVARCHAR(150) NULL,
            priority NVARCHAR(50) NULL,
            notes NVARCHAR(MAX) NULL,
            created_by UNIQUEIDENTIFIER NULL,
            updated_by UNIQUEIDENTIFIER NULL,
            created_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
            updated_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
            deleted_at DATETIME2 NULL
          );
          CREATE INDEX idx_future_updates_sno ON future_updates (serial_no ASC, created_at DESC);
          CREATE INDEX idx_future_updates_status ON future_updates (status) WHERE deleted_at IS NULL;
        END
      `);

      // Seed future_updates permissions and default role grants (delete stays Super Admin only)
      await pool.request().query(`
        IF NOT EXISTS (SELECT 1 FROM permissions WHERE module = 'future_updates' AND submodule = 'all' AND action = 'view')
          INSERT INTO permissions (id, module, submodule, action, description) VALUES (NEWID(), 'future_updates', 'all', 'view', 'View Future Updates records');
        IF NOT EXISTS (SELECT 1 FROM permissions WHERE module = 'future_updates' AND submodule = 'all' AND action = 'create')
          INSERT INTO permissions (id, module, submodule, action, description) VALUES (NEWID(), 'future_updates', 'all', 'create', 'Create and bulk upload Future Updates');
        IF NOT EXISTS (SELECT 1 FROM permissions WHERE module = 'future_updates' AND submodule = 'all' AND action = 'edit')
          INSERT INTO permissions (id, module, submodule, action, description) VALUES (NEWID(), 'future_updates', 'all', 'edit', 'Edit Future Updates records');
        IF NOT EXISTS (SELECT 1 FROM permissions WHERE module = 'future_updates' AND submodule = 'all' AND action = 'delete')
          INSERT INTO permissions (id, module, submodule, action, description) VALUES (NEWID(), 'future_updates', 'all', 'delete', 'Delete Future Updates records');

        INSERT INTO role_permissions (role_id, permission_id, granted)
        SELECT r.id, p.id, 1
        FROM roles r
        CROSS JOIN permissions p
        WHERE r.name = 'Super Admin'
          AND p.module = 'future_updates'
          AND NOT EXISTS (SELECT 1 FROM role_permissions rp WHERE rp.role_id = r.id AND rp.permission_id = p.id);

        INSERT INTO role_permissions (role_id, permission_id, granted)
        SELECT r.id, p.id, 1
        FROM roles r
        CROSS JOIN permissions p
        WHERE r.name IN ('Admin', 'Sales', 'Support')
          AND p.module = 'future_updates'
          AND p.action IN ('view', 'create', 'edit')
          AND NOT EXISTS (SELECT 1 FROM role_permissions rp WHERE rp.role_id = r.id AND rp.permission_id = p.id);
      `);

      futureUpdatesSchemaReady = true;
    } catch (err: any) {
      logger.warn('Future Updates schema initialization warning', { error: err?.message });
    } finally {
      futureUpdatesSchemaPromise = null;
    }
  })();

  return futureUpdatesSchemaPromise;
}
