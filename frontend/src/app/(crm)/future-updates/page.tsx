"use client";

import React, { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { PageHeader } from '@/components/layout/PageHeader';
import { StatsCard } from '@/components/dashboard/StatsCard';
import {
  DashboardFilterBar,
  DatePresetValue,
} from '@/components/dashboard/DashboardFilterBar';
import { DataTable, ColumnDef } from '@/components/tables/DataTable';
import { StatusBadge } from '@/components/shared/StatusBadge';
import { PriorityBadge } from '@/components/shared/PriorityBadge';
import { ExcelImportModal } from '@/components/shared/ExcelImportModal';
import { ExcelExportButton } from '@/components/shared/ExcelExportButton';
import { ConfirmDialog } from '@/components/shared/ConfirmDialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useAuth } from '@/contexts/AuthContext';
import api from '@/services/api';
import { useUrlPageState } from '@/hooks/useUrlPageState';
import { toast } from 'sonner';
import {
  Rocket,
  CheckCircle2,
  Clock,
  AlertTriangle,
  FileSpreadsheet,
  Plus,
  Pencil,
  Trash2,
  Globe,
  UserCheck,
  Loader2,
  Search,
  X,
} from 'lucide-react';

interface FutureUpdateRecord {
  id: string;
  serial_no: number;
  tool_name: string;
  status: string;
  website?: string | null;
  assigned_to_name?: string | null;
  priority?: string | null;
  notes?: string | null;
  created_at: string;
}

export default function FutureUpdatesPage() {
  const { user, hasPermission } = useAuth();
  const isSuperAdmin = user?.roleName === 'Super Admin';
  const canCreate = isSuperAdmin || hasPermission('future_updates', 'all', 'create');
  const canEdit = isSuperAdmin || hasPermission('future_updates', 'all', 'edit');

  const [updates, setUpdates] = useState<FutureUpdateRecord[]>([]);
  const [stats, setStats] = useState({
    total: 0,
    done_count: 0,
    in_progress_count: 0,
    pending_count: 0,
    high_priority_count: 0,
  });
  const [filterOptions, setFilterOptions] = useState<{
    statuses: string[];
    websites: string[];
    assignedNames: string[];
    priorities: string[];
  }>({
    statuses: [],
    websites: [],
    assignedNames: [],
    priorities: [],
  });
  const { pagination, setPagination, urlReady, applyServerPagination } = useUrlPageState(15, 'limit');

  // Filters
  const [datePreset, setDatePreset] = useState<DatePresetValue>('all');
  const [dateFrom, setDateFrom] = useState<string>('');
  const [dateTo, setDateTo] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [websiteFilter, setWebsiteFilter] = useState<string>('all');
  const [assignedFilter, setAssignedFilter] = useState<string>('all');
  const [priorityFilter, setPriorityFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [sortBy, setSortBy] = useState<string>('serial_no');
  const [sortOrder, setSortOrder] = useState<'ASC' | 'DESC'>('ASC');

  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [isImportModalOpen, setIsImportModalOpen] = useState<boolean>(false);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [isDeleting, setIsDeleting] = useState<boolean>(false);
  const [isBulkDeleteOpen, setIsBulkDeleteOpen] = useState<boolean>(false);
  const [isBulkDeleting, setIsBulkDeleting] = useState<boolean>(false);

  const fetchUpdates = useCallback(async (opts?: { silent?: boolean }) => {
    if (!urlReady) return;
    if (!opts?.silent) {
      setIsLoading(true);
    }
    try {
      const params: Record<string, any> = {
        page: pagination.page,
        limit: pagination.limit,
        sortBy,
        sortOrder,
      };
      if (searchQuery.trim()) params.search = searchQuery.trim();
      if (statusFilter !== 'all') params.status = statusFilter;
      if (websiteFilter !== 'all') params.website = websiteFilter;
      if (assignedFilter !== 'all') params.assignedTo = assignedFilter;
      if (priorityFilter !== 'all') params.priority = priorityFilter;
      if (dateFrom) params.dateFrom = dateFrom;
      if (dateTo) params.dateTo = dateTo;

      const res = await api.get('/future-updates', { params });
      if (res.data?.success) {
        setUpdates(res.data.data || []);
        if (res.data.pagination) applyServerPagination(res.data.pagination, { preservePage: opts?.silent });
        if (res.data.stats) setStats(res.data.stats);
        if (res.data.filterOptions) setFilterOptions(res.data.filterOptions);
      }
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to load Future Updates');
    } finally {
      if (!opts?.silent) {
        setIsLoading(false);
      }
    }
  }, [
    urlReady,
    pagination.page,
    pagination.limit,
    sortBy,
    sortOrder,
    searchQuery,
    statusFilter,
    websiteFilter,
    assignedFilter,
    priorityFilter,
    dateFrom,
    dateTo,
    applyServerPagination,
  ]);

  useEffect(() => {
    fetchUpdates();
  }, [fetchUpdates]);

  const handleResetFilters = () => {
    setDatePreset('all');
    setDateFrom('');
    setDateTo('');
    setStatusFilter('all');
    setWebsiteFilter('all');
    setAssignedFilter('all');
    setPriorityFilter('all');
    setSearchQuery('');
    setPagination((prev) => ({ ...prev, page: 1 }));
  };

  const handleConfirmDelete = async () => {
    if (!deleteId) return;
    setIsDeleting(true);
    try {
      await api.delete(`/future-updates/${deleteId}`);
      toast.success('Future Update deleted successfully');
      setDeleteId(null);
      fetchUpdates({ silent: true });
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to delete record');
    } finally {
      setIsDeleting(false);
    }
  };

  const handleBulkStatus = async (status: string) => {
    if (selectedIds.length === 0) return;
    try {
      await api.post('/bulk/action', {
        module: 'future-updates',
        action: 'status',
        ids: selectedIds,
        payload: { status },
      });
      toast.success(`Updated ${selectedIds.length} item(s) to ${status}`);
      setSelectedIds([]);
      fetchUpdates({ silent: true });
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Bulk status update failed');
    }
  };

  const handleConfirmBulkDelete = async () => {
    if (selectedIds.length === 0) return;
    setIsBulkDeleting(true);
    try {
      await api.post('/bulk/action', {
        module: 'future-updates',
        action: 'delete',
        ids: selectedIds,
      });
      toast.success(`Deleted ${selectedIds.length} item(s) successfully`);
      setSelectedIds([]);
      setIsBulkDeleteOpen(false);
      fetchUpdates({ silent: true });
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Bulk delete failed');
    } finally {
      setIsBulkDeleting(false);
    }
  };

  const activeFilterCount = [
    datePreset !== 'all',
    statusFilter !== 'all',
    assignedFilter !== 'all',
    priorityFilter !== 'all',
    searchQuery.trim() !== '',
  ].filter(Boolean).length;

  const donePct = stats.total > 0 ? Math.round((stats.done_count / stats.total) * 100) : 0;

  const columns: ColumnDef<FutureUpdateRecord>[] = [
    {
      key: 'serial_no',
      header: 'S No.',
      sortable: true,
      cell: (row) => (
        <span className="font-mono font-semibold text-foreground whitespace-nowrap">
          {row.serial_no}
        </span>
      ),
    },
    {
      key: 'tool_name',
      header: 'Tools to be added',
      sortable: true,
      cell: (row) => (
        <span
          className="font-medium text-foreground block max-w-[420px] truncate"
          title={row.tool_name}
        >
          {row.tool_name}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      sortable: true,
      cell: (row) => <StatusBadge status={row.status} />,
    },
    {
      key: 'website',
      header: 'Website',
      sortable: true,
      cell: (row) =>
        row.website ? (
          <span className="inline-flex items-center gap-1.5 text-sky-700 dark:text-sky-400 font-medium whitespace-nowrap">
            <Globe className="h-3.5 w-3.5 shrink-0 opacity-75" />
            <span>{row.website}</span>
          </span>
        ) : (
          <span className="text-muted-foreground/60">-</span>
        ),
    },
    {
      key: 'assigned_to_name',
      header: 'Assigned to',
      sortable: true,
      cell: (row) =>
        row.assigned_to_name ? (
          <span className="inline-flex items-center gap-1 font-medium text-foreground whitespace-nowrap">
            <UserCheck className="h-3.5 w-3.5 text-indigo-600/80 dark:text-indigo-400 shrink-0" />
            <span>{row.assigned_to_name}</span>
          </span>
        ) : (
          <span className="text-muted-foreground/60">-</span>
        ),
    },
    {
      key: 'priority',
      header: 'Priority',
      sortable: true,
      cell: (row) =>
        row.priority ? (
          <PriorityBadge priority={row.priority} />
        ) : (
          <span className="text-muted-foreground/60">-</span>
        ),
    },
    {
      key: 'actions',
      header: 'Actions',
      cell: (row) => (
        <div className="flex items-center gap-1 whitespace-nowrap">
          {canEdit && (
            <Link
              href={`/future-updates/create?id=${row.id}`}
              title="Edit Update"
              onClick={() => {
                try {
                  sessionStorage.setItem('future_updates_return_url', window.location.pathname + window.location.search);
                } catch {}
              }}
            >
              <Button
                size="icon"
                variant="ghost"
                className="h-8 w-8 text-indigo-600 hover:bg-indigo-50 hover:text-indigo-700"
              >
                <Pencil className="h-4 w-4" />
              </Button>
            </Link>
          )}
          {isSuperAdmin && (
            <Button
              size="icon"
              variant="ghost"
              className="h-8 w-8 text-destructive/75 hover:bg-destructive/10 hover:text-destructive"
              title="Delete Update"
              onClick={() => setDeleteId(row.id)}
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
        title="Future Updates"
        subtitle="Track upcoming tools, feature additions, website releases, and developer assignments"
        breadcrumbs={[
          { label: 'Dashboard', href: '/dashboard' },
          { label: 'Future Updates' },
        ]}
        actions={
          <div className="flex items-center gap-2 flex-wrap">
            {canCreate && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => setIsImportModalOpen(true)}
                className="h-9 gap-1.5 text-xs border-emerald-600/30 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/20"
              >
                <FileSpreadsheet className="h-3.5 w-3.5" />
                Upload Updates Data
              </Button>
            )}

            <ExcelExportButton
              module="future-updates"
              selectedIds={selectedIds}
              filterParams={{ status: statusFilter }}
              label="Export Excel"
            />

            {canCreate && (
              <Link href="/future-updates/create">
                <Button
                  size="sm"
                  className="h-9 gap-1.5 text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add Future Update
                </Button>
              </Link>
            )}
          </div>
        }
      />

      {/* Clean KPI Strip matching Dashboard & Demo Status design */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatsCard
          title="Total Updates"
          value={stats.total}
          subtext={`${stats.pending_count} pending items`}
          icon={Rocket}
          iconColor="text-blue-600"
          isLoading={isLoading}
        />
        <StatsCard
          title="Completed / Done"
          value={stats.done_count}
          subtext={`${donePct}% completion rate`}
          icon={CheckCircle2}
          iconColor="text-emerald-600"
          isLoading={isLoading}
        />
        <StatsCard
          title="In Progress / Testing"
          value={stats.in_progress_count}
          subtext="Currently under development"
          icon={Loader2}
          iconColor="text-indigo-600"
          isLoading={isLoading}
        />
        <StatsCard
          title="High / Urgent Priority"
          value={stats.high_priority_count}
          subtext="Needs priority delivery"
          icon={AlertTriangle}
          iconColor="text-amber-600"
          isLoading={isLoading}
        />
      </div>

      {/* Filters Toolbar */}
      <DashboardFilterBar
        preset={datePreset}
        onPresetChange={(p, df, dt) => {
          setDatePreset(p);
          setDateFrom(df);
          setDateTo(dt);
          setPagination((prev) => ({ ...prev, page: 1 }));
        }}
        dateFrom={dateFrom}
        dateTo={dateTo}
        onDateFromChange={(v) => {
          setDateFrom(v);
          setPagination((prev) => ({ ...prev, page: 1 }));
        }}
        onDateToChange={(v) => {
          setDateTo(v);
          setPagination((prev) => ({ ...prev, page: 1 }));
        }}
        activeFilterCount={activeFilterCount}
        onReset={handleResetFilters}
        onRefresh={fetchUpdates}
        isLoading={isLoading}
        leadingSlot={
          <div className="relative">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
            <Input
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setPagination((prev) => ({ ...prev, page: 1 }));
              }}
              placeholder="Search tool, status, website, assignee..."
              className="h-8 w-[230px] pl-8 text-xs bg-background"
            />
          </div>
        }
        extraFilters={
          <>
            <Select
              value={statusFilter}
              onValueChange={(v) => {
                setStatusFilter(v);
                setPagination((prev) => ({ ...prev, page: 1 }));
              }}
            >
              <SelectTrigger className="h-8 w-[145px] text-xs bg-background">
                <SelectValue placeholder="All Status" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Statuses</SelectItem>
                {Array.from(
                  new Set(['Done', 'In Progress', 'Pending', 'Testing', 'On Hold', ...filterOptions.statuses])
                ).map((st) => (
                  <SelectItem key={st} value={st}>
                    {st}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            <Select
              value={assignedFilter}
              onValueChange={(v) => {
                setAssignedFilter(v);
                setPagination((prev) => ({ ...prev, page: 1 }));
              }}
            >
              <SelectTrigger className="h-8 w-[145px] text-xs bg-background">
                <SelectValue placeholder="All Assignees" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Assignees</SelectItem>
                {filterOptions.assignedNames.map((a) => (
                  <SelectItem key={a} value={a}>
                    {a}
                  </SelectItem>
                ))}
                <SelectItem value="__none__">Unassigned</SelectItem>
              </SelectContent>
            </Select>

            <Select
              value={priorityFilter}
              onValueChange={(v) => {
                setPriorityFilter(v);
                setPagination((prev) => ({ ...prev, page: 1 }));
              }}
            >
              <SelectTrigger className="h-8 w-[135px] text-xs bg-background">
                <SelectValue placeholder="All Priorities" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Priorities</SelectItem>
                {Array.from(
                  new Set(['Low', 'Medium', 'High', 'Urgent', 'Critical', ...filterOptions.priorities])
                ).map((pr) => (
                  <SelectItem key={pr} value={pr}>
                    {pr}
                  </SelectItem>
                ))}
                <SelectItem value="__none__">No Priority</SelectItem>
              </SelectContent>
            </Select>

            {activeFilterCount > 0 && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={handleResetFilters}
                className="h-8 px-2.5 text-xs bg-rose-50 text-rose-600 border border-rose-200 hover:bg-rose-100 hover:text-rose-700 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800/60 dark:hover:bg-rose-950/70 gap-1"
                title="Clear all filters"
              >
                <X className="h-3.5 w-3.5" />
                Clear
              </Button>
            )}
          </>
        }
      />

      {/* Bulk Quick Status & Delete Bar when rows selected */}
      {selectedIds.length > 0 && (canEdit || isSuperAdmin) && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 rounded-xl border border-indigo-200 dark:border-indigo-800 bg-card text-xs">
          <span className="font-semibold text-foreground">
            {selectedIds.length} update{selectedIds.length > 1 ? 's' : ''} selected
          </span>
          <div className="flex items-center gap-2 flex-wrap">
            {canEdit && (
              <>
                <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => handleBulkStatus('Done')}>
                  Mark Done
                </Button>
                <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => handleBulkStatus('In Progress')}>
                  Mark In Progress
                </Button>
                <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => handleBulkStatus('Pending')}>
                  Mark Pending
                </Button>
              </>
            )}
            {isSuperAdmin && (
              <Button
                size="sm"
                variant="destructive"
                className="h-7 text-xs gap-1"
                onClick={() => setIsBulkDeleteOpen(true)}
              >
                <Trash2 className="h-3.5 w-3.5" />
                Delete Selected
              </Button>
            )}
            <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={() => setSelectedIds([])}>
              Clear
            </Button>
          </div>
        </div>
      )}

      {/* Main Future Updates Table */}
      <DataTable
        columns={columns}
        data={updates}
        pagination={pagination}
        isLoading={isLoading}
        selectedIds={selectedIds}
        onSelectChange={setSelectedIds}
        onPageChange={(page) => setPagination((prev) => ({ ...prev, page }))}
        onLimitChange={(limit) => setPagination((prev) => ({ ...prev, limit, page: 1 }))}
        onSort={(col, order) => {
          setSortBy(col);
          setSortOrder(order === 'asc' ? 'ASC' : 'DESC');
        }}
        emptyState={{
          icon: Rocket,
          title: 'No Future Updates Found',
          description: 'Upload an Excel sheet or click "Add Future Update" to create your first entry.',
        }}
        tableWrapperClassName="min-h-[620px] max-h-[calc(100vh-155px)] overflow-auto"
      />

      {/* Bulk Excel Import Modal (includes Download Template step inside modal) */}
      <ExcelImportModal
        isOpen={isImportModalOpen}
        onClose={() => setIsImportModalOpen(false)}
        module="future-updates"
        title="Upload Future Updates via Excel"
        onSuccess={() => fetchUpdates({ silent: true })}
      />

      {/* Single Delete Confirmation */}
      <ConfirmDialog
        open={!!deleteId}
        onOpenChange={(open) => {
          if (!open) setDeleteId(null);
        }}
        onConfirm={handleConfirmDelete}
        title="Delete Future Update"
        description="Are you sure you want to delete this update record? This action cannot be undone."
        confirmLabel={isDeleting ? 'Deleting...' : 'Delete'}
        variant="destructive"
      />

      {/* Bulk Delete Confirmation */}
      <ConfirmDialog
        open={isBulkDeleteOpen}
        onOpenChange={(open) => {
          if (!open) setIsBulkDeleteOpen(false);
        }}
        onConfirm={handleConfirmBulkDelete}
        title={`Delete ${selectedIds.length} Selected Update(s)`}
        description={`Are you sure you want to delete ${selectedIds.length} selected update record(s)? This action cannot be undone.`}
        confirmLabel={isBulkDeleting ? 'Deleting...' : 'Delete All Selected'}
        variant="destructive"
      />
    </div>
  );
}
