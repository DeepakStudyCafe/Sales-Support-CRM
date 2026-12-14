"use client";

import React, { useState, useEffect, useCallback } from 'react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Switch } from '@/components/ui/switch';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import api from '@/services/api';
import { toast } from 'sonner';
import {
  Plus,
  Trash2,
  Save,
  RefreshCw,
  Edit3,
  Copy,
  Check,
  KeyRound,
  Webhook,
  CheckCircle2,
  XCircle,
  ExternalLink,
  Variable,
} from 'lucide-react';

type SettingsSectionId =
  | 'allowed-ips'
  | 'agent-permission'
  | 'smtp'
  | 'call-notification'
  | 'note-status'
  | 'call-tags'
  | 'flow-tag-map'
  | 'analysis-prompt'
  | 'after-call-action'
  | 'daily-report'
  | 'dedicated-agent'
  | 'api-token';

const SETTINGS_NAV_ITEMS: Array<{ id: SettingsSectionId; label: string }> = [
  { id: 'allowed-ips', label: 'Allowed IP address for Agents' },
  { id: 'agent-permission', label: 'Agent permission' },
  { id: 'smtp', label: 'SMTP' },
  { id: 'call-notification', label: 'Call Notification' },
  { id: 'note-status', label: 'Call Note Status' },
  { id: 'call-tags', label: 'Call Tags' },
  { id: 'flow-tag-map', label: 'Map call tags and call flow' },
  { id: 'analysis-prompt', label: 'Call Analysis Prompt' },
  { id: 'after-call-action', label: 'After Call Action' },
  { id: 'daily-report', label: 'Daily Report' },
  { id: 'dedicated-agent', label: 'Dedicated Agent' },
  { id: 'api-token', label: 'API Token' },
];

const PERM_LABELS: Array<[string, string]> = [
  ['numberMasking', 'Number Masking'],
  ['showLiveCall', 'Show Live Call'],
  ['received', 'Received Logs'],
  ['managedByIvr', 'Managed by IVR'],
  ['showDialpad', 'Show Dialpad'],
  ['c2cShowLogs', 'Click2Call Show Logs'],
  ['showIncomingCallTracker', 'Incoming Call Tracker'],
  ['showOutgoingCall', 'Allow Outgoing Call'],
  ['showOutgoingLogs', 'Show Outgoing Logs'],
  ['showDialerCall', 'Allow Dialer Call'],
  ['showDialerLogs', 'Show Dialer Logs'],
  ['canRequestTranscripts', 'Request Transcripts'],
  ['showTranscripts', 'Show Transcripts'],
  ['canRequestAnalysis', 'Request Analysis'],
  ['showAnalysis', 'Show Analysis'],
  ['canExportCallLogs', 'Export Call Logs'],
];

const AFTER_CALL_SUBTABS: Record<string, string[]> = {
  'Incoming Calls': ['Received', 'Missed', 'Managed By Ivr'],
  'Outgoing Calls': ['Received', 'Missed'],
  'Dialer Calls': ['Customer Received', 'Customer Missed'],
  'Click To Calls': ['Customer Received', 'Customer Missed'],
  'Click Connect': ['Customer Received', 'Customer Missed'],
};

interface IvrPortalSettingsTabsProps {
  healthStatus?: any;
  webhookUrl?: string;
  isRegisteringWebhook?: boolean;
  copiedWebhook?: boolean;
  onRegisterWebhook?: () => void;
  onCopyWebhook?: () => void;
  onCheckHealth?: () => void;
  endpointsList?: Array<{ name: string; method: string; endpoint: string; params: string; purpose: string; status: string }>;
  syncSignal?: number;
}

/**
 * Matches the exact 12-item left vertical SETTINGS sidebar layout from the IVR Solutions dashboard
 * and backs every section dynamically against CRM database tables & live IVR portal synchronization.
 */
