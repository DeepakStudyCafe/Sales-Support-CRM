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
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useAuth } from '@/contexts/AuthContext';
import api from '@/services/api';
import {
  PhoneCall,
  PhoneIncoming,
  PhoneOutgoing,
  PhoneForwarded,
  PhoneMissed,
  Megaphone,
  ShieldCheck,
  Clock,
  GitBranch,
  Tag,
  AlertTriangle,
  ArrowRight,
} from 'lucide-react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  Legend,
} from 'recharts';

export default function CallingDashboardPage() {
  const { user } = useAuth();
  const isAdmin = ['Super Admin', 'Admin'].includes(user?.roleName || '');

  // Unified filters driving ALL metrics and IVR charts
  const [datePreset, setDatePreset] = useState<DatePresetValue>('all');
  const [dateFrom, setDateFrom] = useState<string>('');
  const [dateTo, setDateTo] = useState<string>('');
  const [agentId, setAgentId] = useState<string>('all');
  const [didFilter, setDidFilter] = useState<string>('all');
  const [direction, setDirection] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<string>('all');

  const [agents, setAgents] = useState<DashboardAgentOption[]>([]);
  const [data, setData] = useState<any>(null);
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
  }, [isAdmin]);

  const loadData = useCallback(async () => {
    setIsLoading(true);
    setLoadError(null);
    try {
      const dateParams = buildDateQueryParams(datePreset, dateFrom, dateTo);
      const params: Record<string, string> = { ...dateParams };
      if (isAdmin && agentId !== 'all') params.agentId = agentId;
      if (didFilter !== 'all') params.did = didFilter;
      if (direction !== 'all') params.direction = direction;
      if (statusFilter !== 'all') params.status = statusFilter;

      const res = await api.get('/dashboard/calling', { params });
      if (res.data?.success) {
        setData(res.data.data);
      }
    } catch (err: any) {
      setLoadError(err?.response?.data?.message || 'Failed to load calling dashboard');
    } finally {
      setIsLoading(false);
    }
  }, [datePreset, dateFrom, dateTo, isAdmin, agentId, didFilter, direction, statusFilter]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleReset = () => {
    setDatePreset('all');
    setDateFrom('');
    setDateTo('');
    setAgentId('all');
    setDidFilter('all');
    setDirection('all');
    setStatusFilter('all');
  };

  const activeFilterCount = [
    datePreset !== 'all',
    isAdmin && agentId !== 'all',
    didFilter !== 'all',
    direction !== 'all',
    statusFilter !== 'all',
  ].filter(Boolean).length;

  const summary = data?.summary || {};
  const cats = data?.categories || {};
  const acc = data?.accountSummary || {};
  const cc = data?.clickConnect || {};
  const dids: string[] = Array.isArray(data?.dids) ? data.dids : [];
  const byOutcome: Array<{ outcome: string; count: number }> = Array.isArray(data?.byOutcome) ? data.byOutcome : [];
  const byFlow: Array<{ flow_name: string; total: number; answered: number; missed: number; ivr_managed: number }> =
    Array.isArray(data?.byFlow) ? data.byFlow : [];
  const byTag: Array<{ tag: string; total: number; answered: number; missed: number }> =
    Array.isArray(data?.byTag) ? data.byTag : [];
  const dailyTrend: any[] = Array.isArray(data?.dailyTrend) ? data.dailyTrend : [];

  const totalCalls = Number(summary.total || 0);
  const answered = Number(summary.answered || 0);
  const missed = Number(summary.missed || 0);
  const ivrManaged = Number(summary.managed_by_ivr || 0);
  const answerRate = totalCalls > 0 ? Math.round((answered / totalCalls) * 100) : 0;
  const missedRate = totalCalls > 0 ? Math.round((missed / totalCalls) * 100) : 0;
  const callRangeLabel = formatCardDateRange(data?.dateRange, dateFrom, dateTo);

  const channelCards = [
    {
      title: 'Incoming Calls',
      icon: PhoneIncoming,
      color: 'text-emerald-600 dark:text-emerald-400',
      stats: cats.incoming || {},
    },
    {
      title: 'Outgoing Calls',
      icon: PhoneOutgoing,
      color: 'text-indigo-600 dark:text-indigo-400',
      stats: cats.outgoing || {},
    },
    {
      title: 'Click2Call',
      icon: PhoneForwarded,
      color: 'text-sky-600 dark:text-sky-400',
      stats: cats.click2call || {},
    },
    {
      title: 'Dialer Calls',
      icon: Megaphone,
      color: 'text-amber-600 dark:text-amber-400',
      stats: cats.dialer || {},
    },
  ];

  return (
    <div className="space-y-5 pb-10">
      <PageHeader
        title="Calling Dashboard"
        subtitle="Unified telephony performance, IVR routing, and call outcomes"
        breadcrumbs={[
          { label: 'Dashboard', href: '/dashboard' },
          { label: 'Calling Dashboard' },
        ]}
        actions={
          <div className="flex items-center gap-2">
            <Link href="/calling/history">
              <Button variant="outline" size="sm" className="h-9 gap-1.5 text-xs">
                All Call Logs <ArrowRight className="h-3.5 w-3.5" />
              </Button>
            </Link>
            <Link href="/calling/click-to-call">
              <Button size="sm" className="h-9 gap-1.5 text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white">
                <PhoneCall className="h-3.5 w-3.5" /> Click-to-Call
              </Button>
            </Link>
          </div>
        }
      />

      {/* Unified Calling Filter Bar */}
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
        selectedAgent={agentId}
        onAgentChange={setAgentId}
        agentLabel="All Calling Agents"
        activeFilterCount={activeFilterCount}
        onReset={handleReset}
        onRefresh={loadData}
        isLoading={isLoading}
        extraFilters={
          <>
            <Select value={didFilter} onValueChange={setDidFilter}>
              <SelectTrigger className="h-8 w-[155px] text-xs bg-background">
                <SelectValue placeholder="All DID Numbers" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All DID Numbers</SelectItem>
                {dids.map((did) => (
                  <SelectItem key={did} value={did}>{did}</SelectItem>
                ))}
              </SelectContent>
            </Select>

            <Select value={direction} onValueChange={setDirection}>
              <SelectTrigger className="h-8 w-[135px] text-xs bg-background">
                <SelectValue placeholder="Direction" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Directions</SelectItem>
                <SelectItem value="inbound">Inbound</SelectItem>
                <SelectItem value="outbound">Outbound</SelectItem>
              </SelectContent>
            </Select>

            <Select value={statusFilter} onValueChange={setStatusFilter}>
              <SelectTrigger className="h-8 w-[145px] text-xs bg-background">
                <SelectValue placeholder="Call Status" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Statuses</SelectItem>
                <SelectItem value="answered">Answered</SelectItem>
                <SelectItem value="missed">Missed</SelectItem>
                <SelectItem value="managedbyivr">Managed by IVR</SelectItem>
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

      {/* Primary Calling KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatsCard
          title="Total Calls"
          value={totalCalls.toLocaleString('en-IN')}
          subtext={`${Number(summary.inbound || 0)} Inbound · ${Number(summary.outbound || 0)} Outbound`}
          icon={PhoneCall}
          iconColor="text-blue-600"
          isLoading={isLoading}
        />
        <StatsCard
          title="Answered Calls"
          value={answered.toLocaleString('en-IN')}
          subtext={`${answerRate}% answer rate`}
          icon={PhoneIncoming}
          iconColor="text-emerald-600"
          isLoading={isLoading}
        />
        <StatsCard
          title="Missed / Unanswered"
          value={missed.toLocaleString('en-IN')}
          subtext={`${missedRate}% missed · ${ivrManaged} Managed by IVR`}
          icon={PhoneMissed}
          iconColor="text-rose-600"
          isLoading={isLoading}
        />
        <StatsCard
          title="Avg Talk Duration"
          value={`${Math.round(Number(summary.avg_duration || 0))} sec`}
          subtext={`${Math.round(Number(summary.total_duration_sec || 0) / 60).toLocaleString('en-IN')} total talk min`}
          icon={Clock}
          iconColor="text-indigo-600"
          isLoading={isLoading}
        />
      </div>

      {/* 5-Channel IVR Breakdown + Account Footprint */}
      <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-card p-4 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-border/60">
          <div>
            <h3 className="text-sm font-semibold text-foreground">Channel Breakdown & IVR Setup</h3>
            <p className="text-[11px] text-muted-foreground">Incoming, Outgoing, Click2Call, Dialer, and Number Masking performance</p>
          </div>
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <span className="text-muted-foreground">DIDs: <strong className="text-foreground">{acc.totalDids > 0 ? acc.totalDids : dids.length}</strong></span>
            <span className="text-muted-foreground">Flows: <strong className="text-foreground">{acc.totalFlows > 0 ? acc.totalFlows : byFlow.filter((f) => f.flow_name !== 'Direct / Unassigned').length}</strong></span>
            <span className="text-muted-foreground">Departments: <strong className="text-foreground">{acc.totalDepartments ?? 0}</strong></span>
            <span className="text-muted-foreground">Queues: <strong className="text-foreground">{acc.totalQueues ?? 0}</strong></span>
            <span className="text-muted-foreground">Blocked: <strong className="text-rose-600">{acc.blockedNumbers ?? 0}</strong></span>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          {channelCards.map((c) => {
            const Icon = c.icon;
            const total = Number(c.stats.total || 0);
            const ans = Number(c.stats.answered || 0);
            const miss = Number(c.stats.missed || 0);
            const avgDur = Math.round(Number(c.stats.avgDuration || 0));
            return (
              <div key={c.title} className="rounded-lg border border-slate-200/70 dark:border-slate-800/80 bg-slate-50/60 dark:bg-slate-900/35 p-3.5 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-muted-foreground">{c.title}</span>
                  <Icon className={`h-4 w-4 ${c.color}`} />
                </div>
                <div className="text-xl font-bold text-foreground tabular-nums">{total.toLocaleString('en-IN')}</div>
                <div className="flex items-center justify-between text-[11px] pt-1 border-t border-border/50">
                  <span className="text-emerald-600">Ans: <strong>{ans}</strong></span>
                  <span className="text-rose-600">Miss: <strong>{miss}</strong></span>
                  <span className="text-muted-foreground">Avg: <strong>{avgDur}s</strong></span>
                </div>
              </div>
            );
          })}

          <div className="rounded-lg border border-slate-200/70 dark:border-slate-800/80 bg-slate-50/60 dark:bg-slate-900/35 p-3.5 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-muted-foreground">Click Connect</span>
              <ShieldCheck className="h-4 w-4 text-amber-600" />
            </div>
            <div className="text-xl font-bold text-foreground tabular-nums">{Number(cc.total || 0)}</div>
            <div className="flex items-center justify-between text-[11px] text-muted-foreground pt-1 border-t border-border/50">
              <span>Single: <strong>{Number(cc.single || 0)}</strong></span>
              <span>Persist: <strong>{Number(cc.persistent || 0)}</strong></span>
            </div>
          </div>
        </div>
      </div>

      {/* Daily Trend Chart + Outcome / Note Status */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div className="lg:col-span-2">
          <ChartCard
            title="Daily Call Volume Trend"
            description="Answered, Missed, and IVR-managed calls across recent active days"
            dateRangeLabel={callRangeLabel}
            isLoading={isLoading}
          >
            <div className="h-72 w-full">
              {dailyTrend.length > 0 ? (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={dailyTrend} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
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
                    <Bar dataKey="answered" name="Answered" stackId="calls" fill="#10b981" maxBarSize={28} />
                    <Bar dataKey="missed" name="Missed" stackId="calls" fill="#f43f5e" maxBarSize={28} />
                    <Bar dataKey="ivr" name="Managed by IVR" stackId="calls" fill="#f59e0b" radius={[4, 4, 0, 0]} maxBarSize={28} />
                  </BarChart>
                </ResponsiveContainer>
              ) : (
                <div className="h-full flex items-center justify-center text-xs text-muted-foreground">
                  No daily call data in selected filter range
                </div>
              )}
            </div>
          </ChartCard>
        </div>

        <ChartCard
          title="Call Note Status & Outcomes"
          description="Post-call note dispositions tagged by agents"
          dateRangeLabel={callRangeLabel}
          isLoading={isLoading}
        >
          <div className="max-h-72 overflow-y-auto divide-y divide-border/60 pr-1">
            {byOutcome.length > 0 ? (
              byOutcome.map((item) => {
                const pct = totalCalls > 0 ? Math.round((item.count / totalCalls) * 100) : 0;
                return (
                  <div key={item.outcome} className="flex items-center justify-between py-2 text-xs">
                    <span className="font-medium text-foreground truncate pr-2">{item.outcome}</span>
                    <span className="tabular-nums text-muted-foreground shrink-0">
                      <strong className="text-indigo-600 dark:text-indigo-400">{item.count}</strong> ({pct}%)
                    </span>
                  </div>
                );
              })
            ) : (
              <p className="text-xs text-muted-foreground py-10 text-center">No call outcomes logged for current filters</p>
            )}
          </div>
        </ChartCard>
      </div>

      {/* Call Flow Breakdown & Tag Distribution */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-card shadow-xs overflow-hidden">
          <div className="px-4 py-3 border-b border-border/60 flex items-center gap-2">
            <GitBranch className="h-4 w-4 text-indigo-600" />
            <h3 className="text-sm font-semibold text-foreground">Call Flow Breakdown</h3>
          </div>
          <div className="overflow-x-auto max-h-72">
            <table className="w-full text-left text-xs border-collapse">
              <thead className="sticky top-0 bg-indigo-50/95 dark:bg-slate-900/95 border-b border-border text-indigo-700 dark:text-indigo-300">
                <tr>
                  <th className="px-3 py-2.5 font-semibold">Call Flow</th>
                  <th className="px-3 py-2.5 font-semibold">Total</th>
                  <th className="px-3 py-2.5 font-semibold">Answered</th>
                  <th className="px-3 py-2.5 font-semibold">Missed</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60 [&>tr:nth-child(odd)]:bg-white [&>tr:nth-child(even)]:bg-slate-50/80 dark:[&>tr:nth-child(odd)]:bg-slate-950 dark:[&>tr:nth-child(even)]:bg-slate-900/40">
                {byFlow.length === 0 ? (
                  <tr><td colSpan={4} className="p-6 text-center text-muted-foreground">No call flow metrics in range.</td></tr>
                ) : (
                  byFlow.map((f, idx) => (
                    <tr key={`${f.flow_name}-${idx}`}>
                      <td className="px-3 py-2.5 font-medium text-foreground">{f.flow_name}</td>
                      <td className="px-3 py-2.5 font-mono tabular-nums">{f.total}</td>
                      <td className="px-3 py-2.5 font-mono tabular-nums text-emerald-600">{f.answered}</td>
                      <td className="px-3 py-2.5 font-mono tabular-nums text-rose-600">{f.missed}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        <ChartCard
          title="Call Tags Distribution"
          description="Automated and manual tags across filtered calls"
          isLoading={isLoading}
          actionSlot={<Tag className="h-4 w-4 text-emerald-600" />}
        >
          {byTag.length === 0 ? (
            <p className="text-xs text-muted-foreground py-8 text-center">No call tags recorded in selected filter range.</p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {byTag.map((t, idx) => (
                <Badge key={`${t.tag}-${idx}`} variant="outline" className="px-3 py-1.5 text-xs gap-2 bg-background">
                  <span>{t.tag}</span>
                  <span className="font-mono font-bold text-indigo-600 dark:text-indigo-400">{t.total}</span>
                </Badge>
              ))}
            </div>
          )}
        </ChartCard>
      </div>

      {/* Calling Shortcuts */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <Link href="/calling/history">
          <Button variant="outline" className="w-full justify-between h-10 text-xs bg-card">
            <span>Real-time Call Logs</span>
            <ArrowRight className="h-3.5 w-3.5 text-muted-foreground" />
          </Button>
        </Link>
        <Link href="/calling/campaigns">
          <Button variant="outline" className="w-full justify-between h-10 text-xs bg-card">
            <span>Dialer & Campaigns</span>
            <ArrowRight className="h-3.5 w-3.5 text-muted-foreground" />
          </Button>
        </Link>
        <Link href="/calling/ivr-settings">
          <Button variant="outline" className="w-full justify-between h-10 text-xs bg-card">
            <span>IVR Webhooks & API</span>
            <ArrowRight className="h-3.5 w-3.5 text-muted-foreground" />
          </Button>
        </Link>
        <Link href="/calling/recordings">
          <Button variant="outline" className="w-full justify-between h-10 text-xs bg-card">
            <span>Call Recordings</span>
            <ArrowRight className="h-3.5 w-3.5 text-muted-foreground" />
          </Button>
        </Link>
      </div>
    </div>
  );
}
