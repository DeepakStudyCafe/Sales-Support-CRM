-- Idempotent migration for IVR Portal Rules, Note Statuses, Call Tags, Permissions, Contacts & Call Follow-ups

IF COL_LENGTH('calls', 'total_duration') IS NULL ALTER TABLE calls ADD total_duration INT DEFAULT 0;
IF COL_LENGTH('calls', 'dialed_agents_json') IS NULL ALTER TABLE calls ADD dialed_agents_json NVARCHAR(MAX) NULL;
IF COL_LENGTH('calls', 'followup_at') IS NULL ALTER TABLE calls ADD followup_at DATETIME2 NULL;

IF OBJECT_ID('ivr_provider_agents', 'U') IS NULL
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
);

IF OBJECT_ID('ivr_note_statuses', 'U') IS NULL
CREATE TABLE ivr_note_statuses (
  id UNIQUEIDENTIFIER PRIMARY KEY DEFAULT NEWID(),
  status_name NVARCHAR(200) NOT NULL UNIQUE,
  ask_datetime BIT DEFAULT 1,
  sort_order INT DEFAULT 0,
  is_active BIT DEFAULT 1,
  created_at DATETIME2 DEFAULT GETUTCDATE()
);

IF OBJECT_ID('ivr_call_tags', 'U') IS NULL
CREATE TABLE ivr_call_tags (
  id UNIQUEIDENTIFIER PRIMARY KEY DEFAULT NEWID(),
  tag_name NVARCHAR(150) NOT NULL UNIQUE,
  color NVARCHAR(30) DEFAULT 'indigo',
  is_active BIT DEFAULT 1,
  created_at DATETIME2 DEFAULT GETUTCDATE()
);

IF OBJECT_ID('ivr_flow_tag_mappings', 'U') IS NULL
CREATE TABLE ivr_flow_tag_mappings (
  id UNIQUEIDENTIFIER PRIMARY KEY DEFAULT NEWID(),
  flow_name NVARCHAR(200) NOT NULL UNIQUE,
  missed_tag NVARCHAR(150) NULL,
  connected_tag NVARCHAR(150) NULL,
  ivr_managed_tag NVARCHAR(150) NULL,
  updated_at DATETIME2 DEFAULT GETUTCDATE()
);

IF OBJECT_ID('ivr_after_call_actions', 'U') IS NULL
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
);

IF OBJECT_ID('ivr_allowed_ips', 'U') IS NULL
CREATE TABLE ivr_allowed_ips (
  id UNIQUEIDENTIFIER PRIMARY KEY DEFAULT NEWID(),
  label NVARCHAR(150) NOT NULL,
  ip_address NVARCHAR(100) NOT NULL,
  is_active BIT DEFAULT 1,
  created_at DATETIME2 DEFAULT GETUTCDATE()
);

IF OBJECT_ID('ivr_permission_groups', 'U') IS NULL
CREATE TABLE ivr_permission_groups (
  id UNIQUEIDENTIFIER PRIMARY KEY DEFAULT NEWID(),
  group_name NVARCHAR(100) NOT NULL UNIQUE,
  permissions_json NVARCHAR(MAX) NOT NULL,
  updated_at DATETIME2 DEFAULT GETUTCDATE()
);

IF OBJECT_ID('ivr_variables', 'U') IS NULL
CREATE TABLE ivr_variables (
  id UNIQUEIDENTIFIER PRIMARY KEY DEFAULT NEWID(),
  var_key NVARCHAR(150) NOT NULL UNIQUE,
  var_scope NVARCHAR(30) DEFAULT 'custom',
  default_value NVARCHAR(500) NULL,
  description NVARCHAR(300) NULL,
  created_at DATETIME2 DEFAULT GETUTCDATE()
);

IF OBJECT_ID('ivr_smtp_configs', 'U') IS NULL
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
);

IF OBJECT_ID('ivr_contacts', 'U') IS NULL
CREATE TABLE ivr_contacts (
  id UNIQUEIDENTIFIER PRIMARY KEY DEFAULT NEWID(),
  country_code NVARCHAR(10) DEFAULT '+91',
  phone NVARCHAR(30) NOT NULL UNIQUE,
  name NVARCHAR(200) NULL,
  dedicated_agent_ext NVARCHAR(50) NULL,
  dedicated_agent_name NVARCHAR(200) NULL,
  created_at DATETIME2 DEFAULT GETUTCDATE()
);
