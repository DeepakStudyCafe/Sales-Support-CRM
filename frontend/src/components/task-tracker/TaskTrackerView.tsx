"use client";

import React, { useState, useEffect, useCallback, useRef } from 'react';
import * as XLSX from 'xlsx';
import { PageHeader } from '@/components/layout/PageHeader';
import { DataTable, ColumnDef } from '@/components/tables/DataTable';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { StatusBadge } from '@/components/shared/StatusBadge';
import { PriorityBadge } from '@/components/shared/PriorityBadge';
import { ConfirmDialog } from '@/components/shared/ConfirmDialog';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { useUrlPageState } from '@/hooks/useUrlPageState';
import { useAuth } from '@/contexts/AuthContext';
import api from '@/services/api';
import { toast } from 'sonner';
import {
  Plus,
  CheckCircle2,
  Clock,
  AlertTriangle,
  UserCheck,
  Trash2,
  ListTodo,
  CalendarDays,
  CheckCheck,
  SlidersHorizontal,
  Pencil,
  MessageSquare,
  Download,
  Undo2,
  X,
  ShieldAlert,
} from 'lucide-react';

export interface TaskTrackerViewProps {
  lockedFilter?: 'today' | 'upcoming' | 'overdue' | 'completed';
  title?: string;
  subtitle?: string;
  breadcrumbs?: Array<{ label: string; href?: string }>;
}

const TASK_CATEGORIES = [
  'General',
  'Operations',
  'Support',
  'IT & Systems',
  'HR & Admin',
  'Marketing',
  'Finance',
  'Client Delivery',
];

const TASK_PRIORITIES = ['Low', 'Medium', 'High', 'Urgent'] as const;
const TASK_STATUSES = ['Pending', 'In Progress', 'Completed', 'Cancelled'] as const;

function formatIstDateTimeParts(raw?: string | Date | null): { dateStr: string; timeStr: string } | null {
  if (!raw) return null;
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return null;
  return {
    dateStr: new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Kolkata',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    }).format(d),
    timeStr: new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    }).format(d),
  };
}

function toLocalDateTimeInputValue(raw?: string | Date | null): string {
  const base = raw ? new Date(raw) : new Date(Date.now() + 2 * 60 * 60 * 1000);
  if (Number.isNaN(base.getTime())) return '';
  const istParts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  })
    .formatToParts(base)
    .reduce<Record<string, string>>((acc, part) => {
      if (part.type !== 'literal') acc[part.type] = part.value;
      return acc;
    }, {});
  const hour = istParts.hour === '24' ? '00' : istParts.hour;
  return `${istParts.year}-${istParts.month}-${istParts.day}T${hour}:${istParts.minute}`;
}

function getIstDateOffsetYmd(offsetDays: number): string {
  const d = new Date(Date.now() + offsetDays * 86400000);
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(d);
}

const EMPTY_FORM = {
  title: '',
  description: '',
  category: 'General',
  priority: 'Medium',
  status: 'Pending',
  dueAtLocal: '',
  assignedTo: '',
  remarks: '',
};

