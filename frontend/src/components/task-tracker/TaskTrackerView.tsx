"use client";

import React, { useState, useEffect, useCallback, useRef } from 'react';
import * as XLSX from 'xlsx';
import { PageHeader } from '@/components/layout/PageHeader';
import { DataTable, ColumnDef } from '@/components/tables/DataTable';
import { TablePagination } from '@/components/tables/TablePagination';
import { BulkActionToolbar } from '@/components/shared/BulkActionToolbar';
import { Checkbox } from '@/components/ui/checkbox';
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
  LayoutGrid,
  Table2,
  Search,
  Calendar,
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

function getIstMonthStartYmd(): string {
  const nowStr = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
  return `${nowStr.slice(0, 7)}-01`;
}

interface CardColorTheme {
  cardBorder: string;
  hoverBorder: string;
  badge: string;
  avatar: string;
  noteBar: string;
  softPanel: string;
}

const CATEGORY_CARD_THEMES: Record<string, CardColorTheme> = {
  Operations: {
    cardBorder: 'border-indigo-300 dark:border-indigo-800/80',
    hoverBorder: 'hover:border-indigo-500 dark:hover:border-indigo-500',
    badge: 'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-950/40 dark:text-indigo-300 dark:border-indigo-800',
    avatar: 'bg-indigo-600 text-white',
    noteBar: 'bg-indigo-500',
    softPanel: 'bg-indigo-50/60 border-indigo-100 dark:bg-indigo-950/25 dark:border-indigo-900/50',
  },
  Support: {
    cardBorder: 'border-emerald-300 dark:border-emerald-800/80',
    hoverBorder: 'hover:border-emerald-500 dark:hover:border-emerald-500',
    badge: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800',
    avatar: 'bg-emerald-600 text-white',
    noteBar: 'bg-emerald-500',
    softPanel: 'bg-emerald-50/60 border-emerald-100 dark:bg-emerald-950/25 dark:border-emerald-900/50',
  },
  'IT & Systems': {
    cardBorder: 'border-sky-300 dark:border-sky-800/80',
    hoverBorder: 'hover:border-sky-500 dark:hover:border-sky-500',
    badge: 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/40 dark:text-sky-300 dark:border-sky-800',
    avatar: 'bg-sky-600 text-white',
    noteBar: 'bg-sky-500',
    softPanel: 'bg-sky-50/60 border-sky-100 dark:bg-sky-950/25 dark:border-sky-900/50',
  },
  'HR & Admin': {
    cardBorder: 'border-violet-300 dark:border-violet-800/80',
    hoverBorder: 'hover:border-violet-500 dark:hover:border-violet-500',
    badge: 'bg-violet-50 text-violet-700 border-violet-200 dark:bg-violet-950/40 dark:text-violet-300 dark:border-violet-800',
    avatar: 'bg-violet-600 text-white',
    noteBar: 'bg-violet-500',
    softPanel: 'bg-violet-50/60 border-violet-100 dark:bg-violet-950/25 dark:border-violet-900/50',
  },
  Marketing: {
    cardBorder: 'border-rose-300 dark:border-rose-800/80',
    hoverBorder: 'hover:border-rose-500 dark:hover:border-rose-500',
    badge: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800',
    avatar: 'bg-rose-600 text-white',
    noteBar: 'bg-rose-500',
    softPanel: 'bg-rose-50/60 border-rose-100 dark:bg-rose-950/25 dark:border-rose-900/50',
  },
  Finance: {
    cardBorder: 'border-amber-300 dark:border-amber-800/80',
    hoverBorder: 'hover:border-amber-500 dark:hover:border-amber-500',
    badge: 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800',
    avatar: 'bg-amber-600 text-white',
    noteBar: 'bg-amber-500',
    softPanel: 'bg-amber-50/60 border-amber-100 dark:bg-amber-950/25 dark:border-amber-900/50',
  },
  'Client Delivery': {
    cardBorder: 'border-teal-300 dark:border-teal-800/80',
    hoverBorder: 'hover:border-teal-500 dark:hover:border-teal-500',
    badge: 'bg-teal-50 text-teal-700 border-teal-200 dark:bg-teal-950/40 dark:text-teal-300 dark:border-teal-800',
    avatar: 'bg-teal-600 text-white',
    noteBar: 'bg-teal-500',
    softPanel: 'bg-teal-50/60 border-teal-100 dark:bg-teal-950/25 dark:border-teal-900/50',
  },
  General: {
    cardBorder: 'border-blue-300 dark:border-blue-800/80',
    hoverBorder: 'hover:border-blue-500 dark:hover:border-blue-500',
    badge: 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/40 dark:text-blue-300 dark:border-blue-800',
    avatar: 'bg-blue-600 text-white',
    noteBar: 'bg-blue-500',
    softPanel: 'bg-blue-50/60 border-blue-100 dark:bg-blue-950/25 dark:border-blue-900/50',
  },
};

