import { getPool } from './database';
import { logger } from '../utils/logger';

let initialized = false;

/**
 * Ensures all IVR enhancement columns and tables exist idempotently.
 */
export async function ensureIvrSchema(): Promise<void> {
  if (initialized) return;

  try {
    const pool = getPool();

    const ddlStatements = [
      // Lead batch column compatibility
      `IF COL_LENGTH('leads', 'batch_name') IS NULL ALTER TABLE leads ADD batch_name NVARCHAR(255) NULL;`,
      // Additive columns on calls table
      `IF COL_LENGTH('calls', 'did_number') IS NULL ALTER TABLE calls ADD did_number NVARCHAR(30);`,
      `IF COL_LENGTH('calls', 'call_type') IS NULL ALTER TABLE calls ADD call_type NVARCHAR(50);`,
      `IF COL_LENGTH('calls', 'ivr_duration') IS NULL ALTER TABLE calls ADD ivr_duration INT DEFAULT 0;`,
      `IF COL_LENGTH('calls', 'ring_duration') IS NULL ALTER TABLE calls ADD ring_duration INT DEFAULT 0;`,
      `IF COL_LENGTH('calls', 'total_duration') IS NULL ALTER TABLE calls ADD total_duration INT DEFAULT 0;`,
      `IF COL_LENGTH('calls', 'wait_duration') IS NULL ALTER TABLE calls ADD wait_duration INT DEFAULT 0;`,
      `IF COL_LENGTH('calls', 'disconnected_by') IS NULL ALTER TABLE calls ADD disconnected_by NVARCHAR(30);`,
      `IF COL_LENGTH('calls', 'dtmf_input') IS NULL ALTER TABLE calls ADD dtmf_input NVARCHAR(50);`,
      `IF COL_LENGTH('calls', 'call_flow_id') IS NULL ALTER TABLE calls ADD call_flow_id UNIQUEIDENTIFIER NULL;`,
      `IF COL_LENGTH('calls', 'call_flow_name') IS NULL ALTER TABLE calls ADD call_flow_name NVARCHAR(200) NULL;`,
      `IF COL_LENGTH('calls', 'call_tag') IS NULL ALTER TABLE calls ADD call_tag NVARCHAR(100) NULL;`,
      `IF COL_LENGTH('calls', 'transcript') IS NULL ALTER TABLE calls ADD transcript NVARCHAR(MAX) NULL;`,
      `IF COL_LENGTH('calls', 'analysis_json') IS NULL ALTER TABLE calls ADD analysis_json NVARCHAR(MAX) NULL;`,
      `IF COL_LENGTH('calls', 'dialed_agents_json') IS NULL ALTER TABLE calls ADD dialed_agents_json NVARCHAR(MAX) NULL;`,
      `IF COL_LENGTH('calls', 'diversion_number') IS NULL ALTER TABLE calls ADD diversion_number NVARCHAR(30) NULL;`,

      // Performance indexes for calls history & sync lookups
      `IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_calls_initiated_at' AND object_id = OBJECT_ID('calls'))
       CREATE INDEX IX_calls_initiated_at ON calls (initiated_at DESC);`,
      `IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_calls_direction_initiated_at' AND object_id = OBJECT_ID('calls'))
       CREATE INDEX IX_calls_direction_initiated_at ON calls (direction, initiated_at DESC);`,
      `IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_calls_status_initiated_at' AND object_id = OBJECT_ID('calls'))
       CREATE INDEX IX_calls_status_initiated_at ON calls (status, initiated_at DESC);`,
      `IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_calls_ivr_call_id' AND object_id = OBJECT_ID('calls'))
       CREATE INDEX IX_calls_ivr_call_id ON calls (ivr_call_id);`,

      // IVR DIDs
      `IF OBJECT_ID('ivr_dids', 'U') IS NULL
      CREATE TABLE ivr_dids (
        id UNIQUEIDENTIFIER PRIMARY KEY DEFAULT NEWID(),
        did_number NVARCHAR(30) NOT NULL UNIQUE,
        label NVARCHAR(150),
        provider NVARCHAR(100) DEFAULT 'IVRSolutions',
        region NVARCHAR(100),
        timezone NVARCHAR(100) DEFAULT 'Asia/Kolkata',
        is_active BIT DEFAULT 1,
        working_hours_flow_id UNIQUEIDENTIFIER NULL,
        non_working_flow_id UNIQUEIDENTIFIER NULL,
        break_hours_flow_id UNIQUEIDENTIFIER NULL,
        holiday_flow_id UNIQUEIDENTIFIER NULL,
        schedule_json NVARCHAR(MAX),
        holidays_json NVARCHAR(MAX),
        forwarding_type NVARCHAR(30) DEFAULT 'none',
        forwarding_target NVARCHAR(100),
        created_at DATETIME2 DEFAULT GETUTCDATE(),
        updated_at DATETIME2 DEFAULT GETUTCDATE()
      );`,

      // Call Flows
      `IF OBJECT_ID('ivr_call_flows', 'U') IS NULL
      CREATE TABLE ivr_call_flows (
        id UNIQUEIDENTIFIER PRIMARY KEY DEFAULT NEWID(),
        external_flow_id NVARCHAR(150),
        name NVARCHAR(200) NOT NULL,
        description NVARCHAR(500),
        flow_type NVARCHAR(30) DEFAULT 'basic',
        welcome_audio_id UNIQUEIDENTIFIER NULL,
        has_menu BIT DEFAULT 0,
        routing_target_type NVARCHAR(50) DEFAULT 'department',
        routing_target_value NVARCHAR(255),
        nodes_json NVARCHAR(MAX),
        edges_json NVARCHAR(MAX),
        trigger_keywords NVARCHAR(500),
        is_active BIT DEFAULT 1,
        created_by UNIQUEIDENTIFIER NULL,
        created_at DATETIME2 DEFAULT GETUTCDATE(),
        updated_at DATETIME2 DEFAULT GETUTCDATE()
      );`,

      // Departments
      `IF OBJECT_ID('ivr_departments', 'U') IS NULL
      CREATE TABLE ivr_departments (
        id UNIQUEIDENTIFIER PRIMARY KEY DEFAULT NEWID(),
        name NVARCHAR(150) NOT NULL,
        description NVARCHAR(500),
        call_type NVARCHAR(30) DEFAULT 'Parallel',
        sticky_agent BIT DEFAULT 0,
        ringing_time INT DEFAULT 30,
        agent_ids_json NVARCHAR(MAX),
        reporting_manager_id UNIQUEIDENTIFIER NULL,
        is_active BIT DEFAULT 1,
        created_at DATETIME2 DEFAULT GETUTCDATE(),
        updated_at DATETIME2 DEFAULT GETUTCDATE()
      );`,

      // Call Queues
      `IF OBJECT_ID('ivr_call_queues', 'U') IS NULL
      CREATE TABLE ivr_call_queues (
        id UNIQUEIDENTIFIER PRIMARY KEY DEFAULT NEWID(),
        name NVARCHAR(150) NOT NULL,
        strategy NVARCHAR(50) DEFAULT 'Ring All',
        max_queue_length INT DEFAULT 0,
        retry_time INT DEFAULT 15,
        agent_rest_time INT DEFAULT 10,
        agent_ring_time INT DEFAULT 30,
        agent_ids_json NVARCHAR(MAX),
        is_active BIT DEFAULT 1,
        created_at DATETIME2 DEFAULT GETUTCDATE(),
        updated_at DATETIME2 DEFAULT GETUTCDATE()
      );`,

      // Audio Library & MOH
      `IF OBJECT_ID('ivr_audio_library', 'U') IS NULL
      CREATE TABLE ivr_audio_library (
        id UNIQUEIDENTIFIER PRIMARY KEY DEFAULT NEWID(),
        external_audio_id NVARCHAR(150),
        name NVARCHAR(200) NOT NULL,
        category NVARCHAR(50) DEFAULT 'greeting',
        source_type NVARCHAR(30) DEFAULT 'tts',
        language_code NVARCHAR(30) DEFAULT 'en-IN',
        tts_text NVARCHAR(MAX),
        file_url NVARCHAR(1000),
        is_moh_enabled BIT DEFAULT 0,
        is_active BIT DEFAULT 1,
        created_by UNIQUEIDENTIFIER NULL,
        created_at DATETIME2 DEFAULT GETUTCDATE()
      );`,

      // Blocked Numbers
      `IF OBJECT_ID('ivr_blocked_numbers', 'U') IS NULL
      CREATE TABLE ivr_blocked_numbers (
        id UNIQUEIDENTIFIER PRIMARY KEY DEFAULT NEWID(),
        phone NVARCHAR(30) NOT NULL,
        reason NVARCHAR(500),
        blocked_by UNIQUEIDENTIFIER NULL,
        is_active BIT DEFAULT 1,
        created_at DATETIME2 DEFAULT GETUTCDATE()
      );`,

      // Call Routers
      `IF OBJECT_ID('ivr_call_routers', 'U') IS NULL
      CREATE TABLE ivr_call_routers (
        id UNIQUEIDENTIFIER PRIMARY KEY DEFAULT NEWID(),
        caller_number NVARCHAR(30) NOT NULL,
        did_number NVARCHAR(30),
        action_type NVARCHAR(50) NOT NULL,
        action_value NVARCHAR(255) NOT NULL,
        priority INT DEFAULT 1,
        is_active BIT DEFAULT 1,
        created_at DATETIME2 DEFAULT GETUTCDATE()
      );`,

      // Click Connect Logs
      `IF OBJECT_ID('ivr_click_connect_logs', 'U') IS NULL
      CREATE TABLE ivr_click_connect_logs (
        id UNIQUEIDENTIFIER PRIMARY KEY DEFAULT NEWID(),
        external_log_id NVARCHAR(150),
        first_phone NVARCHAR(30) NOT NULL,
        second_phone NVARCHAR(30) NOT NULL,
        did NVARCHAR(30) NOT NULL,
        did_to_be_used NVARCHAR(30),
        mode NVARCHAR(30) DEFAULT 'single',
        expiry_seconds INT DEFAULT 3600,
        status NVARCHAR(50) DEFAULT 'initiated',
        duration INT DEFAULT 0,
        recording_url NVARCHAR(1000),
        disposition NVARCHAR(100),
        created_by UNIQUEIDENTIFIER NULL,
        created_at DATETIME2 DEFAULT GETUTCDATE()
      );`,

      // API & Webhook Logs
      `IF OBJECT_ID('ivr_api_logs', 'U') IS NULL
      CREATE TABLE ivr_api_logs (
        id UNIQUEIDENTIFIER PRIMARY KEY DEFAULT NEWID(),
        log_type NVARCHAR(50) NOT NULL,
        endpoint NVARCHAR(500) NOT NULL,
        method NVARCHAR(20) DEFAULT 'POST',
        request_payload NVARCHAR(MAX),
        response_payload NVARCHAR(MAX),
        status_code INT DEFAULT 200,
        created_at DATETIME2 DEFAULT GETUTCDATE()
      );`,

      // Agent Extended Schedules & Routing Config
      `IF OBJECT_ID('ivr_agent_schedules', 'U') IS NULL
      CREATE TABLE ivr_agent_schedules (
        id UNIQUEIDENTIFIER PRIMARY KEY DEFAULT NEWID(),
        user_id UNIQUEIDENTIFIER NOT NULL UNIQUE,
        timezone NVARCHAR(100) DEFAULT 'Asia/Kolkata',
        voip_protocol NVARCHAR(30) DEFAULT 'WebRTC',
        routing_preference NVARCHAR(50) DEFAULT 'parallel',
        connectivity_mode NVARCHAR(50) DEFAULT 'apps',
        auto_answer NVARCHAR(30) DEFAULT 'no',
        schedule_json NVARCHAR(MAX),
        updated_at DATETIME2 DEFAULT GETUTCDATE()
      );`,

      // Dial Lists
      `IF OBJECT_ID('ivr_dial_lists', 'U') IS NULL
      CREATE TABLE ivr_dial_lists (
        id UNIQUEIDENTIFIER PRIMARY KEY DEFAULT NEWID(),
        name NVARCHAR(200) NOT NULL,
        description NVARCHAR(500),
        numbers_json NVARCHAR(MAX),
        assigned_agents_json NVARCHAR(MAX),
        status NVARCHAR(30) DEFAULT 'Active',
        created_by UNIQUEIDENTIFIER NULL,
        created_at DATETIME2 DEFAULT GETUTCDATE()
      );`,

      // Text Templates
      `IF OBJECT_ID('ivr_text_templates', 'U') IS NULL
      CREATE TABLE ivr_text_templates (
        id UNIQUEIDENTIFIER PRIMARY KEY DEFAULT NEWID(),
        external_template_id NVARCHAR(150),
        name NVARCHAR(200) NOT NULL,
        template_type NVARCHAR(30) DEFAULT 'single',
        content NVARCHAR(MAX) NOT NULL,
        language_code NVARCHAR(30) DEFAULT 'en-IN',
        status NVARCHAR(50) DEFAULT 'Approved',
        created_by UNIQUEIDENTIFIER NULL,
        created_at DATETIME2 DEFAULT GETUTCDATE()
      );`,

      // Customer Lists
      `IF OBJECT_ID('ivr_customer_lists', 'U') IS NULL
      CREATE TABLE ivr_customer_lists (
        id UNIQUEIDENTIFIER PRIMARY KEY DEFAULT NEWID(),
        external_list_id NVARCHAR(150),
        name NVARCHAR(200) NOT NULL,
        description NVARCHAR(500),
        contacts_json NVARCHAR(MAX),
        contact_count INT DEFAULT 0,
        created_by UNIQUEIDENTIFIER NULL,
        created_at DATETIME2 DEFAULT GETUTCDATE()
      );`,

      // Webhooks
      `IF OBJECT_ID('ivr_webhooks', 'U') IS NULL
      CREATE TABLE ivr_webhooks (
        id UNIQUEIDENTIFIER PRIMARY KEY DEFAULT NEWID(),
        url NVARCHAR(500) NOT NULL,
        secret_key NVARCHAR(255),
        events_json NVARCHAR(MAX),
        variables_json NVARCHAR(MAX),
        is_active BIT DEFAULT 1,
        created_by UNIQUEIDENTIFIER NULL,
        created_at DATETIME2 DEFAULT GETUTCDATE()
      );`,
    ];

    let ddlErrors = 0;
    for (const stmt of ddlStatements) {
      try {
        await pool.request().query(stmt);
      } catch (stmtErr: any) {
        ddlErrors++;
        logger.warn('IVR schema DDL warning', { error: stmtErr?.message });
      }
    }

    await ensureDefaultOrgStructure(pool);

    initialized = ddlErrors === 0;
    logger.info(
      initialized
        ? '✅ IVR schema enhancements verified/applied successfully'
        : '⚠️ IVR schema initialized with warnings (will re-verify on next query)'
    );
  } catch (err: any) {
    logger.warn('⚠️ IVR schema initialization deferred/warning', { error: err.message });
  }
}

