"use client";

import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import { DataTable, ColumnDef } from '@/components/tables/DataTable';
import { StatusBadge } from '@/components/shared/StatusBadge';
import { PriorityBadge } from '@/components/shared/PriorityBadge';
import { QuickManageModal } from '@/components/shared/QuickManageModal';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { ExcelImportModal } from '@/components/shared/ExcelImportModal';
import { PaginationMeta } from '@/types/api';
import {
  Users,
  Phone,
  CheckCircle2,
  ArrowRightLeft,
  UserCheck,
  Layers,
  FileSpreadsheet,
  MessageSquare,
  RefreshCw,
  Eye,
  Check,
  Tag,
  ArrowLeft,
  FolderOpen,
  Copy,
  Info,
  SlidersHorizontal,
  Calendar,
} from 'lucide-react';
import api from '@/services/api';
import { leadService } from '@/services/lead.service';
import { toast } from 'sonner';
import { useAuth } from '@/contexts/AuthContext';
import { formatDate } from '@/lib/utils';

export interface AgentHubExternalFilters {
  dateFrom?: string;
  dateTo?: string;
  assignedTo?: string;
  sourceId?: string;
  leadStatus?: string;
}

interface AgentLeadTrackingHubProps {
  className?: string;
  externalFilters?: AgentHubExternalFilters;
  dateRangeLabel?: string;
}

