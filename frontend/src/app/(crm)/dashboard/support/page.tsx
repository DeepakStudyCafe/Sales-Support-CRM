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
} from '@/components/dashboard/DashboardFilterBar';
import { StatusBadge } from '@/components/shared/StatusBadge';
import { PriorityBadge } from '@/components/shared/PriorityBadge';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useAuth } from '@/contexts/AuthContext';
import api from '@/services/api';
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

  const [agents, setAgents] = useState<DashboardAgentOption[]>([]);
  const [categories, setCategories] = useState<Array<{ id: string; name: string }>>([]);

  const [stats, setStats] = useState<any>(null);
  const [isLoading, setIsLoading] = useState(true);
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

  const loadData = useCallback(async () => {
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

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleReset = () => {
    setDatePreset('all');
    setDateFrom('');
    setDateTo('');
    setAssignedTo('all');
    setStatusFilter('all');
    setPriorityFilter('all');
    setCategoryId('all');
  };

  const activeFilterCount = [
    datePreset !== 'all',
    isAdmin && assignedTo !== 'all',
    statusFilter !== 'all',
    priorityFilter !== 'all',
    categoryId !== 'all',
  ].filter(Boolean).length;

  const total = Number(stats?.total || 0);
  const open = Number(stats?.open || 0);
  const inProgress = Number(stats?.in_progress || 0);
  const waiting = Number(stats?.waiting || 0);
  const resolved = Number(stats?.resolved || 0);
  const overdue = Number(stats?.overdue || 0);
  const slaPct = stats?.sla_compliance_pct ?? 100;

  const byPriority: Array<{ priority: string; count: number }> = Array.isArray(stats?.byPriority) ? stats.byPriority : [];
  const byCategory: Array<{ category: string; count: number }> = Array.isArray(stats?.byCategory) ? stats.byCategory : [];
  const recentTickets: any[] = Array.isArray(stats?.recentTickets) ? stats.recentTickets : [];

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
        }}
        dateFrom={dateFrom}
        dateTo={dateTo}
        onDateFromChange={setDateFrom}
        onDateToChange={setDateTo}
        showAgentFilter={isAdmin}
        agents={agents}
        selectedAgent={assignedTo}
        onAgentChange={setAssignedTo}
        agentLabel="All Support Agents"
        activeFilterCount={activeFilterCount}
        onReset={handleReset}
        onRefresh={loadData}
        isLoading={isLoading}
        extraFilters={
          <>
            <Select value={statusFilter} onValueChange={setStatusFilter}>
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

            <Select value={priorityFilter} onValueChange={setPriorityFilter}>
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

            <Select value={categoryId} onValueChange={setCategoryId}>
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
          <Button variant="outline" size="sm" onClick={loadData}>Retry</Button>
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

      {/* Live Ticket Queue Snapshot */}
      <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-card shadow-xs overflow-hidden">
        <div className="flex items-center justify-between px-4 py-3 border-b border-border/60">
          <div>
            <h3 className="text-sm font-semibold text-foreground">Support Ticket Queue</h3>
            <p className="text-[11px] text-muted-foreground">Priority & SLA-ordered tickets matching your filters</p>
          </div>
          <Link href="/tickets" className="text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline flex items-center gap-1">
            Open Full Queue <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead className="bg-indigo-50/90 dark:bg-slate-900/90 border-b border-border text-indigo-700 dark:text-indigo-300">
              <tr>
                <th className="px-3 py-2.5 font-semibold whitespace-nowrap">Ticket #</th>
                <th className="px-3 py-2.5 font-semibold whitespace-nowrap">Subject</th>
                <th className="px-3 py-2.5 font-semibold whitespace-nowrap">Customer</th>
                <th className="px-3 py-2.5 font-semibold whitespace-nowrap">Category</th>
                <th className="px-3 py-2.5 font-semibold whitespace-nowrap">Priority</th>
                <th className="px-3 py-2.5 font-semibold whitespace-nowrap">Status</th>
                <th className="px-3 py-2.5 font-semibold whitespace-nowrap">Assigned To</th>
                <th className="px-3 py-2.5 font-semibold whitespace-nowrap">SLA Due</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60 [&>tr:nth-child(odd)]:bg-white [&>tr:nth-child(even)]:bg-slate-50/80 dark:[&>tr:nth-child(odd)]:bg-slate-950 dark:[&>tr:nth-child(even)]:bg-slate-900/40">
              {isLoading ? (
                <tr>
                  <td colSpan={8} className="px-4 py-8 text-center text-muted-foreground">Loading support tickets...</td>
                </tr>
              ) : recentTickets.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-8 text-center text-muted-foreground">No tickets found for current filters.</td>
                </tr>
              ) : (
                recentTickets.map((t) => (
                  <tr key={t.id} className="hover:bg-muted/30 transition-colors">
                    <td className="px-3 py-2.5 font-mono font-semibold text-indigo-600 dark:text-indigo-400 whitespace-nowrap">
                      <Link href="/tickets" className="hover:underline">{t.ticket_number}</Link>
                    </td>
                    <td className="px-3 py-2.5 font-medium text-foreground max-w-xs truncate">{t.title}</td>
                    <td className="px-3 py-2.5 text-muted-foreground whitespace-nowrap">{t.customer_name || '-'}</td>
                    <td className="px-3 py-2.5 text-muted-foreground whitespace-nowrap">{t.category_name || '-'}</td>
                    <td className="px-3 py-2.5 whitespace-nowrap"><PriorityBadge priority={t.priority} /></td>
                    <td className="px-3 py-2.5 whitespace-nowrap"><StatusBadge status={t.status} /></td>
                    <td className="px-3 py-2.5 text-foreground whitespace-nowrap">{t.assigned_to_name || 'Unassigned'}</td>
                    <td className="px-3 py-2.5 text-muted-foreground whitespace-nowrap">
                      {t.resolution_due_at ? formatDate(t.resolution_due_at) : '-'}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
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
