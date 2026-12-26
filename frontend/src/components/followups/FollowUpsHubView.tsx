"use client";

import React, { useState, useEffect, useCallback, useRef } from 'react';
import Link from 'next/link';
import { PageHeader } from '@/components/layout/PageHeader';
import { DataTable, ColumnDef } from '@/components/tables/DataTable';
import { Button } from '@/components/ui/button';
import { StatusBadge } from '@/components/shared/StatusBadge';
import { PriorityBadge } from '@/components/shared/PriorityBadge';
import { ConfirmDialog } from '@/components/shared/ConfirmDialog';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { ExcelExportButton } from '@/components/shared/ExcelExportButton';
import { QuickManageModal } from '@/components/shared/QuickManageModal';
import { DEFAULT_LEAD_STATUSES, fetchLeadStatuses } from '@/lib/leadStatuses';
import { useUrlPageState } from '@/hooks/useUrlPageState';
import { formatDate } from '@/lib/utils';
import { useAuth } from '@/contexts/AuthContext';
import api from '@/services/api';
import { toast } from 'sonner';
import {
  Plus,
  CheckCircle,
  Clock,
  AlertTriangle,
  UserCheck,
  Trash2,
  ListTodo,
  CalendarDays,
  CheckCheck,
  SlidersHorizontal,
  Phone,
  Eye,
  Copy,
  Check,
  MessageSquare,
  Info,
  X,
  Undo2,
} from 'lucide-react';

export interface FollowUpsHubViewProps {
  lockedFilter?: 'today' | 'upcoming' | 'overdue' | 'completed';
  title?: string;
  subtitle?: string;
  breadcrumbs?: Array<{ label: string; href?: string }>;
}

function formatIstDateTimeParts(raw?: string | Date | null): { dateStr: string; timeStr: string } | null {
  if (!raw) return null;
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return null;
  return {
    dateStr: new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Kolkata',
      day: '2-digit',
      month: '2-digit',
      year: '2-digit',
    }).format(d),
    timeStr: new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    }).format(d),
  };
}

