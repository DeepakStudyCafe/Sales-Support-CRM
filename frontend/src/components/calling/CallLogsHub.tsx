"use client";

import React, { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { PageHeader } from '@/components/layout/PageHeader';
import { TablePagination } from '@/components/tables/TablePagination';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import api from '@/services/api';
import { toast } from 'sonner';
import {
  PhoneIncoming,
  PhoneOutgoing,
  PhoneMissed,
  PhoneForwarded,
  Search,
  RefreshCw,
  Download,
  ChevronLeft,
  ChevronRight,
  Edit3,
  Sparkles,
  Ban,
  ExternalLink,
  Volume2,
  Clock,
  History,
  ShieldCheck,
} from 'lucide-react';

interface CallLogsHubProps {
  initialTab?: string;
}

export function CallLogsHub({ initialTab = 'inbound' }: CallLogsHubProps) {
  const [activeTab, setActiveTab] = useState(initialTab);
  const [calls, setCalls] = useState<any[]>([]);
  const [callers, setCallers] = useState<any[]>([]);
  const [maskingLogs, setMaskingLogs] = useState<any[]>([]);
  const [dids, setDids] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isSyncing, setIsSyncing] = useState(false);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [didFilter, setDidFilter] = useState('all');
  const [noteFilter, setNoteFilter] = useState('all');
  const [hasRecording, setHasRecording] = useState(false);
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  const [pagination, setPagination] = useState({ page: 1, limit: 15, total: 0, totalPages: 1 });

  // Edit Note & Tag Dialog
  const [noteModalOpen, setNoteModalOpen] = useState(false);
  const [selectedCall, setSelectedCall] = useState<any>(null);
  const [noteForm, setNoteForm] = useState({ outcome: '', callTag: '', notes: '' });

  // Call Analysis Dialog
  const [analysisModalOpen, setAnalysisModalOpen] = useState(false);
  const [analysisResult, setAnalysisResult] = useState<any>(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);

  // Caller Timeline Dialog
  const [timelineModalOpen, setTimelineModalOpen] = useState(false);
  const [timelineData, setTimelineData] = useState<any>(null);

  useEffect(() => {
    api.get('/ivr/dids')
      .then((r) => setDids(r.data?.data || []))
      .catch(() => toast.error('Failed to load DID list'));
  }, []);

  const fetchData = useCallback(async () => {
    setIsLoading(true);
    try {
      if (activeTab === 'tracker') {
        const res = await api.get('/calls/callers', {
          params: {
            page: pagination.page,
            limit: pagination.limit,
            search: search || undefined,
            dateFrom: dateFrom || undefined,
            dateTo: dateTo || undefined,
          },
        });
        if (res.data?.success) {
          setCallers(res.data.data || []);
          if (res.data.pagination) setPagination((prev) => ({ ...prev, ...res.data.pagination }));
        }
      } else if (activeTab === 'masking') {
        const res = await api.get('/ivr/click-connect');
        if (res.data?.success) {
          let rows: any[] = res.data.data || [];
          if (search.trim()) {
            const q = search.trim().toLowerCase();
            rows = rows.filter(
              (r) =>
                String(r.first_phone || '').toLowerCase().includes(q) ||
                String(r.second_phone || '').toLowerCase().includes(q) ||
                String(r.did || '').toLowerCase().includes(q) ||
                String(r.created_by_name || '').toLowerCase().includes(q)
            );
          }
          setMaskingLogs(rows);
          setPagination((prev) => ({ ...prev, page: 1, total: rows.length, totalPages: 1 }));
        }
      } else {
        const params: Record<string, any> = {
          page: pagination.page,
          limit: pagination.limit,
          search: search || undefined,
          did: didFilter !== 'all' ? didFilter : undefined,
          noteStatus: noteFilter !== 'all' ? noteFilter : undefined,
          hasRecording: hasRecording ? 'true' : undefined,
          dateFrom: dateFrom || undefined,
          dateTo: dateTo || undefined,
        };

        if (activeTab === 'inbound') params.direction = 'inbound';
        else if (activeTab === 'outbound') params.direction = 'outbound';
        else if (activeTab === 'missed') params.status = 'missed';
        else if (activeTab === 'click2call') params.callType = 'Click2Call';
        else if (activeTab === 'dialer') params.callType = 'Dialer';
        else if (activeTab === 'voicemail') params.status = 'voicemail';

        if (statusFilter !== 'all' && activeTab !== 'missed' && activeTab !== 'voicemail') {
          params.status = statusFilter;
        }

        const res = await api.get('/calls/history', { params });
        if (res.data?.success) {
          setCalls(res.data.data || []);
          if (res.data.pagination) setPagination((prev) => ({ ...prev, ...res.data.pagination }));
        }
      }
    } catch {
      toast.error('Failed to fetch telephony records');
    } finally {
      setIsLoading(false);
    }
  }, [activeTab, pagination.page, pagination.limit, search, statusFilter, didFilter, noteFilter, hasRecording, dateFrom, dateTo]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const handleSync = async () => {
    setIsSyncing(true);
    try {
      const res = await api.post('/calls/sync-logs', {
        fromDate: dateFrom || undefined,
        toDate: dateTo || undefined,
      });
      toast.success(res.data?.message || 'Synced CDR logs from IVR provider');
      fetchData();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to sync IVR call logs');
    } finally {
      setIsSyncing(false);
    }
  };

  const openNoteModal = (call: any) => {
    setSelectedCall(call);
    setNoteForm({
      outcome: call.outcome || '',
      callTag: call.call_tag || '',
      notes: call.notes || '',
    });
    setNoteModalOpen(true);
  };

  const saveNote = async () => {
    if (!selectedCall) return;
    try {
      await api.patch(`/calls/${selectedCall.id}/note`, noteForm);
      toast.success('Call disposition & notes updated');
      setNoteModalOpen(false);
      fetchData();
    } catch {
      toast.error('Failed to update call note');
    }
  };

  const handleAnalyzeCall = async (call: any) => {
    setSelectedCall(call);
    setIsAnalyzing(true);
    setAnalysisModalOpen(true);
    setAnalysisResult(null);
    try {
      const res = await api.post(`/calls/${call.id}/analyze`);
      setAnalysisResult(res.data?.data || {});
    } catch {
      toast.error('Call analysis failed');
    } finally {
      setIsAnalyzing(false);
    }
  };

  const openCallerTimeline = async (phone: string) => {
    if (!phone) return;
    try {
      const res = await api.get(`/calls/callers/${encodeURIComponent(phone)}/timeline`);
      setTimelineData(res.data?.data || null);
      setTimelineModalOpen(true);
    } catch {
      toast.error('Failed to load caller timeline');
    }
  };

  const handleBlockNumber = async (phone: string) => {
    if (!phone) return;
    try {
      await api.post('/ivr/blocked-numbers', { phone, reason: 'Blocked from Call Logs Hub' });
      toast.success(`Caller ${phone} added to blocklist`);
      fetchData();
    } catch {
      toast.error('Failed to block caller number');
    }
  };

  const handleExportCsv = () => {
    const rows = activeTab === 'tracker' ? callers : activeTab === 'masking' ? maskingLogs : calls;
    if (!rows.length) {
      toast.info('No records to export');
      return;
    }
    const headers =
      activeTab === 'tracker'
        ? ['Phone', 'Client', 'Email', 'Call Count', 'Total Duration', 'Last Call', 'Last Flow', 'Status']
        : activeTab === 'masking'
          ? ['Date', 'Party A', 'Party B', 'Virtual DID', 'Mode', 'Status', 'Duration(s)']
          : ['Date', 'Direction', 'Type', 'Caller Phone', 'Client', 'DID', 'Agent', 'Duration(s)', 'Status', 'Tag', 'Notes'];
    const lines = rows.map((r) =>
      activeTab === 'tracker'
        ? [r.phone, r.contact_name || '', r.contact_email || '', r.call_count, r.total_duration, r.last_call_at, r.last_flow || '', r.callback_status || '']
        : activeTab === 'masking'
          ? [r.created_at, r.first_phone, r.second_phone, r.did, r.mode, r.status, r.duration || 0]
          : [
              r.initiated_at || r.created_at,
              r.direction,
              r.call_type || r.direction,
              r.direction === 'outbound' ? (r.customer_number || r.caller_number) : (r.caller_number || r.customer_number),
              r.contact_name || '',
              r.did_number || '',
              r.agent_name || r.attended_by || r.agent_extension || '',
              r.duration ?? r.duration_seconds ?? 0,
              r.status,
              r.call_tag || '',
              (r.notes || '').replace(/"/g, '""'),
            ]
    );
    const csv = [headers.join(','), ...lines.map((l) => l.map((v) => `"${v ?? ''}"`).join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `ivr-${activeTab}-logs.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const formatDur = (s?: number) => {
    const sec = Number(s || 0);
    const m = Math.floor(sec / 60);
    const rem = sec % 60;
    return m > 0 ? `${m}m ${rem}s` : `${rem}s`;
  };

  return (
    <div className="space-y-6 pb-8">
      <PageHeader
        title="Telephony Call Logs Hub"
        subtitle="Unified multi-channel CDR explorer for Inbound, Outbound, Missed, Click2Call, Dialer, Masking, and Incoming Call Tracker."
        actions={
          <div className="flex items-center gap-2 flex-wrap">
            <Button variant="outline" size="sm" onClick={handleExportCsv} className="gap-1.5 text-xs">
              <Download className="h-3.5 w-3.5" /> Export CSV
            </Button>
            <Button
              size="sm"
              onClick={handleSync}
              disabled={isSyncing}
              className="gap-1.5 text-xs bg-indigo-600 hover:bg-indigo-700 text-white"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
              {isSyncing ? 'Syncing...' : 'Sync IVR CDR'}
            </Button>
          </div>
        }
      />

      <Tabs
        value={activeTab}
        onValueChange={(val) => {
          setActiveTab(val);
          setPagination((prev) => ({ ...prev, page: 1 }));
        }}
        className="space-y-4"
      >
        <TabsList className="w-fit max-w-full flex flex-wrap items-center justify-start h-auto gap-1.5 rounded-xl border border-border bg-card p-1.5 shadow-sm [&_[role=tab]]:rounded-lg [&_[role=tab]]:px-3.5 [&_[role=tab]]:py-2 [&_[role=tab]]:text-xs [&_[role=tab]]:font-semibold [&_[role=tab]]:text-muted-foreground [&_[role=tab]:hover]:bg-muted/70 [&_[role=tab]:hover]:text-foreground [&_[role=tab][data-state=active]]:bg-primary [&_[role=tab][data-state=active]]:text-primary-foreground [&_[role=tab][data-state=active]]:shadow-sm [&_[role=tab][data-state=active]_svg]:text-primary-foreground">
          <TabsTrigger value="inbound" className="text-xs gap-1.5">
            <PhoneIncoming className="h-3.5 w-3.5 text-emerald-600" /> Inbound
          </TabsTrigger>
          <TabsTrigger value="outbound" className="text-xs gap-1.5">
            <PhoneOutgoing className="h-3.5 w-3.5 text-indigo-600" /> Outbound
          </TabsTrigger>
          <TabsTrigger value="missed" className="text-xs gap-1.5">
            <PhoneMissed className="h-3.5 w-3.5 text-rose-600" /> Missed
          </TabsTrigger>
          <TabsTrigger value="click2call" className="text-xs gap-1.5">
            <PhoneForwarded className="h-3.5 w-3.5 text-sky-600" /> Click2Call
          </TabsTrigger>
          <TabsTrigger value="dialer" className="text-xs gap-1.5">
            Dialer Logs
          </TabsTrigger>
          <TabsTrigger value="masking" className="text-xs gap-1.5">
            <ShieldCheck className="h-3.5 w-3.5 text-amber-600" /> Number Masking
          </TabsTrigger>
          <TabsTrigger value="voicemail" className="text-xs gap-1.5">
            Voicemail
          </TabsTrigger>
          <TabsTrigger value="tracker" className="text-xs gap-1.5">
            <History className="h-3.5 w-3.5 text-indigo-600" /> Incoming Call Tracker
          </TabsTrigger>
        </TabsList>

        <Card className="border-border shadow-xs">
          {/* Filter Bar */}
          <div className="p-4 border-b border-border flex flex-wrap gap-2 items-center bg-muted/20">
            <div className="relative flex-1 min-w-[240px]">
              <Search className="h-3.5 w-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <Input
                className="pl-8 h-8 text-xs"
                placeholder="Search phone, client, email, agent, flow..."
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPagination((p) => ({ ...p, page: 1 }));
                }}
              />
            </div>
            {activeTab !== 'tracker' && (
              <>
                <Select value={didFilter} onValueChange={(v) => { setDidFilter(v); setPagination((p) => ({ ...p, page: 1 })); }}>
                  <SelectTrigger className="h-8 text-xs w-[138px]"><SelectValue placeholder="All DIDs" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All DID Numbers</SelectItem>
                    {dids.map((d) => <SelectItem key={d.id} value={d.did_number}>{d.did_number}</SelectItem>)}
                  </SelectContent>
                </Select>
                <Select value={statusFilter} onValueChange={(v) => { setStatusFilter(v); setPagination((p) => ({ ...p, page: 1 })); }}>
                  <SelectTrigger className="h-8 text-xs w-[125px]"><SelectValue placeholder="Call Status" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Statuses</SelectItem>
                    <SelectItem value="answered">Answered</SelectItem>
                    <SelectItem value="completed">Completed</SelectItem>
                    <SelectItem value="missed">Missed</SelectItem>
                    <SelectItem value="failed">Failed</SelectItem>
                  </SelectContent>
                </Select>
                <Select value={noteFilter} onValueChange={(v) => { setNoteFilter(v); setPagination((p) => ({ ...p, page: 1 })); }}>
                  <SelectTrigger className="h-8 text-xs w-[125px]"><SelectValue placeholder="Note Filter" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Notes</SelectItem>
                    <SelectItem value="with_notes">With Notes</SelectItem>
                    <SelectItem value="missing_notes">Missing Notes</SelectItem>
                  </SelectContent>
                </Select>
              </>
            )}
            <div className="flex items-center gap-1.5 flex-nowrap shrink-0">
              <Input type="date" className="h-8 text-xs w-[126px]" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} />
              <Input type="date" className="h-8 text-xs w-[126px]" value={dateTo} onChange={(e) => setDateTo(e.target.value)} />
            </div>
            {activeTab !== 'tracker' && (
              <label className="w-full flex items-center gap-1.5 text-xs text-muted-foreground cursor-pointer pt-0.5">
                <input
                  type="checkbox"
                  checked={hasRecording}
                  onChange={(e) => {
                    setHasRecording(e.target.checked);
                    setPagination((p) => ({ ...p, page: 1 }));
                  }}
                />
                Show only calls with audio recording available
              </label>
            )}
          </div>

          {/* Data Table */}
          <div className="max-h-[calc(100vh-300px)] overflow-auto">
            {activeTab === 'tracker' ? (
              <table className="w-full text-left text-xs font-sans">
                <thead className="sticky top-0 z-20 bg-indigo-50/95 dark:bg-slate-900/95 backdrop-blur-xs shadow-[0_1px_0_0_hsl(var(--border))]">
                  <tr className="text-xs font-semibold text-indigo-700 dark:text-indigo-300">
                    <th className="py-2.5 px-3 whitespace-nowrap">Caller / Client</th>
                    <th className="py-2.5 px-3 whitespace-nowrap">Call Count</th>
                    <th className="py-2.5 px-3 whitespace-nowrap">Total Duration</th>
                    <th className="py-2.5 px-3 whitespace-nowrap">Last Flow / Attended By</th>
                    <th className="py-2.5 px-3 whitespace-nowrap">Callback Status</th>
                    <th className="py-2.5 px-3 whitespace-nowrap text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border [&_tr:nth-child(odd)]:bg-white [&_tr:nth-child(even)]:bg-slate-50/90 dark:[&_tr:nth-child(odd)]:bg-slate-950 dark:[&_tr:nth-child(even)]:bg-slate-900/40">
                  {isLoading ? (
                    <tr><td colSpan={6} className="p-8 text-center text-muted-foreground">Loading caller tracker...</td></tr>
                  ) : callers.length === 0 ? (
                    <tr><td colSpan={6} className="p-8 text-center text-muted-foreground">No callers found.</td></tr>
                  ) : (
                    callers.map((c, i) => (
                      <tr key={c.phone || i} className="hover:bg-muted/20">
                        <td className="p-3">
                          <div className="font-semibold text-foreground">{c.contact_name || c.phone}</div>
                          <div className="font-mono text-[11px] text-muted-foreground">{c.phone}</div>
                          {c.contact_email && <div className="text-[11px] text-muted-foreground">{c.contact_email}</div>}
                        </td>
                        <td className="p-3 font-bold">{c.call_count}</td>
                        <td className="p-3 font-mono">{formatDur(c.total_duration)}</td>
                        <td className="p-3">
                          <div>{c.last_flow || 'Direct IVR'}</div>
                          <div className="text-[11px] text-muted-foreground">{c.last_attended_by || '-'}</div>
                        </td>
                        <td className="p-3">
                          {c.is_blocked ? (
                            <Badge variant="destructive" className="text-[10px]">Blocked</Badge>
                          ) : (
                            <Badge variant="outline" className="text-[10px] capitalize">{c.callback_status || 'Tracked'}</Badge>
                          )}
                        </td>
                        <td className="p-3 text-right space-x-1 whitespace-nowrap">
                          <Button size="sm" variant="outline" className="h-7 text-xs gap-1" onClick={() => openCallerTimeline(c.phone)}>
                            <History className="h-3 w-3" /> Timeline
                          </Button>
                          {(c.resolved_customer_id || c.resolved_lead_id || c.customer_id || c.lead_id) && (
                            <Link href={`/contact-360?id=${c.resolved_customer_id || c.customer_id || c.resolved_lead_id || c.lead_id}`}>
                              <Button size="sm" variant="ghost" className="h-7 text-xs gap-1">
                                <ExternalLink className="h-3 w-3" /> 360
                              </Button>
                            </Link>
                          )}
                          {!c.is_blocked && (
                            <Button size="sm" variant="ghost" className="h-7 w-7 p-0 text-rose-600" onClick={() => handleBlockNumber(c.phone)} title="Block Caller">
                              <Ban className="h-3.5 w-3.5" />
                            </Button>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            ) : activeTab === 'masking' ? (
              <table className="w-full text-left text-xs font-sans">
                <thead className="sticky top-0 z-20 bg-indigo-50/95 dark:bg-slate-900/95 backdrop-blur-xs shadow-[0_1px_0_0_hsl(var(--border))]">
                  <tr className="text-xs font-semibold text-indigo-700 dark:text-indigo-300">
                    <th className="py-2.5 px-3 whitespace-nowrap">Timestamp</th>
                    <th className="py-2.5 px-3 whitespace-nowrap">Party A &lt;-&gt; Party B</th>
                    <th className="py-2.5 px-3 whitespace-nowrap">Virtual DID</th>
                    <th className="py-2.5 px-3 whitespace-nowrap">Mode</th>
                    <th className="py-2.5 px-3 whitespace-nowrap">Duration</th>
                    <th className="py-2.5 px-3 whitespace-nowrap">Status</th>
                    <th className="py-2.5 px-3 whitespace-nowrap">Recording</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border [&_tr:nth-child(odd)]:bg-white [&_tr:nth-child(even)]:bg-slate-50/90 dark:[&_tr:nth-child(odd)]:bg-slate-950 dark:[&_tr:nth-child(even)]:bg-slate-900/40">
                  {isLoading ? (
                    <tr><td colSpan={7} className="p-8 text-center text-muted-foreground">Loading number masking sessions...</td></tr>
                  ) : maskingLogs.length === 0 ? (
                    <tr><td colSpan={7} className="p-8 text-center text-muted-foreground">No number masking sessions logged yet.</td></tr>
                  ) : (
                    maskingLogs.map((m) => (
                      <tr key={m.id} className="hover:bg-muted/20">
                        <td className="p-3 whitespace-nowrap text-muted-foreground">
                          {m.created_at ? new Date(m.created_at).toLocaleString() : '-'}
                        </td>
                        <td className="p-3 font-mono font-semibold text-foreground">
                          {m.first_phone} &lt;-&gt; {m.second_phone}
                        </td>
                        <td className="p-3 font-mono">{m.did}</td>
                        <td className="p-3 capitalize"><Badge variant="outline" className="text-[10px]">{m.mode || 'single'}</Badge></td>
                        <td className="p-3 font-mono">{formatDur(m.duration)}</td>
                        <td className="p-3 capitalize"><Badge variant="secondary" className="text-[10px]">{m.status}</Badge></td>
                        <td className="p-3">
                          {m.recording_url ? (
                            <audio controls preload="none" className="h-7 w-40"><source src={m.recording_url} /></audio>
                          ) : (
                            <span className="text-[11px] text-muted-foreground">None</span>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            ) : (
              <table className="w-full text-left text-xs font-sans">
                <thead className="sticky top-0 z-20 bg-indigo-50/95 dark:bg-slate-900/95 backdrop-blur-xs shadow-[0_1px_0_0_hsl(var(--border))]">
                  <tr className="text-xs font-semibold text-indigo-700 dark:text-indigo-300">
                    <th className="py-2.5 px-3 whitespace-nowrap">Timestamp</th>
                    <th className="py-2.5 px-3 whitespace-nowrap">Client / Number</th>
                    <th className="py-2.5 px-3 whitespace-nowrap">DID / Flow / DTMF</th>
                    <th className="py-2.5 px-3 whitespace-nowrap">Agent / Ext</th>
                    <th className="py-2.5 px-3 whitespace-nowrap">Duration Metrics</th>
                    <th className="py-2.5 px-3 whitespace-nowrap">Status & Note</th>
                    <th className="py-2.5 px-3 whitespace-nowrap">Recording</th>
                    <th className="py-2.5 px-3 whitespace-nowrap text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border [&_tr:nth-child(odd)]:bg-white [&_tr:nth-child(even)]:bg-slate-50/90 dark:[&_tr:nth-child(odd)]:bg-slate-950 dark:[&_tr:nth-child(even)]:bg-slate-900/40">
                  {isLoading ? (
                    <tr><td colSpan={8} className="p-8 text-center text-muted-foreground">Loading call records...</td></tr>
                  ) : calls.length === 0 ? (
                    <tr><td colSpan={8} className="p-8 text-center text-muted-foreground">No matching call logs found.</td></tr>
                  ) : (
                    calls.map((c) => {
                      const phone = (c.direction || '').toLowerCase() === 'inbound'
                        ? (c.caller_number || c.caller_phone || c.customer_number || c.callee_phone)
                        : (c.customer_number || c.callee_phone || c.caller_number || c.caller_phone);
                      const customerId = c.resolved_customer_id || c.customer_id;
                      const leadId = c.resolved_lead_id || c.lead_id;
                      const callTimestamp = c.initiated_at || c.created_at;
                      const callDuration = c.duration ?? c.duration_seconds ?? 0;
                      return (
                        <tr key={c.id} className="hover:bg-muted/20">
                          <td className="p-3 whitespace-nowrap text-muted-foreground">
                            <div>{callTimestamp ? new Date(callTimestamp).toLocaleDateString() : '-'}</div>
                            <div className="text-[11px] font-mono">{callTimestamp ? new Date(callTimestamp).toLocaleTimeString() : ''}</div>
                            <Badge variant="outline" className="text-[10px] mt-1 capitalize">{c.call_type || c.direction}</Badge>
                          </td>
                          <td className="p-3">
                            <div className="font-semibold text-foreground">{c.contact_name || phone || 'Unknown'}</div>
                            <button
                              type="button"
                              onClick={() => openCallerTimeline(phone)}
                              className="font-mono text-[11px] text-indigo-600 dark:text-indigo-400 hover:underline block"
                            >
                              {phone || '-'}
                            </button>
                            {c.contact_email && <div className="text-[11px] text-muted-foreground">{c.contact_email}</div>}
                          </td>
                          <td className="p-3">
                            <div className="font-mono">{c.did_number || '-'}</div>
                            <div className="text-[11px] text-muted-foreground">{c.call_flow_name || '-'}</div>
                            {c.dtmf_input && <Badge variant="secondary" className="text-[10px] mt-0.5">DTMF: {c.dtmf_input}</Badge>}
                          </td>
                          <td className="p-3">
                            <div className="font-medium">{c.agent_name || c.attended_by || '-'}</div>
                            <div className="font-mono text-[11px] text-muted-foreground">
                              {c.agent_extension || (c.direction === 'outbound' ? c.caller_number : '') ? `Ext ${c.agent_extension || c.caller_number}` : ''}
                            </div>
                          </td>
                          <td className="p-3 font-mono text-[11px] space-y-0.5">
                            <div>Talk: <span className="font-semibold text-foreground">{formatDur(callDuration)}</span></div>
                            <div className="text-muted-foreground">
                              IVR {c.ivr_duration || 0}s • Ring {c.ring_duration || 0}s
                            </div>
                            {c.disconnected_by && <div className="text-[10px] text-muted-foreground capitalize">By: {c.disconnected_by}</div>}
                          </td>
                          <td className="p-3 max-w-[200px]">
                            <Badge variant="outline" className="text-[10px] capitalize">{c.status || 'logged'}</Badge>
                            {c.call_tag && <Badge variant="secondary" className="text-[10px] ml-1">{c.call_tag}</Badge>}
                            {c.outcome && <div className="text-[11px] font-medium mt-0.5">{c.outcome}</div>}
                            {c.notes && <div className="text-[11px] text-muted-foreground truncate">{c.notes}</div>}
                          </td>
                          <td className="p-3">
                            {c.recording_url ? (
                              <audio controls preload="none" className="h-7 w-40">
                                <source src={c.recording_url} />
                              </audio>
                            ) : (
                              <span className="text-[11px] text-muted-foreground flex items-center gap-1">
                                <Volume2 className="h-3 w-3 opacity-40" /> None
                              </span>
                            )}
                          </td>
                          <td className="p-3 text-right whitespace-nowrap space-x-1">
                            <Button size="sm" variant="ghost" className="h-7 w-7 p-0" onClick={() => openNoteModal(c)} title="Edit Disposition & Note">
                              <Edit3 className="h-3.5 w-3.5" />
                            </Button>
                            <Button size="sm" variant="ghost" className="h-7 w-7 p-0 text-indigo-600" onClick={() => handleAnalyzeCall(c)} title="Analyze Call">
                              <Sparkles className="h-3.5 w-3.5" />
                            </Button>
                            {(customerId || leadId) && (
                              <Link href={`/contact-360?id=${customerId || leadId}`}>
                                <Button size="sm" variant="ghost" className="h-7 w-7 p-0" title="Open Contact 360">
                                  <ExternalLink className="h-3.5 w-3.5" />
                                </Button>
                              </Link>
                            )}
                            <Button size="sm" variant="ghost" className="h-7 w-7 p-0 text-rose-600" onClick={() => handleBlockNumber(phone)} title="Block Caller">
                              <Ban className="h-3.5 w-3.5" />
                            </Button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            )}
          </div>

          <TablePagination
            page={pagination.page}
            limit={pagination.limit}
            total={pagination.total}
            totalPages={pagination.totalPages}
            itemCount={activeTab === 'tracker' ? callers.length : activeTab === 'masking' ? maskingLogs.length : calls.length}
            isLoading={isLoading}
            onPageChange={(p) => setPagination((prev) => ({ ...prev, page: p }))}
            onLimitChange={(newLimit) => setPagination((prev) => ({ ...prev, limit: newLimit, page: 1 }))}
          />
        </Card>
      </Tabs>

      {/* Edit Note Dialog */}
      <Dialog open={noteModalOpen} onOpenChange={setNoteModalOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Update Call Disposition & Note</DialogTitle>
            <DialogDescription className="text-xs">Updates local CRM record and syncs note to IVR Solutions</DialogDescription>
          </DialogHeader>
          <div className="space-y-3 text-xs py-2">
            <div>
              <label className="font-medium block mb-1">Outcome / Disposition</label>
              <Input value={noteForm.outcome} onChange={(e) => setNoteForm({ ...noteForm, outcome: e.target.value })} placeholder="Interested / Callback / Resolved" />
            </div>
            <div>
              <label className="font-medium block mb-1">Call Tag</label>
              <Input value={noteForm.callTag} onChange={(e) => setNoteForm({ ...noteForm, callTag: e.target.value })} placeholder="Hot Lead / Renewal / Support" />
            </div>
            <div>
              <label className="font-medium block mb-1">Detailed Call Note</label>
              <Textarea rows={3} value={noteForm.notes} onChange={(e) => setNoteForm({ ...noteForm, notes: e.target.value })} placeholder="Summarize discussion..." />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setNoteModalOpen(false)}>Cancel</Button>
            <Button size="sm" className="bg-indigo-600 hover:bg-indigo-700 text-white" onClick={saveNote}>Save Note</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Call Analysis Dialog */}
      <Dialog open={analysisModalOpen} onOpenChange={setAnalysisModalOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><Sparkles className="h-4 w-4 text-indigo-600" /> Call Telemetry & Quality Analysis</DialogTitle>
          </DialogHeader>
          {isAnalyzing ? (
            <div className="p-6 text-center text-xs text-muted-foreground">Analyzing call metrics & transcript...</div>
          ) : analysisResult ? (
            <div className="space-y-3 text-xs py-2">
              <div className="grid grid-cols-3 gap-2">
                <div className="p-2.5 rounded-lg bg-muted/40 border border-border">
                  <span className="text-[10px] text-muted-foreground block">Sentiment</span>
                  <span className="font-semibold capitalize">{analysisResult.CustomerSentiment || analysisResult.sentiment || 'Neutral'}</span>
                </div>
                <div className="p-2.5 rounded-lg bg-muted/40 border border-border">
                  <span className="text-[10px] text-muted-foreground block">Agent Score</span>
                  <span className="font-semibold">{analysisResult.AgentPerformance?.Score ?? analysisResult.qualityScore ?? 7.0}/10</span>
                </div>
                <div className="p-2.5 rounded-lg bg-muted/40 border border-border">
                  <span className="text-[10px] text-muted-foreground block">Call Nature</span>
                  <span className="font-semibold">{analysisResult.CallNature || analysisResult.CallPurpose || 'General'}</span>
                </div>
              </div>
              <div className="p-3 rounded-lg border border-border bg-muted/20 space-y-1.5">
                <p className="font-semibold">{analysisResult.Title || 'Summary & Feedback'}</p>
                <p className="text-muted-foreground">{analysisResult.CallSummary || analysisResult.summary || 'Telemetry evaluated cleanly.'}</p>
                {analysisResult.AgentPerformance?.Comments && (
                  <p className="text-[11px] text-muted-foreground italic">{analysisResult.AgentPerformance.Comments}</p>
                )}
              </div>
            </div>
          ) : null}
          <DialogFooter>
            <Button size="sm" onClick={() => setAnalysisModalOpen(false)}>Close</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Caller Timeline Dialog */}
      <Dialog open={timelineModalOpen} onOpenChange={setTimelineModalOpen}>
        <DialogContent className="sm:max-w-xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Clock className="h-4 w-4 text-indigo-600" /> Caller Journey — {timelineData?.phone}
            </DialogTitle>
            <DialogDescription className="text-xs">
              {timelineData?.contact ? `${timelineData.contact.name || timelineData.contact.first_name || ''} (${timelineData.contact.email || 'No email'})` : 'Unlinked Caller'}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2.5 py-2 text-xs">
            {(timelineData?.calls || []).map((tc: any) => {
              const tcDate = tc.initiated_at || tc.created_at;
              const tcDur = tc.duration ?? tc.duration_seconds ?? 0;
              return (
                <div key={tc.id} className="p-3 rounded-lg border border-border flex items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <Badge variant="outline" className="text-[10px] capitalize">{tc.direction}</Badge>
                      <Badge variant="secondary" className="text-[10px] capitalize">{tc.status}</Badge>
                      <span className="text-muted-foreground">{tcDate ? new Date(tcDate).toLocaleString() : '-'}</span>
                    </div>
                    <p className="text-muted-foreground mt-1">
                      Agent: <strong>{tc.agent_name || tc.attended_by || tc.agent_extension || '-'}</strong> • Duration: {formatDur(tcDur)}
                    </p>
                    {tc.notes && <p className="mt-1 text-foreground">{tc.notes}</p>}
                  </div>
                  {tc.recording_url && (
                    <audio controls preload="none" className="h-7 w-36 shrink-0">
                      <source src={tc.recording_url} />
                    </audio>
                  )}
                </div>
              );
            })}
          </div>
          <DialogFooter>
            <Button size="sm" onClick={() => setTimelineModalOpen(false)}>Close</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