export function AgentLeadTrackingHub({
  className,
  externalFilters,
  dateRangeLabel,
}: AgentLeadTrackingHubProps) {
  const { user: currentUser } = useAuth();
  const isAdminOrSuperAdmin = ['Super Admin', 'Admin'].includes(currentUser?.roleName || '');

  const [users, setUsers] = useState<any[]>([]);
  const [selectedUserId, setSelectedUserId] = useState<string>(externalFilters?.assignedTo || 'all');
  const [batches, setBatches] = useState<any[]>([]);
  const [selectedBatchName, setSelectedBatchName] = useState<string | null>(null);
  const [leads, setLeads] = useState<any[]>([]);
  const [dbStats, setDbStats] = useState<any>(null);
  const [pagination, setPagination] = useState<PaginationMeta>({
    page: 1,
    limit: 10,
    total: 0,
    totalPages: 1,
  });
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isLoadingBatches, setIsLoadingBatches] = useState<boolean>(false);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<string>(externalFilters?.leadStatus || 'all');
  const [sortBy, setSortBy] = useState<string>('created_at');
  const [sortOrder, setSortOrder] = useState<'ASC' | 'DESC'>('DESC');
  const [copiedField, setCopiedField] = useState<string | null>(null);

  // Floating Remarks Timeline Tooltip (matches Leads Hub)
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
  const remarksCloseTimerRef = useRef<NodeJS.Timeout | null>(null);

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

  // Excel Upload Modal
  const [isUploadModalOpen, setIsUploadModalOpen] = useState<boolean>(false);

  // QuickManageModal (same modal as Leads Hub for remarks, status, priority, assignment & follow-up timeline)
  const [quickManageLead, setQuickManageLead] = useState<any | null>(null);

  // Reassign Modal
  const [reassignModalOpen, setReassignModalOpen] = useState<boolean>(false);
  const [activeLeadToReassign, setActiveLeadToReassign] = useState<any>(null);
  const [targetAgentId, setTargetAgentId] = useState<string>('');
  const [isReassigning, setIsReassigning] = useState<boolean>(false);

  // Quick Call state
  const [callingLeadId, setCallingLeadId] = useState<string | null>(null);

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

  // 1. Fetch active employees
  useEffect(() => {
    api
      .get('/users/assignable')
      .catch(() => api.get('/users?limit=100&isActive=true'))
      .then((res) => {
        if (res.data?.success && Array.isArray(res.data?.data)) {
          setUsers(res.data.data);
        }
      })
      .catch(() => {});
  }, []);

  // 2. Scope non-admins to self + sync Overview external filters cleanly
  useEffect(() => {
    if (!isAdminOrSuperAdmin && currentUser?.id) {
      setSelectedUserId(currentUser.id);
    }
  }, [isAdminOrSuperAdmin, currentUser]);

  useEffect(() => {
    if (!isAdminOrSuperAdmin) return;
    if (externalFilters?.assignedTo !== undefined) {
      setSelectedUserId(externalFilters.assignedTo);
      setSelectedBatchName(null);
      setPagination((prev) => ({ ...prev, page: 1 }));
    }
  }, [isAdminOrSuperAdmin, externalFilters?.assignedTo]);

  useEffect(() => {
    if (externalFilters?.leadStatus !== undefined) {
      setStatusFilter(externalFilters.leadStatus);
      setPagination((prev) => ({ ...prev, page: 1 }));
    }
  }, [externalFilters?.leadStatus]);

  useEffect(() => {
    setPagination((prev) => ({ ...prev, page: 1 }));
  }, [externalFilters?.dateFrom, externalFilters?.dateTo, externalFilters?.sourceId]);

  const effectiveSourceId =
    externalFilters?.sourceId && externalFilters.sourceId !== 'all' ? externalFilters.sourceId : undefined;
  const effectiveDateFrom = externalFilters?.dateFrom || undefined;
  const effectiveDateTo = externalFilters?.dateTo || undefined;

  // 3. Fetch Batches with full filter support
  const fetchBatches = useCallback(async () => {
    setIsLoadingBatches(true);
    try {
      const params: Record<string, string> = {};
      if (selectedUserId !== 'all') params.assignedTo = selectedUserId;
      if (effectiveSourceId) params.sourceId = effectiveSourceId;
      if (statusFilter !== 'all') params.status = statusFilter;
      if (effectiveDateFrom) params.dateFrom = effectiveDateFrom;
      if (effectiveDateTo) params.dateTo = effectiveDateTo;
      const res = await api.get('/leads/batches', { params });
      if (res.data?.success && Array.isArray(res.data?.data)) {
        setBatches(res.data.data);
      }
    } catch {
      // Optional batches view
    } finally {
      setIsLoadingBatches(false);
    }
  }, [selectedUserId, effectiveSourceId, statusFilter, effectiveDateFrom, effectiveDateTo]);

  useEffect(() => {
    fetchBatches();
  }, [fetchBatches]);

  // 4. Fetch Leads with real server pagination + DB-wide KPI counts matching ALL active filters
  const fetchLeads = useCallback(async () => {
    setIsLoading(true);
    try {
      const statsParams: Record<string, string> = {};
      if (selectedUserId !== 'all') statsParams.assignedTo = selectedUserId;
      if (effectiveSourceId) statsParams.sourceId = effectiveSourceId;
      if (statusFilter !== 'all') statsParams.status = statusFilter;
      if (effectiveDateFrom) statsParams.dateFrom = effectiveDateFrom;
      if (effectiveDateTo) statsParams.dateTo = effectiveDateTo;
      if (selectedBatchName) statsParams.batchName = selectedBatchName;
      if (searchQuery) statsParams.search = searchQuery;

      const [res, statsRes] = await Promise.all([
        leadService.getLeads({
          page: pagination.page,
          limit: pagination.limit,
          search: searchQuery || undefined,
          status: statusFilter !== 'all' ? statusFilter : undefined,
          assignedTo: selectedUserId !== 'all' ? selectedUserId : undefined,
          sourceId: effectiveSourceId,
          dateFrom: effectiveDateFrom,
          dateTo: effectiveDateTo,
          batchName: selectedBatchName || undefined,
          sortBy,
          sortOrder,
        } as any),
        api.get('/leads/stats', { params: statsParams }).catch(() => null),
      ]);

      if (res.data?.success && Array.isArray(res.data?.data)) {
        setLeads(res.data.data);
        if (res.data.pagination) {
          setPagination(res.data.pagination);
        }
      }
      if (statsRes?.data?.success && statsRes.data?.data) {
        setDbStats(statsRes.data.data);
      }
    } catch {
      toast.error('Failed to load employee leads');
    } finally {
      setIsLoading(false);
    }
  }, [
    pagination.page,
    pagination.limit,
    searchQuery,
    statusFilter,
    selectedUserId,
    effectiveSourceId,
    effectiveDateFrom,
    effectiveDateTo,
    selectedBatchName,
    sortBy,
    sortOrder,
  ]);

  useEffect(() => {
    fetchLeads();
  }, [fetchLeads]);

  const handleExecuteReassign = async () => {
    if (!activeLeadToReassign || !targetAgentId) return;
    setIsReassigning(true);
    try {
      const res = await api.patch(`/leads/${activeLeadToReassign.id}/assign`, {
        assignedTo: targetAgentId,
        reason: 'Reassigned from Employee Lead Tracking Hub',
      });
      if (res.data?.success) {
        toast.success('Lead reassigned successfully');
        setReassignModalOpen(false);
        setActiveLeadToReassign(null);
        setTargetAgentId('');
        fetchLeads();
        fetchBatches();
      }
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to reassign lead');
    } finally {
      setIsReassigning(false);
    }
  };

  const handleQuickCall = async (lead: any) => {
    setCallingLeadId(lead.id);
    try {
      await api.post('/calls/click-to-call', {
        customerPhone: lead.phone,
        leadId: lead.id,
      });
      toast.success(`Dialing ${lead.first_name || ''} (${lead.phone}). Connecting to IVR...`);
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Telephony service unreachable');
    } finally {
      setCallingLeadId(null);
    }
  };

  // Summary strip counts across ENTIRE filtered DB dataset (not just current page)
  const metrics = useMemo(() => {
    const total = dbStats?.total ?? pagination.total ?? leads.length;
    const newCount = dbStats?.new ?? 0;
    const active = dbStats?.active ?? 0;
    const converted = dbStats?.converted ?? 0;
    const lost = (dbStats?.lost ?? 0) + (dbStats?.not_interested ?? 0);
    return { total, newCount, active, converted, lost };
  }, [dbStats, pagination.total, leads.length]);

  // Exact Leads Hub Table Columns
  const columns: ColumnDef<any>[] = [
    {
      key: 'name',
      header: 'Lead Name & Company',
      cell: (lead: any) => {
        const fullName = `${lead.first_name || lead.firstName || ''} ${lead.last_name || lead.lastName || ''}`.trim() || 'Unnamed Lead';
        const batchName = lead.batch_name;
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
                    className="inline-flex items-center justify-center h-4 w-4 rounded-full bg-amber-100 text-amber-700 dark:bg-amber-950/80 dark:text-amber-400"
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
              title={lead.company || undefined}
            >
              {lead.company || 'Individual Prospect'}
            </span>
          </div>
        );
      },
    },
    {
      key: 'phone',
      header: 'Contact Info',
      cell: (lead: any) => {
        const phoneVal = lead.phone || '';
        const emailVal = lead.email || '';
        const phoneKey = `hub-phone-${lead.id}`;
        const emailKey = `hub-email-${lead.id}`;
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
                  {copiedField === phoneKey ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3" />}
                </button>
              )}
            </div>
            <div className="flex items-center gap-1.5">
              <span className="text-muted-foreground truncate max-w-[115px] inline-block" title={emailVal || undefined}>
                {emailVal || '-'}
              </span>
              {emailVal && (
                <button
                  type="button"
                  onClick={(e) => handleCopyContact(e, emailVal, emailKey, 'Email')}
                  title="Copy email address"
                  className="p-0.5 rounded hover:bg-muted text-muted-foreground hover:text-foreground transition-colors shrink-0"
                >
                  {copiedField === emailKey ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3" />}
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
      cell: (lead: any) => (
        <span
          className="text-xs font-medium text-muted-foreground whitespace-nowrap truncate max-w-[90px] inline-block"
          title={lead.source_name || lead.source?.name || undefined}
        >
          {lead.source_name || lead.source?.name || '-'}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      cell: (lead: any) => <StatusBadge status={lead.status} />,
    },
    {
      key: 'priority',
      header: 'Priority',
      cell: (lead: any) => <PriorityBadge priority={lead.priority} />,
    },
    {
      key: 'assignedTo',
      header: 'Assigned Agent',
      cell: (lead: any) => {
        const agentName = lead.assigned_to_name || lead.assignedToUser?.fullName;
        return (
          <span className="text-xs text-muted-foreground whitespace-nowrap truncate max-w-[100px] inline-block" title={agentName || undefined}>
            {agentName || 'Unassigned'}
          </span>
        );
      },
    },
    {
      key: 'remarks',
      header: 'Remarks',
      cell: (lead: any) => {
        const timeline: Array<{ description: string; performed_by_name?: string; created_at?: string }> =
          Array.isArray(lead.remark_timeline) && lead.remark_timeline.length > 0
            ? lead.remark_timeline
            : String(lead.notes || '')
                .split(/\r?\n/)
                .map((s) => s.trim())
                .filter(Boolean)
                .map((text) => ({
                  description: text,
                  performed_by_name: lead.created_by_name || lead.assigned_to_name || 'System',
                  created_at: lead.updated_at || lead.created_at,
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
      cell: (lead: any) => {
        const raw = lead.last_activity_at || lead.updated_at || lead.created_at;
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
            cell: (lead: any) => {
              const rawDate = lead.created_at || lead.createdAt;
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
      cell: (lead: any) => (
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
            onClick={() => handleQuickCall(lead)}
            disabled={callingLeadId === lead.id}
            title="Click-to-Call Lead"
          >
            <Phone className="h-4 w-4" />
          </Button>
          <Link href={`/contact-360?id=${lead.id}`}>
            <Button
              size="icon"
              variant="ghost"
              className="h-8 w-8 text-muted-foreground hover:text-foreground"
              title="View Client 360° Profile"
            >
              <Eye className="h-4 w-4" />
            </Button>
          </Link>
          {isAdminOrSuperAdmin && (
            <Button
              size="icon"
              variant="ghost"
              className="h-8 w-8 text-slate-600 hover:bg-slate-100 hover:text-slate-900"
              title="Transfer / Reassign Lead"
              onClick={() => {
                setActiveLeadToReassign(lead);
                setReassignModalOpen(true);
              }}
            >
              <ArrowRightLeft className="h-4 w-4" />
            </Button>
          )}
        </div>
      ),
    },
  ];

  return (
    <div className={`space-y-4 rounded-xl border border-slate-200/80 dark:border-slate-800 bg-card p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] ${className || ''}`}>
      {/* Header and Controls */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-border/60 pb-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2.5 flex-wrap">
            <div className="h-8 w-8 rounded-lg border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 flex items-center justify-center text-indigo-600 shrink-0">
              <Users className="h-4 w-4" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-sm font-semibold text-foreground">
                  {isAdminOrSuperAdmin ? 'Employee Lead Tracking & Batch Hub' : 'My Assigned Leads & Calling Batches'}
                </h3>
                {dateRangeLabel && (
                  <span
                    title="Data date range displayed in this section"
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 text-[10px] font-medium text-muted-foreground tabular-nums shrink-0"
                  >
                    <Calendar className="h-3 w-3 text-indigo-600/80 dark:text-indigo-400" />
                    {dateRangeLabel}
                  </span>
                )}
                {selectedBatchName && (
                  <Badge variant="outline" className="border-indigo-200 text-indigo-700 dark:text-indigo-300 text-[11px] gap-1 font-mono">
                    <Tag className="h-3 w-3" /> {selectedBatchName}
                  </Badge>
                )}
              </div>
              <p className="text-[11px] text-muted-foreground mt-0.5">
                {isAdminOrSuperAdmin
                  ? 'Track assigned batches, manage remarks, update status, and schedule follow-ups per employee'
                  : 'Manage your assigned batches, update remarks, status, and schedule follow-ups'}
              </p>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {isAdminOrSuperAdmin && (
            <Select
              value={selectedUserId}
              onValueChange={(val) => {
                setSelectedUserId(val);
                setSelectedBatchName(null);
                setPagination((prev) => ({ ...prev, page: 1 }));
              }}
            >
              <SelectTrigger className="h-8 text-xs w-52 bg-background">
                <SelectValue placeholder="All Employees" />
              </SelectTrigger>
              <SelectContent className="max-h-60">
                <SelectItem value="all">All Employees (Company Wide)</SelectItem>
                {users.map((u) => (
                  <SelectItem key={u.id} value={u.id}>
                    {u.first_name} {u.last_name} ({u.role_name || 'Agent'})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}

          {isAdminOrSuperAdmin && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => setIsUploadModalOpen(true)}
              className="h-8 gap-1.5 text-xs font-medium"
            >
              <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-600" />
              Upload Excel
            </Button>
          )}

          <Button
            variant="outline"
            size="sm"
            className="h-8 text-xs gap-1"
            onClick={() => {
              fetchBatches();
              fetchLeads();
            }}
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isLoading || isLoadingBatches ? 'animate-spin' : ''}`} />
            Refresh
          </Button>
        </div>
      </div>

      {/* Clean Neutral KPI Strip (Full DB filtered totals) */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
        <div className="p-3 rounded-lg border border-slate-200/70 dark:border-slate-800/80 bg-slate-50/60 dark:bg-slate-900/35">
          <span className="text-[11px] font-medium text-muted-foreground">Total Matching</span>
          <p className="text-xl font-bold text-foreground tabular-nums mt-1">{metrics.total}</p>
        </div>
        <div className="p-3 rounded-lg border border-slate-200/70 dark:border-slate-800/80 bg-slate-50/60 dark:bg-slate-900/35">
          <span className="text-[11px] font-medium text-muted-foreground">New Leads</span>
          <p className="text-xl font-bold text-sky-600 dark:text-sky-400 tabular-nums mt-1">{metrics.newCount}</p>
        </div>
        <div className="p-3 rounded-lg border border-slate-200/70 dark:border-slate-800/80 bg-slate-50/60 dark:bg-slate-900/35">
          <span className="text-[11px] font-medium text-muted-foreground">Active / Follow-up</span>
          <p className="text-xl font-bold text-indigo-600 dark:text-indigo-400 tabular-nums mt-1">{metrics.active}</p>
        </div>
        <div className="p-3 rounded-lg border border-slate-200/70 dark:border-slate-800/80 bg-slate-50/60 dark:bg-slate-900/35">
          <span className="text-[11px] font-medium text-muted-foreground">Converted</span>
          <p className="text-xl font-bold text-emerald-600 dark:text-emerald-400 tabular-nums mt-1">{metrics.converted}</p>
        </div>
        <div className="p-3 rounded-lg border border-slate-200/70 dark:border-slate-800/80 bg-slate-50/60 dark:bg-slate-900/35 col-span-2 sm:col-span-1">
          <span className="text-[11px] font-medium text-muted-foreground">Lost / Not Interested</span>
          <p className="text-xl font-bold text-rose-600 dark:text-rose-400 tabular-nums mt-1">{metrics.lost}</p>
        </div>
      </div>

      {/* Lead Batches Strip */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between">
          <h4 className="text-xs font-semibold text-muted-foreground flex items-center gap-1.5">
            <Layers className="h-3.5 w-3.5 text-indigo-600" />
            Assigned Lead Batches ({batches.length})
          </h4>
          {selectedBatchName && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setSelectedBatchName(null);
                setPagination((prev) => ({ ...prev, page: 1 }));
              }}
              className="h-7 text-xs text-indigo-600 font-semibold gap-1"
            >
              <ArrowLeft className="h-3 w-3" /> Show All Batches
            </Button>
          )}
        </div>

        {isLoadingBatches ? (
          <div className="py-4 text-center text-xs text-muted-foreground">Loading assigned batches...</div>
        ) : batches.length === 0 ? (
          <div className="p-3.5 rounded-lg border border-dashed text-center text-xs text-muted-foreground">
            No distinct lead batches assigned yet.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {batches.map((b, idx) => {
              const isSelected = selectedBatchName === b.batch_name;
              const contactedPct =
                b.total_leads > 0 ? Math.round(((b.contacted_count + b.converted_count) / b.total_leads) * 100) : 0;
              return (
                <div
                  key={`${b.batch_name || 'batch'}-${b.assigned_to || idx}-${idx}`}
                  onClick={() => {
                    setSelectedBatchName(isSelected ? null : b.batch_name);
                    setPagination((prev) => ({ ...prev, page: 1 }));
                  }}
                  className={`p-3.5 rounded-lg border transition-all cursor-pointer flex flex-col justify-between space-y-2.5 ${
                    isSelected
                      ? 'border-indigo-500 ring-1 ring-indigo-500/30 bg-background'
                      : 'border-slate-200/70 dark:border-slate-800 bg-background hover:border-slate-300'
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <FolderOpen className="h-4 w-4 text-indigo-600 shrink-0" />
                        <span className="font-semibold text-xs text-foreground truncate">{b.batch_name}</span>
                      </div>
                      <Badge variant="outline" className="font-mono text-[11px] font-semibold shrink-0">
                        {b.total_leads} Leads
                      </Badge>
                    </div>
                    <div className="flex items-center gap-1 text-[11px] text-muted-foreground mt-1">
                      <UserCheck className="h-3 w-3 text-emerald-600" />
                      <span>
                        Assigned to: <strong className="text-foreground">{b.assigned_to_name || 'Mixed'}</strong>
                      </span>
                    </div>
                  </div>

                  <div className="space-y-1">
                    <div className="flex justify-between text-[10px] text-muted-foreground font-medium">
                      <span>Processed</span>
                      <span className="font-mono font-semibold text-indigo-600">{contactedPct}%</span>
                    </div>
                    <div className="h-1.5 w-full bg-muted rounded-full overflow-hidden">
                      <div className="h-full bg-indigo-600 rounded-full transition-all" style={{ width: `${contactedPct}%` }} />
                    </div>
                  </div>

                  <div className="flex items-center justify-between pt-1 border-t border-border/50 text-[10px] text-muted-foreground">
                    <span className="text-blue-600 font-medium">{b.contacted_count} Contacted</span>
                    <span className="text-amber-600 font-medium">{b.interested_count} Interested</span>
                    <span className="text-emerald-600 font-semibold">{b.converted_count} Converted</span>
                    <span className="text-rose-600 font-medium">{b.lost_count} Lost</span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Exact Leads Hub Table with Sticky Header, Zebra Stripes, Integrated Pagination & Remarks Timeline */}
      <DataTable
        columns={columns}
        data={leads}
        pagination={pagination}
        isLoading={isLoading}
        tableWrapperClassName="max-h-[420px] overflow-auto"
        onPageChange={(page) => setPagination((prev) => ({ ...prev, page }))}
        onLimitChange={(limit) => setPagination((prev) => ({ ...prev, limit, page: 1 }))}
        onSort={(col, order) => {
          const map: Record<string, string> = { name: 'first_name', createdAt: 'created_at' };
          setSortBy(map[col] || col);
          setSortOrder(order === 'asc' ? 'ASC' : 'DESC');
        }}
        search={{
          value: searchQuery,
          onChange: (val) => {
            setSearchQuery(val);
            setPagination((prev) => ({ ...prev, page: 1 }));
          },
          placeholder: 'Search leads by name, phone, company...',
        }}
        filterSlot={
          <Select
            value={statusFilter}
            onValueChange={(val) => {
              setStatusFilter(val);
              setPagination((prev) => ({ ...prev, page: 1 }));
            }}
          >
            <SelectTrigger className="w-[140px] h-9 text-xs">
              <SelectValue placeholder="All Status" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Status</SelectItem>
              <SelectItem value="New">New</SelectItem>
              <SelectItem value="Assigned">Assigned</SelectItem>
              <SelectItem value="Contacted">Contacted</SelectItem>
              <SelectItem value="Interested">Interested</SelectItem>
              <SelectItem value="Not connected">Not connected</SelectItem>
              <SelectItem value="Not interested">Not interested</SelectItem>
              <SelectItem value="Follow-up">Follow-up</SelectItem>
              <SelectItem value="Converted">Converted</SelectItem>
              <SelectItem value="Lost">Lost</SelectItem>
            </SelectContent>
          </Select>
        }
        emptyState={{
          icon: Users,
          title: 'No matching leads found',
          description: 'Try changing the employee, batch, search query, or status filter.',
        }}
      />

      {/* Exact Quick Manage, Remarks & Timeline Modal from Leads Hub */}
      {quickManageLead && (
        <QuickManageModal
          isOpen={!!quickManageLead}
          onClose={() => setQuickManageLead(null)}
          entityType="lead"
          entity={quickManageLead}
          onSuccess={() => {
            fetchLeads();
            fetchBatches();
          }}
        />
      )}

      {/* Floating Remarks Timeline Hover Card (Identical to Leads Hub) */}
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

      {/* Reassign Lead Modal */}
      <Dialog open={reassignModalOpen} onOpenChange={setReassignModalOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base">
              <ArrowRightLeft className="h-5 w-5 text-indigo-600" />
              Reassign Lead: {activeLeadToReassign?.first_name} {activeLeadToReassign?.last_name || ''}
            </DialogTitle>
          </DialogHeader>

          <div className="space-y-4 py-2">
            <div className="p-3 bg-muted/40 rounded-lg text-xs space-y-1">
              <span className="text-muted-foreground block">Currently Assigned To:</span>
              <span className="font-bold text-foreground">
                {activeLeadToReassign?.assigned_to_name || 'Unassigned'}
              </span>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-semibold" required>
                Select Target Employee
              </Label>
              <Select value={targetAgentId} onValueChange={setTargetAgentId}>
                <SelectTrigger className="h-9 text-xs">
                  <SelectValue placeholder="Choose an employee..." />
                </SelectTrigger>
                <SelectContent className="max-h-60">
                  {users.map((u) => (
                    <SelectItem key={u.id} value={u.id}>
                      {u.first_name} {u.last_name} ({u.role_name || 'Agent'})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setReassignModalOpen(false)}>
              Cancel
            </Button>
            <Button
              size="sm"
              onClick={handleExecuteReassign}
              isLoading={isReassigning}
              className="font-semibold gap-1.5 bg-indigo-600 hover:bg-indigo-700 text-white"
            >
              <CheckCircle2 className="h-4 w-4" /> Confirm Transfer
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Bulk Excel Import Modal */}
      <ExcelImportModal
        isOpen={isUploadModalOpen}
        onClose={() => setIsUploadModalOpen(false)}
        module="leads"
        title="Upload & Assign Leads via Excel"
        onSuccess={() => {
          fetchBatches();
          fetchLeads();
        }}
      />
    </div>
  );
}