function getCategoryCardTheme(category?: string): CardColorTheme {
  return CATEGORY_CARD_THEMES[category || 'General'] || CATEGORY_CARD_THEMES.General;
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

  // View mode (Table vs Cards)
  const [viewMode, setViewMode] = useState<'table' | 'cards'>('table');

  // Filters
  const [showFilters, setShowFilters] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [assignedToFilter, setAssignedToFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [dateField, setDateField] = useState<'created_at' | 'due_at' | 'both'>('created_at');
  const [datePreset, setDatePreset] = useState<string>('all');
  const [dateFrom, setDateFrom] = useState<string>('');
  const [dateTo, setDateTo] = useState<string>('');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');

  const [employees, setEmployees] = useState<any[]>([]);

  // Hover Progress Note Popover
  const [hoveredNote, setHoveredNote] = useState<{
    task: any;
    top: number;
    left: number;
    placeAbove: boolean;
  } | null>(null);
  const hoverNoteTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (hoverNoteTimerRef.current) clearTimeout(hoverNoteTimerRef.current);
    };
  }, []);

  const cancelCloseHoverNote = useCallback(() => {
    if (hoverNoteTimerRef.current) {
      clearTimeout(hoverNoteTimerRef.current);
      hoverNoteTimerRef.current = null;
    }
  }, []);

  const scheduleCloseHoverNote = useCallback(() => {
    cancelCloseHoverNote();
    hoverNoteTimerRef.current = setTimeout(() => {
      setHoveredNote(null);
    }, 150);
  }, [cancelCloseHoverNote]);

  const openHoverNote = useCallback(
    (e: React.MouseEvent<HTMLElement>, task: any) => {
      if (!String(task?.remarks || '').trim()) return;
      cancelCloseHoverNote();
      const rect = e.currentTarget.getBoundingClientRect();
      const cardWidth = 360;
      const left = Math.max(12, Math.min(rect.left, window.innerWidth - cardWidth - 16));
      const spaceBelow = window.innerHeight - rect.bottom;
      const placeAbove = spaceBelow < 250 && rect.top > 250;
      const top = placeAbove ? rect.top - 8 : rect.bottom + 8;
      setHoveredNote({ task, top, left, placeAbove });
    },
    [cancelCloseHoverNote]
  );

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
  const [targetEmployeeId, setTargetEmployeeId] = useState('');
  const [isBulkDeleteOpen, setIsBulkDeleteOpen] = useState(false);
  const [deleteTargetId, setDeleteTargetId] = useState<string | null>(null);

  const tableWrapperRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (lockedFilter) {
      setActiveTab(lockedFilter);
    }
  }, [lockedFilter]);

  useEffect(() => {
    if (!canCreate && !isAdminOrSuperAdmin) return;
    api
      .get('/users/assignable')
      .then((res) => {
        const list = res.data?.data || res.data || [];
        setEmployees(Array.isArray(list) ? list : []);
      })
      .catch(() => {});
  }, [canCreate, isAdminOrSuperAdmin]);

  const handleDatePresetChange = (preset: string) => {
    setDatePreset(preset);
    if (preset === 'all') {
      setDateFrom('');
      setDateTo('');
    } else if (preset === 'today') {
      const ymd = getIstDateOffsetYmd(0);
      setDateFrom(ymd);
      setDateTo(ymd);
    } else if (preset === 'yesterday') {
      const ymd = getIstDateOffsetYmd(-1);
      setDateFrom(ymd);
      setDateTo(ymd);
    } else if (preset === 'tomorrow') {
      const ymd = getIstDateOffsetYmd(1);
      setDateFrom(ymd);
      setDateTo(ymd);
    } else if (preset === 'last7') {
      setDateFrom(getIstDateOffsetYmd(-6));
      setDateTo(getIstDateOffsetYmd(0));
    } else if (preset === 'week') {
      setDateFrom(getIstDateOffsetYmd(0));
      setDateTo(getIstDateOffsetYmd(6));
    } else if (preset === 'this_month') {
      setDateFrom(getIstMonthStartYmd());
      setDateTo(getIstDateOffsetYmd(0));
    }
    setPagination((prev) => ({ ...prev, page: 1 }));
  };

  const buildFilterParams = useCallback(() => {
    const params: Record<string, any> = {
      filter: lockedFilter || activeTab,
    };
    if (searchQuery.trim()) params.search = searchQuery.trim();
    if (categoryFilter !== 'all') params.category = categoryFilter;
    if (statusFilter !== 'all') params.status = statusFilter;
    if (isAdminOrSuperAdmin && assignedToFilter !== 'all') params.assignedTo = assignedToFilter;
    if (dateFrom || dateTo) params.dateField = dateField;
    if (dateFrom) params.dateFrom = dateFrom;
    if (dateTo) params.dateTo = dateTo;
    return params;
  }, [
    lockedFilter,
    activeTab,
    searchQuery,
    categoryFilter,
    statusFilter,
    isAdminOrSuperAdmin,
    assignedToFilter,
    dateField,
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
      if (formData.assignedTo) {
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
      setTargetEmployeeId('');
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

  const activeFilterCount =
    (isAdminOrSuperAdmin && assignedToFilter !== 'all' ? 1 : 0) +
    (statusFilter !== 'all' ? 1 : 0) +
    (categoryFilter !== 'all' ? 1 : 0) +
    (datePreset !== 'all' || dateFrom || dateTo ? 1 : 0);

  const hasActiveFilters = Boolean(searchQuery.trim() || activeFilterCount > 0);

  const resetFilters = () => {
    setSearchQuery('');
    setCategoryFilter('all');
    setStatusFilter('all');
    setAssignedToFilter('all');
    setDateField('created_at');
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
        <div className="min-w-[230px] max-w-[340px] space-y-1">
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
      key: 'assigned_to_name',
      header: 'Assigned Employees',
      render: (row) => (
        <div className="min-w-[155px] space-y-0.5">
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
      key: 'remarks',
      header: 'Progress Note',
      render: (row) => {
        const noteStr = String(row.remarks || '').trim();
        if (!noteStr) {
          return <span className="text-xs text-muted-foreground/70">—</span>;
        }
        return (
          <div
            className="min-w-[160px] max-w-[235px] cursor-default"
            onMouseEnter={(e) => openHoverNote(e, row)}
            onMouseLeave={scheduleCloseHoverNote}
          >
            <div className="flex items-center gap-1.5 text-xs text-foreground/90 hover:text-indigo-600 dark:hover:text-indigo-400 transition-colors">
              <span className="w-0.5 h-3.5 rounded-full bg-indigo-500/80 shrink-0" />
              <span className="truncate leading-snug">{noteStr}</span>
            </div>
          </div>
        );
      },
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
                  label: 'Assign Employees',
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

  const filterControls = (
    <div className="flex flex-wrap items-center gap-2">
      <SlidersHorizontal className="h-3.5 w-3.5 text-muted-foreground hidden sm:block" />

      {isAdminOrSuperAdmin && (
        <Select
          value={assignedToFilter}
          onValueChange={(v) => {
            setAssignedToFilter(v);
            setPagination((prev) => ({ ...prev, page: 1 }));
          }}
        >
          <SelectTrigger className="h-9 w-[170px] text-xs">
            <SelectValue placeholder="All Employees" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Employees</SelectItem>
            {employees.map((a) => (
              <SelectItem key={a.id} value={a.id}>
                {`${a.first_name || ''} ${a.last_name || ''}`.trim()}
                {a.team_name || a.role_name ? ` (${a.team_name || a.role_name})` : ''}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}

      <Select
        value={statusFilter}
        onValueChange={(v) => {
          setStatusFilter(v);
          setPagination((prev) => ({ ...prev, page: 1 }));
        }}
      >
        <SelectTrigger className="h-9 w-[135px] text-xs">
          <SelectValue placeholder="All Status" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="all">All Status</SelectItem>
          {TASK_STATUSES.map((s) => (
            <SelectItem key={s} value={s}>
              {s}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>

      <Select
        value={dateField}
        onValueChange={(v: 'both' | 'due_at' | 'created_at') => {
          setDateField(v);
          if (dateFrom || dateTo) {
            setPagination((prev) => ({ ...prev, page: 1 }));
          }
        }}
      >
        <SelectTrigger className="h-9 w-[165px] text-xs">
          <SelectValue placeholder="Date Type" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="both">Created &amp; Due Dates</SelectItem>
          <SelectItem value="due_at">Due Date &amp; Time</SelectItem>
          <SelectItem value="created_at">Created Date &amp; Time</SelectItem>
        </SelectContent>
      </Select>

      <Select value={datePreset} onValueChange={handleDatePresetChange}>
        <SelectTrigger className="h-9 w-[135px] text-xs">
          <SelectValue placeholder="All Dates" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="all">All Dates</SelectItem>
          <SelectItem value="today">Today</SelectItem>
          <SelectItem value="yesterday">Yesterday</SelectItem>
          <SelectItem value="tomorrow">Tomorrow</SelectItem>
          <SelectItem value="last7">Last 7 Days</SelectItem>
          <SelectItem value="week">Next 7 Days</SelectItem>
          <SelectItem value="this_month">This Month</SelectItem>
          <SelectItem value="custom">Custom Range</SelectItem>
        </SelectContent>
      </Select>

      <div className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-background px-2 h-9">
        <Calendar className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
        <input
          type="date"
          value={dateFrom}
          onChange={(e) => {
            const val = e.target.value;
            setDateFrom(val);
            setDatePreset(val || dateTo ? 'custom' : 'all');
            setPagination((prev) => ({ ...prev, page: 1 }));
          }}
          className="bg-transparent text-xs text-foreground focus:outline-none w-[112px]"
          aria-label="From date"
        />
        <span className="text-[11px] text-muted-foreground">to</span>
        <input
          type="date"
          value={dateTo}
          onChange={(e) => {
            const val = e.target.value;
            setDateTo(val);
            setDatePreset(dateFrom || val ? 'custom' : 'all');
            setPagination((prev) => ({ ...prev, page: 1 }));
          }}
          className="bg-transparent text-xs text-foreground focus:outline-none w-[112px]"
          aria-label="To date"
        />
      </div>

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
    </div>
  );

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

      <div className="flex flex-wrap items-center justify-between gap-2">
        {!lockedFilter ? (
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
        ) : (
          <div />
        )}

        {/* Layout Switcher Icons (Far Right of Tabs Bar) */}
        <div className="inline-flex items-center gap-1 rounded-lg border border-border bg-card p-1 shadow-xs ml-auto">
          <button
            type="button"
            onClick={() => setViewMode('table')}
            className={`inline-flex items-center justify-center rounded-md p-1.5 transition-all duration-200 ${
              viewMode === 'table'
                ? 'bg-indigo-600 text-white shadow-xs'
                : 'text-muted-foreground hover:bg-muted/70 hover:text-foreground'
            }`}
            title="Table View"
            aria-label="Table View"
          >
            <Table2 className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => setViewMode('cards')}
            className={`inline-flex items-center justify-center rounded-md p-1.5 transition-all duration-200 ${
              viewMode === 'cards'
                ? 'bg-indigo-600 text-white shadow-xs'
                : 'text-muted-foreground hover:bg-muted/70 hover:text-foreground'
            }`}
            title="Cards View"
            aria-label="Cards View"
          >
            <LayoutGrid className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Unified Search + Collapsible Filters Section */}
      <div className="rounded-xl border border-border bg-card p-2.5 shadow-xs space-y-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-full sm:w-80 shrink-0">
            <Search className="h-3.5 w-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setPagination((prev) => ({ ...prev, page: 1 }));
              }}
              placeholder="Search task title, category, description, or note..."
              className="pl-8 h-9 text-xs bg-background"
            />
          </div>

          <Button
            type="button"
            size="sm"
            onClick={() => setShowFilters((prev) => !prev)}
            className={`h-9 px-3 text-xs gap-1.5 font-medium transition-colors shadow-xs ${
              showFilters
                ? 'bg-blue-700 hover:bg-blue-800 text-white border border-blue-700'
                : 'bg-blue-600 hover:bg-blue-700 text-white border border-blue-600'
            }`}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            <span>Filters</span>
            {activeFilterCount > 0 && (
              <span className="ml-0.5 rounded-full px-1.5 py-0.2 text-[10px] font-bold bg-white/20 text-white">
                {activeFilterCount}
              </span>
            )}
          </Button>

          {hasActiveFilters && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={resetFilters}
              className="h-9 px-2.5 text-xs gap-1 text-rose-600 hover:text-rose-700 hover:bg-rose-50 dark:hover:bg-rose-950/30"
            >
              <X className="h-3.5 w-3.5" />
              Clear
            </Button>
          )}
        </div>

        {showFilters && (
          <div className="pt-2.5 border-t border-border/70 animate-in fade-in-0 slide-in-from-top-1 duration-150">
            {filterControls}
          </div>
        )}
      </div>

      {viewMode === 'table' ? (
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
          hideToolbar={true}
          emptyState={{
            icon: ListTodo,
            title: 'No tasks found',
            description: 'Create an internal task to track team deliverables and deadlines.',
            ...(canCreate ? { actionLabel: 'Create Task', onAction: openCreateModal } : {}),
          }}
        />
      ) : (
        <div className="space-y-3">
          {selectedIds.length > 0 && bulkActions.length > 0 && (
            <BulkActionToolbar
              selectedCount={selectedIds.length}
              onClearSelection={() => setSelectedIds([])}
              actions={bulkActions}
            />
          )}

          {isLoading ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-5 gap-2.5">
              {Array.from({ length: 10 }).map((_, idx) => (
                <div
                  key={idx}
                  className="h-36 rounded-lg border border-border bg-card animate-pulse p-2.5 space-y-2"
                >
                  <div className="flex justify-between">
                    <div className="h-4 w-14 rounded-full bg-muted" />
                    <div className="h-4 w-12 rounded-full bg-muted" />
                  </div>
                  <div className="h-3 w-3/4 rounded bg-muted" />
                  <div className="h-6 w-full rounded-md bg-muted" />
                </div>
              ))}
            </div>
          ) : tasks.length === 0 ? (
            <div className="rounded-xl border border-border bg-card p-10 text-center space-y-2">
              <ListTodo className="h-10 w-10 mx-auto text-muted-foreground/50" />
              <p className="text-sm font-semibold text-foreground">No tasks found</p>
              <p className="text-xs text-muted-foreground">
                Create an internal task to track team deliverables and deadlines.
              </p>
              {canCreate && (
                <Button
                  size="sm"
                  onClick={openCreateModal}
                  className="mt-2 bg-indigo-600 hover:bg-indigo-700 text-white"
                >
                  <Plus className="h-4 w-4 mr-1" /> Create Task
                </Button>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-5 gap-2.5">
              {tasks.map((row) => {
                const theme = getCategoryCardTheme(row.category);
                const isOverdue =
                  row.due_at &&
                  new Date(row.due_at).getTime() < Date.now() &&
                  !['Completed', 'Cancelled'].includes(row.status);
                const dueParts = formatIstDateTimeParts(row.due_at);
                const createdParts = formatIstDateTimeParts(row.created_at);
                const assigneeName = row.assigned_to_name || 'Unassigned';
                const initials = assigneeName
                  .split(/\s+/)
                  .filter(Boolean)
                  .slice(0, 2)
                  .map((p: string) => p[0]?.toUpperCase())
                  .join('') || 'E';
                const isSelected = selectedIds.includes(row.id);

                return (
                  <div
                    key={row.id}
                    className={`group relative flex flex-col justify-between rounded-lg border-[1.5px] ${theme.cardBorder} ${theme.hoverBorder} bg-card p-2.5 shadow-xs transition-all duration-300 ease-out hover:-translate-y-1 hover:shadow-md animate-in fade-in-0 zoom-in-95 ${
                      isSelected ? 'ring-2 ring-indigo-500 border-indigo-500' : ''
                    }`}
                  >
                    <div className="space-y-1.5">
                      {/* Card Top Strip: Checkbox, Category, Priority, Status */}
                      <div className="flex items-start justify-between gap-1">
                        <div className="flex items-center gap-1 flex-wrap min-w-0">
                          <Checkbox
                            checked={isSelected}
                            onCheckedChange={(checked) => {
                              if (checked) {
                                setSelectedIds((prev) => (prev.includes(row.id) ? prev : [...prev, row.id]));
                              } else {
                                setSelectedIds((prev) => prev.filter((id) => id !== row.id));
                              }
                            }}
                            aria-label={`Select ${row.title}`}
                          />
                          <span
                            className={`inline-flex items-center px-1.5 py-0.2 rounded border text-[9.5px] font-semibold transition-transform duration-200 group-hover:scale-[1.03] ${theme.badge}`}
                          >
                            {row.category || 'General'}
                          </span>
                          <PriorityBadge priority={row.priority || 'Medium'} />
                        </div>

                        <div className="flex flex-col items-end gap-0.5 shrink-0">
                          <StatusBadge status={row.status || 'Pending'} />
                          {isOverdue && (
                            <span className="inline-flex items-center gap-0.5 px-1 py-0.2 rounded bg-rose-50 text-rose-700 border border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800 text-[9px] font-semibold">
                              <AlertTriangle className="h-2.5 w-2.5" /> Overdue
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Title & Description */}
                      <div>
                        <h3 className="text-xs font-semibold text-foreground leading-snug line-clamp-1 group-hover:text-indigo-600 dark:group-hover:text-indigo-400 transition-colors duration-200">
                          {row.title}
                        </h3>
                        {row.description ? (
                          <p className="text-[10.5px] text-muted-foreground line-clamp-1 leading-tight mt-0.5">
                            {row.description}
                          </p>
                        ) : null}
                      </div>

                      {/* Assigned Employee Chip */}
                      <div className={`flex items-center gap-1.5 rounded-md border px-1.5 py-1 ${theme.softPanel}`}>
                        <span
                          className={`inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-[8.5px] font-bold transition-transform duration-200 group-hover:scale-105 ${theme.avatar}`}
                        >
                          {initials}
                        </span>
                        <div className="min-w-0 flex-1 flex items-baseline gap-1">
                          <span className="text-[10.5px] font-semibold text-foreground truncate">
                            {assigneeName}
                          </span>
                          {row.assigned_to_team && (
                            <span className="text-[9.5px] text-muted-foreground truncate">
                              ({row.assigned_to_team})
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Due & Created Timestamps */}
                      <div className="grid grid-cols-2 gap-1 text-[10px]">
                        <div className="rounded border border-border/60 bg-muted/30 px-1.5 py-1">
                          <span className="block text-[9px] font-semibold uppercase tracking-wide text-muted-foreground">
                            Due
                          </span>
                          <span className={`font-semibold ${isOverdue ? 'text-rose-600 dark:text-rose-400' : 'text-foreground'}`}>
                            {dueParts ? `${dueParts.dateStr}` : '—'}
                          </span>
                          {dueParts && (
                            <span className="block text-[9px] text-muted-foreground">
                              {dueParts.timeStr}
                            </span>
                          )}
                        </div>
                        <div className="rounded border border-border/60 bg-muted/30 px-1.5 py-1">
                          <span className="block text-[9px] font-semibold uppercase tracking-wide text-muted-foreground">
                            Created
                          </span>
                          <span className="font-semibold text-foreground">
                            {createdParts ? `${createdParts.dateStr}` : '—'}
                          </span>
                          {createdParts && (
                            <span className="block text-[9px] text-muted-foreground">
                              {createdParts.timeStr}
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Progress Note Preview (Hover for full note) */}
                      {String(row.remarks || '').trim() ? (
                        <div
                          className="flex items-center gap-1 rounded border border-border/70 bg-muted/35 px-1.5 py-1 text-[10.5px] text-foreground/90 cursor-default hover:border-indigo-300 dark:hover:border-indigo-700 transition-colors"
                          onMouseEnter={(e) => openHoverNote(e, row)}
                          onMouseLeave={scheduleCloseHoverNote}
                        >
                          <span className={`w-0.5 h-3 rounded-full shrink-0 ${theme.noteBar}`} />
                          <span className="truncate">{row.remarks}</span>
                        </div>
                      ) : null}
                    </div>

                    {/* Card Footer */}
                    <div className="mt-1.5 pt-1.5 border-t border-border/70 flex items-center justify-between gap-1">
                      <span className="text-[9.5px] text-muted-foreground truncate">
                        {row.created_by_name ? `By: ${row.created_by_name}` : 'Internal Task'}
                      </span>
                      <div className="flex items-center gap-0.5 shrink-0">
                        {canUpdateProgress && (
                          <>
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => openNoteModal(row)}
                              className="h-5 w-5 p-0 text-indigo-600 hover:text-indigo-700 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 transition-transform duration-150 hover:scale-110"
                              title="Update Progress Note"
                            >
                              <MessageSquare className="h-3 w-3" />
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => handleToggleComplete(row)}
                              className={`h-5 w-5 p-0 transition-transform duration-150 hover:scale-110 ${
                                row.status === 'Completed'
                                  ? 'text-amber-600 hover:text-amber-700 hover:bg-amber-50 dark:hover:bg-amber-950/40'
                                  : 'text-emerald-600 hover:text-emerald-700 hover:bg-emerald-50 dark:hover:bg-emerald-950/40'
                              }`}
                              title={row.status === 'Completed' ? 'Reopen task' : 'Mark complete'}
                            >
                              {row.status === 'Completed' ? (
                                <Undo2 className="h-3 w-3" />
                              ) : (
                                <CheckCircle2 className="h-3 w-3" />
                              )}
                            </Button>
                          </>
                        )}
                        {canEdit && (
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => openEditModal(row)}
                            className="h-5 w-5 p-0 text-slate-600 hover:text-indigo-600 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 transition-transform duration-150 hover:scale-110"
                            title="Edit task"
                          >
                            <Pencil className="h-3 w-3" />
                          </Button>
                        )}
                        {canDelete && (
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => setDeleteTargetId(row.id)}
                            className="h-5 w-5 p-0 text-rose-600 hover:text-rose-700 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-transform duration-150 hover:scale-110"
                            title="Delete task"
                          >
                            <Trash2 className="h-3 w-3" />
                          </Button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {tasks.length > 0 && (
            <div className="rounded-xl border border-border bg-card overflow-hidden">
              <TablePagination
                page={pagination.page}
                limit={pagination.limit}
                total={pagination.total}
                totalPages={pagination.totalPages}
                itemCount={tasks.length}
                isLoading={isLoading}
                onPageChange={(page) => setPagination((prev) => ({ ...prev, page }))}
                onLimitChange={(limit) => setPagination((prev) => ({ ...prev, page: 1, limit }))}
              />
            </div>
          )}
        </div>
      )}

      {/* Progress Note Hover Popover */}
      {hoveredNote && (
        <div
          onMouseEnter={cancelCloseHoverNote}
          onMouseLeave={scheduleCloseHoverNote}
          style={{
            top: hoveredNote.top,
            left: hoveredNote.left,
            transform: hoveredNote.placeAbove ? 'translateY(-100%)' : undefined,
          }}
          className="fixed z-[100] w-[360px] rounded-xl border border-border/80 bg-popover text-popover-foreground shadow-2xl overflow-hidden"
        >
          <div className="flex items-center justify-between gap-2 px-3.5 py-2.5 bg-muted/60 border-b border-border/70">
            <div className="flex items-center gap-2 min-w-0">
              <span className="inline-flex h-6 w-6 items-center justify-center rounded-md bg-indigo-100 text-indigo-600 dark:bg-indigo-950/70 dark:text-indigo-300 shrink-0">
                <MessageSquare className="h-3.5 w-3.5" />
              </span>
              <span className="text-xs font-semibold text-foreground truncate">
                Progress Note Details
              </span>
            </div>
            <StatusBadge status={hoveredNote.task.status || 'Pending'} />
          </div>

          <div className="p-3.5 space-y-2.5 text-xs">
            <div>
              <div className="font-semibold text-foreground leading-snug">
                {hoveredNote.task.title}
              </div>
              <div className="flex items-center justify-between gap-2 mt-1 text-[11px] text-muted-foreground">
                <span className="truncate">
                  Employee:{' '}
                  <strong className="text-foreground/90">
                    {hoveredNote.task.assigned_to_name || 'Unassigned'}
                  </strong>
                  {hoveredNote.task.assigned_to_team ? ` (${hoveredNote.task.assigned_to_team})` : ''}
                </span>
                {hoveredNote.task.category && (
                  <span className="shrink-0 px-1.5 py-0.5 rounded bg-muted text-foreground/80 text-[10px] font-medium">
                    {hoveredNote.task.category}
                  </span>
                )}
              </div>
            </div>

            <div className="rounded-lg border border-border/70 bg-muted/35 p-2.5 max-h-56 overflow-y-auto">
              <p className="text-xs text-foreground leading-relaxed whitespace-pre-wrap break-words">
                {hoveredNote.task.remarks}
              </p>
            </div>

            <div className="flex items-center justify-between gap-2 pt-0.5 text-[10.5px] text-muted-foreground">
              <span>
                Due:{' '}
                {(() => {
                  const p = formatIstDateTimeParts(hoveredNote.task.due_at);
                  return p ? `${p.dateStr} · ${p.timeStr}` : '—';
                })()}
              </span>
              <span>
                Created:{' '}
                {(() => {
                  const p = formatIstDateTimeParts(hoveredNote.task.created_at);
                  return p ? `${p.dateStr} · ${p.timeStr}` : '—';
                })()}
              </span>
            </div>
          </div>
        </div>
      )}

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

            {(!editingTaskId || isAdminOrSuperAdmin) && (
              <div className="space-y-1.5">
                <Label>Assign To (Employee / Admin / Super Admin)</Label>
                <Select
                  value={formData.assignedTo || currentUser?.id || ''}
                  onValueChange={(v) => setFormData((prev) => ({ ...prev, assignedTo: v }))}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Select employee" />
                  </SelectTrigger>
                  <SelectContent>
                    {employees.map((a) => (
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
            <Label>Select Employees</Label>
            <Select value={targetEmployeeId} onValueChange={setTargetEmployeeId}>
              <SelectTrigger>
                <SelectValue placeholder="Choose employee" />
              </SelectTrigger>
              <SelectContent>
                {employees.map((a) => (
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
              disabled={!targetEmployeeId}
              onClick={() => handleBulkAction('assign', { assignedTo: targetEmployeeId })}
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
