"use client";

import React, { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { PageHeader } from '@/components/layout/PageHeader';
import { StatsCard } from '@/components/dashboard/StatsCard';
import { ChartCard } from '@/components/dashboard/ChartCard';
import {
  DashboardFilterBar,
  DashboardAgentOption,
  DatePresetValue,
  buildDateQueryParams,
  formatCardDateRange,
} from '@/components/dashboard/DashboardFilterBar';
import { DataTable, ColumnDef } from '@/components/tables/DataTable';
import { StatusBadge } from '@/components/shared/StatusBadge';
import { PriorityBadge } from '@/components/shared/PriorityBadge';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useAuth } from '@/contexts/AuthContext';
import api from '@/services/api';
import { PaginationMeta } from '@/types/api';
import { formatDate } from '@/lib/utils';
import {
  Headphones,
  CheckCircle2,
  Clock,
  AlertTriangle,
  Plus,
  ArrowRight,
  ShieldCheck,
} from 'lucide-react';

const PRIORITY_COLORS: Record<string, string> = {
  critical: 'bg-red-600',
  urgent: 'bg-rose-500',
  high: 'bg-amber-500',
  medium: 'bg-indigo-500',
  low: 'bg-sky-500',
};

export default function SupportDashboardPage() {
  const { user } = useAuth();
  const isAdmin = ['Super Admin', 'Admin'].includes(user?.roleName || '');

  // Filter state
  const [datePreset, setDatePreset] = useState<DatePresetValue>('all');
  const [dateFrom, setDateFrom] = useState<string>('');
  const [dateTo, setDateTo] = useState<string>('');
  const [assignedTo, setAssignedTo] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [priorityFilter, setPriorityFilter] = useState<string>('all');
  const [categoryId, setCategoryId] = useState<string>('all');
  const [tableSearch, setTableSearch] = useState<string>('');

  const [agents, setAgents] = useState<DashboardAgentOption[]>([]);
  const [categories, setCategories] = useState<Array<{ id: string; name: string }>>([]);

  const [stats, setStats] = useState<any>(null);
  const [tickets, setTickets] = useState<any[]>([]);
  const [pagination, setPagination] = useState<PaginationMeta>({
    page: 1,
    limit: 10,
    total: 0,
    totalPages: 1,
  });
  const [isLoading, setIsLoading] = useState(true);
  const [isTableLoading, setIsTableLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    if (isAdmin) {
      api
        .get('/users/assignable')
        .catch(() => api.get('/users?limit=100&isActive=true'))
        .then((res) => {
          if (res.data?.success && Array.isArray(res.data?.data)) setAgents(res.data.data);
        })
        .catch(() => {});
    }
    api
      .get('/tickets/categories')
      .then((res) => {
        if (res.data?.success && Array.isArray(res.data?.data)) setCategories(res.data.data);
      })
      .catch(() => {});
  }, [isAdmin]);

  const loadStats = useCallback(async () => {
    setIsLoading(true);
    setLoadError(null);
    try {
      const dateParams = buildDateQueryParams(datePreset, dateFrom, dateTo);
      const params: Record<string, string> = { ...dateParams };
      if (isAdmin && assignedTo !== 'all') params.assignedTo = assignedTo;
      if (statusFilter !== 'all') params.status = statusFilter;
      if (priorityFilter !== 'all') params.priority = priorityFilter;
      if (categoryId !== 'all') params.categoryId = categoryId;

      const res = await api.get('/tickets/stats/support', { params });
      if (res.data?.success) {
        setStats(res.data.data);
      }
    } catch (err: any) {
      setLoadError(err?.response?.data?.message || 'Failed to load support metrics');
    } finally {
      setIsLoading(false);
    }
  }, [datePreset, dateFrom, dateTo, isAdmin, assignedTo, statusFilter, priorityFilter, categoryId]);

  const loadTicketsTable = useCallback(async () => {
    setIsTableLoading(true);
    try {
      const dateParams = buildDateQueryParams(datePreset, dateFrom, dateTo);
      const params: Record<string, any> = {
        ...dateParams,
        page: pagination.page,
        limit: pagination.limit,
      };
      if (isAdmin && assignedTo !== 'all') params.assignedTo = assignedTo;
      if (statusFilter !== 'all') params.status = statusFilter;
      if (priorityFilter !== 'all') params.priority = priorityFilter;
      if (categoryId !== 'all') params.categoryId = categoryId;
      if (tableSearch.trim()) params.search = tableSearch.trim();

      const res = await api.get('/tickets', { params });
      if (res.data?.success && Array.isArray(res.data?.data)) {
        setTickets(res.data.data);
        if (res.data.pagination) setPagination(res.data.pagination);
      }
    } catch {
      // ignore
    } finally {
      setIsTableLoading(false);
    }
  }, [
    datePreset,
    dateFrom,
    dateTo,
    pagination.page,
    pagination.limit,
    isAdmin,
    assignedTo,
    statusFilter,
    priorityFilter,
    categoryId,
    tableSearch,
  ]);

  useEffect(() => {
    loadStats();
  }, [loadStats]);

  useEffect(() => {
    loadTicketsTable();
  }, [loadTicketsTable]);

  const handleReset = () => {
    setDatePreset('all');
    setDateFrom('');
    setDateTo('');
    setAssignedTo('all');
    setStatusFilter('all');
    setPriorityFilter('all');
    setCategoryId('all');
    setTableSearch('');
    setPagination((prev) => ({ ...prev, page: 1 }));
  };

  const activeFilterCount = [
    datePreset !== 'all',
    isAdmin && assignedTo !== 'all',
    statusFilter !== 'all',
    priorityFilter !== 'all',
    categoryId !== 'all',
    tableSearch.trim() !== '',
  ].filter(Boolean).length;

  const total = Number(stats?.total || 0);
  const open = Number(stats?.open || 0);
  const inProgress = Number(stats?.in_progress || 0);
  const waiting = Number(stats?.waiting || 0);
  const resolved = Number(stats?.resolved || 0);
  const overdue = Number(stats?.overdue || 0);
  const slaPct = stats?.sla_compliance_pct ?? 100;
  const ticketRangeLabel = formatCardDateRange(stats?.dateRange, dateFrom, dateTo);

  const byPriority: Array<{ priority: string; count: number }> = Array.isArray(stats?.byPriority) ? stats.byPriority : [];
  const byCategory: Array<{ category: string; count: number }> = Array.isArray(stats?.byCategory) ? stats.byCategory : [];

  const columns: ColumnDef<any>[] = [
    {
      key: 'ticket_number',
      header: 'Ticket #',
      cell: (t: any) => (
        <Link href="/tickets" className="font-mono font-semibold text-indigo-600 dark:text-indigo-400 hover:underline whitespace-nowrap">
          {t.ticket_number}
        </Link>
      ),
    },
    {
      key: 'title',
      header: 'Subject',
      cell: (t: any) => <span className="font-medium text-foreground truncate max-w-[220px] inline-block">{t.title}</span>,
    },
    {
      key: 'customer_name',
      header: 'Customer',
      cell: (t: any) => <span className="text-muted-foreground whitespace-nowrap">{t.customer_name || '-'}</span>,
    },
    {
      key: 'category_name',
      header: 'Category',
      cell: (t: any) => <span className="text-muted-foreground whitespace-nowrap">{t.category_name || '-'}</span>,
    },
    {
      key: 'priority',
      header: 'Priority',
      cell: (t: any) => <PriorityBadge priority={t.priority} />,
    },
    {
      key: 'status',
      header: 'Status',
      cell: (t: any) => <StatusBadge status={t.status} />,
    },
    {
      key: 'assigned_to_name',
      header: 'Assigned To',
      cell: (t: any) => <span className="text-foreground whitespace-nowrap">{t.assigned_to_name || 'Unassigned'}</span>,
    },
    {
      key: 'resolution_due_at',
      header: 'SLA Due',
      cell: (t: any) => (
        <span className="text-muted-foreground whitespace-nowrap">
          {t.resolution_due_at ? formatDate(t.resolution_due_at) : '-'}
        </span>
      ),
    },
  ];

  return (
    <div className="space-y-5 pb-10">
      <PageHeader
        title="Support Dashboard"
        subtitle="Customer helpdesk queue, priority distribution, and SLA health"
        breadcrumbs={[
          { label: 'Dashboard', href: '/dashboard' },
          { label: 'Support Dashboard' },
        ]}
        actions={
          <div className="flex items-center gap-2">
            <Link href="/tickets">
              <Button variant="outline" size="sm" className="h-9 gap-1.5 text-xs">
                Tickets Hub <ArrowRight className="h-3.5 w-3.5" />
              </Button>
            </Link>
            <Link href="/tickets/create">
              <Button size="sm" className="h-9 gap-1.5 text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white">
                <Plus className="h-3.5 w-3.5" /> Create Ticket
              </Button>
            </Link>
          </div>
        }
      />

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
        showAgentFilter={isAdmin}
        agents={agents}
        selectedAgent={assignedTo}
        onAgentChange={(v) => {
          setAssignedTo(v);
          setPagination((prev) => ({ ...prev, page: 1 }));
        }}
        agentLabel="All Support Agents"
        activeFilterCount={activeFilterCount}
        onReset={handleReset}
        onRefresh={() => {
          loadStats();
          loadTicketsTable();
        }}
        isLoading={isLoading || isTableLoading}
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
                <SelectValue placeholder="Ticket Status" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Statuses</SelectItem>
                <SelectItem value="Open">Open</SelectItem>
                <SelectItem value="In Progress">In Progress</SelectItem>
                <SelectItem value="Waiting for Customer">Waiting</SelectItem>
                <SelectItem value="Resolved">Resolved</SelectItem>
                <SelectItem value="Closed">Closed</SelectItem>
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
                <SelectValue placeholder="Priority" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Priorities</SelectItem>
                {['Low', 'Medium', 'High', 'Urgent', 'Critical'].map((pr) => (
                  <SelectItem key={pr} value={pr}>{pr}</SelectItem>
                ))}
              </SelectContent>
            </Select>

            <Select
              value={categoryId}
              onValueChange={(v) => {
                setCategoryId(v);
                setPagination((prev) => ({ ...prev, page: 1 }));
              }}
            >
              <SelectTrigger className="h-8 w-[150px] text-xs bg-background">
                <SelectValue placeholder="Category" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Categories</SelectItem>
                {categories.map((cat) => (
                  <SelectItem key={cat.id} value={cat.id}>{cat.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </>
        }
      />

      {loadError && (
        <div className="p-3 rounded-lg border border-destructive/40 bg-card flex items-center justify-between text-xs text-destructive">
          <span className="flex items-center gap-2"><AlertTriangle className="h-4 w-4" />{loadError}</span>
          <Button variant="outline" size="sm" onClick={loadStats}>Retry</Button>
        </div>
      )}

      {/* Support KPI Row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatsCard
          title="Total Tickets"
          value={total}
          subtext={`${resolved} resolved · ${open + inProgress + waiting} active`}
          icon={Headphones}
          iconColor="text-blue-600"
          isLoading={isLoading}
        />
        <StatsCard
          title="Open & In Progress"
          value={open + inProgress}
          subtext={`${open} Open · ${inProgress} In Progress · ${waiting} Waiting`}
          icon={Clock}
          iconColor="text-amber-600"
          isLoading={isLoading}
        />
        <StatsCard
          title="Resolved & Closed"
          value={resolved}
          subtext={`${total > 0 ? Math.round((resolved / total) * 100) : 0}% resolution rate`}
          icon={CheckCircle2}
          iconColor="text-emerald-600"
          isLoading={isLoading}
        />
        <StatsCard
          title="SLA Compliance"
          value={`${slaPct}%`}
          subtext={`${overdue} overdue / breached tickets`}
          icon={overdue > 0 ? AlertTriangle : ShieldCheck}
          iconColor={overdue > 0 ? 'text-rose-600' : 'text-emerald-600'}
          isLoading={isLoading}
        />
      </div>

      {/* Priority & Category Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <ChartCard
          title="Tickets by Priority"
          description="Urgency distribution across active and historical tickets"
          dateRangeLabel={ticketRangeLabel}
          isLoading={isLoading}
        >
          {byPriority.length > 0 ? (
            <div className="space-y-3 py-1">
              {byPriority.map((item) => {
                const pct = total > 0 ? Math.round((item.count / total) * 100) : 0;
                const barClass = PRIORITY_COLORS[(item.priority || '').toLowerCase()] || 'bg-indigo-500';
                return (
                  <div key={item.priority} className="space-y-1.5">
                    <div className="flex justify-between text-xs">
                      <span className="font-medium text-foreground">{item.priority}</span>
                      <span className="text-muted-foreground tabular-nums">
                        <strong className="text-foreground">{item.count}</strong> ({pct}%)
                      </span>
                    </div>
                    <div className="h-2 w-full bg-muted rounded-full overflow-hidden">
                      <div className={`h-full ${barClass} rounded-full transition-all duration-500`} style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="text-xs text-muted-foreground py-8 text-center">No tickets match selected filters.</p>
          )}
        </ChartCard>

        <ChartCard
          title="Tickets by Category"
          description="Support request breakdown by issue category"
          dateRangeLabel={ticketRangeLabel}
          isLoading={isLoading}
        >
          {byCategory.length > 0 ? (
            <div className="space-y-3 py-1">
              {byCategory.map((item) => {
                const pct = total > 0 ? Math.round((item.count / total) * 100) : 0;
                return (
                  <div key={item.category} className="space-y-1.5">
                    <div className="flex justify-between text-xs">
                      <span className="font-medium text-foreground">{item.category}</span>
                      <span className="text-muted-foreground tabular-nums">
                        <strong className="text-foreground">{item.count}</strong> ({pct}%)
                      </span>
                    </div>
                    <div className="h-2 w-full bg-muted rounded-full overflow-hidden">
                      <div className="h-full bg-violet-600 rounded-full transition-all duration-500" style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="text-xs text-muted-foreground py-8 text-center">No category distribution available.</p>
          )}
        </ChartCard>
      </div>

      {/* Full Paginated Support Ticket Queue */}
      <div className="space-y-3 rounded-xl border border-slate-200/80 dark:border-slate-800 bg-card p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-sm font-semibold text-foreground">Support Ticket Queue</h3>
            <p className="text-[11px] text-muted-foreground">Live paginated tickets matching your active dashboard filters</p>
          </div>
          <Link href="/tickets" className="text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline flex items-center gap-1">
            Open Full Queue <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>

        <DataTable
          columns={columns}
          data={tickets}
          pagination={pagination}
          isLoading={isTableLoading}
          tableWrapperClassName="max-h-[380px] overflow-auto"
          onPageChange={(page) => setPagination((prev) => ({ ...prev, page }))}
          onLimitChange={(limit) => setPagination((prev) => ({ ...prev, limit, page: 1 }))}
          search={{
            value: tableSearch,
            onChange: (val) => {
              setTableSearch(val);
              setPagination((prev) => ({ ...prev, page: 1 }));
            },
            placeholder: 'Search ticket #, subject, customer...',
          }}
          emptyState={{
            icon: Headphones,
            title: 'No matching tickets found',
            description: 'Try changing your date range, status, priority, or category filter.',
          }}
        />
      </div>

      {/* Helpdesk Shortcuts */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <Link href="/tickets">
          <Button variant="outline" className="w-full justify-between h-10 text-xs bg-card">
            <span>All Tickets Queue</span>
            <ArrowRight className="h-3.5 w-3.5 text-muted-foreground" />
          </Button>
        </Link>
        <Link href="/tickets/my">
          <Button variant="outline" className="w-full justify-between h-10 text-xs bg-card">
            <span>My Assigned Tickets</span>
            <ArrowRight className="h-3.5 w-3.5 text-muted-foreground" />
          </Button>
        </Link>
        <Link href="/tickets/escalations">
          <Button variant="outline" className="w-full justify-between h-10 text-xs bg-card">
            <span>SLA Escalations</span>
            <ArrowRight className="h-3.5 w-3.5 text-muted-foreground" />
          </Button>
        </Link>
        <Link href="/tickets/sla">
          <Button variant="outline" className="w-full justify-between h-10 text-xs bg-card">
            <span>SLA Policies</span>
            <ArrowRight className="h-3.5 w-3.5 text-muted-foreground" />
          </Button>
        </Link>
      </div>
    </div>
  );
}
