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
import { StatusBadge } from '@/components/shared/StatusBadge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import api from '@/services/api';
import { cn } from '@/lib/utils';
import { toast } from 'sonner';
import {
  ArrowLeft,
  Calendar,
  Clock,
  Globe,
  IndianRupee,
  RefreshCw,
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
  'payment done': '#10b981',
  'demo done': '#4f46e5',
  'half demo': '#f59e0b',
  scheduled: '#0ea5e9',
  rescheduled: '#8b5cf6',
  pending: '#64748b',
  'no show': '#f43f5e',
  'subscription declined': '#ef4444',
  cancelled: '#ef4444',
};

const SOURCE_PALETTE = ['#4f46e5', '#10b981', '#0ea5e9', '#f59e0b', '#8b5cf6', '#ec4899', '#14b8a6', '#ef4444'];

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

function formatInr(amount: number): string {
  const num = Number(amount || 0);
  const hasDecimals = Math.abs(num % 1) > 0.001;
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: hasDecimals ? 2 : 0,
    maximumFractionDigits: hasDecimals ? 2 : 0,
  }).format(num);
}

function getInitials(name: string): string {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

function statusHex(status: string, idx = 0): string {
  return STATUS_COLORS[String(status || '').toLowerCase().trim()] || SOURCE_PALETTE[idx % SOURCE_PALETTE.length];
}

function ConvPill({ value }: { value: number }) {
  const tone =
    value >= 35
      ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800/60'
      : value >= 15
        ? 'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-950/40 dark:text-indigo-300 dark:border-indigo-800/60'
        : 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800/70 dark:text-slate-300 dark:border-slate-700';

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
  totalDemos,
}: {
  active?: boolean;
  payload?: any[];
  label?: string;
  totalDemos: number;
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
          const isCurrency = String(entry.dataKey) === 'paymentAmount' || String(entry.name || '').includes('₹');
          const isPct = String(entry.dataKey) === 'convPct' || String(entry.name || '').includes('%');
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
                {isCurrency
                  ? formatInr(val)
                  : isPct
                    ? `${val}%`
                    : isSlice && totalDemos > 0
                      ? `${val} (${pctNum(val, totalDemos)}%)`
                      : val}
              </span>
            </div>
          );
        })}
        {typeof row.convPct === 'number' && !payload.some((p) => p.dataKey === 'convPct') && (
          <div className="flex items-center justify-between gap-4 pt-1 mt-1 border-t border-border/50 text-muted-foreground">
            <span>Conversion</span>
            <span className="font-mono font-semibold text-emerald-600 dark:text-emerald-400">{row.convPct}%</span>
          </div>
        )}
        {typeof row.paymentAmount === 'number' &&
          !payload.some((p) => p.dataKey === 'paymentAmount') &&
          row.paymentAmount > 0 && (
            <div className="flex items-center justify-between gap-4 text-emerald-700 dark:text-emerald-400">
              <span>Collected</span>
              <span className="font-mono font-semibold tabular-nums">{formatInr(row.paymentAmount)}</span>
            </div>
          )}
      </div>
    </div>
  );
}

