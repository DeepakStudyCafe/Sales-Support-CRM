"use client";

import React, { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { PageHeader } from '@/components/layout/PageHeader';
import { ChartCard } from '@/components/dashboard/ChartCard';
import { ModuleSectionCard } from '@/components/dashboard/ModuleSectionCard';
import {
  DashboardFilterBar,
  DashboardAgentOption,
  DatePresetValue,
  buildDateQueryParams,
  formatCardDateRange,
} from '@/components/dashboard/DashboardFilterBar';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useAuth } from '@/contexts/AuthContext';
import api from '@/services/api';
import {
  Users,
  PhoneCall,
  Headphones,
  CalendarCheck,
  AlertTriangle,
  Plus,
} from 'lucide-react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  PieChart,
  Pie,
  Cell,
  Legend,
} from 'recharts';
import { ExcelExportButton } from '@/components/shared/ExcelExportButton';
import { AgentLeadTrackingHub } from '@/components/dashboard/AgentLeadTrackingHub';

const STATUS_CHART_COLORS: Record<string, string> = {
  new: '#0ea5e9',
  assigned: '#6366f1',
  contacted: '#f59e0b',
  interested: '#14b8a6',
  'not connected': '#94a3b8',
  'not interested': '#ef4444',
  'follow-up': '#8b5cf6',
  converted: '#10b981',
  won: '#10b981',
  lost: '#f43f5e',
};
const FALLBACK_COLORS = ['#4f46e5', '#10b981', '#f59e0b', '#0ea5e9', '#ef4444', '#8b5cf6'];

