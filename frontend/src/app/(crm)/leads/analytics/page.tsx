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
import { PriorityBadge } from '@/components/shared/PriorityBadge';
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
  Layers,
  MessageSquare,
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
  new: '#0ea5e9',
  assigned: '#6366f1',
  contacted: '#f59e0b',
  interested: '#14b8a6',
  'follow-up': '#8b5cf6',
  'not connected': '#94a3b8',
  'not interested': '#ef4444',
  'wrong/invalid number': '#f43f5e',
  converted: '#10b981',
  won: '#10b981',
  lost: '#dc2626',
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

function getInitials(name: string): string {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

function statusHex(status: string, idx = 0): string {
  return STATUS_COLORS[String(status || '').toLowerCase().trim()] || SOURCE_PALETTE[idx % SOURCE_PALETTE.length];
}

function RatePill({ value, toneMode = 'conv' }: { value: number; toneMode?: 'conv' | 'interest' }) {
  const tone =
    toneMode === 'conv'
      ? value >= 25
        ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800/60'
        : value >= 10
          ? 'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-950/40 dark:text-indigo-300 dark:border-indigo-800/60'
          : 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800/70 dark:text-slate-300 dark:border-slate-700'
      : value >= 40
        ? 'bg-teal-50 text-teal-700 border-teal-200 dark:bg-teal-950/40 dark:text-teal-300 dark:border-teal-800/60'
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
  totalLeads,
}: {
  active?: boolean;
  payload?: any[];
  label?: string;
  totalLeads: number;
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
                  : isSlice && totalLeads > 0
                    ? `${val} (${pctNum(val, totalLeads)}%)`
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
      </div>
    </div>
  );
}

