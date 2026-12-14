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
import api from '@/services/api';
import { toast } from 'sonner';
import {
  Bell,
  Tag,
  Shield,
  Workflow,
  Sliders,
  Plus,
  Trash2,
  Save,
  RefreshCw,
  Variable,
  Mail,
  Bot,
  Users,
} from 'lucide-react';

const TAB_LIST_CLASS =
  'w-fit flex flex-wrap items-center justify-start h-auto gap-1 rounded-xl border border-border bg-card p-1 shadow-sm [&_[role=tab]]:rounded-lg [&_[role=tab]]:px-3 [&_[role=tab]]:py-1.5 [&_[role=tab]]:text-xs [&_[role=tab]]:font-semibold [&_[role=tab]]:text-muted-foreground [&_[role=tab]:hover]:bg-muted/70 [&_[role=tab]:hover]:text-foreground [&_[role=tab][data-state=active]]:bg-primary [&_[role=tab][data-state=active]]:text-primary-foreground [&_[role=tab][data-state=active]]:shadow-sm [&_[role=tab][data-state=active]_svg]:text-primary-foreground';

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

/**
 * Interactive IVR Portal Rules & Settings Hub mirroring all configuration tabs from IVR Solutions:
 * Notifications & Daily Report, Note Statuses & Call Tags, Flow-to-Tag Mappings,
 * After-Call Actions, IP Allowlist, Agent Permissions, SMTP, Analysis Prompt, and Variables.
 */
