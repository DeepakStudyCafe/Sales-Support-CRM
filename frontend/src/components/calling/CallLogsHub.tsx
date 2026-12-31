"use client";

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import Link from 'next/link';
import { PageHeader } from '@/components/layout/PageHeader';
import { TablePagination } from '@/components/tables/TablePagination';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { useSocket } from '@/contexts/SocketContext';
import { useUrlPageState } from '@/hooks/useUrlPageState';
import api from '@/services/api';
import { toast } from 'sonner';
import {
  Search,
  RefreshCw,
  Download,
  Edit3,
  Sparkles,
  Ban,
  ExternalLink,
  Volume2,
  Clock,
  Copy,
  Check,
  FileText,
  Calendar,
  X,
  PhoneIncoming,
  PhoneOutgoing,
  PhoneMissed,
  History,
  CheckCircle2,
  Eye,
  GitBranch,
  UserCheck,
  Phone,
  MessageCircle,
  MessageSquare,
  Tag,
  BarChart3,
} from 'lucide-react';

export type CallLogsMode = 'inbound' | 'outbound' | 'missed' | 'history';

interface CallLogsHubProps {
  mode?: CallLogsMode;
  initialTab?: string;
}

interface CallSummaryStats {
  filteredTotal: number;
  baselineTotal: number;
  filteredSharePct: number;
  answeredCount: number;
  answeredPct: number;
  missedCount: number;
  missedPct: number;
  recordingCount: number;
  recordingPct: number;
  notedCount: number;
  notedPct: number;
  transcriptCount: number;
  totalDurationSeconds: number;
  answerDurationSeconds: number;
  avgAnswerSeconds: number;
}

const EMPTY_SUMMARY: CallSummaryStats = {
  filteredTotal: 0,
  baselineTotal: 0,
  filteredSharePct: 0,
  answeredCount: 0,
  answeredPct: 0,
  missedCount: 0,
  missedPct: 0,
  recordingCount: 0,
  recordingPct: 0,
  notedCount: 0,
  notedPct: 0,
  transcriptCount: 0,
  totalDurationSeconds: 0,
  answerDurationSeconds: 0,
  avgAnswerSeconds: 0,
};

const MODE_META: Record<CallLogsMode, { title: string; subtitle: string; label: string }> = {
  inbound: {
    title: 'Incoming Calls',
    subtitle: 'Inbound IVR calls, caller tracking & recordings',
    label: 'Incoming',
  },
  outbound: {
    title: 'Outgoing Calls',
    subtitle: 'Outbound agent, Click2Call & dialer logs',
    label: 'Outgoing',
  },
  missed: {
    title: 'Missed Calls',
    subtitle: 'Unanswered calls & callback follow-up tracker',
    label: 'Missed',
  },
  history: {
    title: 'All Call History',
    subtitle: 'Complete multi-channel call & IVR audit trail',
    label: 'All Calls',
  },
};

const formatDateShort = (dateStr?: string | null): string => {
  if (!dateStr) return '-';
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return '-';
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: '2-digit',
    year: '2-digit',
  }).format(d);
};

const formatTimeShort = (dateStr?: string | null): string => {
  if (!dateStr) return '';
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(d);
};