export function TaskTrackerView({
  lockedFilter,
  title = 'Task Tracker',
  subtitle = 'Manage internal team tasks, deadlines, priorities, and completion progress',
  breadcrumbs = [
    { label: 'Task Tracker', href: '/task-tracker' },
    { label: 'All Task' },
  ],
}: TaskTrackerViewProps) {
  const { user: currentUser, isLoading: authLoading, hasPermission } = useAuth();
  const isAdminOrSuperAdmin = ['Super Admin', 'Admin'].includes(currentUser?.roleName || '');
  const canView = hasPermission('task-tracker', 'all', 'view');
  const canCreate = hasPermission('task-tracker', 'all', 'create');
  const canUpdateProgress = canView && (isAdminOrSuperAdmin || hasPermission('task-tracker', 'all', 'edit'));
  const canEdit = isAdminOrSuperAdmin && hasPermission('task-tracker', 'all', 'edit');
  const canDelete = isAdminOrSuperAdmin;

  const [activeTab, setActiveTab] = useState<'all' | 'today' | 'upcoming' | 'overdue' | 'completed'>(
    lockedFilter || 'all'
  );
  const [tasks, setTasks] = useState<any[]>([]);
  const { pagination, setPagination, urlReady, applyServerPagination } = useUrlPageState(20, 'limit');
  const [isLoading, setIsLoading] = useState(true);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [tabCounts, setTabCounts] = useState<{
    all: number;
    today: number;
    upcoming: number;
    overdue: number;
    completed: number;
  }>({
    all: 0,
    today: 0,
    upcoming: 0,
    overdue: 0,
    completed: 0,
  });

  // Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [priorityFilter, setPriorityFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [assignedToFilter, setAssignedToFilter] = useState<string>('all');
  const [datePreset, setDatePreset] = useState<string>('all');
  const [dateFrom, setDateFrom] = useState<string>('');
  const [dateTo, setDateTo] = useState<string>('');

  const [agents, setAgents] = useState<any[]>([]);

  // Create / Edit Modal
  const [formOpen, setFormOpen] = useState(false);
  const [editingTaskId, setEditingTaskId] = useState<string | null>(null);
  const [formData, setFormData] = useState({ ...EMPTY_FORM });
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Quick Note / Status Update Modal
  const [noteTask, setNoteTask] = useState<any | null>(null);
  const [noteStatus, setNoteStatus] = useState<string>('In Progress');
  const [noteText, setNoteText] = useState<string>('');
  const [isSavingNote, setIsSavingNote] = useState(false);

  // Bulk & Delete Dialogs
  const [isBulkAssignOpen, setIsBulkAssignOpen] = useState(false);
  const [targetAgentId, setTargetAgentId] = useState('');
  const [isBulkDeleteOpen, setIsBulkDeleteOpen] = useState(false);
  const [deleteTargetId, setDeleteTargetId] = useState<string | null>(null);

  const tableWrapperRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (lockedFilter) {
      setActiveTab(lockedFilter);
    }
  }, [lockedFilter]);

  useEffect(() => {
    if (!isAdminOrSuperAdmin) return;
    api
      .get('/users/assignable')
      .then((res) => {
        const list = res.data?.data || res.data || [];
        setAgents(Array.isArray(list) ? list : []);
      })
      .catch(() => {});
  }, [isAdminOrSuperAdmin]);

  const handleDatePresetChange = (preset: string) => {
    setDatePreset(preset);
    if (preset === 'all') {
      setDateFrom('');
      setDateTo('');
    } else if (preset === 'today') {
      const ymd = getIstDateOffsetYmd(0);
      setDateFrom(ymd);
      setDateTo(ymd);
    } else if (preset === 'tomorrow') {
      const ymd = getIstDateOffsetYmd(1);
      setDateFrom(ymd);
      setDateTo(ymd);
    } else if (preset === 'week') {
      setDateFrom(getIstDateOffsetYmd(0));
      setDateTo(getIstDateOffsetYmd(6));
    }
    setPagination((prev) => ({ ...prev, page: 1 }));
  };

  const buildFilterParams = useCallback(() => {
    const params: Record<string, any> = {
      filter: lockedFilter || activeTab,
    };
    if (searchQuery.trim()) params.search = searchQuery.trim();
    if (categoryFilter !== 'all') params.category = categoryFilter;
    if (priorityFilter !== 'all') params.priority = priorityFilter;
    if (statusFilter !== 'all') params.status = statusFilter;
    if (isAdminOrSuperAdmin && assignedToFilter !== 'all') params.assignedTo = assignedToFilter;
    if (dateFrom) params.dateFrom = dateFrom;
    if (dateTo) params.dateTo = dateTo;
    return params;
  }, [
    lockedFilter,
    activeTab,
    searchQuery,
    categoryFilter,
    priorityFilter,
    statusFilter,
    isAdminOrSuperAdmin,
    assignedToFilter,
    dateFrom,
    dateTo,
  ]);

  const fetchTasks = useCallback(
    async (opts?: { silent?: boolean }) => {
      if (!urlReady || authLoading || !canView) return;
      if (!opts?.silent) setIsLoading(true);
      try {
        const filterParams = buildFilterParams();
        const statsParams: Record<string, any> = { ...filterParams };
        delete statsParams.filter;

        const [listRes, statsRes] = await Promise.all([
          api.get('/task-tracker', {
            params: {
              page: pagination.page,
              limit: pagination.limit,
              ...filterParams,
            },
          }),
          api.get('/task-tracker/stats', { params: statsParams }),
        ]);

        const rows = Array.isArray(listRes.data?.data) ? listRes.data.data : [];
        const meta = listRes.data?.pagination || listRes.data?.meta?.pagination || listRes.data?.meta || {};
        setTasks(rows);
        applyServerPagination(meta, { preservePage: opts?.silent });

        const statsData = statsRes.data?.data || {};
        setTabCounts({
          all: Number(statsData.all || 0),
          today: Number(statsData.today || 0),
          upcoming: Number(statsData.upcoming || 0),
          overdue: Number(statsData.overdue || 0),
          completed: Number(statsData.completed || 0),
        });
      } catch (err: any) {
        toast.error(err?.response?.data?.message || 'Failed to load tasks');
      } finally {
        if (!opts?.silent) setIsLoading(false);
      }
    },
    [urlReady, authLoading, canView, pagination.page, pagination.limit, buildFilterParams, applyServerPagination]
  );

  useEffect(() => {
    fetchTasks();
  }, [fetchTasks]);

  const openCreateModal = () => {
    setEditingTaskId(null);
    setFormData({
      ...EMPTY_FORM,
      dueAtLocal: toLocalDateTimeInputValue(),
      assignedTo: currentUser?.id || '',
    });
    setFormOpen(true);
  };

  const openEditModal = (task: any) => {
    setEditingTaskId(task.id);
    setFormData({
      title: task.title || '',
      description: task.description || '',
      category: task.category || 'General',
      priority: task.priority || 'Medium',
      status: task.status || 'Pending',
      dueAtLocal: toLocalDateTimeInputValue(task.due_at),
      assignedTo: task.assigned_to || currentUser?.id || '',
      remarks: task.remarks || '',
    });
    setFormOpen(true);
  };

  const handleSaveTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.title.trim()) {
      toast.error('Task title is required');
      return;
    }
    if (!formData.dueAtLocal) {
      toast.error('Due date & time is required');
      return;
    }

    const dueIso = new Date(`${formData.dueAtLocal}:00+05:30`).toISOString();
    setIsSubmitting(true);
    try {
      const payload: Record<string, any> = {
        title: formData.title.trim(),
        description: formData.description.trim() || null,
        category: formData.category,
        priority: formData.priority,
        status: formData.status,
        dueAt: dueIso,
        remarks: formData.remarks.trim() || null,
      };
      if (isAdminOrSuperAdmin && formData.assignedTo) {
        payload.assignedTo = formData.assignedTo;
      }

      if (editingTaskId) {
        await api.put(`/task-tracker/${editingTaskId}`, payload);
        toast.success('Task updated successfully');
      } else {
        await api.post('/task-tracker', payload);
        toast.success('Task created successfully');
      }
      setFormOpen(false);
      await fetchTasks({ silent: true });
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to save task');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleToggleComplete = async (task: any) => {
    try {
      if (task.status === 'Completed') {
        await api.patch(`/task-tracker/${task.id}/progress`, { status: 'Pending' });
        toast.success('Task reopened');
      } else {
        await api.patch(`/task-tracker/${task.id}/complete`, {});
        toast.success('Task marked as completed');
      }
      await fetchTasks({ silent: true });
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to update task');
    }
  };

  const openNoteModal = (task: any) => {
    setNoteTask(task);
    setNoteStatus(task.status || 'In Progress');
    setNoteText(task.remarks || '');
  };

  const handleSaveNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!noteTask) return;
    setIsSavingNote(true);
    try {
      await api.patch(`/task-tracker/${noteTask.id}/progress`, {
        status: noteStatus,
        remarks: noteText.trim() || null,
      });
      toast.success('Progress note & status updated');
      setNoteTask(null);
      await fetchTasks({ silent: true });
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to update task');
    } finally {
      setIsSavingNote(false);
    }
  };

  const handleDeleteTask = async () => {
    if (!deleteTargetId) return;
    try {
      await api.delete(`/task-tracker/${deleteTargetId}`);
      toast.success('Task deleted');
      setDeleteTargetId(null);
      setSelectedIds((prev) => prev.filter((id) => id !== deleteTargetId));
      await fetchTasks({ silent: true });
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to delete task');
    }
  };

  const handleBulkAction = async (
    action: 'complete' | 'reopen' | 'assign' | 'delete',
    extra?: { assignedTo?: string }
  ) => {
    if (selectedIds.length === 0) return;
    try {
      await api.post('/task-tracker/bulk', {
        ids: selectedIds,
        action,
        assignedTo: extra?.assignedTo,
      });
      toast.success('Bulk action applied successfully');
      setSelectedIds([]);
      setIsBulkAssignOpen(false);
      setIsBulkDeleteOpen(false);
      setTargetAgentId('');
      await fetchTasks({ silent: true });
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to run bulk action');
    }
  };

  const handleExportExcel = async () => {
    try {
      const filterParams = buildFilterParams();
      const res = await api.get('/task-tracker', {
        params: { page: 1, limit: 500, ...filterParams },
      });
      const allRows = Array.isArray(res.data?.data) ? res.data.data : [];
      const rowsToExport =
        selectedIds.length > 0 ? allRows.filter((r: any) => selectedIds.includes(r.id)) : allRows;

      if (rowsToExport.length === 0) {
        toast.error('No tasks available to export');
        return;
      }

      const sheetData = rowsToExport.map((t: any, idx: number) => {
        const due = formatIstDateTimeParts(t.due_at);
        const created = formatIstDateTimeParts(t.created_at);
        const completed = formatIstDateTimeParts(t.completed_at);
        return {
          'S.No': idx + 1,
          Title: t.title || '',
          Category: t.category || 'General',
          Priority: t.priority || 'Medium',
          Status: t.status || 'Pending',
          'Due Date': due?.dateStr || '',
          'Due Time': due?.timeStr || '',
          'Assigned To': t.assigned_to_name || '',
          Team: t.assigned_to_team || '',
          'Created By': t.created_by_name || '',
          Description: t.description || '',
          Remarks: t.remarks || '',
          'Created At': created ? `${created.dateStr} ${created.timeStr}` : '',
          'Completed At': completed ? `${completed.dateStr} ${completed.timeStr}` : '',
        };
      });

      const ws = XLSX.utils.json_to_sheet(sheetData);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'Task Tracker');
      XLSX.writeFile(wb, `task_tracker_${new Date().toISOString().slice(0, 10)}.xlsx`);
      toast.success(`Exported ${rowsToExport.length} tasks`);
    } catch {
      toast.error('Failed to export tasks');
    }
  };

  const hasActiveFilters = Boolean(
    searchQuery.trim() ||
      categoryFilter !== 'all' ||
      priorityFilter !== 'all' ||
      statusFilter !== 'all' ||
      assignedToFilter !== 'all' ||
      datePreset !== 'all' ||
      dateFrom ||
      dateTo
  );

  const resetFilters = () => {
    setSearchQuery('');
    setCategoryFilter('all');
    setPriorityFilter('all');
    setStatusFilter('all');
    setAssignedToFilter('all');
    setDatePreset('all');
    setDateFrom('');
    setDateTo('');
    setPagination((prev) => ({ ...prev, page: 1 }));
  };

  const columns: ColumnDef<any>[] = [
    {
      key: 'title',
      header: 'Task Details',
      render: (row) => (
        <div className="min-w-[230px] max-w-[360px] space-y-1">
          <div className="flex items-start gap-2">
            <span className="font-semibold text-sm text-foreground leading-snug">{row.title}</span>
          </div>
          {row.description ? (
            <p className="text-xs text-muted-foreground line-clamp-2 leading-relaxed">{row.description}</p>
          ) : null}
        </div>
      ),
    },
    {
      key: 'category',
      header: 'Category',
      render: (row) => (
        <Badge
          variant="outline"
          className="text-xs font-medium bg-indigo-50/70 text-indigo-700 border-indigo-200 dark:bg-indigo-950/40 dark:text-indigo-300 dark:border-indigo-800 whitespace-nowrap"
        >
          {row.category || 'General'}
        </Badge>
      ),
    },
    {
      key: 'priority',
      header: 'Priority',
      render: (row) => <PriorityBadge priority={row.priority || 'Medium'} />,
    },
    {
      key: 'status',
      header: 'Status',
      render: (row) => {
        const isOverdue =
          row.due_at &&
          new Date(row.due_at).getTime() < Date.now() &&
          !['Completed', 'Cancelled'].includes(row.status);
        return (
          <div className="flex flex-col items-start gap-1">
            <StatusBadge status={row.status || 'Pending'} />
            {isOverdue && (
              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-rose-600 dark:text-rose-400">
                <AlertTriangle className="h-3 w-3" /> Overdue
              </span>
            )}
          </div>
        );
      },
    },
    {
      key: 'due_at',
      header: 'Due Date & Time',
      render: (row) => {
        const parts = formatIstDateTimeParts(row.due_at);
        if (!parts) return <span className="text-xs text-muted-foreground">—</span>;
        return (
          <div className="whitespace-nowrap space-y-0.5">
            <div className="text-xs font-medium text-foreground leading-tight">{parts.dateStr}</div>
            <div className="text-xs text-muted-foreground leading-tight">{parts.timeStr}</div>
          </div>
        );
      },
    },
    {
      key: 'assigned_to_name',
      header: 'Assigned Agent',
      render: (row) => (
        <div className="min-w-[150px] space-y-0.5">
          <div className="text-xs font-semibold text-foreground">
            {row.assigned_to_name || 'Unassigned'}
            {row.assigned_to_team ? (
              <span className="font-normal text-muted-foreground"> ({row.assigned_to_team})</span>
            ) : null}
          </div>
          {row.created_by_name ? (
            <div className="text-[11px] text-muted-foreground">By: {row.created_by_name}</div>
          ) : null}
        </div>
      ),
    },
    {
      key: 'remarks',
      header: 'Progress Note',
      render: (row) => (
        <div className="min-w-[160px] max-w-[240px]">
          <span className="text-xs text-muted-foreground line-clamp-2">
            {row.remarks || '—'}
          </span>
        </div>
      ),
    },
    {
      key: 'created_at',
      header: 'Created Date & Time',
      render: (row) => {
        const parts = formatIstDateTimeParts(row.created_at);
        if (!parts) return <span className="text-xs text-muted-foreground">—</span>;
        return (
          <div className="whitespace-nowrap space-y-0.5">
            <div className="text-xs font-medium text-foreground leading-tight">{parts.dateStr}</div>
            <div className="text-xs text-muted-foreground leading-tight">{parts.timeStr}</div>
          </div>
        );
      },
    },
    {
      key: 'actions',
      header: 'Actions',
      render: (row) => (
        <div className="flex items-center gap-1 whitespace-nowrap">
          {canUpdateProgress && (
            <>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => openNoteModal(row)}
                className="h-8 px-2 text-xs text-indigo-600 hover:text-indigo-700 hover:bg-indigo-50 dark:hover:bg-indigo-950/30"
                title="Update Progress Note"
              >
                <MessageSquare className="h-3.5 w-3.5" />
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => handleToggleComplete(row)}
                className={
                  row.status === 'Completed'
                    ? 'h-8 px-2 text-xs text-amber-600 hover:text-amber-700 hover:bg-amber-50 dark:hover:bg-amber-950/30'
                    : 'h-8 px-2 text-xs text-emerald-600 hover:text-emerald-700 hover:bg-emerald-50 dark:hover:bg-emerald-950/30'
                }
                title={row.status === 'Completed' ? 'Reopen task' : 'Mark complete'}
              >
                {row.status === 'Completed' ? <Undo2 className="h-3.5 w-3.5" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
              </Button>
            </>
          )}
          {canEdit && (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => openEditModal(row)}
              className="h-8 px-2 text-xs text-slate-600 hover:text-indigo-600 hover:bg-indigo-50 dark:hover:bg-indigo-950/30"
              title="Edit task"
            >
              <Pencil className="h-3.5 w-3.5" />
            </Button>
          )}
          {canDelete && (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => setDeleteTargetId(row.id)}
              className="h-8 px-2 text-xs text-rose-600 hover:text-rose-700 hover:bg-rose-50 dark:hover:bg-rose-950/30"
              title="Delete task"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </Button>
          )}
        </div>
      ),
    },
  ];

  const tabItems = [
    { key: 'all', label: 'All Task', count: tabCounts.all, icon: ListTodo },
    { key: 'today', label: "Today's Tasks", count: tabCounts.today, icon: Clock },
    { key: 'upcoming', label: 'Upcoming Tasks', count: tabCounts.upcoming, icon: CalendarDays },
    { key: 'overdue', label: 'Overdue Tasks', count: tabCounts.overdue, icon: AlertTriangle },
    { key: 'completed', label: 'Completed Tasks', count: tabCounts.completed, icon: CheckCheck },
  ] as const;

  const bulkActions = [
    ...(canUpdateProgress
      ? [
          {
            label: 'Mark Complete',
            icon: <CheckCircle2 className="h-3.5 w-3.5" />,
            onClick: () => handleBulkAction('complete'),
          },
          {
            label: 'Reopen',
            icon: <Undo2 className="h-3.5 w-3.5" />,
            variant: 'secondary' as const,
            onClick: () => handleBulkAction('reopen'),
          },
          ...(isAdminOrSuperAdmin
            ? [
                {
                  label: 'Assign Agent',
                  icon: <UserCheck className="h-3.5 w-3.5" />,
                  variant: 'secondary' as const,
                  onClick: () => setIsBulkAssignOpen(true),
                },
              ]
            : []),
        ]
      : []),
    ...(canDelete
      ? [
          {
            label: 'Delete',
            icon: <Trash2 className="h-3.5 w-3.5" />,
            variant: 'destructive' as const,
            onClick: () => setIsBulkDeleteOpen(true),
          },
        ]
      : []),
  ];

  if (!authLoading && !canView) {
    return (
      <div className="space-y-4">
        <PageHeader title={title} subtitle={subtitle} breadcrumbs={breadcrumbs} />
        <div className="rounded-xl border border-rose-200 bg-rose-50/70 p-8 text-center dark:border-rose-900 dark:bg-rose-950/30">
          <ShieldAlert className="mx-auto h-10 w-10 text-rose-500 mb-3" />
          <h3 className="text-base font-semibold text-foreground">Access Restricted</h3>
          <p className="text-sm text-muted-foreground mt-1">
            You do not have permission to access Task Tracker. Contact your administrator to grant access.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title={title}
        subtitle={subtitle}
        breadcrumbs={breadcrumbs}
        actions={
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={handleExportExcel} className="h-9 gap-1.5 text-xs">
              <Download className="h-3.5 w-3.5" />
              {selectedIds.length > 0 ? `Export (${selectedIds.length})` : 'Export Excel'}
            </Button>
            {canCreate && (
              <Button size="sm" onClick={openCreateModal} className="h-9 gap-1.5 bg-indigo-600 hover:bg-indigo-700 text-white">
                <Plus className="h-4 w-4" />
                Create Task
              </Button>
            )}
          </div>
        }
      />

      {!lockedFilter && (
        <div className="flex flex-wrap items-center gap-2">
          {tabItems.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => {
                  setActiveTab(tab.key);
                  setPagination((prev) => ({ ...prev, page: 1 }));
                }}
                className={`inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                  active
                    ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm'
                    : 'bg-card text-muted-foreground border-border hover:bg-muted/60 hover:text-foreground'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{tab.label}</span>
                <span
                  className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${
                    active ? 'bg-white/20 text-white' : 'bg-muted text-foreground'
                  }`}
                >
                  {tab.count}
                </span>
              </button>
            );
          })}
        </div>
      )}

      <DataTable
        columns={columns}
        data={tasks}
        pagination={pagination}
        isLoading={isLoading}
        onPageChange={(page) => setPagination((prev) => ({ ...prev, page }))}
        onLimitChange={(limit) => setPagination((prev) => ({ ...prev, page: 1, limit }))}
        selectedIds={selectedIds}
        onSelectChange={setSelectedIds}
        bulkActions={bulkActions}
        tableWrapperRef={tableWrapperRef}
        tableWrapperClassName="max-h-[calc(100vh-300px)] min-h-[380px] overflow-auto"
        search={{
          value: searchQuery,
          onChange: (value) => {
            setSearchQuery(value);
            setPagination((prev) => ({ ...prev, page: 1 }));
          },
          placeholder: 'Search task title, category, description, or note...',
        }}
        filterSlot={
          <div className="flex flex-wrap items-center gap-2">
            <SlidersHorizontal className="h-3.5 w-3.5 text-muted-foreground hidden sm:block" />
            <Select
              value={categoryFilter}
              onValueChange={(v) => {
                setCategoryFilter(v);
                setPagination((prev) => ({ ...prev, page: 1 }));
              }}
            >
              <SelectTrigger className="h-9 w-[140px] text-xs">
                <SelectValue placeholder="Category" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Categories</SelectItem>
                {TASK_CATEGORIES.map((c) => (
                  <SelectItem key={c} value={c}>
                    {c}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            <Select
              value={priorityFilter}
              onValueChange={(v) => {
                setPriorityFilter(v);
                setPagination((prev) => ({ ...prev, page: 1 }));
              }}
            >
              <SelectTrigger className="h-9 w-[130px] text-xs">
                <SelectValue placeholder="Priority" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Priorities</SelectItem>
                {TASK_PRIORITIES.map((p) => (
                  <SelectItem key={p} value={p}>
                    {p}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            <Select
              value={statusFilter}
              onValueChange={(v) => {
                setStatusFilter(v);
                setPagination((prev) => ({ ...prev, page: 1 }));
              }}
            >
              <SelectTrigger className="h-9 w-[135px] text-xs">
                <SelectValue placeholder="Status" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Statuses</SelectItem>
                {TASK_STATUSES.map((s) => (
                  <SelectItem key={s} value={s}>
                    {s}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            {isAdminOrSuperAdmin && (
              <Select
                value={assignedToFilter}
                onValueChange={(v) => {
                  setAssignedToFilter(v);
                  setPagination((prev) => ({ ...prev, page: 1 }));
                }}
              >
                <SelectTrigger className="h-9 w-[165px] text-xs">
                  <SelectValue placeholder="All Agents" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Agents</SelectItem>
                  {agents.map((a) => (
                    <SelectItem key={a.id} value={a.id}>
                      {`${a.first_name || ''} ${a.last_name || ''}`.trim()}
                      {a.team_name || a.role_name ? ` (${a.team_name || a.role_name})` : ''}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}

            <Select value={datePreset} onValueChange={handleDatePresetChange}>
              <SelectTrigger className="h-9 w-[130px] text-xs">
                <SelectValue placeholder="Due Window" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Dates</SelectItem>
                <SelectItem value="today">Today</SelectItem>
                <SelectItem value="tomorrow">Tomorrow</SelectItem>
                <SelectItem value="week">Next 7 Days</SelectItem>
              </SelectContent>
            </Select>

            {hasActiveFilters && (
              <Button variant="ghost" size="sm" onClick={resetFilters} className="h-9 px-2.5 text-xs gap-1">
                <X className="h-3.5 w-3.5" />
                Clear
              </Button>
            )}
          </div>
        }
        emptyState={{
          icon: ListTodo,
          title: 'No tasks found',
          description: 'Create an internal task to track team deliverables and deadlines.',
          ...(canCreate ? { actionLabel: 'Create Task', onAction: openCreateModal } : {}),
        }}
      />

      {/* Create / Edit Task Dialog */}
      <Dialog open={formOpen} onOpenChange={setFormOpen}>
        <DialogContent className="sm:max-w-[540px]">
          <DialogHeader>
            <DialogTitle>{editingTaskId ? 'Edit Task' : 'Create Internal Task'}</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSaveTask} className="space-y-4">
            <div className="space-y-1.5">
              <Label>Task Title *</Label>
              <Input
                value={formData.title}
                onChange={(e) => setFormData((prev) => ({ ...prev, title: e.target.value }))}
                placeholder="e.g., Audit server SSL certificates or prepare onboarding deck"
                required
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>Category</Label>
                <Select
                  value={formData.category}
                  onValueChange={(v) => setFormData((prev) => ({ ...prev, category: v }))}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {TASK_CATEGORIES.map((c) => (
                      <SelectItem key={c} value={c}>
                        {c}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label>Priority</Label>
                <Select
                  value={formData.priority}
                  onValueChange={(v) => setFormData((prev) => ({ ...prev, priority: v }))}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {TASK_PRIORITIES.map((p) => (
                      <SelectItem key={p} value={p}>
                        {p}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>Due Date & Time (IST) *</Label>
                <Input
                  type="datetime-local"
                  value={formData.dueAtLocal}
                  onChange={(e) => setFormData((prev) => ({ ...prev, dueAtLocal: e.target.value }))}
                  required
                />
              </div>

              <div className="space-y-1.5">
                <Label>Status</Label>
                <Select
                  value={formData.status}
                  onValueChange={(v) => setFormData((prev) => ({ ...prev, status: v }))}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {TASK_STATUSES.map((s) => (
                      <SelectItem key={s} value={s}>
                        {s}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            {isAdminOrSuperAdmin && (
              <div className="space-y-1.5">
                <Label>Assign To</Label>
                <Select
                  value={formData.assignedTo || currentUser?.id || ''}
                  onValueChange={(v) => setFormData((prev) => ({ ...prev, assignedTo: v }))}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Select team member" />
                  </SelectTrigger>
                  <SelectContent>
                    {agents.map((a) => (
                      <SelectItem key={a.id} value={a.id}>
                        {`${a.first_name || ''} ${a.last_name || ''}`.trim()}
                        {a.team_name || a.role_name ? ` (${a.team_name || a.role_name})` : ''}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}

            <div className="space-y-1.5">
              <Label>Description / Work Details</Label>
              <Textarea
                rows={3}
                value={formData.description}
                onChange={(e) => setFormData((prev) => ({ ...prev, description: e.target.value }))}
                placeholder="Describe deliverables or instructions..."
              />
            </div>

            <div className="space-y-1.5">
              <Label>Progress Note / Remarks</Label>
              <Textarea
                rows={2}
                value={formData.remarks}
                onChange={(e) => setFormData((prev) => ({ ...prev, remarks: e.target.value }))}
                placeholder="Optional initial note or update..."
              />
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setFormOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={isSubmitting} className="bg-indigo-600 hover:bg-indigo-700 text-white">
                {isSubmitting ? 'Saving...' : editingTaskId ? 'Update Task' : 'Create Task'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Quick Note / Status Update Modal */}
      <Dialog open={Boolean(noteTask)} onOpenChange={(open) => !open && setNoteTask(null)}>
        <DialogContent className="sm:max-w-[440px]">
          <DialogHeader>
            <DialogTitle>Update Task Status & Notes</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSaveNote} className="space-y-4">
            <div className="rounded-lg bg-muted/50 px-3 py-2 text-xs font-medium text-foreground">
              {noteTask?.title}
            </div>
            <div className="space-y-1.5">
              <Label>Status</Label>
              <Select value={noteStatus} onValueChange={setNoteStatus}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {TASK_STATUSES.map((s) => (
                    <SelectItem key={s} value={s}>
                      {s}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Progress Note / Remarks</Label>
              <Textarea
                rows={3}
                value={noteText}
                onChange={(e) => setNoteText(e.target.value)}
                placeholder="Enter task update or blocker notes..."
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setNoteTask(null)}>
                Cancel
              </Button>
              <Button type="submit" disabled={isSavingNote} className="bg-indigo-600 hover:bg-indigo-700 text-white">
                {isSavingNote ? 'Saving...' : 'Save Update'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Bulk Assign Dialog */}
      <Dialog open={isBulkAssignOpen} onOpenChange={setIsBulkAssignOpen}>
        <DialogContent className="sm:max-w-[400px]">
          <DialogHeader>
            <DialogTitle>Assign Selected Tasks ({selectedIds.length})</DialogTitle>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <Label>Select Agent</Label>
            <Select value={targetAgentId} onValueChange={setTargetAgentId}>
              <SelectTrigger>
                <SelectValue placeholder="Choose assignee" />
              </SelectTrigger>
              <SelectContent>
                {agents.map((a) => (
                  <SelectItem key={a.id} value={a.id}>
                    {`${a.first_name || ''} ${a.last_name || ''}`.trim()}
                    {a.team_name || a.role_name ? ` (${a.team_name || a.role_name})` : ''}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setIsBulkAssignOpen(false)}>
              Cancel
            </Button>
            <Button
              disabled={!targetAgentId}
              onClick={() => handleBulkAction('assign', { assignedTo: targetAgentId })}
              className="bg-indigo-600 hover:bg-indigo-700 text-white"
            >
              Assign Tasks
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Single Delete Confirmation */}
      <ConfirmDialog
        open={Boolean(deleteTargetId)}
        onOpenChange={(open) => !open && setDeleteTargetId(null)}
        title="Delete Task"
        description="Are you sure you want to delete this task? This action cannot be undone."
        confirmLabel="Delete"
        variant="destructive"
        onConfirm={handleDeleteTask}
      />

      {/* Bulk Delete Confirmation */}
      <ConfirmDialog
        open={isBulkDeleteOpen}
        onOpenChange={setIsBulkDeleteOpen}
        title="Delete Selected Tasks"
        description={`Are you sure you want to delete ${selectedIds.length} selected task(s)?`}
        confirmLabel="Delete All"
        variant="destructive"
        onConfirm={() => handleBulkAction('delete')}
      />
    </div>
  );
}
