"use client";

import React, { useState, useEffect, useCallback } from 'react';
import { PageHeader } from '@/components/layout/PageHeader';
import { DataTable, ColumnDef } from '@/components/tables/DataTable';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { StatusBadge } from '@/components/shared/StatusBadge';
import { PriorityBadge } from '@/components/shared/PriorityBadge';
import { ConfirmDialog } from '@/components/shared/ConfirmDialog';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
import { ExcelImportModal } from '@/components/shared/ExcelImportModal';
import { ExcelExportButton } from '@/components/shared/ExcelExportButton';
import { leadService } from '@/services/lead.service';
import { Lead } from '@/types/lead';
import { PaginationMeta } from '@/types/api';
import { formatDate } from '@/lib/utils';
import {
  Plus,
  Phone,
  Eye,
  Trash2,
  ArrowRightLeft,
  UserCheck,
  FileSpreadsheet,
  Users,
  Kanban,
  UserPlus,
  Compass,
  UserX,
  CheckCircle2,
  Clock,
  Loader2,
  Layers,
  FolderOpen,
  ArrowLeft,
  MessageSquare,
  Calendar,
  Check,
  Tag,
  Sparkles,
  X,
  Search,
  AlertCircle,
  Info,
  SlidersHorizontal,
  Copy,
  BarChart3,
} from 'lucide-react';
import Link from 'next/link';
import { useSearchParams, useRouter } from 'next/navigation';
import { toast } from 'sonner';
import api from '@/services/api';
import { useAuth } from '@/contexts/AuthContext';
import { AddLeadTab } from '@/components/leads/AddLeadTab';
import { LeadPipelineTab } from '@/components/leads/LeadPipelineTab';
import { LeadAssignmentTab } from '@/components/leads/LeadAssignmentTab';
import { LeadSourcesTab } from '@/components/leads/LeadSourcesTab';
import { LostLeadsTab } from '@/components/leads/LostLeadsTab';
import { QuickManageModal } from '@/components/shared/QuickManageModal';
import { DEFAULT_LEAD_STATUSES, fetchLeadStatuses } from '@/lib/leadStatuses';