const formatYmdToDdMmYy = (ymd?: string): string => {
  if (!ymd || !/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return '';
  const [y, m, d] = ymd.split('-');
  return `${d}/${m}/${y.slice(-2)}`;
};

const formatFollowupBadge = (dateStr?: string | null): string => {
  if (!dateStr) return '';
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(d);
};

const formatDur = (seconds?: number | null): string => {
  const sec = Math.max(0, Math.round(Number(seconds || 0)));
  const m = Math.floor(sec / 60);
  const rem = sec % 60;
  return m > 0 ? `${m} Min, ${rem} Secs` : `${rem} Secs`;
};

const parseAnalysisJson = (raw?: string | null): Record<string, any> | null => {
  if (!raw) return null;
  try {
    const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
};

export function CallLogsHub({ mode, initialTab }: CallLogsHubProps) {
  const resolvedMode: CallLogsMode = useMemo(() => {
    if (mode) return mode;
    if (initialTab === 'outbound' || initialTab === 'missed' || initialTab === 'history') return initialTab;
    return 'inbound';
  }, [mode, initialTab]);

  const meta = MODE_META[resolvedMode];
  const { socket } = useSocket();
  const isMountedRef = React.useRef(true);
  const foregroundSeqRef = React.useRef(0);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const [calls, setCalls] = useState<any[]>([]);
  const [summary, setSummary] = useState<CallSummaryStats>(EMPTY_SUMMARY);
  const [filterOptions, setFilterOptions] = useState<{
    dids: string[];
    flows: string[];
    statuses: string[];
    noteStatuses: string[];
    tags: string[];
    agents: Array<{ name: string; ext: string; phone: string; userId: string }>;
  }>({ dids: [], flows: [], statuses: [], noteStatuses: [], tags: [], agents: [] });

  const [portalNoteStatuses, setPortalNoteStatuses] = useState<Array<{ id: string; status_name: string; ask_datetime: boolean }>>([]);
  const [portalCallTags, setPortalCallTags] = useState<Array<{ id: string; tag_name: string }>>([]);

  const [isLoading, setIsLoading] = useState(true);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [isSyncing, setIsSyncing] = useState(false);
  const [isBackfilling, setIsBackfilling] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Filters (all positioned above the table, querying entire SQL Server DB)
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [didFilter, setDidFilter] = useState('all');
  const [flowFilter, setFlowFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [noteFilter, setNoteFilter] = useState('all');
  const [tagFilter, setTagFilter] = useState('all');
  const [agentFilter, setAgentFilter] = useState('all');
  const [allFilter, setAllFilter] = useState('all');

  const [flowModalOpen, setFlowModalOpen] = useState(false);
  const [flowDetails, setFlowDetails] = useState<any>(null);
  const [isLoadingFlow, setIsLoadingFlow] = useState(false);

  const { pagination, setPagination, urlReady, applyServerPagination } = useUrlPageState(15, 'limit');

  // Modals
  const [noteModalOpen, setNoteModalOpen] = useState(false);
  const [selectedCall, setSelectedCall] = useState<any>(null);
  const [noteForm, setNoteForm] = useState({ outcome: '', callTag: '', notes: '', followupAt: '' });

  const [transcriptModalOpen, setTranscriptModalOpen] = useState(false);
  const [transcriptCall, setTranscriptCall] = useState<any>(null);
  const [transcriptText, setTranscriptText] = useState('');
  const [isSavingTranscript, setIsSavingTranscript] = useState(false);

  const [analysisModalOpen, setAnalysisModalOpen] = useState(false);
  const [analysisResult, setAnalysisResult] = useState<any>(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);

  const [timelineModalOpen, setTimelineModalOpen] = useState(false);
  const [timelineData, setTimelineData] = useState<any>(null);

  const [hoveredNoteCard, setHoveredNoteCard] = useState<{
    callId: string | number;
    outcome: string;
    callTag: string;
    notes: string;
    followupText: string;
    contactLabel: string;
    agentLabel: string;
    top: number;
    left: number;
    placeAbove: boolean;
  } | null>(null);
  const hoverNoteTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (hoverNoteTimerRef.current) clearTimeout(hoverNoteTimerRef.current);
    };
  }, []);

  const cancelCloseHoverNoteCard = useCallback(() => {
    if (hoverNoteTimerRef.current) {
      clearTimeout(hoverNoteTimerRef.current);
      hoverNoteTimerRef.current = null;
    }
  }, []);

  const scheduleCloseHoverNoteCard = useCallback(() => {
    cancelCloseHoverNoteCard();
    hoverNoteTimerRef.current = setTimeout(() => {
      setHoveredNoteCard(null);
    }, 150);
  }, [cancelCloseHoverNoteCard]);

  const openHoverNoteCard = useCallback(
    (
      e: React.MouseEvent<HTMLElement>,
      payload: {
        callId: string | number;
        outcome: string;
        callTag: string;
        notes: string;
        followupText: string;
        contactLabel: string;
        agentLabel: string;
      }
    ) => {
      cancelCloseHoverNoteCard();
      const rect = e.currentTarget.getBoundingClientRect();
      const cardWidth = 350;
      const left = Math.max(12, Math.min(rect.left, window.innerWidth - cardWidth - 16));
      const spaceBelow = window.innerHeight - rect.bottom;
      const placeAbove = spaceBelow < 240 && rect.top > 240;
      const top = placeAbove ? rect.top - 8 : rect.bottom + 8;
      setHoveredNoteCard({
        ...payload,
        top,
        left,
        placeAbove,
      });
    },
    [cancelCloseHoverNoteCard]
  );

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSearch(search);
    }, 300);
    return () => clearTimeout(t);
  }, [search]);

  useEffect(() => {
    setPagination((prev) => ({ ...prev, page: 1 }));
    setStatusFilter('all');
    setDidFilter('all');
    setFlowFilter('all');
    setNoteFilter('all');
    setTagFilter('all');
    setAgentFilter('all');
    setAllFilter('all');
  }, [resolvedMode]);

  useEffect(() => {
    const scopeParams: Record<string, string> = {};
    if (resolvedMode === 'inbound') scopeParams.direction = 'inbound';
    else if (resolvedMode === 'outbound') scopeParams.direction = 'outbound';
    else if (resolvedMode === 'missed') scopeParams.missedOnly = 'true';

    api
      .get('/calls/filter-options', { params: scopeParams })
      .then((res) => {
        if (res.data?.success && res.data.data) {
          setFilterOptions({
            dids: res.data.data.dids || [],
            flows: res.data.data.flows || [],
            statuses: res.data.data.statuses || [],
            noteStatuses: res.data.data.noteStatuses || [],
            tags: res.data.data.tags || [],
            agents: res.data.data.agents || [],
          });
        }
      })
      .catch(() => {
        setFilterOptions({ dids: [], flows: [], statuses: [], noteStatuses: [], tags: [], agents: [] });
      });

    api
      .get('/ivr/note-statuses')
      .then((res) => {
        if (res.data?.success && res.data.data) {
          setPortalNoteStatuses(res.data.data.noteStatuses || []);
          setPortalCallTags(res.data.data.callTags || []);
        }
      })
      .catch(() => {});
  }, [resolvedMode]);

  const fetchData = useCallback(async (silent = false) => {
    if (!urlReady) return;
    const seq = silent ? foregroundSeqRef.current : ++foregroundSeqRef.current;
    if (!silent) {
      setIsLoading(true);
      setFetchError(null);
    }
    try {
      const params: Record<string, any> = {
        page: pagination.page,
        limit: pagination.limit,
        search: debouncedSearch.trim() || undefined,
        did: didFilter !== 'all' ? didFilter : undefined,
        flow: flowFilter !== 'all' ? flowFilter : undefined,
        status: statusFilter !== 'all' ? statusFilter : undefined,
        noteStatus: noteFilter !== 'all' ? noteFilter : undefined,
        tag: tagFilter !== 'all' ? tagFilter : undefined,
        agent: agentFilter !== 'all' ? agentFilter : undefined,
        quickFilter: allFilter !== 'all' ? allFilter : undefined,
        dateFrom: dateFrom || undefined,
        dateTo: dateTo || undefined,
      };

      if (resolvedMode === 'inbound') params.direction = 'inbound';
      else if (resolvedMode === 'outbound') {
        params.direction = 'outbound';
        if (allFilter !== 'include_c2c') params.excludeClick2Call = 'true';
      } else if (resolvedMode === 'missed') params.missedOnly = 'true';

      const res = await api.get('/calls/history', { params, timeout: 45000 });
      if (!isMountedRef.current) return;
      if (!silent && seq !== foregroundSeqRef.current) return;
      if (res.data?.success) {
        setCalls(res.data.data || []);
        if (res.data.pagination) applyServerPagination(res.data.pagination, { preservePage: silent });
        if (res.data.meta?.summary) setSummary(res.data.meta.summary);
        else setSummary(EMPTY_SUMMARY);
        setFetchError(null);
      } else if (!silent) {
        setFetchError(res.data?.message || 'Failed to load call records');
        setCalls([]);
      }
    } catch (err: any) {
      if (!isMountedRef.current) return;
      if (!silent && seq !== foregroundSeqRef.current) return;
      const msg = err?.displayMessage || err?.response?.data?.message || 'Failed to load call records';
      if (!silent) {
        setFetchError(msg);
        setCalls([]);
        setSummary(EMPTY_SUMMARY);
        toast.error(msg);
      }
    } finally {
      if (isMountedRef.current && !silent && seq === foregroundSeqRef.current) {
        setIsLoading(false);
      }
    }
  }, [
    urlReady,
    resolvedMode,
    pagination.page,
    pagination.limit,
    debouncedSearch,
    didFilter,
    flowFilter,
    statusFilter,
    noteFilter,
    tagFilter,
    allFilter,
    dateFrom,
    dateTo,
    applyServerPagination,
  ]);

  useEffect(() => {
    void fetchData(false);
  }, [fetchData]);

  // Silent 20s auto-refresh + Socket.IO real-time updates for latest/live calls
  useEffect(() => {
    const interval = setInterval(() => {
      void fetchData(true);
    }, 20000);
    return () => clearInterval(interval);
  }, [fetchData]);

  useEffect(() => {
    if (!socket) return;
    let debounceTimer: NodeJS.Timeout | null = null;
    const onCallEvent = () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        void fetchData(true);
      }, 600);
    };
    socket.on('ivr:call_event', onCallEvent);
    return () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      socket.off('ivr:call_event', onCallEvent);
    };
  }, [socket, fetchData]);

  const hasActiveFilters = Boolean(
    search ||
      dateFrom ||
      dateTo ||
      didFilter !== 'all' ||
      flowFilter !== 'all' ||
      statusFilter !== 'all' ||
      noteFilter !== 'all' ||
      tagFilter !== 'all' ||
      agentFilter !== 'all' ||
      allFilter !== 'all'
  );

  const resetAllFilters = () => {
    setSearch('');
    setDateFrom('');
    setDateTo('');
    setDidFilter('all');
    setFlowFilter('all');
    setStatusFilter('all');
    setNoteFilter('all');
    setTagFilter('all');
    setAgentFilter('all');
    setAllFilter('all');
    setPagination((p) => ({ ...p, page: 1 }));
  };

  const applyDatePreset = (daysBack: number) => {
    const istNowMs = Date.now() + 5.5 * 3600 * 1000;
    const to = new Date(istNowMs).toISOString().split('T')[0];
    const fromObj = new Date(istNowMs - daysBack * 24 * 60 * 60 * 1000);
    setDateFrom(fromObj.toISOString().split('T')[0]);
    setDateTo(to);
    setPagination((p) => ({ ...p, page: 1 }));
  };

  const applyLastMonthPreset = () => {
    const nowIst = new Date(Date.now() + 5.5 * 3600 * 1000);
    const y = nowIst.getUTCFullYear();
    const m = nowIst.getUTCMonth();
    const prevEnd = new Date(Date.UTC(y, m, 0));
    const prevStart = new Date(Date.UTC(prevEnd.getUTCFullYear(), prevEnd.getUTCMonth(), 1));
    setDateFrom(prevStart.toISOString().split('T')[0]);
    setDateTo(prevEnd.toISOString().split('T')[0]);
    setPagination((p) => ({ ...p, page: 1 }));
  };

  const isLastMonthActive = (() => {
    if (!dateFrom || !dateTo) return false;
    const nowIst = new Date(Date.now() + 5.5 * 3600 * 1000);
    const y = nowIst.getUTCFullYear();
    const m = nowIst.getUTCMonth();
    const prevEnd = new Date(Date.UTC(y, m, 0));
    const prevStart = new Date(Date.UTC(prevEnd.getUTCFullYear(), prevEnd.getUTCMonth(), 1));
    return dateFrom === prevStart.toISOString().split('T')[0] && dateTo === prevEnd.toISOString().split('T')[0];
  })();

  const activePresetDays = (() => {
    if (!dateFrom || !dateTo) return null;
    const istNowMs = Date.now() + 5.5 * 3600 * 1000;
    const todayStr = new Date(istNowMs).toISOString().split('T')[0];
    if (dateTo !== todayStr) return null;
    for (const d of [0, 7, 30]) {
      const f = new Date(istNowMs - d * 24 * 60 * 60 * 1000).toISOString().split('T')[0];
      if (dateFrom === f) return d;
    }
    return null;
  })();

  const handleCopy = async (value: string, key: string, label: string) => {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      toast.success(`${label} copied: ${value}`);
      setTimeout(() => setCopiedKey((curr) => (curr === key ? null : curr)), 1600);
    } catch {
      toast.error('Clipboard copy failed');
    }
  };

  const handleSync = async (fullHistory = false) => {
    if (fullHistory) setIsBackfilling(true);
    else setIsSyncing(true);
    try {
      const res = await api.post(
        '/calls/sync-logs',
        {
          fromDate: dateFrom || undefined,
          toDate: dateTo || undefined,
          fullHistory,
        },
        { timeout: fullHistory ? 180000 : 60000 }
      );
      toast.success(res.data?.message || 'Synced CDR logs from IVR provider');
      void fetchData(false);
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to sync IVR call logs');
    } finally {
      setIsSyncing(false);
      setIsBackfilling(false);
    }
  };

  const openNoteModal = (call: any) => {
    setSelectedCall(call);
    const isoFollowup = call.followup_at ? new Date(call.followup_at).toISOString().slice(0, 16) : '';
    setNoteForm({
      outcome: call.outcome || '',
      callTag: call.call_tag || '',
      notes: call.notes || '',
      followupAt: isoFollowup,
    });
    setNoteModalOpen(true);
  };

  const saveNote = async () => {
    if (!selectedCall) return;
    try {
      await api.patch(`/calls/${selectedCall.id}/note`, {
        outcome: noteForm.outcome,
        callTag: noteForm.callTag,
        notes: noteForm.notes,
        followupAt: noteForm.followupAt || null,
      });
      toast.success('Call disposition & notes updated');
      setNoteModalOpen(false);
      fetchData(true);
    } catch {
      toast.error('Failed to update call note');
    }
  };

  const openTranscriptModal = (call: any) => {
    setTranscriptCall(call);
    setTranscriptText(call.transcript || '');
    setTranscriptModalOpen(true);
  };

  const saveTranscript = async () => {
    if (!transcriptCall) return;
    setIsSavingTranscript(true);
    try {
      await api.patch(`/calls/${transcriptCall.id}/transcript`, { transcript: transcriptText });
      toast.success('Call transcript saved');
      setTranscriptModalOpen(false);
      fetchData(true);
    } catch {
      toast.error('Failed to save transcript');
    } finally {
      setIsSavingTranscript(false);
    }
  };

  const handleOpenAnalysis = async (call: any, forceRefresh = false) => {
    setSelectedCall(call);
    const existing = !forceRefresh ? parseAnalysisJson(call.analysis_json) : null;
    if (existing) {
      setAnalysisResult(existing);
      setIsAnalyzing(false);
      setAnalysisModalOpen(true);
      return;
    }

    setIsAnalyzing(true);
    setAnalysisModalOpen(true);
    setAnalysisResult(null);
    try {
      const res = await api.post(`/calls/${call.id}/analyze`);
      setAnalysisResult(res.data?.data || null);
      fetchData(true);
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
      await api.post('/ivr/blocked-numbers', { phone, reason: `Blocked from ${meta.title}` });
      toast.success(`Caller ${phone} added to blocklist`);
      fetchData(true);
    } catch {
      toast.error('Failed to block caller number');
    }
  };

  const handleExportCsv = () => {
    if (!calls.length) {
      toast.info('No records to export');
      return;
    }
    const headers = [
      'Caller',
      'Caller Phone',
      'Last Flow',
      'DID No',
      'Status',
      'Call Time',
      'Note Status',
      'Tag',
      'Ivr Duration (s)',
      'Ring Duration (s)',
      'Answer Duration (s)',
      'Total Duration (s)',
      'Disconnected By',
      'Recording',
      'Call Transcripts',
      'Call Analysis',
      'Diversion Number',
    ];
    const lines = calls.map((c) => {
      const phone =
        (c.direction || '').toLowerCase() === 'inbound'
          ? c.caller_number || c.caller_phone || c.customer_number || c.callee_phone || ''
          : c.customer_number || c.callee_phone || c.caller_number || c.caller_phone || '';
      const callTime = c.initiated_at || c.created_at;
      const ansDur = c.duration ?? c.duration_seconds ?? 0;
      const ivrDur = c.ivr_duration ?? 0;
      const ringDur = c.ring_duration ?? 0;
      const totDur = c.total_duration ?? ivrDur + ringDur + ansDur;
      const analysis = parseAnalysisJson(c.analysis_json);
      return [
        c.contact_name || phone,
        phone,
        c.call_flow_name || '',
        c.did_number || '',
        c.status || '',
        callTime ? `${formatDateShort(callTime)} ${formatTimeShort(callTime)}` : '',
        c.outcome || '',
        c.call_tag || '',
        ivrDur,
        ringDur,
        ansDur,
        totDur,
        c.disconnected_by || '',
        c.recording_url || '',
        (c.transcript || '').replace(/"/g, '""'),
        analysis ? `${analysis.CustomerSentiment || ''} (${analysis.AgentPerformance?.Score ?? ''}/10)` : '',
        c.diversion_number || '',
      ];
    });
    const csv = [headers.join(','), ...lines.map((l) => l.map((v) => `"${v ?? ''}"`).join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `ivr-${resolvedMode}-calls.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const renderModeIcon = () => {
    if (resolvedMode === 'inbound') return <PhoneIncoming className="h-5 w-5" />;
    if (resolvedMode === 'outbound') return <PhoneOutgoing className="h-5 w-5" />;
    if (resolvedMode === 'missed') return <PhoneMissed className="h-5 w-5" />;
    return <History className="h-5 w-5" />;
  };

  const openFlowDetails = async (call: any) => {
    setFlowDetails(null);
    setFlowModalOpen(true);
    setIsLoadingFlow(true);
    try {
      const res = await api.get(`/calls/${call.id}/flow-details`);
      setFlowDetails(res.data?.data || null);
    } catch {
      toast.error('Failed to load call flow details');
      setFlowModalOpen(false);
    } finally {
      setIsLoadingFlow(false);
    }
  };

  const renderStatusCell = (c: any) => {
    const rawStatus = String(c.status || '').toLowerCase();
    const callDir = String(c.direction || '').toLowerCase();
    const isOutboundRow = callDir === 'outbound' || resolvedMode === 'outbound';
    const agents: Array<{ name: string; answered?: boolean; customerAnswered?: boolean; isClick2Call?: boolean }> =
      Array.isArray(c.dialed_agents) && c.dialed_agents.length > 0
        ? c.dialed_agents
        : c.agent_name || c.attended_by
          ? [{ name: c.agent_name || c.attended_by, answered: ['answered', 'completed'].includes(rawStatus) }]
          : [];
    const isMissed = ['missed', 'no-answer', 'no_answer', 'no answer', 'unanswered', 'busy', 'cancelled', 'canceled'].includes(rawStatus);
    const isFailed = rawStatus === 'failed';
    const isManagedByIvr = rawStatus === 'managedbyivr' || rawStatus === 'managed_by_ivr';
    const isAnswered = ['answered', 'completed'].includes(rawStatus);

    // Click2Call dual status (Agent <name> Answered Client Answered / Missed)
    const c2cAgent = agents.find((a) => a.isClick2Call);
    if (c2cAgent) {
      return (
        <span className="text-xs text-foreground">
          Agent <span className="text-indigo-600 dark:text-indigo-400 font-medium">{c2cAgent.name}</span>{' '}
          <span className={c2cAgent.answered ? 'font-semibold text-emerald-600' : 'font-semibold text-rose-600'}>
            {c2cAgent.answered ? 'Answered' : 'Missed'}
          </span>{' '}
          Client{' '}
          <span className={c2cAgent.customerAnswered ? 'font-semibold text-emerald-600' : 'font-semibold text-rose-600'}>
            {c2cAgent.customerAnswered ? 'Answered' : 'Missed'}
          </span>
        </span>
      );
    }

    // Outgoing Call Logs view: concise ANSWERED / Missed / Failed (exact IVR portal outgoing format)
    if (resolvedMode === 'outbound' || (isOutboundRow && agents.length <= 1)) {
      if (isFailed) {
        return <span className="text-xs font-semibold text-slate-600">Failed</span>;
      }
      if (isMissed) {
        return <span className="text-xs font-semibold text-rose-600">Missed</span>;
      }
      if (isAnswered) {
        return <span className="text-xs font-semibold text-emerald-600">ANSWERED</span>;
      }
      return <span className="text-xs font-medium capitalize text-slate-700">{c.status || '-'}</span>;
    }

    // Inbound / Missed / Mixed view: Call ANSWERED by ..., Call Missed by ..., or Call Managed by IVR
    if (isManagedByIvr) {
      return (
        <span className="text-xs text-foreground">
          Call <span className="font-medium text-amber-500">Managed by IVR</span>
        </span>
      );
    }

    if (isMissed) {
      return (
        <span className="text-xs text-foreground">
          Call <span className="font-medium text-rose-600">Missed</span>
          {agents.length > 0 && (
            <>
              {' '}by{' '}
              {agents.map((a, idx) => (
                <React.Fragment key={`${a.name}-${idx}`}>
                  {idx > 0 && ', '}
                  <span className="text-indigo-600 dark:text-indigo-400 line-through">{a.name}</span>
                </React.Fragment>
              ))}
            </>
          )}
        </span>
      );
    }

    if (isAnswered) {
      return (
        <span className="text-xs text-foreground">
          Call <span className="font-semibold text-emerald-600">ANSWERED</span>
          {agents.length > 0 && (
            <>
              {' '}by{' '}
              {agents.map((a, idx) => (
                <React.Fragment key={`${a.name}-${idx}`}>
                  {idx > 0 && ', '}
                  <span
                    className={
                      a.answered
                        ? 'text-indigo-600 dark:text-indigo-400 font-medium'
                        : 'text-indigo-600 dark:text-indigo-400 line-through'
                    }
                  >
                    {a.name}
                  </span>
                </React.Fragment>
              ))}
            </>
          )}
        </span>
      );
    }

    return (
      <span className="text-xs text-foreground capitalize">
        Call{' '}
        <span className="font-medium text-slate-700 dark:text-slate-300">
          {c.status || '-'}
        </span>
        {agents.length > 0 && (
          <>
            {' '}by{' '}
            {agents.map((a, idx) => (
              <React.Fragment key={`${a.name}-${idx}`}>
                {idx > 0 && ', '}
                <span className="text-indigo-600 dark:text-indigo-400">{a.name}</span>
              </React.Fragment>
            ))}
          </>
        )}
      </span>
    );
  };

  const renderCallTimeCell = (callTimestamp?: string | null) => {
    const datePart = formatDateShort(callTimestamp);
    const timePart = formatTimeShort(callTimestamp);
    if (!callTimestamp || datePart === '-') {
      return <span className="text-xs text-muted-foreground">-</span>;
    }
    return (
      <div className="inline-flex flex-col leading-tight tabular-nums">
        <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
          {datePart}
        </span>
        {timePart && (
          <span className="text-[11px] font-medium text-indigo-600 dark:text-indigo-400 mt-0.5">
            {timePart}
          </span>
        )}
      </div>
    );
  };

  const getOutcomeBadgeStyle = (outcome: string) => {
    const o = outcome.toLowerCase();
    if (/(interest|convert|closed|done|qualif|paid|demo|confirm|hot|resolv)/.test(o)) {
      return {
        pill: 'bg-emerald-50/90 text-emerald-700 border-emerald-200/80 hover:bg-emerald-100/90 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800/60',
        dot: 'bg-emerald-500',
      };
    }
    if (/(follow|call\s*back|callback|schedul|warm|ring|pending)/.test(o)) {
      return {
        pill: 'bg-indigo-50/90 text-indigo-700 border-indigo-200/80 hover:bg-indigo-100/90 dark:bg-indigo-950/40 dark:text-indigo-300 dark:border-indigo-800/60',
        dot: 'bg-indigo-500',
      };
    }
    if (/(not|busy|no\s*answer|rnr|invalid|wrong|dnd|reject|lost|fail)/.test(o)) {
      return {
        pill: 'bg-rose-50/90 text-rose-700 border-rose-200/80 hover:bg-rose-100/90 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800/60',
        dot: 'bg-rose-500',
      };
    }
    return {
      pill: 'bg-amber-50/90 text-amber-800 border-amber-200/80 hover:bg-amber-100/90 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800/60',
      dot: 'bg-amber-500',
    };
  };

  const renderNoteStatusCell = (
    c: any,
    followupText: string,
    contactLabel: string,
    agentLabel: string
  ) => {
    const outcomeText = String(c.outcome || '').trim();
    const tagText = String(c.call_tag || '').trim();
    const rawNotes = String(c.notes || '').trim();
    const normalizedNote = rawNotes.replace(/\s+/g, ' ').trim();
    const maxPreviewLen = 40;
    const notePreview =
      normalizedNote.length > maxPreviewLen
        ? `${normalizedNote.slice(0, maxPreviewLen).trimEnd()}…`
        : normalizedNote;
    const hasHoverDetails = Boolean(outcomeText || tagText || rawNotes || followupText);

    if (!hasHoverDetails) {
      return (
        <button
          type="button"
          onClick={() => openNoteModal(c)}
          className="group/add inline-flex items-center gap-1 text-[11px] font-medium text-muted-foreground/75 hover:text-indigo-600 dark:hover:text-indigo-400 transition-colors"
          title="Set Note Status"
        >
          <Edit3 className="h-3 w-3 opacity-60 group-hover/add:opacity-100 transition-opacity" />
          <span>Add note</span>
        </button>
      );
    }

    const badgeStyle = outcomeText ? getOutcomeBadgeStyle(outcomeText) : null;

    return (
      <div
        className="inline-flex flex-col items-start gap-1 max-w-[225px]"
        onMouseEnter={(e) => {
          openHoverNoteCard(e, {
            callId: c.id,
            outcome: outcomeText,
            callTag: tagText,
            notes: rawNotes,
            followupText,
            contactLabel,
            agentLabel,
          });
        }}
        onMouseLeave={scheduleCloseHoverNoteCard}
      >
        {(outcomeText || tagText) && (
          <div className="flex items-center gap-1.5 flex-wrap">
            {outcomeText && badgeStyle && (
              <button
                type="button"
                onClick={() => openNoteModal(c)}
                className={`group/pill inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10.5px] font-semibold tracking-tight border transition-colors ${badgeStyle.pill}`}
                title="Click to update Note Status"
              >
                <span className={`h-1.5 w-1.5 rounded-full shrink-0 ${badgeStyle.dot}`} />
                <span>{outcomeText}</span>
                <Edit3 className="h-2.5 w-2.5 opacity-0 group-hover/pill:opacity-75 transition-opacity" />
              </button>
            )}
            {tagText && (
              <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-medium bg-fuchsia-50/80 text-fuchsia-700 border border-fuchsia-200/70 dark:bg-fuchsia-950/40 dark:text-fuchsia-300 dark:border-fuchsia-800/60">
                {tagText}
              </span>
            )}
          </div>
        )}

        {rawNotes && (
          <button
            type="button"
            onClick={() => openNoteModal(c)}
            className="group/note flex items-center gap-1.5 max-w-[220px] text-left text-xs text-slate-700 dark:text-slate-200 hover:text-indigo-700 dark:hover:text-indigo-300 transition-colors"
            title="Hover for full note or click to edit"
          >
            <span className="w-0.5 h-3.5 rounded-full bg-indigo-400/75 group-hover/note:bg-indigo-600 shrink-0 transition-colors" />
            <span className="truncate leading-snug">{notePreview}</span>
          </button>
        )}

        {followupText && (
          <div className="inline-flex items-center gap-1 text-[10.5px] font-medium text-sky-600 dark:text-sky-400">
            <Clock className="h-3 w-3 shrink-0" />
            <span className="truncate">{followupText}</span>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-3">
      <PageHeader
        title={meta.title}
        subtitle={meta.subtitle}
        actions={
          <div className="flex items-center gap-2 flex-wrap">
            {mode === 'inbound' && (
              <Link href="/calling/inbound/analytics">
                <Button
                  variant="outline"
                  size="sm"
                  className="h-9 gap-1.5 text-xs border-indigo-600/30 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-50 dark:hover:bg-indigo-950/30"
                >
                  <BarChart3 className="h-3.5 w-3.5" />
                  Calling Analytics
                </Button>
              </Link>
            )}
            <Button variant="outline" size="sm" onClick={handleExportCsv} className="h-9 gap-1.5 text-xs">
              <Download className="h-3.5 w-3.5" /> Export CSV
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => void handleSync(true)}
              disabled={isBackfilling || isSyncing}
              className="h-9 gap-1.5 text-xs"
            >
              <History className={`h-3.5 w-3.5 ${isBackfilling ? 'animate-spin' : ''}`} />
              {isBackfilling ? 'Syncing All...' : 'Sync Full History'}
            </Button>
            <Button
              size="sm"
              onClick={() => void handleSync(false)}
              disabled={isSyncing || isBackfilling}
              className="h-9 gap-1.5 text-xs bg-indigo-600 hover:bg-indigo-700 text-white"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
              {isSyncing ? 'Syncing...' : 'Sync IVR CDR'}
            </Button>
          </div>
        }
      />

      {/* Clean KPI Strip (aligned with CRM StatsCard design, plain inline % text) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <Card className="border-slate-200/80 dark:border-slate-800 bg-card shadow-[0_1px_2px_rgba(15,23,42,0.04)] hover:shadow-sm hover:border-slate-300 dark:hover:border-slate-700 transition-all duration-150">
          <CardContent className="p-3.5 sm:p-4 flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs font-medium text-muted-foreground truncate">Total {meta.label}</p>
              <div className="flex items-baseline gap-2 mt-1.5">
                <span className="text-2xl font-bold tracking-tight text-foreground tabular-nums">
                  {summary.filteredTotal}
                </span>
                <span className="text-xs font-semibold text-indigo-600 dark:text-indigo-400 tabular-nums">
                  {summary.filteredSharePct}%
                </span>
              </div>
              <p className="text-[11px] text-muted-foreground mt-1 truncate">
                of {summary.baselineTotal} total in database
              </p>
            </div>
            <div className="h-9 w-9 rounded-lg border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 flex items-center justify-center shrink-0 text-indigo-600 dark:text-indigo-400">
              {renderModeIcon()}
            </div>
          </CardContent>
        </Card>

        <Card className="border-slate-200/80 dark:border-slate-800 bg-card shadow-[0_1px_2px_rgba(15,23,42,0.04)] hover:shadow-sm hover:border-slate-300 dark:hover:border-slate-700 transition-all duration-150">
          <CardContent className="p-3.5 sm:p-4 flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs font-medium text-muted-foreground truncate">Answered Calls</p>
              <div className="flex items-baseline gap-2 mt-1.5">
                <span className="text-2xl font-bold tracking-tight text-foreground tabular-nums">
                  {summary.answeredCount}
                </span>
                <span className="text-xs font-semibold text-emerald-600 dark:text-emerald-400 tabular-nums">
                  {summary.answeredPct}%
                </span>
              </div>
              <p className="text-[11px] text-muted-foreground mt-1 truncate">
                Avg Talk: {formatDur(summary.avgAnswerSeconds)}
              </p>
            </div>
            <div className="h-9 w-9 rounded-lg border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 flex items-center justify-center shrink-0 text-emerald-600 dark:text-emerald-400">
              <CheckCircle2 className="h-4 w-4" />
            </div>
          </CardContent>
        </Card>

        <Card className="border-slate-200/80 dark:border-slate-800 bg-card shadow-[0_1px_2px_rgba(15,23,42,0.04)] hover:shadow-sm hover:border-slate-300 dark:hover:border-slate-700 transition-all duration-150">
          <CardContent className="p-3.5 sm:p-4 flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs font-medium text-muted-foreground truncate">Missed / Unanswered</p>
              <div className="flex items-baseline gap-2 mt-1.5">
                <span className="text-2xl font-bold tracking-tight text-foreground tabular-nums">
                  {summary.missedCount}
                </span>
                <span className="text-xs font-semibold text-rose-600 dark:text-rose-400 tabular-nums">
                  {summary.missedPct}%
                </span>
              </div>
              <p className="text-[11px] text-muted-foreground mt-1 truncate">
                Total Duration: {formatDur(summary.totalDurationSeconds)}
              </p>
            </div>
            <div className="h-9 w-9 rounded-lg border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 flex items-center justify-center shrink-0 text-rose-600 dark:text-rose-400">
              <PhoneMissed className="h-4 w-4" />
            </div>
          </CardContent>
        </Card>

        <Card className="border-slate-200/80 dark:border-slate-800 bg-card shadow-[0_1px_2px_rgba(15,23,42,0.04)] hover:shadow-sm hover:border-slate-300 dark:hover:border-slate-700 transition-all duration-150">
          <CardContent className="p-3.5 sm:p-4 flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs font-medium text-muted-foreground truncate">Recordings & Notes</p>
              <div className="flex items-baseline gap-2 mt-1.5">
                <span className="text-2xl font-bold tracking-tight text-foreground tabular-nums">
                  {summary.recordingCount}
                </span>
                <span className="text-xs font-semibold text-sky-600 dark:text-sky-400 tabular-nums">
                  {summary.recordingPct}%
                </span>
              </div>
              <p className="text-[11px] text-muted-foreground mt-1 truncate">
                Notes: {summary.notedCount} ({summary.notedPct}%)
              </p>
            </div>
            <div className="h-9 w-9 rounded-lg border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 flex items-center justify-center shrink-0 text-sky-600 dark:text-sky-400">
              <Volume2 className="h-4 w-4" />
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Compact Balanced 2-Row Filter Toolbar (zero orphan search row, zero 3rd overflow row) */}
      <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-card p-2.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] space-y-2">
        {/* Row 1: Compact Search + 4 Primary Filters */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-full sm:w-72 shrink-0">
            <Search className="h-3.5 w-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <Input
              className="pl-8 h-8 text-xs bg-background"
              placeholder="Search caller, phone, agent, flow..."
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPagination((p) => ({ ...p, page: 1 }));
              }}
            />
          </div>

          <Select
            value={statusFilter}
            onValueChange={(v) => {
              setStatusFilter(v);
              setPagination((p) => ({ ...p, page: 1 }));
            }}
          >
            <SelectTrigger className="h-8 text-xs flex-1 min-w-[130px] bg-background gap-1.5">
              <SelectValue placeholder="Call Status" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Call Status (All)</SelectItem>
              {resolvedMode !== 'outbound' && (
                <SelectItem value="managedbyivr">Managed by IVR</SelectItem>
              )}
              {filterOptions.statuses.map((st) => (
                <SelectItem key={st} value={st} className="capitalize">
                  {st}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select
            value={agentFilter}
            onValueChange={(v) => {
              setAgentFilter(v);
              setPagination((p) => ({ ...p, page: 1 }));
            }}
          >
            <SelectTrigger className="h-8 text-xs flex-1 min-w-[125px] bg-background gap-1.5">
              <SelectValue placeholder="Agent" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Agent (All)</SelectItem>
              {filterOptions.agents.map((ag) => (
                <SelectItem key={`${ag.ext || ag.name}`} value={ag.ext || ag.userId || ag.name}>
                  {ag.name} {ag.ext ? `(${ag.ext})` : ''}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select
            value={noteFilter}
            onValueChange={(v) => {
              setNoteFilter(v);
              setPagination((p) => ({ ...p, page: 1 }));
            }}
          >
            <SelectTrigger className="h-8 text-xs flex-1 min-w-[135px] bg-background gap-1.5">
              <SelectValue placeholder="Note Status" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Note Status (All)</SelectItem>
              <SelectItem value="with_notes">With Notes</SelectItem>
              <SelectItem value="missing_notes">Missing Notes</SelectItem>
              {filterOptions.noteStatuses.map((ns) => (
                <SelectItem key={ns} value={ns}>
                  {ns}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select
            value={allFilter}
            onValueChange={(v) => {
              setAllFilter(v);
              setPagination((p) => ({ ...p, page: 1 }));
            }}
          >
            <SelectTrigger className="h-8 text-xs flex-1 min-w-[135px] bg-background gap-1.5">
              <SelectValue placeholder="All" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All (Everything)</SelectItem>
              <SelectItem value="attended">Attended Calls</SelectItem>
              <SelectItem value="unattended">Unattended (0s)</SelectItem>
              <SelectItem value="with_recording">Audio Recording</SelectItem>
              <SelectItem value="with_transcript">Has Transcript</SelectItem>
              <SelectItem value="with_analysis">Has Analysis</SelectItem>
              <SelectItem value="blocked">Blocked Callers</SelectItem>
              {resolvedMode === 'outbound' && (
                <SelectItem value="include_c2c">Include Click2Call</SelectItem>
              )}
              {resolvedMode === 'history' && (
                <>
                  <SelectItem value="inbound">Inbound Only</SelectItem>
                  <SelectItem value="outbound">Outbound Only</SelectItem>
                  <SelectItem value="Click2Call">Click2Call Only</SelectItem>
                  <SelectItem value="Dialer">Dialer Only</SelectItem>
                </>
              )}
            </SelectContent>
          </Select>
        </div>

        {/* Row 2: Date Controls (below Search) + Did no., Last Flow, Tag & Clear */}
        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-border/50">
          <div className="flex items-center gap-1.5 flex-wrap sm:flex-nowrap shrink-0">
            <span className="text-[11px] font-medium text-muted-foreground flex items-center gap-1 whitespace-nowrap">
              <Calendar className="h-3.5 w-3.5 text-muted-foreground" />
              Date:
            </span>
            <div className="inline-flex items-center rounded-lg border border-border/80 bg-muted/50 p-0.5 h-8">
              {[
                { label: 'Today', days: 0 },
                { label: '7D', days: 7 },
                { label: '30D', days: 30 },
              ].map((p) => {
                const isActive = activePresetDays === p.days;
                return (
                  <button
                    key={p.label}
                    type="button"
                    onClick={() => applyDatePreset(p.days)}
                    className={`h-6 px-2.5 rounded-md text-[11px] transition-all ${
                      isActive
                        ? 'bg-background text-foreground shadow-xs font-semibold'
                        : 'text-muted-foreground hover:text-foreground font-medium'
                    }`}
                  >
                    {p.label}
                  </button>
                );
              })}
              <button
                type="button"
                onClick={applyLastMonthPreset}
                className={`h-6 px-2.5 rounded-md text-[11px] whitespace-nowrap transition-all ${
                  isLastMonthActive
                    ? 'bg-background text-foreground shadow-xs font-semibold'
                    : 'text-muted-foreground hover:text-foreground font-medium'
                }`}
              >
                Last Month
              </button>
            </div>
            <Input
              type="date"
              aria-label="Date from"
              className="h-8 text-xs w-[124px] bg-background"
              value={dateFrom}
              onChange={(e) => {
                setDateFrom(e.target.value);
                setPagination((p) => ({ ...p, page: 1 }));
              }}
            />
            <span className="text-xs text-muted-foreground">-</span>
            <Input
              type="date"
              aria-label="Date to"
              className="h-8 text-xs w-[124px] bg-background"
              value={dateTo}
              onChange={(e) => {
                setDateTo(e.target.value);
                setPagination((p) => ({ ...p, page: 1 }));
              }}
            />
          </div>

          <Select
            value={didFilter}
            onValueChange={(v) => {
              setDidFilter(v);
              setPagination((p) => ({ ...p, page: 1 }));
            }}
          >
            <SelectTrigger className="h-8 text-xs flex-1 min-w-[120px] bg-background gap-1.5">
              <SelectValue placeholder="Did no." />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Did no. (All)</SelectItem>
              {filterOptions.dids.map((d) => (
                <SelectItem key={d} value={d}>
                  {d}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select
            value={flowFilter}
            onValueChange={(v) => {
              setFlowFilter(v);
              setPagination((p) => ({ ...p, page: 1 }));
            }}
          >
            <SelectTrigger className="h-8 text-xs flex-1 min-w-[135px] bg-background gap-1.5">
              <SelectValue placeholder="Last Flow" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Last Flow (All)</SelectItem>
              {filterOptions.flows.map((f) => (
                <SelectItem key={f} value={f}>
                  {f}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select
            value={tagFilter}
            onValueChange={(v) => {
              setTagFilter(v);
              setPagination((p) => ({ ...p, page: 1 }));
            }}
          >
            <SelectTrigger className="h-8 text-xs flex-1 min-w-[110px] bg-background gap-1.5">
              <SelectValue placeholder="Tag" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Tag (All)</SelectItem>
              <SelectItem value="__blocked__">Blocked</SelectItem>
              {filterOptions.tags.map((t) => (
                <SelectItem key={t} value={t}>
                  {t}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          {hasActiveFilters && (
            <Button
              variant="ghost"
              size="sm"
              onClick={resetAllFilters}
              className="h-8 px-2.5 text-xs bg-rose-50 text-rose-600 border border-rose-200 hover:bg-rose-100 hover:text-rose-700 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800/60 gap-1 shrink-0"
            >
              <X className="h-3.5 w-3.5" /> Clear
            </Button>
          )}
        </div>
      </div>

      {/* Data Table Container (Clean Single-Row Sticky Indigo Header + Integrated Pagination) */}
      <div className="rounded-xl border border-border bg-card shadow-sm overflow-hidden">
        <div className="min-h-[700px] max-h-[calc(100vh-90px)] overflow-auto">
          <table className="w-full text-left text-xs font-sans border-collapse">
            <thead className="sticky top-0 z-20 bg-indigo-50/95 dark:bg-slate-900/95 backdrop-blur-xs shadow-[0_1px_0_0_hsl(var(--border))]">
              {resolvedMode === 'outbound' ? (
                <tr className="text-xs font-semibold text-indigo-700 dark:text-indigo-300">
                  <th className="py-3 px-3 whitespace-nowrap">Agent</th>
                  <th className="py-3 px-3 whitespace-nowrap">To Number</th>
                  <th className="py-3 px-3 whitespace-nowrap">Status</th>
                  <th className="py-3 px-3 whitespace-nowrap">Call Time</th>
                  <th className="py-3 px-3 whitespace-nowrap">Note Status</th>
                  <th className="py-3 px-3 whitespace-nowrap">Recording</th>
                  <th className="py-3 px-3 whitespace-nowrap">Ring Duration</th>
                  <th className="py-3 px-3 whitespace-nowrap">Answer Duration</th>
                  <th className="py-3 px-3 whitespace-nowrap">Disconnected By</th>
                  <th className="py-3 px-3 whitespace-nowrap">Call Transcripts</th>
                  <th className="py-3 px-3 whitespace-nowrap">Call Analysis</th>
                </tr>
              ) : (
                <tr className="text-xs font-semibold text-indigo-700 dark:text-indigo-300">
                  <th className="py-3 px-3 whitespace-nowrap">Caller</th>
                  <th className="py-3 px-3 whitespace-nowrap">Last Flow</th>
                  <th className="py-3 px-3 whitespace-nowrap">Status</th>
                  <th className="py-3 px-3 whitespace-nowrap">Call Time</th>
                  <th className="py-3 px-3 whitespace-nowrap">Note Status</th>
                  <th className="py-3 px-3 whitespace-nowrap">Ivr Duration</th>
                  <th className="py-3 px-3 whitespace-nowrap">Ring Duration</th>
                  <th className="py-3 px-3 whitespace-nowrap">Answer Duration</th>
                  <th className="py-3 px-3 whitespace-nowrap">Total Duration</th>
                  <th className="py-3 px-3 whitespace-nowrap">Disconnected By</th>
                  <th className="py-3 px-3 whitespace-nowrap">Recording</th>
                  <th className="py-3 px-3 whitespace-nowrap">Call Transcripts</th>
                  <th className="py-3 px-3 whitespace-nowrap">Call Analysis</th>
                  <th className="py-3 px-3 whitespace-nowrap">Diversion Number</th>
                </tr>
              )}
            </thead>

            <tbody className="divide-y divide-border [&_tr:nth-child(odd)]:bg-white [&_tr:nth-child(even)]:bg-slate-50/90 dark:[&_tr:nth-child(odd)]:bg-slate-950 dark:[&_tr:nth-child(even)]:bg-slate-900/40">
              {isLoading ? (
                <tr>
                  <td colSpan={resolvedMode === 'outbound' ? 11 : 14} className="p-10 text-center text-muted-foreground">
                    Loading call records...
                  </td>
                </tr>
              ) : fetchError ? (
                <tr>
                  <td colSpan={resolvedMode === 'outbound' ? 11 : 14} className="p-10 text-center">
                    <p className="text-rose-600 font-medium text-xs mb-2">{fetchError}</p>
                    <Button size="sm" variant="outline" onClick={() => void fetchData(false)} className="h-8 text-xs gap-1">
                      <RefreshCw className="h-3 w-3" /> Retry
                    </Button>
                  </td>
                </tr>
              ) : calls.length === 0 ? (
                <tr>
                  <td colSpan={resolvedMode === 'outbound' ? 11 : 14} className="p-10 text-center text-muted-foreground">
                    No matching call logs found.
                  </td>
                </tr>
              ) : (
                calls.map((c) => {
                  const phone =
                    (c.direction || '').toLowerCase() === 'inbound'
                      ? c.caller_number || c.caller_phone || c.customer_number || c.callee_phone || ''
                      : c.customer_number || c.callee_phone || c.caller_number || c.caller_phone || '';
                  const customerId = c.resolved_customer_id || c.customer_id;
                  const leadId = c.resolved_lead_id || c.lead_id;
                  const callTimestamp = c.initiated_at || c.created_at;
                  const ivrDur = Number(c.ivr_duration || 0);
                  const ringDur = Number(c.ring_duration || 0);
                  const answerDur = Number(c.duration ?? c.duration_seconds ?? 0);
                  const totalDur = Number(c.total_duration || ivrDur + ringDur + answerDur);
                  const analysis = parseAnalysisJson(c.analysis_json);
                  const analysisScore = analysis?.AgentPerformance?.Score ?? analysis?.qualityScore;
                  const hasTranscript = Boolean(c.transcript && String(c.transcript).trim());
                  const emailPreview = c.contact_email
                    ? c.contact_email.length > 20
                      ? `${c.contact_email.slice(0, 17)}...`
                      : c.contact_email
                    : '';
                  const followupText = formatFollowupBadge(c.followup_at);
                  const waDigits = String(phone || '').replace(/\D/g, '');
                  const waNumber = waDigits.length === 10 ? `91${waDigits}` : waDigits;
                  const resolvedAgentDisplay =
                    c.agent_name ||
                    (Array.isArray(c.dialed_agents) && c.dialed_agents.length > 0
                      ? c.dialed_agents.map((a: any) => a.name).filter(Boolean).join(', ')
                      : null) ||
                    c.attended_by ||
                    (c.caller_number && resolvedMode === 'outbound' ? c.caller_number : null) ||
                    '-';

                  if (resolvedMode === 'outbound') {
                    return (
                      <tr key={c.id} className="hover:bg-indigo-50/30 transition-colors">
                        {/* 1. Agent */}
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <div className="flex items-center gap-1.5">
                            <UserCheck className="h-3.5 w-3.5 text-indigo-600 shrink-0" />
                            <span className="font-semibold text-foreground">{resolvedAgentDisplay}</span>
                          </div>
                          {c.agent_extension && (
                            <span className="text-[10px] font-mono text-muted-foreground pl-5">
                              Ext {c.agent_extension}
                            </span>
                          )}
                        </td>

                        {/* 2. To Number */}
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => openCallerTimeline(phone)}
                              className="font-mono font-semibold text-indigo-600 dark:text-indigo-400 hover:underline"
                            >
                              {phone || '-'}
                            </button>
                            {phone && (
                              <>
                                <Link
                                  href={`/calling/click-to-call?phone=${encodeURIComponent(phone)}`}
                                  className="text-emerald-600 hover:text-emerald-700"
                                  title="Call via Click2Call"
                                >
                                  <Phone className="h-3.5 w-3.5" />
                                </Link>
                                <a
                                  href={`https://wa.me/${waNumber}`}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="text-emerald-500 hover:text-emerald-600"
                                  title="WhatsApp Chat"
                                >
                                  <MessageCircle className="h-3.5 w-3.5" />
                                </a>
                                <button
                                  type="button"
                                  onClick={() => handleCopy(phone, `phone-${c.id}`, 'Phone')}
                                  className="text-slate-400 hover:text-indigo-600"
                                  title="Copy phone number"
                                >
                                  {copiedKey === `phone-${c.id}` ? (
                                    <Check className="h-3 w-3 text-emerald-600" />
                                  ) : (
                                    <Copy className="h-3 w-3" />
                                  )}
                                </button>
                              </>
                            )}
                          </div>
                          <div className="text-[11px] text-foreground mt-0.5">
                            {c.contact_name ? c.contact_name : '(Not in contacts)'}
                          </div>
                        </td>

                        {/* 3. Status */}
                        <td className="py-2.5 px-3 whitespace-nowrap">{renderStatusCell(c)}</td>

                        {/* 4. Call Time */}
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          {renderCallTimeCell(callTimestamp)}
                        </td>

                        {/* 5. Note Status */}
                        <td className="py-2.5 px-3">
                          {renderNoteStatusCell(
                            c,
                            followupText,
                            c.contact_name ? `${c.contact_name} (${phone || '-'})` : phone || '-',
                            resolvedAgentDisplay
                          )}
                        </td>

                        {/* 6. Recording */}
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          {c.recording_url ? (
                            <audio key={c.recording_url} controls src={c.recording_url} preload="none" className="h-7 w-40" />
                          ) : (
                            <span className="text-[11px] text-muted-foreground">-</span>
                          )}
                        </td>

                        {/* 7. Ring Duration */}
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <span className="font-mono text-[11px] px-2 py-0.5 rounded bg-amber-50 text-amber-700">
                            {formatDur(ringDur)}
                          </span>
                        </td>

                        {/* 8. Answer Duration */}
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <span className="font-mono text-[11px] px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 font-medium">
                            {formatDur(answerDur)}
                          </span>
                        </td>

                        {/* 9. Disconnected By */}
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          {c.disconnected_by ? (
                            <Badge variant="outline" className="bg-slate-50 text-slate-700 border-slate-200 text-[10px] capitalize">
                              {c.disconnected_by}
                            </Badge>
                          ) : (
                            <span className="text-muted-foreground">-</span>
                          )}
                        </td>

                        {/* 10. Call Transcripts */}
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => openTranscriptModal(c)}
                            className={`inline-flex items-center gap-1 px-2 py-1 rounded-md border text-[11px] font-medium transition-colors ${
                              hasTranscript
                                ? 'bg-cyan-50 border-cyan-200 text-cyan-800 hover:bg-cyan-100'
                                : 'bg-white border-border text-slate-600 hover:bg-slate-50'
                            }`}
                          >
                            <FileText className="h-3 w-3" />
                            {hasTranscript ? 'View' : 'Add'}
                          </button>
                        </td>

                        {/* 11. Call Analysis */}
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          {analysis ? (
                            <button
                              type="button"
                              onClick={() => handleOpenAnalysis(c, false)}
                              className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md border bg-purple-50 border-purple-200 text-purple-800 text-[11px] font-medium hover:bg-purple-100"
                            >
                              <Sparkles className="h-3 w-3" />
                              <span>{analysis.CustomerSentiment || analysis.sentiment || 'View'}</span>
                              {analysisScore !== undefined && analysisScore !== null && (
                                <span className="font-mono text-[10px] bg-white/80 px-1 rounded">{analysisScore}/10</span>
                              )}
                            </button>
                          ) : (
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => handleOpenAnalysis(c, true)}
                              className="h-7 px-2.5 text-[11px] gap-1 text-indigo-700 border-indigo-200 hover:bg-indigo-50"
                            >
                              <Sparkles className="h-3 w-3" /> Analyze
                            </Button>
                          )}
                        </td>
                      </tr>
                    );
                  }

                  return (
                    <tr key={c.id} className="hover:bg-indigo-50/30 transition-colors">
                      {/* 1. Caller (Exact IVR layout: Phone link + Call/WhatsApp/Copy + (Not in contacts)) */}
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <div className="flex items-center gap-1.5">
                          {phone ? (
                            <button
                              type="button"
                              onClick={() => openCallerTimeline(phone)}
                              className="font-mono font-semibold text-indigo-600 dark:text-indigo-400 hover:underline"
                              title="Open Caller History & Timeline"
                            >
                              {phone}
                            </button>
                          ) : (
                            <span className="text-muted-foreground">-</span>
                          )}
                          {phone && (
                            <>
                              <Link
                                href={`/calling/click-to-call?phone=${encodeURIComponent(phone)}`}
                                className="text-emerald-600 hover:text-emerald-700"
                                title="Click to Call"
                              >
                                <Phone className="h-3.5 w-3.5" />
                              </Link>
                              <a
                                href={`https://wa.me/${waNumber}`}
                                target="_blank"
                                rel="noreferrer"
                                className="text-emerald-500 hover:text-emerald-600"
                                title="WhatsApp Chat"
                              >
                                <MessageCircle className="h-3.5 w-3.5" />
                              </a>
                              <button
                                type="button"
                                onClick={() => handleCopy(phone, `phone-${c.id}`, 'Phone')}
                                className="text-slate-400 hover:text-indigo-600"
                                title="Copy phone number"
                              >
                                {copiedKey === `phone-${c.id}` ? (
                                  <Check className="h-3 w-3 text-emerald-600" />
                                ) : (
                                  <Copy className="h-3 w-3" />
                                )}
                              </button>
                            </>
                          )}
                          {Number(c.caller_call_count || 0) > 1 && (
                            <button
                              type="button"
                              onClick={() => openCallerTimeline(phone)}
                              className="px-1.5 py-0.2 rounded-full bg-indigo-50 border border-indigo-200 text-[10px] font-semibold text-indigo-700 hover:bg-indigo-100"
                              title="View Caller Call Journey"
                            >
                              {c.caller_call_count}x
                            </button>
                          )}
                          {c.is_blocked && (
                            <Badge variant="destructive" className="text-[10px] px-1.5 py-0">
                              Blocked
                            </Badge>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5 mt-0.5 text-[11px]">
                          <span className="text-foreground">
                            {c.contact_name ? c.contact_name : '(Not in contacts)'}
                          </span>
                          {c.contact_email && (
                            <>
                              <span className="text-slate-300">•</span>
                              <span className="text-muted-foreground" title={c.contact_email}>
                                {emailPreview}
                              </span>
                              <button
                                type="button"
                                onClick={() => handleCopy(c.contact_email, `email-${c.id}`, 'Email')}
                                className="text-slate-400 hover:text-indigo-600"
                                title="Copy email"
                              >
                                {copiedKey === `email-${c.id}` ? (
                                  <Check className="h-3 w-3 text-emerald-600" />
                                ) : (
                                  <Copy className="h-3 w-3" />
                                )}
                              </button>
                            </>
                          )}
                          {(customerId || leadId) && (
                            <Link
                              href={`/contact-360?id=${customerId || leadId}`}
                              className="text-slate-400 hover:text-indigo-600"
                              title="Open Client 360"
                            >
                              <ExternalLink className="h-3 w-3" />
                            </Link>
                          )}
                          {phone && !c.is_blocked && (
                            <button
                              type="button"
                              onClick={() => handleBlockNumber(phone)}
                              className="text-slate-400 hover:text-rose-600"
                              title="Block Caller Number"
                            >
                              <Ban className="h-3 w-3" />
                            </button>
                          )}
                        </div>
                      </td>

                      {/* 2. Last Flow */}
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <div className="flex items-center gap-1.5">
                          {c.call_flow_name ? (
                            <span className="text-xs font-medium text-foreground">
                              {c.call_flow_name}
                            </span>
                          ) : (
                            <span className="text-muted-foreground">-</span>
                          )}
                          <button
                            type="button"
                            onClick={() => openFlowDetails(c)}
                            className="text-slate-400 hover:text-indigo-600 p-0.5 rounded shrink-0"
                            title="View IVR Flow Details"
                          >
                            <Eye className="h-3.5 w-3.5" />
                          </button>
                          {c.dtmf_input && (
                            <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 text-[10px] font-mono">
                              DTMF {c.dtmf_input}
                            </span>
                          )}
                        </div>
                      </td>

                      {/* 3. Status */}
                      <td className="py-2.5 px-3 min-w-[190px] max-w-[260px] whitespace-normal leading-snug">
                        {renderStatusCell(c)}
                      </td>

                      {/* 4. Call Time */}
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        {renderCallTimeCell(callTimestamp)}
                      </td>

                      {/* 5. Note Status */}
                      <td className="py-2.5 px-3">
                        {renderNoteStatusCell(
                          c,
                          followupText,
                          c.contact_name ? `${c.contact_name} (${phone || '-'})` : phone || '-',
                          resolvedAgentDisplay
                        )}
                      </td>

                      {/* 6. Ivr Duration */}
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <span className="font-mono text-[11px] px-2 py-0.5 rounded bg-slate-100 text-slate-700">
                          {formatDur(ivrDur)}
                        </span>
                      </td>

                      {/* 7. Ring Duration */}
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <span className="font-mono text-[11px] px-2 py-0.5 rounded bg-amber-50 text-amber-700">
                          {formatDur(ringDur)}
                        </span>
                      </td>

                      {/* 8. Answer Duration */}
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <span className="font-mono text-[11px] px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 font-medium">
                          {formatDur(answerDur)}
                        </span>
                      </td>

                      {/* 9. Total Duration */}
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <span className="font-mono text-[11px] px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 font-semibold">
                          {formatDur(totalDur)}
                        </span>
                      </td>

                      {/* 10. Disconnected By */}
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        {c.disconnected_by ? (
                          <Badge variant="outline" className="bg-slate-50 text-slate-700 border-slate-200 text-[10px] capitalize">
                            {c.disconnected_by}
                          </Badge>
                        ) : (
                          <span className="text-muted-foreground">-</span>
                        )}
                      </td>

                      {/* 11. Recording */}
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        {c.recording_url ? (
                          <audio key={c.recording_url} controls src={c.recording_url} preload="none" className="h-7 w-40" />
                        ) : (
                          <span className="text-[11px] text-muted-foreground">-</span>
                        )}
                      </td>

                      {/* 12. Call Transcripts */}
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => openTranscriptModal(c)}
                          className={`inline-flex items-center gap-1 px-2 py-1 rounded-md border text-[11px] font-medium transition-colors ${
                            hasTranscript
                              ? 'bg-cyan-50 border-cyan-200 text-cyan-800 hover:bg-cyan-100'
                              : 'bg-white border-border text-slate-600 hover:bg-slate-50'
                          }`}
                        >
                          <FileText className="h-3 w-3" />
                          {hasTranscript ? 'View' : 'Add'}
                        </button>
                      </td>

                      {/* 13. Call Analysis */}
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        {analysis ? (
                          <button
                            type="button"
                            onClick={() => handleOpenAnalysis(c, false)}
                            className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md border bg-purple-50 border-purple-200 text-purple-800 text-[11px] font-medium hover:bg-purple-100"
                          >
                            <Sparkles className="h-3 w-3" />
                            <span>{analysis.CustomerSentiment || analysis.sentiment || 'View'}</span>
                            {analysisScore !== undefined && analysisScore !== null && (
                              <span className="font-mono text-[10px] bg-white/80 px-1 rounded">{analysisScore}/10</span>
                            )}
                          </button>
                        ) : (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => handleOpenAnalysis(c, true)}
                            className="h-7 px-2.5 text-[11px] gap-1 text-indigo-700 border-indigo-200 hover:bg-indigo-50"
                          >
                            <Sparkles className="h-3 w-3" /> Analyze
                          </Button>
                        )}
                      </td>

                      {/* 14. Diversion Number */}
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        {c.diversion_number ? (
                          <div className="flex items-center gap-1 font-mono text-[11px] text-slate-700">
                            <span>{c.diversion_number}</span>
                            <button
                              type="button"
                              onClick={() => handleCopy(c.diversion_number, `div-${c.id}`, 'Diversion number')}
                              className="text-slate-400 hover:text-indigo-600"
                              title="Copy diversion number"
                            >
                              {copiedKey === `div-${c.id}` ? (
                                <Check className="h-3 w-3 text-emerald-600" />
                              ) : (
                                <Copy className="h-3 w-3" />
                              )}
                            </button>
                          </div>
                        ) : (
                          <span className="text-muted-foreground">-</span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        <TablePagination
          page={pagination.page}
          limit={pagination.limit}
          total={pagination.total}
          totalPages={pagination.totalPages}
          itemCount={calls.length}
          isLoading={isLoading}
          onPageChange={(p) => setPagination((prev) => ({ ...prev, page: p }))}
          onLimitChange={(newLimit) => setPagination((prev) => ({ ...prev, limit: newLimit, page: 1 }))}
        />
      </div>

      {/* Note Status Hover Preview Card */}
      {hoveredNoteCard && (
        <div
          onMouseEnter={cancelCloseHoverNoteCard}
          onMouseLeave={scheduleCloseHoverNoteCard}
          style={{
            top: hoveredNoteCard.top,
            left: hoveredNoteCard.left,
            transform: hoveredNoteCard.placeAbove ? 'translateY(-100%)' : undefined,
          }}
          className="fixed z-[100] w-[350px] rounded-xl border border-slate-200/90 dark:border-slate-700/80 bg-popover text-popover-foreground shadow-2xl overflow-hidden"
        >
          <div className="flex items-center justify-between gap-2 px-3.5 py-2.5 bg-gradient-to-r from-indigo-50/90 via-slate-50/80 to-white dark:from-indigo-950/60 dark:via-slate-900 dark:to-slate-900 border-b border-border/70">
            <div className="flex items-center gap-2 min-w-0">
              <span className="inline-flex h-6 w-6 items-center justify-center rounded-md bg-indigo-100 text-indigo-600 dark:bg-indigo-900/70 dark:text-indigo-300 shrink-0">
                <MessageSquare className="h-3.5 w-3.5" />
              </span>
              <span className="text-xs font-semibold text-foreground truncate">
                Note Status &amp; Details
              </span>
            </div>
            {hoveredNoteCard.outcome && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase tracking-wide border bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800/60 shrink-0">
                <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
                {hoveredNoteCard.outcome}
              </span>
            )}
          </div>

          <div className="p-3.5 space-y-2.5 text-xs">
            <div className="flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
              <span className="truncate font-medium text-foreground/85">
                {hoveredNoteCard.contactLabel}
              </span>
              {hoveredNoteCard.agentLabel && hoveredNoteCard.agentLabel !== '-' && (
                <span className="shrink-0 inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-muted text-muted-foreground text-[10px] font-medium">
                  <UserCheck className="h-2.5 w-2.5 text-indigo-500" />
                  {hoveredNoteCard.agentLabel}
                </span>
              )}
            </div>

            {hoveredNoteCard.callTag && (
              <div className="flex items-center gap-1.5">
                <Tag className="h-3 w-3 text-fuchsia-600 dark:text-fuchsia-400 shrink-0" />
                <Badge
                  variant="outline"
                  className="bg-fuchsia-50 text-fuchsia-700 border-fuchsia-200 dark:bg-fuchsia-950/40 dark:text-fuchsia-300 dark:border-fuchsia-800/60 text-[10px]"
                >
                  {hoveredNoteCard.callTag}
                </Badge>
              </div>
            )}

            {hoveredNoteCard.notes ? (
              <div className="rounded-lg border border-border/70 bg-muted/35 dark:bg-slate-900/60 p-2.5 max-h-56 overflow-y-auto">
                <p className="text-xs text-foreground leading-relaxed whitespace-pre-wrap break-words">
                  {hoveredNoteCard.notes}
                </p>
              </div>
            ) : (
              <div className="rounded-lg border border-dashed border-border/70 bg-muted/20 px-2.5 py-2 text-[11px] text-muted-foreground italic">
                No additional remark added.
              </div>
            )}

            {hoveredNoteCard.followupText && (
              <div className="flex items-center gap-1.5 rounded-lg border border-sky-200/70 dark:border-sky-800/60 bg-sky-50/80 dark:bg-sky-950/40 px-2.5 py-1.5 text-[11px] font-medium text-sky-700 dark:text-sky-300">
                <Clock className="h-3 w-3 shrink-0" />
                <span>Follow-up: {hoveredNoteCard.followupText}</span>
              </div>
            )}

            <div className="pt-0.5 text-[10px] text-muted-foreground flex items-center justify-between">
              <span>Click status badge to update note</span>
            </div>
          </div>
        </div>
      )}

      {/* Edit Note Dialog */}
      <Dialog open={noteModalOpen} onOpenChange={setNoteModalOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Update Call Disposition & Note</DialogTitle>
            <DialogDescription className="text-xs">
              Updates local CRM record and syncs note to IVR Solutions
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 text-xs py-2">
            <div>
              <label className="font-medium block mb-1">Note Status</label>
              {portalNoteStatuses.length > 0 ? (
                <Select
                  value={noteForm.outcome || '__custom__'}
                  onValueChange={(v) => setNoteForm({ ...noteForm, outcome: v === '__custom__' ? '' : v })}
                >
                  <SelectTrigger className="h-9 text-xs">
                    <SelectValue placeholder="Select Note Status" />
                  </SelectTrigger>
                  <SelectContent>
                    {portalNoteStatuses.map((ns) => (
                      <SelectItem key={ns.id} value={ns.status_name}>
                        {ns.status_name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              ) : (
                <Input
                  value={noteForm.outcome}
                  onChange={(e) => setNoteForm({ ...noteForm, outcome: e.target.value })}
                  placeholder="Interested / Callback / Resolved"
                />
              )}
            </div>
            <div>
              <label className="font-medium block mb-1">Call Tag</label>
              {portalCallTags.length > 0 ? (
                <Select
                  value={noteForm.callTag || 'none'}
                  onValueChange={(v) => setNoteForm({ ...noteForm, callTag: v === 'none' ? '' : v })}
                >
                  <SelectTrigger className="h-9 text-xs">
                    <SelectValue placeholder="Select Tag" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">No Tag</SelectItem>
                    {portalCallTags.map((t) => (
                      <SelectItem key={t.id} value={t.tag_name}>
                        {t.tag_name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              ) : (
                <Input
                  value={noteForm.callTag}
                  onChange={(e) => setNoteForm({ ...noteForm, callTag: e.target.value })}
                  placeholder="Call Tag"
                />
              )}
            </div>
            <div>
              <label className="font-medium block mb-1">
                Follow-up Date & Time{' '}
                {portalNoteStatuses.find((ns) => ns.status_name === noteForm.outcome)?.ask_datetime ? (
                  <span className="text-primary font-normal">(Prompted by IVR Status)</span>
                ) : (
                  <span className="text-muted-foreground font-normal">(Optional)</span>
                )}
              </label>
              <Input
                type="datetime-local"
                className="h-9 text-xs"
                value={noteForm.followupAt}
                onChange={(e) => setNoteForm({ ...noteForm, followupAt: e.target.value })}
              />
            </div>
            <div>
              <label className="font-medium block mb-1">Detailed Call Note</label>
              <Textarea
                rows={3}
                value={noteForm.notes}
                onChange={(e) => setNoteForm({ ...noteForm, notes: e.target.value })}
                placeholder="Summarize discussion..."
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setNoteModalOpen(false)}>
              Cancel
            </Button>
            <Button size="sm" className="bg-indigo-600 hover:bg-indigo-700 text-white" onClick={saveNote}>
              Save Note
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Flow Details Dialog */}
      <Dialog open={flowModalOpen} onOpenChange={setFlowModalOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <GitBranch className="h-4 w-4 text-indigo-600" /> Call Flow Details
            </DialogTitle>
            <DialogDescription className="text-xs">
              Real-time IVR route transitions & agent ring path
            </DialogDescription>
          </DialogHeader>
          {isLoadingFlow ? (
            <div className="p-6 text-center text-xs text-muted-foreground">Loading flow details...</div>
          ) : flowDetails ? (
            <div className="space-y-3 text-xs py-2">
              <div className="grid grid-cols-2 gap-2 p-2.5 rounded-lg bg-muted/40 border border-border">
                <div>
                  <span className="text-[10px] text-muted-foreground block">Flow Name</span>
                  <span className="font-semibold">{flowDetails.call_flow_name || '-'}</span>
                </div>
                <div>
                  <span className="text-[10px] text-muted-foreground block">DID / Route</span>
                  <span className="font-mono font-medium">{flowDetails.did_number || '-'}</span>
                </div>
              </div>
              <div className="space-y-2 border-l-2 border-indigo-200 pl-3 ml-1">
                {(flowDetails.steps || []).map((st: any, i: number) => (
                  <div key={i} className="relative">
                    <span className="absolute -left-[17px] top-1 h-2 w-2 rounded-full bg-indigo-600" />
                    <p className="font-medium text-foreground">{st.step}</p>
                    {st.detail && <p className="text-[11px] text-muted-foreground">{st.detail}</p>}
                    {st.timestamp && (
                      <p className="text-[10px] font-mono text-muted-foreground">
                        {formatDateShort(st.timestamp)} {formatTimeShort(st.timestamp)}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <div className="p-4 text-center text-xs text-muted-foreground">No flow steps recorded.</div>
          )}
          <DialogFooter>
            <Button size="sm" onClick={() => setFlowModalOpen(false)}>Close</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Call Transcript Dialog */}
      <Dialog open={transcriptModalOpen} onOpenChange={setTranscriptModalOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <FileText className="h-4 w-4 text-cyan-600" /> Call Transcript
            </DialogTitle>
            <DialogDescription className="text-xs">
              View IVR-synced transcript or store a verified call transcript
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2 text-xs">
            <Textarea
              rows={7}
              value={transcriptText}
              onChange={(e) => setTranscriptText(e.target.value)}
              placeholder="No transcript recorded yet..."
            />
          </div>
          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setTranscriptModalOpen(false)}>
              Close
            </Button>
            <Button
              size="sm"
              disabled={isSavingTranscript}
              onClick={saveTranscript}
              className="bg-indigo-600 hover:bg-indigo-700 text-white"
            >
              {isSavingTranscript ? 'Saving...' : 'Save Transcript'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Call Analysis Dialog */}
      <Dialog open={analysisModalOpen} onOpenChange={setAnalysisModalOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-indigo-600" /> Call Telemetry & Quality Analysis
            </DialogTitle>
          </DialogHeader>
          {isAnalyzing ? (
            <div className="p-6 text-center text-xs text-muted-foreground">Analyzing call metrics & transcript...</div>
          ) : analysisResult ? (
            <div className="space-y-3 text-xs py-2">
              <div className="grid grid-cols-3 gap-2">
                <div className="p-2.5 rounded-lg bg-muted/40 border border-border">
                  <span className="text-[10px] text-muted-foreground block">Sentiment</span>
                  <span className="font-semibold capitalize">
                    {analysisResult.CustomerSentiment || analysisResult.sentiment || '-'}
                  </span>
                </div>
                <div className="p-2.5 rounded-lg bg-muted/40 border border-border">
                  <span className="text-[10px] text-muted-foreground block">Agent Score</span>
                  <span className="font-semibold">
                    {(analysisResult.AgentPerformance?.Score ?? analysisResult.qualityScore) !== undefined
                      ? `${analysisResult.AgentPerformance?.Score ?? analysisResult.qualityScore}/10`
                      : '-'}
                  </span>
                </div>
                <div className="p-2.5 rounded-lg bg-muted/40 border border-border">
                  <span className="text-[10px] text-muted-foreground block">Call Nature</span>
                  <span className="font-semibold">
                    {analysisResult.CallNature || analysisResult.CallPurpose || '-'}
                  </span>
                </div>
              </div>
              <div className="p-3 rounded-lg border border-border bg-muted/20 space-y-1.5">
                <p className="font-semibold">{analysisResult.Title || 'Summary'}</p>
                <p className="text-muted-foreground">{analysisResult.CallSummary || analysisResult.summary || '-'}</p>
                {analysisResult.AgentPerformance?.Comments && (
                  <p className="text-[11px] text-muted-foreground italic">{analysisResult.AgentPerformance.Comments}</p>
                )}
              </div>
            </div>
          ) : (
            <div className="p-6 text-center text-xs text-muted-foreground">No analysis available.</div>
          )}
          <DialogFooter>
            {selectedCall && !isAnalyzing && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => handleOpenAnalysis(selectedCall, true)}
                className="gap-1 text-xs"
              >
                <RefreshCw className="h-3 w-3" /> Re-analyze
              </Button>
            )}
            <Button size="sm" onClick={() => setAnalysisModalOpen(false)}>
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Caller Timeline Dialog (Incoming Call Tracker) */}
      <Dialog open={timelineModalOpen} onOpenChange={setTimelineModalOpen}>
        <DialogContent className="sm:max-w-xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Clock className="h-4 w-4 text-indigo-600" /> Caller Journey — {timelineData?.phone}
            </DialogTitle>
            <DialogDescription className="text-xs">
              {timelineData?.contact
                ? `${timelineData.contact.name || timelineData.contact.first_name || ''} (${timelineData.contact.email || ''})`
                : 'Unlinked Caller'}
              {timelineData?.isBlocked ? ' • Blocked' : ''}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2.5 py-2 text-xs">
            {(timelineData?.calls || []).map((tc: any) => {
              const tcDate = tc.initiated_at || tc.created_at;
              const tcDur = tc.duration ?? tc.duration_seconds ?? 0;
              return (
                <div key={tc.id} className="p-3 rounded-lg border border-border flex items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <Badge variant="outline" className="text-[10px] capitalize">
                        {tc.direction}
                      </Badge>
                      <Badge variant="secondary" className="text-[10px] capitalize">
                        {tc.status}
                      </Badge>
                      {tc.call_flow_name && (
                        <Badge variant="outline" className="text-[10px] bg-violet-50 text-violet-700 border-violet-200">
                          {tc.call_flow_name}
                        </Badge>
                      )}
                      <span className="text-muted-foreground">
                        {tcDate ? `${formatDateShort(tcDate)} ${formatTimeShort(tcDate)}` : '-'}
                      </span>
                    </div>
                    <p className="text-muted-foreground mt-1">
                      Agent: <strong>{tc.agent_name || tc.attended_by || tc.agent_extension || '-'}</strong> • Answer:{' '}
                      {formatDur(tcDur)} • Diversion: {tc.diversion_number || '-'}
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
            {timelineData?.phone && !timelineData?.isBlocked && (
              <Button
                variant="outline"
                size="sm"
                className="text-rose-600 border-rose-200 hover:bg-rose-50"
                onClick={() => {
                  handleBlockNumber(timelineData.phone);
                  setTimelineModalOpen(false);
                }}
              >
                <Ban className="h-3.5 w-3.5 mr-1" /> Block Caller
              </Button>
            )}
            <Button size="sm" onClick={() => setTimelineModalOpen(false)}>
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
