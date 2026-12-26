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
import { ExcelImportModal } from '@/components/shared/ExcelImportModal';
import { ExcelExportButton } from '@/components/shared/ExcelExportButton';
import { ConfirmDialog } from '@/components/shared/ConfirmDialog';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useAuth } from '@/contexts/AuthContext';
import api from '@/services/api';
import { useUrlPageState } from '@/hooks/useUrlPageState';
import { formatCurrency } from '@/lib/utils';
import { toast } from 'sonner';
import {
  MonitorPlay,
  CheckCircle2,
  IndianRupee,
  Clock,
  FileSpreadsheet,
  Plus,
  Pencil,
  Trash2,
  Copy,
  Check,
  Calendar,
  X,
  BarChart3,
} from 'lucide-react';

interface DemoRecord {
  id: string;
  demo_date_text: string;
  demo_date?: string | null;
  demo_time_slot?: string | null;
  client_name: string;
  client_contact: string;
  client_type?: string | null;
  technical_person?: string | null;
  status: string;
  payment_received?: number | null;
  agent_name?: string | null;
  source?: string | null;
  notes?: string | null;
  created_by?: string | null;
  created_by_name?: string | null;
  created_at: string;
}

function formatUniformDemoContact(raw?: string | null): string {
  const s = String(raw || '').trim();
  if (!s) return '-';
  const digits = s.replace(/\D/g, '');
  if (digits.length === 10) return `+91${digits}`;
  if (digits.length === 12 && digits.startsWith('91')) return `+91${digits.slice(2)}`;
  if (digits.length === 11 && digits.startsWith('0')) return `+91${digits.slice(1)}`;
  return s.replace(/\s+/g, '');
}

function formatCreatedAtIst(raw?: string | null): { date: string; time: string } | null {
  if (!raw) return null;
  const s = String(raw).trim();
  const normalized = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}/.test(s) && !/[Zz]|[+-]\d{2}:?\d{2}$/.test(s)
    ? `${s.replace(' ', 'T')}Z`
    : s;
  const d = new Date(normalized);
  if (Number.isNaN(d.getTime())) return null;
  const date = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(d);
  const time = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Kolkata',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).format(d);
  return { date, time };
}

