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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  ModernAreaChart,
  ModernBarChart,
  ModernComboChart,
  ModernDonutChart,
} from '@/components/charts/ModernChart';
import {
  calcPct,
  sumDimensionTotals,
  computeAgentStatusMatrixTotals,
  type LeadsSummaryData,
  type LeadStatusBreakdownItem,
  type LeadAgentBreakdownItem,
  type LeadDimensionItem,
  type LeadPriorityItem,
  type LeadDateItem,
  type LeadHourItem,
} from '@/lib/leadsAnalyticsMath';
import api from '@/services/api';
import { cn } from '@/lib/utils';
import { toast } from 'sonner';
import {
  ArrowLeft,
  BellRing,
  Calendar,
  Clock,
  FolderKanban,
  Globe,
  Hourglass,
  Layers,
  MessageSquareText,
  RefreshCw,
  Target,
  TrendingUp,
  UserCheck,
  Users,
  X,
} from 'lucide-react';

const STATUS_COLORS: Record<string, string> = {
  new: '#0ea5e9',
  assigned: '#6366f1',
  contacted: '#f59e0b',
  interested: '#14b8a6',
  'follow-up': '#8b5cf6',
  'not connected': '#94a3b8',
  'not interested': '#f97316',
  'wrong/invalid number': '#f43f5e',
  converted: '#10b981',
  won: '#10b981',
  lost: '#ef4444',
  qualified: '#06b6d4',
  proposal: '#a855f7',
  negotiation: '#3b82f6',
  unspecified: '#cbd5e1',
};

const FOLLOWUP_COLORS: Record<string, string> = {
  Overdue: '#ef4444',
  'Due Today': '#f59e0b',
  Upcoming: '#6366f1',
  Completed: '#10b981',
  'No Follow-up': '#94a3b8',
};

const SOURCE_PALETTE = [
  '#5d66f7',
  '#10b981',
  '#0ea5e9',
  '#f59e0b',
  '#8b5cf6',
  '#ec4899',
  '#14b8a6',
  '#ef4444',
];

const DATE_PILLS: Array<{ id: DatePresetValue; label: string }> = [
  { id: 'all', label: 'All Time' },
  { id: 'today', label: 'Today' },
  { id: 'yesterday', label: 'Yesterday' },
  { id: 'this_week', label: 'This Week' },
  { id: 'last_7', label: 'Last 7 Days' },
  { id: 'this_month', label: 'This Month' },
  { id: 'last_month', label: 'Last Month' },
  { id: 'custom', label: 'Custom Date' },
];

function statusHex(status: string, fallbackIdx = 0): string {
  const key = String(status || '').trim().toLowerCase();
  return STATUS_COLORS[key] || SOURCE_PALETTE[fallbackIdx % SOURCE_PALETTE.length];
}

function getInitials(name: string): string {
  const parts = String(name || 'L').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'L';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function formatShortIstDate(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'Asia/Kolkata',
  });
}

function MetricRateText({ value }: { value: number }) {
  const cls =
    value <= 0
      ? 'text-muted-foreground'
      : value >= 15
      ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
      : 'text-indigo-600 dark:text-indigo-400 font-semibold';
  return <span className={cn('font-mono text-[11.5px] tabular-nums', cls)}>{value}%</span>;
}

interface AgentOption {
  id: string;
  name: string;
  total: number;
}