export function IvrPortalSettingsTabs() {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [rules, setRules] = useState<any>({
    allowAllIps: true,
    notifications: {},
    dailyReport: { enabled: true, sendTo: 'Only Admin', otherEmails: '' },
    dedicatedAgent: { enabled: false, preferences: { addedByAdmin: 1, incomingCall: 1, outgoingCall: 1, clickToCall: 1 } },
    mohEnabled: false,
    analysisPrompt: '',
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
  const [voicebots, setVoicebots] = useState<any[]>([]);
  const [syncingStatuses, setSyncingStatuses] = useState(false);

  // Inline create states
  const [newStatus, setNewStatus] = useState({ status_name: '', ask_datetime: true });
  const [newTag, setNewTag] = useState('');
  const [newIp, setNewIp] = useState({ label: '', ip_address: '' });
  const [newVar, setNewVar] = useState({ var_key: '', default_value: '', description: '' });
  const [newAction, setNewAction] = useState({ channel: 'Incoming Calls', trigger_event: 'Missed', action_type: 'Send Whatsapp' });
  const [newSmtp, setNewSmtp] = useState({ name: '', host: '', port: '587', username: '', encryption: 'tls', from_email: '' });
  const [newContact, setNewContact] = useState({ country_code: '+91', phone: '', name: '', dedicated_agent_ext: '', dedicated_agent_name: '' });

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [psRes, flowRes, contactRes, botRes] = await Promise.all([
        api.get('/ivr/portal-settings'),
        api.get('/ivr/call-flows').catch(() => ({ data: { data: [] } })),
        api.get('/ivr/contacts').catch(() => ({ data: { data: [] } })),
        api.get('/ivr/voicebots').catch(() => ({ data: { data: [] } })),
      ]);
      const d = psRes.data?.data;
      if (d) {
        setRules(d.rules || {});
        setNoteStatuses(d.noteStatuses || []);
        setCallTags(d.callTags || []);
        setFlowTagMappings(d.flowTagMappings || []);
        setAfterCallActions(d.afterCallActions || []);
        setAllowedIps(d.allowedIps || []);
        setPermissionGroups(d.permissionGroups || []);
        setVariables(d.variables || []);
        setSmtpConfigs(d.smtpConfigs || []);
      }
      setFlows(flowRes.data?.data || []);
      setIvrContacts(contactRes.data?.data || []);
      setVoicebots(botRes.data?.data || []);
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to load IVR portal rules');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const saveRules = async (patch: Record<string, any>, successMsg = 'IVR rules saved') => {
    setSaving(true);
    try {
      await api.put('/ivr/portal-settings', patch);
      toast.success(successMsg);
      await loadAll();
    } catch {
      toast.error('Failed to save IVR rules');
    } finally {
      setSaving(false);
    }
  };

  const addNoteStatus = async () => {
    if (!newStatus.status_name.trim()) return;
    try {
      await api.post('/ivr/note-statuses', newStatus);
      toast.success('Call note status added');
      setNewStatus({ status_name: '', ask_datetime: true });
      loadAll();
    } catch {
      toast.error('Failed to add note status');
    }
  };

  const deleteNoteStatus = async (id: string) => {
    try {
      await api.delete(`/ivr/note-statuses/${id}`);
      toast.success('Note status removed');
      loadAll();
    } catch {
      toast.error('Failed to remove note status');
    }
  };

  const addTag = async () => {
    if (!newTag.trim()) return;
    try {
      await api.post('/ivr/call-tags', { tag_name: newTag.trim() });
      toast.success('Call tag saved');
      setNewTag('');
      loadAll();
    } catch {
      toast.error('Failed to save call tag');
    }
  };

  const deleteTag = async (id: string) => {
    try {
      await api.delete(`/ivr/call-tags/${id}`);
      toast.success('Tag removed');
      loadAll();
    } catch {
      toast.error('Failed to remove tag');
    }
  };

  const updateFlowTagMap = async (flowName: string, field: 'missed_tag' | 'connected_tag' | 'ivr_managed_tag', value: string) => {
    const existing = flowTagMappings.find((m) => m.flow_name === flowName) || { flow_name: flowName };
    const updated = { ...existing, [field]: value === 'none' ? null : value };
    try {
      await api.put('/ivr/flow-tag-mappings', { mappings: [updated] });
      toast.success(`Updated tag rule for ${flowName}`);
      loadAll();
    } catch {
      toast.error('Failed to update flow tag rule');
    }
  };

  const addAction = async () => {
    try {
      await api.post('/ivr/after-call-actions', newAction);
      toast.success('After-call action rule added');
      loadAll();
    } catch {
      toast.error('Failed to add action rule');
    }
  };

  const deleteAction = async (id: string) => {
    try {
      await api.delete(`/ivr/after-call-actions/${id}`);
      toast.success('Action rule removed');
      loadAll();
    } catch {
      toast.error('Failed to delete action rule');
    }
  };

  const addIp = async () => {
    if (!newIp.label.trim() || !newIp.ip_address.trim()) return;
    try {
      await api.post('/ivr/allowed-ips', newIp);
      toast.success('Allowed IP added');
      setNewIp({ label: '', ip_address: '' });
      loadAll();
    } catch {
      toast.error('Failed to add IP');
    }
  };

  const deleteIp = async (id: string) => {
    try {
      await api.delete(`/ivr/allowed-ips/${id}`);
      toast.success('IP removed');
      loadAll();
    } catch {
      toast.error('Failed to remove IP');
    }
  };

  const toggleGroupPerm = async (group: any, key: string, value: any) => {
    let parsed: Record<string, any> = {};
    try {
      parsed = JSON.parse(group.permissions_json || '{}');
    } catch {}
    parsed[key] = value;
    try {
      await api.put(`/ivr/permission-groups/${group.id}`, { permissions: parsed });
      toast.success(`Updated ${group.group_name} permission`);
      loadAll();
    } catch {
      toast.error('Failed to update permission');
    }
  };

  const addVariable = async () => {
    if (!newVar.var_key.trim()) return;
    try {
      await api.post('/ivr/variables', { ...newVar, var_scope: 'custom' });
      toast.success('Variable saved');
      setNewVar({ var_key: '', default_value: '', description: '' });
      loadAll();
    } catch {
      toast.error('Failed to save variable');
    }
  };

  const deleteVariable = async (id: string) => {
    try {
      await api.delete(`/ivr/variables/${id}`);
      toast.success('Variable removed');
      loadAll();
    } catch {
      toast.error('Failed to remove variable');
    }
  };

  const addSmtp = async () => {
    if (!newSmtp.name.trim() || !newSmtp.host.trim() || !newSmtp.username.trim()) return;
    try {
      await api.post('/ivr/smtp-configs', newSmtp);
      toast.success('SMTP profile saved');
      setNewSmtp({ name: '', host: '', port: '587', username: '', encryption: 'tls', from_email: '' });
      loadAll();
    } catch {
      toast.error('Failed to add SMTP config');
    }
  };

  const deleteSmtp = async (id: string) => {
    try {
      await api.delete(`/ivr/smtp-configs/${id}`);
      toast.success('SMTP removed');
      loadAll();
    } catch {
      toast.error('Failed to delete SMTP');
    }
  };

  const syncNoteStatusesFromIvr = async () => {
    setSyncingStatuses(true);
    try {
      const res = await api.post('/ivr/note-statuses/sync');
      toast.success(res.data?.message || 'Note statuses synced from IVR Solutions');
      loadAll();
    } catch {
      toast.error('Failed to sync note statuses');
    } finally {
      setSyncingStatuses(false);
    }
  };

  const addIvrContact = async () => {
    if (!newContact.phone.trim()) return;
    try {
      await api.post('/ivr/contacts', newContact);
      toast.success('IVR contact saved');
      setNewContact({ country_code: '+91', phone: '', name: '', dedicated_agent_ext: '', dedicated_agent_name: '' });
      loadAll();
    } catch {
      toast.error('Failed to save IVR contact');
    }
  };

  const deleteIvrContact = async (id: string) => {
    try {
      await api.delete(`/ivr/contacts/${id}`);
      toast.success('Contact deleted');
      loadAll();
    } catch {
      toast.error('Failed to delete contact');
    }
  };

  if (loading) {
    return (
      <Card className="border-border shadow-xs">
        <CardContent className="p-8 text-center text-xs text-muted-foreground">
          Loading IVR portal rules & configurations...
        </CardContent>
      </Card>
    );
  }

  const notifKeys: Array<[string, string]> = [
    ['missed', 'Missed Call Notification'],
    ['received', 'Received Call Notification'],
    ['managed_by_ivr', 'Managed By IVR Notification'],
    ['ai_conversation', 'AI Call Conversation'],
  ];

  return (
    <Card className="border-border shadow-xs">
      <CardHeader className="pb-3 border-b flex flex-row items-center justify-between">
        <div>
          <CardTitle className="text-base font-semibold flex items-center gap-2">
            <Sliders className="h-4 w-4 text-indigo-600" /> IVR Rules, Call Statuses, Permissions & Automation
          </CardTitle>
          <CardDescription className="text-xs">
            Complete IVR portal configuration rules persisted in database (Notifications, Note Statuses, Call Tags, After-Call Actions, IP Access & Variables)
          </CardDescription>
        </div>
        <Button size="sm" variant="outline" onClick={loadAll} className="h-8 text-xs gap-1">
          <RefreshCw className="h-3.5 w-3.5" /> Refresh Rules
        </Button>
      </CardHeader>
      <CardContent className="pt-4">
        <Tabs defaultValue="statuses" className="space-y-4">
          <TabsList className={TAB_LIST_CLASS}>
            <TabsTrigger value="statuses" className="gap-1.5"><Tag className="h-3.5 w-3.5" /> Note Statuses & Tags</TabsTrigger>
            <TabsTrigger value="notifications" className="gap-1.5"><Bell className="h-3.5 w-3.5" /> Notifications & Sticky Agent</TabsTrigger>
            <TabsTrigger value="actions" className="gap-1.5"><Workflow className="h-3.5 w-3.5" /> After-Call Actions</TabsTrigger>
            <TabsTrigger value="permissions" className="gap-1.5"><Shield className="h-3.5 w-3.5" /> Agent Permissions & IPs</TabsTrigger>
            <TabsTrigger value="variables" className="gap-1.5"><Variable className="h-3.5 w-3.5" /> Variables, Prompt & SMTP</TabsTrigger>
            <TabsTrigger value="contacts-bots" className="gap-1.5"><Bot className="h-3.5 w-3.5" /> Contacts & AI Bots</TabsTrigger>
          </TabsList>

          {/* 1. NOTE STATUSES, TAGS & FLOW MAPPINGS */}
          <TabsContent value="statuses" className="space-y-5 text-xs">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              <div className="rounded-xl border p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <h4 className="font-semibold text-sm">Call Note Statuses ({noteStatuses.length})</h4>
                  <div className="flex items-center gap-2">
                    <Button size="sm" variant="outline" onClick={syncNoteStatusesFromIvr} disabled={syncingStatuses} className="h-7 text-[11px] gap-1">
                      <RefreshCw className={`h-3 w-3 ${syncingStatuses ? 'animate-spin' : ''}`} /> Sync from IVR
                    </Button>
                    <Badge variant="outline" className="text-[10px]">Ask Date/Time Rule</Badge>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <Input
                    className="h-8 text-xs"
                    placeholder="New status name..."
                    value={newStatus.status_name}
                    onChange={(e) => setNewStatus({ ...newStatus, status_name: e.target.value })}
                  />
                  <label className="flex items-center gap-1.5 text-[11px] whitespace-nowrap">
                    <Switch
                      checked={newStatus.ask_datetime}
                      onCheckedChange={(v) => setNewStatus({ ...newStatus, ask_datetime: v })}
                    />
                    Ask Date/Time
                  </label>
                  <Button size="sm" onClick={addNoteStatus} className="h-8 text-xs gap-1">
                    <Plus className="h-3.5 w-3.5" /> Add
                  </Button>
                </div>
                <div className="max-h-72 overflow-y-auto divide-y border rounded-lg">
                  {noteStatuses.map((ns) => (
                    <div key={ns.id} className="px-3 py-2 flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="font-medium truncate">{ns.status_name}</span>
                        <Badge variant={ns.ask_datetime ? 'default' : 'secondary'} className="text-[10px]">
                          {ns.ask_datetime ? 'ASK DATE/TIME: YES' : 'NO'}
                        </Badge>
                      </div>
                      <Button size="icon" variant="ghost" className="h-6 w-6 text-rose-600" onClick={() => deleteNoteStatus(ns.id)}>
                        <Trash2 className="h-3 w-3" />
                      </Button>
                    </div>
                  ))}
                </div>
              </div>

              <div className="space-y-4">
                <div className="rounded-xl border p-4 space-y-3">
                  <h4 className="font-semibold text-sm">Call Tags ({callTags.length})</h4>
                  <div className="flex items-center gap-2">
                    <Input className="h-8 text-xs" placeholder="Tag name (e.g. Demo)" value={newTag} onChange={(e) => setNewTag(e.target.value)} />
                    <Button size="sm" onClick={addTag} className="h-8 text-xs gap-1"><Plus className="h-3.5 w-3.5" /> Add Tag</Button>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {callTags.map((t) => (
                      <Badge key={t.id} variant="outline" className="gap-1.5 py-1 px-2.5 bg-fuchsia-50 text-fuchsia-700 border-fuchsia-200">
                        {t.tag_name}
                        <button type="button" onClick={() => deleteTag(t.id)} className="hover:text-rose-600">
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </Badge>
                    ))}
                  </div>
                </div>

                <div className="rounded-xl border p-4 space-y-3">
                  <h4 className="font-semibold text-sm">Map Call Tags & Call Flows</h4>
                  <div className="max-h-52 overflow-y-auto border rounded-lg">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-muted/40 border-b">
                        <tr>
                          <th className="p-2">Flow</th>
                          <th className="p-2">Missed Tag</th>
                          <th className="p-2">Connected Tag</th>
                          <th className="p-2">IVR Managed Tag</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y">
                        {(flows.length > 0 ? flows.map((f) => f.name) : flowTagMappings.map((m) => m.flow_name)).map((fname) => {
                          const m = flowTagMappings.find((x) => x.flow_name === fname) || {};
                          return (
                            <tr key={fname}>
                              <td className="p-2 font-medium">{fname}</td>
                              {(['missed_tag', 'connected_tag', 'ivr_managed_tag'] as const).map((col) => (
                                <td key={col} className="p-1.5">
                                  <Select value={m[col] || 'none'} onValueChange={(v) => updateFlowTagMap(fname, col, v)}>
                                    <SelectTrigger className="h-7 text-[11px] w-28"><SelectValue /></SelectTrigger>
                                    <SelectContent>
                                      <SelectItem value="none">Select</SelectItem>
                                      {callTags.map((t) => <SelectItem key={t.id} value={t.tag_name}>{t.tag_name}</SelectItem>)}
                                    </SelectContent>
                                  </Select>
                                </td>
                              ))}
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            </div>
          </TabsContent>

          {/* 2. NOTIFICATIONS, DAILY REPORT & DEDICATED AGENT */}
          <TabsContent value="notifications" className="space-y-4 text-xs">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="rounded-xl border p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <h4 className="font-semibold text-sm">Call Event Notifications</h4>
                  <Button
                    size="sm"
                    disabled={saving}
                    onClick={() => saveRules({ notifications: rules.notifications, dailyReport: rules.dailyReport, mohEnabled: rules.mohEnabled }, 'Notification & report rules saved')}
                    className="h-7 text-xs gap-1"
                  >
                    <Save className="h-3 w-3" /> Save
                  </Button>
                </div>
                {notifKeys.map(([key, label]) => {
                  const item = rules.notifications?.[key] || { enabled: false, sendTo: 'Dept Agent', channel: 'Email' };
                  return (
                    <div key={key} className="p-2.5 rounded-lg border bg-muted/20 flex items-center justify-between gap-2">
                      <div>
                        <p className="font-medium">{label}</p>
                        <p className="text-[11px] text-muted-foreground">Channel: {item.channel || 'Email'}</p>
                      </div>
                      <div className="flex items-center gap-2">
                        <Select
                          value={item.sendTo || 'Dept Agent'}
                          onValueChange={(v) =>
                            setRules({
                              ...rules,
                              notifications: { ...rules.notifications, [key]: { ...item, sendTo: v } },
                            })
                          }
                        >
                          <SelectTrigger className="h-7 text-[11px] w-32"><SelectValue /></SelectTrigger>
                          <SelectContent>
                            <SelectItem value="Dept Agent">Dept Agent</SelectItem>
                            <SelectItem value="Related Agent">Related Agent</SelectItem>
                            <SelectItem value="All Agents">All Agents</SelectItem>
                          </SelectContent>
                        </Select>
                        <Switch
                          checked={Boolean(item.enabled)}
                          onCheckedChange={(v) =>
                            setRules({
                              ...rules,
                              notifications: { ...rules.notifications, [key]: { ...item, enabled: v } },
                            })
                          }
                        />
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="space-y-4">
                <div className="rounded-xl border p-4 space-y-3">
                  <h4 className="font-semibold text-sm">Daily Report & Music on Hold</h4>
                  <div className="flex items-center justify-between p-2 rounded-lg border">
                    <span>Send Daily Report</span>
                    <div className="flex items-center gap-2">
                      <Select
                        value={rules.dailyReport?.sendTo || 'Only Admin'}
                        onValueChange={(v) => setRules({ ...rules, dailyReport: { ...rules.dailyReport, sendTo: v } })}
                      >
                        <SelectTrigger className="h-7 text-[11px] w-32"><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="Only Admin">Only Admin</SelectItem>
                          <SelectItem value="All Agents">All Agents</SelectItem>
                        </SelectContent>
                      </Select>
                      <Switch
                        checked={Boolean(rules.dailyReport?.enabled)}
                        onCheckedChange={(v) => setRules({ ...rules, dailyReport: { ...rules.dailyReport, enabled: v } })}
                      />
                    </div>
                  </div>
                  <div className="flex items-center justify-between p-2 rounded-lg border">
                    <span>Custom Music on Hold (MOH)</span>
                    <Switch checked={Boolean(rules.mohEnabled)} onCheckedChange={(v) => setRules({ ...rules, mohEnabled: v })} />
                  </div>
                  <div>
                    <Label className="text-[11px]">Extra Report Emails (comma separated)</Label>
                    <Input
                      className="h-8 text-xs mt-1"
                      value={rules.dailyReport?.otherEmails || ''}
                      onChange={(e) => setRules({ ...rules, dailyReport: { ...rules.dailyReport, otherEmails: e.target.value } })}
                      placeholder="ops@company.com"
                    />
                  </div>
                </div>

                <div className="rounded-xl border p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <h4 className="font-semibold text-sm">Dedicated Agent Rules</h4>
                    <div className="flex items-center gap-2">
                      <Switch
                        checked={Boolean(rules.dedicatedAgent?.enabled)}
                        onCheckedChange={(v) => setRules({ ...rules, dedicatedAgent: { ...rules.dedicatedAgent, enabled: v } })}
                      />
                      <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => saveRules({ dedicatedAgent: rules.dedicatedAgent }, 'Dedicated agent rule saved')}>
                        Save
                      </Button>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    {[
                      ['addedByAdmin', 'Added By Admin'],
                      ['incomingCall', 'Incoming Call'],
                      ['outgoingCall', 'Outgoing Call'],
                      ['clickToCall', 'Click to Call'],
                    ].map(([k, lbl]) => (
                      <div key={k} className="flex items-center justify-between border rounded-lg px-2.5 py-1.5">
                        <span>{lbl}</span>
                        <Input
                          type="number"
                          min={1}
                          max={5}
                          className="h-6 w-14 text-xs text-center"
                          value={rules.dedicatedAgent?.preferences?.[k] ?? 1}
                          onChange={(e) =>
                            setRules({
                              ...rules,
                              dedicatedAgent: {
                                ...rules.dedicatedAgent,
                                preferences: { ...rules.dedicatedAgent?.preferences, [k]: Number(e.target.value) || 1 },
                              },
                            })
                          }
                        />
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          </TabsContent>

          {/* 3. AFTER CALL ACTIONS */}
          <TabsContent value="actions" className="space-y-4 text-xs">
            <div className="flex flex-wrap items-center gap-2 p-3 rounded-xl border bg-muted/20">
              <Select value={newAction.channel} onValueChange={(v) => setNewAction({ ...newAction, channel: v })}>
                <SelectTrigger className="h-8 w-40 text-xs"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {['Incoming Calls', 'Outgoing Calls', 'Dialer Calls', 'Click To Calls', 'Click Connect'].map((c) => (
                    <SelectItem key={c} value={c}>{c}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Select value={newAction.trigger_event} onValueChange={(v) => setNewAction({ ...newAction, trigger_event: v })}>
                <SelectTrigger className="h-8 w-36 text-xs"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {['Received', 'Missed', 'Managed By Ivr', 'Customer Received', 'Customer Missed'].map((ev) => (
                    <SelectItem key={ev} value={ev}>{ev}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Select value={newAction.action_type} onValueChange={(v) => setNewAction({ ...newAction, action_type: v })}>
                <SelectTrigger className="h-8 w-48 text-xs"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {['Add To Dialer', 'Add Note', 'Send Whatsapp', 'Send Whatsapp Template', 'Schedule Call', 'Trigger API', 'Send Email', 'Transcription & Analysis', 'Call Router'].map((at) => (
                    <SelectItem key={at} value={at}>{at}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Button size="sm" onClick={addAction} className="h-8 text-xs gap-1">
                <Plus className="h-3.5 w-3.5" /> Add Action Rule
              </Button>
            </div>
            <div className="rounded-xl border overflow-hidden">
              <table className="w-full text-left text-xs">
                <thead className="bg-muted/40 border-b">
                  <tr>
                    <th className="p-2.5">Channel</th>
                    <th className="p-2.5">Trigger Event</th>
                    <th className="p-2.5">Action Type</th>
                    <th className="p-2.5 text-right">Remove</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {afterCallActions.length === 0 ? (
                    <tr><td colSpan={4} className="p-6 text-center text-muted-foreground">No after-call action rules configured.</td></tr>
                  ) : (
                    afterCallActions.map((a) => (
                      <tr key={a.id}>
                        <td className="p-2.5 font-medium">{a.channel}</td>
                        <td className="p-2.5"><Badge variant="outline">{a.trigger_event}</Badge></td>
                        <td className="p-2.5 font-semibold text-indigo-700">{a.action_type}</td>
                        <td className="p-2.5 text-right">
                          <Button size="icon" variant="ghost" className="h-6 w-6 text-rose-600" onClick={() => deleteAction(a.id)}>
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </TabsContent>

          {/* 4. AGENT PERMISSIONS & ALLOWED IPS */}
          <TabsContent value="permissions" className="space-y-4 text-xs">
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
              <div className="rounded-xl border p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <h4 className="font-semibold text-sm">Allowed IP Addresses</h4>
                  <label className="flex items-center gap-2 text-[11px]">
                    <span>Allow All IPs</span>
                    <Switch
                      checked={Boolean(rules.allowAllIps)}
                      onCheckedChange={(v) => {
                        setRules({ ...rules, allowAllIps: v });
                        void saveRules({ allowAllIps: v }, 'IP access policy updated');
                      }}
                    />
                  </label>
                </div>
                <div className="flex items-center gap-2">
                  <Input className="h-8 text-xs" placeholder="Office / Label" value={newIp.label} onChange={(e) => setNewIp({ ...newIp, label: e.target.value })} />
                  <Input className="h-8 text-xs font-mono" placeholder="IPv4" value={newIp.ip_address} onChange={(e) => setNewIp({ ...newIp, ip_address: e.target.value })} />
                  <Button size="sm" onClick={addIp} className="h-8 text-xs"><Plus className="h-3.5 w-3.5" /></Button>
                </div>
                <div className="divide-y border rounded-lg">
                  {allowedIps.length === 0 ? (
                    <div className="p-4 text-center text-muted-foreground">No IP restrictions configured.</div>
                  ) : (
                    allowedIps.map((ip) => (
                      <div key={ip.id} className="px-3 py-2 flex items-center justify-between">
                        <div>
                          <span className="font-medium">{ip.label}</span>
                          <span className="font-mono text-muted-foreground ml-2">{ip.ip_address}</span>
                        </div>
                        <Button size="icon" variant="ghost" className="h-6 w-6 text-rose-600" onClick={() => deleteIp(ip.id)}>
                          <Trash2 className="h-3 w-3" />
                        </Button>
                      </div>
                    ))
                  )}
                </div>
              </div>

              <div className="lg:col-span-2 rounded-xl border p-4 space-y-3">
                <h4 className="font-semibold text-sm">Agent Permission Group Matrix</h4>
                {permissionGroups.map((pg) => {
                  let perms: Record<string, any> = {};
                  try {
                    perms = JSON.parse(pg.permissions_json || '{}');
                  } catch {}
                  return (
                    <div key={pg.id} className="space-y-3">
                      <div className="flex items-center justify-between">
                        <Badge variant="secondary" className="uppercase">{pg.group_name}</Badge>
                        <div className="flex items-center gap-2">
                          <span className="text-muted-foreground">Missed Logs Scope:</span>
                          <Select value={perms.missedScope || 'All'} onValueChange={(v) => toggleGroupPerm(pg, 'missedScope', v)}>
                            <SelectTrigger className="h-7 w-40 text-xs"><SelectValue /></SelectTrigger>
                            <SelectContent>
                              <SelectItem value="All">All</SelectItem>
                              <SelectItem value="Only Related to agent">Only Related to agent</SelectItem>
                              <SelectItem value="Related to department">Related to department</SelectItem>
                            </SelectContent>
                          </Select>
                        </div>
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                        {PERM_LABELS.map(([key, label]) => (
                          <div key={key} className="flex items-center justify-between border rounded-lg px-2.5 py-1.5">
                            <span className="truncate">{label}</span>
                            <Switch checked={Boolean(perms[key])} onCheckedChange={(v) => toggleGroupPerm(pg, key, v)} />
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </TabsContent>

          {/* 5. VARIABLES, ANALYSIS PROMPT & SMTP */}
          <TabsContent value="variables" className="space-y-4 text-xs">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="rounded-xl border p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <h4 className="font-semibold text-sm">Call Analysis Prompt</h4>
                  <Button size="sm" onClick={() => saveRules({ analysisPrompt: rules.analysisPrompt }, 'Analysis prompt updated')} className="h-7 text-xs gap-1">
                    <Save className="h-3 w-3" /> Save Prompt
                  </Button>
                </div>
                <Textarea rows={4} value={rules.analysisPrompt || ''} onChange={(e) => setRules({ ...rules, analysisPrompt: e.target.value })} />

                <h4 className="font-semibold text-sm pt-2 flex items-center gap-1.5"><Mail className="h-3.5 w-3.5" /> SMTP Notification Profiles</h4>
                <div className="grid grid-cols-3 gap-2">
                  <Input className="h-8 text-xs" placeholder="Profile Name" value={newSmtp.name} onChange={(e) => setNewSmtp({ ...newSmtp, name: e.target.value })} />
                  <Input className="h-8 text-xs" placeholder="SMTP Host" value={newSmtp.host} onChange={(e) => setNewSmtp({ ...newSmtp, host: e.target.value })} />
                  <div className="flex gap-1">
                    <Input className="h-8 text-xs" placeholder="Username" value={newSmtp.username} onChange={(e) => setNewSmtp({ ...newSmtp, username: e.target.value })} />
                    <Button size="sm" onClick={addSmtp} className="h-8"><Plus className="h-3.5 w-3.5" /></Button>
                  </div>
                </div>
                <div className="divide-y border rounded-lg">
                  {smtpConfigs.length === 0 ? (
                    <div className="p-3 text-center text-muted-foreground">No SMTP profiles configured.</div>
                  ) : (
                    smtpConfigs.map((s) => (
                      <div key={s.id} className="px-3 py-2 flex items-center justify-between">
                        <span><strong>{s.name}</strong> ({s.username} @ {s.host})</span>
                        <Button size="icon" variant="ghost" className="h-6 w-6 text-rose-600" onClick={() => deleteSmtp(s.id)}>
                          <Trash2 className="h-3 w-3" />
                        </Button>
                      </div>
                    ))
                  )}
                </div>
              </div>

              <div className="rounded-xl border p-4 space-y-3">
                <h4 className="font-semibold text-sm">IVR System & Custom Variables ({variables.length})</h4>
                <div className="flex items-center gap-2">
                  <Input className="h-8 text-xs font-mono" placeholder="var_key" value={newVar.var_key} onChange={(e) => setNewVar({ ...newVar, var_key: e.target.value })} />
                  <Input className="h-8 text-xs" placeholder="Default / description" value={newVar.default_value} onChange={(e) => setNewVar({ ...newVar, default_value: e.target.value })} />
                  <Button size="sm" onClick={addVariable} className="h-8 text-xs gap-1"><Plus className="h-3.5 w-3.5" /> Add</Button>
                </div>
                <div className="max-h-72 overflow-y-auto divide-y border rounded-lg">
                  {variables.map((v) => (
                    <div key={v.id} className="px-3 py-2 flex items-center justify-between gap-2">
                      <div>
                        <span className="font-mono font-semibold text-indigo-700">{`{{${v.var_key}}}`}</span>
                        <Badge variant="outline" className="ml-2 text-[10px] uppercase">{v.var_scope}</Badge>
                        {v.description && <p className="text-[11px] text-muted-foreground">{v.description}</p>}
                      </div>
                      {v.var_scope !== 'system' && (
                        <Button size="icon" variant="ghost" className="h-6 w-6 text-rose-600" onClick={() => deleteVariable(v.id)}>
                          <Trash2 className="h-3 w-3" />
                        </Button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </TabsContent>

          {/* 6. CONTACTS & AI VOICE BOTS */}
          <TabsContent value="contacts-bots" className="space-y-4 text-xs">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="rounded-xl border p-4 space-y-3">
                <h4 className="font-semibold text-sm flex items-center gap-1.5"><Users className="h-4 w-4 text-indigo-600" /> IVR Contacts & Dedicated Agents ({ivrContacts.length})</h4>
                <div className="grid grid-cols-3 gap-2">
                  <Input className="h-8 text-xs font-mono" placeholder="Phone (+91...)" value={newContact.phone} onChange={(e) => setNewContact({ ...newContact, phone: e.target.value })} />
                  <Input className="h-8 text-xs" placeholder="Contact Name" value={newContact.name} onChange={(e) => setNewContact({ ...newContact, name: e.target.value })} />
                  <div className="flex gap-1">
                    <Input className="h-8 text-xs font-mono" placeholder="Agent Ext (1989105)" value={newContact.dedicated_agent_ext} onChange={(e) => setNewContact({ ...newContact, dedicated_agent_ext: e.target.value })} />
                    <Button size="sm" onClick={addIvrContact} className="h-8"><Plus className="h-3.5 w-3.5" /></Button>
                  </div>
                </div>
                <div className="max-h-64 overflow-y-auto divide-y border rounded-lg">
                  {ivrContacts.length === 0 ? (
                    <div className="p-4 text-center text-muted-foreground">No IVR dedicated contacts configured yet.</div>
                  ) : (
                    ivrContacts.map((c) => (
                      <div key={c.id} className="px-3 py-2 flex items-center justify-between">
                        <div>
                          <span className="font-mono font-semibold">{c.phone}</span>
                          {c.name && <span className="ml-2 text-foreground">{c.name}</span>}
                          {c.dedicated_agent_ext && <Badge variant="outline" className="ml-2 text-[10px]">Ext {c.dedicated_agent_ext}</Badge>}
                        </div>
                        <Button size="icon" variant="ghost" className="h-6 w-6 text-rose-600" onClick={() => deleteIvrContact(c.id)}>
                          <Trash2 className="h-3 w-3" />
                        </Button>
                      </div>
                    ))
                  )}
                </div>
              </div>

              <div className="rounded-xl border p-4 space-y-3">
                <h4 className="font-semibold text-sm flex items-center gap-1.5"><Bot className="h-4 w-4 text-indigo-600" /> AI Voice Bots (Live from IVR Solutions)</h4>
                <div className="divide-y border rounded-lg">
                  {voicebots.length === 0 ? (
                    <div className="p-6 text-center text-muted-foreground">No AI Voice Bots configured on this IVR Solutions account.</div>
                  ) : (
                    voicebots.map((b: any, idx: number) => (
                      <div key={b.id || idx} className="px-3 py-2 flex items-center justify-between">
                        <div>
                          <span className="font-semibold">{b.name || b.bot_name || `Bot ${idx + 1}`}</span>
                          {b.language && <Badge variant="outline" className="ml-2 text-[10px]">{b.language}</Badge>}
                        </div>
                        <Badge variant="secondary" className="text-[10px]">{b.status || 'Active'}</Badge>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          </TabsContent>
        </Tabs>
      </CardContent>
    </Card>
  );
}
