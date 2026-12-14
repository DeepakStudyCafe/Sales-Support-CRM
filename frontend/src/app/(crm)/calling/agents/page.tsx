"use client";

import React, { useState, useEffect, useCallback } from 'react';
import { PageHeader } from '@/components/layout/PageHeader';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import api from '@/services/api';
import { toast } from 'sonner';
import {
  Users,
  RefreshCw,
  Edit3,
  Power,
  Activity,
  History,
  Download,
  Clock,
  PhoneCall,
  CheckCircle2,
  Percent,
} from 'lucide-react';

const DEFAULT_AGENT_SCHEDULE = [
  { day: 'Monday', enabled: true, start: '09:30', end: '18:30' },
  { day: 'Tuesday', enabled: true, start: '09:30', end: '18:30' },
  { day: 'Wednesday', enabled: true, start: '09:30', end: '18:30' },
  { day: 'Thursday', enabled: true, start: '09:30', end: '18:30' },
  { day: 'Friday', enabled: true, start: '09:30', end: '18:30' },
  { day: 'Saturday', enabled: true, start: '10:00', end: '16:00' },
  { day: 'Sunday', enabled: false, start: '00:00', end: '00:00' },
];

export default function CallingAgentsPage() {
  const [activeTab, setActiveTab] = useState('directory');
  const [agents, setAgents] = useState<any[]>([]);
  const [dids, setDids] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isSyncing, setIsSyncing] = useState(false);

  // Report state
  const [liveReport, setLiveReport] = useState<{ summary: any; agents: any[] }>({ summary: {}, agents: [] });
  const [historyReport, setHistoryReport] = useState<{ summary: any; agents: any[] }>({ summary: {}, agents: [] });
  const [histDateFrom, setHistDateFrom] = useState(() => new Date(Date.now() - 7 * 86400000).toISOString().slice(0, 10));
  const [histDateTo, setHistDateTo] = useState(() => new Date().toISOString().slice(0, 10));
  const [hideInactive, setHideInactive] = useState(false);

  // Edit Agent Modal
  const [editModalOpen, setEditModalOpen] = useState(false);
  const [selectedAgent, setSelectedAgent] = useState<any>(null);
  const [agentForm, setAgentForm] = useState({
    agent_extension: '',
    phone: '',
    did_number: '',
    voip_protocol: 'WebRTC',
    routing_preference: 'parallel',
    connectivity_mode: 'apps',
    auto_answer: 'no',
    timezone: 'Asia/Kolkata',
  });
  const [schedule, setSchedule] = useState<any[]>(DEFAULT_AGENT_SCHEDULE);

  const loadAgents = useCallback(async () => {
    setIsLoading(true);
    try {
      const [agRes, didRes] = await Promise.all([
        api.get('/ivr/agents'),
        api.get('/ivr/dids'),
      ]);
      setAgents(agRes.data?.data || []);
      setDids(didRes.data?.data || []);
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to load calling agents');
    } finally {
      setIsLoading(false);
    }
  }, []);

  const loadLiveReport = useCallback(async () => {
    try {
      const today = new Date().toISOString().slice(0, 10);
      const res = await api.get('/ivr/reports/agents', { params: { dateFrom: today, dateTo: today } });
      if (res.data?.success && res.data?.data) {
        setLiveReport(res.data.data);
      }
    } catch {}
  }, []);

  const loadHistoryReport = useCallback(async () => {
    try {
      const res = await api.get('/ivr/reports/agents', { params: { dateFrom: histDateFrom, dateTo: histDateTo } });
      if (res.data?.success && res.data?.data) {
        setHistoryReport(res.data.data);
      }
    } catch {
      toast.error('Failed to load agent history report');
    }
  }, [histDateFrom, histDateTo]);

  useEffect(() => {
    loadAgents();
    loadLiveReport();
  }, [loadAgents, loadLiveReport]);

  useEffect(() => {
    if (activeTab === 'history') loadHistoryReport();
    if (activeTab === 'live-report') loadLiveReport();
  }, [activeTab, loadHistoryReport, loadLiveReport]);

  const handleSyncAgents = async () => {
    setIsSyncing(true);
    try {
      const res = await api.post('/ivr/agents/sync');
      toast.success(res.data?.message || 'Synced agents from IVR Solutions');
      loadAgents();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to sync agents');
    } finally {
      setIsSyncing(false);
    }
  };

  const handleToggleStatus = async (ag: any) => {
    if (ag.provider_only) {
      toast.info('Manage status for provider-only agents inside IVR Studio or link to a CRM user first.');
      return;
    }
    const currentlyOnline = ag.is_online || ag.ivr_online_status === 'online';
    const nextStatus = currentlyOnline ? 'offline' : 'online';
    try {
      await api.post(`/ivr/agents/${ag.id}/toggle-status`, { status: nextStatus });
      toast.success(`${ag.full_name} marked ${nextStatus}`);
      loadAgents();
      loadLiveReport();
    } catch {
      toast.error('Failed to toggle agent status');
    }
  };

  const openEditModal = (ag: any) => {
    setSelectedAgent(ag);
    let parsedSched = DEFAULT_AGENT_SCHEDULE;
    try {
      if (ag.schedule_json) {
        const arr = JSON.parse(ag.schedule_json);
        if (Array.isArray(arr) && arr.length > 0) parsedSched = arr;
      }
    } catch {}
    setSchedule(parsedSched);
    setAgentForm({
      agent_extension: ag.agent_extension || '',
      phone: ag.phone || '',
      did_number: ag.did_number || '',
      voip_protocol: ag.voip_protocol || 'WebRTC',
      routing_preference: ag.routing_preference || 'parallel',
      connectivity_mode: ag.connectivity_mode || 'apps',
      auto_answer: ag.auto_answer || 'no',
      timezone: ag.timezone || 'Asia/Kolkata',
    });
    setEditModalOpen(true);
  };

  const saveAgentConfig = async () => {
    if (!selectedAgent) return;
    if (selectedAgent.provider_only) {
      toast.info('Link this IVR extension to a CRM user before saving local schedule overrides.');
      return;
    }
    try {
      await api.put(`/ivr/agents/${selectedAgent.id}`, {
        ...agentForm,
        schedule_json: JSON.stringify(schedule),
      });
      toast.success(`Updated telephony settings for ${selectedAgent.full_name}`);
      setEditModalOpen(false);
      loadAgents();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to save agent configuration');
    }
  };

  const formatSeconds = (sec?: number) => {
    const s = Number(sec || 0);
    const hrs = Math.floor(s / 3600);
    const mins = Math.floor((s % 3600) / 60);
    const rem = s % 60;
    if (hrs > 0) return `${hrs}h ${mins}m`;
    if (mins > 0) return `${mins}m ${rem}s`;
    return `${rem}s`;
  };

  const exportReportCsv = (rows: any[], name: string) => {
    if (!rows.length) {
      toast.info('No report rows to export');
      return;
    }
    const headers = ['Agent', 'Email', 'Extension', 'Status', 'Talk Time', 'Incoming', 'Outgoing', 'Answered', 'Missed', 'Answer %', 'Productivity %'];
    const lines = rows.map((r) => [
      r.full_name || r.name,
      r.email || '',
      r.agent_extension || '',
      r.status || (r.is_online ? 'Online' : 'Offline'),
      formatSeconds(r.talk_time_seconds ?? r.talkTimeSeconds),
      r.incoming_calls ?? r.incomingCalls ?? 0,
      r.outgoing_calls ?? r.outgoingCalls ?? 0,
      r.answered_calls ?? r.answeredCalls ?? 0,
      r.missed_calls ?? r.missedCalls ?? 0,
      r.answer_rate ?? r.answerRate ?? 0,
      r.productivity_rate ?? r.productivityRate ?? 0,
    ]);
    const csv = [headers.join(','), ...lines.map((l) => l.map((v) => `"${v ?? ''}"`).join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${name}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const renderReportTable = (rows: any[]) => {
    const visible = hideInactive
      ? rows.filter((r) => (r.incoming_calls ?? r.incomingCalls ?? 0) + (r.outgoing_calls ?? r.outgoingCalls ?? 0) > 0 || r.is_online)
      : rows;
    return (
      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead>
            <tr className="border-b bg-muted/40 text-muted-foreground">
              <th className="p-3 font-semibold">Agent / Ext</th>
              <th className="p-3 font-semibold">Status</th>
              <th className="p-3 font-semibold">First Login / Sessions</th>
              <th className="p-3 font-semibold">Work / Talk Time</th>
              <th className="p-3 font-semibold">Idle / Break Time</th>
              <th className="p-3 font-semibold">In / Out</th>
              <th className="p-3 font-semibold">Answered / Missed</th>
              <th className="p-3 font-semibold">Answer %</th>
              <th className="p-3 font-semibold">Productivity %</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {visible.length === 0 ? (
              <tr><td colSpan={9} className="p-8 text-center text-muted-foreground">No agent telemetry found for selected period.</td></tr>
            ) : (
              visible.map((r, i) => {
                const answered = r.answered_calls ?? r.answeredCalls ?? 0;
                const missed = r.missed_calls ?? r.missedCalls ?? 0;
                const incoming = r.incoming_calls ?? r.incomingCalls ?? 0;
                const outgoing = r.outgoing_calls ?? r.outgoingCalls ?? 0;
                const ansRate = r.answer_rate ?? r.answerRate ?? (incoming + outgoing > 0 ? Math.round((answered / (incoming + outgoing)) * 100) : 0);
                const prodRate = r.productivity_rate ?? r.productivityRate ?? ansRate;
                const online = r.is_online || String(r.status || r.ivr_online_status || '').toLowerCase() === 'online';
                return (
                  <tr key={r.id || i} className="hover:bg-muted/20">
                    <td className="p-3">
                      <div className="font-semibold text-foreground">{r.full_name || r.name}</div>
                      <div className="font-mono text-[11px] text-muted-foreground">Ext: {r.agent_extension || '-'}</div>
                    </td>
                    <td className="p-3">
                      <Badge variant="outline" className={`text-[10px] ${online ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300' : ''}`}>
                        {r.status || (online ? 'Online' : 'Offline')}
                      </Badge>
                    </td>
                    <td className="p-3 text-muted-foreground">
                      <div>{r.first_login ? new Date(r.first_login).toLocaleTimeString() : '-'}</div>
                      <div className="text-[11px]">{r.sessions ?? 1} session(s)</div>
                    </td>
                    <td className="p-3 font-mono">
                      <div>W: {formatSeconds(r.work_time_seconds ?? r.workTimeSeconds)}</div>
                      <div className="text-emerald-600 dark:text-emerald-400">T: {formatSeconds(r.talk_time_seconds ?? r.talkTimeSeconds)}</div>
                    </td>
                    <td className="p-3 font-mono text-muted-foreground">
                      <div>I: {formatSeconds(r.idle_time_seconds ?? r.idleTimeSeconds)}</div>
                      <div>B: {formatSeconds(r.break_time_seconds ?? r.breakTimeSeconds)}</div>
                    </td>
                    <td className="p-3 font-mono">{incoming} / {outgoing}</td>
                    <td className="p-3 font-mono">
                      <span className="text-emerald-600 font-semibold">{answered}</span> / <span className="text-rose-600">{missed}</span>
                    </td>
                    <td className="p-3 font-bold">{ansRate}%</td>
                    <td className="p-3 font-bold text-indigo-600 dark:text-indigo-400">{prodRate}%</td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    );
  };

  return (
    <div className="space-y-6 pb-8">
      <PageHeader
        title="Calling Agents, Schedules & Performance"
        subtitle="Manage SIP extensions, schedules, and reports"
        actions={
          <Button size="sm" variant="outline" onClick={handleSyncAgents} disabled={isSyncing} className="gap-1.5 text-xs">
            <RefreshCw className={`h-3.5 w-3.5 ${isSyncing ? 'animate-spin' : ''}`} /> Sync Agents from IVR
          </Button>
        }
      />

      <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-4">
        <TabsList className="w-fit max-w-full flex flex-wrap items-center justify-start h-auto gap-1.5 rounded-xl border border-border bg-card p-1.5 shadow-sm [&_[role=tab]]:rounded-lg [&_[role=tab]]:px-3.5 [&_[role=tab]]:py-2 [&_[role=tab]]:text-xs [&_[role=tab]]:font-semibold [&_[role=tab]]:text-muted-foreground [&_[role=tab]:hover]:bg-muted/70 [&_[role=tab]:hover]:text-foreground [&_[role=tab][data-state=active]]:bg-primary [&_[role=tab][data-state=active]]:text-primary-foreground [&_[role=tab][data-state=active]]:shadow-sm [&_[role=tab][data-state=active]_svg]:text-primary-foreground">
          <TabsTrigger value="directory" className="text-xs gap-1.5">
            <Users className="h-3.5 w-3.5" /> Agents & Extensions ({agents.length})
          </TabsTrigger>
          <TabsTrigger value="live-report" className="text-xs gap-1.5">
            <Activity className="h-3.5 w-3.5" /> Agent Live Report
          </TabsTrigger>
          <TabsTrigger value="history" className="text-xs gap-1.5">
            <History className="h-3.5 w-3.5" /> Agent History Report
          </TabsTrigger>
        </TabsList>

        {/* 1. AGENTS & EXTENSIONS */}
        <TabsContent value="directory">
          <Card className="border-border shadow-xs">
            <CardHeader className="pb-3 border-b border-border">
              <CardTitle className="text-base font-semibold">Telecom Agent Configuration</CardTitle>
              <CardDescription className="text-xs">
                Assign extensions, DIDs, VoIP protocols (WebRTC/SIP), Auto Answer, and weekly availability hours
              </CardDescription>
            </CardHeader>
            <CardContent className="p-0 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b bg-muted/40 text-muted-foreground">
                    <th className="p-3 font-semibold">Agent</th>
                    <th className="p-3 font-semibold">Extension / Phone</th>
                    <th className="p-3 font-semibold">Assigned DID</th>
                    <th className="p-3 font-semibold">VoIP & Connectivity</th>
                    <th className="p-3 font-semibold">Routing / Auto-Ans</th>
                    <th className="p-3 font-semibold">Live Availability</th>
                    <th className="p-3 font-semibold text-right">Configure</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {isLoading ? (
                    <tr><td colSpan={7} className="p-8 text-center text-muted-foreground">Loading agents...</td></tr>
                  ) : agents.length === 0 ? (
                    <tr><td colSpan={7} className="p-8 text-center text-muted-foreground">No agents found.</td></tr>
                  ) : (
                    agents.map((ag) => {
                      const online = ag.is_online || ag.ivr_online_status === 'online';
                      return (
                        <tr key={ag.id} className="hover:bg-muted/20">
                          <td className="p-3">
                            <div className="font-semibold text-foreground">{ag.ivr_provider_name || ag.full_name}</div>
                            {ag.ivr_provider_name && ag.ivr_provider_name !== ag.full_name && (
                              <div className="text-[10px] text-muted-foreground">CRM: {ag.full_name}</div>
                            )}
                            <div className="text-[11px] text-muted-foreground">{ag.email || '-'}</div>
                            {ag.ivr_agent_id && (
                              <div className="font-mono text-[10px] text-primary">Agent ID: {ag.ivr_agent_id}</div>
                            )}
                          </td>
                          <td className="p-3 font-mono">
                            <div className="font-semibold">Ext: {ag.agent_extension || '-'}</div>
                            <div className="text-[11px] text-muted-foreground">{ag.phone || '-'}</div>
                          </td>
                          <td className="p-3 font-mono">{ag.did_number || 'Unassigned'}</td>
                          <td className="p-3">
                            <Badge variant="outline" className="text-[10px] mr-1">{ag.voip_protocol || 'WebRTC'}</Badge>
                            <span className="text-[11px] text-muted-foreground capitalize">{ag.connectivity_mode || 'apps'}</span>
                          </td>
                          <td className="p-3 capitalize text-muted-foreground">
                            {ag.routing_preference || 'parallel'} • Auto: {ag.auto_answer || 'no'}
                          </td>
                          <td className="p-3">
                            <Button
                              size="sm"
                              variant={online ? 'default' : 'outline'}
                              onClick={() => handleToggleStatus(ag)}
                              className={`h-7 text-[11px] gap-1 ${online ? 'bg-emerald-600 hover:bg-emerald-700 text-white' : ''}`}
                            >
                              <Power className="h-3 w-3" /> {online ? 'Online' : 'Offline'}
                            </Button>
                          </td>
                          <td className="p-3 text-right">
                            <Button size="sm" variant="outline" className="h-7 text-xs gap-1" onClick={() => openEditModal(ag)}>
                              <Edit3 className="h-3 w-3" /> Edit / Schedule
                            </Button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </CardContent>
          </Card>
        </TabsContent>

        {/* 2. AGENT LIVE REPORT */}
        <TabsContent value="live-report" className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <Card className="border-border shadow-xs">
              <CardContent className="p-4 flex items-center justify-between">
                <div>
                  <p className="text-xs text-muted-foreground">Online Agents</p>
                  <p className="text-2xl font-bold mt-1">{liveReport.summary?.onlineAgents ?? agents.filter((a) => a.is_online).length}</p>
                </div>
                <Users className="h-5 w-5 text-emerald-600" />
              </CardContent>
            </Card>
            <Card className="border-border shadow-xs">
              <CardContent className="p-4 flex items-center justify-between">
                <div>
                  <p className="text-xs text-muted-foreground">Today Total Calls</p>
                  <p className="text-2xl font-bold mt-1">{liveReport.summary?.totalCalls ?? 0}</p>
                </div>
                <PhoneCall className="h-5 w-5 text-indigo-600" />
              </CardContent>
            </Card>
            <Card className="border-border shadow-xs">
              <CardContent className="p-4 flex items-center justify-between">
                <div>
                  <p className="text-xs text-muted-foreground">Answered Today</p>
                  <p className="text-2xl font-bold mt-1">{liveReport.summary?.answeredCalls ?? 0}</p>
                </div>
                <CheckCircle2 className="h-5 w-5 text-emerald-600" />
              </CardContent>
            </Card>
            <Card className="border-border shadow-xs">
              <CardContent className="p-4 flex items-center justify-between">
                <div>
                  <p className="text-xs text-muted-foreground">Avg Answer Rate</p>
                  <p className="text-2xl font-bold mt-1">{liveReport.summary?.avgAnswerRate ?? 0}%</p>
                </div>
                <Percent className="h-5 w-5 text-sky-600" />
              </CardContent>
            </Card>
          </div>

          <Card className="border-border shadow-xs">
            <CardHeader className="pb-3 border-b border-border flex flex-row items-center justify-between">
              <div>
                <CardTitle className="text-base font-semibold">Live Daily Agent Scorecard</CardTitle>
                <CardDescription className="text-xs">Work/Talk/Idle/Break time and answer efficiency for today</CardDescription>
              </div>
              <div className="flex items-center gap-2">
                <Button size="sm" variant="outline" className="h-8 text-xs gap-1" onClick={loadLiveReport}>
                  <RefreshCw className="h-3.5 w-3.5" /> Refresh
                </Button>
                <Button size="sm" variant="outline" className="h-8 text-xs gap-1" onClick={() => exportReportCsv(liveReport.agents, 'agent-live-report')}>
                  <Download className="h-3.5 w-3.5" /> Export
                </Button>
              </div>
            </CardHeader>
            <CardContent className="p-0">{renderReportTable(liveReport.agents)}</CardContent>
          </Card>
        </TabsContent>

        {/* 3. AGENT HISTORY REPORT */}
        <TabsContent value="history" className="space-y-4">
          <Card className="border-border shadow-xs">
            <CardHeader className="pb-3 border-b border-border flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div>
                <CardTitle className="text-base font-semibold">Historical Agent Telemetry</CardTitle>
                <CardDescription className="text-xs">Filter historical session durations, talk times, and answer rates</CardDescription>
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                <Input type="date" className="h-8 text-xs w-36" value={histDateFrom} onChange={(e) => setHistDateFrom(e.target.value)} />
                <Input type="date" className="h-8 text-xs w-36" value={histDateTo} onChange={(e) => setHistDateTo(e.target.value)} />
                <label className="flex items-center gap-1.5 text-xs cursor-pointer px-2">
                  <input type="checkbox" checked={hideInactive} onChange={(e) => setHideInactive(e.target.checked)} />
                  Hide Inactive
                </label>
                <Button size="sm" variant="outline" className="h-8 text-xs gap-1" onClick={() => exportReportCsv(historyReport.agents, 'agent-history-report')}>
                  <Download className="h-3.5 w-3.5" /> Export
                </Button>
              </div>
            </CardHeader>
            <CardContent className="p-0">{renderReportTable(historyReport.agents)}</CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      {/* Edit Agent Telephony & Schedule Modal */}
      <Dialog open={editModalOpen} onOpenChange={setEditModalOpen}>
        <DialogContent className="sm:max-w-xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Configure Agent — {selectedAgent?.full_name}</DialogTitle>
            <DialogDescription className="text-xs">
              Syncs extension & DID binding with IVR Solutions and updates CRM working hours schedule
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 text-xs py-2">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <Label className="text-xs">Extension *</Label>
                <Input value={agentForm.agent_extension} onChange={(e) => setAgentForm({ ...agentForm, agent_extension: e.target.value })} className="font-mono" />
              </div>
              <div>
                <Label className="text-xs">Mobile / SIP Phone</Label>
                <Input value={agentForm.phone} onChange={(e) => setAgentForm({ ...agentForm, phone: e.target.value })} className="font-mono" />
              </div>
              <div>
                <Label className="text-xs">Assigned DID</Label>
                <Select value={agentForm.did_number || 'none'} onValueChange={(v) => setAgentForm({ ...agentForm, did_number: v === 'none' ? '' : v })}>
                  <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">Default DID</SelectItem>
                    {dids.map((d) => <SelectItem key={d.id} value={d.did_number}>{d.did_number}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div>
                <Label className="text-xs">VoIP Protocol</Label>
                <Select value={agentForm.voip_protocol} onValueChange={(v) => setAgentForm({ ...agentForm, voip_protocol: v })}>
                  <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="WebRTC">WebRTC</SelectItem>
                    <SelectItem value="SIP">SIP</SelectItem>
                    <SelectItem value="PSTN">PSTN</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label className="text-xs">Routing Pref</Label>
                <Select value={agentForm.routing_preference} onValueChange={(v) => setAgentForm({ ...agentForm, routing_preference: v })}>
                  <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="parallel">Parallel</SelectItem>
                    <SelectItem value="sequential">Sequential</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label className="text-xs">Connectivity</Label>
                <Select value={agentForm.connectivity_mode} onValueChange={(v) => setAgentForm({ ...agentForm, connectivity_mode: v })}>
                  <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="apps">Web/Mobile App</SelectItem>
                    <SelectItem value="pstn">GSM / PSTN</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label className="text-xs">Auto Answer</Label>
                <Select value={agentForm.auto_answer} onValueChange={(v) => setAgentForm({ ...agentForm, auto_answer: v })}>
                  <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="no">No</SelectItem>
                    <SelectItem value="yes">Yes</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="space-y-2">
              <Label className="text-xs font-semibold flex items-center gap-1.5">
                <Clock className="h-3.5 w-3.5" /> Working Hours Automation Schedule
              </Label>
              <div className="border border-border rounded-lg divide-y divide-border">
                {schedule.map((row, idx) => (
                  <div key={row.day} className="p-2 grid grid-cols-3 items-center gap-2">
                    <label className="flex items-center gap-2 font-medium">
                      <input
                        type="checkbox"
                        checked={row.enabled}
                        onChange={(e) => {
                          const next = [...schedule];
                          next[idx] = { ...row, enabled: e.target.checked };
                          setSchedule(next);
                        }}
                      />
                      {row.day}
                    </label>
                    <Input
                      className="h-7 text-xs"
                      type="time"
                      value={row.start}
                      disabled={!row.enabled}
                      onChange={(e) => {
                        const next = [...schedule];
                        next[idx] = { ...row, start: e.target.value };
                        setSchedule(next);
                      }}
                    />
                    <Input
                      className="h-7 text-xs"
                      type="time"
                      value={row.end}
                      disabled={!row.enabled}
                      onChange={(e) => {
                        const next = [...schedule];
                        next[idx] = { ...row, end: e.target.value };
                        setSchedule(next);
                      }}
                    />
                  </div>
                ))}
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setEditModalOpen(false)}>Cancel</Button>
            <Button size="sm" className="bg-indigo-600 hover:bg-indigo-700 text-white" onClick={saveAgentConfig}>Save Configuration</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
