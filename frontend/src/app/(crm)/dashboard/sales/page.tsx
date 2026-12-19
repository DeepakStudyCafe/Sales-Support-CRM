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
import { QuickManageModal } from '@/components/shared/QuickManageModal';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useAuth } from '@/contexts/AuthContext';
import api from '@/services/api';
import { leadService } from '@/services/lead.service';
import { PaginationMeta } from '@/types/api';
import { formatCurrency } from '@/lib/utils';
import { toast } from 'sonner';
import {
  Users,
  CheckCircle2,
  TrendingUp,
  Clock,
  AlertTriangle,
  Plus,
  ArrowRight,
  Eye,
  SlidersHorizontal,
  Copy,
  Check,
} from 'lucide-react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';

const STATUS_BAR_COLORS: Record<string, string> = {
  new: 'bg-sky-500',
  assigned: 'bg-indigo-500',
  contacted: 'bg-amber-500',
  interested: 'bg-teal-500',
  'not connected': 'bg-slate-400',
  'not interested': 'bg-red-500',
  'follow-up': 'bg-purple-500',
  converted: 'bg-emerald-500',
  won: 'bg-emerald-500',
  lost: 'bg-rose-500',
};

export default function SalesDashboardPage() {
  const { user, hasPermission } = useAuth();
  const isAdmin = ['Super Admin', 'Admin'].includes(user?.roleName || '');

  // Filter states
  const [datePreset, setDatePreset] = useState<DatePresetValue>('all');
  const [dateFrom, setDateFrom] = useState<string>('');
  const [dateTo, setDateTo] = useState<string>('');
  const [assignedTo, setAssignedTo] = useState<string>('all');
  const [sourceId, setSourceId] = useState<string>('all');
  const [leadStatus, setLeadStatus] = useState<string>('all');
  const [priority, setPriority] = useState<string>('all');
  const [tableSearch, setTableSearch] = useState<string>('');
  const [sortBy, setSortBy] = useState<string>('created_at');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('desc');

  const [agents, setAgents] = useState<DashboardAgentOption[]>([]);
  const [sources, setSources] = useState<Array<{ id: string; name: string }>>([]);
  const [leadStatuses, setLeadStatuses] = useState<string[]>([
    'New',
    'Assigned',
    'Contacted',
    'Interested',
    'Not connected',
    'Not interested',
    'Follow-up',
    'Converted',
    'Lost',
  ]);

  const [data, setData] = useState<any>(null);
  const [tableLeads, setTableLeads] = useState<any[]>([]);
  const [pagination, setPagination] = useState<PaginationMeta>({
    page: 1,
    limit: 10,
    total: 0,
    totalPages: 1,
  });
  const [isLoading, setIsLoading] = useState(true);
  const [isTableLoading, setIsTableLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [rightPanelTab, setRightPanelTab] = useState<'sources' | 'deals'>('sources');
  const [quickManageLead, setQuickManageLead] = useState<any | null>(null);
  const [copiedField, setCopiedField] = useState<string | null>(null);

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
      .get('/leads/sources')
      .then((res) => {
        if (res.data?.success && Array.isArray(res.data?.data)) setSources(res.data.data);
      })
      .catch(() => {});
    api
      .get('/leads/statuses')
      .then((res) => {
        if (res.data?.success && Array.isArray(res.data?.data)) {
          const list = res.data.data.map((s: any) => s.name).filter(Boolean);
          if (list.length > 0) setLeadStatuses(list);
        }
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
      if (sourceId !== 'all') params.sourceId = sourceId;
      if (leadStatus !== 'all') params.status = leadStatus;
      if (priority !== 'all') params.priority = priority;

      const res = await api.get('/dashboard/sales', { params });
      if (res.data?.success) {
        setData(res.data.data);
      }
    } catch (err: any) {
      setLoadError(err?.response?.data?.message || 'Failed to load sales dashboard metrics');
    } finally {
      setIsLoading(false);
    }
  }, [datePreset, dateFrom, dateTo, isAdmin, assignedTo, sourceId, leadStatus, priority]);

  const loadTable = useCallback(async () => {
    setIsTableLoading(true);
    try {
      const res = await leadService.getLeads({
        page: pagination.page,
        limit: pagination.limit,
        search: tableSearch || undefined,
        status: leadStatus !== 'all' ? leadStatus : undefined,
        priority: priority !== 'all' ? priority : undefined,
        assignedTo: isAdmin && assignedTo !== 'all' ? assignedTo : undefined,
        sourceId: sourceId !== 'all' ? sourceId : undefined,
        dateFrom: dateFrom || undefined,
        dateTo: dateTo || undefined,
        sortBy,
        sortOrder,
      });
      if (res.data?.success && Array.isArray(res.data?.data)) {
        setTableLeads(res.data.data);
        if (res.data.pagination) setPagination(res.data.pagination);
      }
    } catch {
      // Fallback handled by empty table
    } finally {
      setIsTableLoading(false);
    }
  }, [
    pagination.page,
    pagination.limit,
    tableSearch,
    leadStatus,
    priority,
    isAdmin,
    assignedTo,
    sourceId,
    dateFrom,
    dateTo,
    sortBy,
    sortOrder,
  ]);

  useEffect(() => {
    loadStats();
  }, [loadStats]);

  useEffect(() => {
    loadTable();
  }, [loadTable]);

  const handleReset = () => {
    setDatePreset('all');
    setDateFrom('');
    setDateTo('');
    setAssignedTo('all');
    setSourceId('all');
    setLeadStatus('all');
    setPriority('all');
    setTableSearch('');
    setPagination((prev) => ({ ...prev, page: 1 }));
  };

  const handleCopy = async (e: React.MouseEvent, val: string, key: string, label: string) => {
    e.stopPropagation();
    if (!val) return;
    try {
      await navigator.clipboard.writeText(val);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = val;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    }
    setCopiedField(key);
    toast.success(`${label} copied`);
    setTimeout(() => setCopiedField((prev) => (prev === key ? null : prev)), 1500);
  };

  const activeFilterCount = [
    datePreset !== 'all',
    isAdmin && assignedTo !== 'all',
    sourceId !== 'all',
    leadStatus !== 'all',
    priority !== 'all',
    tableSearch.trim() !== '',
  ].filter(Boolean).length;

  const leads = data?.leads || {};
  const opps = data?.opportunities || {};
  const followUps = data?.followUps || {};
  const byStatus: Array<{ status: string; count: number }> = Array.isArray(leads.byStatus) ? leads.byStatus : [];
  const bySource: Array<{ source: string; count: number }> = Array.isArray(leads.bySource) ? leads.bySource : [];
  const byStage: Array<{ stage: string; count: number; total_value: number }> = Array.isArray(opps.byStage) ? opps.byStage : [];

  const totalLeads = Number(leads.total || 0);
  const converted = Number(leads.converted || 0);
  const convRate = totalLeads > 0 ? Math.round((converted / totalLeads) * 100) : 0;
  const salesRangeLabel = formatCardDateRange(null, dateFrom, dateTo);

  const columns: ColumnDef<any>[] = [
    {
      key: 'name',
      header: 'Lead Name & Company',
      sortable: true,
      cell: (lead: any) => {
        const fullName = `${lead.first_name || ''} ${lead.last_name || ''}`.trim() || 'Unnamed';
        return (
          <div className="flex flex-col">
            <Link href={`/contact-360?id=${lead.id}`} className="font-medium text-foreground hover:text-primary hover:underline whitespace-nowrap">
              {fullName}
            </Link>
            <span className="text-[11px] text-muted-foreground whitespace-nowrap">{lead.company || 'Individual Prospect'}</span>
          </div>
        );
      },
    },
    {
      key: 'phone',
      header: 'Contact Info',
      cell: (lead: any) => (
        <div className="flex flex-col gap-0.5 text-xs">
          <div className="flex items-center gap-1 whitespace-nowrap">
            <span className="font-mono text-foreground">{lead.phone || '-'}</span>
            {lead.phone && (
              <button
                type="button"
                onClick={(e) => handleCopy(e, lead.phone, `sales-ph-${lead.id}`, 'Phone')}
                className="p-0.5 rounded hover:bg-muted text-muted-foreground hover:text-foreground"
                title="Copy phone"
              >
                {copiedField === `sales-ph-${lead.id}` ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3" />}
              </button>
            )}
          </div>
          <span className="text-[11px] text-muted-foreground truncate max-w-[130px]">{lead.email || '-'}</span>
        </div>
      ),
    },
    {
      key: 'source',
      header: 'Source',
      cell: (lead: any) => <span className="text-xs text-muted-foreground whitespace-nowrap">{lead.source_name || 'Direct'}</span>,
    },
    {
      key: 'status',
      header: 'Status',
      sortable: true,
      cell: (lead: any) => <StatusBadge status={lead.status} />,
    },
    {
      key: 'priority',
      header: 'Priority',
      sortable: true,
      cell: (lead: any) => <PriorityBadge priority={lead.priority} />,
    },
    {
      key: 'assignedTo',
      header: 'Assigned Agent',
      cell: (lead: any) => <span className="text-xs text-muted-foreground whitespace-nowrap">{lead.assigned_to_name || 'Unassigned'}</span>,
    },
    {
      key: 'lastRemarks',
      header: 'Last Remarks',
      cell: (lead: any) => {
        const rawTs = lead.last_activity_at || lead.updated_at || lead.created_at;
        const d = rawTs ? new Date(rawTs) : null;
        if (!d || isNaN(d.getTime())) return <span className="text-muted-foreground/60">-</span>;
        const dateStr = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', day: '2-digit', month: '2-digit', year: '2-digit' }).format(d);
        const timeStr = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: true }).format(d);
        return (
          <div className="flex flex-col text-xs leading-tight whitespace-nowrap">
            <span className="text-rose-700 dark:text-rose-300 font-medium">{dateStr}</span>
            <span className="text-[11px] text-teal-600 dark:text-teal-300 font-mono mt-0.5">{timeStr}</span>
          </div>
        );
      },
    },
    {
      key: 'actions',
      header: 'Actions',
      cell: (lead: any) => (
        <div className="flex items-center gap-1">
          <Button
            variant="ghost"
            size="icon"
            className="h-7 w-7 text-indigo-600 hover:bg-indigo-50 hover:text-indigo-700"
            onClick={() => setQuickManageLead(lead)}
            title="Quick Manage, Remarks & Status"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
          </Button>
          <Link href={`/contact-360?id=${lead.id}`} title="View Client 360° Profile">
            <Button variant="ghost" size="icon" className="h-7 w-7 text-muted-foreground hover:text-foreground">
              <Eye className="h-3.5 w-3.5" />
            </Button>
          </Link>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-5 pb-10">
      <PageHeader
        title="Sales Dashboard"
        subtitle="Leads funnel, pipeline stages, follow-ups, and conversion tracking"
        breadcrumbs={[
          { label: 'Dashboard', href: '/dashboard' },
          { label: 'Sales Dashboard' },
        ]}
        actions={
          <div className="flex items-center gap-2">
            <Link href="/leads">
              <Button variant="outline" size="sm" className="h-9 gap-1.5 text-xs">
                Leads Hub <ArrowRight className="h-3.5 w-3.5" />
              </Button>
            </Link>
            {hasPermission('leads', 'all', 'create') && (
              <Link href="/leads/add">
                <Button size="sm" className="h-9 gap-1.5 text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white">
                  <Plus className="h-3.5 w-3.5" /> Add Lead
                </Button>
              </Link>
            )}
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
        agentLabel="All Sales Agents"
        activeFilterCount={activeFilterCount}
        onReset={handleReset}
        onRefresh={() => {
          loadStats();
          loadTable();
        }}
        isLoading={isLoading || isTableLoading}
        extraFilters={
          <>
            <Select
              value={sourceId}
              onValueChange={(v) => {
                setSourceId(v);
                setPagination((prev) => ({ ...prev, page: 1 }));
              }}
            >
              <SelectTrigger className="h-8 w-[145px] text-xs bg-background">
                <SelectValue placeholder="All Sources" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Sources</SelectItem>
                {sources.map((s) => (
                  <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>

            <Select
              value={leadStatus}
              onValueChange={(v) => {
                setLeadStatus(v);
                setPagination((prev) => ({ ...prev, page: 1 }));
              }}
            >
              <SelectTrigger className="h-8 w-[140px] text-xs bg-background">
                <SelectValue placeholder="All Stages" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Lead Stages</SelectItem>
                {leadStatuses.map((st) => (
                  <SelectItem key={st} value={st}>{st}</SelectItem>
                ))}
              </SelectContent>
            </Select>

            <Select
              value={priority}
              onValueChange={(v) => {
                setPriority(v);
                setPagination((prev) => ({ ...prev, page: 1 }));
              }}
            >
              <SelectTrigger className="h-8 w-[130px] text-xs bg-background">
                <SelectValue placeholder="All Priorities" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Priorities</SelectItem>
                {['Low', 'Medium', 'High', 'Urgent', 'Critical'].map((pr) => (
                  <SelectItem key={pr} value={pr}>{pr}</SelectItem>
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

      {/* Primary Sales KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatsCard
          title="Total Leads"
          value={totalLeads}
          subtext={`${Number(leads.new || 0)} New · ${Number(leads.not_connected || 0)} Not connected`}
          icon={Users}
          iconColor="text-blue-600"
          isLoading={isLoading}
        />
        <StatsCard
          title="Active Pipeline"
          value={Number(leads.active || 0)}
          subtext="Contacted, Interested & Follow-up stages"
          icon={TrendingUp}
          iconColor="text-indigo-600"
          isLoading={isLoading}
        />
        <StatsCard
          title="Converted Customers"
          value={converted}
          subtext={`${convRate}% conversion rate · ${Number(leads.not_interested || 0)} Not interested`}
          icon={CheckCircle2}
          iconColor="text-emerald-600"
          isLoading={isLoading}
        />
        <StatsCard
          title="Follow-ups Due / Overdue"
          value={`${Number(followUps.today_due || 0)} / ${Number(followUps.overdue || 0)}`}
          subtext={`${Number(followUps.completed || 0)} completed of ${Number(followUps.total || 0)}`}
          icon={Clock}
          iconColor="text-amber-600"
          isLoading={isLoading}
        />
      </div>

      {/* Two-Column Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <ChartCard
          title="Lead Pipeline Status Breakdown"
          description="Exact live counts across every CRM lead stage"
          dateRangeLabel={dateFrom || dateTo ? salesRangeLabel : 'All Time'}
          isLoading={isLoading}
        >
          {byStatus.length > 0 ? (
            <div className="space-y-3 py-1">
              {byStatus.map((stage) => {
                const pct = totalLeads > 0 ? Math.round((stage.count / totalLeads) * 100) : 0;
                const barColor = STATUS_BAR_COLORS[(stage.status || '').toLowerCase()] || 'bg-indigo-500';
                return (
                  <div key={stage.status} className="space-y-1.5">
                    <div className="flex justify-between items-center text-xs">
                      <span className="font-medium text-foreground">{stage.status}</span>
                      <span className="text-muted-foreground tabular-nums">
                        <strong className="text-foreground">{stage.count}</strong> ({pct}%)
                      </span>
                    </div>
                    <div className="h-2 w-full bg-muted rounded-full overflow-hidden">
                      <div className={`h-full ${barColor} rounded-full transition-all duration-500`} style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="text-xs text-muted-foreground py-8 text-center">No leads found for selected filters.</p>
          )}
        </ChartCard>

        <ChartCard
          title={rightPanelTab === 'deals' ? 'Opportunities by Deal Stage' : 'Leads by Source'}
          description={
            rightPanelTab === 'deals'
              ? 'Deal count and revenue value per opportunity stage'
              : 'Lead volume grouped by acquisition channel'
          }
          isLoading={isLoading}
          actionSlot={
            <div className="inline-flex items-center rounded-lg border border-border bg-background p-0.5 text-[11px]">
              <button
                type="button"
                onClick={() => setRightPanelTab('sources')}
                className={`px-2.5 py-1 rounded-md font-medium transition-colors ${
                  rightPanelTab === 'sources' ? 'bg-indigo-600 text-white' : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                Lead Sources
              </button>
              <button
                type="button"
                onClick={() => setRightPanelTab('deals')}
                className={`px-2.5 py-1 rounded-md font-medium transition-colors ${
                  rightPanelTab === 'deals' ? 'bg-indigo-600 text-white' : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                Deal Stages
              </button>
            </div>
          }
        >
          {rightPanelTab === 'deals' ? (
            byStage.length > 0 ? (
              <div className="divide-y divide-border/70">
                {byStage.map((item) => (
                  <div key={item.stage} className="flex items-center justify-between py-2.5 text-xs">
                    <div>
                      <span className="font-semibold text-foreground block">{item.stage}</span>
                      <span className="text-[11px] text-muted-foreground">{item.count} {item.count === 1 ? 'deal' : 'deals'}</span>
                    </div>
                    <span className="font-semibold text-indigo-600 dark:text-indigo-400 tabular-nums">
                      {formatCurrency(Number(item.total_value || 0))}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-muted-foreground py-8 text-center">No opportunities recorded in range.</p>
            )
          ) : bySource.length > 0 ? (
            <div className="h-56 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={bySource} layout="vertical" margin={{ top: 4, right: 16, left: 16, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" horizontal={false} className="stroke-muted" />
                  <XAxis type="number" allowDecimals={false} className="text-xs text-muted-foreground" tickLine={false} axisLine={false} />
                  <YAxis type="category" dataKey="source" width={110} className="text-xs text-muted-foreground" tickLine={false} axisLine={false} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: 'hsl(var(--card))',
                      borderColor: 'hsl(var(--border))',
                      borderRadius: '0.5rem',
                      fontSize: '12px',
                    }}
                  />
                  <Bar dataKey="count" name="Leads" fill="#4f46e5" radius={[0, 6, 6, 0]} maxBarSize={24} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <p className="text-xs text-muted-foreground py-8 text-center">No lead sources found.</p>
          )}
        </ChartCard>
      </div>

      {/* Full Paginated Leads Table matching all active Sales Dashboard filters */}
      <div className="space-y-3 rounded-xl border border-slate-200/80 dark:border-slate-800 bg-card p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-sm font-semibold text-foreground">All Matching Sales Leads</h3>
            <p className="text-[11px] text-muted-foreground">Live paginated view synced with your active dashboard filters</p>
          </div>
          <Link href="/leads" className="text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline flex items-center gap-1">
            Open Full Leads Hub <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>

        <DataTable
          columns={columns}
          data={tableLeads}
          pagination={pagination}
          isLoading={isTableLoading}
          tableWrapperClassName="max-h-[380px] overflow-auto"
          onPageChange={(page) => setPagination((prev) => ({ ...prev, page }))}
          onLimitChange={(limit) => setPagination((prev) => ({ ...prev, limit, page: 1 }))}
          onSort={(col, order) => {
            const map: Record<string, string> = { name: 'first_name' };
            setSortBy(map[col] || col);
            setSortOrder(order);
          }}
          search={{
            value: tableSearch,
            onChange: (val) => {
              setTableSearch(val);
              setPagination((prev) => ({ ...prev, page: 1 }));
            },
            placeholder: 'Search matching leads...',
          }}
          emptyState={{
            icon: Users,
            title: 'No matching leads found',
            description: 'Try adjusting your date range, agent, source, stage, or priority filters.',
          }}
        />
      </div>

      {quickManageLead && (
        <QuickManageModal
          isOpen={!!quickManageLead}
          onClose={() => setQuickManageLead(null)}
          entityType="lead"
          entity={quickManageLead}
          onSuccess={() => {
            loadStats();
            loadTable();
          }}
        />
      )}

      {/* Compact Sales Navigation Footer */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <Link href="/leads/pipeline">
          <Button variant="outline" className="w-full justify-between h-10 text-xs bg-card">
            <span>Visual Pipeline Board</span>
            <ArrowRight className="h-3.5 w-3.5 text-muted-foreground" />
          </Button>
        </Link>
        <Link href="/opportunities">
          <Button variant="outline" className="w-full justify-between h-10 text-xs bg-card">
            <span>Opportunities & Deals</span>
            <ArrowRight className="h-3.5 w-3.5 text-muted-foreground" />
          </Button>
        </Link>
        <Link href="/follow-ups/today">
          <Button variant="outline" className="w-full justify-between h-10 text-xs bg-card">
            <span>Today&apos;s Follow-ups</span>
            <ArrowRight className="h-3.5 w-3.5 text-muted-foreground" />
          </Button>
        </Link>
        <Link href="/customers">
          <Button variant="outline" className="w-full justify-between h-10 text-xs bg-card">
            <span>Customer Accounts</span>
            <ArrowRight className="h-3.5 w-3.5 text-muted-foreground" />
          </Button>
        </Link>
      </div>
    </div>
  );
}