export default function LeadsPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const tabFromQuery = searchParams.get('tab') as 'all' | 'add' | 'batches' | 'pipeline' | 'assignment' | 'sources' | 'lost' | null;

  const { user: currentUser } = useAuth();
  const isSuperAdmin = currentUser?.roleName === 'Super Admin';
  const isAdminOrSuperAdmin = ['Super Admin', 'Admin'].includes(currentUser?.roleName || '');
  const [activeTab, setActiveTab] = useState<'all' | 'add' | 'batches' | 'pipeline' | 'assignment' | 'sources' | 'lost'>(
    tabFromQuery || 'all'
  );

  const [leads, setLeads] = useState<Lead[]>([]);
  const [pagination, setPagination] = useState<PaginationMeta>(() => ({
    page: Math.max(1, Number(searchParams.get('page') || 1) || 1),
    limit: Math.max(1, Number(searchParams.get('limit') || 10) || 10),
    total: 0,
    totalPages: 1,
  }));
  const [isLoading, setIsLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState<string>(() => searchParams.get('status') || 'all');
  const [priorityFilter, setPriorityFilter] = useState<string>(() => searchParams.get('priority') || 'all');
  const [assignedToFilter, setAssignedToFilter] = useState<string>(() => searchParams.get('assignedTo') || 'all');
  const [sourceFilter, setSourceFilter] = useState<string>(() => searchParams.get('source') || 'all');
  const [datePreset, setDatePreset] = useState<string>(() => searchParams.get('datePreset') || 'all');
  const [dateType, setDateType] = useState<'last_remarks' | 'created_at'>(() =>
    searchParams.get('dateType') === 'created_at' ? 'created_at' : 'last_remarks'
  );
  const [dateFrom, setDateFrom] = useState<string>(() => searchParams.get('dateFrom') || '');
  const [dateTo, setDateTo] = useState<string>(() => searchParams.get('dateTo') || '');
  const [sourcesList, setSourcesList] = useState<any[]>([]);
  const [leadStatusOptions, setLeadStatusOptions] = useState<string[]>([...DEFAULT_LEAD_STATUSES]);
  const [searchInput, setSearchInput] = useState<string>(() => searchParams.get('search') || '');
  const [searchQuery, setSearchQuery] = useState<string>(() => searchParams.get('search') || '');
  const searchDebounceRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const tableWrapperRef = React.useRef<HTMLDivElement | null>(null);
  const pendingScrollRestoreRef = React.useRef<number | null>(null);
  const lastSyncedQueryRef = React.useRef<string>(searchParams.toString());

  useEffect(() => {
    try {
      const saved = sessionStorage.getItem(`leads_hub_scroll_p${pagination.page}`);
      if (saved !== null) {
        const parsed = Number(saved);
        if (Number.isFinite(parsed) && parsed > 0) {
          pendingScrollRestoreRef.current = parsed;
        }
      }
    } catch {
      // ignore storage failures
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const currentQuery = searchParams.toString();
    if (currentQuery !== lastSyncedQueryRef.current) {
      lastSyncedQueryRef.current = currentQuery;
      const nextTab = (searchParams.get('tab') as any) || 'all';
      setActiveTab(nextTab);
      if (currentQuery === '') {
        setPagination((prev) => ({ ...prev, page: 1 }));
        setStatusFilter('all');
        setPriorityFilter('all');
        setAssignedToFilter('all');
        setSourceFilter('all');
        setDatePreset('all');
        setDateType('last_remarks');
        setDateFrom('');
        setDateTo('');
        setSearchInput('');
        setSearchQuery('');
      } else {
        const p = Math.max(1, Number(searchParams.get('page') || 1) || 1);
        setPagination((prev) => (prev.page !== p ? { ...prev, page: p } : prev));
      }
    }
  }, [searchParams]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams();
    if (activeTab !== 'all') params.set('tab', activeTab);
    if (pagination.page > 1) params.set('page', String(pagination.page));
    if (pagination.limit !== 10) params.set('limit', String(pagination.limit));
    if (searchQuery) params.set('search', searchQuery);
    if (statusFilter !== 'all') params.set('status', statusFilter);
    if (priorityFilter !== 'all') params.set('priority', priorityFilter);
    if (assignedToFilter !== 'all') params.set('assignedTo', assignedToFilter);
    if (sourceFilter !== 'all') params.set('source', sourceFilter);
    if (datePreset !== 'all') params.set('datePreset', datePreset);
    if (dateType !== 'last_remarks') params.set('dateType', dateType);
    if (dateFrom) params.set('dateFrom', dateFrom);
    if (dateTo) params.set('dateTo', dateTo);

    const nextStr = params.toString();
    if (nextStr !== lastSyncedQueryRef.current) {
      lastSyncedQueryRef.current = nextStr;
      const nextUrl = nextStr ? `${window.location.pathname}?${nextStr}` : window.location.pathname;
      window.history.replaceState(null, '', nextUrl);
    }
  }, [
    activeTab,
    pagination.page,
    pagination.limit,
    searchQuery,
    statusFilter,
    priorityFilter,
    assignedToFilter,
    sourceFilter,
    datePreset,
    dateType,
    dateFrom,
    dateTo,
  ]);

  const handleTabChange = (tab: 'all' | 'add' | 'batches' | 'pipeline' | 'assignment' | 'sources' | 'lost') => {
    setActiveTab(tab);
    setSelectedBatch(null);
    const params = new URLSearchParams();
    if (tab !== 'all') params.set('tab', tab);
    if (pagination.page > 1) params.set('page', String(pagination.page));
    if (pagination.limit !== 10) params.set('limit', String(pagination.limit));
    const qs = params.toString();
    lastSyncedQueryRef.current = qs;
    router.replace(qs ? `/leads?${qs}` : '/leads', { scroll: false });
  };

  const handleSearchInputChange = (val: string) => {
    setSearchInput(val);
    if (searchDebounceRef.current) clearTimeout(searchDebounceRef.current);
    searchDebounceRef.current = setTimeout(() => {
      setSearchQuery(val);
      setPagination((prev) => ({ ...prev, page: 1 }));
    }, 400);
  };
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [isAllFilteredSelected, setIsAllFilteredSelected] = useState(false);

  // Batch Management States
  const [batches, setBatches] = useState<any[]>([]);
  const [selectedBatch, setSelectedBatch] = useState<any | null>(null);
  const [batchLeads, setBatchLeads] = useState<Lead[]>([]);
  const [batchPagination, setBatchPagination] = useState<PaginationMeta>({
    page: 1,
    limit: 10,
    total: 0,
    totalPages: 1,
  });
  const [isLoadingBatches, setIsLoadingBatches] = useState(false);
  const [isLoadingBatchLeads, setIsLoadingBatchLeads] = useState(false);
  const [batchEmployeeFilter, setBatchEmployeeFilter] = useState('all');
  const [batchSearch, setBatchSearch] = useState('');
  const [batchLeadSearchInput, setBatchLeadSearchInput] = useState('');
  const [batchLeadSearch, setBatchLeadSearch] = useState('');
  const batchSearchDebounceRef = React.useRef<NodeJS.Timeout | null>(null);
  const [batchLeadStatusFilter, setBatchLeadStatusFilter] = useState('all');
  const [batchDateType, setBatchDateType] = useState<'last_remarks' | 'created_at'>('last_remarks');
  const [batchDatePreset, setBatchDatePreset] = useState<string>('all');
  const [batchDateFrom, setBatchDateFrom] = useState<string>('');
  const [batchDateTo, setBatchDateTo] = useState<string>('');
  const [batchSelectedIds, setBatchSelectedIds] = useState<string[]>([]);
  const [batchIsAllFilteredSelected, setBatchIsAllFilteredSelected] = useState(false);
  const batchTableWrapperRef = React.useRef<HTMLDivElement | null>(null);

  const handleBatchLeadSearchChange = (val: string) => {
    setBatchLeadSearchInput(val);
    if (batchSearchDebounceRef.current) clearTimeout(batchSearchDebounceRef.current);
    batchSearchDebounceRef.current = setTimeout(() => {
      setBatchLeadSearch(val);
      setBatchPagination((prev) => ({ ...prev, page: 1 }));
    }, 400);
  };

  const handleBatchDatePresetChange = (preset: string) => {
    setBatchDatePreset(preset);
    const nowIst = new Date(Date.now() + 330 * 60000);
    const fmt = (d: Date) => d.toISOString().slice(0, 10);
    if (preset === 'today') {
      const t = fmt(nowIst);
      setBatchDateFrom(t);
      setBatchDateTo(t);
    } else if (preset === 'yesterday') {
      const y = new Date(nowIst.getTime() - 86400000);
      const ys = fmt(y);
      setBatchDateFrom(ys);
      setBatchDateTo(ys);
    } else if (preset === 'this_week') {
      const day = nowIst.getUTCDay();
      const diffToMon = day === 0 ? 6 : day - 1;
      const mon = new Date(nowIst.getTime() - diffToMon * 86400000);
      setBatchDateFrom(fmt(mon));
      setBatchDateTo(fmt(nowIst));
    } else if (preset === 'last_month') {
      const y = nowIst.getUTCFullYear();
      const m = nowIst.getUTCMonth();
      const prevEnd = new Date(Date.UTC(y, m, 0));
      const prevStart = new Date(Date.UTC(prevEnd.getUTCFullYear(), prevEnd.getUTCMonth(), 1));
      setBatchDateFrom(fmt(prevStart));
      setBatchDateTo(fmt(prevEnd));
    } else {
      setBatchDateFrom('');
      setBatchDateTo('');
    }
    setBatchPagination((prev) => ({ ...prev, page: 1 }));
  };

  // Quick Follow-up Modal State
  const [quickFollowUpLead, setQuickFollowUpLead] = useState<any | null>(null);
  const [followUpTitle, setFollowUpTitle] = useState('');
  const [followUpDate, setFollowUpDate] = useState('');
  const [followUpType, setFollowUpType] = useState('Callback');
  const [followUpPriority, setFollowUpPriority] = useState('Medium');
  const [followUpNotes, setFollowUpNotes] = useState('');
  const [isSchedulingFollowUp, setIsSchedulingFollowUp] = useState(false);

  // Modals
  const [isImportModalOpen, setIsImportModalOpen] = useState(false);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [isBulkDeleteOpen, setIsBulkDeleteOpen] = useState(false);
  const [isBulkAssignOpen, setIsBulkAssignOpen] = useState(false);
  const [isBulkStatusOpen, setIsBulkStatusOpen] = useState(false);
  const [targetAgentId, setTargetAgentId] = useState('');
  const [targetStatus, setTargetStatus] = useState('Contacted');
  const [usersList, setUsersList] = useState<any[]>([]);
  const [filterAgents, setFilterAgents] = useState<any[]>([]);

  // Quick call modal
  const [callingLead, setCallingLead] = useState<Lead | null>(null);
  const [didNumber, setDidNumber] = useState('');
  const [isCalling, setIsCalling] = useState(false);

  // Convert modal
  const [convertingLead, setConvertingLead] = useState<Lead | null>(null);
  const [isConverting, setIsConverting] = useState(false);

  // Quick Manage Modal
  const [quickManageLead, setQuickManageLead] = useState<Lead | null>(null);
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [hoveredRemarks, setHoveredRemarks] = useState<{
    remarks: Array<{
      description: string;
      performed_by_name?: string;
      created_at?: string;
    }>;
    top: number;
    left: number;
    placeAbove: boolean;
  } | null>(null);
  const remarksCloseTimerRef = React.useRef<NodeJS.Timeout | null>(null);

  const cancelCloseRemarks = () => {
    if (remarksCloseTimerRef.current) {
      clearTimeout(remarksCloseTimerRef.current);
      remarksCloseTimerRef.current = null;
    }
  };

  const scheduleCloseRemarks = () => {
    cancelCloseRemarks();
    remarksCloseTimerRef.current = setTimeout(() => {
      setHoveredRemarks(null);
    }, 150);
  };

  const handleCopyContact = async (e: React.MouseEvent, value: string, key: string, label: string) => {
    e.stopPropagation();
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = value;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    }
    setCopiedField(key);
    toast.success(`${label} copied`);
    setTimeout(() => {
      setCopiedField((prev) => (prev === key ? null : prev));
    }, 1500);
  };

  // Fetch Users for Bulk Assignment
  useEffect(() => {
    api.get('/leads/filter-agents')
      .then((res) => {
        if (res.data?.success && Array.isArray(res.data?.data)) {
          setFilterAgents(res.data.data);
        }
      })
      .catch(() => {});
    api.get('/users/assignable')
      .catch(() => api.get('/users?limit=100&isActive=true'))
      .then((res) => {
        if (res.data?.success && Array.isArray(res.data?.data)) {
          setUsersList(res.data.data);
        }
      })
      .catch(() => {});
    api
      .get('/leads/sources')
      .then((res) => {
        if (res.data?.success && Array.isArray(res.data?.data)) {
          setSourcesList(res.data.data);
        }
      })
      .catch(() => {});
    fetchLeadStatuses().then((list) => setLeadStatusOptions(list));
  }, []);

  const handleDatePresetChange = (preset: string) => {
    setDatePreset(preset);
    const nowIst = new Date(Date.now() + 5.5 * 3600 * 1000);
    const fmt = (d: Date) => d.toISOString().slice(0, 10);
    if (preset === 'today') {
      const t = fmt(nowIst);
      setDateFrom(t);
      setDateTo(t);
    } else if (preset === 'yesterday') {
      const y = new Date(nowIst.getTime() - 86400000);
      const ys = fmt(y);
      setDateFrom(ys);
      setDateTo(ys);
    } else if (preset === 'this_week') {
      const day = nowIst.getUTCDay(); // 0=Sun..6=Sat
      const diffToMon = day === 0 ? 6 : day - 1;
      const mon = new Date(nowIst.getTime() - diffToMon * 86400000);
      setDateFrom(fmt(mon));
      setDateTo(fmt(nowIst));
    } else if (preset === 'last_month') {
      const y = nowIst.getUTCFullYear();
      const m = nowIst.getUTCMonth();
      const prevEnd = new Date(Date.UTC(y, m, 0));
      const prevStart = new Date(Date.UTC(prevEnd.getUTCFullYear(), prevEnd.getUTCMonth(), 1));
      setDateFrom(fmt(prevStart));
      setDateTo(fmt(prevEnd));
    } else {
      setDateFrom('');
      setDateTo('');
    }
    setPagination((prev) => ({ ...prev, page: 1 }));
  };

  const fetchLeads = useCallback(async (opts?: { silent?: boolean }) => {
    if (!opts?.silent) {
      setIsLoading(true);
    }
    try {
      const res = await leadService.getLeads({
        page: pagination.page,
        limit: pagination.limit,
        search: searchQuery || undefined,
        status: statusFilter !== 'all' ? statusFilter : undefined,
        priority: priorityFilter !== 'all' ? priorityFilter : undefined,
        assignedTo: assignedToFilter !== 'all' ? assignedToFilter : undefined,
        source: sourceFilter !== 'all' ? sourceFilter : undefined,
        dateFrom: dateFrom || undefined,
        dateTo: dateTo || undefined,
        dateType: dateFrom || dateTo ? dateType : undefined,
      });

      if (res.data.success && res.data.data) {
        setLeads(res.data.data);
        if (res.data.pagination) {
          setPagination((prev) => {
            const next = res.data.pagination!;
            const safeTotalPages = Math.max(1, next.totalPages || 1);
            const targetPage = opts?.silent ? Math.max(1, Math.min(prev.page, safeTotalPages)) : next.page;
            return { ...next, page: targetPage };
          });
        }
      }
    } catch {
      toast.error('Failed to load leads list');
    } finally {
      if (!opts?.silent) {
        setIsLoading(false);
      }
    }
  }, [pagination.page, pagination.limit, searchQuery, statusFilter, priorityFilter, assignedToFilter, sourceFilter, dateFrom, dateTo, dateType]);

  useEffect(() => {
    fetchLeads();
  }, [fetchLeads]);

  // Save & restore exact scroll position inside the Leads Hub table container
  useEffect(() => {
    const el = tableWrapperRef.current;
    if (!el) return;
    const handleScroll = () => {
      try {
        sessionStorage.setItem(`leads_hub_scroll_p${pagination.page}`, String(el.scrollTop));
      } catch {
        // ignore storage errors
      }
    };
    el.addEventListener('scroll', handleScroll, { passive: true });
    return () => el.removeEventListener('scroll', handleScroll);
  }, [pagination.page, activeTab]);

  useEffect(() => {
    if (!isLoading && pendingScrollRestoreRef.current !== null && tableWrapperRef.current) {
      const targetScroll = pendingScrollRestoreRef.current;
      pendingScrollRestoreRef.current = null;
      requestAnimationFrame(() => {
        if (tableWrapperRef.current) {
          tableWrapperRef.current.scrollTop = targetScroll;
        }
      });
    }
  }, [isLoading, leads]);

  // Fetch Batches
  const fetchBatches = useCallback(async () => {
    setIsLoadingBatches(true);
    try {
      const params: any = {};
      if (batchEmployeeFilter !== 'all') {
        params.assignedTo = batchEmployeeFilter;
      }
      const res = await api.get('/leads/batches', { params });
      if (res.data?.success && Array.isArray(res.data?.data)) {
        setBatches(res.data.data);
      }
    } catch {
      // ignore
    } finally {
      setIsLoadingBatches(false);
    }
  }, [batchEmployeeFilter]);

  // Fetch Leads for a specific batch using full Lead Hub pagination & filters
  const fetchBatchLeads = useCallback(
    async (batch: any, opts?: { silent?: boolean }) => {
      if (!batch) return;
      if (!opts?.silent) {
        setIsLoadingBatchLeads(true);
      }
      try {
        const res = await leadService.getLeads({
          page: batchPagination.page,
          limit: batchPagination.limit,
          batchName: batch.batch_name,
          assignedTo: batch.assigned_to ? batch.assigned_to : 'unassigned',
          search: batchLeadSearch || undefined,
          status: batchLeadStatusFilter !== 'all' ? batchLeadStatusFilter : undefined,
          dateFrom: batchDateFrom || undefined,
          dateTo: batchDateTo || undefined,
          dateType: batchDateFrom || batchDateTo ? batchDateType : undefined,
        });
        if (res.data?.success && Array.isArray(res.data?.data)) {
          setBatchLeads(res.data.data);
          if (res.data.pagination) {
            setBatchPagination((prev) => {
              const next = res.data.pagination!;
              const safeTotalPages = Math.max(1, next.totalPages || 1);
              const targetPage = opts?.silent ? Math.max(1, Math.min(prev.page, safeTotalPages)) : next.page;
              return { ...next, page: targetPage };
            });
          }
        }
      } catch {
        toast.error('Failed to load batch leads');
      } finally {
        if (!opts?.silent) {
          setIsLoadingBatchLeads(false);
        }
      }
    },
    [
      batchPagination.page,
      batchPagination.limit,
      batchLeadSearch,
      batchLeadStatusFilter,
      batchDateFrom,
      batchDateTo,
      batchDateType,
    ]
  );

  useEffect(() => {
    fetchBatches();
  }, [fetchBatches]);

  useEffect(() => {
    if (selectedBatch) {
      fetchBatchLeads(selectedBatch);
    }
  }, [selectedBatch?.batch_name, selectedBatch?.assigned_to, fetchBatchLeads]);

  // Keep selectedBatch live-synced when batches summary refreshes
  useEffect(() => {
    setSelectedBatch((prev: any) => {
      if (!prev) return null;
      const fresh = batches.find(
        (b) =>
          b.batch_name === prev.batch_name &&
          (b.assigned_to || null) === (prev.assigned_to || null)
      );
      return fresh || prev;
    });
  }, [batches]);

  const openBatchDrillDown = (batch: any) => {
    setBatchLeadSearchInput('');
    setBatchLeadSearch('');
    setBatchLeadStatusFilter('all');
    setBatchDateType('last_remarks');
    setBatchDatePreset('all');
    setBatchDateFrom('');
    setBatchDateTo('');
    setBatchSelectedIds([]);
    setBatchIsAllFilteredSelected(false);
    setBatchPagination({ page: 1, limit: 10, total: Number(batch.total_leads) || 0, totalPages: 1 });
    setSelectedBatch(batch);
  };

  const openFollowUpModal = (lead: any) => {
    setQuickFollowUpLead(lead);
    const fullName = `${lead.first_name || lead.firstName || ''} ${lead.last_name || lead.lastName || ''}`.trim() || 'Lead';
    setFollowUpTitle(`Follow-up Callback: ${fullName}`);
    setFollowUpType('Callback');
    setFollowUpPriority('Medium');
    setFollowUpNotes(lead.notes || '');
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    tomorrow.setHours(10, 0, 0, 0);
    setFollowUpDate(tomorrow.toISOString().slice(0, 16));
  };

  const handleScheduleFollowUp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickFollowUpLead || !followUpDate) {
      toast.error('Please specify scheduled date and time');
      return;
    }
    setIsSchedulingFollowUp(true);
    try {
      const payload: any = {
        title: followUpTitle || `Callback with ${quickFollowUpLead.first_name || 'Lead'}`,
        type: followUpType || 'Callback',
        priority: followUpPriority || 'Medium',
        scheduledAt: new Date(followUpDate).toISOString(),
        leadId: quickFollowUpLead.id,
        description: followUpNotes || undefined,
        assignedTo: quickFollowUpLead.assigned_to || undefined,
      };
      const res = await api.post('/follow-ups', payload);
      if (res.data?.success) {
        toast.success('Follow-up scheduled successfully');
        setQuickFollowUpLead(null);
        setFollowUpTitle('');
        setFollowUpDate('');
        setFollowUpNotes('');
      }
    } catch (err: any) {
      toast.error(err.response?.data?.message || 'Failed to schedule follow-up');
    } finally {
      setIsSchedulingFollowUp(false);
    }
  };

  const isBatchDrillDown = activeTab === 'batches' && Boolean(selectedBatch);
  const activeBulkIds = isBatchDrillDown ? batchSelectedIds : selectedIds;

  const refreshActiveLeadViews = useCallback(() => {
    fetchLeads({ silent: true });
    fetchBatches();
    if (selectedBatch) {
      fetchBatchLeads(selectedBatch, { silent: true });
    }
  }, [fetchLeads, fetchBatches, selectedBatch, fetchBatchLeads]);

  // Handle Bulk Operations
  const handleBulkAssign = async () => {
    if (!targetAgentId) {
      toast.error('Please select an agent to assign');
      return;
    }
    try {
      const res = await api.post('/bulk/action', {
        module: 'leads',
        action: 'assign',
        ids: activeBulkIds,
        payload: { assignedTo: targetAgentId },
      });
      toast.success(res.data?.message || `Successfully assigned ${activeBulkIds.length} leads.`);
      setIsBulkAssignOpen(false);
      if (isBatchDrillDown) setBatchSelectedIds([]);
      else setSelectedIds([]);
      refreshActiveLeadViews();
    } catch (err: any) {
      toast.error(err.response?.data?.message || 'Failed to bulk assign leads');
    }
  };

  const handleBulkStatus = async () => {
    try {
      const res = await api.post('/bulk/action', {
        module: 'leads',
        action: 'status',
        ids: activeBulkIds,
        payload: { status: targetStatus },
      });
      toast.success(res.data?.message || `Status updated for ${activeBulkIds.length} leads.`);
      setIsBulkStatusOpen(false);
      if (isBatchDrillDown) setBatchSelectedIds([]);
      else setSelectedIds([]);
      refreshActiveLeadViews();
    } catch (err: any) {
      toast.error(err.response?.data?.message || 'Failed to update lead status');
    }
  };

  const handleBulkDelete = async () => {
    try {
      const res = await api.post('/bulk/action', {
        module: 'leads',
        action: 'delete',
        ids: activeBulkIds,
      });
      toast.success(res.data?.message || `Successfully deleted ${activeBulkIds.length} leads.`);
      setIsBulkDeleteOpen(false);
      if (isBatchDrillDown) setBatchSelectedIds([]);
      else setSelectedIds([]);
      refreshActiveLeadViews();
    } catch (err: any) {
      toast.error(err.response?.data?.message || 'Failed to delete leads');
    }
  };

  const handleSelectAllFiltered = () => {
    if (isAllFilteredSelected) {
      setSelectedIds([]);
      setIsAllFilteredSelected(false);
    } else {
      setSelectedIds(leads.map((l) => l.id));
      setIsAllFilteredSelected(true);
      toast.info(`Selected all ${pagination.total} records matching current filter.`);
    }
  };

  const handleSelectAllBatchFiltered = () => {
    if (batchIsAllFilteredSelected) {
      setBatchSelectedIds([]);
      setBatchIsAllFilteredSelected(false);
    } else {
      setBatchSelectedIds(batchLeads.map((l) => l.id));
      setBatchIsAllFilteredSelected(true);
      toast.info(`Selected ${batchLeads.length} records on this page.`);
    }
  };

  const handleDelete = async () => {
    if (!deleteId) return;
    try {
      await leadService.deleteLead(deleteId);
      toast.success('Lead deleted successfully');
      setDeleteId(null);
      refreshActiveLeadViews();
    } catch {
      toast.error('Failed to delete lead');
    }
  };

  const handleInitiateCall = async () => {
    if (!callingLead) return;
    setIsCalling(true);
    try {
      const res = await api.post('/calls/click-to-call', {
        customerPhone: callingLead.phone,
        did: didNumber || undefined,
        leadId: callingLead.id,
      });
      if (res.data.success) {
        toast.success('Click-to-call initiated via IVR Solutions', {
          description: `Dialing customer ${callingLead.phone}`,
        });
        setCallingLead(null);
      }
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to initiate call');
    } finally {
      setIsCalling(false);
    }
  };

  const handleConvertLead = async () => {
    if (!convertingLead) return;
    setIsConverting(true);
    try {
      const res = await leadService.convertToCustomer(convertingLead.id);
      if (res.data.success) {
        toast.success('Lead successfully converted to Customer 360');
        setConvertingLead(null);
        refreshActiveLeadViews();
      }
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to convert lead');
    } finally {
      setIsConverting(false);
    }
  };

  const columns: ColumnDef<Lead>[] = [
    {
      key: 'name',
      header: 'Lead Name & Company',
      sortable: true,
      cell: (lead: Lead) => {
        const anyLead = lead as any;
        const fullName = `${anyLead.first_name || lead.firstName || ''} ${anyLead.last_name || lead.lastName || ''}`.trim() || 'Unnamed Lead';
        const batchName = anyLead.batch_name;
        return (
          <div className="flex flex-col">
            <div className="flex items-center gap-1.5">
              <Link
                href={`/contact-360?id=${lead.id}`}
                className="font-medium text-foreground hover:text-primary hover:underline whitespace-nowrap truncate max-w-[155px]"
                title={fullName}
              >
                {fullName}
              </Link>
              {batchName && (
                <div className="relative group inline-flex items-center cursor-pointer">
                  <span
                    className="inline-flex items-center justify-center h-4 w-4 rounded-full bg-amber-100 text-amber-700 dark:bg-amber-950/80 dark:text-amber-400 hover:bg-amber-200 dark:hover:bg-amber-900/60 transition-colors shadow-xs"
                    title={`Batch: ${batchName}`}
                  >
                    <Info className="h-2.5 w-2.5 text-amber-600 dark:text-amber-400" />
                  </span>
                  <div className="pointer-events-none absolute bottom-full left-1/2 -translate-x-1/2 mb-1.5 hidden group-hover:flex flex-col items-center z-50">
                    <div className="rounded-md bg-slate-900 text-white text-[11px] font-sans px-2.5 py-1 shadow-lg whitespace-nowrap font-medium">
                      Batch: {batchName}
                    </div>
                    <div className="w-1.5 h-1.5 bg-slate-900 rotate-45 -mt-0.5" />
                  </div>
                </div>
              )}
            </div>
            <span
              className="text-xs text-muted-foreground mt-0.5 whitespace-nowrap truncate max-w-[155px]"
              title={lead.company || anyLead.company || undefined}
            >
              {lead.company || anyLead.company || 'Individual Prospect'}
            </span>
          </div>
        );
      },
    },
    {
      key: 'phone',
      header: 'Contact Info',
      cell: (lead: Lead) => {
        const phoneVal = lead.phone || (lead as any).phone || '';
        const emailVal = lead.email || (lead as any).email || '';
        const phoneKey = `phone-${lead.id}`;
        const emailKey = `email-${lead.id}`;
        return (
          <div className="flex flex-col gap-1 text-xs">
            <div className="flex items-center gap-1 whitespace-nowrap">
              <span className="font-mono text-foreground">{phoneVal || '-'}</span>
              {phoneVal && (
                <button
                  type="button"
                  onClick={(e) => handleCopyContact(e, phoneVal, phoneKey, 'Phone')}
                  title="Copy phone number"
                  className="p-0.5 rounded hover:bg-muted text-muted-foreground hover:text-foreground transition-colors"
                >
                  {copiedField === phoneKey ? (
                    <Check className="h-3 w-3 text-emerald-600" />
                  ) : (
                    <Copy className="h-3 w-3" />
                  )}
                </button>
              )}
            </div>
            <div className="flex items-center gap-1.5">
              <span
                className="text-muted-foreground truncate max-w-[115px] inline-block"
                title={emailVal || undefined}
              >
                {emailVal || '-'}
              </span>
              {emailVal && (
                <button
                  type="button"
                  onClick={(e) => handleCopyContact(e, emailVal, emailKey, 'Email')}
                  title="Copy email address"
                  className="p-0.5 rounded hover:bg-muted text-muted-foreground hover:text-foreground transition-colors shrink-0"
                >
                  {copiedField === emailKey ? (
                    <Check className="h-3 w-3 text-emerald-600" />
                  ) : (
                    <Copy className="h-3 w-3" />
                  )}
                </button>
              )}
            </div>
          </div>
        );
      },
    },
    {
      key: 'source',
      header: 'Source',
      cell: (lead: Lead) => (
        <span
          className="text-xs font-medium text-muted-foreground whitespace-nowrap truncate max-w-[90px] inline-block"
          title={(lead as any).source_name || lead.source?.name || undefined}
        >
          {(lead as any).source_name || lead.source?.name || '-'}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      sortable: true,
      cell: (lead: Lead) => <StatusBadge status={lead.status} />,
    },
    {
      key: 'priority',
      header: 'Priority',
      sortable: true,
      cell: (lead: Lead) => <PriorityBadge priority={lead.priority} />,
    },
    {
      key: 'assignedTo',
      header: 'Assigned Agent',
      cell: (lead: Lead) => {
        const agentName = (lead as any).assigned_to_name || lead.assignedToUser?.fullName || (typeof lead.assignedTo === 'string' && lead.assignedTo.length < 25 ? lead.assignedTo : null);
        return (
          <span
            className="text-xs text-muted-foreground whitespace-nowrap truncate max-w-[95px] inline-block"
            title={agentName || undefined}
          >
            {agentName || 'Unassigned'}
          </span>
        );
      },
    },
    {
      key: 'remarks',
      header: 'Remarks',
      cell: (lead: Lead) => {
        const timeline: Array<{ description: string; performed_by_name?: string; created_at?: string }> =
          Array.isArray((lead as any).remark_timeline) && (lead as any).remark_timeline.length > 0
            ? (lead as any).remark_timeline
            : String((lead as any).notes || '')
                .split(/\r?\n/)
                .map((s) => s.trim())
                .filter(Boolean)
                .map((text) => ({
                  description: text,
                  performed_by_name: (lead as any).created_by_name || (lead as any).assigned_to_name || 'System',
                  created_at: (lead as any).updated_at || (lead as any).created_at,
                }));

        if (timeline.length === 0) {
          return <span className="text-xs text-muted-foreground/60">-</span>;
        }
        const latestRemark = timeline[timeline.length - 1];
        return (
          <div
            className="max-w-[130px] cursor-default"
            onMouseEnter={(e) => {
              cancelCloseRemarks();
              const rect = e.currentTarget.getBoundingClientRect();
              const spaceBelow = window.innerHeight - rect.bottom;
              const placeAbove = spaceBelow < 280 && rect.top > 280;
              const left = Math.min(Math.max(12, rect.left), window.innerWidth - 380);
              setHoveredRemarks({
                remarks: timeline,
                top: placeAbove ? rect.top - 4 : rect.bottom + 4,
                left,
                placeAbove,
              });
            }}
            onMouseLeave={scheduleCloseRemarks}
          >
            <div className="flex items-center gap-1.5 text-xs text-foreground">
              <span className="truncate">{latestRemark.description}</span>
              {timeline.length > 1 && (
                <span className="shrink-0 px-1.5 py-0.5 rounded-full bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300 border border-indigo-200/70 dark:border-indigo-800/60 text-[10px] font-semibold">
                  +{timeline.length - 1}
                </span>
              )}
            </div>
          </div>
        );
      },
    },
    {
      key: 'lastRemarks',
      header: 'Last Remarks',
      cell: (lead: Lead) => {
        const raw = (lead as any).last_activity_at || (lead as any).updated_at || (lead as any).created_at;
        if (!raw) return <span className="text-xs text-muted-foreground/60">-</span>;
        const d = new Date(raw);
        if (isNaN(d.getTime())) return <span className="text-xs text-muted-foreground/60">-</span>;
        const dateStr = new Intl.DateTimeFormat('en-GB', {
          timeZone: 'Asia/Kolkata',
          day: '2-digit',
          month: '2-digit',
          year: '2-digit',
        }).format(d);
        const timeStr = new Intl.DateTimeFormat('en-IN', {
          timeZone: 'Asia/Kolkata',
          hour: '2-digit',
          minute: '2-digit',
          hour12: true,
        }).format(d);
        return (
          <div className="flex flex-col text-xs leading-tight whitespace-nowrap">
            <span className="text-rose-700 dark:text-rose-300 font-medium">{dateStr}</span>
            <span className="text-[11px] text-teal-600 dark:text-teal-300 font-mono mt-0.5">{timeStr}</span>
          </div>
        );
      },
    },
    ...(isAdminOrSuperAdmin
      ? [
          {
            key: 'createdAt',
            header: 'Created Date',
            sortable: true,
            cell: (lead: Lead) => {
              const anyLead = lead as any;
              const rawDate = anyLead.created_at || lead.createdAt;
              if (!rawDate) return <span className="text-xs text-muted-foreground/60">-</span>;
              const d = new Date(rawDate);
              if (isNaN(d.getTime())) return <span className="text-xs text-muted-foreground/60">-</span>;

              const dateStr = new Intl.DateTimeFormat('en-GB', {
                timeZone: 'Asia/Kolkata',
                day: '2-digit',
                month: '2-digit',
                year: '2-digit',
              }).format(d);

              const timeStr = new Intl.DateTimeFormat('en-IN', {
                timeZone: 'Asia/Kolkata',
                hour: '2-digit',
                minute: '2-digit',
                hour12: true,
              }).format(d);

              return (
                <div className="flex flex-col text-xs leading-tight whitespace-nowrap">
                  <span className="text-sky-700 dark:text-sky-300 font-medium">{dateStr}</span>
                  <span className="text-[11px] text-violet-600 dark:text-violet-300 font-mono mt-0.5">{timeStr}</span>
                </div>
              );
            },
          },
        ]
      : []),
    {
      key: 'actions',
      header: 'Actions',
      cell: (lead: Lead) => (
        <div className="flex items-center gap-1">
          <Button
            size="icon"
            variant="ghost"
            className="h-8 w-8 text-indigo-600 hover:bg-indigo-50 hover:text-indigo-700"
            onClick={() => setQuickManageLead(lead)}
            title="Quick Manage, Remarks & Status"
          >
            <SlidersHorizontal className="h-4 w-4" />
          </Button>

          <Button
            size="icon"
            variant="ghost"
            className="h-8 w-8 text-emerald-600 hover:bg-emerald-50 hover:text-emerald-700"
            onClick={() => setCallingLead(lead)}
            title="Click-to-Call Customer"
          >
            <Phone className="h-4 w-4" />
          </Button>

          <Link href={`/contact-360?id=${lead.id}`}>
            <Button size="icon" variant="ghost" className="h-8 w-8 text-muted-foreground hover:text-foreground" title="View Client 360° Profile">
              <Eye className="h-4 w-4" />
            </Button>
          </Link>

          {lead.status !== 'Converted' && (
            <Button
              size="icon"
              variant="ghost"
              className="h-8 w-8 text-purple-600 hover:bg-purple-50 hover:text-purple-700"
              onClick={() => setConvertingLead(lead)}
              title="Convert to Customer"
            >
              <UserCheck className="h-4 w-4" />
            </Button>
          )}

          {isSuperAdmin && (
            <Button
              size="icon"
              variant="ghost"
              className="h-8 w-8 text-destructive/70 hover:bg-destructive/10 hover:text-destructive"
              onClick={() => setDeleteId(lead.id)}
              title="Delete Lead (Admin Only)"
            >
              <Trash2 className="h-4 w-4" />
            </Button>
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-4">
      <PageHeader
        title="Leads Hub"
        subtitle="Manage leads, pipeline stages, and conversions"
        breadcrumbs={[
          { label: 'Sales', href: '/leads' },
          { label: 'Leads Hub' },
        ]}
        actions={
          <div className="flex items-center gap-2">
            <Link href="/leads/analytics">
              <Button
                variant="outline"
                size="sm"
                className="h-9 gap-1.5 text-xs border-indigo-600/30 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-50 dark:hover:bg-indigo-950/30"
              >
                <BarChart3 className="h-3.5 w-3.5" />
                Leads Analytics
              </Button>
            </Link>

            <Button
              variant="outline"
              size="sm"
              onClick={() => setIsImportModalOpen(true)}
              className="h-9 gap-1.5 text-xs border-emerald-600/30 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/20"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" /> Import Excel
            </Button>

            <ExcelExportButton
              module="leads"
              selectedIds={selectedIds}
              label="Export Excel"
            />

            <Button
              size="sm"
              onClick={() => handleTabChange('add')}
              className="h-9 gap-1.5 text-xs font-semibold bg-primary hover:bg-primary/90 text-primary-foreground"
            >
              <Plus className="h-3.5 w-3.5" /> Add Lead
            </Button>
          </div>
        }
      />

      {/* Unified Tabbed Navigation Hub */}
      <div className="flex items-center gap-2 border-b border-border pb-1 overflow-x-auto no-scrollbar">
        {/* Tab 1: All Leads */}
        <button
          onClick={() => handleTabChange('all')}
          className={`flex items-center gap-2 px-3.5 py-2 text-xs font-semibold rounded-lg transition-all ${
            activeTab === 'all'
              ? 'bg-primary text-primary-foreground shadow-sm'
              : 'text-muted-foreground hover:text-foreground hover:bg-muted/60'
          }`}
        >
          <Users className="h-3.5 w-3.5" />
          All Leads
          <span className="ml-1 px-1.5 py-0.5 rounded-full text-[10px] bg-white/20">
            {pagination.total}
          </span>
        </button>

        {/* Tab 2: Lead Batches */}
        <button
          onClick={() => handleTabChange('batches')}
          className={`flex items-center gap-2 px-3.5 py-2 text-xs font-semibold rounded-lg transition-all ${
            activeTab === 'batches'
              ? 'bg-primary text-primary-foreground shadow-sm'
              : 'text-muted-foreground hover:text-foreground hover:bg-muted/60'
          }`}
        >
          <Layers className="h-3.5 w-3.5" />
          Lead Batches
          <span className="ml-1 px-1.5 py-0.5 rounded-full text-[10px] bg-white/20">
            {batches.length}
          </span>
        </button>

        {/* Tab 3: Lead Assignment */}
        <button
          onClick={() => handleTabChange('assignment')}
          className={`flex items-center gap-2 px-3.5 py-2 text-xs font-semibold rounded-lg transition-all ${
            activeTab === 'assignment'
              ? 'bg-primary text-primary-foreground shadow-sm'
              : 'text-muted-foreground hover:text-foreground hover:bg-muted/60'
          }`}
        >
          <UserPlus className="h-3.5 w-3.5" />
          Lead Assignment
        </button>

        {/* Tab 4: Lead Sources */}
        <button
          onClick={() => handleTabChange('sources')}
          className={`flex items-center gap-2 px-3.5 py-2 text-xs font-semibold rounded-lg transition-all ${
            activeTab === 'sources'
              ? 'bg-primary text-primary-foreground shadow-sm'
              : 'text-muted-foreground hover:text-foreground hover:bg-muted/60'
          }`}
        >
          <Compass className="h-3.5 w-3.5" />
          Lead Sources
        </button>

        {/* Tab 5: Lead Pipeline */}
        <button
          onClick={() => handleTabChange('pipeline')}
          className={`flex items-center gap-2 px-3.5 py-2 text-xs font-semibold rounded-lg transition-all ${
            activeTab === 'pipeline'
              ? 'bg-primary text-primary-foreground shadow-sm'
              : 'text-muted-foreground hover:text-foreground hover:bg-muted/60'
          }`}
        >
          <Kanban className="h-3.5 w-3.5" />
          Lead Pipeline
        </button>

        {/* Tab 6: Lost Leads */}
        <button
          onClick={() => handleTabChange('lost')}
          className={`flex items-center gap-2 px-3.5 py-2 text-xs font-semibold rounded-lg transition-all ${
            activeTab === 'lost'
              ? 'bg-primary text-primary-foreground shadow-sm'
              : 'text-muted-foreground hover:text-foreground hover:bg-muted/60'
          }`}
        >
          <UserX className="h-3.5 w-3.5" />
          Lost Leads
        </button>
      </div>

      {/* TAB 1: Main Leads Table (All Leads) */}
      {activeTab === 'all' && (
        <DataTable
          columns={columns}
          data={leads}
          pagination={pagination}
          isLoading={isLoading}
          onPageChange={(p) => setPagination((prev) => ({ ...prev, page: p }))}
          onLimitChange={(l) => setPagination((prev) => ({ ...prev, limit: l, page: 1 }))}
          search={{
            value: searchInput,
            onChange: handleSearchInputChange,
            placeholder: 'Search by name, phone, email or company...',
          }}
          tableWrapperRef={tableWrapperRef}
          tableWrapperClassName="min-h-[600px] max-h-[calc(100vh-160px)] overflow-auto"
          selectedIds={selectedIds}
          onSelectChange={setSelectedIds}
          onSelectAllFiltered={handleSelectAllFiltered}
          isAllFilteredSelected={isAllFilteredSelected}
          bulkActions={[
            {
              label: 'Assign Agent',
              icon: <UserPlus className="h-3.5 w-3.5" />,
              onClick: () => setIsBulkAssignOpen(true),
            },
            {
              label: 'Change Status',
              icon: <CheckCircle2 className="h-3.5 w-3.5" />,
              onClick: () => setIsBulkStatusOpen(true),
            },
            ...(isSuperAdmin
              ? [
                  {
                    label: 'Delete Selected',
                    icon: <Trash2 className="h-3.5 w-3.5 text-rose-400" />,
                    variant: 'destructive' as const,
                    onClick: () => setIsBulkDeleteOpen(true),
                  },
                ]
              : []),
          ]}
          filterSlot={
            <div className="flex flex-wrap items-center gap-2">
              <Select
                value={assignedToFilter}
                onValueChange={(val) => {
                  setAssignedToFilter(val);
                  setPagination((prev) => ({ ...prev, page: 1 }));
                }}
              >
                <SelectTrigger className="w-[145px] h-9 text-xs">
                  <SelectValue placeholder="Assigned Agent" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Agents</SelectItem>
                  {filterAgents.map((u) => (
                    <SelectItem key={u.id} value={u.id}>
                      {`${u.first_name || ''} ${u.last_name || ''}`.trim() || u.email}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <Select
                value={dateType}
                onValueChange={(val: 'last_remarks' | 'created_at') => {
                  setDateType(val);
                  setPagination((prev) => ({ ...prev, page: 1 }));
                }}
              >
                <SelectTrigger className="w-[152px] h-9 text-xs">
                  <SelectValue placeholder="Filter By" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="last_remarks">Filter By: Remarks</SelectItem>
                  <SelectItem value="created_at">Filter By: Created Date</SelectItem>
                </SelectContent>
              </Select>

              <Select value={datePreset} onValueChange={handleDatePresetChange}>
                <SelectTrigger className="w-[125px] h-9 text-xs">
                  <SelectValue placeholder="Quick Date" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Dates</SelectItem>
                  <SelectItem value="today">Today</SelectItem>
                  <SelectItem value="yesterday">Yesterday</SelectItem>
                  <SelectItem value="this_week">This Week</SelectItem>
                  <SelectItem value="last_month">Last Month</SelectItem>
                </SelectContent>
              </Select>

              <div className="flex items-center gap-1.5">
                <Input
                  type="date"
                  value={dateFrom}
                  onChange={(e) => {
                    setDateFrom(e.target.value);
                    setDatePreset('all');
                    setPagination((prev) => ({ ...prev, page: 1 }));
                  }}
                  className="h-9 w-[132px] text-xs"
                  aria-label="From date"
                />
                <span className="text-xs text-muted-foreground">-</span>
                <Input
                  type="date"
                  value={dateTo}
                  onChange={(e) => {
                    setDateTo(e.target.value);
                    setDatePreset('all');
                    setPagination((prev) => ({ ...prev, page: 1 }));
                  }}
                  className="h-9 w-[132px] text-xs"
                  aria-label="To date"
                />
              </div>

              <Select
                value={statusFilter}
                onValueChange={(val) => {
                  setStatusFilter(val);
                  setPagination((prev) => ({ ...prev, page: 1 }));
                }}
              >
                <SelectTrigger className="w-[120px] h-9 text-xs">
                  <SelectValue placeholder="Status" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Status</SelectItem>
                  {leadStatusOptions.map((st) => (
                    <SelectItem key={st} value={st}>
                      {st}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              {(assignedToFilter !== 'all' ||
                statusFilter !== 'all' ||
                datePreset !== 'all' ||
                dateType !== 'last_remarks' ||
                dateFrom !== '' ||
                dateTo !== '') && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setAssignedToFilter('all');
                    setStatusFilter('all');
                    setSourceFilter('all');
                    setDatePreset('all');
                    setDateType('last_remarks');
                    setDateFrom('');
                    setDateTo('');
                    setPagination((prev) => ({ ...prev, page: 1 }));
                  }}
                  className="h-9 px-2.5 text-xs bg-rose-50 text-rose-600 border border-rose-200 hover:bg-rose-100 hover:text-rose-700 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800/60 dark:hover:bg-rose-950/70 gap-1"
                  title="Clear all active filters"
                >
                  <X className="h-3.5 w-3.5" />
                  Clear
                </Button>
              )}
            </div>
          }
        />
      )}

      {/* TAB 2: Dedicated Lead Batches & Campaigns View */}
      {activeTab === 'batches' && (
        <div className="space-y-4">
          {!selectedBatch ? (
            (() => {
              const filteredBatches = batches.filter((b) => {
                if (!batchSearch) return true;
                const q = batchSearch.toLowerCase();
                return (
                  (b.batch_name || '').toLowerCase().includes(q) ||
                  (b.assigned_to_name || '').toLowerCase().includes(q)
                );
              });
              const totalBatchLeads = filteredBatches.reduce((sum, b) => sum + (Number(b.total_leads) || 0), 0);
              const totalWorkedLeads = filteredBatches.reduce(
                (sum, b) => sum + Math.min(Number(b.total_leads) || 0, Number(b.worked_count) || 0),
                0
              );
              const totalConvertedLeads = filteredBatches.reduce(
                (sum, b) => sum + (Number(b.converted_count) || 0),
                0
              );
              const overallWorkedPct =
                totalBatchLeads > 0 ? Math.round((totalWorkedLeads / totalBatchLeads) * 100) : 0;

              const getBatchStatusDotClass = (status: string) => {
                const low = status.toLowerCase();
                if (low === 'new') return 'bg-sky-500';
                if (low === 'assigned') return 'bg-blue-500';
                if (low === 'contacted') return 'bg-amber-500';
                if (low === 'interested' || low === 'qualified' || low === 'proposal') return 'bg-indigo-500';
                if (low === 'follow-up' || low === 'follow up') return 'bg-purple-500';
                if (low === 'not connected') return 'bg-slate-400';
                if (low === 'not interested') return 'bg-orange-500';
                if (low.includes('wrong') || low.includes('invalid')) return 'bg-rose-500';
                if (low === 'converted' || low === 'won') return 'bg-emerald-500';
                if (low === 'lost') return 'bg-red-500';
                return 'bg-slate-400';
              };

              const getBatchStatusChipClass = (status: string) => {
                const low = status.toLowerCase();
                if (low === 'new') return 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/50 dark:text-sky-300 dark:border-sky-800/70';
                if (low === 'assigned') return 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/50 dark:text-blue-300 dark:border-blue-800/70';
                if (low === 'contacted') return 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800/70';
                if (low === 'interested' || low === 'qualified' || low === 'proposal') return 'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-950/50 dark:text-indigo-300 dark:border-indigo-800/70';
                if (low === 'follow-up' || low === 'follow up') return 'bg-purple-50 text-purple-700 border-purple-200 dark:bg-purple-950/50 dark:text-purple-300 dark:border-purple-800/70';
                if (low === 'not connected') return 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800/80 dark:text-slate-300 dark:border-slate-700';
                if (low === 'not interested') return 'bg-orange-50 text-orange-700 border-orange-200 dark:bg-orange-950/50 dark:text-orange-300 dark:border-orange-800/70';
                if (low.includes('wrong') || low.includes('invalid')) return 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800/70';
                if (low === 'converted' || low === 'won') return 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800/70';
                if (low === 'lost') return 'bg-red-50 text-red-700 border-red-200 dark:bg-red-950/50 dark:text-red-300 dark:border-red-800/70';
                return 'bg-muted text-foreground border-border';
              };

              return (
                <>
                  {/* Batches Overview KPIs */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                    <div className="relative overflow-hidden rounded-xl border bg-card p-4 shadow-xs">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                          Total Batches
                        </span>
                        <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                          <FolderOpen className="h-4 w-4" />
                        </span>
                      </div>
                      <p className="text-2xl font-bold mt-2 text-foreground tabular-nums">{filteredBatches.length}</p>
                      <p className="text-[11px] text-muted-foreground mt-0.5">Active lead campaigns</p>
                    </div>

                    <div className="relative overflow-hidden rounded-xl border bg-card p-4 shadow-xs">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                          Total Leads in Batches
                        </span>
                        <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-50 text-indigo-600 dark:bg-indigo-950/60 dark:text-indigo-400">
                          <Users className="h-4 w-4" />
                        </span>
                      </div>
                      <p className="text-2xl font-bold mt-2 text-indigo-600 dark:text-indigo-400 tabular-nums">{totalBatchLeads}</p>
                      <p className="text-[11px] text-muted-foreground mt-0.5">Across filtered batches</p>
                    </div>

                    <div className="relative overflow-hidden rounded-xl border bg-card p-4 shadow-xs">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                          Worked Progress
                        </span>
                        <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-amber-50 text-amber-600 dark:bg-amber-950/60 dark:text-amber-400">
                          <CheckCircle2 className="h-4 w-4" />
                        </span>
                      </div>
                      <div className="flex items-baseline gap-2 mt-2">
                        <p className="text-2xl font-bold text-amber-600 dark:text-amber-400 tabular-nums">{totalWorkedLeads}</p>
                        <span className="text-xs font-semibold px-1.5 py-0.5 rounded bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300 tabular-nums">
                          {overallWorkedPct}%
                        </span>
                      </div>
                      <p className="text-[11px] text-muted-foreground mt-0.5">Follow-ups, calls & status updates</p>
                    </div>

                    <div className="relative overflow-hidden rounded-xl border bg-card p-4 shadow-xs">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                          Converted to Customers
                        </span>
                        <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-50 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-400">
                          <UserCheck className="h-4 w-4" />
                        </span>
                      </div>
                      <p className="text-2xl font-bold mt-2 text-emerald-600 dark:text-emerald-400 tabular-nums">{totalConvertedLeads}</p>
                      <p className="text-[11px] text-muted-foreground mt-0.5">
                        {totalBatchLeads > 0 ? Math.round((totalConvertedLeads / totalBatchLeads) * 100) : 0}% conversion rate
                      </p>
                    </div>
                  </div>

                  {/* Filter and Action Bar */}
                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 p-3 rounded-xl border bg-card shadow-xs">
                    <div className="flex flex-wrap items-center gap-2 flex-1">
                      <div className="relative flex-1 min-w-[220px] max-w-sm">
                        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
                        <Input
                          placeholder="Search batch or employee name..."
                          value={batchSearch}
                          onChange={(e) => setBatchSearch(e.target.value)}
                          className="pl-9 h-9 text-xs"
                        />
                      </div>

                      {isAdminOrSuperAdmin && (
                        <Select value={batchEmployeeFilter} onValueChange={setBatchEmployeeFilter}>
                          <SelectTrigger className="w-[190px] h-9 text-xs">
                            <SelectValue placeholder="Filter by Agent" />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="all">All Agents / Employees</SelectItem>
                            {usersList.map((u) => (
                              <SelectItem key={u.id} value={u.id}>
                                {u.first_name} {u.last_name}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      )}
                    </div>

                    <Button
                      size="sm"
                      onClick={() => setIsImportModalOpen(true)}
                      className="h-9 gap-1.5 text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Upload New Lead Batch
                    </Button>
                  </div>

                  {/* Batches Table */}
                  {isLoadingBatches ? (
                    <div className="p-12 text-center text-muted-foreground flex flex-col items-center gap-2 border rounded-xl bg-card">
                      <Loader2 className="h-6 w-6 animate-spin text-primary" />
                      <span className="text-xs">Loading lead batches...</span>
                    </div>
                  ) : filteredBatches.length === 0 ? (
                    <div className="p-12 text-center border rounded-xl bg-card">
                      <p className="text-sm font-semibold text-foreground">No lead batches found</p>
                      <p className="text-xs text-muted-foreground mt-1">
                        Click &quot;Upload New Lead Batch&quot; to import an Excel sheet assigned to an agent.
                      </p>
                    </div>
                  ) : (
                    <div className="rounded-xl border bg-card overflow-hidden shadow-xs">
                      <div className="overflow-x-auto">
                        <table className="w-full text-left text-xs border-collapse">
                          <thead>
                            <tr className="border-b bg-slate-50/90 dark:bg-slate-900/70 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                              <th className="py-3 px-4">Batch / Campaign</th>
                              <th className="py-3 px-3">Assigned Employee</th>
                              <th className="py-3 px-3 text-center">Total Leads</th>
                              <th className="py-3 px-4 min-w-[165px]">Working Progress</th>
                              <th className="py-3 px-4 min-w-[260px]">Status Breakdown</th>
                              <th className="py-3 px-3">Created Date</th>
                              <th className="py-3 px-4 text-right">Action</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-border/70">
                            {filteredBatches.map((b, idx) => {
                              const total = Number(b.total_leads) || 0;
                              const worked = Math.min(total, Number(b.worked_count) || 0);
                              const pct = total > 0 ? Math.round((worked / total) * 100) : 0;
                              const statusCounts: Record<string, number> = b.status_counts || {};

                              const orderedStatuses = Array.from(
                                new Set([...leadStatusOptions, ...Object.keys(statusCounts)])
                              );
                              const activeBreakdown = orderedStatuses
                                .map((st) => ({
                                  status: st,
                                  count:
                                    statusCounts[st] ??
                                    Object.entries(statusCounts).find(
                                      ([k]) => k.toLowerCase() === st.toLowerCase()
                                    )?.[1] ??
                                    0,
                                }))
                                .filter((item) => item.count > 0);

                              const agentName = b.assigned_to_name || 'Unassigned';
                              const agentInitial = agentName.trim().charAt(0).toUpperCase() || 'U';
                              const rawDate = b.last_created_at || b.first_created_at;
                              const parsedDate = rawDate ? new Date(rawDate) : null;
                              const hasValidDate = parsedDate && !isNaN(parsedDate.getTime());
                              const dateStr = hasValidDate
                                ? new Intl.DateTimeFormat('en-GB', {
                                    timeZone: 'Asia/Kolkata',
                                    day: '2-digit',
                                    month: '2-digit',
                                    year: '2-digit',
                                  }).format(parsedDate!)
                                : '-';
                              const timeStr = hasValidDate
                                ? new Intl.DateTimeFormat('en-IN', {
                                    timeZone: 'Asia/Kolkata',
                                    hour: '2-digit',
                                    minute: '2-digit',
                                    hour12: true,
                                  }).format(parsedDate!)
                                : '';

                              const progressFillClass =
                                pct === 100
                                  ? 'bg-emerald-500'
                                  : pct >= 50
                                  ? 'bg-indigo-600'
                                  : pct > 0
                                  ? 'bg-amber-500'
                                  : 'bg-slate-300 dark:bg-slate-700';

                              return (
                                <tr key={`${b.batch_name}-${b.assigned_to || idx}`} className="hover:bg-muted/35 transition-colors">
                                  <td className="py-3 px-4">
                                    <div className="flex items-center gap-2.5">
                                      <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-50 text-indigo-600 border border-indigo-200/70 dark:bg-indigo-950/60 dark:text-indigo-400 dark:border-indigo-800/60 shrink-0">
                                        <FolderOpen className="h-4 w-4" />
                                      </span>
                                      <div className="flex flex-col min-w-0">
                                        <span className="font-semibold text-foreground text-xs truncate max-w-[180px]" title={b.batch_name}>
                                          {b.batch_name}
                                        </span>
                                        <span className="text-[10.5px] text-muted-foreground">
                                          {worked === total && total > 0 ? 'Completed' : worked > 0 ? 'In Progress' : 'Pending Start'}
                                        </span>
                                      </div>
                                    </div>
                                  </td>
                                  <td className="py-3 px-3">
                                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium bg-slate-100 text-slate-800 border border-slate-200/80 dark:bg-slate-800 dark:text-slate-200 dark:border-slate-700 whitespace-nowrap">
                                      <span className="flex h-4 w-4 items-center justify-center rounded-full bg-indigo-600 text-white text-[9px] font-bold">
                                        {agentInitial}
                                      </span>
                                      {agentName}
                                    </span>
                                  </td>
                                  <td className="py-3 px-3 text-center">
                                    <span className="inline-flex items-center justify-center min-w-[32px] px-2 py-0.5 rounded-md bg-primary/10 text-primary font-bold font-mono tabular-nums">
                                      {total}
                                    </span>
                                  </td>
                                  <td className="py-3 px-4 min-w-[165px]">
                                    <div className="flex items-center justify-between text-[11px] mb-1.5">
                                      <span className="font-semibold text-foreground tabular-nums">{pct}% worked</span>
                                      <span className="font-mono text-muted-foreground tabular-nums">{worked}/{total}</span>
                                    </div>
                                    <div className="h-2 w-full bg-muted rounded-full overflow-hidden">
                                      <div
                                        className={`h-full rounded-full transition-all ${progressFillClass}`}
                                        style={{ width: `${pct}%` }}
                                      />
                                    </div>
                                  </td>
                                  <td className="py-3 px-4">
                                    {activeBreakdown.length === 0 ? (
                                      <span className="text-muted-foreground text-[11px]">—</span>
                                    ) : (
                                      <div className="flex flex-wrap items-center gap-1.5">
                                        {activeBreakdown.map(({ status, count }) => (
                                          <span
                                            key={status}
                                            className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md border text-[11px] font-medium whitespace-nowrap ${getBatchStatusChipClass(
                                              status
                                            )}`}
                                          >
                                            <span className={`h-1.5 w-1.5 rounded-full ${getBatchStatusDotClass(status)}`} />
                                            <span>{status}:</span>
                                            <strong className="font-mono tabular-nums">{count}</strong>
                                          </span>
                                        ))}
                                      </div>
                                    )}
                                  </td>
                                  <td className="py-3 px-3 whitespace-nowrap">
                                    <div className="flex flex-col text-xs leading-tight">
                                      <span className="text-sky-700 dark:text-sky-300 font-medium">{dateStr}</span>
                                      {timeStr && (
                                        <span className="text-[11px] text-teal-600 dark:text-teal-300 font-mono mt-0.5">
                                          {timeStr}
                                        </span>
                                      )}
                                    </div>
                                  </td>
                                  <td className="py-3 px-4 text-right">
                                    <Button
                                      size="sm"
                                      onClick={() => openBatchDrillDown(b)}
                                      className="h-8 gap-1.5 text-xs bg-indigo-600 hover:bg-indigo-700 text-white font-semibold whitespace-nowrap shadow-xs"
                                    >
                                      <FolderOpen className="h-3.5 w-3.5" />
                                      View Leads ({total})
                                    </Button>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}
                </>
              );
            })()
          ) : (
            (() => {
              const statusCounts: Record<string, number> = selectedBatch.status_counts || {};
              const totalInBatch = Number(selectedBatch.total_leads) || 0;
              const workedInBatch = Math.min(totalInBatch, Number(selectedBatch.worked_count) || 0);
              const workedPct = totalInBatch > 0 ? Math.round((workedInBatch / totalInBatch) * 100) : 0;
              const allStatuses = Array.from(
                new Set([...leadStatusOptions, ...Object.keys(statusCounts)])
              );

              const getStatusCardTheme = (status: string) => {
                const low = status.toLowerCase();
                if (low === 'new') return { dot: 'bg-sky-500', border: 'border-l-sky-500', text: 'text-sky-600 dark:text-sky-400', activeBg: 'bg-sky-50/80 dark:bg-sky-950/40 ring-sky-400/50 border-sky-300 dark:border-sky-800' };
                if (low === 'assigned') return { dot: 'bg-blue-500', border: 'border-l-blue-500', text: 'text-blue-600 dark:text-blue-400', activeBg: 'bg-blue-50/80 dark:bg-blue-950/40 ring-blue-400/50 border-blue-300 dark:border-blue-800' };
                if (low === 'contacted') return { dot: 'bg-amber-500', border: 'border-l-amber-500', text: 'text-amber-600 dark:text-amber-400', activeBg: 'bg-amber-50/80 dark:bg-amber-950/40 ring-amber-400/50 border-amber-300 dark:border-amber-800' };
                if (low === 'interested' || low === 'qualified' || low === 'proposal') return { dot: 'bg-indigo-500', border: 'border-l-indigo-500', text: 'text-indigo-600 dark:text-indigo-400', activeBg: 'bg-indigo-50/80 dark:bg-indigo-950/40 ring-indigo-400/50 border-indigo-300 dark:border-indigo-800' };
                if (low === 'follow-up' || low === 'follow up') return { dot: 'bg-purple-500', border: 'border-l-purple-500', text: 'text-purple-600 dark:text-purple-400', activeBg: 'bg-purple-50/80 dark:bg-purple-950/40 ring-purple-400/50 border-purple-300 dark:border-purple-800' };
                if (low === 'not connected') return { dot: 'bg-slate-400', border: 'border-l-slate-400', text: 'text-slate-600 dark:text-slate-300', activeBg: 'bg-slate-100 dark:bg-slate-800/70 ring-slate-400/50 border-slate-300 dark:border-slate-700' };
                if (low === 'not interested') return { dot: 'bg-orange-500', border: 'border-l-orange-500', text: 'text-orange-600 dark:text-orange-400', activeBg: 'bg-orange-50/80 dark:bg-orange-950/40 ring-orange-400/50 border-orange-300 dark:border-orange-800' };
                if (low.includes('wrong') || low.includes('invalid')) return { dot: 'bg-rose-500', border: 'border-l-rose-500', text: 'text-rose-600 dark:text-rose-400', activeBg: 'bg-rose-50/80 dark:bg-rose-950/40 ring-rose-400/50 border-rose-300 dark:border-rose-800' };
                if (low === 'converted' || low === 'won') return { dot: 'bg-emerald-500', border: 'border-l-emerald-500', text: 'text-emerald-600 dark:text-emerald-400', activeBg: 'bg-emerald-50/80 dark:bg-emerald-950/40 ring-emerald-400/50 border-emerald-300 dark:border-emerald-800' };
                if (low === 'lost') return { dot: 'bg-red-500', border: 'border-l-red-500', text: 'text-red-600 dark:text-red-400', activeBg: 'bg-red-50/80 dark:bg-red-950/40 ring-red-400/50 border-red-300 dark:border-red-800' };
                return { dot: 'bg-slate-400', border: 'border-l-slate-400', text: 'text-foreground', activeBg: 'bg-muted ring-border' };
              };

              return (
                <>
                  {/* Selected Batch Drill-Down Header */}
                  <div className="rounded-xl border bg-card p-4 shadow-xs">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5">
                        <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-indigo-50 text-indigo-600 border border-indigo-200/70 dark:bg-indigo-950/60 dark:text-indigo-400 dark:border-indigo-800/60 shrink-0">
                          <FolderOpen className="h-4.5 w-4.5" />
                        </span>
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="font-bold text-sm sm:text-base text-foreground">
                              {selectedBatch.batch_name}
                            </h3>
                            <span className="text-[11px] font-mono px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200/80 dark:bg-indigo-950/60 dark:text-indigo-300 dark:border-indigo-800/60 font-semibold">
                              {totalInBatch} Total
                            </span>
                          </div>
                          <p className="text-xs text-muted-foreground mt-0.5">
                            Assigned Agent:{' '}
                            <strong className="text-foreground">
                              {selectedBatch.assigned_to_name || 'Unassigned'}
                            </strong>
                          </p>
                        </div>
                      </div>

                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => setIsImportModalOpen(true)}
                        className="h-8 gap-1.5 text-xs text-emerald-600 border-emerald-600/30 hover:bg-emerald-50 dark:hover:bg-emerald-950/20 shrink-0"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        Import More into Batch
                      </Button>
                    </div>
                  </div>

                  {/* Minimal Enterprise Status Metrics Strip (Click to filter table) */}
                  <div className="rounded-lg border border-border bg-card overflow-hidden">
                    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
                      <button
                        type="button"
                        onClick={() => {
                          setBatchLeadStatusFilter('all');
                          setBatchPagination((prev) => ({ ...prev, page: 1 }));
                        }}
                        className={`relative text-left px-4 py-3 border-r border-b border-border/70 transition-colors ${
                          batchLeadStatusFilter === 'all'
                            ? 'bg-muted/60'
                            : 'hover:bg-muted/30'
                        }`}
                      >
                        {batchLeadStatusFilter === 'all' && (
                          <span className="absolute inset-x-0 bottom-0 h-0.5 bg-foreground" />
                        )}
                        <span className="text-[11px] font-medium text-muted-foreground block truncate">
                          All Leads
                        </span>
                        <div className="flex items-baseline gap-1.5 mt-1">
                          <span className="text-lg font-semibold text-foreground tabular-nums">
                            {totalInBatch}
                          </span>
                          <span className="text-[11px] text-muted-foreground tabular-nums">
                            100%
                          </span>
                        </div>
                      </button>

                      {allStatuses.map((st) => {
                        const count =
                          statusCounts[st] ??
                          Object.entries(statusCounts).find(
                            ([k]) => k.toLowerCase() === st.toLowerCase()
                          )?.[1] ??
                          0;
                        const pct = totalInBatch > 0 ? Math.round((count / totalInBatch) * 100) : 0;
                        const isActive = batchLeadStatusFilter === st;
                        const theme = getStatusCardTheme(st);
                        return (
                          <button
                            key={st}
                            type="button"
                            onClick={() => {
                              setBatchLeadStatusFilter(isActive ? 'all' : st);
                              setBatchPagination((prev) => ({ ...prev, page: 1 }));
                            }}
                            className={`relative text-left px-4 py-3 border-r border-b border-border/70 transition-colors ${
                              isActive
                                ? 'bg-muted/60'
                                : 'hover:bg-muted/30'
                            }`}
                          >
                            {isActive && (
                              <span className="absolute inset-x-0 bottom-0 h-0.5 bg-foreground" />
                            )}
                            <span
                              className="text-[11px] font-medium text-muted-foreground block truncate"
                              title={st}
                            >
                              {st}
                            </span>
                            <div className="flex items-baseline gap-1.5 mt-1">
                              <span
                                className={`text-lg font-semibold tabular-nums ${
                                  count > 0 ? theme.text : 'text-muted-foreground/50'
                                }`}
                              >
                                {count}
                              </span>
                              <span className="text-[11px] text-muted-foreground/80 tabular-nums">
                                {pct}%
                              </span>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Identical Lead Hub DataTable for Batch Drill-Down */}
                  <DataTable
                    columns={columns}
                    data={batchLeads}
                    pagination={batchPagination}
                    isLoading={isLoadingBatchLeads}
                    onPageChange={(p) => setBatchPagination((prev) => ({ ...prev, page: p }))}
                    onLimitChange={(l) => setBatchPagination((prev) => ({ ...prev, limit: l, page: 1 }))}
                    search={{
                      value: batchLeadSearchInput,
                      onChange: handleBatchLeadSearchChange,
                      placeholder: 'Search by name, phone, email or company...',
                    }}
                    tableWrapperRef={batchTableWrapperRef}
                    tableWrapperClassName="min-h-[600px] max-h-[calc(100vh-160px)] overflow-auto"
                    selectedIds={batchSelectedIds}
                    onSelectChange={setBatchSelectedIds}
                    onSelectAllFiltered={handleSelectAllBatchFiltered}
                    isAllFilteredSelected={batchIsAllFilteredSelected}
                    bulkActions={[
                      {
                        label: 'Assign Agent',
                        icon: <UserPlus className="h-3.5 w-3.5" />,
                        onClick: () => setIsBulkAssignOpen(true),
                      },
                      {
                        label: 'Change Status',
                        icon: <CheckCircle2 className="h-3.5 w-3.5" />,
                        onClick: () => setIsBulkStatusOpen(true),
                      },
                      ...(isSuperAdmin
                        ? [
                            {
                              label: 'Delete Selected',
                              icon: <Trash2 className="h-3.5 w-3.5 text-rose-400" />,
                              variant: 'destructive' as const,
                              onClick: () => setIsBulkDeleteOpen(true),
                            },
                          ]
                        : []),
                    ]}
                    filterSlot={
                      <div className="flex flex-wrap items-center gap-2">
                        <Select
                          value={batchDateType}
                          onValueChange={(val: 'last_remarks' | 'created_at') => {
                            setBatchDateType(val);
                            setBatchPagination((prev) => ({ ...prev, page: 1 }));
                          }}
                        >
                          <SelectTrigger className="w-[152px] h-9 text-xs">
                            <SelectValue placeholder="Filter By" />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="last_remarks">Filter By: Remarks</SelectItem>
                            <SelectItem value="created_at">Filter By: Created Date</SelectItem>
                          </SelectContent>
                        </Select>

                        <Select value={batchDatePreset} onValueChange={handleBatchDatePresetChange}>
                          <SelectTrigger className="w-[125px] h-9 text-xs">
                            <SelectValue placeholder="Quick Date" />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="all">All Dates</SelectItem>
                            <SelectItem value="today">Today</SelectItem>
                            <SelectItem value="yesterday">Yesterday</SelectItem>
                            <SelectItem value="this_week">This Week</SelectItem>
                            <SelectItem value="last_month">Last Month</SelectItem>
                          </SelectContent>
                        </Select>

                        <div className="flex items-center gap-1.5">
                          <Input
                            type="date"
                            value={batchDateFrom}
                            onChange={(e) => {
                              setBatchDateFrom(e.target.value);
                              setBatchDatePreset('all');
                              setBatchPagination((prev) => ({ ...prev, page: 1 }));
                            }}
                            className="h-9 w-[132px] text-xs"
                            aria-label="From date"
                          />
                          <span className="text-xs text-muted-foreground">-</span>
                          <Input
                            type="date"
                            value={batchDateTo}
                            onChange={(e) => {
                              setBatchDateTo(e.target.value);
                              setBatchDatePreset('all');
                              setBatchPagination((prev) => ({ ...prev, page: 1 }));
                            }}
                            className="h-9 w-[132px] text-xs"
                            aria-label="To date"
                          />
                        </div>

                        <Select
                          value={batchLeadStatusFilter}
                          onValueChange={(val) => {
                            setBatchLeadStatusFilter(val);
                            setBatchPagination((prev) => ({ ...prev, page: 1 }));
                          }}
                        >
                          <SelectTrigger className="w-[135px] h-9 text-xs">
                            <SelectValue placeholder="Status" />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="all">All Status</SelectItem>
                            {leadStatusOptions.map((st) => (
                              <SelectItem key={st} value={st}>
                                {st}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>

                        {(batchLeadStatusFilter !== 'all' ||
                          batchDatePreset !== 'all' ||
                          batchDateType !== 'last_remarks' ||
                          batchDateFrom !== '' ||
                          batchDateTo !== '' ||
                          batchLeadSearchInput !== '') && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => {
                              setBatchLeadSearchInput('');
                              setBatchLeadSearch('');
                              setBatchLeadStatusFilter('all');
                              setBatchDatePreset('all');
                              setBatchDateType('last_remarks');
                              setBatchDateFrom('');
                              setBatchDateTo('');
                              setBatchPagination((prev) => ({ ...prev, page: 1 }));
                            }}
                            className="h-9 px-2.5 text-xs bg-rose-50 text-rose-600 border border-rose-200 hover:bg-rose-100 hover:text-rose-700 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800/60 dark:hover:bg-rose-950/70 gap-1"
                            title="Clear all active filters"
                          >
                            <X className="h-3.5 w-3.5" />
                            Clear
                          </Button>
                        )}
                      </div>
                    }
                  />
                </>
              );
            })()
          )}
        </div>
      )}

      {/* TAB 3: Add Lead Form */}
      {activeTab === 'add' && (
        <AddLeadTab
          onSuccess={() => {
            handleTabChange('all');
            fetchLeads();
          }}
          onCancel={() => handleTabChange('all')}
        />
      )}

      {/* TAB 4: Lead Pipeline Kanban Board */}
      {activeTab === 'pipeline' && (
        <LeadPipelineTab onAddLead={() => handleTabChange('add')} />
      )}

      {/* TAB 5: Lead Assignment & Distribution */}
      {activeTab === 'assignment' && (
        <LeadAssignmentTab />
      )}

      {/* TAB 6: Lead Sources */}
      {activeTab === 'sources' && (
        <LeadSourcesTab />
      )}

      {/* TAB 7: Lost Leads & Winback */}
      {activeTab === 'lost' && (
        <LostLeadsTab />
      )}

      {/* Excel Import Modal */}
      <ExcelImportModal
        isOpen={isImportModalOpen}
        onClose={() => setIsImportModalOpen(false)}
        module="leads"
        onSuccess={() => {
          refreshActiveLeadViews();
          toast.success('Leads imported successfully! Table refreshed.');
        }}
      />

      {/* Bulk Assign Dialog */}
      <Dialog open={isBulkAssignOpen} onOpenChange={setIsBulkAssignOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base font-bold">
              <UserPlus className="h-5 w-5 text-indigo-600" />
              Bulk Assign {activeBulkIds.length} Selected Leads
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-3">
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold">Select Target Sales Agent</Label>
              <Select value={targetAgentId} onValueChange={setTargetAgentId}>
                <SelectTrigger className="h-9 text-xs">
                  <SelectValue placeholder="Choose sales representative..." />
                </SelectTrigger>
                <SelectContent>
                  {usersList.map((u) => (
                    <SelectItem key={u.id} value={u.id}>
                      {u.first_name} {u.last_name} ({u.team_name || u.role_name || u.email})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setIsBulkAssignOpen(false)}>
              Cancel
            </Button>
            <Button size="sm" onClick={handleBulkAssign} className="bg-primary text-xs">
              Confirm Assignment
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Bulk Status Dialog */}
      <Dialog open={isBulkStatusOpen} onOpenChange={setIsBulkStatusOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base font-bold">
              <CheckCircle2 className="h-5 w-5 text-indigo-600" />
              Update Status for {activeBulkIds.length} Leads
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-3">
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold">Select New Stage / Status</Label>
              <Select value={targetStatus} onValueChange={setTargetStatus}>
                <SelectTrigger className="h-9 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {leadStatusOptions.map((st) => (
                    <SelectItem key={st} value={st}>
                      {st}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setIsBulkStatusOpen(false)}>
              Cancel
            </Button>
            <Button size="sm" onClick={handleBulkStatus} className="bg-primary text-xs">
              Apply Status Change
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Bulk Delete Dialog */}
      <ConfirmDialog
        open={isBulkDeleteOpen}
        onOpenChange={setIsBulkDeleteOpen}
        title={`Delete ${activeBulkIds.length} Selected Leads`}
        description={`Are you sure you want to permanently delete these ${activeBulkIds.length} leads? This action will remove associated records and activity history.`}
        confirmLabel="Confirm Bulk Delete"
        variant="destructive"
        onConfirm={handleBulkDelete}
      />

      {/* Single Delete Confirmation */}
      <ConfirmDialog
        open={!!deleteId}
        onOpenChange={(open) => !open && setDeleteId(null)}
        title="Delete Lead Record"
        description="Are you sure you want to delete this lead? This action is soft-deleted and can be recovered by an administrator."
        confirmLabel="Delete Lead"
        variant="destructive"
        onConfirm={handleDelete}
      />

      {/* Click-to-Call Modal */}
      <Dialog open={!!callingLead} onOpenChange={(open) => !open && setCallingLead(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Phone className="h-5 w-5 text-emerald-600" />
              Initiate Click-to-Call
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-3">
            <div className="rounded-lg bg-muted/60 p-3 text-xs space-y-1">
              <p className="font-semibold text-foreground">
                {callingLead?.firstName} {callingLead?.lastName}
              </p>
              <p className="text-muted-foreground">Destination Phone: {callingLead?.phone}</p>
              {callingLead?.company && <p className="text-muted-foreground">Company: {callingLead.company}</p>}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="did" className="text-xs">
                Caller ID / DID Number
              </Label>
              <Input
                id="did"
                placeholder="Enter approved company DID (or use assigned agent DID)"
                value={didNumber}
                onChange={(e) => setDidNumber(e.target.value)}
                className="h-9 text-xs"
              />
              <p className="text-[11px] text-muted-foreground">
                Connecting via official IVR Solutions bridge API. Your extension phone will ring first.
              </p>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setCallingLead(null)}>
              Cancel
            </Button>
            <Button
              size="sm"
              className="bg-emerald-600 hover:bg-emerald-700 font-semibold gap-1.5"
              onClick={handleInitiateCall}
              isLoading={isCalling}
            >
              <Phone className="h-3.5 w-3.5" /> Call Customer
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Convert to Customer Modal */}
      <Dialog open={!!convertingLead} onOpenChange={(open) => !open && setConvertingLead(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <UserCheck className="h-5 w-5 text-purple-600" />
              Convert Lead to Customer 360
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-3 py-3 text-sm">
            <p className="text-muted-foreground text-xs leading-relaxed">
              Converting this lead will create an active Customer account, preserve all previous
              activity history, call records, and quotations, and mark the lead stage as Converted.
            </p>
            <div className="rounded-lg border bg-muted/40 p-3 text-xs space-y-1">
              <p className="font-semibold text-foreground">
                {convertingLead?.firstName} {convertingLead?.lastName}
              </p>
              <p className="text-muted-foreground">Phone: {convertingLead?.phone}</p>
              <p className="text-muted-foreground">Email: {convertingLead?.email || 'N/A'}</p>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setConvertingLead(null)}>
              Cancel
            </Button>
            <Button
              size="sm"
              className="bg-purple-600 hover:bg-purple-700 text-white font-semibold"
              onClick={handleConvertLead}
              isLoading={isConverting}
            >
              Confirm & Convert
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Quick Schedule Follow-up Dialog */}
      <Dialog open={!!quickFollowUpLead} onOpenChange={(open) => !open && setQuickFollowUpLead(null)}>
        <DialogContent className="sm:max-w-md">
          <form onSubmit={handleScheduleFollowUp}>
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2 text-base font-bold">
                <Calendar className="h-5 w-5 text-amber-600" />
                Schedule Follow-up Task / Callback
              </DialogTitle>
            </DialogHeader>

            <div className="space-y-4 py-3">
              <div className="rounded-lg bg-muted/60 p-3 text-xs space-y-1">
                <p className="font-semibold text-foreground">
                  Lead: {quickFollowUpLead?.first_name || quickFollowUpLead?.firstName} {quickFollowUpLead?.last_name || quickFollowUpLead?.lastName || ''}
                </p>
                <p className="text-muted-foreground">Phone: {quickFollowUpLead?.phone}</p>
                {quickFollowUpLead?.company && (
                  <p className="text-muted-foreground">Company: {quickFollowUpLead.company}</p>
                )}
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs font-semibold">Task Title</Label>
                <Input
                  value={followUpTitle}
                  onChange={(e) => setFollowUpTitle(e.target.value)}
                  placeholder="e.g. Discuss proposal callback"
                  className="h-9 text-xs"
                  required
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold">Activity Type</Label>
                  <Select value={followUpType} onValueChange={setFollowUpType}>
                    <SelectTrigger className="h-9 text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="Callback">Callback</SelectItem>
                      <SelectItem value="Call">Call</SelectItem>
                      <SelectItem value="Meeting">Meeting</SelectItem>
                      <SelectItem value="Demo">Demo</SelectItem>
                      <SelectItem value="Task">Task</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold">Priority</Label>
                  <Select value={followUpPriority} onValueChange={setFollowUpPriority}>
                    <SelectTrigger className="h-9 text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="Low">Low</SelectItem>
                      <SelectItem value="Medium">Medium</SelectItem>
                      <SelectItem value="High">High</SelectItem>
                      <SelectItem value="Urgent">Urgent</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs font-semibold">Scheduled Date & Time *</Label>
                <Input
                  type="datetime-local"
                  value={followUpDate}
                  onChange={(e) => setFollowUpDate(e.target.value)}
                  className="h-9 text-xs"
                  required
                />
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs font-semibold">Notes / Agenda</Label>
                <Input
                  value={followUpNotes}
                  onChange={(e) => setFollowUpNotes(e.target.value)}
                  placeholder="Points to discuss during follow-up..."
                  className="h-9 text-xs"
                />
              </div>
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" size="sm" onClick={() => setQuickFollowUpLead(null)}>
                Cancel
              </Button>
              <Button
                type="submit"
                size="sm"
                className="bg-amber-600 hover:bg-amber-700 text-white font-semibold text-xs"
                disabled={isSchedulingFollowUp}
              >
                {isSchedulingFollowUp ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" />
                    Scheduling...
                  </>
                ) : (
                  'Confirm & Schedule Task'
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Quick Manage, Remarks & Status Modal */}
      {quickManageLead && (
        <QuickManageModal
          isOpen={!!quickManageLead}
          onClose={() => setQuickManageLead(null)}
          entityType="lead"
          entity={quickManageLead}
          onSuccess={() => {
            refreshActiveLeadViews();
          }}
        />
      )}
      {hoveredRemarks && (
        <div
          style={{
            top: hoveredRemarks.top,
            left: hoveredRemarks.left,
            transform: hoveredRemarks.placeAbove ? 'translateY(-100%)' : undefined,
          }}
          onMouseEnter={cancelCloseRemarks}
          onMouseLeave={scheduleCloseRemarks}
          className="fixed z-[100] w-[360px] rounded-xl border border-border/80 bg-popover text-popover-foreground shadow-2xl overflow-hidden"
        >
          <div className="flex items-center justify-between px-3.5 py-2.5 bg-muted/50 border-b border-border/60">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
              <MessageSquare className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
              <span>Remarks Timeline</span>
            </div>
            <span className="px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300 text-[10px] font-semibold">
              {hoveredRemarks.remarks.length} {hoveredRemarks.remarks.length === 1 ? 'Entry' : 'Entries'}
            </span>
          </div>
          <div className="p-3.5 max-h-72 overflow-y-auto">
            <div className="relative pl-4 space-y-3 border-l-2 border-indigo-200/80 dark:border-indigo-800/60">
              {hoveredRemarks.remarks.map((item, i) => {
                const isLatest = i === hoveredRemarks.remarks.length - 1;
                return (
                  <div key={i} className="relative">
                    <span
                      className={`absolute -left-[21px] top-1.5 h-2.5 w-2.5 rounded-full border-2 border-popover ${
                        isLatest ? 'bg-indigo-600 dark:bg-indigo-400' : 'bg-muted-foreground/50'
                      }`}
                    />
                    <div
                      className={`rounded-lg p-2.5 text-xs border ${
                        isLatest
                          ? 'bg-indigo-50/60 border-indigo-200/80 dark:bg-indigo-950/30 dark:border-indigo-800/60'
                          : 'bg-muted/30 border-border/50'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <span className="font-semibold text-[11px] text-foreground truncate">
                          {item.performed_by_name || 'System'}
                        </span>
                        <span className="text-[10px] text-muted-foreground shrink-0">
                          {item.created_at ? formatDate(item.created_at) : '-'}
                        </span>
                      </div>
                      <p className="text-foreground leading-relaxed whitespace-pre-wrap break-words">
                        {item.description}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