export interface CallsColumnSupport {
  did_number: boolean;
  call_type: boolean;
  ivr_duration: boolean;
  ring_duration: boolean;
  total_duration: boolean;
  disconnected_by: boolean;
  dtmf_input: boolean;
  call_flow_name: boolean;
  call_tag: boolean;
  transcript: boolean;
  analysis_json: boolean;
  dialed_agents_json: boolean;
  diversion_number: boolean;
}

const DEFAULT_CALLS_COLUMN_SUPPORT: CallsColumnSupport = {
  did_number: false,
  call_type: false,
  ivr_duration: false,
  ring_duration: false,
  total_duration: false,
  disconnected_by: false,
  dtmf_input: false,
  call_flow_name: false,
  call_tag: false,
  transcript: false,
  analysis_json: false,
  dialed_agents_json: false,
  diversion_number: false,
};

let cachedSupport: CallsColumnSupport | null = null;
let cachedSupportExpiresAt = 0;
let callsColumnsPromise: Promise<CallsColumnSupport> | null = null;

async function readCallsColumnSupport(pool: ReturnType<typeof getPool>): Promise<CallsColumnSupport> {
  const res = await pool.request().query<Record<string, number | null>>(`
    SELECT
      COL_LENGTH('calls', 'did_number') AS did_number,
      COL_LENGTH('calls', 'call_type') AS call_type,
      COL_LENGTH('calls', 'ivr_duration') AS ivr_duration,
      COL_LENGTH('calls', 'ring_duration') AS ring_duration,
      COL_LENGTH('calls', 'total_duration') AS total_duration,
      COL_LENGTH('calls', 'disconnected_by') AS disconnected_by,
      COL_LENGTH('calls', 'dtmf_input') AS dtmf_input,
      COL_LENGTH('calls', 'call_flow_name') AS call_flow_name,
      COL_LENGTH('calls', 'call_tag') AS call_tag,
      COL_LENGTH('calls', 'transcript') AS transcript,
      COL_LENGTH('calls', 'analysis_json') AS analysis_json,
      COL_LENGTH('calls', 'dialed_agents_json') AS dialed_agents_json,
      COL_LENGTH('calls', 'diversion_number') AS diversion_number
  `);
  const row = res.recordset[0] || {};
  return {
    did_number: row.did_number !== null && row.did_number !== undefined,
    call_type: row.call_type !== null && row.call_type !== undefined,
    ivr_duration: row.ivr_duration !== null && row.ivr_duration !== undefined,
    ring_duration: row.ring_duration !== null && row.ring_duration !== undefined,
    total_duration: row.total_duration !== null && row.total_duration !== undefined,
    disconnected_by: row.disconnected_by !== null && row.disconnected_by !== undefined,
    dtmf_input: row.dtmf_input !== null && row.dtmf_input !== undefined,
    call_flow_name: row.call_flow_name !== null && row.call_flow_name !== undefined,
    call_tag: row.call_tag !== null && row.call_tag !== undefined,
    transcript: row.transcript !== null && row.transcript !== undefined,
    analysis_json: row.analysis_json !== null && row.analysis_json !== undefined,
    dialed_agents_json: row.dialed_agents_json !== null && row.dialed_agents_json !== undefined,
    diversion_number: row.diversion_number !== null && row.diversion_number !== undefined,
  };
}