export function IvrPortalSettingsTabs({
  healthStatus,
  webhookUrl,
  isRegisteringWebhook,
  copiedWebhook,
  onRegisterWebhook,
  onCopyWebhook,
  onCheckHealth,
  endpointsList = [],
  syncSignal = 0,
}: IvrPortalSettingsTabsProps) {
  const [activeSection, setActiveSection] = useState<SettingsSectionId>('note-status');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [syncingAll, setSyncingAll] = useState(false);
  const [syncingStatuses, setSyncingStatuses] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const [rules, setRules] = useState<any>({
    allowAllIps: true,
    notifications: {},
    dailyReport: { enabled: false, sendTo: 'Only Admin', otherEmails: '' },
    dedicatedAgent: { enabled: false, preferences: { addedByAdmin: 1, incomingCall: 1, outgoingCall: 1, clickToCall: 1 } },
    mohEnabled: false,
    analysisPrompt: '',
  });
  const [gateway, setGateway] = useState<any>({
    apiBaseUrl: '',
    didNumber: '',
    hasToken: false,
    tokenMasked: '',
    webhookSecretConfigured: false,
    portalUrl: '',
    portalEmail: '',
    portalConfigured: false,
  });

  const [noteStatuses, setNoteStatuses] = useState<any[]>([]);
  const [callTags, setCallTags] = useState<any[]>([]);
  const [flowTagMappings, setFlowTagMappings] = useState<any[]>([]);
  const [flows, setFlows] = useState<any[]>([]);
  const [afterCallActions, setAfterCallActions] = useState<any[]>([]);
  const [allowedIps, setAllowedIps] = useState<any[]>([]);
  const [permissionGroups, setPermissionGroups] = useState<any[]>([]);
  const [variables, setVariables] = useState<any[]>([]);
  const [smtpConfigs, setSmtpConfigs] = useState<any[]>([]);
  const [ivrContacts, setIvrContacts] = useState<any[]>([]);

  // Inline create/edit states
  const [newStatus, setNewStatus] = useState({ status_name: '', ask_datetime: true });
  const [newTag, setNewTag] = useState('');
  const [newIp, setNewIp] = useState({ label: '', ip_address: '' });
  const [newVar, setNewVar] = useState({ var_key: '', default_value: '', description: '' });
  const [newAction, setNewAction] = useState({ channel: 'Incoming Calls', trigger_event: 'Received', action_type: 'Send Whatsapp' });
  const [newSmtp, setNewSmtp] = useState({ name: '', host: '', port: '587', username: '', encryption: 'tls', from_email: '' });
  const [newContact, setNewContact] = useState({ country_code: '+91', phone: '', name: '', dedicated_agent_ext: '', dedicated_agent_name: '' });
  const [credForm, setCredForm] = useState({
    portalUrl: '',
    portalEmail: '',
    portalPassword: '',
    apiBaseUrl: '',
    didNumber: '',
    token: '',
  });

  // Permission group modal editor
  const [permModalOpen, setPermModalOpen] = useState(false);
  const [editingPermGroup, setEditingPermGroup] = useState<any>(null);
  const [editingPermFlags, setEditingPermFlags] = useState<Record<string, any>>({});

  // After call action tabs
  const [acaChannel, setAcaChannel] = useState<string>('Incoming Calls');
  const [acaSubTrigger, setAcaSubTrigger] = useState<string>('Received');

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [psRes, flowRes, contactRes] = await Promise.all([
        api.get('/ivr/portal-settings'),
        api.get('/ivr/call-flows').catch(() => ({ data: { data: [] } })),
        api.get('/ivr/contacts').catch(() => ({ data: { data: [] } })),
      ]);
      const data = psRes.data?.data || {};
      if (data.rules) setRules(data.rules);
      if (data.gateway) {
        setGateway(data.gateway);
        setCredForm((prev) => ({
          ...prev,
          portalUrl: data.gateway.portalUrl || '',
          portalEmail: data.gateway.portalEmail || '',
          portalPassword: data.gateway.portalConfigured ? '********' : '',
          apiBaseUrl: data.gateway.apiBaseUrl || '',
          didNumber: data.gateway.didNumber || '',
          token: data.gateway.hasToken ? data.gateway.tokenMasked : '',
        }));
      }
      setNoteStatuses((data.noteStatuses || []).filter((s: any) => String(s.status_name || '').toLowerCase() !== 'new'));
      setCallTags(data.callTags || []);
      setFlowTagMappings(data.flowTagMappings || []);
      setAfterCallActions(data.afterCallActions || []);
      setAllowedIps(data.allowedIps || []);
      setPermissionGroups(data.permissionGroups || []);
      setVariables(data.variables || []);
      setSmtpConfigs(data.smtpConfigs || []);
      setFlows(flowRes.data?.data || []);
      setIvrContacts(contactRes.data?.data || []);
      if (data.schemaError) {
        toast.warning(`Database schema warning: ${data.schemaError}`);
      }
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to load IVR settings');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll, syncSignal]);

  const handleCopyText = (val: string, key: string, label: string) => {
    if (!val) return;
    navigator.clipboard.writeText(val);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1800);
    toast.success(`${label} copied`);
  };

  const saveRuleSettings = async (patch: any, msg = 'Settings saved') => {
    setSaving(true);
    try {
      await api.put('/ivr/portal-settings', patch);
      setRules((prev: any) => ({ ...prev, ...patch }));
      toast.success(msg);
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to save settings');
    } finally {
      setSaving(false);
    }
  };

  const handleSyncAllFromPortal = async () => {
    setSyncingAll(true);
    try {
      const res = await api.post('/ivr/portal/sync-all');
      toast.success(res.data?.message || 'Synced all settings directly from IVR Solutions');
      await loadAll();
    } catch (err: any) {
      if (err?.response?.status === 400) {
        setActiveSection('api-token');
      }
      toast.error(err?.response?.data?.message || 'Portal sync failed');
    } finally {
      setSyncingAll(false);
    }
  };

  const handleSyncNoteStatuses = async () => {
    setSyncingStatuses(true);
    try {
      const res = await api.post('/ivr/note-statuses/sync');
      toast.success(res.data?.message || 'Note statuses synced from IVR');
      await loadAll();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to sync note statuses');
    } finally {
      setSyncingStatuses(false);
    }
  };

  const handleAddNoteStatus = async () => {
    if (!newStatus.status_name.trim()) return;
    try {
      await api.post('/ivr/note-statuses', newStatus);
      setNewStatus({ status_name: '', ask_datetime: true });
      toast.success('Note status saved');
      await loadAll();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to save status');
    }
  };

  const handleToggleAskDatetime = async (row: any) => {
    try {
      await api.patch(`/ivr/note-statuses/${row.id}`, { ask_datetime: !row.ask_datetime });
      toast.success(`Ask Date/Time updated for "${row.status_name}"`);
      await loadAll();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to update status');
    }
  };

  const handleDeleteNoteStatus = async (id: string) => {
    try {
      await api.delete(`/ivr/note-statuses/${id}`);
      toast.success('Status removed');
      await loadAll();
    } catch {
      toast.error('Failed to remove status');
    }
  };

  const handleAddTag = async () => {
    if (!newTag.trim()) return;
    try {
      await api.post('/ivr/call-tags', { tag_name: newTag.trim() });
      setNewTag('');
      toast.success('Call tag saved');
      await loadAll();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to save tag');
    }
  };

  const handleDeleteTag = async (id: string) => {
    try {
      await api.delete(`/ivr/call-tags/${id}`);
      toast.success('Call tag removed');
      await loadAll();
    } catch {
      toast.error('Failed to delete tag');
    }
  };

  const saveFlowTagMappings = async () => {
    const flowNames = Array.from(
      new Set([
        ...flows.map((f: any) => String(f.name || '').trim()).filter(Boolean),
        ...flowTagMappings.map((m: any) => String(m.flow_name || '').trim()).filter(Boolean),
      ])
    );
    const payload = flowNames.map((fn) => {
      const m = flowTagMappings.find((x: any) => x.flow_name === fn);
      return {
        flow_name: fn,
        missed_tag: m?.missed_tag || null,
        connected_tag: m?.connected_tag || null,
        ivr_managed_tag: m?.ivr_managed_tag || null,
      };
    });
    setSaving(true);
    try {
      await api.put('/ivr/flow-tag-mappings', { mappings: payload });
      toast.success('Flow tag mappings saved');
      await loadAll();
    } catch {
      toast.error('Failed to save flow mappings');
    } finally {
      setSaving(false);
    }
  };

  const openPermEditor = (pg: any) => {
    let parsed: Record<string, any> = {};
    try {
      parsed = JSON.parse(pg.permissions_json || '{}');
    } catch {
      parsed = {};
    }
    setEditingPermGroup(pg);
    setEditingPermFlags(parsed);
    setPermModalOpen(true);
  };

  const savePermGroup = async () => {
    if (!editingPermGroup) return;
    setSaving(true);
    try {
      await api.put(`/ivr/permission-groups/${editingPermGroup.id}`, { permissions: editingPermFlags });
      toast.success(`Permission group "${editingPermGroup.group_name}" updated`);
      setPermModalOpen(false);
      await loadAll();
    } catch {
      toast.error('Failed to update permissions');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveCredentials = async () => {
    setSaving(true);
    try {
      await api.put('/ivr/portal-credentials', credForm);
      toast.success('IVR credentials updated in CRM database');
      onCheckHealth?.();
      await loadAll();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to save credentials');
    } finally {
      setSaving(false);
    }
  };

  const allMappedFlowNames = Array.from(
    new Set([
      ...flows.map((f: any) => String(f.name || '').trim()).filter(Boolean),
      ...flowTagMappings.map((m: any) => String(m.flow_name || '').trim()).filter(Boolean),
    ])
  ).sort((a, b) => a.localeCompare(b));

  const filteredAfterCallActions = afterCallActions.filter(
    (a) =>
      String(a.channel || '').toLowerCase() === acaChannel.toLowerCase() &&
      String(a.trigger_event || '').toLowerCase() === acaSubTrigger.toLowerCase()
  );

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 lg:grid-cols-[270px_minmax(0,1fr)] gap-5 items-start">
        {/* Exact 12-item Left SETTINGS Sidebar matching IVR Portal */}
        <Card className="border-border shadow-xs bg-card">
          <CardContent className="p-3">
            <div className="px-3 pt-1 pb-2 text-[11px] font-bold tracking-wider text-indigo-600 dark:text-indigo-400 uppercase">
              SETTINGS
            </div>
            <nav className="space-y-0.5" aria-label="IVR Settings Sections">
              {SETTINGS_NAV_ITEMS.map((item) => {
                const active = activeSection === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setActiveSection(item.id)}
                    className={`w-full text-left px-3.5 py-2 text-[13px] rounded-full transition-colors ${
                      active
                        ? 'bg-indigo-600 text-white font-semibold shadow-xs'
                        : 'text-foreground/85 hover:bg-muted/70 font-normal'
                    }`}
                  >
                    {item.label}
                  </button>
                );
              })}
            </nav>

            <div className="mt-4 pt-3 border-t border-border/70 px-1">
              <Button
                size="sm"
                variant="outline"
                onClick={handleSyncAllFromPortal}
                disabled={syncingAll}
                className="w-full h-8 text-xs gap-1.5 font-medium"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${syncingAll ? 'animate-spin' : ''}`} />
                {syncingAll ? 'Syncing All...' : 'Sync All from IVR'}
              </Button>
            </div>
          </CardContent>
        </Card>

        {/* Right Active Panel */}
        <div className="min-w-0">
          {loading ? (
            <Card className="border-border shadow-xs">
              <CardContent className="p-10 text-center text-xs text-muted-foreground">
                Loading IVR settings from database...
              </CardContent>
            </Card>
          ) : (
            <>
              {/* 1. Allowed IP address for Agents */}
              {activeSection === 'allowed-ips' && (
                <Card className="border-border shadow-xs">
                  <CardHeader className="pb-3 border-b">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <CardTitle className="text-base">Allowed IP address for Agents</CardTitle>
                        <CardDescription className="text-xs">
                          Restrict agent web panel & softphone login to trusted office IPs
                        </CardDescription>
                      </div>
                      <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
                        <span>Allow All IPs</span>
                        <Switch
                          checked={Boolean(rules.allowAllIps)}
                          onCheckedChange={(v) => saveRuleSettings({ allowAllIps: v }, v ? 'All IPs allowed' : 'IP whitelist enforced')}
                        />
                      </label>
                    </div>
                  </CardHeader>
                  <CardContent className="pt-4 space-y-4">
                    <div className="flex flex-wrap gap-2">
                      <Input
                        placeholder="Location Label (e.g. Delhi Office)"
                        value={newIp.label}
                        onChange={(e) => setNewIp({ ...newIp, label: e.target.value })}
                        className="h-9 text-xs max-w-[220px]"
                      />
                      <Input
                        placeholder="IPv4 / CIDR (e.g. 103.21.58.1)"
                        value={newIp.ip_address}
                        onChange={(e) => setNewIp({ ...newIp, ip_address: e.target.value })}
                        className="h-9 text-xs font-mono max-w-[220px]"
                      />
                      <Button
                        size="sm"
                        className="h-9 gap-1 text-xs"
                        onClick={async () => {
                          if (!newIp.label || !newIp.ip_address) return;
                          await api.post('/ivr/allowed-ips', newIp);
                          setNewIp({ label: '', ip_address: '' });
                          toast.success('Allowed IP saved');
                          await loadAll();
                        }}
                      >
                        <Plus className="h-3.5 w-3.5" /> Add IP
                      </Button>
                    </div>

                    <div className="border rounded-lg overflow-hidden">
                      <table className="w-full text-xs text-left">
                        <thead className="bg-muted/50 border-b text-muted-foreground">
                          <tr>
                            <th className="py-2.5 px-3 font-semibold">Name</th>
                            <th className="py-2.5 px-3 font-semibold">IP</th>
                            <th className="py-2.5 px-3 font-semibold text-right">Action</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y">
                          {allowedIps.length === 0 ? (
                            <tr>
                              <td colSpan={3} className="py-6 text-center text-muted-foreground">
                                No IP restrictions configured — all IPs are currently permitted.
                              </td>
                            </tr>
                          ) : (
                            allowedIps.map((ip) => (
                              <tr key={ip.id} className="hover:bg-muted/20">
                                <td className="py-2.5 px-3 font-medium">{ip.label}</td>
                                <td className="py-2.5 px-3 font-mono">{ip.ip_address}</td>
                                <td className="py-2.5 px-3 text-right">
                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    className="h-7 w-7 p-0 text-rose-600"
                                    onClick={async () => {
                                      await api.delete(`/ivr/allowed-ips/${ip.id}`);
                                      toast.success('IP removed');
                                      await loadAll();
                                    }}
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </Button>
                                </td>
                              </tr>
                            ))
                          )}
                        </tbody>
                      </table>
                    </div>
                  </CardContent>
                </Card>
              )}

              {/* 2. Agent permission */}
              {activeSection === 'agent-permission' && (
                <Card className="border-border shadow-xs">
                  <CardHeader className="pb-3 border-b">
                    <CardTitle className="text-base">Agent Permission Group</CardTitle>
                    <CardDescription className="text-xs">
                      Configure visibility and call capability permissions for agent groups
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="pt-4">
                    <div className="border rounded-lg overflow-hidden">
                      <table className="w-full text-xs text-left">
                        <thead className="bg-muted/50 border-b text-muted-foreground">
                          <tr>
                            <th className="py-2.5 px-3 font-semibold">Permission Name</th>
                            <th className="py-2.5 px-3 font-semibold text-right">Action</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y">
                          {permissionGroups.length === 0 ? (
                            <tr>
                              <td colSpan={2} className="py-6 text-center text-muted-foreground">
                                No permission groups found. Click &quot;Sync All from IVR&quot; to fetch groups.
                              </td>
                            </tr>
                          ) : (
                            permissionGroups.map((pg) => (
                              <tr key={pg.id} className="hover:bg-muted/20">
                                <td className="py-3 px-3 font-semibold capitalize">{pg.group_name}</td>
                                <td className="py-3 px-3 text-right">
                                  <Button
                                    size="sm"
                                    className="h-7 px-3 text-xs gap-1 bg-indigo-600 hover:bg-indigo-700 text-white"
                                    onClick={() => openPermEditor(pg)}
                                  >
                                    <Edit3 className="h-3 w-3" /> Edit
                                  </Button>
                                </td>
                              </tr>
                            ))
                          )}
                        </tbody>
                      </table>
                    </div>
                  </CardContent>
                </Card>
              )}

              {/* 3. SMTP */}
              {activeSection === 'smtp' && (
                <Card className="border-border shadow-xs">
                  <CardHeader className="pb-3 border-b">
                    <CardTitle className="text-base">SMTP</CardTitle>
                    <CardDescription className="text-xs">
                      Mail servers used for IVR call notifications and automated daily reports
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="pt-4 space-y-4">
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <Input placeholder="Name" value={newSmtp.name} onChange={(e) => setNewSmtp({ ...newSmtp, name: e.target.value })} className="h-9 text-xs" />
                      <Input placeholder="SMTP Host" value={newSmtp.host} onChange={(e) => setNewSmtp({ ...newSmtp, host: e.target.value })} className="h-9 text-xs font-mono" />
                      <Input placeholder="Username" value={newSmtp.username} onChange={(e) => setNewSmtp({ ...newSmtp, username: e.target.value })} className="h-9 text-xs" />
                      <Input placeholder="Port (587)" value={newSmtp.port} onChange={(e) => setNewSmtp({ ...newSmtp, port: e.target.value })} className="h-9 text-xs font-mono" />
                      <Select value={newSmtp.encryption} onValueChange={(v) => setNewSmtp({ ...newSmtp, encryption: v })}>
                        <SelectTrigger className="h-9 text-xs">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="tls">TLS</SelectItem>
                          <SelectItem value="ssl">SSL</SelectItem>
                          <SelectItem value="none">None</SelectItem>
                        </SelectContent>
                      </Select>
                      <Button
                        size="sm"
                        className="h-9 text-xs gap-1"
                        onClick={async () => {
                          if (!newSmtp.name || !newSmtp.host || !newSmtp.username) return;
                          await api.post('/ivr/smtp-configs', newSmtp);
                          setNewSmtp({ name: '', host: '', port: '587', username: '', encryption: 'tls', from_email: '' });
                          toast.success('SMTP profile saved');
                          await loadAll();
                        }}
                      >
                        <Plus className="h-3.5 w-3.5" /> Add SMTP
                      </Button>
                    </div>

                    <div className="border rounded-lg overflow-hidden">
                      <table className="w-full text-xs text-left">
                        <thead className="bg-muted/50 border-b text-muted-foreground">
                          <tr>
                            <th className="py-2.5 px-3 font-semibold">Name</th>
                            <th className="py-2.5 px-3 font-semibold">SMTP</th>
                            <th className="py-2.5 px-3 font-semibold">Username</th>
                            <th className="py-2.5 px-3 font-semibold">Encryption</th>
                            <th className="py-2.5 px-3 font-semibold">Status</th>
                            <th className="py-2.5 px-3 font-semibold text-right">Action</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y">
                          {smtpConfigs.length === 0 ? (
                            <tr>
                              <td colSpan={6} className="py-6 text-center text-muted-foreground">
                                No custom IVR SMTP profiles configured.
                              </td>
                            </tr>
                          ) : (
                            smtpConfigs.map((s) => (
                              <tr key={s.id} className="hover:bg-muted/20">
                                <td className="py-2.5 px-3 font-medium">{s.name}</td>
                                <td className="py-2.5 px-3 font-mono">{s.host}:{s.port}</td>
                                <td className="py-2.5 px-3">{s.username}</td>
                                <td className="py-2.5 px-3 uppercase">{s.encryption}</td>
                                <td className="py-2.5 px-3">
                                  <Badge variant="outline" className="text-[10px] bg-emerald-50 text-emerald-700 border-emerald-200">Active</Badge>
                                </td>
                                <td className="py-2.5 px-3 text-right">
                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    className="h-7 w-7 p-0 text-rose-600"
                                    onClick={async () => {
                                      await api.delete(`/ivr/smtp-configs/${s.id}`);
                                      await loadAll();
                                    }}
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </Button>
                                </td>
                              </tr>
                            ))
                          )}
                        </tbody>
                      </table>
                    </div>
                  </CardContent>
                </Card>
              )}

              {/* 4. Call Notification */}
              {activeSection === 'call-notification' && (
                <Card className="border-border shadow-xs">
                  <CardHeader className="pb-3 border-b">
                    <CardTitle className="text-base">Call Notification</CardTitle>
                    <CardDescription className="text-xs">
                      Alert routing synced from IVR call notification triggers
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="pt-4 space-y-3">
                    {(
                      [
                        ['missed', 'Missed Call', ['Dept Agent', 'Related Agent', 'All Agents', 'Only Admin']],
                        ['received', 'Received Call', ['Related Agent', 'All Agents', 'Dept Agent', 'Only Admin']],
                        ['managed_by_ivr', 'Managed by IVR', ['Dept Agent', 'Related Agent', 'All Agents', 'Only Admin']],
                        ['ai_conversation', 'AI Conversation', ['All Agents', 'Only Admin']],
                      ] as const
                    ).map(([key, title, targets]) => {
                      const cfg = rules.notifications?.[key] || { enabled: false, sendTo: targets[0], channel: 'Email' };
                      return (
                        <div key={key} className="grid grid-cols-1 sm:grid-cols-12 items-center gap-3 p-3.5 rounded-lg border bg-muted/15">
                          <div className="sm:col-span-4 flex items-center gap-3">
                            <Switch
                              checked={Boolean(cfg.enabled)}
                              onCheckedChange={(v) =>
                                setRules((prev: any) => ({
                                  ...prev,
                                  notifications: { ...prev.notifications, [key]: { ...cfg, enabled: v } },
                                }))
                              }
                            />
                            <span className="text-xs font-semibold">{title}</span>
                          </div>
                          <div className="sm:col-span-5">
                            <Select
                              value={cfg.sendTo || targets[0]}
                              onValueChange={(v) =>
                                setRules((prev: any) => ({
                                  ...prev,
                                  notifications: { ...prev.notifications, [key]: { ...cfg, sendTo: v } },
                                }))
                              }
                            >
                              <SelectTrigger className="h-8 text-xs">
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                {targets.map((t) => (
                                  <SelectItem key={t} value={t}>{t}</SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          </div>
                          <div className="sm:col-span-3">
                            <Badge variant="outline" className="text-[11px] font-normal">
                              {cfg.channel || 'Email'}
                            </Badge>
                          </div>
                        </div>
                      );
                    })}
                    <div className="pt-2">
                      <Button size="sm" disabled={saving} onClick={() => saveRuleSettings({ notifications: rules.notifications })} className="gap-1.5 text-xs">
                        <Save className="h-3.5 w-3.5" /> Save Notification Settings
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              )}

              {/* 5. Call Note Status — exact IVR table & Sync from IVR */}
              {activeSection === 'note-status' && (
                <Card className="border-border shadow-xs">
                  <CardHeader className="pb-3 border-b">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <CardTitle className="text-base">Call Note Status ({noteStatuses.length})</CardTitle>
                        <CardDescription className="text-xs">
                          Live call remark statuses & Follow-up Date/Time prompts synced from IVR Solutions
                        </CardDescription>
                      </div>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={syncingStatuses}
                        onClick={handleSyncNoteStatuses}
                        className="h-8 gap-1.5 text-xs"
                      >
                        <RefreshCw className={`h-3.5 w-3.5 ${syncingStatuses ? 'animate-spin' : ''}`} />
                        {syncingStatuses ? 'Syncing...' : 'Sync from IVR'}
                      </Button>
                    </div>
                  </CardHeader>
                  <CardContent className="pt-4 space-y-4">
                    <div className="flex flex-wrap items-center gap-2">
                      <Input
                        placeholder="Add New Status Name..."
                        value={newStatus.status_name}
                        onChange={(e) => setNewStatus({ ...newStatus, status_name: e.target.value })}
                        className="h-9 text-xs flex-1 min-w-[200px] max-w-xs"
                      />
                      <label className="flex items-center gap-1.5 text-xs border rounded-md px-3 h-9 bg-muted/20 cursor-pointer">
                        <Switch
                          checked={newStatus.ask_datetime}
                          onCheckedChange={(v) => setNewStatus({ ...newStatus, ask_datetime: v })}
                        />
                        <span>Ask Date/Time</span>
                      </label>
                      <Button size="sm" onClick={handleAddNoteStatus} className="h-9 gap-1 text-xs">
                        <Plus className="h-3.5 w-3.5" /> Add Status
                      </Button>
                    </div>

                    <div className="border rounded-lg overflow-hidden">
                      <table className="w-full text-xs text-left">
                        <thead className="bg-muted/50 border-b text-muted-foreground">
                          <tr>
                            <th className="py-2.5 px-3 font-semibold">Status Name</th>
                            <th className="py-2.5 px-3 font-semibold w-36">Ask Date/Time</th>
                            <th className="py-2.5 px-3 font-semibold w-24 text-right">Action</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y">
                          {noteStatuses.map((ns) => (
                            <tr key={ns.id} className="hover:bg-muted/20 odd:bg-muted/10">
                              <td className="py-2.5 px-3 font-medium text-foreground">{ns.status_name}</td>
                              <td className="py-2.5 px-3">
                                <button
                                  type="button"
                                  onClick={() => handleToggleAskDatetime(ns)}
                                  className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold border transition-colors ${
                                    ns.ask_datetime
                                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100'
                                      : 'bg-slate-100 text-slate-600 border-slate-200 hover:bg-slate-200'
                                  }`}
                                  title="Click to toggle Ask Date/Time"
                                >
                                  {ns.ask_datetime ? 'Yes' : 'No'}
                                </button>
                              </td>
                              <td className="py-2.5 px-3 text-right">
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  className="h-7 w-7 p-0 text-rose-600"
                                  onClick={() => handleDeleteNoteStatus(ns.id)}
                                  title="Delete Status"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </Button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </CardContent>
                </Card>
              )}

              {/* 6. Call Tags */}
              {activeSection === 'call-tags' && (
                <Card className="border-border shadow-xs">
                  <CardHeader className="pb-3 border-b">
                    <CardTitle className="text-base">Call Tags ({callTags.length})</CardTitle>
                    <CardDescription className="text-xs">
                      Manage call classification tags synced with IVR Solutions
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="pt-4 space-y-4">
                    <div className="flex gap-2">
                      <Input
                        placeholder="Add Call Tag (e.g. Demo)"
                        value={newTag}
                        onChange={(e) => setNewTag(e.target.value)}
                        className="h-9 text-xs max-w-xs"
                      />
                      <Button size="sm" onClick={handleAddTag} className="h-9 gap-1 text-xs">
                        <Plus className="h-3.5 w-3.5" /> Add Tag
                      </Button>
                    </div>
                    <div className="border rounded-lg overflow-hidden">
                      <table className="w-full text-xs text-left">
                        <thead className="bg-muted/50 border-b text-muted-foreground">
                          <tr>
                            <th className="py-2.5 px-3 font-semibold">Tag Name</th>
                            <th className="py-2.5 px-3 font-semibold text-right">Action</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y">
                          {callTags.length === 0 ? (
                            <tr>
                              <td colSpan={2} className="py-6 text-center text-muted-foreground">
                                No call tags configured.
                              </td>
                            </tr>
                          ) : (
                            callTags.map((t) => (
                              <tr key={t.id} className="hover:bg-muted/20">
                                <td className="py-2.5 px-3">
                                  <Badge variant="outline" className="bg-fuchsia-50 text-fuchsia-700 border-fuchsia-200 text-xs">
                                    {t.tag_name}
                                  </Badge>
                                </td>
                                <td className="py-2.5 px-3 text-right">
                                  <Button size="sm" variant="ghost" className="h-7 w-7 p-0 text-rose-600" onClick={() => handleDeleteTag(t.id)}>
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </Button>
                                </td>
                              </tr>
                            ))
                          )}
                        </tbody>
                      </table>
                    </div>
                  </CardContent>
                </Card>
              )}

              {/* 7. Map call tags and call flow */}
              {activeSection === 'flow-tag-map' && (
                <Card className="border-border shadow-xs">
                  <CardHeader className="pb-3 border-b">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <CardTitle className="text-base">Map call tags and call flow</CardTitle>
                        <CardDescription className="text-xs">
                          Assign automatic tags per Call Flow for Missed, Connected, and Managed by IVR outcomes
                        </CardDescription>
                      </div>
                      <Button size="sm" disabled={saving} onClick={saveFlowTagMappings} className="h-8 gap-1.5 text-xs">
                        <Save className="h-3.5 w-3.5" /> Save Settings
                      </Button>
                    </div>
                  </CardHeader>
                  <CardContent className="p-0">
                    <div className="overflow-x-auto">
                      <table className="w-full text-xs text-left">
                        <thead className="bg-muted/50 border-b text-muted-foreground">
                          <tr>
                            <th className="py-2.5 px-3 font-semibold">Flow Name</th>
                            <th className="py-2.5 px-3 font-semibold">Missed</th>
                            <th className="py-2.5 px-3 font-semibold">Connected</th>
                            <th className="py-2.5 px-3 font-semibold">Managed by Ivr</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y">
                          {allMappedFlowNames.length === 0 ? (
                            <tr>
                              <td colSpan={4} className="py-6 text-center text-muted-foreground">
                                No Call Flows found yet. Click &quot;Sync All from IVR&quot; to import IVR call flows.
                              </td>
                            </tr>
                          ) : (
                            allMappedFlowNames.map((fn) => {
                              const current = flowTagMappings.find((m: any) => m.flow_name === fn) || {
                                flow_name: fn,
                                missed_tag: '',
                                connected_tag: '',
                                ivr_managed_tag: '',
                              };
                              const updateCol = (field: string, val: string) => {
                                const cleaned = val === '__none__' ? '' : val;
                                setFlowTagMappings((prev) => {
                                  const idx = prev.findIndex((x) => x.flow_name === fn);
                                  if (idx >= 0) {
                                    const copy = [...prev];
                                    copy[idx] = { ...copy[idx], [field]: cleaned };
                                    return copy;
                                  }
                                  return [...prev, { flow_name: fn, missed_tag: '', connected_tag: '', ivr_managed_tag: '', [field]: cleaned }];
                                });
                              };
                              return (
                                <tr key={fn} className="hover:bg-muted/20">
                                  <td className="py-2.5 px-3 font-medium">{fn}</td>
                                  {(['missed_tag', 'connected_tag', 'ivr_managed_tag'] as const).map((field) => (
                                    <td key={field} className="py-2 px-3">
                                      <Select value={current[field] || '__none__'} onValueChange={(v) => updateCol(field, v)}>
                                        <SelectTrigger className="h-8 text-xs min-w-[120px]">
                                          <SelectValue placeholder="Select" />
                                        </SelectTrigger>
                                        <SelectContent>
                                          <SelectItem value="__none__">Select</SelectItem>
                                          {callTags.map((t) => (
                                            <SelectItem key={t.id} value={t.tag_name}>
                                              {t.tag_name}
                                            </SelectItem>
                                          ))}
                                        </SelectContent>
                                      </Select>
                                    </td>
                                  ))}
                                </tr>
                              );
                            })
                          )}
                        </tbody>
                      </table>
                    </div>
                  </CardContent>
                </Card>
              )}

              {/* 8. Call Analysis Prompt */}
              {activeSection === 'analysis-prompt' && (
                <Card className="border-border shadow-xs">
                  <CardHeader className="pb-3 border-b">
                    <CardTitle className="text-base">Call Analysis Prompt</CardTitle>
                    <CardDescription className="text-xs">
                      Custom AI evaluation prompt synced with IVR Solutions for call transcript analysis
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="pt-4 space-y-3">
                    <Textarea
                      rows={12}
                      value={rules.analysisPrompt || ''}
                      onChange={(e) => setRules((prev: any) => ({ ...prev, analysisPrompt: e.target.value }))}
                      className="text-xs font-mono leading-relaxed"
                      placeholder="Enter your custom call analysis prompt here..."
                    />
                    <Button
                      size="sm"
                      disabled={saving}
                      onClick={() => saveRuleSettings({ analysisPrompt: rules.analysisPrompt }, 'Call Analysis Prompt saved')}
                      className="gap-1.5 text-xs"
                    >
                      <Save className="h-3.5 w-3.5" /> Save Prompt
                    </Button>
                  </CardContent>
                </Card>
              )}

              {/* 9. After Call Action — exact multi-channel & sub-trigger layout */}
              {activeSection === 'after-call-action' && (
                <Card className="border-border shadow-xs">
                  <CardHeader className="pb-3 border-b">
                    <CardTitle className="text-base">After Call Action</CardTitle>
                    <CardDescription className="text-xs">
                      Automated webhook, WhatsApp, email & SMS triggers executed after calls complete
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="pt-4 space-y-4">
                    <Tabs
                      value={acaChannel}
                      onValueChange={(ch) => {
                        setAcaChannel(ch);
                        const firstSub = AFTER_CALL_SUBTABS[ch]?.[0] || 'Received';
                        setAcaSubTrigger(firstSub);
                        setNewAction((p) => ({ ...p, channel: ch, trigger_event: firstSub }));
                      }}
                    >
                      <TabsList className="w-fit flex flex-wrap justify-start gap-1">
                        {Object.keys(AFTER_CALL_SUBTABS).map((ch) => (
                          <TabsTrigger key={ch} value={ch} className="text-xs">
                            {ch}
                          </TabsTrigger>
                        ))}
                      </TabsList>
                    </Tabs>

                    <div className="flex flex-wrap gap-1.5 border-b pb-2.5">
                      {(AFTER_CALL_SUBTABS[acaChannel] || ['Received', 'Missed']).map((sub) => (
                        <button
                          key={sub}
                          type="button"
                          onClick={() => {
                            setAcaSubTrigger(sub);
                            setNewAction((p) => ({ ...p, channel: acaChannel, trigger_event: sub }));
                          }}
                          className={`px-3 py-1 rounded-full text-xs font-medium border transition-colors ${
                            acaSubTrigger === sub
                              ? 'bg-indigo-600 text-white border-indigo-600'
                              : 'bg-muted/40 text-muted-foreground hover:bg-muted border-border'
                          }`}
                        >
                          {sub}
                        </button>
                      ))}
                    </div>

                    <div className="flex flex-wrap gap-2">
                      <Select
                        value={newAction.action_type}
                        onValueChange={(v) => setNewAction({ ...newAction, action_type: v })}
                      >
                        <SelectTrigger className="h-9 w-48 text-xs">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="Send Whatsapp">Send WhatsApp</SelectItem>
                          <SelectItem value="Webhook">Hit Webhook URL</SelectItem>
                          <SelectItem value="Send Email">Send Email</SelectItem>
                          <SelectItem value="Send SMS">Send SMS</SelectItem>
                        </SelectContent>
                      </Select>
                      <Button
                        size="sm"
                        className="h-9 gap-1 text-xs"
                        onClick={async () => {
                          await api.post('/ivr/after-call-actions', {
                            channel: acaChannel,
                            trigger_event: acaSubTrigger,
                            action_type: newAction.action_type,
                          });
                          toast.success('After-call action rule added');
                          await loadAll();
                        }}
                      >
                        <Plus className="h-3.5 w-3.5" /> Add Action
                      </Button>
                    </div>

                    <div className="border rounded-lg overflow-hidden">
                      <table className="w-full text-xs text-left">
                        <thead className="bg-muted/50 border-b text-muted-foreground">
                          <tr>
                            <th className="py-2.5 px-3 font-semibold">Name</th>
                            <th className="py-2.5 px-3 font-semibold">Action Type</th>
                            <th className="py-2.5 px-3 font-semibold">Status</th>
                            <th className="py-2.5 px-3 font-semibold text-right">Action</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y">
                          {filteredAfterCallActions.length === 0 ? (
                            <tr>
                              <td colSpan={4} className="py-6 text-center text-muted-foreground">
                                No rules configured for {acaChannel} ({acaSubTrigger}).
                              </td>
                            </tr>
                          ) : (
                            filteredAfterCallActions.map((a) => (
                              <tr key={a.id} className="hover:bg-muted/20">
                                <td className="py-2.5 px-3 font-medium">{a.channel} — {a.trigger_event}</td>
                                <td className="py-2.5 px-3">
                                  <Badge variant="outline" className="text-[10px]">{a.action_type}</Badge>
                                </td>
                                <td className="py-2.5 px-3">
                                  <Badge variant="outline" className="text-[10px] bg-emerald-50 text-emerald-700 border-emerald-200">Active</Badge>
                                </td>
                                <td className="py-2.5 px-3 text-right">
                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    className="h-7 w-7 p-0 text-rose-600"
                                    onClick={async () => {
                                      await api.delete(`/ivr/after-call-actions/${a.id}`);
                                      await loadAll();
                                    }}
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </Button>
                                </td>
                              </tr>
                            ))
                          )}
                        </tbody>
                      </table>
                    </div>

                    {/* System Variables reference helper */}
                    <div className="pt-2 border-t space-y-2">
                      <div className="text-xs font-semibold flex items-center gap-1.5 text-muted-foreground">
                        <Variable className="h-3.5 w-3.5" /> Dynamic Action Variables ({variables.length})
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {variables.map((v) => (
                          <code key={v.id} className="px-2 py-0.5 rounded bg-muted text-[11px] font-mono">
                            {`{{${v.var_key}}}`}
                          </code>
                        ))}
                      </div>
                    </div>
                  </CardContent>
                </Card>
              )}

              {/* 10. Daily Report */}
              {activeSection === 'daily-report' && (
                <Card className="border-border shadow-xs">
                  <CardHeader className="pb-3 border-b">
                    <CardTitle className="text-base">Daily Report</CardTitle>
                    <CardDescription className="text-xs">
                      Automated end-of-day call summary report delivery settings
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="pt-4 space-y-4 max-w-lg text-xs">
                    <label className="flex items-center justify-between p-3 rounded-lg border bg-muted/15 cursor-pointer">
                      <span className="font-semibold">Send Daily Report</span>
                      <Switch
                        checked={Boolean(rules.dailyReport?.enabled)}
                        onCheckedChange={(v) => setRules((prev: any) => ({ ...prev, dailyReport: { ...prev.dailyReport, enabled: v } }))}
                      />
                    </label>
                    <div>
                      <Label className="text-xs mb-1 block">Send Report To</Label>
                      <Select
                        value={rules.dailyReport?.sendTo || 'Only Admin'}
                        onValueChange={(v) => setRules((prev: any) => ({ ...prev, dailyReport: { ...prev.dailyReport, sendTo: v } }))}
                      >
                        <SelectTrigger className="h-9 text-xs">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="Only Admin">Only Admin</SelectItem>
                          <SelectItem value="Admin & Other">Admin &amp; Other</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <div>
                      <Label className="text-xs mb-1 block">Other Emails (comma separated)</Label>
                      <Input
                        value={rules.dailyReport?.otherEmails || ''}
                        onChange={(e) => setRules((prev: any) => ({ ...prev, dailyReport: { ...prev.dailyReport, otherEmails: e.target.value } }))}
                        placeholder="manager@company.com, ops@company.com"
                        className="h-9 text-xs"
                      />
                    </div>
                    <Button size="sm" disabled={saving} onClick={() => saveRuleSettings({ dailyReport: rules.dailyReport })} className="gap-1.5 text-xs">
                      <Save className="h-3.5 w-3.5" /> Save Daily Report
                    </Button>
                  </CardContent>
                </Card>
              )}

              {/* 11. Dedicated Agent */}
              {activeSection === 'dedicated-agent' && (
                <Card className="border-border shadow-xs">
                  <CardHeader className="pb-3 border-b">
                    <CardTitle className="text-base">Dedicated Agent</CardTitle>
                    <CardDescription className="text-xs">
                      Sticky agent routing priority & customer-to-agent assignments
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="pt-4 space-y-4">
                    <div className="max-w-lg space-y-3">
                      <label className="flex items-center justify-between p-3 rounded-lg border bg-muted/15 cursor-pointer">
                        <span className="text-xs font-semibold">Dedicated Agent Routing</span>
                        <Switch
                          checked={Boolean(rules.dedicatedAgent?.enabled)}
                          onCheckedChange={(v) => setRules((prev: any) => ({ ...prev, dedicatedAgent: { ...prev.dedicatedAgent, enabled: v } }))}
                        />
                      </label>
                      <div className="grid grid-cols-2 gap-3 text-xs">
                        {(
                          [
                            ['addedByAdmin', 'Added By Admin'],
                            ['incomingCall', 'Incoming Call'],
                            ['outgoingCall', 'Outgoing Call'],
                            ['clickToCall', 'Click To Call'],
                          ] as const
                        ).map(([k, lbl]) => (
                          <div key={k} className="p-2.5 rounded-lg border bg-card">
                            <Label className="text-[11px] text-muted-foreground block mb-1">{lbl} Priority</Label>
                            <Select
                              value={String(rules.dedicatedAgent?.preferences?.[k] || 1)}
                              onValueChange={(v) =>
                                setRules((prev: any) => ({
                                  ...prev,
                                  dedicatedAgent: {
                                    ...prev.dedicatedAgent,
                                    preferences: { ...prev.dedicatedAgent?.preferences, [k]: Number(v) },
                                  },
                                }))
                              }
                            >
                              <SelectTrigger className="h-8 text-xs">
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                {[1, 2, 3, 4, 5].map((n) => (
                                  <SelectItem key={n} value={String(n)}>Priority {n}</SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          </div>
                        ))}
                      </div>
                      <Button size="sm" disabled={saving} onClick={() => saveRuleSettings({ dedicatedAgent: rules.dedicatedAgent })} className="gap-1.5 text-xs">
                        <Save className="h-3.5 w-3.5" /> Save Dedicated Agent Settings
                      </Button>
                    </div>

                    <div className="border-t pt-4 space-y-3">
                      <div className="text-xs font-semibold">Contact-to-Dedicated Agent Mapping ({ivrContacts.length})</div>
                      <div className="flex flex-wrap gap-2">
                        <Input placeholder="Phone (+91...)" value={newContact.phone} onChange={(e) => setNewContact({ ...newContact, phone: e.target.value })} className="h-9 text-xs max-w-[170px]" />
                        <Input placeholder="Contact Name" value={newContact.name} onChange={(e) => setNewContact({ ...newContact, name: e.target.value })} className="h-9 text-xs max-w-[170px]" />
                        <Input placeholder="Agent Name" value={newContact.dedicated_agent_name} onChange={(e) => setNewContact({ ...newContact, dedicated_agent_name: e.target.value })} className="h-9 text-xs max-w-[160px]" />
                        <Button
                          size="sm"
                          className="h-9 gap-1 text-xs"
                          onClick={async () => {
                            if (!newContact.phone) return;
                            await api.post('/ivr/contacts', newContact);
                            setNewContact({ country_code: '+91', phone: '', name: '', dedicated_agent_ext: '', dedicated_agent_name: '' });
                            toast.success('Dedicated agent mapping saved');
                            await loadAll();
                          }}
                        >
                          <Plus className="h-3.5 w-3.5" /> Assign
                        </Button>
                      </div>
                      {ivrContacts.length > 0 && (
                        <div className="border rounded-lg overflow-hidden">
                          <table className="w-full text-xs text-left">
                            <thead className="bg-muted/50 border-b text-muted-foreground">
                              <tr>
                                <th className="py-2 px-3">Phone</th>
                                <th className="py-2 px-3">Name</th>
                                <th className="py-2 px-3">Dedicated Agent</th>
                                <th className="py-2 px-3 text-right">Action</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y">
                              {ivrContacts.map((ct) => (
                                <tr key={ct.id}>
                                  <td className="py-2 px-3 font-mono">{ct.phone}</td>
                                  <td className="py-2 px-3">{ct.name || '-'}</td>
                                  <td className="py-2 px-3">{ct.dedicated_agent_name || '-'}</td>
                                  <td className="py-2 px-3 text-right">
                                    <Button
                                      size="sm"
                                      variant="ghost"
                                      className="h-7 w-7 p-0 text-rose-600"
                                      onClick={async () => {
                                        await api.delete(`/ivr/contacts/${ct.id}`);
                                        await loadAll();
                                      }}
                                    >
                                      <Trash2 className="h-3.5 w-3.5" />
                                    </Button>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>
                  </CardContent>
                </Card>
              )}

              {/* 12. API Token, Gateway, Portal Sync Credentials & Webhooks */}
              {activeSection === 'api-token' && (
                <div className="space-y-4">
                  <Card className="border-border shadow-xs">
                    <CardHeader className="pb-3 border-b">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <CardTitle className="text-base flex items-center gap-2">
                            <KeyRound className="h-4 w-4 text-indigo-600" /> API Token &amp; IVR Portal Connection
                          </CardTitle>
                          <CardDescription className="text-xs">
                            Live connectivity to IVR Solutions REST API and Admin Portal synchronization
                          </CardDescription>
                        </div>
                        {healthStatus?.connected ? (
                          <Badge variant="outline" className="bg-emerald-50 text-emerald-700 border-emerald-200 gap-1 text-[11px]">
                            <CheckCircle2 className="h-3.5 w-3.5" /> Connected
                          </Badge>
                        ) : (
                          <Badge variant="outline" className="bg-amber-50 text-amber-700 border-amber-200 gap-1 text-[11px]">
                            <XCircle className="h-3.5 w-3.5" /> Check Credentials
                          </Badge>
                        )}
                      </div>
                    </CardHeader>
                    <CardContent className="pt-4 space-y-4 text-xs">
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        <div>
                          <Label className="text-xs mb-1 block">API Token</Label>
                          <div className="flex gap-1.5">
                            <Input
                              type="text"
                              value={credForm.token}
                              onChange={(e) => setCredForm({ ...credForm, token: e.target.value })}
                              placeholder="Enter IVR API token..."
                              className="h-9 text-xs font-mono"
                            />
                            {gateway.tokenMasked && (
                              <Button
                                size="sm"
                                variant="outline"
                                className="h-9 px-2.5 shrink-0"
                                onClick={() => handleCopyText(gateway.tokenMasked, 'tok', 'Masked Token')}
                              >
                                {copiedKey === 'tok' ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                              </Button>
                            )}
                          </div>
                        </div>
                        <div>
                          <Label className="text-xs mb-1 block">Configured DID</Label>
                          <Input
                            value={credForm.didNumber}
                            onChange={(e) => setCredForm({ ...credForm, didNumber: e.target.value })}
                            placeholder="+91..."
                            className="h-9 text-xs font-mono"
                          />
                        </div>
                        <div>
                          <Label className="text-xs mb-1 block">REST API Base URL</Label>
                          <Input
                            value={credForm.apiBaseUrl}
                            onChange={(e) => setCredForm({ ...credForm, apiBaseUrl: e.target.value })}
                            placeholder="https://api.ivrsolutions.in"
                            className="h-9 text-xs font-mono"
                          />
                        </div>
                        <div>
                          <Label className="text-xs mb-1 block">IVR Portal URL (for Last Flow, Duration &amp; Status Sync)</Label>
                          <Input
                            value={credForm.portalUrl}
                            onChange={(e) => setCredForm({ ...credForm, portalUrl: e.target.value })}
                            placeholder="https://ivr.yourprovider.com"
                            className="h-9 text-xs font-mono"
                          />
                        </div>
                        <div>
                          <Label className="text-xs mb-1 block">IVR Portal Login Email</Label>
                          <Input
                            value={credForm.portalEmail}
                            onChange={(e) => setCredForm({ ...credForm, portalEmail: e.target.value })}
                            placeholder="admin@company.com"
                            className="h-9 text-xs"
                          />
                        </div>
                        <div>
                          <Label className="text-xs mb-1 block">IVR Portal Password</Label>
                          <Input
                            type="password"
                            value={credForm.portalPassword}
                            onChange={(e) => setCredForm({ ...credForm, portalPassword: e.target.value })}
                            placeholder="Leave masked to keep existing password"
                            className="h-9 text-xs"
                          />
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <Button size="sm" disabled={saving} onClick={handleSaveCredentials} className="gap-1.5 text-xs">
                          <Save className="h-3.5 w-3.5" /> Save API &amp; Portal Credentials
                        </Button>
                        <Button size="sm" variant="outline" disabled={syncingAll} onClick={handleSyncAllFromPortal} className="gap-1.5 text-xs">
                          <RefreshCw className={`h-3.5 w-3.5 ${syncingAll ? 'animate-spin' : ''}`} />
                          {syncingAll ? 'Syncing Portal...' : 'Sync All Rules from IVR'}
                        </Button>
                        {gateway.portalUrl && (
                          <a
                            href={gateway.portalUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="ml-auto text-xs text-primary font-medium hover:underline inline-flex items-center gap-1"
                          >
                            Open IVR Dashboard <ExternalLink className="h-3 w-3" />
                          </a>
                        )}
                      </div>
                    </CardContent>
                  </Card>

                  {webhookUrl && (
                    <Card className="border-border shadow-xs">
                      <CardHeader className="pb-3 border-b">
                        <CardTitle className="text-base flex items-center gap-2">
                          <Webhook className="h-4 w-4 text-emerald-600" /> Inbound Call &amp; CDR Webhook URL
                        </CardTitle>
                      </CardHeader>
                      <CardContent className="pt-4 space-y-3 text-xs">
                        <div className="flex items-center gap-2">
                          <code className="flex-1 p-2.5 rounded-lg bg-muted border font-mono text-xs select-all truncate">
                            {webhookUrl}
                          </code>
                          <Button size="sm" variant="outline" onClick={onCopyWebhook} className="h-9 gap-1 text-xs shrink-0">
                            {copiedWebhook ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                            {copiedWebhook ? 'Copied' : 'Copy'}
                          </Button>
                        </div>
                        {onRegisterWebhook && (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={onRegisterWebhook}
                            disabled={isRegisteringWebhook}
                            className="h-8 gap-1.5 text-xs"
                          >
                            <Webhook className="h-3.5 w-3.5" />
                            {isRegisteringWebhook ? 'Registering...' : 'Register Webhook with IVR Solutions'}
                          </Button>
                        )}
                      </CardContent>
                    </Card>
                  )}

                  {endpointsList.length > 0 && (
                    <Card className="border-border shadow-xs">
                      <CardHeader className="pb-2 border-b">
                        <CardTitle className="text-sm font-semibold">Integrated IVR Solutions Endpoints</CardTitle>
                      </CardHeader>
                      <CardContent className="p-0 overflow-x-auto">
                        <table className="w-full text-xs text-left">
                          <thead className="bg-muted/40 border-b text-muted-foreground">
                            <tr>
                              <th className="p-2.5 font-semibold">Capability</th>
                              <th className="p-2.5 font-semibold">Endpoint</th>
                              <th className="p-2.5 font-semibold text-right">Status</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y">
                            {endpointsList.map((ep, i) => (
                              <tr key={i}>
                                <td className="p-2.5 font-medium">{ep.name}</td>
                                <td className="p-2.5 font-mono text-[11px] text-primary">{ep.endpoint}</td>
                                <td className="p-2.5 text-right">
                                  <Badge variant="outline" className="text-[10px] bg-emerald-50 text-emerald-700 border-emerald-200">{ep.status}</Badge>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </CardContent>
                    </Card>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </div>

      {/* Agent Permission Group Modal Editor (all 17 flags matching IVR Portal) */}
      <Dialog open={permModalOpen} onOpenChange={setPermModalOpen}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle className="text-base">
              Edit Permission Group — <span className="capitalize">{editingPermGroup?.group_name}</span>
            </DialogTitle>
            <DialogDescription className="text-xs">
              Configure all 17 IVR visibility and action permissions for this role group
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 max-h-[65vh] overflow-y-auto py-1 text-xs">
            <div className="flex items-center justify-between p-3 rounded-lg border bg-muted/20">
              <span className="font-semibold">Missed Calls Scope</span>
              <Select
                value={editingPermFlags.missedScope || 'All'}
                onValueChange={(v) => setEditingPermFlags((p) => ({ ...p, missedScope: v }))}
              >
                <SelectTrigger className="h-8 w-44 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="All">All Missed Calls</SelectItem>
                  <SelectItem value="Only Agent">Only Agent</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {PERM_LABELS.map(([k, lbl]) => (
                <label key={k} className="flex items-center justify-between p-2.5 rounded-lg border bg-card cursor-pointer">
                  <span className="font-medium">{lbl}</span>
                  <Switch
                    checked={Boolean(editingPermFlags[k])}
                    onCheckedChange={(v) => setEditingPermFlags((p) => ({ ...p, [k]: v }))}
                  />
                </label>
              ))}
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setPermModalOpen(false)}>
              Cancel
            </Button>
            <Button size="sm" disabled={saving} onClick={savePermGroup} className="gap-1.5">
              <Save className="h-3.5 w-3.5" /> Save Permissions
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
