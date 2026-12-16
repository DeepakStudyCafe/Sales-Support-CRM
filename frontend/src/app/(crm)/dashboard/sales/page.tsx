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
import { QuickManageModal } from '@/components/shared/QuickManageModal';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useAuth } from '@/contexts/AuthContext';
import api from '@/services/api';
import { formatCurrency } from '@/lib/utils';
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

  const [agents, setAgents] = useState<DashboardAgentOption[]>([]);
  const [sources, setSources] = useState<Array<{ id: string; name: string }>>([]);

  const [data, setData] = useState<any>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [rightPanelTab, setRightPanelTab] = useState<'sources' | 'deals'>('sources');
  const [quickManageLead, setQuickManageLead] = useState<any | null>(null);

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
  }, [isAdmin]);

  const loadData = useCallback(async () => {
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

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleReset = () => {
    setDatePreset('all');
    setDateFrom('');
    setDateTo('');
    setAssignedTo('all');
    setSourceId('all');
    setLeadStatus('all');
    setPriority('all');
  };

  const activeFilterCount = [
    datePreset !== 'all',
    isAdmin && assignedTo !== 'all',
    sourceId !== 'all',
    leadStatus !== 'all',
    priority !== 'all',
  ].filter(Boolean).length;

  const leads = data?.leads || {};
  const opps = data?.opportunities || {};
  const followUps = data?.followUps || {};
  const byStatus: Array<{ status: string; count: number }> = Array.isArray(leads.byStatus) ? leads.byStatus : [];
  const bySource: Array<{ source: string; count: number }> = Array.isArray(leads.bySource) ? leads.bySource : [];
  const byStage: Array<{ stage: string; count: number; total_value: number }> = Array.isArray(opps.byStage) ? opps.byStage : [];
  const recentLeads: any[] = Array.isArray(data?.recentLeads) ? data.recentLeads : [];

  const totalLeads = Number(leads.total || 0);
  const converted = Number(leads.converted || 0);
  const convRate = totalLeads > 0 ? Math.round((converted / totalLeads) * 100) : 0;

  return (
    <div className="space-y-5 pb-10">
      <PageHeader
        title="Sales Dashboard"
        subtitle="Leads funnel, deal value, follow-ups, and conversion tracking"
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
        }}
        dateFrom={dateFrom}
        dateTo={dateTo}
        onDateFromChange={setDateFrom}
        onDateToChange={setDateTo}
        showAgentFilter={isAdmin}
        agents={agents}
        selectedAgent={assignedTo}
        onAgentChange={setAssignedTo}
        agentLabel="All Sales Agents"
        activeFilterCount={activeFilterCount}
        onReset={handleReset}
        onRefresh={loadData}
        isLoading={isLoading}
        extraFilters={
          <>
            <Select value={sourceId} onValueChange={setSourceId}>
              <SelectTrigger className="h-8 w-[145px] text-xs bg-background">
                <SelectValue placeholder="All Sources" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Sources</SelectItem>
                {sources.map((s) => (
                  <SelectItem key={s.id} value={s.id}>
                    {s.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            <Select value={leadStatus} onValueChange={setLeadStatus}>
              <SelectTrigger className="h-8 w-[140px] text-xs bg-background">
                <SelectValue placeholder="All Stages" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Lead Stages</SelectItem>
                {['New', 'Assigned', 'Contacted', 'Interested', 'Not connected', 'Not interested', 'Follow-up', 'Converted', 'Lost'].map((st) => (
                  <SelectItem key={st} value={st}>
                    {st}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            <Select value={priority} onValueChange={setPriority}>
              <SelectTrigger className="h-8 w-[130px] text-xs bg-background">
                <SelectValue placeholder="All Priorities" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Priorities</SelectItem>
                {['Low', 'Medium', 'High', 'Urgent', 'Critical'].map((pr) => (
                  <SelectItem key={pr} value={pr}>
                    {pr}
                  </SelectItem>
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
          subtext={`Contacted, Interested & Follow-up stages`}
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
                      <div
                        className={`h-full ${barColor} rounded-full transition-all duration-500`}
                        style={{ width: `${pct}%` }}
                      />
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
                onClick={() => setRightPanelTab('deals')}
                className={`px-2.5 py-1 rounded-md font-medium transition-colors ${
                  rightPanelTab === 'deals' ? 'bg-indigo-600 text-white' : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                Deal Stages
              </button>
              <button
                type="button"
                onClick={() => setRightPanelTab('sources')}
                className={`px-2.5 py-1 rounded-md font-medium transition-colors ${
                  rightPanelTab === 'sources' ? 'bg-indigo-600 text-white' : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                Lead Sources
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

      {/* Recent Leads Table */}
      <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-card shadow-xs overflow-hidden">
        <div className="flex items-center justify-between px-4 py-3 border-b border-border/60">
          <div>
            <h3 className="text-sm font-semibold text-foreground">Recent Pipeline Leads</h3>
            <p className="text-[11px] text-muted-foreground">Latest updated prospects matching your active filters</p>
          </div>
          <Link href="/leads" className="text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline flex items-center gap-1">
            View All Leads <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead className="bg-indigo-50/90 dark:bg-slate-900/90 border-b border-border text-indigo-700 dark:text-indigo-300">
              <tr>
                <th className="px-3 py-2.5 font-semibold whitespace-nowrap">Lead Name</th>
                <th className="px-3 py-2.5 font-semibold whitespace-nowrap">Phone</th>
                <th className="px-3 py-2.5 font-semibold whitespace-nowrap">Source</th>
                <th className="px-3 py-2.5 font-semibold whitespace-nowrap">Status</th>
                <th className="px-3 py-2.5 font-semibold whitespace-nowrap">Priority</th>
                <th className="px-3 py-2.5 font-semibold whitespace-nowrap">Assigned To</th>
                <th className="px-3 py-2.5 font-semibold whitespace-nowrap">Last Remarks</th>
                <th className="px-3 py-2.5 font-semibold text-right whitespace-nowrap">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60 [&>tr:nth-child(odd)]:bg-white [&>tr:nth-child(even)]:bg-slate-50/80 dark:[&>tr:nth-child(odd)]:bg-slate-950 dark:[&>tr:nth-child(even)]:bg-slate-900/40">
              {isLoading ? (
                <tr>
                  <td colSpan={8} className="px-4 py-8 text-center text-muted-foreground">Loading sales leads...</td>
                </tr>
              ) : recentLeads.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-8 text-center text-muted-foreground">No leads match current filter criteria.</td>
                </tr>
              ) : (
                recentLeads.map((lead) => {
                  const fullName = `${lead.first_name || ''} ${lead.last_name || ''}`.trim() || 'Unnamed';
                  const rawTs = lead.last_remark_at || lead.updated_at || lead.created_at;
                  const d = rawTs ? new Date(rawTs) : null;
                  const validD = d && !isNaN(d.getTime()) ? d : null;
                  const dateStr = validD
                    ? new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', day: '2-digit', month: '2-digit', year: '2-digit' }).format(validD)
                    : '-';
                  const timeStr = validD
                    ? new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: true }).format(validD)
                    : '';
                  return (
                    <tr key={lead.id} className="hover:bg-muted/30 transition-colors">
                      <td className="px-3 py-2.5 font-medium text-foreground whitespace-nowrap">
                        <div>{fullName}</div>
                        {lead.company && <span className="text-[11px] text-muted-foreground">{lead.company}</span>}
                      </td>
                      <td className="px-3 py-2.5 font-mono text-foreground whitespace-nowrap">{lead.phone || '-'}</td>
                      <td className="px-3 py-2.5 text-muted-foreground whitespace-nowrap">{lead.source_name || 'Direct'}</td>
                      <td className="px-3 py-2.5 whitespace-nowrap"><StatusBadge status={lead.status} /></td>
                      <td className="px-3 py-2.5 whitespace-nowrap"><PriorityBadge priority={lead.priority} /></td>
                      <td className="px-3 py-2.5 text-foreground whitespace-nowrap">{lead.assigned_to_name || 'Unassigned'}</td>
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        {validD ? (
                          <div className="flex flex-col text-xs leading-tight">
                            <span className="text-rose-700 dark:text-rose-300 font-medium">{dateStr}</span>
                            <span className="text-[11px] text-teal-600 dark:text-teal-300 font-mono mt-0.5">{timeStr}</span>
                          </div>
                        ) : (
                          <span className="text-muted-foreground/60">-</span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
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
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {quickManageLead && (
        <QuickManageModal
          isOpen={!!quickManageLead}
          onClose={() => setQuickManageLead(null)}
          entityType="lead"
          entity={quickManageLead}
          onSuccess={() => {
            loadData();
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
