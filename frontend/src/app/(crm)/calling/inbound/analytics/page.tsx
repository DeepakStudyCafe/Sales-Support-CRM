"use client";

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import Link from 'next/link';
import { PageHeader } from '@/components/layout/PageHeader';
import { ChartCard } from '@/components/dashboard/ChartCard';
import {
  DatePresetValue,
  computeIstPresetDates,
  formatCardDateRange,
} from '@/components/dashboard/DashboardFilterBar';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import api from '@/services/api';
import { cn } from '@/lib/utils';
import { toast } from 'sonner';
import {
  ArrowLeft,
  Calendar,
  Clock,
  GitBranch,
  PhoneOff,
  RefreshCw,
  Tag,
  X,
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
  LabelList,
  Legend,
} from 'recharts';

const STATUS_COLORS: Record<string, string> = {
  answered: '#10b981',
  'managed by ivr': '#f59e0b',
  missed: '#ef4444',
};

const DISC_COLORS: Record<string, string> = {
  customer: '#4f46e5',
  agent: '#0ea5e9',
  unspecified: '#94a3b8',
};

const PALETTE = ['#4f46e5', '#10b981', '#0ea5e9', '#f59e0b', '#8b5cf6', '#ec4899', '#14b8a6', '#ef4444'];

const DATE_PILLS: Array<{ id: DatePresetValue; label: string }> = [
  { id: 'all', label: 'All Time' },
  { id: 'today', label: 'Today' },
  { id: 'yesterday', label: 'Yesterday' },
  { id: 'this_week', label: 'This Week' },
  { id: 'last_7', label: 'Last 7 Days' },
  { id: 'last_30', label: 'Last 30 Days' },
  { id: 'this_month', label: 'This Month' },
  { id: 'last_month', label: 'Last Month' },
];

function pctNum(part: number, total: number, decimals = 1): number {
  if (!total || total <= 0 || !part) return 0;
  return Number(((part / total) * 100).toFixed(decimals));
}

function fmtSecs(secs: number): string {
  const s = Math.round(Number(secs || 0));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  const r = s % 60;
  return r > 0 ? `${m}m ${r}s` : `${m}m`;
}

