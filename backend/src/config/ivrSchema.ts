import { getPool } from './database';
import { logger } from '../utils/logger';

let initialized = false;
let initPromise: Promise<void> | null = null;
let lastSchemaError: string | null = null;

export function getLastIvrSchemaError(): string | null {
  return lastSchemaError;
}

/**
 * Ensures all IVR enhancement columns and tables exist idempotently.
 */
export async function ensureIvrSchema(force = false): Promise<void> {
  if (force) initialized = false;
  if (initialized) return;
  if (initPromise) return initPromise;

  initPromise = (async () => {
    try {
      const pool = getPool();
      lastSchemaError = null;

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
      `IF COL_LENGTH('calls', 'followup_at') IS NULL ALTER TABLE calls ADD followup_at DATETIME2 NULL;`,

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

      // IVR Provider Agents Directory (mirrors live /agents from IVRSolutions, linked optionally to CRM users)
      `IF OBJECT_ID('ivr_provider_agents', 'U') IS NULL
      CREATE TABLE ivr_provider_agents (
        id UNIQUEIDENTIFIER PRIMARY KEY DEFAULT NEWID(),
        agent_id NVARCHAR(50) NOT NULL UNIQUE,
        ext_no NVARCHAR(50) NULL,
        name NVARCHAR(200) NOT NULL,
        phone NVARCHAR(50) NULL,
        email NVARCHAR(200) NULL,
        did_number NVARCHAR(50) NULL,
        outgoing_dids_json NVARCHAR(MAX) NULL,
        voip_protocol NVARCHAR(30) DEFAULT 'WebRTC',
        dial_preference NVARCHAR(60) DEFAULT 'bothparallel',
        connectivity_mode NVARCHAR(60) DEFAULT 'apps',
        auto_answer NVARCHAR(30) DEFAULT 'no',
        permission_group NVARCHAR(100) DEFAULT 'default',
        is_enabled BIT DEFAULT 1,
        is_online BIT DEFAULT 0,
        user_id UNIQUEIDENTIFIER NULL,
        schedule_json NVARCHAR(MAX) NULL,
        updated_at DATETIME2 DEFAULT GETUTCDATE()
      );`,

      // Call Note Statuses (IVR /admin/settings -> Call Note Status)
      `IF OBJECT_ID('ivr_note_statuses', 'U') IS NULL
      CREATE TABLE ivr_note_statuses (
        id UNIQUEIDENTIFIER PRIMARY KEY DEFAULT NEWID(),
        status_name NVARCHAR(200) NOT NULL UNIQUE,
        ask_datetime BIT DEFAULT 1,
        sort_order INT DEFAULT 0,
        is_active BIT DEFAULT 1,
        created_at DATETIME2 DEFAULT GETUTCDATE()
      );`,

      // Call Tags & Flow-to-Tag Mappings (IVR /admin/settings -> Call Tags & Map call tags)
      `IF OBJECT_ID('ivr_call_tags', 'U') IS NULL
      CREATE TABLE ivr_call_tags (
        id UNIQUEIDENTIFIER PRIMARY KEY DEFAULT NEWID(),
        tag_name NVARCHAR(150) NOT NULL UNIQUE,
        color NVARCHAR(30) DEFAULT 'indigo',
        is_active BIT DEFAULT 1,
        created_at DATETIME2 DEFAULT GETUTCDATE()
      );`,

      `IF OBJECT_ID('ivr_flow_tag_mappings', 'U') IS NULL
      CREATE TABLE ivr_flow_tag_mappings (
        id UNIQUEIDENTIFIER PRIMARY KEY DEFAULT NEWID(),
        flow_name NVARCHAR(200) NOT NULL UNIQUE,
        missed_tag NVARCHAR(150) NULL,
        connected_tag NVARCHAR(150) NULL,
        ivr_managed_tag NVARCHAR(150) NULL,
        updated_at DATETIME2 DEFAULT GETUTCDATE()
      );`,

      // After Call Action Rules
      `IF OBJECT_ID('ivr_after_call_actions', 'U') IS NULL
      CREATE TABLE ivr_after_call_actions (
        id UNIQUEIDENTIFIER PRIMARY KEY DEFAULT NEWID(),
        channel NVARCHAR(50) NOT NULL,
        trigger_event NVARCHAR(50) NOT NULL,
        action_type NVARCHAR(80) NOT NULL,
        filter_dids NVARCHAR(MAX) NULL,
        filter_flows NVARCHAR(MAX) NULL,
        filter_agents NVARCHAR(MAX) NULL,
        config_json NVARCHAR(MAX) NULL,
        is_active BIT DEFAULT 1,
        created_at DATETIME2 DEFAULT GETUTCDATE()
      );`,

      // Allowed IP Addresses for Agents
      `IF OBJECT_ID('ivr_allowed_ips', 'U') IS NULL
      CREATE TABLE ivr_allowed_ips (
        id UNIQUEIDENTIFIER PRIMARY KEY DEFAULT NEWID(),
        label NVARCHAR(150) NOT NULL,
        ip_address NVARCHAR(100) NOT NULL,
        is_active BIT DEFAULT 1,
        created_at DATETIME2 DEFAULT GETUTCDATE()
      );`,

      // Agent Permission Groups
      `IF OBJECT_ID('ivr_permission_groups', 'U') IS NULL
      CREATE TABLE ivr_permission_groups (
        id UNIQUEIDENTIFIER PRIMARY KEY DEFAULT NEWID(),
        group_name NVARCHAR(100) NOT NULL UNIQUE,
        permissions_json NVARCHAR(MAX) NOT NULL,
        updated_at DATETIME2 DEFAULT GETUTCDATE()
      );`,

      // IVR Variables (System + Company + Custom)
      `IF OBJECT_ID('ivr_variables', 'U') IS NULL
      CREATE TABLE ivr_variables (
        id UNIQUEIDENTIFIER PRIMARY KEY DEFAULT NEWID(),
        var_key NVARCHAR(150) NOT NULL UNIQUE,
        var_scope NVARCHAR(30) DEFAULT 'custom',
        default_value NVARCHAR(500) NULL,
        description NVARCHAR(300) NULL,
        created_at DATETIME2 DEFAULT GETUTCDATE()
      );`,

      // IVR SMTP Configurations
      `IF OBJECT_ID('ivr_smtp_configs', 'U') IS NULL
      CREATE TABLE ivr_smtp_configs (
        id UNIQUEIDENTIFIER PRIMARY KEY DEFAULT NEWID(),
        name NVARCHAR(150) NOT NULL,
        host NVARCHAR(255) NOT NULL,
        port INT DEFAULT 587,
        username NVARCHAR(255) NOT NULL,
        encryption NVARCHAR(20) DEFAULT 'tls',
        from_email NVARCHAR(255) NULL,
        is_active BIT DEFAULT 1,
        created_at DATETIME2 DEFAULT GETUTCDATE()
      );`,

      // IVR Contacts Directory (Dedicated Agent per Caller Number)
      `IF OBJECT_ID('ivr_contacts', 'U') IS NULL
      CREATE TABLE ivr_contacts (
        id UNIQUEIDENTIFIER PRIMARY KEY DEFAULT NEWID(),
        country_code NVARCHAR(10) DEFAULT '+91',
        phone NVARCHAR(30) NOT NULL UNIQUE,
        name NVARCHAR(200) NULL,
        dedicated_agent_ext NVARCHAR(50) NULL,
        dedicated_agent_name NVARCHAR(200) NULL,
        created_at DATETIME2 DEFAULT GETUTCDATE()
      );`,
    ];

    let ddlErrors = 0;
    for (const stmt of ddlStatements) {
      try {
        await pool.request().query(stmt);
      } catch (stmtErr: any) {
        ddlErrors++;
        lastSchemaError = stmtErr?.message || 'DDL statement failed';
        logger.warn('IVR schema DDL warning', { error: lastSchemaError });
      }
    }

    try {
      await ensureDefaultOrgStructure(pool);
    } catch (orgErr: any) {
      logger.warn('Org structure check warning', { error: orgErr?.message });
    }
    await seedRealIvrPortalRulesIfEmpty(pool);

    const verifyRes = await pool.request().query<Record<string, number | null>>(`
      SELECT
        OBJECT_ID('ivr_note_statuses', 'U') AS ns,
        OBJECT_ID('ivr_call_tags', 'U') AS ct,
        OBJECT_ID('ivr_flow_tag_mappings', 'U') AS fm,
        OBJECT_ID('ivr_after_call_actions', 'U') AS ac,
        OBJECT_ID('ivr_allowed_ips', 'U') AS ip,
        OBJECT_ID('ivr_permission_groups', 'U') AS pg,
        OBJECT_ID('ivr_variables', 'U') AS vr,
        OBJECT_ID('ivr_smtp_configs', 'U') AS sm,
        OBJECT_ID('ivr_contacts', 'U') AS cn
    `);
    const vRow = verifyRes.recordset[0] || {};
    const missingTables = ['ns', 'ct', 'fm', 'ac', 'ip', 'pg', 'vr', 'sm', 'cn'].filter((k) => !vRow[k]);
    initialized = ddlErrors === 0 && missingTables.length === 0;
    if (!initialized && !lastSchemaError && missingTables.length > 0) {
      lastSchemaError = `Missing IVR tables: ${missingTables.join(', ')}`;
    }
    logger.info(
      initialized
        ? '✅ IVR schema enhancements verified/applied successfully'
        : '⚠️ IVR schema initialized with warnings (will re-verify on next query)'
    );
  } catch (err: any) {
    lastSchemaError = err?.message || 'Schema initialization error';
    logger.warn('⚠️ IVR schema initialization deferred/warning', { error: err.message });
  } finally {
    initPromise = null;
  }
  })();

  return initPromise;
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
  followup_at: boolean;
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
  followup_at: false,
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
      COL_LENGTH('calls', 'diversion_number') AS diversion_number,
      COL_LENGTH('calls', 'followup_at') AS followup_at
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
    followup_at: row.followup_at !== null && row.followup_at !== undefined,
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
          ['followup_at', 'ALTER TABLE calls ADD followup_at DATETIME2 NULL;'],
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