export default function LeadsAnalyticsPage() {
  const [datePreset, setDatePreset] = useState<DatePresetValue>('all');
  const [dateFrom, setDateFrom] = useState<string>('');
  const [dateTo, setDateTo] = useState<string>('');
  const [dateChartMode, setDateChartMode] = useState<'count' | 'interested' | 'converted'>('count');

  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [analytics, setAnalytics] = useState<any>(null);

  const fetchAnalytics = useCallback(async () => {
    setIsLoading(true);
    try {
      const params: Record<string, string> = {};
      if (dateFrom) params.dateFrom = dateFrom;
      if (dateTo) params.dateTo = dateTo;

      const res = await api.get('/leads/analytics', { params });
      if (res.data?.success && res.data?.data) {
        setAnalytics(res.data.data);
      }
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to load Leads Analytics');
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
    converted: 0,
    interested: 0,
    lost: 0,
    with_remarks: 0,
    without_remarks: 0,
    total_remarks_logged: 0,
    min_date: null,
    max_date: null,
  };

  const totalLeads = Number(summary.total || 0);
  const withRemarks = Number(summary.with_remarks || 0);
  const withoutRemarks = Number(summary.without_remarks || 0);
  const totalRemarksLogged = Number(summary.total_remarks_logged || 0);

  const byDate = useMemo(() => {
    const raw: Array<{
      isoDate: string;
      label: string;
      total: number;
      converted: number;
      interested: number;
      contacted: number;
      lost: number;
    }> = analytics?.byDate || [];
    return raw.map((d) => ({
      ...d,
      interestedPct: pctNum(d.interested, d.total),
      convPct: pctNum(d.converted, d.total),
    }));
  }, [analytics?.byDate]);

  const byStatus = useMemo(() => {
    const raw: Array<{ status: string; total: number; withRemarks: number }> = analytics?.byStatus || [];
    return raw.map((s, idx) => ({
      ...s,
      sharePct: pctNum(s.total, totalLeads),
      color: statusHex(s.status, idx),
    }));
  }, [analytics?.byStatus, totalLeads]);

  const byAgent = useMemo(() => {
    const raw: Array<{
      name: string;
      total: number;
      interested: number;
      converted: number;
      lost: number;
      totalRemarksLogged: number;
    }> = analytics?.byAgent || [];
    return raw.map((r) => ({
      ...r,
      sharePct: pctNum(r.total, totalLeads),
      interestedPct: pctNum(r.interested, r.total),
      convPct: pctNum(r.converted, r.total),
    }));
  }, [analytics?.byAgent, totalLeads]);

  const byBatch = useMemo(() => {
    const raw: Array<{
      name: string;
      total: number;
      interested: number;
      converted: number;
      lost: number;
    }> = analytics?.byBatch || [];
    return raw.map((r) => ({
      ...r,
      sharePct: pctNum(r.total, totalLeads),
      interestedPct: pctNum(r.interested, r.total),
      convPct: pctNum(r.converted, r.total),
    }));
  }, [analytics?.byBatch, totalLeads]);

  const bySource = useMemo(() => {
    const raw: Array<{
      name: string;
      total: number;
      interested: number;
      converted: number;
      lost: number;
    }> = analytics?.bySource || [];
    return raw.map((r, idx) => ({
      ...r,
      sharePct: pctNum(r.total, totalLeads),
      interestedPct: pctNum(r.interested, r.total),
      convPct: pctNum(r.converted, r.total),
      color: SOURCE_PALETTE[idx % SOURCE_PALETTE.length],
    }));
  }, [analytics?.bySource, totalLeads]);

  const byPriority = useMemo(() => {
    const raw: Array<{
      priority: string;
      total: number;
      interested: number;
      converted: number;
    }> = analytics?.byPriority || [];
    return raw.map((p) => ({
      ...p,
      sharePct: pctNum(p.total, totalLeads),
      convPct: pctNum(p.converted, p.total),
    }));
  }, [analytics?.byPriority, totalLeads]);

  const byHour = useMemo(() => {
    const raw: Array<{
      hour: number;
      hourSlot: string;
      total: number;
      interested: number;
      converted: number;
    }> = analytics?.byHour || [];
    return raw.map((h) => ({
      ...h,
      sharePct: pctNum(h.total, totalLeads),
      convPct: pctNum(h.converted, h.total),
    }));
  }, [analytics?.byHour, totalLeads]);

  const remarksPieData = [
    {
      name: 'With Remarks',
      value: withRemarks,
      pct: pctNum(withRemarks, totalLeads),
      color: '#4f46e5',
    },
    {
      name: 'No Remarks Yet',
      value: withoutRemarks,
      pct: pctNum(withoutRemarks, totalLeads),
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
        title="Leads Hub Analytics & Insights"
        subtitle="Filtered by Last Remarks Date (IST) across status, assigned agents, batches, remarks coverage, sources & activity hours"
        breadcrumbs={[
          { label: 'Sales', href: '/leads' },
          { label: 'Leads Hub', href: '/leads' },
          { label: 'Leads Analytics' },
        ]}
        actions={
          <Link href="/leads">
            <Button variant="outline" size="sm" className="h-8 gap-1.5 text-xs font-medium">
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to Leads Hub
            </Button>
          </Link>
        }
      />

      {/* Sleek Single-Row IST Period Pill Bar (Last Remarks Date IST) */}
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
          <span className="text-[11px] font-medium text-muted-foreground hidden md:inline">
            Last Remarks Date (IST):
          </span>
          <div className="flex items-center gap-1.5">
            <Calendar className="h-3.5 w-3.5 text-muted-foreground hidden sm:block" />
            <Input
              type="date"
              aria-label="From Last Remarks Date"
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
              aria-label="To Last Remarks Date"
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

      {/* Row 1: Last Remarks Date Trend (7 cols) & Status Distribution (5 cols) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        <div className="xl:col-span-7">
          <ChartCard
            title="Last Remarks Date Wise Trend (IST)"
            description="Leads grouped by latest remarks/activity date"
            dateRangeLabel={dateRangeLabel}
            isLoading={isLoading}
            actionSlot={
              <div className="inline-flex items-center rounded-lg border border-border/80 bg-muted/50 p-0.5 text-[11px]">
                {(
                  [
                    { id: 'count', label: 'Leads' },
                    { id: 'interested', label: 'Interested %' },
                    { id: 'converted', label: 'Conv %' },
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
                No leads found for the selected Last Remarks date range
              </div>
            ) : (
              <div className="h-[240px] w-full">
                <ResponsiveContainer width="100%" height={240} minWidth={0}>
                  {dateChartMode === 'count' ? (
                    <BarChart data={byDate} margin={{ top: 8, right: 10, left: -16, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.2)" vertical={false} />
                      <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                      <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                      <Tooltip content={<CleanTooltip totalLeads={totalLeads} />} />
                      <Legend wrapperStyle={{ fontSize: '11px' }} />
                      <Bar dataKey="total" name="Total Leads" fill="#4f46e5" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="interested" name="Interested / Follow-up" fill="#14b8a6" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="converted" name="Converted" fill="#10b981" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  ) : dateChartMode === 'interested' ? (
                    <BarChart data={byDate} margin={{ top: 18, right: 10, left: -12, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.2)" vertical={false} />
                      <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                      <YAxis domain={[0, 100]} unit="%" tick={{ fontSize: 11 }} />
                      <Tooltip content={<CleanTooltip totalLeads={totalLeads} />} />
                      <Bar dataKey="interestedPct" name="Interested %" fill="#14b8a6" radius={[4, 4, 0, 0]}>
                        <LabelList
                          dataKey="interestedPct"
                          position="top"
                          formatter={(v: any) => (Number(v) > 0 ? `${v}%` : '')}
                          style={{ fontSize: 10, fill: '#0d9488', fontWeight: 600 }}
                        />
                      </Bar>
                    </BarChart>
                  ) : (
                    <BarChart data={byDate} margin={{ top: 18, right: 10, left: -12, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.2)" vertical={false} />
                      <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                      <YAxis domain={[0, 100]} unit="%" tick={{ fontSize: 11 }} />
                      <Tooltip content={<CleanTooltip totalLeads={totalLeads} />} />
                      <Bar dataKey="convPct" name="Conversion %" fill="#10b981" radius={[4, 4, 0, 0]}>
                        <LabelList
                          dataKey="convPct"
                          position="top"
                          formatter={(v: any) => (Number(v) > 0 ? `${v}%` : '')}
                          style={{ fontSize: 10, fill: '#059669', fontWeight: 600 }}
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
            title="Lead Status Distribution"
            description="Share % across all lead statuses"
            dateRangeLabel={dateRangeLabel}
            isLoading={isLoading}
          >
            {byStatus.length === 0 ? (
              <div className="h-[240px] flex items-center justify-center text-xs text-muted-foreground">
                No lead status data available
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
                      <Tooltip content={<CleanTooltip totalLeads={totalLeads} />} />
                    </PieChart>
                  </ResponsiveContainer>
                  <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
                    <span className="text-xl font-bold text-foreground tabular-nums">{totalLeads}</span>
                    <span className="text-[10px] font-medium text-muted-foreground uppercase">Leads</span>
                  </div>
                </div>

                <div className="sm:col-span-7 divide-y divide-border/50 max-h-[230px] overflow-y-auto">
                  {byStatus.map((st) => (
                    <div key={st.status} className="py-1.5 flex items-center justify-between gap-2 text-xs">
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

      {/* Row 2: Assigned Agent Wise & Lead Batch Wise Side-by-Side */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        <ChartCard
          title="Assigned Agent Wise Performance"
          description="Leads handled, share %, interested & conversion %"
          dateRangeLabel={dateRangeLabel}
          isLoading={isLoading}
        >
          {byAgent.length === 0 ? (
            <div className="h-[260px] flex items-center justify-center text-xs text-muted-foreground">
              No agent data found
            </div>
          ) : (
            <div className="space-y-3">
              <div className="h-[210px] w-full">
                <ResponsiveContainer width="100%" height={210} minWidth={0}>
                  <BarChart data={byAgent} margin={{ top: 8, right: 10, left: -16, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.2)" vertical={false} />
                    <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                    <Tooltip content={<CleanTooltip totalLeads={totalLeads} />} />
                    <Legend verticalAlign="top" wrapperStyle={{ fontSize: '11px', paddingBottom: '6px' }} />
                    <Bar dataKey="total" name="Total Leads" fill="#4f46e5" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="interested" name="Interested / Follow-up" fill="#14b8a6" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="converted" name="Converted" fill="#10b981" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>

              <div className="overflow-x-auto border-t border-border/60 pt-2 max-h-[210px] overflow-y-auto">
                <table className="w-full text-xs text-left border-collapse">
                  <thead className="sticky top-0 bg-card border-b border-border/70 text-[11px] uppercase tracking-wider text-muted-foreground">
                    <tr>
                      <th className="py-1.5 px-2 font-semibold">Agent</th>
                      <th className="py-1.5 px-2 text-right font-semibold">Leads</th>
                      <th className="py-1.5 px-2 text-right font-semibold">Share %</th>
                      <th className="py-1.5 px-2 text-right font-semibold">Int./F-up</th>
                      <th className="py-1.5 px-2 text-right font-semibold">Conv.</th>
                      <th className="py-1.5 px-2 text-center font-semibold">Conv %</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/50">
                    {byAgent.map((row) => (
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
                        <td className="py-1.5 px-2 text-right font-mono text-teal-600 dark:text-teal-400 tabular-nums">
                          {row.interested}
                        </td>
                        <td className="py-1.5 px-2 text-right font-mono font-semibold text-emerald-600 dark:text-emerald-400 tabular-nums">
                          {row.converted}
                        </td>
                        <td className="py-1.5 px-2 text-center">
                          <RatePill value={row.convPct} />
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
          title="Lead Batch Wise Breakdown"
          description="Lead batches, share %, follow-up progress & conversions"
          dateRangeLabel={dateRangeLabel}
          isLoading={isLoading}
        >
          {byBatch.length === 0 ? (
            <div className="h-[260px] flex items-center justify-center text-xs text-muted-foreground">
              No batch records found
            </div>
          ) : (
            <div className="space-y-3">
              <div className="h-[210px] w-full">
                <ResponsiveContainer width="100%" height={210} minWidth={0}>
                  <BarChart data={byBatch.slice(0, 8)} margin={{ top: 8, right: 10, left: -16, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.2)" vertical={false} />
                    <XAxis dataKey="name" tick={{ fontSize: 10 }} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                    <Tooltip content={<CleanTooltip totalLeads={totalLeads} />} />
                    <Legend verticalAlign="top" wrapperStyle={{ fontSize: '11px', paddingBottom: '6px' }} />
                    <Bar dataKey="total" name="Total Leads" fill="#8b5cf6" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="interested" name="Interested / Follow-up" fill="#14b8a6" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="converted" name="Converted" fill="#10b981" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>

              <div className="overflow-x-auto border-t border-border/60 pt-2 max-h-[210px] overflow-y-auto">
                <table className="w-full text-xs text-left border-collapse">
                  <thead className="sticky top-0 bg-card border-b border-border/70 text-[11px] uppercase tracking-wider text-muted-foreground">
                    <tr>
                      <th className="py-1.5 px-2 font-semibold">Batch Name</th>
                      <th className="py-1.5 px-2 text-right font-semibold">Leads</th>
                      <th className="py-1.5 px-2 text-right font-semibold">Share %</th>
                      <th className="py-1.5 px-2 text-right font-semibold">Int./F-up</th>
                      <th className="py-1.5 px-2 text-center font-semibold">Conv %</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/50">
                    {byBatch.map((row) => (
                      <tr key={row.name} className="hover:bg-muted/30 transition-colors">
                        <td className="py-1.5 px-2 font-semibold text-foreground flex items-center gap-1.5">
                          <Layers className="h-3.5 w-3.5 text-violet-500 shrink-0" />
                          <span className="truncate max-w-[180px]" title={row.name}>{row.name}</span>
                        </td>
                        <td className="py-1.5 px-2 text-right font-mono font-semibold text-foreground tabular-nums">
                          {row.total}
                        </td>
                        <td className="py-1.5 px-2 text-right font-mono text-muted-foreground tabular-nums">
                          {row.sharePct}%
                        </td>
                        <td className="py-1.5 px-2 text-right font-mono text-teal-600 dark:text-teal-400 tabular-nums">
                          {row.interested}
                        </td>
                        <td className="py-1.5 px-2 text-center">
                          <RatePill value={row.convPct} />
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

      {/* Row 3: Remarks Coverage & Priority (5 cols) + Source Distribution (7 cols) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-stretch">
        <div className="xl:col-span-5 flex flex-col">
          <ChartCard
            title="Remarks & Priority Breakdown"
            description="Lead remarks coverage % and priority split"
            dateRangeLabel={dateRangeLabel}
            isLoading={isLoading}
          >
            <div className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-center">
                <div className="sm:col-span-5 h-[145px] relative">
                  {remarksPieData.length === 0 ? (
                    <div className="h-full flex items-center justify-center text-xs text-muted-foreground">
                      No remarks data
                    </div>
                  ) : (
                    <>
                      <ResponsiveContainer width="100%" height={145} minWidth={0}>
                        <PieChart>
                          <Pie
                            data={remarksPieData}
                            dataKey="value"
                            nameKey="name"
                            cx="50%"
                            cy="50%"
                            innerRadius={38}
                            outerRadius={58}
                            paddingAngle={3}
                          >
                            {remarksPieData.map((entry) => (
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
                                    {d.value} leads ({d.pct}%)
                                  </span>
                                </div>
                              );
                            }}
                          />
                        </PieChart>
                      </ResponsiveContainer>
                      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
                        <span className="text-sm font-bold text-indigo-600 dark:text-indigo-400 tabular-nums">
                          {pctNum(withRemarks, totalLeads)}%
                        </span>
                        <span className="text-[10px] font-medium text-muted-foreground uppercase">Remarked</span>
                      </div>
                    </>
                  )}
                </div>

                <div className="sm:col-span-7 space-y-1.5 text-xs">
                  <div className="flex items-center justify-between px-2.5 py-1.5 rounded-lg border border-indigo-200/70 dark:border-indigo-900/60">
                    <div className="flex items-center gap-2">
                      <span className="h-2 w-2 rounded-full bg-indigo-600" />
                      <span className="font-semibold text-indigo-700 dark:text-indigo-400">With Remarks</span>
                    </div>
                    <div className="font-mono tabular-nums">
                      <span className="font-bold text-indigo-700 dark:text-indigo-400">{withRemarks}</span>
                      <span className="ml-1.5 text-indigo-600 dark:text-indigo-400 font-semibold">
                        ({pctNum(withRemarks, totalLeads)}%)
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center justify-between px-2.5 py-1.5 rounded-lg border border-border/70">
                    <div className="flex items-center gap-2">
                      <span className="h-2 w-2 rounded-full bg-slate-400 dark:bg-slate-500" />
                      <span className="font-semibold text-slate-600 dark:text-slate-400">No Remarks Yet</span>
                    </div>
                    <div className="font-mono tabular-nums">
                      <span className="font-bold text-slate-700 dark:text-slate-300">{withoutRemarks}</span>
                      <span className="ml-1.5 text-slate-500 dark:text-slate-400 font-semibold">
                        ({pctNum(withoutRemarks, totalLeads)}%)
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center justify-between px-1 pt-1 text-xs">
                    <span className="text-muted-foreground flex items-center gap-1">
                      <MessageSquare className="h-3.5 w-3.5 text-indigo-600" />
                      Total Remarks Logged
                    </span>
                    <span className="font-mono font-bold text-indigo-700 dark:text-indigo-400 text-sm tabular-nums">
                      {totalRemarksLogged}
                    </span>
                  </div>
                </div>
              </div>

              {byPriority.length > 0 && (
                <div className="border-t border-border/60 pt-2 overflow-x-auto max-h-[135px] overflow-y-auto">
                  <table className="w-full text-xs text-left border-collapse">
                    <thead className="sticky top-0 bg-card border-b border-border/60 text-[11px] uppercase tracking-wider text-muted-foreground">
                      <tr>
                        <th className="py-1.5 px-2 font-semibold">Priority</th>
                        <th className="py-1.5 px-2 text-right font-semibold">Leads</th>
                        <th className="py-1.5 px-2 text-right font-semibold">Share %</th>
                        <th className="py-1.5 px-2 text-center font-semibold">Conv %</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/50">
                      {byPriority.map((pr) => (
                        <tr key={pr.priority} className="hover:bg-muted/30">
                          <td className="py-1.5 px-2">
                            <PriorityBadge priority={pr.priority as any} />
                          </td>
                          <td className="py-1.5 px-2 text-right font-mono font-semibold text-foreground">{pr.total}</td>
                          <td className="py-1.5 px-2 text-right font-mono text-muted-foreground">{pr.sharePct}%</td>
                          <td className="py-1.5 px-2 text-center">
                            <RatePill value={pr.convPct} />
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
            description="Lead acquisition sources, volume share % & conversions"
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
                      <Tooltip content={<CleanTooltip totalLeads={totalLeads} />} />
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
                        <th className="py-1.5 px-2 text-right font-semibold">Leads</th>
                        <th className="py-1.5 px-2 text-right font-semibold">Share %</th>
                        <th className="py-1.5 px-2 text-right font-semibold">Int./F-up</th>
                        <th className="py-1.5 px-2 text-center font-semibold">Conv %</th>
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
                          <td className="py-1.5 px-2 text-right font-mono text-teal-600 dark:text-teal-400">{row.interested}</td>
                          <td className="py-1.5 px-2 text-center">
                            <RatePill value={row.convPct} />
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

      {/* Row 4: Last Remarks Time Slot Wise Breakdown (IST Hours — Graph Left + Table Right) */}
      <ChartCard
        title="Last Remarks Time Wise Breakdown (IST)"
        description="Hourly distribution of leads by Last Remarks update hour (IST)"
        dateRangeLabel={dateRangeLabel}
        isLoading={isLoading}
      >
        {byHour.length === 0 ? (
          <div className="h-[240px] flex items-center justify-center text-xs text-muted-foreground">
            No hourly activity data available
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
                  <Tooltip content={<CleanTooltip totalLeads={totalLeads} />} />
                  <Legend verticalAlign="top" wrapperStyle={{ fontSize: '11px', paddingBottom: '6px' }} />
                  <Bar dataKey="total" name="Total Leads" fill="#6366f1" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="interested" name="Interested / Follow-up" fill="#14b8a6" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="converted" name="Converted" fill="#10b981" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>

            <div className="xl:col-span-6 overflow-x-auto max-h-[250px] overflow-y-auto">
              <table className="w-full text-xs text-left border-collapse">
                <thead className="sticky top-0 bg-card border-b border-border/70 text-[11px] uppercase tracking-wider text-muted-foreground">
                  <tr>
                    <th className="py-1.5 px-2 font-semibold">IST Time Window</th>
                    <th className="py-1.5 px-2 text-right font-semibold">Leads</th>
                    <th className="py-1.5 px-2 text-right font-semibold">Share %</th>
                    <th className="py-1.5 px-2 text-right font-semibold">Int./F-up</th>
                    <th className="py-1.5 px-2 text-center font-semibold">Conv %</th>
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
                      <td className="py-1.5 px-2 text-right font-mono text-teal-600 dark:text-teal-400 tabular-nums">
                        {slot.interested}
                      </td>
                      <td className="py-1.5 px-2 text-center">
                        <RatePill value={slot.convPct} />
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