export default function DemoAnalyticsPage() {
  const [datePreset, setDatePreset] = useState<DatePresetValue>('all');
  const [dateFrom, setDateFrom] = useState<string>('');
  const [dateTo, setDateTo] = useState<string>('');
  const [dateChartMode, setDateChartMode] = useState<'count' | 'conversion' | 'revenue'>('count');

  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [analytics, setAnalytics] = useState<any>(null);

  const fetchAnalytics = useCallback(async () => {
    setIsLoading(true);
    try {
      const params: Record<string, string> = {};
      if (dateFrom) params.dateFrom = dateFrom;
      if (dateTo) params.dateTo = dateTo;

      const res = await api.get('/demos/analytics', { params });
      if (res.data?.success && res.data?.data) {
        setAnalytics(res.data.data);
      }
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to load Demo Analytics');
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
    payment_done: 0,
    demo_done: 0,
    half_demo: 0,
    paid_count: 0,
    unpaid_count: 0,
    total_payment_received: 0,
    avg_payment: 0,
    min_date: null,
    max_date: null,
  };

  const totalDemos = Number(summary.total || 0);
  const totalRevenue = Number(summary.total_payment_received || 0);
  const paidCount = Number(summary.paid_count || 0);
  const unpaidCount = Number(summary.unpaid_count || 0);

  const byDate = useMemo(() => {
    const raw: Array<{
      isoDate: string;
      label: string;
      total: number;
      paymentDone: number;
      demoDone: number;
      halfDemo: number;
      paymentAmount: number;
    }> = analytics?.byDate || [];
    return raw.map((d) => ({
      ...d,
      convPct: pctNum(d.paymentDone, d.total),
    }));
  }, [analytics?.byDate]);

  const byTimeSlot = useMemo(() => {
    const raw: Array<{
      timeSlot: string;
      total: number;
      paymentDone: number;
      demoDone: number;
      paymentAmount: number;
    }> = analytics?.byTimeSlot || [];
    return raw.map((t) => ({
      ...t,
      sharePct: pctNum(t.total, totalDemos),
      convPct: pctNum(t.paymentDone, t.total),
    }));
  }, [analytics?.byTimeSlot, totalDemos]);

  const byStatus = useMemo(() => {
    const raw: Array<{ status: string; total: number; paymentAmount: number }> = analytics?.byStatus || [];
    return raw.map((s, idx) => ({
      ...s,
      sharePct: pctNum(s.total, totalDemos),
      color: statusHex(s.status, idx),
    }));
  }, [analytics?.byStatus, totalDemos]);

  const byTechnicalPerson = useMemo(() => {
    const raw: Array<{
      name: string;
      total: number;
      paymentDone: number;
      demoDone: number;
      halfDemo: number;
      paymentAmount: number;
    }> = analytics?.byTechnicalPerson || [];
    return raw.map((r) => ({
      ...r,
      sharePct: pctNum(r.total, totalDemos),
      convPct: pctNum(r.paymentDone, r.total),
    }));
  }, [analytics?.byTechnicalPerson, totalDemos]);

  const byAgent = useMemo(() => {
    const raw: Array<{
      name: string;
      total: number;
      paymentDone: number;
      demoDone: number;
      halfDemo: number;
      paymentAmount: number;
    }> = analytics?.byAgent || [];
    return raw.map((r) => ({
      ...r,
      sharePct: pctNum(r.total, totalDemos),
      convPct: pctNum(r.paymentDone, r.total),
    }));
  }, [analytics?.byAgent, totalDemos]);

  const bySource = useMemo(() => {
    const raw: Array<{
      name: string;
      total: number;
      paymentDone: number;
      demoDone: number;
      paymentAmount: number;
    }> = analytics?.bySource || [];
    return raw.map((r, idx) => ({
      ...r,
      sharePct: pctNum(r.total, totalDemos),
      convPct: pctNum(r.paymentDone, r.total),
      color: SOURCE_PALETTE[idx % SOURCE_PALETTE.length],
    }));
  }, [analytics?.bySource, totalDemos]);

  const byExactAmount = useMemo(() => {
    const raw: Array<{ amount: number; total: number; paymentAmount: number }> = analytics?.byExactAmount || [];
    const totalPaidDeals = raw.reduce((acc, x) => acc + Number(x.total || 0), 0);
    return raw.map((ex) => ({
      ...ex,
      dealPct: pctNum(ex.total, totalPaidDeals),
    }));
  }, [analytics?.byExactAmount]);

  const paidVsUnpaidData = [
    {
      name: 'Paid Demos',
      value: paidCount,
      pct: pctNum(paidCount, totalDemos),
      color: '#10b981',
    },
    {
      name: 'Unpaid Demos',
      value: unpaidCount,
      pct: pctNum(unpaidCount, totalDemos),
      color: '#cbd5e1',
    },
  ].filter((d) => d.value > 0);

  const dateRangeLabel = formatCardDateRange(
    { minDate: summary.min_date, maxDate: summary.max_date },
    dateFrom,
    dateTo
  );

  return (
    <div className="space-y-4 pb-6">
      <PageHeader
        title="Demo Analytics & Insights"
        subtitle="Visual reports across dates, status, team performance, payments, sources & time slots (IST)"
        breadcrumbs={[
          { label: 'Demo Status', href: '/demos' },
          { label: 'Demo Analytics' },
        ]}
        actions={
          <Link href="/demos">
            <Button variant="outline" size="sm" className="h-8 gap-1.5 text-xs font-medium">
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to Demos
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

      {/* Row 1: Date Wise Trend (7 cols) & Status Breakdown (5 cols) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        <div className="xl:col-span-7">
          <ChartCard
            title="Demo Date Wise Trend"
            description="Daily demos, conversion rate % and revenue collected (IST)"
            dateRangeLabel={dateRangeLabel}
            isLoading={isLoading}
            actionSlot={
              <div className="inline-flex items-center rounded-lg border border-border/80 bg-muted/50 p-0.5 text-[11px]">
                {(
                  [
                    { id: 'count', label: 'Demos' },
                    { id: 'conversion', label: 'Conv %' },
                    { id: 'revenue', label: 'Revenue ₹' },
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
                No demo records found for the selected period
              </div>
            ) : (
              <div className="h-[240px] w-full">
                <ResponsiveContainer width="100%" height={240} minWidth={0}>
                  {dateChartMode === 'count' ? (
                    <BarChart data={byDate} margin={{ top: 8, right: 10, left: -16, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.2)" vertical={false} />
                      <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                      <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                      <Tooltip content={<CleanTooltip totalDemos={totalDemos} />} />
                      <Legend wrapperStyle={{ fontSize: '11px' }} />
                      <Bar dataKey="total" name="Total Demos" fill="#4f46e5" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="paymentDone" name="Payment Done" fill="#10b981" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  ) : dateChartMode === 'conversion' ? (
                    <BarChart data={byDate} margin={{ top: 18, right: 10, left: -12, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.2)" vertical={false} />
                      <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                      <YAxis domain={[0, 100]} unit="%" tick={{ fontSize: 11 }} />
                      <Tooltip content={<CleanTooltip totalDemos={totalDemos} />} />
                      <Bar dataKey="convPct" name="Conversion %" fill="#10b981" radius={[4, 4, 0, 0]}>
                        <LabelList
                          dataKey="convPct"
                          position="top"
                          formatter={(v: any) => (Number(v) > 0 ? `${v}%` : '')}
                          style={{ fontSize: 10, fill: '#059669', fontWeight: 600 }}
                        />
                      </Bar>
                    </BarChart>
                  ) : (
                    <BarChart data={byDate} margin={{ top: 8, right: 10, left: 4, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.2)" vertical={false} />
                      <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                      <YAxis tick={{ fontSize: 10 }} tickFormatter={(v) => `₹${Math.round(v / 1000)}k`} />
                      <Tooltip content={<CleanTooltip totalDemos={totalDemos} />} />
                      <Bar dataKey="paymentAmount" name="Revenue ₹" fill="#0ea5e9" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  )}
                </ResponsiveContainer>
              </div>
            )}
          </ChartCard>
        </div>

        <div className="xl:col-span-5">
          <ChartCard
            title="Status Wise Distribution"
            description="Share % across all demo statuses"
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
                      <Tooltip content={<CleanTooltip totalDemos={totalDemos} />} />
                    </PieChart>
                  </ResponsiveContainer>
                  <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
                    <span className="text-xl font-bold text-foreground tabular-nums">{totalDemos}</span>
                    <span className="text-[10px] font-medium text-muted-foreground uppercase">Demos</span>
                  </div>
                </div>

                <div className="sm:col-span-7 divide-y divide-border/50">
                  {byStatus.map((st) => (
                    <div key={st.status} className="py-2 flex items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="h-2.5 w-2.5 rounded-full shrink-0" style={{ backgroundColor: st.color }} />
                        <StatusBadge status={st.status} />
                      </div>
                      <div className="flex items-center gap-2 font-mono tabular-nums shrink-0">
                        <span className="font-semibold text-foreground">{st.total}</span>
                        <span className="px-1.5 py-0.5 rounded bg-muted text-foreground font-semibold text-[11px]">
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

      {/* Row 2: Technical Person Wise & Agent Name Wise Side-by-Side */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        <ChartCard
          title="Technical Person Wise Performance"
          description="Demos handled, share %, conversion % & revenue"
          dateRangeLabel={dateRangeLabel}
          isLoading={isLoading}
        >
          {byTechnicalPerson.length === 0 ? (
            <div className="h-[260px] flex items-center justify-center text-xs text-muted-foreground">
              No technical person records found
            </div>
          ) : (
            <div className="space-y-3">
              <div className="h-[210px] w-full">
                <ResponsiveContainer width="100%" height={210} minWidth={0}>
                  <BarChart data={byTechnicalPerson} margin={{ top: 8, right: 10, left: -16, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.2)" vertical={false} />
                    <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                    <Tooltip content={<CleanTooltip totalDemos={totalDemos} />} />
                    <Legend verticalAlign="top" wrapperStyle={{ fontSize: '11px', paddingBottom: '6px' }} />
                    <Bar dataKey="total" name="Total Demos" fill="#4f46e5" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="paymentDone" name="Payment Done" fill="#10b981" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>

              <div className="overflow-x-auto border-t border-border/60 pt-2">
                <table className="w-full text-xs text-left border-collapse">
                  <thead className="border-b border-border/70 text-[11px] uppercase tracking-wider text-muted-foreground">
                    <tr>
                      <th className="py-1.5 px-2 font-semibold">Tech Person</th>
                      <th className="py-1.5 px-2 text-right font-semibold">Demos</th>
                      <th className="py-1.5 px-2 text-right font-semibold">Share %</th>
                      <th className="py-1.5 px-2 text-right font-semibold">Paid</th>
                      <th className="py-1.5 px-2 text-center font-semibold">Conv %</th>
                      <th className="py-1.5 px-2 text-right font-semibold">Revenue</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/50">
                    {byTechnicalPerson.map((row) => (
                      <tr key={row.name} className="hover:bg-muted/30 transition-colors">
                        <td className="py-1.5 px-2">
                          <div className="flex items-center gap-2">
                            <span className="h-6 w-6 rounded-full bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200/70 dark:border-indigo-800 text-indigo-700 dark:text-indigo-300 text-[10px] font-bold flex items-center justify-center shrink-0">
                              {getInitials(row.name)}
                            </span>
                            <span className="font-semibold text-foreground">{row.name}</span>
                          </div>
                        </td>
                        <td className="py-1.5 px-2 text-right font-mono font-semibold text-foreground tabular-nums">
                          {row.total}
                        </td>
                        <td className="py-1.5 px-2 text-right font-mono text-muted-foreground tabular-nums">
                          {row.sharePct}%
                        </td>
                        <td className="py-1.5 px-2 text-right font-mono font-semibold text-emerald-600 dark:text-emerald-400 tabular-nums">
                          {row.paymentDone}
                        </td>
                        <td className="py-1.5 px-2 text-center">
                          <ConvPill value={row.convPct} />
                        </td>
                        <td className="py-1.5 px-2 text-right font-mono font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums">
                          {row.paymentAmount > 0 ? formatInr(row.paymentAmount) : '—'}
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
          title="Sales Agent Name Wise Performance"
          description="Sales Agent bookings, share %, conversion % & revenue"
          dateRangeLabel={dateRangeLabel}
          isLoading={isLoading}
        >
          {byAgent.length === 0 ? (
            <div className="h-[260px] flex items-center justify-center text-xs text-muted-foreground">
              No agent records found
            </div>
          ) : (
            <div className="space-y-3">
              <div className="h-[210px] w-full">
                <ResponsiveContainer width="100%" height={210} minWidth={0}>
                  <BarChart data={byAgent} margin={{ top: 8, right: 10, left: -16, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.2)" vertical={false} />
                    <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                    <Tooltip content={<CleanTooltip totalDemos={totalDemos} />} />
                    <Legend verticalAlign="top" wrapperStyle={{ fontSize: '11px', paddingBottom: '6px' }} />
                    <Bar dataKey="total" name="Total Demos" fill="#8b5cf6" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="paymentDone" name="Payment Done" fill="#10b981" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>

              <div className="overflow-x-auto border-t border-border/60 pt-2">
                <table className="w-full text-xs text-left border-collapse">
                  <thead className="border-b border-border/70 text-[11px] uppercase tracking-wider text-muted-foreground">
                    <tr>
                      <th className="py-1.5 px-2 font-semibold">Sales Agent Name</th>
                      <th className="py-1.5 px-2 text-right font-semibold">Demos</th>
                      <th className="py-1.5 px-2 text-right font-semibold">Share %</th>
                      <th className="py-1.5 px-2 text-right font-semibold">Paid</th>
                      <th className="py-1.5 px-2 text-center font-semibold">Conv %</th>
                      <th className="py-1.5 px-2 text-right font-semibold">Revenue</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/50">
                    {byAgent.map((row) => (
                      <tr key={row.name} className="hover:bg-muted/30 transition-colors">
                        <td className="py-1.5 px-2">
                          <div className="flex items-center gap-2">
                            <span className="h-6 w-6 rounded-full bg-violet-50 dark:bg-violet-950/60 border border-violet-200/70 dark:border-violet-800 text-violet-700 dark:text-violet-300 text-[10px] font-bold flex items-center justify-center shrink-0">
                              {getInitials(row.name)}
                            </span>
                            <span className="font-semibold text-foreground">{row.name}</span>
                          </div>
                        </td>
                        <td className="py-1.5 px-2 text-right font-mono font-semibold text-foreground tabular-nums">
                          {row.total}
                        </td>
                        <td className="py-1.5 px-2 text-right font-mono text-muted-foreground tabular-nums">
                          {row.sharePct}%
                        </td>
                        <td className="py-1.5 px-2 text-right font-mono font-semibold text-emerald-600 dark:text-emerald-400 tabular-nums">
                          {row.paymentDone}
                        </td>
                        <td className="py-1.5 px-2 text-center">
                          <ConvPill value={row.convPct} />
                        </td>
                        <td className="py-1.5 px-2 text-right font-mono font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums">
                          {row.paymentAmount > 0 ? formatInr(row.paymentAmount) : '—'}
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

      {/* Row 3: Payment Wise (5 cols) & Source Wise (7 cols) — matched heights, zero dead space */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-stretch">
        <div className="xl:col-span-5 flex flex-col">
          <ChartCard
            title="Payment Wise Breakdown"
            description="Paid vs unpaid share % and plan amounts collected"
            dateRangeLabel={dateRangeLabel}
            isLoading={isLoading}
          >
            <div className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-center">
                <div className="sm:col-span-5 h-[145px] relative">
                  {paidVsUnpaidData.length === 0 ? (
                    <div className="h-full flex items-center justify-center text-xs text-muted-foreground">
                      No payment data
                    </div>
                  ) : (
                    <>
                      <ResponsiveContainer width="100%" height={145} minWidth={0}>
                        <PieChart>
                          <Pie
                            data={paidVsUnpaidData}
                            dataKey="value"
                            nameKey="name"
                            cx="50%"
                            cy="50%"
                            innerRadius={38}
                            outerRadius={58}
                            paddingAngle={3}
                          >
                            {paidVsUnpaidData.map((entry) => (
                              <Cell key={entry.name} fill={entry.color} />
                            ))}
                          </Pie>
                          <Tooltip
                            content={({ active, payload }) => {
                              if (!active || !payload?.length) return null;
                              const d = payload[0].payload;
                              return (
                                <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-popover px-3 py-2 text-xs shadow-lg">
                                  <span className="font-semibold text-foreground">{d.name}: </span>
                                  <span className="font-mono font-semibold">
                                    {d.value} demos ({d.pct}%)
                                  </span>
                                </div>
                              );
                            }}
                          />
                        </PieChart>
                      </ResponsiveContainer>
                      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
                        <span className="text-sm font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
                          {pctNum(paidCount, totalDemos)}%
                        </span>
                        <span className="text-[10px] font-medium text-muted-foreground uppercase">Paid</span>
                      </div>
                    </>
                  )}
                </div>

                <div className="sm:col-span-7 space-y-1.5 text-xs">
                  <div className="flex items-center justify-between px-2.5 py-1.5 rounded-lg border border-emerald-200/70 dark:border-emerald-900/60 bg-emerald-50/40 dark:bg-emerald-950/20">
                    <div className="flex items-center gap-2">
                      <span className="h-2 w-2 rounded-full bg-emerald-500" />
                      <span className="font-semibold text-foreground">Paid</span>
                    </div>
                    <div className="font-mono tabular-nums">
                      <span className="font-bold text-foreground">{paidCount}</span>
                      <span className="ml-1.5 text-emerald-700 dark:text-emerald-400 font-semibold">
                        ({pctNum(paidCount, totalDemos)}%)
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center justify-between px-2.5 py-1.5 rounded-lg border border-border/70 bg-muted/25">
                    <div className="flex items-center gap-2">
                      <span className="h-2 w-2 rounded-full bg-slate-300 dark:bg-slate-600" />
                      <span className="font-semibold text-foreground">Unpaid</span>
                    </div>
                    <div className="font-mono tabular-nums">
                      <span className="font-bold text-foreground">{unpaidCount}</span>
                      <span className="ml-1.5 text-muted-foreground font-semibold">
                        ({pctNum(unpaidCount, totalDemos)}%)
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center justify-between px-1 pt-1 text-xs">
                    <span className="text-muted-foreground flex items-center gap-1">
                      <IndianRupee className="h-3.5 w-3.5 text-emerald-600" />
                      Total Collected
                    </span>
                    <span className="font-mono font-bold text-emerald-700 dark:text-emerald-400 text-sm tabular-nums">
                      {formatInr(totalRevenue)}
                    </span>
                  </div>
                </div>
              </div>

              {byExactAmount.length > 0 && (
                <div className="border-t border-border/60 pt-2 overflow-x-auto max-h-[135px] overflow-y-auto">
                  <table className="w-full text-xs text-left border-collapse">
                    <thead className="sticky top-0 bg-card border-b border-border/60 text-[11px] uppercase tracking-wider text-muted-foreground">
                      <tr>
                        <th className="py-1.5 px-2 font-semibold">Plan Amount</th>
                        <th className="py-1.5 px-2 text-right font-semibold">Paid</th>
                        <th className="py-1.5 px-2 text-right font-semibold">% Share</th>
                        <th className="py-1.5 px-2 text-right font-semibold">Collected</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/50">
                      {byExactAmount.map((ex) => (
                        <tr key={ex.amount} className="hover:bg-muted/30">
                          <td className="py-1.5 px-2 font-mono font-semibold text-foreground">{formatInr(ex.amount)}</td>
                          <td className="py-1.5 px-2 text-right font-mono text-foreground">{ex.total}</td>
                          <td className="py-1.5 px-2 text-right font-mono text-muted-foreground">{ex.dealPct}%</td>
                          <td className="py-1.5 px-2 text-right font-mono font-semibold text-emerald-700 dark:text-emerald-400">
                            {formatInr(ex.paymentAmount)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </ChartCard>
        </div>

        <div className="xl:col-span-7 flex flex-col">
          <ChartCard
            title="Source Wise Distribution"
            description="Lead sources, volume share % & conversions"
            dateRangeLabel={dateRangeLabel}
            isLoading={isLoading}
          >
            {bySource.length === 0 ? (
              <div className="h-[250px] flex items-center justify-center text-xs text-muted-foreground">
                No source records found
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-center">
                <div className="sm:col-span-4 h-[210px] relative">
                  <ResponsiveContainer width="100%" height={210} minWidth={0}>
                    <PieChart>
                      <Pie
                        data={bySource}
                        dataKey="total"
                        nameKey="name"
                        cx="50%"
                        cy="50%"
                        innerRadius={46}
                        outerRadius={74}
                        paddingAngle={2}
                      >
                        {bySource.map((entry) => (
                          <Cell key={entry.name} fill={entry.color} />
                        ))}
                      </Pie>
                      <Tooltip content={<CleanTooltip totalDemos={totalDemos} />} />
                    </PieChart>
                  </ResponsiveContainer>
                  <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
                    <span className="text-lg font-bold text-foreground tabular-nums">{bySource.length}</span>
                    <span className="text-[10px] font-medium text-muted-foreground uppercase">Sources</span>
                  </div>
                </div>

                <div className="sm:col-span-8 overflow-x-auto max-h-[265px] overflow-y-auto">
                  <table className="w-full text-xs text-left border-collapse">
                    <thead className="sticky top-0 bg-card border-b border-border/60 text-[11px] uppercase tracking-wider text-muted-foreground">
                      <tr>
                        <th className="py-1.5 px-2 font-semibold">Source</th>
                        <th className="py-1.5 px-2 text-right font-semibold">Demos</th>
                        <th className="py-1.5 px-2 text-right font-semibold">Share %</th>
                        <th className="py-1.5 px-2 text-center font-semibold">Conv %</th>
                        <th className="py-1.5 px-2 text-right font-semibold">Revenue</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/50">
                      {bySource.map((row) => (
                        <tr key={row.name} className="hover:bg-muted/30">
                          <td className="py-1.5 px-2">
                            <div className="flex items-center gap-2">
                              <span className="h-2 w-2 rounded-full shrink-0" style={{ backgroundColor: row.color }} />
                              <Globe className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                              <span className="font-semibold text-foreground">{row.name}</span>
                            </div>
                          </td>
                          <td className="py-1.5 px-2 text-right font-mono font-semibold text-foreground">{row.total}</td>
                          <td className="py-1.5 px-2 text-right font-mono text-muted-foreground">{row.sharePct}%</td>
                          <td className="py-1.5 px-2 text-center">
                            <ConvPill value={row.convPct} />
                          </td>
                          <td className="py-1.5 px-2 text-right font-mono font-semibold text-emerald-700 dark:text-emerald-400">
                            {row.paymentAmount > 0 ? formatInr(row.paymentAmount) : '—'}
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

      {/* Row 4: Demo Time Slot Wise Breakdown (Vertical Graph Left + Compact Scrollable Table Right) */}
      <ChartCard
        title="Demo Time Slot Wise Breakdown"
        description="Total demos & paid conversions across scheduled time slots"
        dateRangeLabel={dateRangeLabel}
        isLoading={isLoading}
      >
        {byTimeSlot.length === 0 ? (
          <div className="h-[240px] flex items-center justify-center text-xs text-muted-foreground">
            No time-slot data available
          </div>
        ) : (
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
            <div className="xl:col-span-6 h-[250px] w-full">
              <ResponsiveContainer width="100%" height={250} minWidth={0}>
                <BarChart data={byTimeSlot} margin={{ top: 8, right: 10, left: -16, bottom: 26 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.2)" vertical={false} />
                  <XAxis
                    dataKey="timeSlot"
                    tick={{ fontSize: 10 }}
                    interval={0}
                    angle={-22}
                    textAnchor="end"
                    height={52}
                  />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                  <Tooltip content={<CleanTooltip totalDemos={totalDemos} />} />
                  <Legend verticalAlign="top" wrapperStyle={{ fontSize: '11px', paddingBottom: '6px' }} />
                  <Bar dataKey="total" name="Total Demos" fill="#6366f1" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="paymentDone" name="Payment Done" fill="#10b981" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>

            <div className="xl:col-span-6 overflow-x-auto max-h-[250px] overflow-y-auto">
              <table className="w-full text-xs text-left border-collapse">
                <thead className="sticky top-0 bg-card border-b border-border/70 text-[11px] uppercase tracking-wider text-muted-foreground">
                  <tr>
                    <th className="py-1.5 px-2 font-semibold">Time Slot</th>
                    <th className="py-1.5 px-2 text-right font-semibold">Demos</th>
                    <th className="py-1.5 px-2 text-right font-semibold">Share %</th>
                    <th className="py-1.5 px-2 text-right font-semibold">Paid</th>
                    <th className="py-1.5 px-2 text-center font-semibold">Conv %</th>
                    <th className="py-1.5 px-2 text-right font-semibold">Revenue</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/50">
                  {byTimeSlot.map((slot) => (
                    <tr key={slot.timeSlot} className="hover:bg-muted/30 transition-colors">
                      <td className="py-1.5 px-2 font-medium text-foreground flex items-center gap-1.5">
                        <Clock className="h-3.5 w-3.5 text-indigo-500 shrink-0" />
                        {slot.timeSlot}
                      </td>
                      <td className="py-1.5 px-2 text-right font-mono font-semibold text-foreground tabular-nums">
                        {slot.total}
                      </td>
                      <td className="py-1.5 px-2 text-right font-mono text-muted-foreground tabular-nums">
                        {slot.sharePct}%
                      </td>
                      <td className="py-1.5 px-2 text-right font-mono font-semibold text-emerald-600 dark:text-emerald-400 tabular-nums">
                        {slot.paymentDone}
                      </td>
                      <td className="py-1.5 px-2 text-center">
                        <ConvPill value={slot.convPct} />
                      </td>
                      <td className="py-1.5 px-2 text-right font-mono font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums">
                        {slot.paymentAmount > 0 ? formatInr(slot.paymentAmount) : '—'}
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