function getInitials(name: string): string {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

function statusHex(status: string, idx = 0): string {
  return STATUS_COLORS[String(status || '').toLowerCase().trim()] || PALETTE[idx % PALETTE.length];
}

function discHex(name: string, idx = 0): string {
  return DISC_COLORS[String(name || '').toLowerCase().trim()] || PALETTE[idx % PALETTE.length];
}

function AnsPill({ value }: { value: number }) {
  const tone =
    value >= 50
      ? 'text-emerald-700 dark:text-emerald-400 border-emerald-200 dark:border-emerald-800/60'
      : value >= 20
        ? 'text-indigo-700 dark:text-indigo-400 border-indigo-200 dark:border-indigo-800/60'
        : 'text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-700';

  return (
    <span className={cn('inline-flex items-center px-2 py-0.5 rounded-full border text-[11px] font-mono font-semibold tabular-nums', tone)}>
      {value}%
    </span>
  );
}

function CleanTooltip({
  active,
  payload,
  label,
  totalCalls,
}: {
  active?: boolean;
  payload?: any[];
  label?: string;
  totalCalls: number;
}) {
  if (!active || !payload || payload.length === 0) return null;
  const row = payload[0]?.payload || {};
  const isSlice = payload.length === 1 && String(payload[0]?.dataKey) === 'total';

  return (
    <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-popover px-3 py-2 text-xs shadow-lg min-w-[175px]">
      <div className="font-semibold text-foreground mb-1 pb-1 border-b border-border/60">
        {label || row.status || row.name}
      </div>
      <div className="space-y-1">
        {payload.map((entry: any) => {
          const val = Number(entry.value || 0);
          const isPct = String(entry.dataKey).endsWith('Pct') || String(entry.name || '').includes('%');
          return (
            <div key={entry.name} className="flex items-center justify-between gap-4">
              <span className="flex items-center gap-1.5 text-muted-foreground">
                <span
                  className="h-2 w-2 rounded-full shrink-0"
                  style={{ backgroundColor: entry.color || entry.fill || '#4f46e5' }}
                />
                {entry.name}
              </span>
              <span className="font-mono font-semibold text-foreground tabular-nums">
                {isPct
                  ? `${val}%`
                  : isSlice && totalCalls > 0
                    ? `${val} (${pctNum(val, totalCalls)}%)`
                    : val}
              </span>
            </div>
          );
        })}
        {typeof row.ansPct === 'number' && !payload.some((p) => p.dataKey === 'ansPct') && (
          <div className="flex items-center justify-between gap-4 pt-1 mt-1 border-t border-border/50 text-muted-foreground">
            <span>Answer Rate</span>
            <span className="font-mono font-semibold text-emerald-600 dark:text-emerald-400">{row.ansPct}%</span>
          </div>
        )}
      </div>
    </div>
  );
}

export default function InboundCallsAnalyticsPage() {
  const [datePreset, setDatePreset] = useState<DatePresetValue>('all');
  const [dateFrom, setDateFrom] = useState<string>('');
  const [dateTo, setDateTo] = useState<string>('');
  const [dateChartMode, setDateChartMode] = useState<'count' | 'answered' | 'missed'>('count');

  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [analytics, setAnalytics] = useState<any>(null);

  const fetchAnalytics = useCallback(async () => {
    setIsLoading(true);
    try {
      const params: Record<string, string> = { direction: 'inbound' };
      if (dateFrom) params.dateFrom = dateFrom;
      if (dateTo) params.dateTo = dateTo;

      const res = await api.get('/calls/analytics', { params });
      if (res.data?.success && res.data?.data) {
        setAnalytics(res.data.data);
      }
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to load Incoming Calls Analytics');
    } finally {
      setIsLoading(false);
    }
  }, [dateFrom, dateTo]);

  useEffect(() => {
    fetchAnalytics();
  }, [fetchAnalytics]);

  const handlePillClick = (preset: DatePresetValue) => {
    const { dateFrom: df, dateTo: dt } = computeIstPresetDates(preset);
    setDatePreset(preset);
    setDateFrom(df);
    setDateTo(dt);
  };

  const handleResetFilters = () => {
    setDatePreset('all');
    setDateFrom('');
    setDateTo('');
  };

  const isFiltered = datePreset !== 'all' || Boolean(dateFrom) || Boolean(dateTo);

  const summary = analytics?.summary || {
    total: 0,
    answered: 0,
    managedbyivr: 0,
    missed: 0,
    with_recording: 0,
    with_notes: 0,
    avg_duration: 0,
    avg_ivr_duration: 0,
    avg_ring_duration: 0,
    min_date: null,
    max_date: null,
  };

  const totalCalls = Number(summary.total || 0);

  const byDate = useMemo(() => {
    const raw: Array<{
      isoDate: string;
      label: string;
      total: number;
      answered: number;
      managedbyivr: number;
      missed: number;
    }> = analytics?.byDate || [];
    return raw.map((d) => ({
      ...d,
      ansPct: pctNum(d.answered, d.total),
      missedPct: pctNum(d.missed + d.managedbyivr, d.total),
    }));
  }, [analytics?.byDate]);

  const byStatus = useMemo(() => {
    const raw: Array<{ status: string; total: number }> = analytics?.byStatus || [];
    return raw.map((s, idx) => ({
      ...s,
      sharePct: pctNum(s.total, totalCalls),
      color: statusHex(s.status, idx),
    }));
  }, [analytics?.byStatus, totalCalls]);

  const byFlow = useMemo(() => {
    const raw: Array<{
      name: string;
      total: number;
      answered: number;
      managedbyivr: number;
      missed: number;
      avgIvrDuration: number;
    }> = analytics?.byFlow || [];
    return raw.map((r) => ({
      ...r,
      sharePct: pctNum(r.total, totalCalls),
      ansPct: pctNum(r.answered, r.total),
    }));
  }, [analytics?.byFlow, totalCalls]);

  const byAgent = useMemo(() => {
    const raw: Array<{
      name: string;
      total: number;
      answered: number;
      missed: number;
    }> = analytics?.byAgent || [];
    return raw.map((r) => ({
      ...r,
      sharePct: pctNum(r.total, totalCalls),
      ansPct: pctNum(r.answered, r.total),
    }));
  }, [analytics?.byAgent, totalCalls]);

  const byDisconnectedBy = useMemo(() => {
    const raw: Array<{
      name: string;
      total: number;
      answered: number;
      managedbyivr: number;
      missed: number;
    }> = analytics?.byDisconnectedBy || [];
    return raw.map((d, idx) => ({
      ...d,
      sharePct: pctNum(d.total, totalCalls),
      color: discHex(d.name, idx),
    }));
  }, [analytics?.byDisconnectedBy, totalCalls]);

  const byNoteStatus = useMemo(() => {
    const raw: Array<{
      name: string;
      total: number;
      answered: number;
      managedbyivr: number;
      missed: number;
    }> = analytics?.byNoteStatus || [];
    return raw.map((n, idx) => ({
      ...n,
      sharePct: pctNum(n.total, totalCalls),
      ansPct: pctNum(n.answered, n.total),
      color: PALETTE[idx % PALETTE.length],
    }));
  }, [analytics?.byNoteStatus, totalCalls]);

  const byHour = useMemo(() => {
    const raw: Array<{
      hour: number;
      hourSlot: string;
      total: number;
      answered: number;
      managedbyivr: number;
      missed: number;
    }> = analytics?.byHour || [];
    return raw.map((h) => ({
      ...h,
      sharePct: pctNum(h.total, totalCalls),
      ansPct: pctNum(h.answered, h.total),
    }));
  }, [analytics?.byHour, totalCalls]);

  const dateRangeLabel = formatCardDateRange(
    { minDate: summary.min_date, maxDate: summary.max_date },
    dateFrom,
    dateTo
  );

  return (
    <div className="space-y-4 pb-6">
      <PageHeader
        title="Incoming Calls Analytics & Insights"
        subtitle="IST breakdown across call dates, statuses, IVR flows, agents, disconnected by, note statuses & hourly volume"
        breadcrumbs={[
          { label: 'Calling & IVR', href: '/calling' },
          { label: 'Incoming Calls', href: '/calling/inbound' },
          { label: 'Analytics' },
        ]}
        actions={
          <Link href="/calling/inbound">
            <Button variant="outline" size="sm" className="h-8 gap-1.5 text-xs font-medium">
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to Incoming Calls
            </Button>
          </Link>
        }
      />

      {/* Sleek Single-Row IST Period Pill Bar */}
      <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-card px-3 py-2.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-1 bg-muted/60 p-1 rounded-lg">
          {DATE_PILLS.map((pill) => {
            const active = datePreset === pill.id;
            return (
              <button
                key={pill.id}
                type="button"
                onClick={() => handlePillClick(pill.id)}
                className={cn(
                  'px-2.5 py-1 rounded-md text-xs font-medium transition-all whitespace-nowrap',
                  active
                    ? 'bg-background text-foreground shadow-xs font-semibold'
                    : 'text-muted-foreground hover:text-foreground'
                )}
              >
                {pill.label}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5">
            <Calendar className="h-3.5 w-3.5 text-muted-foreground hidden sm:block" />
            <Input
              type="date"
              aria-label="From Date"
              value={dateFrom}
              onChange={(e) => {
                setDateFrom(e.target.value);
                setDatePreset('custom');
              }}
              className="h-8 w-[132px] text-xs bg-background"
            />
            <span className="text-xs text-muted-foreground">to</span>
            <Input
              type="date"
              aria-label="To Date"
              value={dateTo}
              onChange={(e) => {
                setDateTo(e.target.value);
                setDatePreset('custom');
              }}
              className="h-8 w-[132px] text-xs bg-background"
            />
          </div>

          {isFiltered && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={handleResetFilters}
              className="h-8 px-2.5 text-xs bg-rose-50 text-rose-600 border border-rose-200 hover:bg-rose-100 hover:text-rose-700 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800/60 dark:hover:bg-rose-950/70 gap-1"
            >
              <X className="h-3.5 w-3.5" />
              Clear
            </Button>
          )}

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={fetchAnalytics}
            disabled={isLoading}
            className="h-8 px-2.5 text-xs gap-1.5"
          >
            <RefreshCw className={cn('h-3.5 w-3.5', isLoading && 'animate-spin')} />
            Refresh
          </Button>
        </div>
      </div>

      {/* Row 1: Date Wise Trend (7 cols) & Status Distribution (5 cols) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        <div className="xl:col-span-7">
          <ChartCard
            title="Incoming Call Date Wise Trend (IST)"
            description="Daily inbound call volume, answer % and non-answered %"
            dateRangeLabel={dateRangeLabel}
            isLoading={isLoading}
            actionSlot={
              <div className="inline-flex items-center rounded-lg border border-border/80 bg-muted/50 p-0.5 text-[11px]">
                {(
                  [
                    { id: 'count', label: 'Calls' },
                    { id: 'answered', label: 'Ans %' },
                    { id: 'missed', label: 'Unans %' },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setDateChartMode(tab.id)}
                    className={cn(
                      'px-2.5 py-1 rounded-md font-medium transition-colors',
                      dateChartMode === tab.id
                        ? 'bg-background text-foreground shadow-xs font-semibold'
                        : 'text-muted-foreground hover:text-foreground'
                    )}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            }
          >
            {byDate.length === 0 ? (
              <div className="h-[240px] flex items-center justify-center text-xs text-muted-foreground">
                No incoming calls found for the selected period
              </div>
            ) : (
              <div className="h-[240px] w-full">
                <ResponsiveContainer width="100%" height={240} minWidth={0}>
                  {dateChartMode === 'count' ? (
                    <BarChart data={byDate.slice(-14)} margin={{ top: 8, right: 10, left: -16, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.2)" vertical={false} />
                      <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                      <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                      <Tooltip content={<CleanTooltip totalCalls={totalCalls} />} />
                      <Legend wrapperStyle={{ fontSize: '11px' }} />
                      <Bar dataKey="total" name="Total Calls" fill="#4f46e5" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="answered" name="Answered" fill="#10b981" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="managedbyivr" name="Managed by IVR" fill="#f59e0b" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  ) : dateChartMode === 'answered' ? (
                    <BarChart data={byDate.slice(-14)} margin={{ top: 18, right: 10, left: -12, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.2)" vertical={false} />
                      <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                      <YAxis domain={[0, 100]} unit="%" tick={{ fontSize: 11 }} />
                      <Tooltip content={<CleanTooltip totalCalls={totalCalls} />} />
                      <Bar dataKey="ansPct" name="Answered %" fill="#10b981" radius={[4, 4, 0, 0]}>
                        <LabelList
                          dataKey="ansPct"
                          position="top"
                          formatter={(v: any) => (Number(v) > 0 ? `${v}%` : '')}
                          style={{ fontSize: 10, fill: '#059669', fontWeight: 600 }}
                        />
                      </Bar>
                    </BarChart>
                  ) : (
                    <BarChart data={byDate.slice(-14)} margin={{ top: 18, right: 10, left: -12, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.2)" vertical={false} />
                      <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                      <YAxis domain={[0, 100]} unit="%" tick={{ fontSize: 11 }} />
                      <Tooltip content={<CleanTooltip totalCalls={totalCalls} />} />
                      <Bar dataKey="missedPct" name="Unanswered / IVR %" fill="#f59e0b" radius={[4, 4, 0, 0]}>
                        <LabelList
                          dataKey="missedPct"
                          position="top"
                          formatter={(v: any) => (Number(v) > 0 ? `${v}%` : '')}
                          style={{ fontSize: 10, fill: '#d97706', fontWeight: 600 }}
                        />
                      </Bar>
                    </BarChart>
                  )}
                </ResponsiveContainer>
              </div>
            )}
          </ChartCard>
        </div>

        <div className="xl:col-span-5">
          <ChartCard
            title="Call Status Distribution"
            description="Share % across Answered, Managed by IVR & Missed"
            dateRangeLabel={dateRangeLabel}
            isLoading={isLoading}
          >
            {byStatus.length === 0 ? (
              <div className="h-[240px] flex items-center justify-center text-xs text-muted-foreground">
                No status data available
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-center min-h-[240px]">
                <div className="sm:col-span-5 h-[190px] relative">
                  <ResponsiveContainer width="100%" height={190} minWidth={0}>
                    <PieChart>
                      <Pie
                        data={byStatus}
                        dataKey="total"
                        nameKey="status"
                        cx="50%"
                        cy="50%"
                        innerRadius={48}
                        outerRadius={74}
                        paddingAngle={3}
                      >
                        {byStatus.map((entry) => (
                          <Cell key={entry.status} fill={entry.color} />
                        ))}
                      </Pie>
                      <Tooltip content={<CleanTooltip totalCalls={totalCalls} />} />
                    </PieChart>
                  </ResponsiveContainer>
                  <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
                    <span className="text-xl font-bold text-foreground tabular-nums">{totalCalls}</span>
                    <span className="text-[10px] font-medium text-muted-foreground uppercase">Calls</span>
                  </div>
                </div>

                <div className="sm:col-span-7 divide-y divide-border/50">
                  {byStatus.map((st) => (
                    <div key={st.status} className="py-2 flex items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="h-2.5 w-2.5 rounded-full shrink-0" style={{ backgroundColor: st.color }} />
                        <span className="font-semibold truncate" style={{ color: st.color }}>
                          {st.status}
                        </span>
                      </div>
                      <div className="flex items-center gap-2 font-mono tabular-nums shrink-0">
                        <span className="font-semibold text-foreground">{st.total}</span>
                        <span className="font-semibold text-[11px]" style={{ color: st.color }}>
                          {st.sharePct}%
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </ChartCard>
        </div>
      </div>

      {/* Row 2: Last Flow Wise & Agent Wise Side-by-Side */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        <ChartCard
          title="Last Flow Wise Breakdown"
          description="IVR routing flows, volume share % & answer rates"
          dateRangeLabel={dateRangeLabel}
          isLoading={isLoading}
        >
          {byFlow.length === 0 ? (
            <div className="h-[260px] flex items-center justify-center text-xs text-muted-foreground">
              No flow data found
            </div>
          ) : (
            <div className="space-y-3">
              <div className="h-[210px] w-full">
                <ResponsiveContainer width="100%" height={210} minWidth={0}>
                  <BarChart data={byFlow.slice(0, 6)} margin={{ top: 8, right: 10, left: -16, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.2)" vertical={false} />
                    <XAxis
                      dataKey="name"
                      tick={{ fontSize: 10 }}
                      tickFormatter={(v) => (String(v).length > 14 ? `${String(v).slice(0, 14)}…` : v)}
                    />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                    <Tooltip content={<CleanTooltip totalCalls={totalCalls} />} />
                    <Legend verticalAlign="top" wrapperStyle={{ fontSize: '11px', paddingBottom: '6px' }} />
                    <Bar dataKey="total" name="Total Calls" fill="#4f46e5" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="answered" name="Answered" fill="#10b981" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>

              <div className="overflow-x-auto border-t border-border/60 pt-2 max-h-[210px] overflow-y-auto">
                <table className="w-full text-xs text-left border-collapse">
                  <thead className="sticky top-0 bg-card border-b border-border/70 text-[11px] uppercase tracking-wider text-muted-foreground">
                    <tr>
                      <th className="py-1.5 px-2 font-semibold">Last Flow</th>
                      <th className="py-1.5 px-2 text-right font-semibold">Calls</th>
                      <th className="py-1.5 px-2 text-right font-semibold">Share %</th>
                      <th className="py-1.5 px-2 text-right font-semibold">Answered</th>
                      <th className="py-1.5 px-2 text-center font-semibold">Ans %</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/50">
                    {byFlow.map((row) => (
                      <tr key={row.name} className="hover:bg-muted/30 transition-colors">
                        <td className="py-1.5 px-2 font-semibold text-foreground flex items-center gap-1.5">
                          <GitBranch className="h-3.5 w-3.5 text-indigo-500 shrink-0" />
                          <span className="truncate max-w-[190px]" title={row.name}>{row.name}</span>
                        </td>
                        <td className="py-1.5 px-2 text-right font-mono font-semibold text-foreground tabular-nums">
                          {row.total}
                        </td>
                        <td className="py-1.5 px-2 text-right font-mono text-muted-foreground tabular-nums">
                          {row.sharePct}%
                        </td>
                        <td className="py-1.5 px-2 text-right font-mono font-semibold text-emerald-600 dark:text-emerald-400 tabular-nums">
                          {row.answered}
                        </td>
                        <td className="py-1.5 px-2 text-center">
                          <AnsPill value={row.ansPct} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </ChartCard>

        <ChartCard
          title="Agent Wise Call Handling"
          description="Calls ringed per agent, answered count & answer rate %"
          dateRangeLabel={dateRangeLabel}
          isLoading={isLoading}
        >
          {byAgent.length === 0 ? (
            <div className="h-[260px] flex items-center justify-center text-xs text-muted-foreground">
              No agent routing data found
            </div>
          ) : (
            <div className="space-y-3">
              <div className="h-[210px] w-full">
                <ResponsiveContainer width="100%" height={210} minWidth={0}>
                  <BarChart data={byAgent.slice(0, 8)} margin={{ top: 8, right: 10, left: -16, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.2)" vertical={false} />
                    <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                    <Tooltip content={<CleanTooltip totalCalls={totalCalls} />} />
                    <Legend verticalAlign="top" wrapperStyle={{ fontSize: '11px', paddingBottom: '6px' }} />
                    <Bar dataKey="total" name="Calls Ringed" fill="#8b5cf6" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="answered" name="Answered" fill="#10b981" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>

              <div className="overflow-x-auto border-t border-border/60 pt-2 max-h-[210px] overflow-y-auto">
                <table className="w-full text-xs text-left border-collapse">
                  <thead className="sticky top-0 bg-card border-b border-border/70 text-[11px] uppercase tracking-wider text-muted-foreground">
                    <tr>
                      <th className="py-1.5 px-2 font-semibold">Agent</th>
                      <th className="py-1.5 px-2 text-right font-semibold">Ringed</th>
                      <th className="py-1.5 px-2 text-right font-semibold">Answered</th>
                      <th className="py-1.5 px-2 text-right font-semibold">Missed</th>
                      <th className="py-1.5 px-2 text-center font-semibold">Ans %</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/50">
                    {byAgent.map((row) => (
                      <tr key={row.name} className="hover:bg-muted/30 transition-colors">
                        <td className="py-1.5 px-2">
                          <div className="flex items-center gap-2">
                            <span className="h-6 w-6 rounded-full border border-violet-200/80 dark:border-violet-800 text-violet-700 dark:text-violet-300 text-[10px] font-bold flex items-center justify-center shrink-0">
                              {getInitials(row.name)}
                            </span>
                            <span className="font-semibold text-foreground">{row.name}</span>
                          </div>
                        </td>
                        <td className="py-1.5 px-2 text-right font-mono font-semibold text-foreground tabular-nums">
                          {row.total}
                        </td>
                        <td className="py-1.5 px-2 text-right font-mono font-semibold text-emerald-600 dark:text-emerald-400 tabular-nums">
                          {row.answered}
                        </td>
                        <td className="py-1.5 px-2 text-right font-mono text-rose-600 dark:text-rose-400 tabular-nums">
                          {row.missed}
                        </td>
                        <td className="py-1.5 px-2 text-center">
                          <AnsPill value={row.ansPct} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </ChartCard>
      </div>

      {/* Row 3: Disconnected By & Durations (5 cols) + Note Status Wise (7 cols) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-stretch">
        <div className="xl:col-span-5 flex flex-col">
          <ChartCard
            title="Disconnected By & Durations"
            description="Who disconnected the call & average IVR / Ring / Talk times"
            dateRangeLabel={dateRangeLabel}
            isLoading={isLoading}
          >
            <div className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-center">
                <div className="sm:col-span-5 h-[145px] relative">
                  {byDisconnectedBy.length === 0 ? (
                    <div className="h-full flex items-center justify-center text-xs text-muted-foreground">
                      No data
                    </div>
                  ) : (
                    <>
                      <ResponsiveContainer width="100%" height={145} minWidth={0}>
                        <PieChart>
                          <Pie
                            data={byDisconnectedBy}
                            dataKey="total"
                            nameKey="name"
                            cx="50%"
                            cy="50%"
                            innerRadius={38}
                            outerRadius={58}
                            paddingAngle={3}
                          >
                            {byDisconnectedBy.map((entry) => (
                              <Cell key={entry.name} fill={entry.color} />
                            ))}
                          </Pie>
                          <Tooltip content={<CleanTooltip totalCalls={totalCalls} />} />
                        </PieChart>
                      </ResponsiveContainer>
                      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
                        <PhoneOff className="h-4 w-4 text-muted-foreground mb-0.5" />
                        <span className="text-[10px] font-medium text-muted-foreground uppercase">Hangup</span>
                      </div>
                    </>
                  )}
                </div>

                <div className="sm:col-span-7 divide-y divide-border/50 text-xs">
                  {byDisconnectedBy.map((d) => (
                    <div key={d.name} className="py-1.5 flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="h-2.5 w-2.5 rounded-full shrink-0" style={{ backgroundColor: d.color }} />
                        <span className="font-semibold" style={{ color: d.color }}>
                          {d.name}
                        </span>
                      </div>
                      <div className="font-mono tabular-nums">
                        <span className="font-semibold text-foreground">{d.total}</span>
                        <span className="ml-2 font-semibold text-[11px]" style={{ color: d.color }}>
                          {d.sharePct}%
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="border-t border-border/60 pt-2.5 grid grid-cols-3 gap-2 text-center text-xs">
                <div className="px-2 py-2 rounded-lg border border-border/70">
                  <span className="text-[11px] text-muted-foreground block">Avg IVR</span>
                  <span className="font-mono font-bold text-foreground">{fmtSecs(summary.avg_ivr_duration)}</span>
                </div>
                <div className="px-2 py-2 rounded-lg border border-border/70">
                  <span className="text-[11px] text-muted-foreground block">Avg Ring</span>
                  <span className="font-mono font-bold text-foreground">{fmtSecs(summary.avg_ring_duration)}</span>
                </div>
                <div className="px-2 py-2 rounded-lg border border-border/70">
                  <span className="text-[11px] text-muted-foreground block">Avg Talk</span>
                  <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400">
                    {fmtSecs(summary.avg_duration)}
                  </span>
                </div>
              </div>
            </div>
          </ChartCard>
        </div>

        <div className="xl:col-span-7 flex flex-col">
          <ChartCard
            title="Note Status Wise Distribution"
            description="Disposition outcomes, call share % & answer rate"
            dateRangeLabel={dateRangeLabel}
            isLoading={isLoading}
          >
            {byNoteStatus.length === 0 ? (
              <div className="h-[240px] flex items-center justify-center text-xs text-muted-foreground">
                No note status data found
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-center">
                <div className="sm:col-span-4 h-[205px] relative">
                  <ResponsiveContainer width="100%" height={205} minWidth={0}>
                    <PieChart>
                      <Pie
                        data={byNoteStatus}
                        dataKey="total"
                        nameKey="name"
                        cx="50%"
                        cy="50%"
                        innerRadius={44}
                        outerRadius={72}
                        paddingAngle={2}
                      >
                        {byNoteStatus.map((entry) => (
                          <Cell key={entry.name} fill={entry.color} />
                        ))}
                      </Pie>
                      <Tooltip content={<CleanTooltip totalCalls={totalCalls} />} />
                    </PieChart>
                  </ResponsiveContainer>
                  <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
                    <span className="text-lg font-bold text-foreground tabular-nums">{byNoteStatus.length}</span>
                    <span className="text-[10px] font-medium text-muted-foreground uppercase">Statuses</span>
                  </div>
                </div>

                <div className="sm:col-span-8 overflow-x-auto max-h-[250px] overflow-y-auto">
                  <table className="w-full text-xs text-left border-collapse">
                    <thead className="sticky top-0 bg-card border-b border-border/60 text-[11px] uppercase tracking-wider text-muted-foreground">
                      <tr>
                        <th className="py-1.5 px-2 font-semibold">Note Status</th>
                        <th className="py-1.5 px-2 text-right font-semibold">Calls</th>
                        <th className="py-1.5 px-2 text-right font-semibold">Share %</th>
                        <th className="py-1.5 px-2 text-right font-semibold">Answered</th>
                        <th className="py-1.5 px-2 text-center font-semibold">Ans %</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/50">
                      {byNoteStatus.map((row) => (
                        <tr key={row.name} className="hover:bg-muted/30">
                          <td className="py-1.5 px-2">
                            <div className="flex items-center gap-2">
                              <span className="h-2 w-2 rounded-full shrink-0" style={{ backgroundColor: row.color }} />
                              <Tag className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                              <span className="font-semibold" style={{ color: row.color }}>{row.name}</span>
                            </div>
                          </td>
                          <td className="py-1.5 px-2 text-right font-mono font-semibold text-foreground">{row.total}</td>
                          <td className="py-1.5 px-2 text-right font-mono text-muted-foreground">{row.sharePct}%</td>
                          <td className="py-1.5 px-2 text-right font-mono text-emerald-600 dark:text-emerald-400">
                            {row.answered}
                          </td>
                          <td className="py-1.5 px-2 text-center">
                            <AnsPill value={row.ansPct} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </ChartCard>
        </div>
      </div>

      {/* Row 4: Incoming Call Time Wise Breakdown (IST Hours — Graph Left + Table Right) */}
      <ChartCard
        title="Incoming Call Time Wise Breakdown (IST)"
        description="Hourly distribution of incoming calls, answer rate % & IVR load (IST)"
        dateRangeLabel={dateRangeLabel}
        isLoading={isLoading}
      >
        {byHour.length === 0 ? (
          <div className="h-[240px] flex items-center justify-center text-xs text-muted-foreground">
            No hourly call data available
          </div>
        ) : (
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
            <div className="xl:col-span-6 h-[250px] w-full">
              <ResponsiveContainer width="100%" height={250} minWidth={0}>
                <BarChart data={byHour} margin={{ top: 8, right: 10, left: -16, bottom: 26 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.2)" vertical={false} />
                  <XAxis
                    dataKey="hourSlot"
                    tick={{ fontSize: 10 }}
                    interval={0}
                    angle={-22}
                    textAnchor="end"
                    height={52}
                  />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                  <Tooltip content={<CleanTooltip totalCalls={totalCalls} />} />
                  <Legend verticalAlign="top" wrapperStyle={{ fontSize: '11px', paddingBottom: '6px' }} />
                  <Bar dataKey="total" name="Total Calls" fill="#6366f1" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="answered" name="Answered" fill="#10b981" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="managedbyivr" name="Managed by IVR" fill="#f59e0b" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>

            <div className="xl:col-span-6 overflow-x-auto max-h-[250px] overflow-y-auto">
              <table className="w-full text-xs text-left border-collapse">
                <thead className="sticky top-0 bg-card border-b border-border/70 text-[11px] uppercase tracking-wider text-muted-foreground">
                  <tr>
                    <th className="py-1.5 px-2 font-semibold">IST Time Window</th>
                    <th className="py-1.5 px-2 text-right font-semibold">Calls</th>
                    <th className="py-1.5 px-2 text-right font-semibold">Share %</th>
                    <th className="py-1.5 px-2 text-right font-semibold">Answered</th>
                    <th className="py-1.5 px-2 text-center font-semibold">Ans %</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/50">
                  {byHour.map((slot) => (
                    <tr key={slot.hourSlot} className="hover:bg-muted/30 transition-colors">
                      <td className="py-1.5 px-2 font-medium text-foreground flex items-center gap-1.5">
                        <Clock className="h-3.5 w-3.5 text-indigo-500 shrink-0" />
                        {slot.hourSlot}
                      </td>
                      <td className="py-1.5 px-2 text-right font-mono font-semibold text-foreground tabular-nums">
                        {slot.total}
                      </td>
                      <td className="py-1.5 px-2 text-right font-mono text-muted-foreground tabular-nums">
                        {slot.sharePct}%
                      </td>
                      <td className="py-1.5 px-2 text-right font-mono font-semibold text-emerald-600 dark:text-emerald-400 tabular-nums">
                        {slot.answered}
                      </td>
                      <td className="py-1.5 px-2 text-center">
                        <AnsPill value={slot.ansPct} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </ChartCard>
    </div>
  );
}
