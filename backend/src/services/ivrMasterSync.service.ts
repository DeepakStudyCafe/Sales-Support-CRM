import { getPool, sql } from '../config/database';
import { ensureIvrSchema } from '../config/ivrSchema';
import { ivrService } from '../integrations/ivr.service';
import { ivrPortalSyncService } from '../integrations/ivrPortalSync.service';
import { normalizeAgentWhitespace, splitFullName, getLast10Digits } from '../utils/agentDirectory';
import { invalidateCallAnalyticsCache } from '../utils/callAnalyticsCache';
import { invalidateDemoCache } from '../utils/demoCache';
import { logger } from '../utils/logger';

let lastAgentsSyncAt = 0;
let lastSettingsSyncAt = 0;
let inflightAgentsSync: Promise<IvrAgentsSyncResult> | null = null;
let inflightSettingsSync: Promise<IvrSettingsSyncResult> | null = null;

export interface IvrAgentsSyncResult {
  syncedAgents: number;
  updatedUsers: number;
  skipped?: boolean;
}

export interface IvrSettingsSyncResult {
  didsCount: number;
  flowsCount: number;
  noteStatusesCount: number;
  callTagsCount: number;
  flowMappingsCount: number;
  allowedIpsCount: number;
  permissionGroupsCount: number;
  smtpCount: number;
  afterCallActionsCount: number;
  portalSynced: boolean;
}

/**
 * Sync live IVR API agents (`getAgents`) into CRM `users`, `ivr_agents`, and `ivr_provider_agents`.
 * Throttled by default (45s) unless `force: true` is passed.
 */
