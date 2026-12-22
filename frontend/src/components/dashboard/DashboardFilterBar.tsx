"use client";

import React from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Calendar, Filter, RefreshCw, RotateCcw, Users } from 'lucide-react';
import { cn } from '@/lib/utils';

export type DatePresetValue =
  | 'all'
  | 'today'
  | 'yesterday'
  | 'this_week'
  | 'last_7'
  | 'last_30'
  | 'this_month'
  | 'last_month'
  | 'last_90'
  | 'custom';

export interface DashboardAgentOption {
  id: string;
  first_name?: string;
  last_name?: string;
  fullName?: string;
}

interface DashboardFilterBarProps {
  preset: DatePresetValue;
  onPresetChange: (preset: DatePresetValue, dateFrom: string, dateTo: string) => void;
  dateFrom: string;
  dateTo: string;
  onDateFromChange: (val: string) => void;
  onDateToChange: (val: string) => void;
  showAgentFilter?: boolean;
  agents?: DashboardAgentOption[];
  selectedAgent?: string;
  onAgentChange?: (val: string) => void;
  agentLabel?: string;
  leadingSlot?: React.ReactNode;
  extraFilters?: React.ReactNode;
  activeFilterCount?: number;
  onReset: () => void;
  onRefresh: () => void;
  isLoading?: boolean;
  className?: string;
}

export function computeIstPresetDates(preset: DatePresetValue): { dateFrom: string; dateTo: string } {
  if (preset === 'all' || preset === 'custom') {
    return { dateFrom: '', dateTo: '' };
  }
  const nowIst = new Date(Date.now() + 5.5 * 3600 * 1000);
  const fmt = (d: Date) => d.toISOString().slice(0, 10);
  const today = fmt(nowIst);

  if (preset === 'today') {
    return { dateFrom: today, dateTo: today };
  }
  if (preset === 'yesterday') {
    const y = fmt(new Date(nowIst.getTime() - 86400000));
    return { dateFrom: y, dateTo: y };
  }
  if (preset === 'this_week') {
    const day = nowIst.getUTCDay(); // 0=Sun..6=Sat
    const diffToMon = day === 0 ? 6 : day - 1;
    const mon = fmt(new Date(nowIst.getTime() - diffToMon * 86400000));
    return { dateFrom: mon, dateTo: today };
  }
  if (preset === 'last_7') {
    const start = fmt(new Date(nowIst.getTime() - 6 * 86400000));
    return { dateFrom: start, dateTo: today };
  }
  if (preset === 'last_30') {
    const start = fmt(new Date(nowIst.getTime() - 29 * 86400000));
    return { dateFrom: start, dateTo: today };
  }
  if (preset === 'this_month') {
    const monthStart = `${today.slice(0, 8)}01`;
    return { dateFrom: monthStart, dateTo: today };
  }
  if (preset === 'last_month') {
    const y = nowIst.getUTCFullYear();
    const m = nowIst.getUTCMonth();
    const prevEnd = new Date(Date.UTC(y, m, 0));
    const prevStart = new Date(Date.UTC(prevEnd.getUTCFullYear(), prevEnd.getUTCMonth(), 1));
    return { dateFrom: fmt(prevStart), dateTo: fmt(prevEnd) };
  }
  if (preset === 'last_90') {
    const start = fmt(new Date(nowIst.getTime() - 89 * 86400000));
    return { dateFrom: start, dateTo: today };
  }
  return { dateFrom: '', dateTo: '' };
}

export function buildDateQueryParams(
  preset: DatePresetValue,
  dateFrom: string,
  dateTo: string
): Record<string, string> {
  if (preset === 'all' && !dateFrom && !dateTo) {
    return { allTime: 'true' };
  }
  const out: Record<string, string> = {};
  if (dateFrom) out.dateFrom = dateFrom;
  if (dateTo) out.dateTo = dateTo;
  if (!out.dateFrom && !out.dateTo) out.allTime = 'true';
  return out;
}

export function formatPresetRangeLabel(
  preset: DatePresetValue,
  dateFrom: string,
  dateTo: string
): string {
  const labels: Record<DatePresetValue, string> = {
    all: 'All Time',
    today: 'Today',
    yesterday: 'Yesterday',
    this_week: 'This Week',
    last_7: 'Last 7 Days',
    last_30: 'Last 30 Days',
    this_month: 'This Month',
    last_month: 'Last Month',
    last_90: 'Last 90 Days',
    custom: 'Custom Range',
  };
  if (preset !== 'custom') return labels[preset];
  if (dateFrom && dateTo) return `${dateFrom} to ${dateTo}`;
  if (dateFrom) return `From ${dateFrom}`;
  if (dateTo) return `Until ${dateTo}`;
  return 'Custom Range';
}

const istShortFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Kolkata',
  day: '2-digit',
  month: '2-digit',
  year: '2-digit',
});

export function formatShortIstDate(val?: string | Date | null): string {
  if (!val) return '';
  const raw = typeof val === 'string' ? val.trim() : val;
  const d =
    typeof raw === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw)
      ? new Date(`${raw}T00:00:00.000+05:30`)
      : new Date(raw);
  if (Number.isNaN(d.getTime())) return '';
  return istShortFormatter.format(d);
}