export default function LeadsAnalyticsPage() {
  const [datePreset, setDatePreset] = useState<DatePresetValue>('all');
  const [dateType, setDateType] = useState<'last_remarks' | 'created_at'>('last_remarks');
  const [dateFrom, setDateFrom] = useState<string>('');
  const [dateTo, setDateTo] = useState<string>('');
  const [assignedTo, setAssignedTo] = useState<string>('all');
  const [dateChartMode, setDateChartMode] = useState<'volume' | 'pipeline' | 'conversion'>('volume');
  const [agentChartMode, setAgentChartMode] = useState<'total' | 'worked' | 'status'>('worked');

  const [data, setData] = useState<{
    summary: LeadsSummaryData;
    filterOptions: { agents: AgentOption[] };
    byDate: LeadDateItem[];
    byStatus: LeadStatusBreakdownItem[];
    byAgent: LeadAgentBreakdownItem[];
    byBatch: LeadDimensionItem[];
    bySource: LeadDimensionItem[];
    byPriority: LeadPriorityItem[];
    byHour: LeadHourItem[];
    byPipelineStage?: LeadDimensionItem[];
    byFollowUpStatus?: LeadDimensionItem[];
    byAgeing?: LeadDimensionItem[];
    byWeekday?: LeadDimensionItem[];
  } | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);

  const fetchAnalytics = useCallback(async () => {
    setIsLoading(true);
    try {
      const params: Record<string, string> = { dateType };
      if (dateFrom) params.dateFrom = dateFrom;
      if (dateTo) params.dateTo = dateTo;
      if (assignedTo && assignedTo !== 'all') params.assignedTo = assignedTo;

      const res = await api.get('/leads/analytics', { params });
      setData(res.data?.data || null);
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to load Leads Hub analytics');
    } finally {
      setIsLoading(false);
    }
  }, [dateFrom, dateTo, assignedTo, dateType]);

  useEffect(() => {
    fetchAnalytics();
  }, [fetchAnalytics]);

  const handlePresetClick = (preset: DatePresetValue) => {
    setDatePreset(preset);
    if (preset === 'all') {
      setDateFrom('');
      setDateTo('');
      return;
    }
    if (preset === 'custom') {
      if (!dateFrom && !dateTo) {
        const fallback = computeIstPresetDates('last_7');
        setDateFrom(fallback.dateFrom);
        setDateTo(fallback.dateTo);
      }
      return;
    }
    const { dateFrom: nextFrom, dateTo: nextTo } = computeIstPresetDates(preset);
    setDateFrom(nextFrom);
    setDateTo(nextTo);
  };

  const handleClearFilters = () => {
    setDatePreset('all');
    setDateType('last_remarks');
    setDateFrom('');
    setDateTo('');
    setAssignedTo('all');
  };

  const isFiltered = Boolean(
    dateFrom || dateTo || assignedTo !== 'all' || dateType !== 'last_remarks' || datePreset === 'custom'
  );

  const summary: LeadsSummaryData = data?.summary || {
    total: 0,
    worked: 0,
    converted: 0,
    interested: 0,
    lost: 0,
    unassigned: 0,
    with_remarks: 0,
    without_remarks: 0,
    total_remarks_logged: 0,
    min_date: null,
    max_date: null,
  };

  const agentOptions = useMemo(() => data?.filterOptions?.agents || [], [data?.filterOptions?.agents]);

  const dateRangeLabel = useMemo(() => {
    if (datePreset === 'all' && !dateFrom && !dateTo) {
      if (summary.min_date && summary.max_date) {
        return `All Time (${formatShortIstDate(summary.min_date)} – ${formatShortIstDate(summary.max_date)})`;
      }
      return 'All Time (IST)';
    }
    return formatCardDateRange({ minDate: summary.min_date, maxDate: summary.max_date }, dateFrom, dateTo);
  }, [dateFrom, dateTo, datePreset, summary.min_date, summary.max_date]);

  const totalLeads = summary.total;
  const unworkedLeads = Math.max(0, totalLeads - summary.worked);
  const workedPct = calcPct(summary.worked, totalLeads);
  const interestedPct = calcPct(summary.interested, totalLeads);
  const convPct = calcPct(summary.converted, totalLeads);
  const remarksPct = calcPct(summary.with_remarks, totalLeads);
  const assignedCount = Math.max(0, totalLeads - summary.unassigned);
  const assignedPct = calcPct(assignedCount, totalLeads);

  const byStatus = useMemo(
    () =>
      (data?.byStatus || []).map((st, idx) => ({
        ...st,
        color: statusHex(st.status, idx),
        sharePct: calcPct(st.total, totalLeads),
        remarksPct: calcPct(st.withRemarks, st.total),
      })),
    [data?.byStatus, totalLeads]
  );

  const statusTotals = useMemo(
    () => ({
      total: byStatus.reduce((acc, r) => acc + Number(r.total || 0), 0),
      withRemarks: byStatus.reduce((acc, r) => acc + Number(r.withRemarks || 0), 0),
    }),
    [byStatus]
  );

  const statusNames = useMemo(() => byStatus.map((s) => s.status), [byStatus]);

  const byAgent = useMemo(
    () =>
      (data?.byAgent || []).map((ag) => ({
        ...ag,
        unworked: Math.max(0, ag.total - ag.worked),
        sharePct: calcPct(ag.total, totalLeads),
        workedPct: calcPct(ag.worked, ag.total),
        interestedPct: calcPct(ag.interested, ag.total),
        convPct: calcPct(ag.converted, ag.total),
      })),
    [data?.byAgent, totalLeads]
  );

  const agentMatrixTotals = useMemo(
    () => computeAgentStatusMatrixTotals(byAgent, statusNames),
    [byAgent, statusNames]
  );

  const byDate = useMemo(
    () =>
      (data?.byDate || []).map((d) => ({
        ...d,
        unworked: Math.max(0, d.total - d.worked),
        convPct: calcPct(d.converted, d.total),
      })),
    [data?.byDate]
  );

  const dateTotals = useMemo(() => {
    const base = sumDimensionTotals(byDate);
    return { ...base, convPct: calcPct(base.converted, base.total) };
  }, [byDate]);

  const byBatch = useMemo(
    () =>
      (data?.byBatch || []).map((b, idx) => ({
        ...b,
        color: SOURCE_PALETTE[idx % SOURCE_PALETTE.length],
        sharePct: calcPct(b.total, totalLeads),
        workedPct: calcPct(b.worked, b.total),
        convPct: calcPct(b.converted, b.total),
      })),
    [data?.byBatch, totalLeads]
  );

  const batchTotals = useMemo(() => {
    const base = sumDimensionTotals(byBatch);
    return {
      ...base,
      workedPct: calcPct(base.worked, base.total),
      convPct: calcPct(base.converted, base.total),
    };
  }, [byBatch]);

  const bySource = useMemo(
    () =>
      (data?.bySource || []).map((s, idx) => ({
        ...s,
        color: SOURCE_PALETTE[idx % SOURCE_PALETTE.length],
        sharePct: calcPct(s.total, totalLeads),
        workedPct: calcPct(s.worked, s.total),
        convPct: calcPct(s.converted, s.total),
      })),
    [data?.bySource, totalLeads]
  );

  const sourceTotals = useMemo(() => {
    const base = sumDimensionTotals(bySource);
    return {
      ...base,
      workedPct: calcPct(base.worked, base.total),
      convPct: calcPct(base.converted, base.total),
    };
  }, [bySource]);

  const byPriority = useMemo(
    () =>
      (data?.byPriority || []).map((p) => ({
        ...p,
        sharePct: calcPct(p.total, totalLeads),
        workedPct: calcPct(p.worked, p.total),
        convPct: calcPct(p.converted, p.total),
      })),
    [data?.byPriority, totalLeads]
  );

  const priorityTotals = useMemo(() => {
    const base = sumDimensionTotals(byPriority);
    return {
      ...base,
      workedPct: calcPct(base.worked, base.total),
      convPct: calcPct(base.converted, base.total),
    };
  }, [byPriority]);

  const byHour = useMemo(
    () =>
      (data?.byHour || []).map((h) => ({
        ...h,
        sharePct: calcPct(h.total, totalLeads),
        convPct: calcPct(h.converted, h.total),
      })),
    [data?.byHour, totalLeads]
  );

  const hourTotals = useMemo(() => {
    const base = sumDimensionTotals(byHour);
    return { ...base, convPct: calcPct(base.converted, base.total) };
  }, [byHour]);

  const byPipelineStage = useMemo(
    () =>
      (data?.byPipelineStage || []).map((p, idx) => ({
        ...p,
        color: SOURCE_PALETTE[idx % SOURCE_PALETTE.length],
        sharePct: calcPct(p.total, totalLeads),
        workedPct: calcPct(p.worked, p.total),
        convPct: calcPct(p.converted, p.total),
      })),
    [data?.byPipelineStage, totalLeads]
  );

  const pipelineTotals = useMemo(() => {
    const base = sumDimensionTotals(byPipelineStage);
    return {
      ...base,
      workedPct: calcPct(base.worked, base.total),
      convPct: calcPct(base.converted, base.total),
    };
  }, [byPipelineStage]);

  const byFollowUpStatus = useMemo(
    () =>
      (data?.byFollowUpStatus || []).map((f, idx) => ({
        ...f,
        color: FOLLOWUP_COLORS[f.name] || SOURCE_PALETTE[idx % SOURCE_PALETTE.length],
        sharePct: calcPct(f.total, totalLeads),
        workedPct: calcPct(f.worked, f.total),
        convPct: calcPct(f.converted, f.total),
      })),
    [data?.byFollowUpStatus, totalLeads]
  );

  const followUpTotals = useMemo(() => {
    const base = sumDimensionTotals(byFollowUpStatus);
    return {
      ...base,
      workedPct: calcPct(base.worked, base.total),
      convPct: calcPct(base.converted, base.total),
    };
  }, [byFollowUpStatus]);

  const byAgeing = useMemo(
    () =>
      (data?.byAgeing || []).map((a) => ({
        ...a,
        sharePct: calcPct(a.total, totalLeads),
        workedPct: calcPct(a.worked, a.total),
        convPct: calcPct(a.converted, a.total),
      })),
    [data?.byAgeing, totalLeads]
  );

  const ageingTotals = useMemo(() => {
    const base = sumDimensionTotals(byAgeing);
    return {
      ...base,
      workedPct: calcPct(base.worked, base.total),
      convPct: calcPct(base.converted, base.total),
    };
  }, [byAgeing]);

  const byWeekday = useMemo(
    () =>
      (data?.byWeekday || []).map((w) => ({
        ...w,
        sharePct: calcPct(w.total, totalLeads),
        workedPct: calcPct(w.worked, w.total),
        convPct: calcPct(w.converted, w.total),
      })),
    [data?.byWeekday, totalLeads]
  );

  const weekdayTotals = useMemo(() => {
    const base = sumDimensionTotals(byWeekday);
    return {
      ...base,
      workedPct: calcPct(base.worked, base.total),
      convPct: calcPct(base.converted, base.total),
    };
  }, [byWeekday]);

  const selectedAgentLabel = useMemo(() => {
    if (assignedTo === 'all') return null;
    if (assignedTo === 'unassigned') return 'Unassigned';
    return agentOptions.find((a) => a.id === assignedTo)?.name || 'Selected Agent';
  }, [assignedTo, agentOptions]);

  const visibleAgentsForChart = useMemo(() => byAgent.slice(0, 12), [byAgent]);

  const agentChartSeries = useMemo(() => {
    if (agentChartMode === 'total') {
      return [
        { name: 'Total Leads', data: visibleAgentsForChart.map((a) => a.total), color: '#5d66f7' },
      ];
    }
    if (agentChartMode === 'worked') {
      return [
        { name: 'Total Leads', data: visibleAgentsForChart.map((a) => a.total), color: '#5d66f7' },
        { name: 'Leads Worked', data: visibleAgentsForChart.map((a) => a.worked), color: '#0ea5e9' },
        { name: 'Converted', data: visibleAgentsForChart.map((a) => a.converted), color: '#10b981' },
      ];
    }
    // Group statuses into 5 clean, immediately readable buckets
    return [
      {
        name: 'New / Untouched',
        data: visibleAgentsForChart.map((a) => a.unworked),
        color: '#0ea5e9',
      },
      {
        name: 'Contacted / Other',
        data: visibleAgentsForChart.map((a) =>
          Math.max(0, a.worked - a.interested - a.converted - a.lost)
        ),
        color: '#f59e0b',
      },
      {
        name: 'Warm / Follow-up',
        data: visibleAgentsForChart.map((a) => a.interested),
        color: '#8b5cf6',
      },
      {
        name: 'Converted',
        data: visibleAgentsForChart.map((a) => a.converted),
        color: '#10b981',
      },
      {
        name: 'Lost / Invalid',
        data: visibleAgentsForChart.map((a) => a.lost),
        color: '#f43f5e',
      },
    ];
  }, [agentChartMode, visibleAgentsForChart]);

  return (
    <div className="space-y-4 pb-6">
      <PageHeader
        title="Leads Hub Analytics & Insights"
        subtitle="Executive lead pipeline, agent execution, follow-ups, freshness & source intelligence (IST)"
        actions={
          <div className="flex items-center gap-2">
            <Link href="/leads">
              <Button variant="outline" size="sm" className="gap-1.5 font-medium">
                <ArrowLeft className="h-4 w-4" />
                Back to Leads Hub
              </Button>
            </Link>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={fetchAnalytics}
              disabled={isLoading}
              className="gap-1.5 font-medium"
            >
              <RefreshCw className={cn('h-3.5 w-3.5', isLoading && 'animate-spin')} />
              Refresh
            </Button>
          </div>
        }
      />

      {/* Executive Filter Toolbar: Controls Left, Date Presets OR Custom Range on Right */}
      <div className="rounded-xl border border-border/80 bg-card shadow-xs p-3 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          {/* Left Controls: Agent Dropdown + Basis Switch + Clear */}
          <div className="flex items-center gap-2 flex-wrap">
            <div className="flex items-center gap-1.5">
              <Users className="h-3.5 w-3.5 text-indigo-500 shrink-0" />
              <Select value={assignedTo} onValueChange={setAssignedTo}>
                <SelectTrigger className="h-8 w-[185px] text-xs bg-background">
                  <SelectValue placeholder="All Assigned Agents" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Assigned Agents</SelectItem>
                  {agentOptions.map((ag) => (
                    <SelectItem key={ag.id} value={ag.id}>
                      {ag.name} ({ag.total})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="inline-flex items-center rounded-lg border border-border/80 bg-muted/40 p-0.5 text-[11px]">
              <button
                type="button"
                onClick={() => setDateType('last_remarks')}
                className={cn(
                  'px-2.5 py-1 rounded-md font-medium transition-colors',
                  dateType === 'last_remarks'
                    ? 'bg-background text-foreground shadow-xs font-semibold'
                    : 'text-muted-foreground hover:text-foreground'
                )}
              >
                Remarks Date
              </button>
              <button
                type="button"
                onClick={() => setDateType('created_at')}
                className={cn(
                  'px-2.5 py-1 rounded-md font-medium transition-colors',
                  dateType === 'created_at'
                    ? 'bg-background text-foreground shadow-xs font-semibold'
                    : 'text-muted-foreground hover:text-foreground'
                )}
              >
                Created Date
              </button>
            </div>

            {isFiltered && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={handleClearFilters}
                className="h-8 px-2 text-xs text-rose-600 hover:text-rose-700 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/30 gap-1"
              >
                <X className="h-3.5 w-3.5" />
                Clear
              </Button>
            )}
          </div>

          {/* Right Controls: Presets OR Custom From/To Date Inputs in One Single Line */}
          <div className="flex items-center gap-1.5 flex-wrap ml-auto justify-end">
            {datePreset === 'custom' ? (
              <div className="flex flex-nowrap items-center gap-2 shrink-0">
                <span className="text-[11px] font-medium text-muted-foreground whitespace-nowrap shrink-0">
                  Custom Date (IST):
                </span>
                <div className="w-[140px] shrink-0">
                  <Input
                    type="date"
                    value={dateFrom}
                    onChange={(e) => setDateFrom(e.target.value)}
                    className="h-8 w-full text-xs bg-background"
                  />
                </div>
                <span className="text-xs text-muted-foreground shrink-0">to</span>
                <div className="w-[140px] shrink-0">
                  <Input
                    type="date"
                    value={dateTo}
                    onChange={(e) => setDateTo(e.target.value)}
                    className="h-8 w-full text-xs bg-background"
                  />
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => handlePresetClick('all')}
                  className="h-8 px-2.5 text-xs gap-1 whitespace-nowrap shrink-0"
                >
                  <X className="h-3 w-3" />
                  Presets
                </Button>
              </div>
            ) : (
              DATE_PILLS.map((pill) => {
                const active = datePreset === pill.id;
                return (
                  <button
                    key={pill.id}
                    type="button"
                    onClick={() => handlePresetClick(pill.id)}
                    className={cn(
                      'h-8 px-2.5 rounded-lg text-xs font-medium transition-all border inline-flex items-center gap-1',
                      active
                        ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                        : 'bg-background text-muted-foreground border-border/70 hover:bg-muted/60 hover:text-foreground'
                    )}
                  >
                    {pill.id === 'custom' && <Calendar className="h-3 w-3" />}
                    {pill.label}
                  </button>
                );
              })
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-border/40 text-[11px] text-muted-foreground">
          <div className="flex items-center gap-2 flex-wrap">
            <span>
              Viewing <strong className="text-foreground">{dateRangeLabel}</strong>
            </span>
            <span>·</span>
            <span>
              Basis:{' '}
              <strong className="text-foreground">
                {dateType === 'created_at' ? 'Lead Created Date (IST)' : 'Last Remarks Date (IST)'}
              </strong>
            </span>
            {selectedAgentLabel && (
              <>
                <span>·</span>
                <span>
                  Agent: <strong className="text-indigo-600 dark:text-indigo-400">{selectedAgentLabel}</strong>
                </span>
              </>
            )}
          </div>
          <span className="font-mono tabular-nums">{totalLeads.toLocaleString('en-IN')} leads matched</span>
        </div>
      </div>

      {/* Top 5 Polished Executive KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
        {/* Card 1: Total Leads */}
        <div className="rounded-xl border-[1.5px] border-slate-300 dark:border-slate-700 bg-card px-4 py-3.5 shadow-xs flex flex-col justify-between gap-2.5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Total Leads</span>
            <span className="h-7 w-7 rounded-lg bg-slate-100 dark:bg-slate-800/80 flex items-center justify-center text-slate-600 dark:text-slate-300">
              <Users className="h-3.5 w-3.5" />
            </span>
          </div>
          <div className="flex items-baseline justify-between gap-2">
            <p className="text-[26px] leading-none font-bold tracking-tight text-foreground tabular-nums">
              {totalLeads.toLocaleString('en-IN')}
            </p>
            <span className="px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-[11px] font-semibold font-mono text-slate-700 dark:text-slate-300 tabular-nums">
              {assignedPct}% assigned
            </span>
          </div>
          <div className="space-y-1.5">
            <div className="h-1 w-full rounded-full bg-muted overflow-hidden">
              <div className="h-full rounded-full bg-slate-600 dark:bg-slate-300" style={{ width: `${assignedPct}%` }} />
            </div>
            <div className="flex items-center justify-between text-[11px] text-muted-foreground tabular-nums">
              <span>Assigned: <strong className="text-foreground">{assignedCount.toLocaleString('en-IN')}</strong></span>
              <span>Unassigned: <strong className="text-amber-600 dark:text-amber-400">{summary.unassigned.toLocaleString('en-IN')}</strong></span>
            </div>
          </div>
        </div>

        {/* Card 2: Leads Worked */}
        <div className="rounded-xl border-[1.5px] border-indigo-300 dark:border-indigo-800 bg-card px-4 py-3.5 shadow-xs flex flex-col justify-between gap-2.5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Leads Worked</span>
            <span className="h-7 w-7 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 flex items-center justify-center text-indigo-600 dark:text-indigo-400">
              <UserCheck className="h-3.5 w-3.5" />
            </span>
          </div>
          <div className="flex items-baseline justify-between gap-2">
            <p className="text-[26px] leading-none font-bold tracking-tight text-indigo-600 dark:text-indigo-400 tabular-nums">
              {summary.worked.toLocaleString('en-IN')}
            </p>
            <span className="px-2 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-950/60 text-[11px] font-semibold font-mono text-indigo-700 dark:text-indigo-300 tabular-nums">
              {workedPct}% done
            </span>
          </div>
          <div className="space-y-1.5">
            <div className="h-1 w-full rounded-full bg-muted overflow-hidden">
              <div className="h-full rounded-full bg-indigo-600" style={{ width: `${workedPct}%` }} />
            </div>
            <div className="flex items-center justify-between text-[11px] text-muted-foreground tabular-nums">
              <span>Actioned: <strong className="text-foreground">{summary.worked.toLocaleString('en-IN')}</strong></span>
              <span>Untouched: <strong className="text-foreground">{unworkedLeads.toLocaleString('en-IN')}</strong></span>
            </div>
          </div>
        </div>

        {/* Card 3: Warm Pipeline */}
        <div className="rounded-xl border-[1.5px] border-teal-300 dark:border-teal-800 bg-card px-4 py-3.5 shadow-xs flex flex-col justify-between gap-2.5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Warm Pipeline</span>
            <span className="h-7 w-7 rounded-lg bg-teal-50 dark:bg-teal-950/60 flex items-center justify-center text-teal-600 dark:text-teal-400">
              <Target className="h-3.5 w-3.5" />
            </span>
          </div>
          <div className="flex items-baseline justify-between gap-2">
            <p className="text-[26px] leading-none font-bold tracking-tight text-teal-600 dark:text-teal-400 tabular-nums">
              {summary.interested.toLocaleString('en-IN')}
            </p>
            <span className="px-2 py-0.5 rounded-full bg-teal-50 dark:bg-teal-950/60 text-[11px] font-semibold font-mono text-teal-700 dark:text-teal-300 tabular-nums">
              {interestedPct}% share
            </span>
          </div>
          <div className="space-y-1.5">
            <div className="h-1 w-full rounded-full bg-muted overflow-hidden">
              <div className="h-full rounded-full bg-teal-500" style={{ width: `${interestedPct}%` }} />
            </div>
            <p className="text-[11px] text-muted-foreground truncate">
              Interested · Follow-up · Qualified
            </p>
          </div>
        </div>

        {/* Card 4: Converted / Won */}
        <div className="rounded-xl border-[1.5px] border-emerald-300 dark:border-emerald-800 bg-card px-4 py-3.5 shadow-xs flex flex-col justify-between gap-2.5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Converted / Won</span>
            <span className="h-7 w-7 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 flex items-center justify-center text-emerald-600 dark:text-emerald-400">
              <TrendingUp className="h-3.5 w-3.5" />
            </span>
          </div>
          <div className="flex items-baseline justify-between gap-2">
            <p className="text-[26px] leading-none font-bold tracking-tight text-emerald-600 dark:text-emerald-400 tabular-nums">
              {summary.converted.toLocaleString('en-IN')}
            </p>
            <span className="px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/60 text-[11px] font-semibold font-mono text-emerald-700 dark:text-emerald-300 tabular-nums">
              {convPct}% conv
            </span>
          </div>
          <div className="space-y-1.5">
            <div className="h-1 w-full rounded-full bg-muted overflow-hidden">
              <div className="h-full rounded-full bg-emerald-500" style={{ width: `${convPct}%` }} />
            </div>
            <div className="flex items-center justify-between text-[11px] text-muted-foreground tabular-nums">
              <span>Won: <strong className="text-emerald-600 dark:text-emerald-400">{summary.converted.toLocaleString('en-IN')}</strong></span>
              <span>Lost / Invalid: <strong className="text-rose-600 dark:text-rose-400">{summary.lost.toLocaleString('en-IN')}</strong></span>
            </div>
          </div>
        </div>

        {/* Card 5: Remarks Logged */}
        <div className="rounded-xl border-[1.5px] border-amber-300 dark:border-amber-800 bg-card px-4 py-3.5 shadow-xs flex flex-col justify-between gap-2.5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Remarks Logged</span>
            <span className="h-7 w-7 rounded-lg bg-amber-50 dark:bg-amber-950/60 flex items-center justify-center text-amber-600 dark:text-amber-400">
              <MessageSquareText className="h-3.5 w-3.5" />
            </span>
          </div>
          <div className="flex items-baseline justify-between gap-2">
            <p className="text-[26px] leading-none font-bold tracking-tight text-foreground tabular-nums">
              {summary.total_remarks_logged.toLocaleString('en-IN')}
            </p>
            <span className="px-2 py-0.5 rounded-full bg-amber-50 dark:bg-amber-950/60 text-[11px] font-semibold font-mono text-amber-700 dark:text-amber-300 tabular-nums">
              {remarksPct}% leads
            </span>
          </div>
          <div className="space-y-1.5">
            <div className="h-1 w-full rounded-full bg-muted overflow-hidden">
              <div className="h-full rounded-full bg-amber-500" style={{ width: `${remarksPct}%` }} />
            </div>
            <div className="flex items-center justify-between text-[11px] text-muted-foreground tabular-nums">
              <span>Remarked: <strong className="text-foreground">{summary.with_remarks.toLocaleString('en-IN')}</strong></span>
              <span>Pending: <strong className="text-foreground">{summary.without_remarks.toLocaleString('en-IN')}</strong></span>
            </div>
          </div>
        </div>
      </div>

      {/* ROW 1 (TOP): Assigned Agent Wise Performance & Last Remarks Date Wise Activity Trend */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4 items-stretch">
        <ChartCard
          title="Assigned Agent Wise Performance"
          description="Agent-wise total leads, worked vs converted & status mix (click row to filter)"
          dateRangeLabel={dateRangeLabel}
          isLoading={isLoading}
          actionSlot={
            <div className="inline-flex items-center rounded-lg border border-border/80 bg-muted/40 p-0.5 text-[11px]">
              {(
                [
                  { id: 'total', label: 'Total Leads' },
                  { id: 'worked', label: 'Worked vs Converted' },
                  { id: 'status', label: 'Lead Status Mix' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setAgentChartMode(tab.id)}
                  className={cn(
                    'px-2.5 py-0.5 rounded-md font-medium transition-colors whitespace-nowrap',
                    agentChartMode === tab.id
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
          {byAgent.length === 0 ? (
            <div className="h-[240px] flex items-center justify-center text-xs text-muted-foreground">
              No agent assignment records found for selected filters
            </div>
          ) : (
            <div className="space-y-3">
              <div className="h-[210px] w-full">
                <ModernBarChart
                  categories={visibleAgentsForChart.map((a) => a.name)}
                  series={agentChartSeries}
                  intensityShading={agentChartMode === 'total'}
                  intensityRgb={[93, 102, 247]}
                  stacked={agentChartMode === 'status'}
                  showDataLabels={false}
                  showLegend={agentChartMode !== 'total'}
                  height={210}
                />
              </div>

              <div className="overflow-x-auto max-h-[240px] overflow-y-auto rounded-lg border border-border/60">
                <table className="w-full text-xs text-left border-collapse">
                  <thead className="sticky top-0 bg-slate-100 dark:bg-slate-800 border-b border-border/80 text-[11px] uppercase tracking-wider text-muted-foreground z-10 whitespace-nowrap">
                    <tr>
                      <th className="py-2.5 px-3 font-semibold">Assigned Agent</th>
                      <th className="py-2.5 px-2.5 text-right font-semibold">Leads</th>
                      <th className="py-2.5 px-2.5 text-right font-semibold">Share %</th>
                      <th className="py-2.5 px-2.5 text-right font-semibold">Worked</th>
                      <th className="py-2.5 px-2.5 text-right font-semibold">Warm</th>
                      <th className="py-2.5 px-2.5 text-right font-semibold">Conv.</th>
                      <th className="py-2.5 px-2.5 text-right font-semibold">Remarks</th>
                      <th className="py-2.5 px-3 text-center font-semibold">Conv %</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/50 bg-card">
                    {byAgent.map((row) => {
                      const activeAgent = assignedTo === row.id;
                      return (
                        <tr
                          key={`${row.id}-${row.name}`}
                          className={cn(
                            'hover:bg-muted/30 transition-colors cursor-pointer',
                            activeAgent && 'bg-indigo-50/70 dark:bg-indigo-950/40'
                          )}
                          onClick={() => setAssignedTo(activeAgent ? 'all' : row.id)}
                          title={activeAgent ? 'Click to show all agents' : `Filter dashboard by ${row.name}`}
                        >
                          <td className="py-2.5 px-3">
                            <div className="flex items-center gap-2">
                              <span
                                className={cn(
                                  'h-6 w-6 rounded-full text-[9.5px] font-bold flex items-center justify-center shrink-0 border',
                                  row.id === 'unassigned'
                                    ? 'bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700'
                                    : 'bg-indigo-50 text-indigo-700 border-indigo-200/80 dark:bg-indigo-950/60 dark:text-indigo-300 dark:border-indigo-800'
                                )}
                              >
                                {getInitials(row.name)}
                              </span>
                              <span className="font-semibold text-foreground whitespace-nowrap">{row.name}</span>
                            </div>
                          </td>
                          <td className="py-2.5 px-2.5 text-right font-mono font-bold text-foreground tabular-nums">
                            {row.total.toLocaleString('en-IN')}
                          </td>
                          <td className="py-2.5 px-2.5 text-right font-mono text-muted-foreground tabular-nums">
                            {row.sharePct}%
                          </td>
                          <td className="py-2.5 px-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                            <span className="font-semibold text-indigo-600 dark:text-indigo-400">
                              {row.worked.toLocaleString('en-IN')}
                            </span>
                            <span className="ml-1 text-[10.5px] text-muted-foreground">({row.workedPct}%)</span>
                          </td>
                          <td className="py-2.5 px-2.5 text-right font-mono text-teal-600 dark:text-teal-400 tabular-nums">
                            {row.interested.toLocaleString('en-IN')}
                          </td>
                          <td className="py-2.5 px-2.5 text-right font-mono font-semibold text-emerald-600 dark:text-emerald-400 tabular-nums">
                            {row.converted.toLocaleString('en-IN')}
                          </td>
                          <td className="py-2.5 px-2.5 text-right font-mono text-muted-foreground tabular-nums">
                            {row.totalRemarksLogged.toLocaleString('en-IN')}
                          </td>
                          <td className="py-2.5 px-3 text-center">
                            <MetricRateText value={row.convPct} />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                  <tfoot className="sticky bottom-0 bg-slate-100 dark:bg-slate-800 border-t-2 border-border font-bold text-foreground z-10 whitespace-nowrap">
                    <tr>
                      <td className="py-2.5 px-3">Total ({byAgent.length})</td>
                      <td className="py-2.5 px-2.5 text-right font-mono tabular-nums">
                        {agentMatrixTotals.grandTotal.toLocaleString('en-IN')}
                      </td>
                      <td className="py-2.5 px-2.5 text-right font-mono tabular-nums">
                        {agentMatrixTotals.grandTotal > 0 ? '100%' : '0%'}
                      </td>
                      <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-indigo-600 dark:text-indigo-400 whitespace-nowrap">
                        {agentMatrixTotals.totalWorked.toLocaleString('en-IN')} ({agentMatrixTotals.workedPct}%)
                      </td>
                      <td className="py-2.5 px-2.5 text-right font-mono text-teal-600 dark:text-teal-400 tabular-nums">
                        {agentMatrixTotals.totalInterested.toLocaleString('en-IN')}
                      </td>
                      <td className="py-2.5 px-2.5 text-right font-mono text-emerald-600 dark:text-emerald-400 tabular-nums">
                        {agentMatrixTotals.totalConverted.toLocaleString('en-IN')}
                      </td>
                      <td className="py-2.5 px-2.5 text-right font-mono tabular-nums">
                        {agentMatrixTotals.totalRemarksLogged.toLocaleString('en-IN')}
                      </td>
                      <td className="py-2.5 px-3 text-center font-mono text-emerald-600 dark:text-emerald-400 tabular-nums">
                        {agentMatrixTotals.convPct}%
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>
          )}
        </ChartCard>

        <ChartCard
          title={dateType === 'created_at' ? 'Created Date Wise Lead Trend' : 'Last Remarks Date Wise Activity Trend'}
          description="Daily lead bars combined with worked curve & conversion trend (IST)"
          dateRangeLabel={dateRangeLabel}
          isLoading={isLoading}
          actionSlot={
            <div className="inline-flex items-center rounded-lg border border-border/80 bg-muted/40 p-0.5 text-[11px]">
              {(
                [
                  { id: 'volume', label: 'Daily Overview' },
                  { id: 'pipeline', label: 'Pipeline Stages' },
                  { id: 'conversion', label: 'Conversion %' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setDateChartMode(tab.id)}
                  className={cn(
                    'px-2.5 py-0.5 rounded-md font-medium transition-colors whitespace-nowrap',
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
              No date-wise activity found for selected filters
            </div>
          ) : (
            <div className="space-y-3">
              <div className="h-[225px] w-full">
                {dateChartMode === 'conversion' ? (
                  <ModernAreaChart
                    categories={byDate.map((d) => d.label)}
                    series={[{ name: 'Conversion %', data: byDate.map((d) => d.convPct), color: '#10b981' }]}
                    showLegend
                    yTickFormatter={(v) => `${v}%`}
                    tooltipValueFormatter={(v) => `${v}%`}
                    height={225}
                  />
                ) : dateChartMode === 'pipeline' ? (
                  <ModernAreaChart
                    categories={byDate.map((d) => d.label)}
                    series={[
                      { name: 'Contacted', data: byDate.map((d) => d.contacted), color: '#f59e0b' },
                      { name: 'Interested', data: byDate.map((d) => d.interested), color: '#0ea5e9' },
                      { name: 'Converted', data: byDate.map((d) => d.converted), color: '#10b981' },
                    ]}
                    height={225}
                  />
                ) : (
                  <ModernComboChart
                    categories={byDate.map((d) => d.label)}
                    series={[
                      { name: 'Total Leads', type: 'column', data: byDate.map((d) => d.total), color: '#818cf8' },
                      { name: 'Worked Leads', type: 'line', data: byDate.map((d) => d.worked), color: '#0ea5e9' },
                      { name: 'Converted', type: 'line', data: byDate.map((d) => d.converted), color: '#10b981' },
                    ]}
                    height={225}
                  />
                )}
              </div>

              <div className="overflow-x-auto max-h-[225px] overflow-y-auto rounded-lg border border-border/60">
                <table className="w-full text-xs text-left border-collapse">
                  <thead className="sticky top-0 bg-slate-100 dark:bg-slate-800 border-b border-border/80 text-[11px] uppercase tracking-wider text-muted-foreground z-10 whitespace-nowrap">
                    <tr>
                      <th className="py-2 px-2.5 font-semibold">Date (IST)</th>
                      <th className="py-2 px-2 text-right font-semibold">Leads</th>
                      <th className="py-2 px-2 text-right font-semibold">Worked</th>
                      <th className="py-2 px-2 text-right font-semibold">Warm</th>
                      <th className="py-2 px-2 text-right font-semibold">Conv.</th>
                      <th className="py-2 px-2.5 text-center font-semibold">Conv %</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/50 bg-card">
                    {byDate.map((d) => (
                      <tr key={d.isoDate} className="hover:bg-muted/30">
                        <td className="py-1.5 px-2.5 font-medium text-foreground whitespace-nowrap">{d.label}</td>
                        <td className="py-1.5 px-2 text-right font-mono font-semibold text-foreground tabular-nums">
                          {d.total.toLocaleString('en-IN')}
                        </td>
                        <td className="py-1.5 px-2 text-right font-mono text-indigo-600 dark:text-indigo-400 tabular-nums">
                          {d.worked.toLocaleString('en-IN')}
                        </td>
                        <td className="py-1.5 px-2 text-right font-mono text-teal-600 dark:text-teal-400 tabular-nums">
                          {d.interested.toLocaleString('en-IN')}
                        </td>
                        <td className="py-1.5 px-2 text-right font-mono font-semibold text-emerald-600 dark:text-emerald-400 tabular-nums">
                          {d.converted.toLocaleString('en-IN')}
                        </td>
                        <td className="py-1.5 px-2.5 text-center">
                          <MetricRateText value={d.convPct} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot className="sticky bottom-0 bg-slate-100 dark:bg-slate-800 border-t-2 border-border font-bold text-foreground">
                    <tr>
                      <td className="py-2 px-2.5">Total ({byDate.length}d)</td>
                      <td className="py-2 px-2 text-right font-mono tabular-nums">
                        {dateTotals.total.toLocaleString('en-IN')}
                      </td>
                      <td className="py-2 px-2 text-right font-mono text-indigo-600 dark:text-indigo-400 tabular-nums">
                        {dateTotals.worked.toLocaleString('en-IN')}
                      </td>
                      <td className="py-2 px-2 text-right font-mono text-teal-600 dark:text-teal-400 tabular-nums">
                        {dateTotals.interested.toLocaleString('en-IN')}
                      </td>
                      <td className="py-2 px-2 text-right font-mono text-emerald-600 dark:text-emerald-400 tabular-nums">
                        {dateTotals.converted.toLocaleString('en-IN')}
                      </td>
                      <td className="py-2 px-2.5 text-center font-mono text-emerald-600 dark:text-emerald-400 tabular-nums">
                        {dateTotals.convPct}%
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>
          )}
        </ChartCard>
      </div>

      {/* ROW 2: Lead Status Distribution & Remarks Coverage + Priority */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-stretch">
        <div className="xl:col-span-7 flex flex-col">
          <ChartCard
            title="Lead Status Distribution"
            description="Volume share %, remark coverage, and status mix across all filtered leads"
            dateRangeLabel={dateRangeLabel}
            isLoading={isLoading}
          >
            {byStatus.length === 0 ? (
              <div className="h-[225px] flex items-center justify-center text-xs text-muted-foreground">
                No lead status records found
              </div>
            ) : (
              <div className="space-y-3">
                <div className="h-[195px] w-full">
                  <ModernBarChart
                    categories={byStatus.map((s) => s.status)}
                    series={[{ name: 'Leads', data: byStatus.map((s) => s.total) }]}
                    colors={byStatus.map((s) => s.color)}
                    showLegend={false}
                    xLabelFontSize="10px"
                    height={195}
                  />
                </div>

                <div className="overflow-x-auto max-h-[210px] overflow-y-auto rounded-lg border border-border/60">
                  <table className="w-full text-xs text-left border-collapse">
                    <thead className="sticky top-0 bg-slate-100 dark:bg-slate-800 border-b border-border/80 text-[11px] uppercase tracking-wider text-muted-foreground z-10 whitespace-nowrap">
                      <tr>
                        <th className="py-2 px-2.5 font-semibold">Lead Status</th>
                        <th className="py-2 px-2 text-right font-semibold">Leads</th>
                        <th className="py-2 px-2 font-semibold w-[130px]">Share %</th>
                        <th className="py-2 px-2.5 text-right font-semibold">Remarked</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/50 bg-card">
                      {byStatus.map((st) => (
                        <tr key={st.status} className="hover:bg-muted/30 transition-colors">
                          <td className="py-2 px-2.5">
                            <div className="flex items-center gap-2">
                              <span className="h-2.5 w-2.5 rounded-full shrink-0" style={{ backgroundColor: st.color }} />
                              <span className="font-medium text-foreground">{st.status}</span>
                            </div>
                          </td>
                          <td className="py-2 px-2 text-right font-mono font-semibold text-foreground tabular-nums">
                            {st.total.toLocaleString('en-IN')}
                          </td>
                          <td className="py-2 px-2">
                            <div className="flex items-center gap-1.5">
                              <div className="h-1.5 flex-1 rounded-full bg-muted overflow-hidden min-w-[44px]">
                                <div
                                  className="h-full rounded-full"
                                  style={{ width: `${Math.min(100, st.sharePct)}%`, backgroundColor: st.color }}
                                />
                              </div>
                              <span className="font-mono text-[11px] font-semibold text-foreground tabular-nums w-9 text-right">
                                {st.sharePct}%
                              </span>
                            </div>
                          </td>
                          <td className="py-2 px-2.5 text-right font-mono text-muted-foreground tabular-nums">
                            {st.withRemarks.toLocaleString('en-IN')} ({st.remarksPct}%)
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot className="sticky bottom-0 bg-slate-100 dark:bg-slate-800 border-t-2 border-border font-bold text-foreground">
                      <tr>
                        <td className="py-2 px-2.5">Total ({byStatus.length} statuses)</td>
                        <td className="py-2 px-2 text-right font-mono tabular-nums">
                          {statusTotals.total.toLocaleString('en-IN')}
                        </td>
                        <td className="py-2 px-2 text-right font-mono tabular-nums">
                          {statusTotals.total > 0 ? '100%' : '0%'}
                        </td>
                        <td className="py-2 px-2.5 text-right font-mono tabular-nums">
                          {statusTotals.withRemarks.toLocaleString('en-IN')} (
                          {calcPct(statusTotals.withRemarks, statusTotals.total)}%)
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </div>
            )}
          </ChartCard>
        </div>

        <div className="xl:col-span-5 flex flex-col">
          <ChartCard
            title="Remarks Coverage & Priority Breakdown"
            description="Calling remark completion and lead priority mix"
            dateRangeLabel={dateRangeLabel}
            isLoading={isLoading}
          >
            <div className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-center">
                <div className="sm:col-span-5 h-[140px]">
                  {totalLeads === 0 ? (
                    <div className="h-full flex items-center justify-center text-xs text-muted-foreground">No data</div>
                  ) : (
                    <ModernDonutChart
                      labels={['With Remarks', 'No Remarks Yet']}
                      series={[summary.with_remarks, summary.without_remarks]}
                      colors={['#5d66f7', '#e2e8f0']}
                      centerValue={`${remarksPct}%`}
                      centerLabel="REMARKED"
                      height={140}
                    />
                  )}
                </div>

                <div className="sm:col-span-7 space-y-1.5 text-xs">
                  <div className="flex items-center justify-between px-2 py-1 border-b border-border/50">
                    <span className="font-semibold text-indigo-600 dark:text-indigo-400">With Remarks</span>
                    <span className="font-mono tabular-nums">
                      <strong className="text-foreground">{summary.with_remarks.toLocaleString('en-IN')}</strong>{' '}
                      <span className="text-indigo-600 dark:text-indigo-400 font-semibold">({remarksPct}%)</span>
                    </span>
                  </div>
                  <div className="flex items-center justify-between px-2 py-1 border-b border-border/50">
                    <span className="font-semibold text-slate-600 dark:text-slate-300">No Remarks Yet</span>
                    <span className="font-mono tabular-nums">
                      <strong className="text-foreground">{summary.without_remarks.toLocaleString('en-IN')}</strong>{' '}
                      <span className="text-muted-foreground font-semibold">
                        ({calcPct(summary.without_remarks, totalLeads)}%)
                      </span>
                    </span>
                  </div>
                  <div className="flex items-center justify-between px-2 pt-0.5 font-semibold">
                    <span className="text-muted-foreground">Total Remarks Logged</span>
                    <span className="font-mono text-foreground tabular-nums">
                      {summary.total_remarks_logged.toLocaleString('en-IN')}
                    </span>
                  </div>
                </div>
              </div>

              {byPriority.length > 0 && (
                <div className="overflow-x-auto rounded-lg border border-border/60">
                  <table className="w-full text-xs text-left border-collapse">
                    <thead className="bg-slate-100 dark:bg-slate-800 border-b border-border/80 text-[11px] uppercase tracking-wider text-muted-foreground whitespace-nowrap">
                      <tr>
                        <th className="py-1.5 px-2.5 font-semibold">Priority</th>
                        <th className="py-1.5 px-2 text-right font-semibold">Leads</th>
                        <th className="py-1.5 px-2 text-right font-semibold">Share %</th>
                        <th className="py-1.5 px-2 text-right font-semibold">Worked</th>
                        <th className="py-1.5 px-2.5 text-center font-semibold">Conv %</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/50 bg-card">
                      {byPriority.map((p) => (
                        <tr key={p.priority} className="hover:bg-muted/30">
                          <td className="py-1.5 px-2.5 font-medium text-foreground capitalize">{p.priority}</td>
                          <td className="py-1.5 px-2 text-right font-mono font-semibold text-foreground tabular-nums">
                            {p.total.toLocaleString('en-IN')}
                          </td>
                          <td className="py-1.5 px-2 text-right font-mono text-muted-foreground tabular-nums">
                            {p.sharePct}%
                          </td>
                          <td className="py-1.5 px-2 text-right font-mono text-indigo-600 dark:text-indigo-400 tabular-nums">
                            {p.worked.toLocaleString('en-IN')} ({p.workedPct}%)
                          </td>
                          <td className="py-1.5 px-2.5 text-center">
                            <MetricRateText value={p.convPct} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot className="bg-slate-100 dark:bg-slate-800 border-t-2 border-border font-bold text-foreground">
                      <tr>
                        <td className="py-1.5 px-2.5">Total</td>
                        <td className="py-1.5 px-2 text-right font-mono tabular-nums">
                          {priorityTotals.total.toLocaleString('en-IN')}
                        </td>
                        <td className="py-1.5 px-2 text-right font-mono tabular-nums">
                          {priorityTotals.total > 0 ? '100%' : '0%'}
                        </td>
                        <td className="py-1.5 px-2 text-right font-mono text-indigo-600 dark:text-indigo-400 tabular-nums">
                          {priorityTotals.worked.toLocaleString('en-IN')} ({priorityTotals.workedPct}%)
                        </td>
                        <td className="py-1.5 px-2.5 text-center font-mono text-emerald-600 dark:text-emerald-400 tabular-nums">
                          {priorityTotals.convPct}%
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              )}
            </div>
          </ChartCard>
        </div>
      </div>

      {/* ROW 3: Batch / Campaign Wise & Hourly Activity Breakdown */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4 items-stretch">
        <ChartCard
          title="Batch / Campaign Wise Performance"
          description="Lead volume, completion rate & conversions per uploaded batch"
          dateRangeLabel={dateRangeLabel}
          isLoading={isLoading}
        >
          {byBatch.length === 0 ? (
            <div className="h-[240px] flex items-center justify-center text-xs text-muted-foreground">
              No batch records found
            </div>
          ) : (
            <div className="space-y-3">
              <div className="h-[210px] w-full">
                <ModernBarChart
                  horizontal
                  categories={byBatch.slice(0, 8).map((b) => b.name)}
                  series={[
                    { name: 'Total Leads', data: byBatch.slice(0, 8).map((b) => b.total), color: '#5d66f7' },
                    { name: 'Leads Worked', data: byBatch.slice(0, 8).map((b) => b.worked), color: '#14b8a6' },
                  ]}
                  showDataLabels={false}
                  showLegend
                  height={210}
                />
              </div>

              <div className="overflow-x-auto max-h-[215px] overflow-y-auto rounded-lg border border-border/60">
                <table className="w-full text-xs text-left border-collapse">
                  <thead className="sticky top-0 bg-slate-100 dark:bg-slate-800 border-b border-border/80 text-[11px] uppercase tracking-wider text-muted-foreground z-10 whitespace-nowrap">
                    <tr>
                      <th className="py-2 px-2.5 font-semibold">Batch / Campaign</th>
                      <th className="py-2 px-2 text-right font-semibold">Leads</th>
                      <th className="py-2 px-2 text-right font-semibold">Share %</th>
                      <th className="py-2 px-2 text-right font-semibold">Worked</th>
                      <th className="py-2 px-2 text-right font-semibold">Warm</th>
                      <th className="py-2 px-2 text-right font-semibold">Conv.</th>
                      <th className="py-2 px-2.5 text-center font-semibold">Conv %</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/50 bg-card">
                    {byBatch.map((b) => (
                      <tr key={b.name} className="hover:bg-muted/30">
                        <td className="py-1.5 px-2.5">
                          <div className="flex items-center gap-1.5">
                            <FolderKanban className="h-3.5 w-3.5 text-indigo-500 shrink-0" />
                            <span className="font-medium text-foreground truncate max-w-[175px]" title={b.name}>
                              {b.name}
                            </span>
                          </div>
                        </td>
                        <td className="py-1.5 px-2 text-right font-mono font-semibold text-foreground tabular-nums">
                          {b.total.toLocaleString('en-IN')}
                        </td>
                        <td className="py-1.5 px-2 text-right font-mono text-muted-foreground tabular-nums">
                          {b.sharePct}%
                        </td>
                        <td className="py-1.5 px-2 text-right font-mono text-indigo-600 dark:text-indigo-400 tabular-nums">
                          {b.worked.toLocaleString('en-IN')} ({b.workedPct}%)
                        </td>
                        <td className="py-1.5 px-2 text-right font-mono text-teal-600 dark:text-teal-400 tabular-nums">
                          {b.interested.toLocaleString('en-IN')}
                        </td>
                        <td className="py-1.5 px-2 text-right font-mono font-semibold text-emerald-600 dark:text-emerald-400 tabular-nums">
                          {b.converted.toLocaleString('en-IN')}
                        </td>
                        <td className="py-1.5 px-2.5 text-center">
                          <MetricRateText value={b.convPct} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot className="sticky bottom-0 bg-slate-100 dark:bg-slate-800 border-t-2 border-border font-bold text-foreground">
                    <tr>
                      <td className="py-2 px-2.5">Total ({byBatch.length} batches)</td>
                      <td className="py-2 px-2 text-right font-mono tabular-nums">
                        {batchTotals.total.toLocaleString('en-IN')}
                      </td>
                      <td className="py-2 px-2 text-right font-mono tabular-nums">
                        {batchTotals.total > 0 ? '100%' : '0%'}
                      </td>
                      <td className="py-2 px-2 text-right font-mono text-indigo-600 dark:text-indigo-400 tabular-nums">
                        {batchTotals.worked.toLocaleString('en-IN')} ({batchTotals.workedPct}%)
                      </td>
                      <td className="py-2 px-2 text-right font-mono text-teal-600 dark:text-teal-400 tabular-nums">
                        {batchTotals.interested.toLocaleString('en-IN')}
                      </td>
                      <td className="py-2 px-2 text-right font-mono text-emerald-600 dark:text-emerald-400 tabular-nums">
                        {batchTotals.converted.toLocaleString('en-IN')}
                      </td>
                      <td className="py-2 px-2.5 text-center font-mono text-emerald-600 dark:text-emerald-400 tabular-nums">
                        {batchTotals.convPct}%
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>
          )}
        </ChartCard>

        <ChartCard
          title="Hourly Activity Breakdown (IST)"
          description="Peak hours of lead activity, worked progress & conversions (IST)"
          dateRangeLabel={dateRangeLabel}
          isLoading={isLoading}
        >
          {byHour.length === 0 ? (
            <div className="h-[240px] flex items-center justify-center text-xs text-muted-foreground">
              No hourly activity data available
            </div>
          ) : (
            <div className="space-y-3">
              <div className="h-[210px] w-full">
                <ModernAreaChart
                  categories={byHour.map((h) => h.hourSlot)}
                  series={[
                    { name: 'Total Leads', data: byHour.map((h) => h.total), color: '#5d66f7' },
                    { name: 'Leads Worked', data: byHour.map((h) => h.worked), color: '#0ea5e9' },
                  ]}
                  xLabelFontSize="9.5px"
                  height={210}
                />
              </div>

              <div className="overflow-x-auto max-h-[215px] overflow-y-auto rounded-lg border border-border/60">
                <table className="w-full text-xs text-left border-collapse">
                  <thead className="sticky top-0 bg-slate-100 dark:bg-slate-800 border-b border-border/80 text-[11px] uppercase tracking-wider text-muted-foreground z-10 whitespace-nowrap">
                    <tr>
                      <th className="py-2 px-2.5 font-semibold">Hour Window (IST)</th>
                      <th className="py-2 px-2 text-right font-semibold">Leads</th>
                      <th className="py-2 px-2 text-right font-semibold">Share %</th>
                      <th className="py-2 px-2 text-right font-semibold">Worked</th>
                      <th className="py-2 px-2 text-right font-semibold">Warm</th>
                      <th className="py-2 px-2.5 text-center font-semibold">Conv %</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/50 bg-card">
                    {byHour.map((slot) => (
                      <tr key={slot.hourSlot} className="hover:bg-muted/30">
                        <td className="py-1.5 px-2.5 font-medium text-foreground">
                          <span className="inline-flex items-center gap-1.5">
                            <Clock className="h-3.5 w-3.5 text-indigo-500 shrink-0" />
                            {slot.hourSlot}
                          </span>
                        </td>
                        <td className="py-1.5 px-2 text-right font-mono font-semibold text-foreground tabular-nums">
                          {slot.total.toLocaleString('en-IN')}
                        </td>
                        <td className="py-1.5 px-2 text-right font-mono text-muted-foreground tabular-nums">
                          {slot.sharePct}%
                        </td>
                        <td className="py-1.5 px-2 text-right font-mono text-indigo-600 dark:text-indigo-400 tabular-nums">
                          {slot.worked.toLocaleString('en-IN')}
                        </td>
                        <td className="py-1.5 px-2 text-right font-mono text-teal-600 dark:text-teal-400 tabular-nums">
                          {slot.interested.toLocaleString('en-IN')}
                        </td>
                        <td className="py-1.5 px-2.5 text-center">
                          <MetricRateText value={slot.convPct} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot className="sticky bottom-0 bg-slate-100 dark:bg-slate-800 border-t-2 border-border font-bold text-foreground">
                    <tr>
                      <td className="py-2 px-2.5">Total ({byHour.length} slots)</td>
                      <td className="py-2 px-2 text-right font-mono tabular-nums">
                        {hourTotals.total.toLocaleString('en-IN')}
                      </td>
                      <td className="py-2 px-2 text-right font-mono tabular-nums">
                        {hourTotals.total > 0 ? '100%' : '0%'}
                      </td>
                      <td className="py-2 px-2 text-right font-mono text-indigo-600 dark:text-indigo-400 tabular-nums">
                        {hourTotals.worked.toLocaleString('en-IN')}
                      </td>
                      <td className="py-2 px-2 text-right font-mono text-teal-600 dark:text-teal-400 tabular-nums">
                        {hourTotals.interested.toLocaleString('en-IN')}
                      </td>
                      <td className="py-2 px-2.5 text-center font-mono text-emerald-600 dark:text-emerald-400 tabular-nums">
                        {hourTotals.convPct}%
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>
          )}
        </ChartCard>
      </div>

      {/* ROW 4 (SIDE BY SIDE): Source Wise Distribution & Follow-Up Task Scheduling Status */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4 items-stretch">
        <ChartCard
          title="Source Wise Distribution"
          description="Acquisition channel share, execution progress & conversion rate"
          dateRangeLabel={dateRangeLabel}
          isLoading={isLoading}
        >
          {bySource.length === 0 ? (
            <div className="h-[220px] flex items-center justify-center text-xs text-muted-foreground">
              No source data available
            </div>
          ) : (
            <div className="space-y-3">
              <div className="h-[195px] w-full">
                <ModernDonutChart
                  labels={bySource.map((s) => s.name)}
                  series={bySource.map((s) => s.total)}
                  colors={bySource.map((s) => s.color)}
                  centerValue={bySource.length}
                  centerLabel="SOURCES"
                  height={195}
                />
              </div>

              <div className="overflow-x-auto max-h-[215px] overflow-y-auto rounded-lg border border-border/60">
                <table className="w-full text-xs text-left border-collapse">
                  <thead className="sticky top-0 bg-slate-100 dark:bg-slate-800 border-b border-border/80 text-[11px] uppercase tracking-wider text-muted-foreground z-10 whitespace-nowrap">
                    <tr>
                      <th className="py-2 px-2.5 font-semibold">Source</th>
                      <th className="py-2 px-2 text-right font-semibold">Leads</th>
                      <th className="py-2 px-2 font-semibold w-[110px]">Share %</th>
                      <th className="py-2 px-2 text-right font-semibold">Worked</th>
                      <th className="py-2 px-2 text-right font-semibold">Conv.</th>
                      <th className="py-2 px-2.5 text-center font-semibold">Conv %</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/50 bg-card">
                    {bySource.map((row) => (
                      <tr key={row.name} className="hover:bg-muted/30">
                        <td className="py-1.5 px-2.5">
                          <div className="flex items-center gap-2">
                            <span className="h-2.5 w-2.5 rounded-full shrink-0" style={{ backgroundColor: row.color }} />
                            <Globe className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                            <span className="font-medium text-foreground">{row.name}</span>
                          </div>
                        </td>
                        <td className="py-1.5 px-2 text-right font-mono font-semibold text-foreground tabular-nums">
                          {row.total.toLocaleString('en-IN')}
                        </td>
                        <td className="py-1.5 px-2">
                          <div className="flex items-center gap-1.5">
                            <div className="h-1.5 flex-1 rounded-full bg-muted overflow-hidden min-w-[44px]">
                              <div
                                className="h-full rounded-full"
                                style={{ width: `${Math.min(100, row.sharePct)}%`, backgroundColor: row.color }}
                              />
                            </div>
                            <span className="font-mono text-[11px] font-semibold text-foreground tabular-nums w-9 text-right">
                              {row.sharePct}%
                            </span>
                          </div>
                        </td>
                        <td className="py-1.5 px-2 text-right font-mono text-indigo-600 dark:text-indigo-400 tabular-nums">
                          {row.worked.toLocaleString('en-IN')}
                        </td>
                        <td className="py-1.5 px-2 text-right font-mono font-semibold text-emerald-600 dark:text-emerald-400 tabular-nums">
                          {row.converted.toLocaleString('en-IN')}
                        </td>
                        <td className="py-1.5 px-2.5 text-center">
                          <MetricRateText value={row.convPct} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot className="sticky bottom-0 bg-slate-100 dark:bg-slate-800 border-t-2 border-border font-bold text-foreground">
                    <tr>
                      <td className="py-2 px-2.5">Total ({bySource.length} sources)</td>
                      <td className="py-2 px-2 text-right font-mono tabular-nums">
                        {sourceTotals.total.toLocaleString('en-IN')}
                      </td>
                      <td className="py-2 px-2 text-right font-mono tabular-nums">
                        {sourceTotals.total > 0 ? '100%' : '0%'}
                      </td>
                      <td className="py-2 px-2 text-right font-mono text-indigo-600 dark:text-indigo-400 tabular-nums">
                        {sourceTotals.worked.toLocaleString('en-IN')}
                      </td>
                      <td className="py-2 px-2 text-right font-mono text-emerald-600 dark:text-emerald-400 tabular-nums">
                        {sourceTotals.converted.toLocaleString('en-IN')}
                      </td>
                      <td className="py-2 px-2.5 text-center font-mono text-emerald-600 dark:text-emerald-400 tabular-nums">
                        {sourceTotals.convPct}%
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>
          )}
        </ChartCard>

        <ChartCard
          title="Follow-Up & Callback Scheduling Status"
          description="Leads grouped by latest scheduled follow-up task status & conversion yield"
          dateRangeLabel={dateRangeLabel}
          isLoading={isLoading}
        >
          {byFollowUpStatus.length === 0 ? (
            <div className="h-[220px] flex items-center justify-center text-xs text-muted-foreground">
              No follow-up scheduling data available
            </div>
          ) : (
            <div className="space-y-3">
              <div className="h-[195px] w-full">
                <ModernDonutChart
                  labels={byFollowUpStatus.map((f) => f.name)}
                  series={byFollowUpStatus.map((f) => f.total)}
                  colors={byFollowUpStatus.map((f) => f.color)}
                  centerValue={totalLeads.toLocaleString('en-IN')}
                  centerLabel="FOLLOW-UPS"
                  height={195}
                />
              </div>

              <div className="overflow-x-auto max-h-[215px] overflow-y-auto rounded-lg border border-border/60">
                <table className="w-full text-xs text-left border-collapse">
                  <thead className="sticky top-0 bg-slate-100 dark:bg-slate-800 border-b border-border/80 text-[11px] uppercase tracking-wider text-muted-foreground z-10 whitespace-nowrap">
                    <tr>
                      <th className="py-2 px-2.5 font-semibold">Follow-Up State</th>
                      <th className="py-2 px-2 text-right font-semibold">Leads</th>
                      <th className="py-2 px-2 font-semibold w-[110px]">Share %</th>
                      <th className="py-2 px-2 text-right font-semibold">Worked</th>
                      <th className="py-2 px-2 text-right font-semibold">Conv.</th>
                      <th className="py-2 px-2.5 text-center font-semibold">Conv %</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/50 bg-card">
                    {byFollowUpStatus.map((row) => (
                      <tr key={row.name} className="hover:bg-muted/30">
                        <td className="py-1.5 px-2.5">
                          <div className="flex items-center gap-2">
                            <span className="h-2.5 w-2.5 rounded-full shrink-0" style={{ backgroundColor: row.color }} />
                            <BellRing className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                            <span className="font-medium text-foreground">{row.name}</span>
                          </div>
                        </td>
                        <td className="py-1.5 px-2 text-right font-mono font-semibold text-foreground tabular-nums">
                          {row.total.toLocaleString('en-IN')}
                        </td>
                        <td className="py-1.5 px-2">
                          <div className="flex items-center gap-1.5">
                            <div className="h-1.5 flex-1 rounded-full bg-muted overflow-hidden min-w-[44px]">
                              <div
                                className="h-full rounded-full"
                                style={{ width: `${Math.min(100, row.sharePct)}%`, backgroundColor: row.color }}
                              />
                            </div>
                            <span className="font-mono text-[11px] font-semibold text-foreground tabular-nums w-9 text-right">
                              {row.sharePct}%
                            </span>
                          </div>
                        </td>
                        <td className="py-1.5 px-2 text-right font-mono text-indigo-600 dark:text-indigo-400 tabular-nums">
                          {row.worked.toLocaleString('en-IN')}
                        </td>
                        <td className="py-1.5 px-2 text-right font-mono font-semibold text-emerald-600 dark:text-emerald-400 tabular-nums">
                          {row.converted.toLocaleString('en-IN')}
                        </td>
                        <td className="py-1.5 px-2.5 text-center">
                          <MetricRateText value={row.convPct} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot className="sticky bottom-0 bg-slate-100 dark:bg-slate-800 border-t-2 border-border font-bold text-foreground">
                    <tr>
                      <td className="py-2 px-2.5">Total</td>
                      <td className="py-2 px-2 text-right font-mono tabular-nums">
                        {followUpTotals.total.toLocaleString('en-IN')}
                      </td>
                      <td className="py-2 px-2 text-right font-mono tabular-nums">
                        {followUpTotals.total > 0 ? '100%' : '0%'}
                      </td>
                      <td className="py-2 px-2 text-right font-mono text-indigo-600 dark:text-indigo-400 tabular-nums">
                        {followUpTotals.worked.toLocaleString('en-IN')}
                      </td>
                      <td className="py-2 px-2 text-right font-mono text-emerald-600 dark:text-emerald-400 tabular-nums">
                        {followUpTotals.converted.toLocaleString('en-IN')}
                      </td>
                      <td className="py-2 px-2.5 text-center font-mono text-emerald-600 dark:text-emerald-400 tabular-nums">
                        {followUpTotals.convPct}%
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>
          )}
        </ChartCard>
      </div>

      {/* ROW 5: Pipeline Stage Funnel & Lead Freshness / Ageing */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4 items-stretch">
        <ChartCard
          title="Pipeline Stage Funnel"
          description="Lead progression across sales pipeline stages & conversion ratio"
          dateRangeLabel={dateRangeLabel}
          isLoading={isLoading}
        >
          {byPipelineStage.length === 0 ? (
            <div className="h-[220px] flex items-center justify-center text-xs text-muted-foreground">
              No pipeline stage data available
            </div>
          ) : (
            <div className="space-y-3">
              <div className="h-[195px] w-full">
                <ModernBarChart
                  categories={byPipelineStage.map((p) => p.name)}
                  series={[{ name: 'Leads', data: byPipelineStage.map((p) => p.total) }]}
                  intensityShading
                  intensityRgb={[14, 165, 233]}
                  showLegend={false}
                  height={195}
                />
              </div>

              <div className="overflow-x-auto max-h-[200px] overflow-y-auto rounded-lg border border-border/60">
                <table className="w-full text-xs text-left border-collapse">
                  <thead className="sticky top-0 bg-slate-100 dark:bg-slate-800 border-b border-border/80 text-[11px] uppercase tracking-wider text-muted-foreground z-10 whitespace-nowrap">
                    <tr>
                      <th className="py-2 px-2.5 font-semibold">Pipeline Stage</th>
                      <th className="py-2 px-2 text-right font-semibold">Leads</th>
                      <th className="py-2 px-2 text-right font-semibold">Share %</th>
                      <th className="py-2 px-2 text-right font-semibold">Worked</th>
                      <th className="py-2 px-2 text-right font-semibold">Conv.</th>
                      <th className="py-2 px-2.5 text-center font-semibold">Conv %</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/50 bg-card">
                    {byPipelineStage.map((row) => (
                      <tr key={row.name} className="hover:bg-muted/30">
                        <td className="py-1.5 px-2.5 font-medium text-foreground">
                          <span className="inline-flex items-center gap-1.5">
                            <Layers className="h-3.5 w-3.5 text-sky-500 shrink-0" />
                            {row.name}
                          </span>
                        </td>
                        <td className="py-1.5 px-2 text-right font-mono font-semibold text-foreground tabular-nums">
                          {row.total.toLocaleString('en-IN')}
                        </td>
                        <td className="py-1.5 px-2 text-right font-mono text-muted-foreground tabular-nums">
                          {row.sharePct}%
                        </td>
                        <td className="py-1.5 px-2 text-right font-mono text-indigo-600 dark:text-indigo-400 tabular-nums">
                          {row.worked.toLocaleString('en-IN')} ({row.workedPct}%)
                        </td>
                        <td className="py-1.5 px-2 text-right font-mono font-semibold text-emerald-600 dark:text-emerald-400 tabular-nums">
                          {row.converted.toLocaleString('en-IN')}
                        </td>
                        <td className="py-1.5 px-2.5 text-center">
                          <MetricRateText value={row.convPct} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot className="sticky bottom-0 bg-slate-100 dark:bg-slate-800 border-t-2 border-border font-bold text-foreground">
                    <tr>
                      <td className="py-2 px-2.5">Total ({byPipelineStage.length} stages)</td>
                      <td className="py-2 px-2 text-right font-mono tabular-nums">
                        {pipelineTotals.total.toLocaleString('en-IN')}
                      </td>
                      <td className="py-2 px-2 text-right font-mono tabular-nums">
                        {pipelineTotals.total > 0 ? '100%' : '0%'}
                      </td>
                      <td className="py-2 px-2 text-right font-mono text-indigo-600 dark:text-indigo-400 tabular-nums">
                        {pipelineTotals.worked.toLocaleString('en-IN')} ({pipelineTotals.workedPct}%)
                      </td>
                      <td className="py-2 px-2 text-right font-mono text-emerald-600 dark:text-emerald-400 tabular-nums">
                        {pipelineTotals.converted.toLocaleString('en-IN')}
                      </td>
                      <td className="py-2 px-2.5 text-center font-mono text-emerald-600 dark:text-emerald-400 tabular-nums">
                        {pipelineTotals.convPct}%
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>
          )}
        </ChartCard>

        <ChartCard
          title="Lead Age & Freshness Breakdown"
          description="Ageing buckets since lead creation vs execution & conversion speed"
          dateRangeLabel={dateRangeLabel}
          isLoading={isLoading}
        >
          {byAgeing.length === 0 ? (
            <div className="h-[220px] flex items-center justify-center text-xs text-muted-foreground">
              No lead ageing data available
            </div>
          ) : (
            <div className="space-y-3">
              <div className="h-[195px] w-full">
                <ModernBarChart
                  categories={byAgeing.map((a) => a.name)}
                  series={[{ name: 'Leads', data: byAgeing.map((a) => a.total) }]}
                  intensityShading
                  intensityRgb={[93, 102, 247]}
                  showLegend={false}
                  height={195}
                />
              </div>

              <div className="overflow-x-auto max-h-[200px] overflow-y-auto rounded-lg border border-border/60">
                <table className="w-full text-xs text-left border-collapse">
                  <thead className="sticky top-0 bg-slate-100 dark:bg-slate-800 border-b border-border/80 text-[11px] uppercase tracking-wider text-muted-foreground z-10 whitespace-nowrap">
                    <tr>
                      <th className="py-2 px-2.5 font-semibold">Lead Age Bucket</th>
                      <th className="py-2 px-2 text-right font-semibold">Leads</th>
                      <th className="py-2 px-2 text-right font-semibold">Share %</th>
                      <th className="py-2 px-2 text-right font-semibold">Worked</th>
                      <th className="py-2 px-2 text-right font-semibold">Conv.</th>
                      <th className="py-2 px-2.5 text-center font-semibold">Conv %</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/50 bg-card">
                    {byAgeing.map((row) => (
                      <tr key={row.name} className="hover:bg-muted/30">
                        <td className="py-1.5 px-2.5 font-medium text-foreground">
                          <span className="inline-flex items-center gap-1.5">
                            <Hourglass className="h-3.5 w-3.5 text-indigo-500 shrink-0" />
                            {row.name}
                          </span>
                        </td>
                        <td className="py-1.5 px-2 text-right font-mono font-semibold text-foreground tabular-nums">
                          {row.total.toLocaleString('en-IN')}
                        </td>
                        <td className="py-1.5 px-2 text-right font-mono text-muted-foreground tabular-nums">
                          {row.sharePct}%
                        </td>
                        <td className="py-1.5 px-2 text-right font-mono text-indigo-600 dark:text-indigo-400 tabular-nums">
                          {row.worked.toLocaleString('en-IN')} ({row.workedPct}%)
                        </td>
                        <td className="py-1.5 px-2 text-right font-mono font-semibold text-emerald-600 dark:text-emerald-400 tabular-nums">
                          {row.converted.toLocaleString('en-IN')}
                        </td>
                        <td className="py-1.5 px-2.5 text-center">
                          <MetricRateText value={row.convPct} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot className="sticky bottom-0 bg-slate-100 dark:bg-slate-800 border-t-2 border-border font-bold text-foreground">
                    <tr>
                      <td className="py-2 px-2.5">Total</td>
                      <td className="py-2 px-2 text-right font-mono tabular-nums">
                        {ageingTotals.total.toLocaleString('en-IN')}
                      </td>
                      <td className="py-2 px-2 text-right font-mono tabular-nums">
                        {ageingTotals.total > 0 ? '100%' : '0%'}
                      </td>
                      <td className="py-2 px-2 text-right font-mono text-indigo-600 dark:text-indigo-400 tabular-nums">
                        {ageingTotals.worked.toLocaleString('en-IN')} ({ageingTotals.workedPct}%)
                      </td>
                      <td className="py-2 px-2 text-right font-mono text-emerald-600 dark:text-emerald-400 tabular-nums">
                        {ageingTotals.converted.toLocaleString('en-IN')}
                      </td>
                      <td className="py-2 px-2.5 text-center font-mono text-emerald-600 dark:text-emerald-400 tabular-nums">
                        {ageingTotals.convPct}%
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>
          )}
        </ChartCard>
      </div>

      {/* ROW 6: Day-of-Week Activity Pattern (IST) */}
      <ChartCard
        title="Day-of-Week Activity Pattern (IST)"
        description="Weekly engagement rhythm across days of the week"
        dateRangeLabel={dateRangeLabel}
        isLoading={isLoading}
      >
        {byWeekday.length === 0 ? (
          <div className="h-[220px] flex items-center justify-center text-xs text-muted-foreground">
            No weekday activity data available
          </div>
        ) : (
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
            <div className="xl:col-span-7 h-[215px]">
              <ModernAreaChart
                categories={byWeekday.map((w) => w.name)}
                series={[
                  { name: 'Total Leads', data: byWeekday.map((w) => w.total), color: '#5d66f7' },
                  { name: 'Worked Leads', data: byWeekday.map((w) => w.worked), color: '#0ea5e9' },
                ]}
                height={215}
              />
            </div>

            <div className="xl:col-span-5 overflow-x-auto max-h-[215px] overflow-y-auto rounded-lg border border-border/60">
              <table className="w-full text-xs text-left border-collapse">
                <thead className="sticky top-0 bg-slate-100 dark:bg-slate-800 border-b border-border/80 text-[11px] uppercase tracking-wider text-muted-foreground z-10">
                  <tr>
                    <th className="py-2 px-2.5 font-semibold">Weekday</th>
                    <th className="py-2 px-2 text-right font-semibold">Leads</th>
                    <th className="py-2 px-2 text-right font-semibold">Share %</th>
                    <th className="py-2 px-2 text-right font-semibold">Worked</th>
                    <th className="py-2 px-2 text-right font-semibold">Conv.</th>
                    <th className="py-2 px-2.5 text-center font-semibold">Conv %</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/50 bg-card">
                  {byWeekday.map((row) => (
                    <tr key={row.name} className="hover:bg-muted/30">
                      <td className="py-1.5 px-2.5 font-medium text-foreground">{row.name}</td>
                      <td className="py-1.5 px-2 text-right font-mono font-semibold text-foreground tabular-nums">
                        {row.total.toLocaleString('en-IN')}
                      </td>
                      <td className="py-1.5 px-2 text-right font-mono text-muted-foreground tabular-nums">
                        {row.sharePct}%
                      </td>
                      <td className="py-1.5 px-2 text-right font-mono text-indigo-600 dark:text-indigo-400 tabular-nums">
                        {row.worked.toLocaleString('en-IN')} ({row.workedPct}%)
                      </td>
                      <td className="py-1.5 px-2 text-right font-mono font-semibold text-emerald-600 dark:text-emerald-400 tabular-nums">
                        {row.converted.toLocaleString('en-IN')}
                      </td>
                      <td className="py-1.5 px-2.5 text-center">
                        <MetricRateText value={row.convPct} />
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot className="sticky bottom-0 bg-slate-100 dark:bg-slate-800 border-t-2 border-border font-bold text-foreground">
                  <tr>
                    <td className="py-2 px-2.5">Total ({byWeekday.length}d)</td>
                    <td className="py-2 px-2 text-right font-mono tabular-nums">
                      {weekdayTotals.total.toLocaleString('en-IN')}
                    </td>
                    <td className="py-2 px-2 text-right font-mono tabular-nums">
                      {weekdayTotals.total > 0 ? '100%' : '0%'}
                    </td>
                    <td className="py-2 px-2 text-right font-mono text-indigo-600 dark:text-indigo-400 tabular-nums">
                      {weekdayTotals.worked.toLocaleString('en-IN')} ({weekdayTotals.workedPct}%)
                    </td>
                    <td className="py-2 px-2 text-right font-mono text-emerald-600 dark:text-emerald-400 tabular-nums">
                      {weekdayTotals.converted.toLocaleString('en-IN')}
                    </td>
                    <td className="py-2 px-2.5 text-center font-mono text-emerald-600 dark:text-emerald-400 tabular-nums">
                      {weekdayTotals.convPct}%
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>
        )}
      </ChartCard>
    </div>
  );
}
