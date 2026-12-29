import { getPool } from './database';
import { logger } from '../utils/logger';

let taskTrackerSchemaReady = false;
let taskTrackerSchemaPromise: Promise<void> | null = null;

/**
 * Idempotently creates the standalone `crm_tasks` table (completely isolated from Sales leads & follow_ups)
 * and registers `task-tracker` RBAC permissions for all default roles.
 */
export async function ensureTaskTrackerSchema(force = false): Promise<void> {
  if (taskTrackerSchemaReady && !force) return;
  if (taskTrackerSchemaPromise && !force) return taskTrackerSchemaPromise;

  taskTrackerSchemaPromise = (async () => {
    try {
      const pool = getPool();

      await pool.request().query(`
        IF OBJECT_ID('crm_tasks', 'U') IS NULL
        BEGIN
          CREATE TABLE crm_tasks (
            id UNIQUEIDENTIFIER PRIMARY KEY DEFAULT NEWID(),
            title NVARCHAR(255) NOT NULL,
            description NVARCHAR(MAX) NULL,
            category NVARCHAR(100) NOT NULL DEFAULT 'General',
            priority NVARCHAR(40) NOT NULL DEFAULT 'Medium',
            status NVARCHAR(50) NOT NULL DEFAULT 'Pending',
            due_at DATETIME2 NOT NULL,
            assigned_to UNIQUEIDENTIFIER NOT NULL,
            created_by UNIQUEIDENTIFIER NULL,
            completed_at DATETIME2 NULL,
            completed_by UNIQUEIDENTIFIER NULL,
            remarks NVARCHAR(MAX) NULL,
            created_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
            updated_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
            deleted_at DATETIME2 NULL
          );
          CREATE INDEX idx_crm_tasks_status_due ON crm_tasks (status, due_at) WHERE deleted_at IS NULL;
          CREATE INDEX idx_crm_tasks_assigned ON crm_tasks (assigned_to, status) WHERE deleted_at IS NULL;
        END
      `);

      await pool.request().query(`
        IF NOT EXISTS (SELECT 1 FROM permissions WHERE module = 'task-tracker' AND submodule = 'all' AND action = 'view')
          INSERT INTO permissions (id, module, submodule, action, description) VALUES (NEWID(), 'task-tracker', 'all', 'view', 'View Task Tracker tasks');
        IF NOT EXISTS (SELECT 1 FROM permissions WHERE module = 'task-tracker' AND submodule = 'all' AND action = 'create')
          INSERT INTO permissions (id, module, submodule, action, description) VALUES (NEWID(), 'task-tracker', 'all', 'create', 'Create internal tasks');
        IF NOT EXISTS (SELECT 1 FROM permissions WHERE module = 'task-tracker' AND submodule = 'all' AND action = 'edit')
          INSERT INTO permissions (id, module, submodule, action, description) VALUES (NEWID(), 'task-tracker', 'all', 'edit', 'Update internal tasks & status');
        IF NOT EXISTS (SELECT 1 FROM permissions WHERE module = 'task-tracker' AND submodule = 'all' AND action = 'delete')
          INSERT INTO permissions (id, module, submodule, action, description) VALUES (NEWID(), 'task-tracker', 'all', 'delete', 'Delete internal tasks');

        INSERT INTO role_permissions (role_id, permission_id, granted)
        SELECT r.id, p.id, 1
        FROM roles r
        CROSS JOIN permissions p
        WHERE r.name = 'Super Admin'
          AND p.module = 'task-tracker'
          AND NOT EXISTS (SELECT 1 FROM role_permissions rp WHERE rp.role_id = r.id AND rp.permission_id = p.id);

        INSERT INTO role_permissions (role_id, permission_id, granted)
        SELECT r.id, p.id, 1
        FROM roles r
        CROSS JOIN permissions p
        WHERE r.name = 'Admin'
          AND p.module = 'task-tracker'
          AND p.action IN ('view', 'create', 'edit', 'delete')
          AND NOT EXISTS (SELECT 1 FROM role_permissions rp WHERE rp.role_id = r.id AND rp.permission_id = p.id);

        INSERT INTO role_permissions (role_id, permission_id, granted)
        SELECT r.id, p.id, 1
        FROM roles r
        CROSS JOIN permissions p
        WHERE r.name IN ('Sales', 'Support')
          AND p.module = 'task-tracker'
          AND p.action IN ('view', 'create', 'edit')
          AND NOT EXISTS (SELECT 1 FROM role_permissions rp WHERE rp.role_id = r.id AND rp.permission_id = p.id);
      `);

      taskTrackerSchemaReady = true;
    } catch (err: any) {
      logger.warn('Task Tracker schema initialization warning', { error: err?.message });
    } finally {
      taskTrackerSchemaPromise = null;
    }
  })();

  return taskTrackerSchemaPromise;
}