export async function syncLiveIvrAgentsToCrm(
  pool = getPool(),
  options: { force?: boolean; minIntervalMs?: number } = {}
): Promise<IvrAgentsSyncResult> {
  const minInterval = options.minIntervalMs ?? 45_000;
  if (!options.force && Date.now() - lastAgentsSyncAt < minInterval) {
    return { syncedAgents: 0, updatedUsers: 0, skipped: true };
  }
  if (inflightAgentsSync) return inflightAgentsSync;

  inflightAgentsSync = (async () => {
    try {
      const providerAgents = await ivrService.getAgents();
      if (!Array.isArray(providerAgents) || providerAgents.length === 0) {
        lastAgentsSyncAt = Date.now();
        return { syncedAgents: 0, updatedUsers: 0 };
      }

      const usersRes = await pool.request().query<{
        id: string;
        first_name: string | null;
        last_name: string | null;
        email: string | null;
        phone: string | null;
        ivr_agent_id: string | null;
        ivr_extension: string | null;
      }>(`
        SELECT id, first_name, last_name, email, phone, ivr_agent_id, ivr_extension
        FROM users
        WHERE deleted_at IS NULL
      `);

      const crmUsers = usersRes.recordset || [];
      const claimedUserIds = new Set<string>();
      let syncedAgents = 0;
      let updatedUsers = 0;

      for (const pa of providerAgents) {
        const agentId = String(pa.agent_id ?? pa.id ?? '').trim();
        const extNo = String(pa.ext_no ?? pa.extension ?? '').trim();
        const cleanName = normalizeAgentWhitespace(pa.name);
        const phoneStr = pa.phone ? String(pa.phone).trim() : null;
        const didNum = pa.did_num ? String(pa.did_num).trim() : null;
        const p10 = getLast10Digits(phoneStr);

        if (!agentId && !extNo) continue;

        const available = crmUsers.filter((u) => !claimedUserIds.has(u.id));
        const matchedUser =
          (agentId
            ? available.find((u) => String(u.ivr_agent_id || '').trim() === agentId)
            : undefined) ||
          (extNo
            ? available.find((u) => String(u.ivr_extension || '').trim() === extNo)
            : undefined) ||
          (p10.length >= 7
            ? available.find((u) => getLast10Digits(u.phone) === p10)
            : undefined);

        if (matchedUser) {
          claimedUserIds.add(matchedUser.id);
          const { firstName, lastName } = splitFullName(cleanName);
          const existingFirst = normalizeAgentWhitespace(matchedUser.first_name);
          const existingLast = normalizeAgentWhitespace(matchedUser.last_name);
          const existingPhone = String(matchedUser.phone || '').trim();
          const existingExt = String(matchedUser.ivr_extension || '').trim();
          const existingAid = String(matchedUser.ivr_agent_id || '').trim();

          const needsUserUpdate =
            (firstName && (existingFirst !== firstName || existingLast !== lastName)) ||
            (phoneStr && existingPhone !== phoneStr) ||
            (extNo && existingExt !== extNo) ||
            (agentId && existingAid !== agentId);

          if (needsUserUpdate) {
            await pool
              .request()
              .input('id', sql.UniqueIdentifier, matchedUser.id)
              .input('first_name', sql.NVarChar, firstName || null)
              .input('last_name', sql.NVarChar, firstName ? lastName : null)
              .input('phone', sql.NVarChar, phoneStr)
              .input('ext', sql.NVarChar, extNo || null)
              .input('aid', sql.NVarChar, agentId || null)
              .query(`
                UPDATE users
                SET first_name = COALESCE(@first_name, first_name),
                    last_name = CASE WHEN @first_name IS NOT NULL THEN ISNULL(@last_name, '') ELSE last_name END,
                    phone = COALESCE(NULLIF(@phone, ''), phone),
                    ivr_extension = COALESCE(NULLIF(@ext, ''), ivr_extension),
                    ivr_agent_id = COALESCE(NULLIF(@aid, ''), ivr_agent_id),
                    updated_at = GETUTCDATE()
                WHERE id = @id
              `);
            updatedUsers++;
          }

          await pool
            .request()
            .input('user_id', sql.UniqueIdentifier, matchedUser.id)
            .input('agent_id', sql.NVarChar, agentId || null)
            .input('extension', sql.NVarChar, extNo || null)
            .input('did_number', sql.NVarChar, didNum || null)
            .query(`
              IF OBJECT_ID('ivr_agents', 'U') IS NOT NULL
              BEGIN
                IF EXISTS (SELECT 1 FROM ivr_agents WHERE user_id = @user_id)
                  UPDATE ivr_agents
                  SET agent_id = COALESCE(NULLIF(@agent_id, ''), agent_id),
                      extension = COALESCE(NULLIF(@extension, ''), extension),
                      did_number = COALESCE(NULLIF(@did_number, ''), did_number),
                      updated_at = GETUTCDATE()
                  WHERE user_id = @user_id;
                ELSE IF @extension IS NOT NULL
                  INSERT INTO ivr_agents (user_id, agent_id, extension, did_number, is_active)
                  VALUES (@user_id, @agent_id, @extension, @did_number, 1);
              END
            `)
            .catch(() => {});
        }

        if (agentId) {
          await pool
            .request()
            .input('agent_id', sql.NVarChar, agentId)
            .input('ext_no', sql.NVarChar, extNo || null)
            .input('name', sql.NVarChar, cleanName || `Agent ${extNo || agentId}`)
            .input('phone', sql.NVarChar, phoneStr)
            .input('did_number', sql.NVarChar, didNum)
            .input('user_id', sql.UniqueIdentifier, matchedUser?.id || null)
            .query(`
              IF OBJECT_ID('ivr_provider_agents', 'U') IS NOT NULL
              BEGIN
                MERGE ivr_provider_agents AS t
                USING (SELECT @agent_id AS agent_id) AS s ON t.agent_id = s.agent_id
                WHEN MATCHED THEN
                  UPDATE SET ext_no = ISNULL(@ext_no, ext_no),
                             name = @name,
                             phone = ISNULL(@phone, phone),
                             did_number = ISNULL(@did_number, did_number),
                             user_id = COALESCE(@user_id, user_id),
                             updated_at = GETUTCDATE()
                WHEN NOT MATCHED THEN
                  INSERT (agent_id, ext_no, name, phone, did_number, user_id)
                  VALUES (@agent_id, @ext_no, @name, @phone, @did_number, @user_id);
              END
            `)
            .catch(() => {});
        }
        syncedAgents++;
      }

      if (updatedUsers > 0) {
        invalidateCallAnalyticsCache();
        await invalidateDemoCache().catch(() => {});
      }

      lastAgentsSyncAt = Date.now();
      return { syncedAgents, updatedUsers };
    } finally {
      inflightAgentsSync = null;
    }
  })();

  return inflightAgentsSync;
}