/**
 * Seeds initial IVR portal rules, Note Statuses, Tags, Variables, Permission Groups, and Settings
 * matching the live StudyCafe IVR Solutions account ONLY when those tables/keys are empty.
 */
export async function seedRealIvrPortalRulesIfEmpty(existingPool?: ReturnType<typeof getPool>): Promise<void> {
  const pool = existingPool || getPool();
  try {
    await pool.request().query(`
      IF NOT EXISTS (SELECT 1 FROM ivr_note_statuses)
      BEGIN
        INSERT INTO ivr_note_statuses (status_name, ask_datetime, sort_order) VALUES
          ('Demo', 1, 1),
          ('Intetrested', 1, 2),
          ('Automationcafe enquiry', 1, 3),
          ('Studycafe enquiry', 1, 4),
          ('Sales enquiry', 1, 5),
          ('Technical enquiry', 1, 6),
          ('Non Technical enquiry', 1, 7),
          ('other enquiry', 1, 8),
          ('renewal enquiry', 1, 9),
          ('GST Enquiry', 1, 10),
          ('Tally Enquiry', 1, 11),
          ('ITR Enquiry', 1, 12),
          ('Whatsapp Enquiry', 0, 13),
          ('PMG Enquiry', 1, 14),
          ('Live AI Training/ Demo Session for Automationcafe', 1, 15),
          ('Class How to Automate Your CA Practice With AI', 0, 16),
          ('Class Accountant With AI', 1, 17),
          ('Other Class Zoom Link', 1, 18),
          ('GSTR 1', 1, 19),
          ('GSTR 3b', 1, 20),
          ('GSTR 9 & 9c', 0, 21);
      END
      ELSE
      BEGIN
        DELETE FROM ivr_note_statuses WHERE LOWER(LTRIM(RTRIM(status_name))) = 'new';
      END

      IF NOT EXISTS (SELECT 1 FROM ivr_call_tags)
      BEGIN
        INSERT INTO ivr_call_tags (tag_name, color) VALUES ('Demo', 'fuchsia');
      END

      IF NOT EXISTS (SELECT 1 FROM ivr_permission_groups)
      BEGIN
        INSERT INTO ivr_permission_groups (group_name, permissions_json) VALUES (
          'default',
          '{"numberMasking":false,"showLiveCall":true,"missedScope":"All","received":true,"managedByIvr":true,"showDialpad":true,"c2cShowLogs":true,"showIncomingCallTracker":true,"showOutgoingCall":true,"showOutgoingLogs":true,"showDialerCall":true,"showDialerLogs":true,"canRequestTranscripts":true,"showTranscripts":true,"canRequestAnalysis":true,"showAnalysis":true,"canExportCallLogs":true}'
        );
      END

      IF NOT EXISTS (SELECT 1 FROM ivr_variables)
      BEGIN
        INSERT INTO ivr_variables (var_key, var_scope, default_value, description) VALUES
          ('timestamp_uniq', 'system', '', 'Unique Unix timestamp per execution'),
          ('isodatetime', 'system', '', 'Current ISO-8601 date-time'),
          ('phone', 'system', '', 'Normalized caller phone number'),
          ('date', 'system', '', 'Current IST date (YYYY-MM-DD)'),
          ('date-5', 'system', '', 'Date 5 days prior'),
          ('date+1', 'system', '', 'Next calendar day'),
          ('ist_date_time', 'system', '', 'Formatted IST timestamp');
      END
    `);

    const defaultSettings: Array<[string, string, string]> = [
      ['ivr_allow_all_ips', 'true', 'Allow agents to log in from any IP address'],
      [
        'ivr_notifications_json',
        JSON.stringify({
          missed: { enabled: true, sendTo: 'Dept Agent', channel: 'Email' },
          received: { enabled: false, sendTo: 'Related Agent', channel: 'Email' },
          managed_by_ivr: { enabled: true, sendTo: 'Dept Agent', channel: 'Email' },
          ai_conversation: { enabled: false, sendTo: 'All Agents', channel: 'Email' },
        }),
        'IVR event email/alert notification rules',
      ],
      [
        'ivr_daily_report_json',
        JSON.stringify({ enabled: true, sendTo: 'Only Admin', otherEmails: '' }),
        'IVR automated daily summary report configuration',
      ],
      [
        'ivr_dedicated_agent_json',
        JSON.stringify({
          enabled: false,
          preferences: { addedByAdmin: 1, incomingCall: 1, outgoingCall: 1, clickToCall: 1 },
        }),
        'Dedicated (Sticky) Agent priority configuration',
      ],
      ['ivr_moh_enabled', 'false', 'Enable custom Music on Hold for incoming IVR queues'],
      [
        'ivr_analysis_prompt',
        'Analyze this customer support / sales call transcript and return JSON with fields: Title, CallPurpose, CallNature, AgentPerformance { Score (1-10), Comments }, AgentAdvice, CustomerSentiment (Positive|Neutral|Negative), ActionItems (array), CallSummary, AdditionalObservations.',
        'Default Call Analysis Prompt template',
      ],
    ];

    for (const [k, v, desc] of defaultSettings) {
      await pool
        .request()
        .input('key', k)
        .input('value', v)
        .input('desc', desc)
        .query(`
          IF NOT EXISTS (SELECT 1 FROM settings WHERE [key] = @key)
            INSERT INTO settings (category, [key], value, data_type, description)
            VALUES ('ivr_rules', @key, @value, 'string', @desc);
        `);
    }
  } catch (err: any) {
    logger.warn('IVR portal rules seed warning', { error: err?.message });
  }
}