export function formatCardDateRange(
  range?: { minDate?: string | Date | null; maxDate?: string | Date | null } | null,
  filterFrom?: string,
  filterTo?: string
): string {
  const minStr = formatShortIstDate(range?.minDate);
  const maxStr = formatShortIstDate(range?.maxDate);
  if (minStr && maxStr) {
    return `${minStr} - ${maxStr}`;
  }
  const fFrom = formatShortIstDate(filterFrom);
  const fTo = formatShortIstDate(filterTo);
  if (fFrom || fTo) {
    return `${fFrom || fTo} - ${fTo || fFrom}`;
  }
  return 'All Time (No data)';
}

export function DashboardFilterBar({
  preset,
  onPresetChange,
  dateFrom,
  dateTo,
  onDateFromChange,
  onDateToChange,
  showAgentFilter = false,
  agents = [],
  selectedAgent = 'all',
  onAgentChange,
  agentLabel = 'All Executives',
  leadingSlot,
  extraFilters,
  activeFilterCount = 0,
  onReset,
  onRefresh,
  isLoading = false,
  className,
}: DashboardFilterBarProps) {
  const handlePresetSelect = (nextPreset: DatePresetValue) => {
    if (nextPreset === 'custom') {
      const fallback = computeIstPresetDates('last_30');
      onPresetChange('custom', dateFrom || fallback.dateFrom, dateTo || fallback.dateTo);
      return;
    }
    const { dateFrom: df, dateTo: dt } = computeIstPresetDates(nextPreset);
    onPresetChange(nextPreset, df, dt);
  };

  return (
    <div
      className={cn(
        'rounded-xl border border-slate-200/80 dark:border-slate-800 bg-card p-3.5 shadow-xs space-y-2.5',
        className
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-border/60">
        <div className="flex items-center gap-2 text-xs font-semibold text-foreground">
          <Filter className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
          <span>Dashboard Filters</span>
          <span className="text-[11px] font-medium text-muted-foreground">
            ({formatPresetRangeLabel(preset, dateFrom, dateTo)})
          </span>
          {activeFilterCount > 0 && (
            <span className="inline-flex items-center px-1.5 py-0.5 rounded-md text-[10px] font-semibold border border-indigo-200 dark:border-indigo-800 text-indigo-700 dark:text-indigo-300">
              {activeFilterCount} active
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          {activeFilterCount > 0 && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={onReset}
              className="h-7 px-2.5 text-[11px] text-muted-foreground hover:text-foreground gap-1"
            >
              <RotateCcw className="h-3 w-3" /> Reset
            </Button>
          )}
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onRefresh}
            disabled={isLoading}
            className="h-7 px-2.5 text-[11px] gap-1"
          >
            <RefreshCw className={cn('h-3 w-3', isLoading && 'animate-spin')} />
            Refresh
          </Button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {leadingSlot}

        {/* Date Period Preset */}
        <Select value={preset} onValueChange={(v) => handlePresetSelect(v as DatePresetValue)}>
          <SelectTrigger className="h-8 w-[142px] text-xs bg-background">
            <Calendar className="h-3.5 w-3.5 mr-1.5 text-muted-foreground shrink-0" />
            <SelectValue placeholder="Period" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Time</SelectItem>
            <SelectItem value="today">Today</SelectItem>
            <SelectItem value="yesterday">Yesterday</SelectItem>
            <SelectItem value="this_week">This Week</SelectItem>
            <SelectItem value="last_7">Last 7 Days</SelectItem>
            <SelectItem value="last_30">Last 30 Days</SelectItem>
            <SelectItem value="this_month">This Month</SelectItem>
            <SelectItem value="last_month">Last Month</SelectItem>
            <SelectItem value="last_90">Last 90 Days</SelectItem>
            <SelectItem value="custom">Custom Range</SelectItem>
          </SelectContent>
        </Select>

        {/* From & To Date Pickers */}
        <div className="flex items-center gap-1.5">
          <Input
            type="date"
            aria-label="From Date"
            value={dateFrom}
            onChange={(e) => {
              onDateFromChange(e.target.value);
              if (preset !== 'custom') {
                onPresetChange('custom', e.target.value, dateTo);
              }
            }}
            className="h-8 w-[132px] text-xs bg-background"
          />
          <span className="text-[11px] text-muted-foreground">to</span>
          <Input
            type="date"
            aria-label="To Date"
            value={dateTo}
            onChange={(e) => {
              onDateToChange(e.target.value);
              if (preset !== 'custom') {
                onPresetChange('custom', dateFrom, e.target.value);
              }
            }}
            className="h-8 w-[132px] text-xs bg-background"
          />
        </div>

        {/* Executive / Agent Filter */}
        {showAgentFilter && onAgentChange && (
          <Select value={selectedAgent} onValueChange={onAgentChange}>
            <SelectTrigger className="h-8 w-[160px] text-xs bg-background">
              <Users className="h-3.5 w-3.5 mr-1.5 text-muted-foreground shrink-0" />
              <SelectValue placeholder={agentLabel} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{agentLabel}</SelectItem>
              {agents.map((a) => {
                const label =
                  a.fullName ||
                  `${a.first_name || ''} ${a.last_name || ''}`.trim() ||
                  'Agent';
                return (
                  <SelectItem key={a.id} value={a.id}>
                    {label}
                  </SelectItem>
                );
              })}
            </SelectContent>
          </Select>
        )}

        {/* Page-specific Extra Filters */}
        {extraFilters}
      </div>
    </div>
  );
}