/**
 * Ensures optional `calls` columns exist when DDL is permitted and returns the live
 * column availability map so queries never reference missing columns on restricted DBs.
 */
export async function getCallsColumnSupport(): Promise<CallsColumnSupport> {
  const now = Date.now();
  if (cachedSupport && (cachedSupportExpiresAt === Infinity || now < cachedSupportExpiresAt)) {
    return cachedSupport;
  }
  if (callsColumnsPromise) return callsColumnsPromise;

  callsColumnsPromise = (async () => {
    try {
      const pool = getPool();
      let support = await readCallsColumnSupport(pool);
      if (Object.values(support).some((hasCol) => !hasCol)) {
        const alterDefinitions: Array<[keyof CallsColumnSupport, string]> = [
          ['did_number', 'ALTER TABLE calls ADD did_number NVARCHAR(50) NULL;'],
          ['call_type', "ALTER TABLE calls ADD call_type NVARCHAR(50) DEFAULT 'Inbound';"],
          ['ivr_duration', 'ALTER TABLE calls ADD ivr_duration INT DEFAULT 0;'],
          ['ring_duration', 'ALTER TABLE calls ADD ring_duration INT DEFAULT 0;'],
          ['total_duration', 'ALTER TABLE calls ADD total_duration INT DEFAULT 0;'],
          ['disconnected_by', 'ALTER TABLE calls ADD disconnected_by NVARCHAR(100) NULL;'],
          ['dtmf_input', 'ALTER TABLE calls ADD dtmf_input NVARCHAR(50) NULL;'],
          ['call_flow_name', 'ALTER TABLE calls ADD call_flow_name NVARCHAR(200) NULL;'],
          ['call_tag', 'ALTER TABLE calls ADD call_tag NVARCHAR(100) NULL;'],
          ['transcript', 'ALTER TABLE calls ADD transcript NVARCHAR(MAX) NULL;'],
          ['analysis_json', 'ALTER TABLE calls ADD analysis_json NVARCHAR(MAX) NULL;'],
          ['dialed_agents_json', 'ALTER TABLE calls ADD dialed_agents_json NVARCHAR(MAX) NULL;'],
          ['diversion_number', 'ALTER TABLE calls ADD diversion_number NVARCHAR(100) NULL;'],
        ];
        for (const [colName, stmt] of alterDefinitions) {
          if (support[colName]) continue;
          try {
            await pool.request().query(stmt);
          } catch (alterErr: any) {
            logger.warn('Optional calls column DDL skipped', { statement: stmt, error: alterErr?.message });
          }
        }
        support = await readCallsColumnSupport(pool);
      }
      cachedSupport = support;
      cachedSupportExpiresAt = Object.values(support).every(Boolean) ? Infinity : Date.now() + 60_000;
      return support;
    } catch (err: any) {
      logger.warn('Deferred calls column check warning', { error: err?.message });
      return cachedSupport || DEFAULT_CALLS_COLUMN_SUPPORT;
    } finally {
      callsColumnsPromise = null;
    }
  })();

  return callsColumnsPromise;
}

