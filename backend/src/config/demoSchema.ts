import { getPool } from './database';
import { logger } from '../utils/logger';

let demoSchemaReady = false;
let demoSchemaPromise: Promise<void> | null = null;

export async function ensureDemoSchema(force = false): Promise<void> {
  if (demoSchemaReady && !force) return;
  if (demoSchemaPromise && !force) return demoSchemaPromise;

  demoSchemaPromise = (async () => {
    try {
      const pool = getPool();

      await pool.request().query(`
        IF OBJECT_ID('demos', 'U') IS NULL
        BEGIN
          CREATE TABLE demos (
            id UNIQUEIDENTIFIER PRIMARY KEY DEFAULT NEWID(),
            demo_date_text NVARCHAR(150) NOT NULL,
            demo_date DATE NULL,
            demo_time_slot NVARCHAR(100) NULL,
            client_name NVARCHAR(200) NOT NULL,
            client_contact NVARCHAR(50) NOT NULL,
            technical_person NVARCHAR(150) NULL,
            status NVARCHAR(80) NOT NULL DEFAULT 'Demo Done',
            payment_received DECIMAL(14, 2) NULL,
            agent_name NVARCHAR(150) NULL,
            source NVARCHAR(150) NULL,
            notes NVARCHAR(MAX) NULL,
            created_by UNIQUEIDENTIFIER NULL,
            updated_by UNIQUEIDENTIFIER NULL,
            created_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
            updated_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
            deleted_at DATETIME2 NULL
          );
          CREATE INDEX idx_demos_date ON demos (demo_date DESC, created_at DESC);
          CREATE INDEX idx_demos_status ON demos (status) WHERE deleted_at IS NULL;
        END

        IF COL_LENGTH('demos', 'client_type') IS NULL
        BEGIN
          ALTER TABLE demos ADD client_type NVARCHAR(50) NULL;
        END

        IF OBJECT_ID('demo_notes', 'U') IS NULL
        BEGIN
          CREATE TABLE demo_notes (
            id UNIQUEIDENTIFIER PRIMARY KEY DEFAULT NEWID(),
            demo_id UNIQUEIDENTIFIER NOT NULL,
            note_text NVARCHAR(MAX) NOT NULL,
            created_by UNIQUEIDENTIFIER NULL,
            created_at DATETIME2 NOT NULL DEFAULT GETUTCDATE()
          );
          CREATE INDEX idx_demo_notes_demo_created ON demo_notes (demo_id, created_at ASC);
        END

        -- Ensure Event source exists & deactivate legacy Demo side source in lead_sources
        IF OBJECT_ID('lead_sources', 'U') IS NOT NULL
        BEGIN
          IF NOT EXISTS (SELECT 1 FROM lead_sources WHERE LOWER(LTRIM(RTRIM(name))) = 'event')
            INSERT INTO lead_sources (id, name, description, is_active) VALUES (NEWID(), 'Event', 'Event lead/demo source', 1);
          ELSE
            UPDATE lead_sources SET is_active = 1 WHERE LOWER(LTRIM(RTRIM(name))) = 'event' AND is_active = 0;

          UPDATE lead_sources SET is_active = 0 WHERE LOWER(LTRIM(RTRIM(name))) = 'demo side' AND is_active = 1;
        END
      `);

      // Ensure demos permissions exist and default grants are applied for Admin, Sales, Support
      await pool.request().query(`
        DECLARE @pView UNIQUEIDENTIFIER, @pCreate UNIQUEIDENTIFIER, @pEdit UNIQUEIDENTIFIER, @pDelete UNIQUEIDENTIFIER;

        IF NOT EXISTS (SELECT 1 FROM permissions WHERE module = 'demos' AND submodule = 'all' AND action = 'view')
          INSERT INTO permissions (id, module, submodule, action, description) VALUES (NEWID(), 'demos', 'all', 'view', 'View Demo Status records');
        IF NOT EXISTS (SELECT 1 FROM permissions WHERE module = 'demos' AND submodule = 'all' AND action = 'create')
          INSERT INTO permissions (id, module, submodule, action, description) VALUES (NEWID(), 'demos', 'all', 'create', 'Create and bulk upload Demo Status records');
        IF NOT EXISTS (SELECT 1 FROM permissions WHERE module = 'demos' AND submodule = 'all' AND action = 'edit')
          INSERT INTO permissions (id, module, submodule, action, description) VALUES (NEWID(), 'demos', 'all', 'edit', 'Edit Demo Status records');
        IF NOT EXISTS (SELECT 1 FROM permissions WHERE module = 'demos' AND submodule = 'all' AND action = 'delete')
          INSERT INTO permissions (id, module, submodule, action, description) VALUES (NEWID(), 'demos', 'all', 'delete', 'Delete Demo Status records');

        SELECT TOP 1 @pView = id FROM permissions WHERE module = 'demos' AND submodule = 'all' AND action = 'view';
        SELECT TOP 1 @pCreate = id FROM permissions WHERE module = 'demos' AND submodule = 'all' AND action = 'create';
        SELECT TOP 1 @pEdit = id FROM permissions WHERE module = 'demos' AND submodule = 'all' AND action = 'edit';
        SELECT TOP 1 @pDelete = id FROM permissions WHERE module = 'demos' AND submodule = 'all' AND action = 'delete';

        -- Super Admin gets all 4
        INSERT INTO role_permissions (role_id, permission_id, granted)
        SELECT r.id, p.id, 1
        FROM roles r
        CROSS JOIN permissions p
        WHERE r.name = 'Super Admin'
          AND p.module = 'demos'
          AND NOT EXISTS (SELECT 1 FROM role_permissions rp WHERE rp.role_id = r.id AND rp.permission_id = p.id);

        -- Admin, Sales, Support get view, create, edit by default (delete stays Super Admin only)
        INSERT INTO role_permissions (role_id, permission_id, granted)
        SELECT r.id, p.id, 1
        FROM roles r
        CROSS JOIN permissions p
        WHERE r.name IN ('Admin', 'Sales', 'Support')
          AND p.module = 'demos'
          AND p.action IN ('view', 'create', 'edit')
          AND NOT EXISTS (SELECT 1 FROM role_permissions rp WHERE rp.role_id = r.id AND rp.permission_id = p.id);
      `);

      demoSchemaReady = true;
    } catch (err: any) {
      logger.warn('Demo schema initialization warning', { error: err?.message });
    } finally {
      demoSchemaPromise = null;
    }
  })();

  return demoSchemaPromise;
}