export default function OverviewDashboardPage() {
  const { user, hasPermission } = useAuth();
  const isAdmin = ['Super Admin', 'Admin'].includes(user?.roleName || '');
  const canViewCalling = isAdmin || hasPermission('calling', 'history', 'view') || hasPermission('calling', 'calling', 'view');
  const canViewTickets = isAdmin || hasPermission('tickets', 'all', 'view') || hasPermission('tickets', 'support', 'view');

  // Filter state (defaults to All Time so initial overview reflects full accurate DB metrics)
  const [datePreset, setDatePreset] = useState<DatePresetValue>('all');
  const [dateFrom, setDateFrom] = useState<string>('');
  const [dateTo, setDateTo] = useState<string>('');
  const [assignedTo, setAssignedTo] = useState<string>('all');
  const [sourceId, setSourceId] = useState<string>('all');
  const [leadStatus, setLeadStatus] = useState<string>('all');
  const [callDirection, setCallDirection] = useState<string>('all');
  const [ticketPriority, setTicketPriority] = useState<string>('all');

  // Option lists for filters
  const [agents, setAgents] = useState<DashboardAgentOption[]>([]);
  const [sources, setSources] = useState<Array<{ id: string; name: string }>>([]);
  const [leadStatuses, setLeadStatuses] = useState<string[]>([]);

  // Data state
  const [stats, setStats] = useState<any>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [trendMode, setTrendMode] = useState<'leads' | 'calls' | 'sources'>('leads');

  useEffect(() => {
    if (isAdmin) {
      api
        .get('/users/assignable')
        .catch(() => api.get('/users?limit=100&isActive=true'))
        .then((res) => {
          if (res.data?.success && Array.isArray(res.data?.data)) {
            setAgents(res.data.data);
          }
        })
        .catch(() => {});
    }
    api
      .get('/leads/sources')
      .then((res) => {
        if (res.data?.success && Array.isArray(res.data?.data)) {
          setSources(res.data.data);
        }
      })
      .catch(() => {});
    api
      .get('/leads/statuses')
      .then((res) => {
        if (res.data?.success && Array.isArray(res.data?.data)) {
          const list = res.data.data
            .map((item: any) => (typeof item === 'string' ? item : item?.status || item?.name))
            .filter(Boolean);
          setLeadStatuses(list);
        }
      })
      .catch(() => {});
  }, [isAdmin]);

  const fetchDashboardData = useCallback(async () => {
    setIsLoading(true);
    setLoadError(null);
    try {
      const dateParams = buildDateQueryParams(datePreset, dateFrom, dateTo);
      const params: Record<string, string> = { ...dateParams };
      if (isAdmin && assignedTo !== 'all') params.assignedTo = assignedTo;
      if (sourceId !== 'all') params.sourceId = sourceId;
      if (leadStatus !== 'all') params.leadStatus = leadStatus;
      if (callDirection !== 'all') params.callDirection = callDirection;
      if (ticketPriority !== 'all') params.ticketPriority = ticketPriority;

      const res = await api.get('/dashboard/overview', { params });
      if (res.data?.success) {
        setStats(res.data.data);
      }
    } catch (err: any) {
      setLoadError(err?.response?.data?.message || 'Failed to load dashboard overview');
    } finally {
      setIsLoading(false);
    }
  }, [datePreset, dateFrom, dateTo, isAdmin, assignedTo, sourceId, leadStatus, callDirection, ticketPriority]);

  useEffect(() => {
    fetchDashboardData();
  }, [fetchDashboardData]);

  const handleResetFilters = () => {
    setDatePreset('all');
    setDateFrom('');
    setDateTo('');
    setAssignedTo('all');
    setSourceId('all');
    setLeadStatus('all');
    setCallDirection('all');
    setTicketPriority('all');
  };

  const activeFilterCount = [
    datePreset !== 'all',
    isAdmin && assignedTo !== 'all',
    sourceId !== 'all',
    leadStatus !== 'all',
    callDirection !== 'all',
    ticketPriority !== 'all',
  ].filter(Boolean).length;

  const leads = stats?.leads || {};
  const calls = stats?.calls || {};
  const followUps = stats?.followUps || {};
  const tickets = stats?.tickets || {};
  const moduleRanges = stats?.moduleRanges || {};
  const leadSourcesCount = Array.isArray(stats?.leadSourceBreakdown) ? stats.leadSourceBreakdown.length : 0;

  const leadsRangeLabel = formatCardDateRange(moduleRanges.leads, dateFrom, dateTo);
  const callsRangeLabel = formatCardDateRange(moduleRanges.calls, dateFrom, dateTo);
  const ticketsRangeLabel = formatCardDateRange(moduleRanges.tickets, dateFrom, dateTo);
  const followUpsRangeLabel = formatCardDateRange(moduleRanges.followUps, dateFrom, dateTo);

  const totalLeads = Number(leads.total_leads || 0);
  const convertedLeads = Number(leads.converted_leads || 0);
  const conversionRate = totalLeads > 0 ? Math.round((convertedLeads / totalLeads) * 100) : 0;
  const closedNegativeLeads =
    Number(leads.not_connected_leads || 0) +
    Number(leads.not_interested_leads || 0) +
    Number(leads.lost_leads || 0);

  const totalCalls = Number(calls.total_calls || 0);
  const answeredCalls = Number(calls.answered_calls || 0);
  const missedCalls = Number(calls.missed_calls || 0);
  const ivrCalls = Number(calls.managed_by_ivr || 0);
  const answerRate = totalCalls > 0 ? Math.round((answeredCalls / totalCalls) * 100) : 0;
  const missedRate = totalCalls > 0 ? Math.round((missedCalls / totalCalls) * 100) : 0;
  const avgTalkSec = Math.round(Number(calls.avg_talk_duration || 0));

  const totalTickets = Number(tickets.total || 0);
  const openTickets = Number(tickets.open || 0);
  const resolvedTickets = Number(tickets.resolved || 0);
  const overdueTickets = Number(tickets.overdue || 0);
  const resolutionRate = totalTickets > 0 ? Math.round((resolvedTickets / totalTickets) * 100) : 0;

  const leadDistribution: Array<{ name: string; value: number; color: string }> =
    Array.isArray(stats?.leadStatusBreakdown) && stats.leadStatusBreakdown.length > 0
      ? stats.leadStatusBreakdown.map((item: { status: string; count: number }, idx: number) => ({
          name: item.status,
          value: Number(item.count || 0),
          color:
            STATUS_CHART_COLORS[(item.status || '').toLowerCase()] ||
            FALLBACK_COLORS[idx % FALLBACK_COLORS.length],
        }))
      : [];

  return (
    <div className="space-y-5 pb-10">
      <PageHeader
        title={`Welcome back, ${user?.firstName || 'User'}`}
        subtitle={`${user?.roleName || 'Team'} workspace • Real-time operational metrics`}
        actions={
          <div className="flex items-center gap-2">
            <ExcelExportButton
              module="leads"
              label="Export Leads"
              variant="outline"
              size="sm"
            />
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

      {/* Rich Overview Filter Bar (replaces Client 360 banner cleanly) */}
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
        agentLabel="All Executives"
        activeFilterCount={activeFilterCount}
        onReset={handleResetFilters}
        onRefresh={fetchDashboardData}
        isLoading={isLoading}
        extraFilters={
          <>
            <Select value={sourceId} onValueChange={setSourceId}>
              <SelectTrigger className="h-8 w-[145px] text-xs bg-background">
                <SelectValue placeholder="Lead Source" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Lead Sources</SelectItem>
                {sources.map((s) => (
                  <SelectItem key={s.id} value={s.id}>
                    {s.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            <Select value={leadStatus} onValueChange={setLeadStatus}>
              <SelectTrigger className="h-8 w-[140px] text-xs bg-background">
                <SelectValue placeholder="Lead Status" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Lead Stages</SelectItem>
                {(leadStatuses.length > 0
                  ? leadStatuses
                  : ['New', 'Assigned', 'Contacted', 'Interested', 'Not connected', 'Not interested', 'Follow-up', 'Converted', 'Lost']
                ).map((st) => (
                  <SelectItem key={st} value={st}>
                    {st}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            {canViewCalling && (
              <Select value={callDirection} onValueChange={setCallDirection}>
                <SelectTrigger className="h-8 w-[135px] text-xs bg-background">
                  <SelectValue placeholder="Call Direction" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Directions</SelectItem>
                  <SelectItem value="inbound">Inbound Calls</SelectItem>
                  <SelectItem value="outbound">Outbound Calls</SelectItem>
                </SelectContent>
              </Select>
            )}

            {canViewTickets && (
              <Select value={ticketPriority} onValueChange={setTicketPriority}>
                <SelectTrigger className="h-8 w-[140px] text-xs bg-background">
                  <SelectValue placeholder="Ticket Priority" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Priorities</SelectItem>
                  <SelectItem value="Low">Low</SelectItem>
                  <SelectItem value="Medium">Medium</SelectItem>
                  <SelectItem value="High">High</SelectItem>
                  <SelectItem value="Urgent">Urgent</SelectItem>
                  <SelectItem value="Critical">Critical</SelectItem>
                </SelectContent>
              </Select>
            )}
          </>
        }
      />

      {loadError && (
        <div className="p-3 rounded-lg border border-destructive/40 bg-card flex items-center justify-between text-xs text-destructive">
          <span className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4" />
            {loadError}
          </span>
          <Button variant="outline" size="sm" onClick={fetchDashboardData}>
            Retry
          </Button>
        </div>
      )}

      {/* Module-Wise Metrics Grid (Clean white bg-card surfaces, zero heavy background fills) */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
        {/* Module 1: Sales & Leads */}
        <ModuleSectionCard
          title="Sales & Leads"
          subtitle="Pipeline volume, active stages, and lead conversions"
          icon={Users}
          iconClassName="text-blue-600 dark:text-blue-400"
          dateRangeLabel={leadsRangeLabel}
          primaryHref="/dashboard/sales"
          primaryLabel="Sales Dashboard"
          secondaryHref="/leads"
          secondaryLabel="Leads Hub"
          isLoading={isLoading}
          metrics={[
            {
              label: 'Total Leads',
              value: totalLeads,
              subtext: `${Number(leads.new_leads || 0)} New`,
            },
            {
              label: 'Active Pipeline',
              value: Number(leads.active_leads || 0),
              subtext: 'Contacted / Follow-up',
              valueClassName: 'text-indigo-600 dark:text-indigo-400',
            },
            {
              label: 'Converted',
              value: convertedLeads,
              subtext: `${conversionRate}% conv. rate`,
              valueClassName: 'text-emerald-600 dark:text-emerald-400',
            },
            {
              label: 'Drop-off / Lost',
              value: closedNegativeLeads,
              subtext: `${Number(leads.not_interested_leads || 0)} Not interested`,
              valueClassName: closedNegativeLeads > 0 ? 'text-rose-600 dark:text-rose-400' : undefined,
            },
          ]}
          footer={
            <>
              <span>
                Active Sources: <strong className="text-foreground">{leadSourcesCount}</strong> · Not Connected: <strong className="text-foreground">{Number(leads.not_connected_leads || 0)}</strong>
              </span>
              <span>
                Conversion Rate: <strong className="text-emerald-600 dark:text-emerald-400">{conversionRate}%</strong>
              </span>
            </>
          }
        />

        {/* Module 2: Calling & IVR */}
        {canViewCalling && (
          <ModuleSectionCard
            title="Calling & IVR"
            subtitle="Inbound, outbound, answered, and IVR handling"
            icon={PhoneCall}
            iconClassName="text-emerald-600 dark:text-emerald-400"
            dateRangeLabel={callsRangeLabel}
            primaryHref="/dashboard/calling"
            primaryLabel="Calling Dashboard"
            secondaryHref="/calling/history"
            secondaryLabel="Call Logs"
            isLoading={isLoading}
            metrics={[
              {
                label: 'Total Calls',
                value: totalCalls.toLocaleString('en-IN'),
                subtext: `${Number(calls.inbound_calls || 0)} In · ${Number(calls.outbound_calls || 0)} Out`,
              },
              {
                label: 'Answered',
                value: answeredCalls.toLocaleString('en-IN'),
                subtext: `${answerRate}% answer rate`,
                valueClassName: 'text-emerald-600 dark:text-emerald-400',
              },
              {
                label: 'Missed Calls',
                value: missedCalls.toLocaleString('en-IN'),
                subtext: `${missedRate}% missed`,
                valueClassName: missedCalls > 0 ? 'text-rose-600 dark:text-rose-400' : undefined,
              },
              {
                label: 'Managed by IVR',
                value: ivrCalls.toLocaleString('en-IN'),
                subtext: `Avg talk ${avgTalkSec}s`,
                valueClassName: 'text-amber-600 dark:text-amber-400',
              },
            ]}
            footer={
              <>
                <span>
                  Inbound Share: <strong className="text-foreground">{totalCalls > 0 ? Math.round((Number(calls.inbound_calls || 0) / totalCalls) * 100) : 0}%</strong>
                </span>
                <span>
                  Avg Answered Duration: <strong className="text-foreground">{avgTalkSec} sec</strong>
                </span>
              </>
            }
          />
        )}

        {/* Module 3: Support & Helpdesk */}
        {canViewTickets && (
          <ModuleSectionCard
            title="Support & Helpdesk"
            subtitle="Ticket queue status, resolution rate, and SLA tracking"
            icon={Headphones}
            iconClassName="text-violet-600 dark:text-violet-400"
            dateRangeLabel={ticketsRangeLabel}
            primaryHref="/dashboard/support"
            primaryLabel="Support Dashboard"
            secondaryHref="/tickets"
            secondaryLabel="Tickets Hub"
            isLoading={isLoading}
            metrics={[
              {
                label: 'Total Tickets',
                value: totalTickets,
                subtext: `${Number(tickets.waiting || 0)} Waiting`,
              },
              {
                label: 'Open Queue',
                value: openTickets,
                subtext: `${Number(tickets.in_progress || 0)} In Progress`,
                valueClassName: 'text-amber-600 dark:text-amber-400',
              },
              {
                label: 'Resolved',
                value: resolvedTickets,
                subtext: `${resolutionRate}% resolved`,
                valueClassName: 'text-emerald-600 dark:text-emerald-400',
              },
              {
                label: 'SLA Overdue',
                value: overdueTickets,
                subtext: overdueTickets > 0 ? 'Attention needed' : 'Within SLA',
                valueClassName: overdueTickets > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-600',
              },
            ]}
            footer={
              <>
                <span>
                  In Progress: <strong className="text-foreground">{Number(tickets.in_progress || 0)}</strong>
                </span>
                <span>
                  SLA Health: <strong className="text-foreground">{totalTickets > 0 ? Math.round(((totalTickets - overdueTickets) / totalTickets) * 100) : 100}%</strong>
                </span>
              </>
            }
          />
        )}

        {/* Module 4: Follow-ups & Customers */}
        <ModuleSectionCard
          title="Follow-ups & Customers"
          subtitle="Scheduled callbacks, overdue tasks, and active accounts"
          icon={CalendarCheck}
          iconClassName="text-amber-600 dark:text-amber-400"
          dateRangeLabel={followUpsRangeLabel}
          primaryHref="/follow-ups"
          primaryLabel="Follow-ups"
          secondaryHref="/customers"
          secondaryLabel="Customers"
          isLoading={isLoading}
          metrics={[
            {
              label: 'Due Today',
              value: Number(followUps.today_due || 0),
              subtext: 'IST today schedule',
              valueClassName: 'text-amber-600 dark:text-amber-400',
            },
            {
              label: 'Overdue Tasks',
              value: Number(followUps.overdue || 0),
              subtext: 'Past due reminders',
              valueClassName: Number(followUps.overdue || 0) > 0 ? 'text-rose-600 dark:text-rose-400' : undefined,
            },
            {
              label: 'Completed',
              value: Number(followUps.completed || 0),
              subtext: `of ${Number(followUps.total || 0)} follow-ups`,
              valueClassName: 'text-emerald-600 dark:text-emerald-400',
            },
            {
              label: 'Active Customers',
              value: Number(stats?.customers || 0),
              subtext: 'Verified accounts',
              valueClassName: 'text-indigo-600 dark:text-indigo-400',
            },
          ]}
          footer={
            <>
              <span>
                Pending Queue: <strong className="text-foreground">{Number(followUps.pending || 0)}</strong>
              </span>
              <span>
                Total Scheduled: <strong className="text-foreground">{Number(followUps.total || 0)}</strong>
              </span>
            </>
          }
        />
      </div>

      {/* Charts Row */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div className="lg:col-span-2">
          <ChartCard
            title={
              trendMode === 'leads'
                ? 'Lead Acquisition Trend'
                : trendMode === 'calls'
                  ? 'Daily Call Activity Trend'
                  : 'Leads by Acquisition Source'
            }
            description={
              trendMode === 'leads'
                ? 'Leads recorded across selected filter range'
                : trendMode === 'calls'
                  ? 'Answered vs Missed call volume (latest 30 active days)'
                  : 'Distribution across lead sources'
            }
            dateRangeLabel={trendMode === 'calls' ? callsRangeLabel : leadsRangeLabel}
            isLoading={isLoading}
            actionSlot={
              <div className="inline-flex items-center rounded-lg border border-border bg-background p-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => setTrendMode('leads')}
                  className={`px-2.5 py-1 rounded-md font-medium transition-colors ${
                    trendMode === 'leads' ? 'bg-indigo-600 text-white' : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  Leads
                </button>
                {canViewCalling && (
                  <button
                    type="button"
                    onClick={() => setTrendMode('calls')}
                    className={`px-2.5 py-1 rounded-md font-medium transition-colors ${
                      trendMode === 'calls' ? 'bg-indigo-600 text-white' : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    Calls
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setTrendMode('sources')}
                  className={`px-2.5 py-1 rounded-md font-medium transition-colors ${
                    trendMode === 'sources' ? 'bg-indigo-600 text-white' : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  Sources
                </button>
              </div>
            }
          >
            <div className="h-72 w-full">
              {trendMode === 'leads' ? (
                stats?.leadTrend?.length ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={stats.leadTrend} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} className="stroke-muted" />
                      <XAxis dataKey="date" className="text-xs text-muted-foreground" tickLine={false} axisLine={false} />
                      <YAxis allowDecimals={false} className="text-xs text-muted-foreground" tickLine={false} axisLine={false} />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: 'hsl(var(--card))',
                          borderColor: 'hsl(var(--border))',
                          borderRadius: '0.5rem',
                          fontSize: '12px',
                        }}
                      />
                      <Bar dataKey="count" name="Leads" fill="#4f46e5" radius={[6, 6, 0, 0]} maxBarSize={44} />
                    </BarChart>
                  </ResponsiveContainer>
                ) : (
                  <div className="h-full flex items-center justify-center text-xs text-muted-foreground">
                    No lead activity in selected filter window
                  </div>
                )
              ) : trendMode === 'calls' ? (
                stats?.callTrend?.length ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={stats.callTrend} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} className="stroke-muted" />
                      <XAxis dataKey="date" className="text-xs text-muted-foreground" tickLine={false} axisLine={false} />
                      <YAxis allowDecimals={false} className="text-xs text-muted-foreground" tickLine={false} axisLine={false} />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: 'hsl(var(--card))',
                          borderColor: 'hsl(var(--border))',
                          borderRadius: '0.5rem',
                          fontSize: '12px',
                        }}
                      />
                      <Legend wrapperStyle={{ fontSize: '11px' }} />
                      <Bar dataKey="answered" name="Answered" stackId="a" fill="#10b981" radius={[0, 0, 0, 0]} maxBarSize={32} />
                      <Bar dataKey="missed" name="Missed" stackId="a" fill="#f43f5e" radius={[4, 4, 0, 0]} maxBarSize={32} />
                    </BarChart>
                  </ResponsiveContainer>
                ) : (
                  <div className="h-full flex items-center justify-center text-xs text-muted-foreground">
                    No call logs in selected filter window
                  </div>
                )
              ) : stats?.leadSourceBreakdown?.length ? (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={stats.leadSourceBreakdown}
                    layout="vertical"
                    margin={{ top: 8, right: 20, left: 20, bottom: 0 }}
                  >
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
                    <Bar dataKey="count" name="Leads" fill="#0ea5e9" radius={[0, 6, 6, 0]} maxBarSize={28} />
                  </BarChart>
                </ResponsiveContainer>
              ) : (
                <div className="h-full flex items-center justify-center text-xs text-muted-foreground">
                  No source attribution recorded for current filter
                </div>
              )}
            </div>
          </ChartCard>
        </div>

        {/* Lead Status Distribution */}
        <ChartCard
          title="Lead Status Distribution"
          description="Exact stage breakdown across filtered leads"
          dateRangeLabel={leadsRangeLabel}
          isLoading={isLoading}
        >
          <div className="h-72 w-full flex flex-col justify-between">
            {leadDistribution.length > 0 ? (
              <>
                <ResponsiveContainer width="100%" height={175}>
                  <PieChart>
                    <Pie
                      data={leadDistribution}
                      cx="50%"
                      cy="50%"
                      innerRadius={48}
                      outerRadius={72}
                      paddingAngle={3}
                      dataKey="value"
                    >
                      {leadDistribution.map((entry, index) => (
                        <Cell key={`cell-${entry.name}-${index}`} fill={entry.color} />
                      ))}
                    </Pie>
                    <Tooltip
                      contentStyle={{
                        backgroundColor: 'hsl(var(--card))',
                        borderColor: 'hsl(var(--border))',
                        borderRadius: '0.5rem',
                        fontSize: '12px',
                      }}
                    />
                  </PieChart>
                </ResponsiveContainer>
                <div className="space-y-1.5 pt-2 border-t border-border/60 overflow-y-auto max-h-24 pr-1">
                  {leadDistribution.map((entry) => {
                    const pct = totalLeads > 0 ? Math.round((entry.value / totalLeads) * 100) : 0;
                    return (
                      <div key={entry.name} className="flex items-center justify-between text-xs">
                        <span className="flex items-center gap-2 text-foreground font-medium">
                          <span className="h-2.5 w-2.5 rounded-full shrink-0" style={{ backgroundColor: entry.color }} />
                          {entry.name}
                        </span>
                        <span className="text-muted-foreground tabular-nums">
                          <strong className="text-foreground">{entry.value}</strong> ({pct}%)
                        </span>
                      </div>
                    );
                  })}
                </div>
              </>
            ) : (
              <div className="h-full flex items-center justify-center text-xs text-muted-foreground">
                No leads match current filter criteria
              </div>
            )}
          </div>
        </ChartCard>
      </div>

      {/* Super Admin / Admin Executive Lead & Employee Status Hub */}
      {hasPermission('leads', 'all', 'view') && (
        <AgentLeadTrackingHub
          dateRangeLabel={leadsRangeLabel}
          externalFilters={{
            dateFrom,
            dateTo,
            assignedTo,
            sourceId,
            leadStatus,
          }}
        />
      )}
    </div>
  );
}