export default function DemoStatusPage() {
  const { user, hasPermission } = useAuth();
  const isSuperAdmin = user?.roleName === 'Super Admin';
  const canCreate = isSuperAdmin || hasPermission('demos', 'all', 'create');
  const canEdit = isSuperAdmin || hasPermission('demos', 'all', 'edit');

  const [demos, setDemos] = useState<DemoRecord[]>([]);
  const [stats, setStats] = useState({
    total: 0,
    payment_done: 0,
    demo_done: 0,
    half_demo: 0,
    scheduled: 0,
    total_payment_received: 0,
  });
  const [filterOptions, setFilterOptions] = useState<{
    technicalPersons: string[];
    agentNames: string[];
    sources: string[];
    statuses: string[];
    clientTypes: string[];
  }>({
    technicalPersons: [],
    agentNames: [],
    sources: [],
    statuses: [],
    clientTypes: ['Trial', 'New', 'Existing'],
  });
  const { pagination, setPagination, urlReady, applyServerPagination } = useUrlPageState(15, 'limit');

  // Filters
  const [datePreset, setDatePreset] = useState<DatePresetValue>('all');
  const [dateFrom, setDateFrom] = useState<string>('');
  const [dateTo, setDateTo] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [clientTypeFilter, setClientTypeFilter] = useState<string>('all');
  const [techFilter, setTechFilter] = useState<string>('all');
  const [agentFilter, setAgentFilter] = useState<string>('all');
  const [sourceFilter, setSourceFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [sortBy, setSortBy] = useState<string>('demo_date_text');
  const [sortOrder, setSortOrder] = useState<'ASC' | 'DESC'>('DESC');

  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [isImportModalOpen, setIsImportModalOpen] = useState<boolean>(false);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [isDeleting, setIsDeleting] = useState<boolean>(false);
  const [isBulkDeleteOpen, setIsBulkDeleteOpen] = useState<boolean>(false);
  const [isBulkDeleting, setIsBulkDeleting] = useState<boolean>(false);

  const fetchDemos = useCallback(async (opts?: { silent?: boolean }) => {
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
      if (clientTypeFilter !== 'all') params.clientType = clientTypeFilter;
      if (techFilter !== 'all') params.technicalPerson = techFilter;
      if (agentFilter !== 'all') params.agentName = agentFilter;
      if (sourceFilter !== 'all') params.source = sourceFilter;
      if (dateFrom) params.dateFrom = dateFrom;
      if (dateTo) params.dateTo = dateTo;

      const res = await api.get('/demos', { params });
      if (res.data?.success) {
        setDemos(res.data.data || []);
        if (res.data.pagination) applyServerPagination(res.data.pagination, { preservePage: opts?.silent });
        if (res.data.stats) setStats(res.data.stats);
        if (res.data.filterOptions) setFilterOptions(res.data.filterOptions);
      }
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to load demos');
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
    clientTypeFilter,
    techFilter,
    agentFilter,
    sourceFilter,
    dateFrom,
    dateTo,
    applyServerPagination,
  ]);

  useEffect(() => {
    fetchDemos();
  }, [fetchDemos]);

  const handleResetFilters = () => {
    setDatePreset('all');
    setDateFrom('');
    setDateTo('');
    setStatusFilter('all');
    setClientTypeFilter('all');
    setTechFilter('all');
    setAgentFilter('all');
    setSourceFilter('all');
    setSearchQuery('');
    setPagination((prev) => ({ ...prev, page: 1 }));
  };

  const handleCopyContact = async (e: React.MouseEvent, phone: string, id: string) => {
    e.stopPropagation();
    if (!phone) return;
    try {
      await navigator.clipboard.writeText(phone);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = phone;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    }
    setCopiedKey(id);
    toast.success('Client contact copied');
    setTimeout(() => setCopiedKey((prev) => (prev === id ? null : prev)), 1500);
  };

  const handleConfirmDelete = async () => {
    if (!deleteId) return;
    setIsDeleting(true);
    try {
      await api.delete(`/demos/${deleteId}`);
      toast.success('Demo deleted successfully');
      setDeleteId(null);
      fetchDemos({ silent: true });
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to delete demo');
    } finally {
      setIsDeleting(false);
    }
  };

  const handleBulkStatus = async (status: string) => {
    if (selectedIds.length === 0) return;
    try {
      await api.post('/bulk/action', {
        module: 'demos',
        action: 'status',
        ids: selectedIds,
        payload: { status },
      });
      toast.success(`Updated ${selectedIds.length} demo(s) to ${status}`);
      setSelectedIds([]);
      fetchDemos({ silent: true });
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Bulk status update failed');
    }
  };

  const handleConfirmBulkDelete = async () => {
    if (selectedIds.length === 0) return;
    setIsBulkDeleting(true);
    try {
      await api.post('/bulk/action', {
        module: 'demos',
        action: 'delete',
        ids: selectedIds,
      });
      toast.success(`Deleted ${selectedIds.length} demo(s) successfully`);
      setSelectedIds([]);
      setIsBulkDeleteOpen(false);
      fetchDemos({ silent: true });
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Bulk delete failed');
    } finally {
      setIsBulkDeleting(false);
    }
  };

  const activeFilterCount = [
    datePreset !== 'all',
    statusFilter !== 'all',
    clientTypeFilter !== 'all',
    techFilter !== 'all',
    agentFilter !== 'all',
    sourceFilter !== 'all',
    searchQuery.trim() !== '',
  ].filter(Boolean).length;

  const paymentPct = stats.total > 0 ? Math.round((stats.payment_done / stats.total) * 100) : 0;

  const columns: ColumnDef<DemoRecord>[] = [
    {
      key: 'demo_date_text',
      header: 'Demo Date & Time',
      sortable: true,
      cell: (row) => {
        let dateStr = '';
        if (row.demo_date) {
          const isoPart = String(row.demo_date).slice(0, 10);
          const m = isoPart.match(/^(\d{4})-(\d{2})-(\d{2})$/);
          if (m) {
            const months = [
              'January', 'February', 'March', 'April', 'May', 'June',
              'July', 'August', 'September', 'October', 'November', 'December',
            ];
            const mon = months[Number(m[2]) - 1] || m[2];
            dateStr = `${Number(m[3])} ${mon} ${m[1]}`;
          }
        }
        const timeStr = row.demo_time_slot || '';
        if (!dateStr) {
          return (
            <span className="text-xs font-medium text-sky-700 dark:text-sky-400 whitespace-nowrap">
              {row.demo_date_text || '-'}
            </span>
          );
        }
        return (
          <div className="flex flex-col leading-tight whitespace-nowrap">
            <span className="text-xs font-medium text-sky-700 dark:text-sky-400">
              {dateStr}
            </span>
            {timeStr && (
              <span className="text-xs font-medium text-violet-600 dark:text-violet-400 mt-0.5">
                {timeStr}
              </span>
            )}
          </div>
        );
      },
    },
    {
      key: 'client_name',
      header: 'Client Name',
      sortable: true,
      cell: (row) => {
        const typeKey = (row.client_type || '').trim().toLowerCase();
        const typeTone =
          typeKey === 'trial'
            ? 'text-amber-700 bg-amber-50/80 border-amber-200/80 dark:text-amber-300 dark:bg-amber-950/40 dark:border-amber-800/60'
            : typeKey === 'existing'
              ? 'text-violet-700 bg-violet-50/80 border-violet-200/80 dark:text-violet-300 dark:bg-violet-950/40 dark:border-violet-800/60'
              : 'text-sky-700 bg-sky-50/80 border-sky-200/80 dark:text-sky-300 dark:bg-sky-950/40 dark:border-sky-800/60';
        return (
          <div className="flex items-center whitespace-nowrap gap-2">
            <span className="font-semibold text-foreground">
              {row.client_name}
            </span>
            {row.client_type && (
              <span
                className={`inline-flex items-center px-1.5 py-0.5 rounded border text-[10px] font-semibold tracking-wide leading-none ${typeTone}`}
              >
                {row.client_type}
              </span>
            )}
          </div>
        );
      },
    },
    {
      key: 'client_contact',
      header: 'Client Contact',
      cell: (row) => {
        const formattedContact = formatUniformDemoContact(row.client_contact);
        const hasContact = formattedContact !== '-';
        return (
          <div className="flex items-center gap-1.5 whitespace-nowrap">
            <span className="font-mono tabular-nums text-foreground">{formattedContact}</span>
            {hasContact && (
              <button
                type="button"
                onClick={(e) => handleCopyContact(e, formattedContact, row.id)}
                title="Copy client contact"
                className="p-0.5 rounded hover:bg-muted text-muted-foreground hover:text-foreground transition-colors"
              >
                {copiedKey === row.id ? (
                  <Check className="h-3 w-3 text-emerald-600" />
                ) : (
                  <Copy className="h-3 w-3" />
                )}
              </button>
            )}
          </div>
        );
      },
    },
    {
      key: 'technical_person',
      header: 'Technical Person',
      sortable: true,
      cell: (row) => (
        <span className="text-foreground whitespace-nowrap">
          {row.technical_person || '-'}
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
      key: 'payment_received',
      header: 'Payment received',
      sortable: true,
      cell: (row) =>
        row.payment_received !== null && row.payment_received !== undefined && Number(row.payment_received) > 0 ? (
          <span className="font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums whitespace-nowrap">
            {formatCurrency(Number(row.payment_received))}
          </span>
        ) : (
          <span className="text-muted-foreground/60">-</span>
        ),
    },
    {
      key: 'agent_name',
      header: 'Sales Agent Name',
      sortable: true,
      cell: (row) => (
        <span className="text-foreground whitespace-nowrap">
          {row.agent_name || '-'}
        </span>
      ),
    },
    {
      key: 'source',
      header: 'Source',
      sortable: true,
      cell: (row) => (
        <span className="text-muted-foreground whitespace-nowrap">
          {row.source || '-'}
        </span>
      ),
    },
    {
      key: 'created_at',
      header: 'Created By',
      sortable: true,
      cell: (row) => {
        const createdIst = formatCreatedAtIst(row.created_at);
        return (
          <div className="flex flex-col leading-tight whitespace-nowrap">
            <span className="text-xs font-medium text-foreground">
              {row.created_by_name || '-'}
            </span>
            {createdIst && (
              <span className="text-[11px] text-muted-foreground mt-0.5">
                {createdIst.date} · {createdIst.time}
              </span>
            )}
          </div>
        );
      },
    },
    {
      key: 'actions',
      header: 'Actions',
      cell: (row) => (
        <div className="flex items-center gap-1 whitespace-nowrap">
          {canEdit && (
            <Link
              href={`/demos/create?id=${row.id}`}
              title="Edit Demo"
              onClick={() => {
                try {
                  sessionStorage.setItem('demos_return_url', window.location.pathname + window.location.search);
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
              title="Delete Demo"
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
        title="Demo Status"
        subtitle="Manage client demos, technical sessions, and payment conversions"
        breadcrumbs={[
          { label: 'Sales', href: '/leads' },
          { label: 'Demo Status' },
        ]}
        actions={
          <div className="flex items-center gap-2 flex-wrap">
            <Link href="/demos/analytics">
              <Button
                variant="outline"
                size="sm"
                className="h-9 gap-1.5 text-xs border-indigo-600/30 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-50 dark:hover:bg-indigo-950/30"
              >
                <BarChart3 className="h-3.5 w-3.5" />
                Demo Analytics
              </Button>
            </Link>

            {canCreate && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => setIsImportModalOpen(true)}
                className="h-9 gap-1.5 text-xs border-emerald-600/30 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/20"
              >
                <FileSpreadsheet className="h-3.5 w-3.5" />
                Upload Demo Data
              </Button>
            )}

            {canCreate && (
              <Link href="/demos/create">
                <Button
                  size="sm"
                  className="h-9 gap-1.5 text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Create Demo
                </Button>
              </Link>
            )}
          </div>
        }
      />

      {/* Clean KPI Strip matching Dashboard design */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatsCard
          title="Total Demos"
          value={stats.total}
          subtext={`${stats.scheduled} scheduled / pending`}
          icon={MonitorPlay}
          iconColor="text-blue-600"
          isLoading={isLoading}
        />
        <StatsCard
          title="Payment Done"
          value={stats.payment_done}
          subtext={`${paymentPct}% payment conversion`}
          icon={CheckCircle2}
          iconColor="text-emerald-600"
          isLoading={isLoading}
        />
        <StatsCard
          title="Demo Done"
          value={stats.demo_done}
          subtext={`${stats.half_demo} Half Demo`}
          icon={Clock}
          iconColor="text-indigo-600"
          isLoading={isLoading}
        />
        <StatsCard
          title="Total Payment Received"
          value={formatCurrency(Number(stats.total_payment_received || 0))}
          subtext={`Across ${stats.payment_done} paid demos`}
          icon={IndianRupee}
          iconColor="text-emerald-600"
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
        onRefresh={fetchDemos}
        isLoading={isLoading}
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
                  new Set([
                    'Payment done',
                    'Demo Done',
                    'Half Demo',
                    'Token Amount',
                    'Scheduled',
                    'Rescheduled',
                    'Pending',
                    'No Show',
                    'Subscription Declined',
                    'Cancelled',
                    ...filterOptions.statuses,
                  ])
                ).map((st) => (
                  <SelectItem key={st} value={st}>
                    {st}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            <Select
              value={clientTypeFilter}
              onValueChange={(v) => {
                setClientTypeFilter(v);
                setPagination((prev) => ({ ...prev, page: 1 }));
              }}
            >
              <SelectTrigger className="h-8 w-[135px] text-xs bg-background">
                <SelectValue placeholder="Client Type" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Client Types</SelectItem>
                {(filterOptions.clientTypes || ['Trial', 'New', 'Existing']).map((ct) => (
                  <SelectItem key={ct} value={ct}>
                    {ct}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            <Select
              value={techFilter}
              onValueChange={(v) => {
                setTechFilter(v);
                setPagination((prev) => ({ ...prev, page: 1 }));
              }}
            >
              <SelectTrigger className="h-8 w-[150px] text-xs bg-background">
                <SelectValue placeholder="Technical Person" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Tech Persons</SelectItem>
                {filterOptions.technicalPersons.map((tp) => (
                  <SelectItem key={tp} value={tp}>
                    {tp}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            <Select
              value={agentFilter}
              onValueChange={(v) => {
                setAgentFilter(v);
                setPagination((prev) => ({ ...prev, page: 1 }));
              }}
            >
              <SelectTrigger className="h-8 w-[155px] text-xs bg-background">
                <SelectValue placeholder="Sales Agent Name" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Sales Agents</SelectItem>
                {filterOptions.agentNames.map((ag) => (
                  <SelectItem key={ag} value={ag}>
                    {ag}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            <Select
              value={sourceFilter}
              onValueChange={(v) => {
                setSourceFilter(v);
                setPagination((prev) => ({ ...prev, page: 1 }));
              }}
            >
              <SelectTrigger className="h-8 w-[145px] text-xs bg-background">
                <SelectValue placeholder="Source" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Sources</SelectItem>
                {filterOptions.sources.map((src) => (
                  <SelectItem key={src} value={src}>
                    {src}
                  </SelectItem>
                ))}
                <SelectItem value="__none__">No Source</SelectItem>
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

      {/* Bulk Quick Status Buttons when rows selected */}
      {selectedIds.length > 0 && canEdit && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 rounded-xl border border-indigo-200 dark:border-indigo-800 bg-card text-xs">
          <span className="font-semibold text-foreground">
            {selectedIds.length} demo{selectedIds.length > 1 ? 's' : ''} selected
          </span>
          <div className="flex items-center gap-2 flex-wrap">
            <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => handleBulkStatus('Payment done')}>
              Mark Payment done
            </Button>
            <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => handleBulkStatus('Demo Done')}>
              Mark Demo Done
            </Button>
            <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => handleBulkStatus('Half Demo')}>
              Mark Half Demo
            </Button>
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

      {/* Main Demo Table */}
      <DataTable
        columns={columns}
        data={demos}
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
        search={{
          value: searchQuery,
          onChange: (val) => {
            setSearchQuery(val);
            setPagination((prev) => ({ ...prev, page: 1 }));
          },
          placeholder: 'Search client, contact, tech person, agent, source...',
        }}
        extraActionsSlot={
          <ExcelExportButton
            module="demos"
            selectedIds={selectedIds}
            filterParams={{ status: statusFilter }}
            label="Export Excel"
          />
        }
        emptyState={{
          icon: MonitorPlay,
          title: 'No demo records found',
          description: 'Upload demo data via Excel template or create a single demo entry.',
          actionLabel: canCreate ? 'Upload Demo Data' : undefined,
          onAction: canCreate ? () => setIsImportModalOpen(true) : undefined,
        }}
        tableWrapperClassName="min-h-[640px] max-h-[calc(100vh-150px)] overflow-auto"
      />

      {/* Bulk Excel Import Modal */}
      <ExcelImportModal
        isOpen={isImportModalOpen}
        onClose={() => setIsImportModalOpen(false)}
        module="demos"
        title="Upload Demo Data via Excel"
        onSuccess={() => fetchDemos({ silent: true })}
      />

      {/* Delete Confirmation */}
      <ConfirmDialog
        open={!!deleteId}
        onOpenChange={(open) => {
          if (!open) setDeleteId(null);
        }}
        onConfirm={handleConfirmDelete}
        title="Delete Demo Record"
        description="Are you sure you want to delete this demo record? This action cannot be undone."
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
        title={`Delete ${selectedIds.length} Selected Demo(s)`}
        description={`Are you sure you want to delete ${selectedIds.length} selected demo record(s)? This action cannot be undone.`}
        confirmLabel={isBulkDeleting ? 'Deleting...' : 'Delete All Selected'}
        variant="destructive"
      />
    </div>
  );
}