export async function ensureCallsColumns(): Promise<void> {
  await getCallsColumnSupport();
}

/**
 * Ensures initial real organization Departments & Teams exist when both tables are empty.
 */
export async function ensureDefaultOrgStructure(existingPool?: ReturnType<typeof getPool>): Promise<void> {
  const pool = existingPool || getPool();
  const counts = await pool.request().query<{ dept_count: number; team_count: number }>(`
    SELECT
      (SELECT COUNT(1) FROM departments) AS dept_count,
      (SELECT COUNT(1) FROM teams) AS team_count
  `);

  const deptCount = counts.recordset[0]?.dept_count ?? 0;
  const teamCount = counts.recordset[0]?.team_count ?? 0;
  if (deptCount > 0 || teamCount > 0) return;

  await pool.request().query(`
    IF NOT EXISTS (SELECT 1 FROM departments)
    BEGIN
      INSERT INTO departments (name, description) VALUES
        ('Administration', 'Executive management, system administration, and operations'),
        ('Sales', 'Inbound/outbound sales executives and pipeline specialists'),
        ('Support', 'Customer support and technical resolution team'),
        ('Operations', 'CRM operations, quality assurance, and onboarding');
    END

    IF NOT EXISTS (SELECT 1 FROM teams)
    BEGIN
      DECLARE @adminDeptId UNIQUEIDENTIFIER = (SELECT TOP 1 id FROM departments WHERE name = 'Administration');
      DECLARE @salesDeptId UNIQUEIDENTIFIER = (SELECT TOP 1 id FROM departments WHERE name = 'Sales');
      DECLARE @supportDeptId UNIQUEIDENTIFIER = (SELECT TOP 1 id FROM departments WHERE name = 'Support');
      DECLARE @opsDeptId UNIQUEIDENTIFIER = (SELECT TOP 1 id FROM departments WHERE name = 'Operations');

      INSERT INTO teams (name, description, department_id) VALUES
        ('Admin Operations', 'Core administration and compliance team', @adminDeptId),
        ('Inbound Sales', 'Website, IVR, and direct inquiry sales executives', @salesDeptId),
        ('Outbound Sales', 'Campaign and outbound prospecting executives', @salesDeptId),
        ('Customer Support', 'Tier-1 and Tier-2 ticket resolution team', @supportDeptId),
        ('Operations Desk', 'Quality monitoring and onboarding specialists', @opsDeptId);
    END
  `);
  logger.info('✅ Initial CRM departments & teams initialized');
}