/**
 * Sync DIDs, Call Flows, Note Statuses, Call Tags, Flow Tag Mappings, Allowed IPs,
 * Permission Groups, SMTP Configs, After-Call Actions, and Rules live from IVR Solutions.
 */
export async function syncLiveIvrSettingsToCrm(
  pool = getPool(),
  options: { force?: boolean; minIntervalMs?: number } = {}
): Promise<IvrSettingsSyncResult> {
  const minInterval = options.minIntervalMs ?? 60_000;
  if (!options.force && Date.now() - lastSettingsSyncAt < minInterval) {
    return {
      didsCount: 0,
      flowsCount: 0,
      noteStatusesCount: 0,
      callTagsCount: 0,
      flowMappingsCount: 0,
      allowedIpsCount: 0,
      permissionGroupsCount: 0,
      smtpCount: 0,
      afterCallActionsCount: 0,
      portalSynced: false,
    };
  }
  if (inflightSettingsSync) return inflightSettingsSync;

  inflightSettingsSync = (async () => {
    try {
      await ensureIvrSchema();
      const [providerDids, flows, portalSnap] = await Promise.all([
        ivrService.getDids().catch(() => []),
        ivrService.getCallFlows().catch(() => []),
        ivrPortalSyncService.fetchPortalSettingsSnapshot().catch(() => null),
      ]);

      let didsCount = 0;
      for (const d of providerDids || []) {
        const isStr = typeof d === 'string';
        const didNum = isStr ? d.trim() : String(d?.did_number || d?.did_no || d?.did || d?.number || '').trim();
        if (!didNum) continue;
        const label = isStr ? 'IVR Virtual Number' : String(d.label || d.did_alias || d.name || d.title || 'IVR Virtual Number');
        const region = isStr ? 'India' : String(d.region || d.circle || 'India');
        const scheduleJson = !isStr && d.settings ? JSON.stringify(d.settings) : null;

        await pool
          .request()
          .input('did_number', sql.NVarChar, didNum)
          .input('label', sql.NVarChar, label)
          .input('region', sql.NVarChar, region)
          .input('schedule_json', sql.NVarChar, scheduleJson)
          .query(`
            IF EXISTS (SELECT 1 FROM ivr_dids WHERE did_number = @did_number)
              UPDATE ivr_dids
              SET label = CASE WHEN label IS NULL OR label = '' OR label = 'IVR Virtual Number' THEN @label ELSE label END,
                  schedule_json = COALESCE(@schedule_json, schedule_json),
                  updated_at = GETUTCDATE()
              WHERE did_number = @did_number
            ELSE
              INSERT INTO ivr_dids (did_number, label, region, schedule_json)
              VALUES (@did_number, @label, @region, @schedule_json)
          `)
          .catch(() => {});
        didsCount++;
      }

      let flowsCount = 0;
      for (const f of flows || []) {
        const extId = String(f.id || f.flow_id || '').trim();
        const name = String(f.name || f.flow_name || f.title || `Flow ${extId}`).trim();
        if (!name) continue;
        await pool
          .request()
          .input('external_flow_id', sql.NVarChar, extId || name)
          .input('name', sql.NVarChar, name)
          .input('flow_type', sql.NVarChar, String(f.flow_type || f.type || 'basic').toLowerCase())
          .query(`
            IF EXISTS (SELECT 1 FROM ivr_call_flows WHERE external_flow_id = @external_flow_id OR name = @name)
              UPDATE ivr_call_flows
              SET name = @name, external_flow_id = @external_flow_id, updated_at = GETUTCDATE()
              WHERE external_flow_id = @external_flow_id OR name = @name
            ELSE
              INSERT INTO ivr_call_flows (external_flow_id, name, flow_type)
              VALUES (@external_flow_id, @name, @flow_type)
          `)
          .catch(() => {});
        flowsCount++;
      }

      let noteStatusesCount = 0;
      let callTagsCount = 0;
      let flowMappingsCount = 0;
      let allowedIpsCount = 0;
      let permissionGroupsCount = 0;
      let smtpCount = 0;
      let afterCallActionsCount = 0;
      let portalSynced = false;

      if (portalSnap) {
        portalSynced = true;
        const upsertRule = async (key: string, value: string, desc: string) => {
          await pool
            .request()
            .input('key', sql.NVarChar, key)
            .input('value', sql.NVarChar, value)
            .input('desc', sql.NVarChar, desc)
            .query(`
              IF EXISTS (SELECT 1 FROM settings WHERE [key] = @key)
                UPDATE settings SET value = @value, updated_at = GETUTCDATE() WHERE [key] = @key
              ELSE
                INSERT INTO settings (category, [key], value, data_type, description) VALUES ('ivr_rules', @key, @value, 'string', @desc)
            `);
        };

        await upsertRule('ivr_allow_all_ips', portalSnap.allowAllIps ? 'true' : 'false', 'Allow all agent IPs');
        await upsertRule('ivr_notifications_json', JSON.stringify(portalSnap.notifications), 'IVR notification rules');
        await upsertRule('ivr_daily_report_json', JSON.stringify(portalSnap.dailyReport), 'IVR daily report rules');
        await upsertRule('ivr_dedicated_agent_json', JSON.stringify(portalSnap.dedicatedAgent), 'IVR dedicated agent preferences');
        if (portalSnap.analysisPrompt) {
          await upsertRule('ivr_analysis_prompt', portalSnap.analysisPrompt, 'Call Analysis Prompt');
        }

        await pool.request().query("DELETE FROM ivr_note_statuses WHERE LOWER(LTRIM(RTRIM(status_name))) = 'new'");
        for (let i = 0; i < portalSnap.noteStatuses.length; i++) {
          const ns = portalSnap.noteStatuses[i];
          await pool
            .request()
            .input('status_name', sql.NVarChar, ns.statusName)
            .input('ask_datetime', sql.Bit, ns.askDatetime ? 1 : 0)
            .input('sort_order', sql.Int, i + 1)
            .query(`
              IF EXISTS (SELECT 1 FROM ivr_note_statuses WHERE status_name = @status_name)
                UPDATE ivr_note_statuses SET ask_datetime = @ask_datetime, sort_order = @sort_order, is_active = 1 WHERE status_name = @status_name
              ELSE
                INSERT INTO ivr_note_statuses (status_name, ask_datetime, sort_order) VALUES (@status_name, @ask_datetime, @sort_order)
            `);
          noteStatusesCount++;
        }

        for (const tag of portalSnap.callTags) {
          await pool
            .request()
            .input('tag_name', sql.NVarChar, tag.tagName)
            .query(`
              IF NOT EXISTS (SELECT 1 FROM ivr_call_tags WHERE tag_name = @tag_name)
                INSERT INTO ivr_call_tags (tag_name, color) VALUES (@tag_name, 'fuchsia')
            `);
          callTagsCount++;
        }

        for (const fm of portalSnap.flowTagMappings) {
          await pool
            .request()
            .input('flow_name', sql.NVarChar, fm.flowName)
            .input('missed_tag', sql.NVarChar, fm.missedTag || null)
            .input('connected_tag', sql.NVarChar, fm.connectedTag || null)
            .input('ivr_managed_tag', sql.NVarChar, fm.managedTag || null)
            .query(`
              MERGE ivr_flow_tag_mappings AS t
              USING (SELECT @flow_name AS flow_name) AS s ON t.flow_name = s.flow_name
              WHEN MATCHED THEN
                UPDATE SET missed_tag = @missed_tag, connected_tag = @connected_tag, ivr_managed_tag = @ivr_managed_tag, updated_at = GETUTCDATE()
              WHEN NOT MATCHED THEN
                INSERT (flow_name, missed_tag, connected_tag, ivr_managed_tag) VALUES (@flow_name, @missed_tag, @connected_tag, @ivr_managed_tag);
            `);
          flowMappingsCount++;
        }

        for (const ip of portalSnap.allowedIps) {
          await pool
            .request()
            .input('label', sql.NVarChar, ip.name)
            .input('ip_address', sql.NVarChar, ip.ip)
            .query(`
              IF NOT EXISTS (SELECT 1 FROM ivr_allowed_ips WHERE ip_address = @ip_address)
                INSERT INTO ivr_allowed_ips (label, ip_address) VALUES (@label, @ip_address)
            `);
          allowedIpsCount++;
        }

        for (const pg of portalSnap.permissionGroups) {
          await pool
            .request()
            .input('group_name', sql.NVarChar, pg.groupName)
            .query(`
              IF NOT EXISTS (SELECT 1 FROM ivr_permission_groups WHERE group_name = @group_name)
                INSERT INTO ivr_permission_groups (group_name, permissions_json) VALUES (@group_name, '{}')
            `);
          permissionGroupsCount++;
        }

        for (const smtp of portalSnap.smtpConfigs) {
          await pool
            .request()
            .input('name', sql.NVarChar, smtp.name)
            .input('host', sql.NVarChar, smtp.host)
            .input('username', sql.NVarChar, smtp.username)
            .input('encryption', sql.NVarChar, smtp.encryption || 'tls')
            .query(`
              IF NOT EXISTS (SELECT 1 FROM ivr_smtp_configs WHERE host = @host AND username = @username)
                INSERT INTO ivr_smtp_configs (name, host, port, username, encryption)
                VALUES (@name, @host, 587, @username, @encryption)
            `)
            .catch(() => {});
          smtpCount++;
        }

        for (const aca of portalSnap.afterCallActions) {
          await pool
            .request()
            .input('channel', sql.NVarChar, aca.channel)
            .input('trigger_event', sql.NVarChar, aca.triggerStatus)
            .input('action_type', sql.NVarChar, aca.actionType)
            .input('config_json', sql.NVarChar, JSON.stringify({ name: aca.name, status: aca.status }))
            .query(`
              IF NOT EXISTS (SELECT 1 FROM ivr_after_call_actions WHERE channel = @channel AND trigger_event = @trigger_event AND action_type = @action_type)
                INSERT INTO ivr_after_call_actions (channel, trigger_event, action_type, config_json)
                VALUES (@channel, @trigger_event, @action_type, @config_json)
            `)
            .catch(() => {});
          afterCallActionsCount++;
        }
      }

      lastSettingsSyncAt = Date.now();
      return {
        didsCount,
        flowsCount,
        noteStatusesCount,
        callTagsCount,
        flowMappingsCount,
        allowedIpsCount,
        permissionGroupsCount,
        smtpCount,
        afterCallActionsCount,
        portalSynced,
      };
    } catch (err: any) {
      logger.warn('syncLiveIvrSettingsToCrm warning', { error: err?.message });
      throw err;
    } finally {
      inflightSettingsSync = null;
    }
  })();

  return inflightSettingsSync;
}