export function FollowUpsHubView({
  lockedFilter,
  title = 'Tasks & Follow-ups Hub',
  subtitle = 'Manage callbacks, lead remarks, statuses, and scheduled reminders',
  breadcrumbs = [
    { label: 'Sales', href: '/leads' },
    { label: 'Follow-ups Hub' },
  ],
}: FollowUpsHubViewProps) {
  const { user: currentUser } = useAuth();
  const isSuperAdmin = currentUser?.roleName === 'Super Admin';
  const isAdminOrSuperAdmin = ['Super Admin', 'Admin'].includes(currentUser?.roleName || '');

  const [activeTab, setActiveTab] = useState<'all' | 'today' | 'upcoming' | 'overdue' | 'completed'>(
    lockedFilter || 'all'
  );
  const [tasks, setTasks] = useState<any[]>([]);
  const { pagination, setPagination, urlReady, applyServerPagination } = useUrlPageState(10, 'limit');
  const [isLoading, setIsLoading] = useState(true);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [isAllFilteredSelected, setIsAllFilteredSelected] = useState(false);
  const [tabCounts, setTabCounts] = useState<{ all: number; today: number; upcoming: number; overdue: number; completed: number }>({
    all: 0,
    today: 0,
    upcoming: 0,
    overdue: 0,
    completed: 0,
  });

  // Filters matching Leads Hub
  const [searchQuery, setSearchQuery] = useState('');
  const [leadStatusFilter, setLeadStatusFilter] = useState<string>('all');
  const [assignedToFilter, setAssignedToFilter] = useState<string>('all');
  const [sourceFilter, setSourceFilter] = useState<string>('all');
  const [datePreset, setDatePreset] = useState<string>('all');
  const [dateFrom, setDateFrom] = useState<string>('');
  const [dateTo, setDateTo] = useState<string>('');

  const [users, setUsers] = useState<any[]>([]);
  const [sourcesList, setSourcesList] = useState<any[]>([]);
  const [leadStatusOptions, setLeadStatusOptions] = useState<string[]>([...DEFAULT_LEAD_STATUSES]);

  // Modals & Popovers
  const [quickManageTask, setQuickManageTask] = useState<any | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isBulkAssignOpen, setIsBulkAssignOpen] = useState(false);
  const [isBulkDeleteOpen, setIsBulkDeleteOpen] = useState(false);
  const [targetAgentId, setTargetAgentId] = useState('');
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [movingToLeadsId, setMovingToLeadsId] = useState<string | null>(null);

  // Quick call modal
  const [callingRow, setCallingRow] = useState<any | null>(null);
  const [didNumber, setDidNumber] = useState('');
  const [isCalling, setIsCalling] = useState(false);

  // Hover remarks popover (identical to Leads Hub)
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

  const [formData, setFormData] = useState({
    title: '',
    type: 'Task',
    priority: 'Medium',
    scheduledAt: '',
    assignedTo: '',
  });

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
      const day = nowIst.getUTCDay();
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

  const effectiveTab = lockedFilter || activeTab;

  const fetchTasks = useCallback(async (opts?: { silent?: boolean }) => {
    if (!urlReady) return;
    if (!opts?.silent) {
      setIsLoading(true);
    }
    try {
      const params: any = {
        page: pagination.page,
        limit: pagination.limit,
      };
      if (effectiveTab !== 'all') params.filter = effectiveTab;
      if (searchQuery.trim()) params.search = searchQuery.trim();
      if (leadStatusFilter !== 'all') params.leadStatus = leadStatusFilter;
      if (assignedToFilter !== 'all') params.assignedTo = assignedToFilter;
      if (sourceFilter !== 'all') params.sourceId = sourceFilter;
      if (dateFrom) params.dateFrom = dateFrom;
      if (dateTo) params.dateTo = dateTo;

      const [res, statsRes] = await Promise.all([
        api.get('/follow-ups', { params }),
        api.get('/follow-ups/stats', {
          params: assignedToFilter !== 'all' ? { assignedTo: assignedToFilter } : undefined,
        }).catch(() => null),
      ]);
      if (res.data?.success && res.data?.data) {
        setTasks(res.data.data);
        if (res.data.pagination) applyServerPagination(res.data.pagination, { preservePage: opts?.silent });
      }
      if (statsRes?.data?.success && statsRes.data?.data) {
        const s = statsRes.data.data;
        setTabCounts({
          all: Number(s.all ?? 0),
          today: Number(s.today ?? 0),
          upcoming: Number(s.upcoming ?? 0),
          overdue: Number(s.overdue ?? 0),
          completed: Number(s.completed ?? 0),
        });
      }
    } catch {
      toast.error('Failed to load follow-ups');
    } finally {
      if (!opts?.silent) {
        setIsLoading(false);
      }
    }
  }, [
    urlReady,
    pagination.page,
    pagination.limit,
    effectiveTab,
    searchQuery,
    leadStatusFilter,
    assignedToFilter,
    sourceFilter,
    dateFrom,
    dateTo,
    applyServerPagination,
  ]);

  useEffect(() => {
    fetchTasks();
  }, [fetchTasks]);

  useEffect(() => {
    api.get('/users/assignable')
      .catch(() => api.get('/users?limit=100&isActive=true'))
      .then((res) => {
        if (res.data?.success && Array.isArray(res.data?.data)) {
          setUsers(res.data.data);
        }
      })
      .catch(() => {});

    api.get('/leads/sources')
      .then((res) => {
        if (res.data?.success && Array.isArray(res.data?.data)) {
          setSourcesList(res.data.data);
        }
      })
      .catch(() => {});

    fetchLeadStatuses().then((list) => setLeadStatusOptions(list));
  }, []);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.title || !formData.scheduledAt) return;
    setIsSubmitting(true);
    try {
      const payload: any = {
        title: formData.title.trim(),
        type: formData.type || 'Task',
        priority: formData.priority || 'Medium',
        scheduledAt: new Date(formData.scheduledAt).toISOString(),
      };
      if (formData.assignedTo && formData.assignedTo.trim()) {
        payload.assignedTo = formData.assignedTo.trim();
      }
      await api.post('/follow-ups', payload);
      toast.success('Follow-up task scheduled successfully');
      setModalOpen(false);
      setFormData({
        title: '',
        type: 'Task',
        priority: 'Medium',
        scheduledAt: '',
        assignedTo: '',
      });
      fetchTasks({ silent: true });
    } catch (err: any) {
      toast.error(err.response?.data?.message || 'Failed to create task');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCompleteSingle = async (id: string) => {
    try {
      await api.patch(`/follow-ups/${id}/complete`);
      toast.success('Task marked as completed');
      fetchTasks({ silent: true });
    } catch {
      toast.error('Failed to complete task');
    }
  };

  const handleMoveToLeads = async (row: any) => {
    if (!row?.id || movingToLeadsId) return;
    setMovingToLeadsId(row.id);
    try {
      const res = await api.post(`/follow-ups/${row.id}/move-to-leads`);
      toast.success(res.data?.message || 'Lead removed from Follow-ups Hub and returned to Leads Hub');
      setSelectedIds((prev) => prev.filter((id) => id !== row.id));
      fetchTasks({ silent: true });
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to move lead back to Leads Hub');
    } finally {
      setMovingToLeadsId(null);
    }
  };

  const handleInitiateCall = async () => {
    if (!callingRow) return;
    const phone = callingRow.phone || callingRow.customer_phone;
    if (!phone) return;
    setIsCalling(true);
    try {
      const res = await api.post('/calls/click-to-call', {
        customerPhone: phone,
        did: didNumber || undefined,
        leadId: callingRow.lead_id || undefined,
      });
      if (res.data?.success) {
        toast.success('Click-to-call initiated via IVR Solutions', {
          description: `Dialing ${phone}`,
        });
        setCallingRow(null);
      }
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to initiate call');
    } finally {
      setIsCalling(false);
    }
  };

  const handleBulkComplete = async () => {
    try {
      const res = await api.post('/bulk/action', {
        module: 'follow-ups',
        action: 'complete',
        ids: selectedIds,
      });
      toast.success(res.data?.message || `Marked ${selectedIds.length} tasks as completed.`);
      setSelectedIds([]);
      fetchTasks({ silent: true });
    } catch (err: any) {
      toast.error(err.response?.data?.message || 'Failed to complete tasks');
    }
  };

  const handleBulkAssign = async () => {
    if (!targetAgentId) {
      toast.error('Please select an agent');
      return;
    }
    try {
      const res = await api.post('/bulk/action', {
        module: 'follow-ups',
        action: 'assign',
        ids: selectedIds,
        payload: { assignedTo: targetAgentId },
      });
      toast.success(res.data?.message || `Assigned ${selectedIds.length} tasks.`);
      setIsBulkAssignOpen(false);
      setSelectedIds([]);
      fetchTasks({ silent: true });
    } catch (err: any) {
      toast.error(err.response?.data?.message || 'Failed to assign tasks');
    }
  };

  const handleBulkDelete = async () => {
    try {
      const res = await api.post('/bulk/action', {
        module: 'follow-ups',
        action: 'delete',
        ids: selectedIds,
      });
      toast.success(res.data?.message || `Deleted ${selectedIds.length} tasks.`);
      setIsBulkDeleteOpen(false);
      setSelectedIds([]);
      fetchTasks({ silent: true });
    } catch (err: any) {
      toast.error(err.response?.data?.message || 'Failed to delete tasks');
    }
  };

  const handleSelectAllFiltered = () => {
    if (isAllFilteredSelected) {
      setSelectedIds([]);
      setIsAllFilteredSelected(false);
    } else {
      setSelectedIds(tasks.map((t) => t.id));
      setIsAllFilteredSelected(true);
      toast.info(`Selected all ${pagination.total} tasks matching filter.`);
    }
  };

  const columns: ColumnDef<any>[] = [
    {
      key: 'name',
      header: 'Lead / Task & Company',
      cell: (row) => {
        const displayName =
          (row.lead_name || row.customer_name || '').trim() ||
          row.title ||
          'Follow-up Task';
        const subText = row.company || row.customer_company || row.title || row.type || 'Follow-up';
        const targetProfileId = row.customer_id || row.lead_id;
        return (
          <div className="flex flex-col">
            <div className="flex items-center gap-1.5">
              {targetProfileId ? (
                <Link
                  href={`/contact-360?id=${targetProfileId}`}
                  className="font-medium text-foreground hover:text-primary hover:underline whitespace-nowrap truncate max-w-[165px]"
                  title={displayName}
                >
                  {displayName}
                </Link>
              ) : (
                <span className="font-medium text-foreground whitespace-nowrap truncate max-w-[165px]" title={displayName}>
                  {displayName}
                </span>
              )}
              {row.batch_name && (
                <div className="relative group inline-flex items-center cursor-pointer">
                  <span
                    className="inline-flex items-center justify-center h-4 w-4 rounded-full bg-amber-100 text-amber-700 dark:bg-amber-950/80 dark:text-amber-400"
                    title={`Batch: ${row.batch_name}`}
                  >
                    <Info className="h-2.5 w-2.5 text-amber-600 dark:text-amber-400" />
                  </span>
                </div>
              )}
            </div>
            <span className="text-xs text-muted-foreground mt-0.5 whitespace-nowrap truncate max-w-[165px]" title={subText}>
              {subText}
            </span>
          </div>
        );
      },
    },
    {
      key: 'phone',
      header: 'Contact Info',
      cell: (row) => {
        const phoneVal = row.phone || row.customer_phone || '';
        const emailVal = row.email || row.customer_email || '';
        const phoneKey = `fu-phone-${row.id}`;
        const emailKey = `fu-email-${row.id}`;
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
      cell: (row) => (
        <span
          className="text-xs font-medium text-muted-foreground whitespace-nowrap truncate max-w-[95px] inline-block"
          title={row.source_name || undefined}
        >
          {row.source_name || '-'}
        </span>
      ),
    },
    {
      key: 'lead_status',
      header: 'Status',
      cell: (row) => <StatusBadge status={row.lead_status || row.status} />,
    },
    {
      key: 'priority',
      header: 'Priority',
      cell: (row) => <PriorityBadge priority={row.lead_priority || row.priority} />,
    },
    {
      key: 'assignedTo',
      header: 'Assigned Agent',
      cell: (row) => (
        <span
          className="text-xs text-muted-foreground whitespace-nowrap truncate max-w-[100px] inline-block"
          title={row.assigned_to_name || undefined}
        >
          {row.assigned_to_name || 'Unassigned'}
        </span>
      ),
    },
    {
      key: 'remarks',
      header: 'Remarks',
      cell: (row) => {
        const timeline: Array<{ description: string; performed_by_name?: string; created_at?: string }> =
          Array.isArray(row.remark_timeline) && row.remark_timeline.length > 0
            ? row.remark_timeline
            : String(row.notes || row.description || '')
                .split(/\r?\n/)
                .map((s) => s.trim())
                .filter(Boolean)
                .map((text) => ({
                  description: text,
                  performed_by_name: row.created_by_name || row.assigned_to_name || 'System',
                  created_at: row.lead_updated_at || row.updated_at || row.created_at,
                }));

        if (timeline.length === 0) {
          return <span className="text-xs text-muted-foreground/60">-</span>;
        }
        const latestRemark = timeline[timeline.length - 1];
        return (
          <div
            className="max-w-[140px] cursor-default"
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
      cell: (row) => {
        const parts = formatIstDateTimeParts(row.last_activity_at || row.lead_updated_at || row.updated_at || row.created_at);
        if (!parts) return <span className="text-xs text-muted-foreground/60">-</span>;
        return (
          <div className="flex flex-col text-xs leading-tight whitespace-nowrap">
            <span className="text-rose-700 dark:text-rose-300 font-medium">{parts.dateStr}</span>
            <span className="text-[11px] text-teal-600 dark:text-teal-300 font-mono mt-0.5">{parts.timeStr}</span>
          </div>
        );
      },
    },
    {
      key: 'scheduledAt',
      header: 'Scheduled Due (IST)',
      cell: (row) => {
        const parts = formatIstDateTimeParts(row.scheduled_at);
        return (
          <div className="flex flex-col text-xs leading-tight whitespace-nowrap gap-0.5">
            {parts ? (
              <>
                <span className="text-foreground font-medium">{parts.dateStr}</span>
                <span className="text-[11px] text-muted-foreground font-mono">{parts.timeStr}</span>
              </>
            ) : (
              <span className="text-muted-foreground">-</span>
            )}
          </div>
        );
      },
    },
    ...(isAdminOrSuperAdmin
      ? [
          {
            key: 'createdAt',
            header: 'Created Date',
            cell: (row: any) => {
              const parts = formatIstDateTimeParts(row.lead_created_at || row.created_at);
              if (!parts) return <span className="text-xs text-muted-foreground/60">-</span>;
              return (
                <div className="flex flex-col text-xs leading-tight whitespace-nowrap">
                  <span className="text-sky-700 dark:text-sky-300 font-medium">{parts.dateStr}</span>
                  <span className="text-[11px] text-violet-600 dark:text-violet-300 font-mono mt-0.5">{parts.timeStr}</span>
                </div>
              );
            },
          },
        ]
      : []),
    {
      key: 'actions',
      header: 'Actions',
      cell: (row) => {
        const phoneVal = row.phone || row.customer_phone;
        const targetId = row.customer_id || row.lead_id;
        return (
          <div className="flex items-center gap-1 whitespace-nowrap">
            <Button
              size="icon"
              variant="ghost"
              onClick={() => setQuickManageTask(row)}
              className="h-8 w-8 text-indigo-600 hover:bg-indigo-50 hover:text-indigo-700"
              title="Quick Manage, Remarks & Lead Status"
            >
              <SlidersHorizontal className="h-4 w-4" />
            </Button>

            {row.lead_id && (
              <Button
                size="icon"
                variant="ghost"
                onClick={() => handleMoveToLeads(row)}
                disabled={movingToLeadsId === row.id}
                className="h-8 w-8 text-amber-600 hover:bg-amber-50 hover:text-amber-700"
                title="Remove from Follow-ups & Move to Leads Hub"
              >
                <Undo2 className="h-4 w-4" />
              </Button>
            )}

            {phoneVal && (
              <Button
                size="icon"
                variant="ghost"
                onClick={() => setCallingRow(row)}
                className="h-8 w-8 text-emerald-600 hover:bg-emerald-50 hover:text-emerald-700"
                title="Click-to-Call Customer"
              >
                <Phone className="h-4 w-4" />
              </Button>
            )}

            {targetId && (
              <Link href={`/contact-360?id=${targetId}`}>
                <Button
                  size="icon"
                  variant="ghost"
                  className="h-8 w-8 text-muted-foreground hover:text-foreground"
                  title="View Client 360° Profile"
                >
                  <Eye className="h-4 w-4" />
                </Button>
              </Link>
            )}

            {row.status !== 'Completed' && (
              <Button
                size="icon"
                variant="ghost"
                onClick={() => handleCompleteSingle(row.id)}
                className="h-8 w-8 text-emerald-600 hover:bg-emerald-50 hover:text-emerald-700"
                title="Mark Follow-up Complete"
              >
                <CheckCircle className="h-4 w-4" />
              </Button>
            )}
          </div>
        );
      },
    },
  ];

  return (
    <div className="space-y-4">
      <PageHeader
        title={title}
        subtitle={subtitle}
        breadcrumbs={breadcrumbs}
        actions={
          <div className="flex items-center gap-2">
            <ExcelExportButton module="follow-ups" selectedIds={selectedIds} label="Export Tasks" />
            <Button
              size="sm"
              onClick={() => setModalOpen(true)}
              className="h-9 gap-1.5 text-xs font-semibold bg-primary hover:bg-primary/90 text-primary-foreground"
            >
              <Plus className="h-3.5 w-3.5" /> New Task
            </Button>
          </div>
        }
      />

      {/* Unified Tabbed Navigation Hub (shown on main /follow-ups page) */}
      {!lockedFilter && (
        <div className="flex items-center gap-2 border-b border-border pb-1 overflow-x-auto">
          <button
            onClick={() => { setActiveTab('all'); setPagination((p) => ({ ...p, page: 1 })); }}
            className={`flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg transition-all ${
              activeTab === 'all'
                ? 'bg-primary text-primary-foreground shadow-sm'
                : 'text-muted-foreground hover:text-foreground hover:bg-muted/60'
            }`}
          >
            <ListTodo className="h-3.5 w-3.5" />
            All Tasks
            <span className="ml-1 px-1.5 py-0.5 rounded-full text-[10px] bg-black/10 dark:bg-white/20">
              {tabCounts.all}
            </span>
          </button>

          <button
            onClick={() => { setActiveTab('today'); setPagination((p) => ({ ...p, page: 1 })); }}
            className={`flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg transition-all ${
              activeTab === 'today'
                ? 'bg-primary text-primary-foreground shadow-sm'
                : 'text-muted-foreground hover:text-foreground hover:bg-muted/60'
            }`}
          >
            <Clock className={`h-3.5 w-3.5 ${activeTab === 'today' ? 'text-primary-foreground' : 'text-amber-500'}`} />
            Today&apos;s Due
            <span className="ml-1 px-1.5 py-0.5 rounded-full text-[10px] bg-black/10 dark:bg-white/20">
              {tabCounts.today}
            </span>
          </button>

          <button
            onClick={() => { setActiveTab('upcoming'); setPagination((p) => ({ ...p, page: 1 })); }}
            className={`flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg transition-all ${
              activeTab === 'upcoming'
                ? 'bg-primary text-primary-foreground shadow-sm'
                : 'text-muted-foreground hover:text-foreground hover:bg-muted/60'
            }`}
          >
            <CalendarDays className={`h-3.5 w-3.5 ${activeTab === 'upcoming' ? 'text-primary-foreground' : 'text-blue-500'}`} />
            Upcoming
            <span className="ml-1 px-1.5 py-0.5 rounded-full text-[10px] bg-black/10 dark:bg-white/20">
              {tabCounts.upcoming}
            </span>
          </button>

          <button
            onClick={() => { setActiveTab('overdue'); setPagination((p) => ({ ...p, page: 1 })); }}
            className={`flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg transition-all ${
              activeTab === 'overdue'
                ? 'bg-primary text-primary-foreground shadow-sm'
                : 'text-muted-foreground hover:text-foreground hover:bg-muted/60'
            }`}
          >
            <AlertTriangle className={`h-3.5 w-3.5 ${activeTab === 'overdue' ? 'text-primary-foreground' : 'text-rose-500'}`} />
            Overdue
            <span className="ml-1 px-1.5 py-0.5 rounded-full text-[10px] bg-black/10 dark:bg-white/20">
              {tabCounts.overdue}
            </span>
          </button>

          <button
            onClick={() => { setActiveTab('completed'); setPagination((p) => ({ ...p, page: 1 })); }}
            className={`flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg transition-all ${
              activeTab === 'completed'
                ? 'bg-primary text-primary-foreground shadow-sm'
                : 'text-muted-foreground hover:text-foreground hover:bg-muted/60'
            }`}
          >
            <CheckCheck className={`h-3.5 w-3.5 ${activeTab === 'completed' ? 'text-primary-foreground' : 'text-emerald-500'}`} />
            Completed
            <span className="ml-1 px-1.5 py-0.5 rounded-full text-[10px] bg-black/10 dark:bg-white/20">
              {tabCounts.completed}
            </span>
          </button>
        </div>
      )}

      {/* Synced Follow-ups Table matching Leads Hub */}
      <DataTable
        columns={columns}
        data={tasks}
        pagination={pagination}
        isLoading={isLoading}
        onPageChange={(p) => setPagination((prev) => ({ ...prev, page: p }))}
        onLimitChange={(l) => setPagination((prev) => ({ ...prev, limit: l, page: 1 }))}
        onSearch={(q) => {
          setSearchQuery(q);
          setPagination((prev) => ({ ...prev, page: 1 }));
        }}
        searchPlaceholder="Search lead, phone, email, company or task..."
        tableWrapperClassName="min-h-[600px] max-h-[calc(100vh-160px)] overflow-auto"
        selectedIds={selectedIds}
        onSelectChange={setSelectedIds}
        onSelectAllFiltered={handleSelectAllFiltered}
        isAllFilteredSelected={isAllFilteredSelected}
        bulkActions={[
          {
            label: 'Mark Completed',
            icon: <CheckCircle className="h-3.5 w-3.5 text-emerald-400" />,
            onClick: handleBulkComplete,
          },
          {
            label: 'Assign Agent',
            icon: <UserCheck className="h-3.5 w-3.5" />,
            onClick: () => setIsBulkAssignOpen(true),
          },
          ...(isSuperAdmin
            ? [
                {
                  label: 'Delete Tasks',
                  icon: <Trash2 className="h-3.5 w-3.5 text-rose-400" />,
                  variant: 'destructive' as const,
                  onClick: () => setIsBulkDeleteOpen(true),
                },
              ]
            : []),
        ]}
        filterSlot={
          <div className="flex flex-wrap items-center gap-2">
            {isAdminOrSuperAdmin && (
              <Select
                value={assignedToFilter}
                onValueChange={(val) => {
                  setAssignedToFilter(val);
                  setPagination((prev) => ({ ...prev, page: 1 }));
                }}
              >
                <SelectTrigger className="w-[145px] h-9 text-xs">
                  <SelectValue placeholder="All Agents" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Agents</SelectItem>
                  {users.map((u) => (
                    <SelectItem key={u.id} value={u.id}>
                      {`${u.first_name || ''} ${u.last_name || ''}`.trim() || u.email}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}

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
              value={leadStatusFilter}
              onValueChange={(val) => {
                setLeadStatusFilter(val);
                setPagination((prev) => ({ ...prev, page: 1 }));
              }}
            >
              <SelectTrigger className="w-[130px] h-9 text-xs">
                <SelectValue placeholder="Lead Status" />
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
              leadStatusFilter !== 'all' ||
              datePreset !== 'all' ||
              dateFrom !== '' ||
              dateTo !== '') && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  setAssignedToFilter('all');
                  setLeadStatusFilter('all');
                  setSourceFilter('all');
                  setDatePreset('all');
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

      {/* Bulk Assign Dialog */}
      <Dialog open={isBulkAssignOpen} onOpenChange={setIsBulkAssignOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base font-bold">
              <UserCheck className="h-5 w-5 text-indigo-600" />
              Reassign {selectedIds.length} Tasks
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-3">
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold">Select Target Agent</Label>
              <Select value={targetAgentId} onValueChange={setTargetAgentId}>
                <SelectTrigger className="h-9 text-xs">
                  <SelectValue placeholder="Choose representative..." />
                </SelectTrigger>
                <SelectContent>
                  {users.map((u) => (
                    <SelectItem key={u.id} value={u.id}>
                      {u.first_name} {u.last_name}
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

      {/* Bulk Delete Confirm */}
      <ConfirmDialog
        open={isBulkDeleteOpen}
        onOpenChange={setIsBulkDeleteOpen}
        title={`Delete ${selectedIds.length} Tasks`}
        description="Are you sure you want to permanently delete these selected tasks?"
        confirmLabel="Confirm Delete"
        variant="destructive"
        onConfirm={handleBulkDelete}
      />

      {/* Click-to-Call Modal */}
      <Dialog open={!!callingRow} onOpenChange={(open) => !open && setCallingRow(null)}>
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
                {(callingRow?.lead_name || callingRow?.customer_name || callingRow?.title || '').trim()}
              </p>
              <p className="text-muted-foreground">Destination Phone: {callingRow?.phone || callingRow?.customer_phone}</p>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="fu-did" className="text-xs">
                Caller ID / DID Number
              </Label>
              <Input
                id="fu-did"
                placeholder="Enter approved company DID (optional)"
                value={didNumber}
                onChange={(e) => setDidNumber(e.target.value)}
                className="h-9 text-xs"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setCallingRow(null)}>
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

      {/* Create Task Dialog */}
      <Dialog open={modalOpen} onOpenChange={setModalOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-base font-bold">Create Follow-up Task</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleCreate}>
            <div className="space-y-4 py-2">
              <div className="space-y-1.5">
                <Label htmlFor="tTitle" className="text-xs" required>
                  Task Description
                </Label>
                <Input
                  id="tTitle"
                  value={formData.title}
                  onChange={(e) => setFormData((prev) => ({ ...prev, title: e.target.value }))}
                  placeholder="e.g. Call customer to verify quote items"
                  className="h-9 text-xs"
                  required
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label className="text-xs">Type</Label>
                  <Select
                    value={formData.type}
                    onValueChange={(val) => setFormData((prev) => ({ ...prev, type: val }))}
                  >
                    <SelectTrigger className="h-9 text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="Task">Task</SelectItem>
                      <SelectItem value="Call">Call</SelectItem>
                      <SelectItem value="Meeting">Meeting</SelectItem>
                      <SelectItem value="Demo">Demo</SelectItem>
                      <SelectItem value="Follow-up">Follow-up</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs">Priority</Label>
                  <Select
                    value={formData.priority}
                    onValueChange={(val) => setFormData((prev) => ({ ...prev, priority: val }))}
                  >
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
                <Label htmlFor="tTime" className="text-xs" required>
                  Scheduled Date & Time (IST)
                </Label>
                <Input
                  id="tTime"
                  type="datetime-local"
                  value={formData.scheduledAt}
                  onChange={(e) => setFormData((prev) => ({ ...prev, scheduledAt: e.target.value }))}
                  className="h-9 text-xs"
                  required
                />
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs">Assign Agent</Label>
                <Select
                  value={formData.assignedTo}
                  onValueChange={(val) => setFormData((prev) => ({ ...prev, assignedTo: val }))}
                >
                  <SelectTrigger className="h-9 text-xs">
                    <SelectValue placeholder="Select Agent..." />
                  </SelectTrigger>
                  <SelectContent>
                    {users.map((u) => (
                      <SelectItem key={u.id} value={u.id}>
                        {u.first_name} {u.last_name} ({u.team_name || u.role_name || 'Agent'})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <DialogFooter className="pt-2">
              <Button variant="outline" size="sm" type="button" onClick={() => setModalOpen(false)}>
                Cancel
              </Button>
              <Button size="sm" type="submit" isLoading={isSubmitting} className="font-semibold bg-primary text-xs">
                Save Task
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Quick Manage, Remarks & Synced Lead Status Modal */}
      {quickManageTask && (
        <QuickManageModal
          isOpen={!!quickManageTask}
          onClose={() => setQuickManageTask(null)}
          entityType="task"
          entity={quickManageTask}
          onSuccess={() => {
            fetchTasks({ silent: true });
          }}
        />
      )}

      {/* Hover Remarks Timeline Popover */}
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
