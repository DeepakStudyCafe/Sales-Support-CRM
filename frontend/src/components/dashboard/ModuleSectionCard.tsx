import React from 'react';
import Link from 'next/link';
import { LucideIcon, ArrowRight, Calendar } from 'lucide-react';
import { cn } from '@/lib/utils';

export interface ModuleMetricItem {
  label: string;
  value: string | number;
  subtext?: string;
  valueClassName?: string;
}

interface ModuleSectionCardProps {
  title: string;
  subtitle: string;
  icon: LucideIcon;
  iconClassName?: string;
  dateRangeLabel?: string;
  primaryHref?: string;
  primaryLabel?: string;
  secondaryHref?: string;
  secondaryLabel?: string;
  metrics: ModuleMetricItem[];
  isLoading?: boolean;
  footer?: React.ReactNode;
}

export function ModuleSectionCard({
  title,
  subtitle,
  icon: Icon,
  iconClassName = 'text-indigo-600',
  dateRangeLabel,
  primaryHref,
  primaryLabel = 'Open Dashboard',
  secondaryHref,
  secondaryLabel,
  metrics,
  isLoading = false,
  footer,
}: ModuleSectionCardProps) {
  return (
    <section className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-card shadow-[0_1px_2px_rgba(15,23,42,0.04)] overflow-hidden flex flex-col">
      {/* Header */}
      <div className="flex items-start justify-between gap-3 px-4 py-3.5 border-b border-border/60">
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          <div
            className={cn(
              'h-8 w-8 rounded-lg border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 flex items-center justify-center shrink-0',
              iconClassName
            )}
          >
            <Icon className="h-4 w-4" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="text-sm font-semibold text-foreground truncate leading-tight">{title}</h3>
              {dateRangeLabel && (
                <span
                  title="Data date range displayed in this card"
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 text-[10px] font-medium text-muted-foreground tabular-nums shrink-0"
                >
                  <Calendar className="h-3 w-3 text-indigo-600/80 dark:text-indigo-400" />
                  {dateRangeLabel}
                </span>
              )}
            </div>
            <p className="text-[11px] text-muted-foreground truncate mt-0.5">{subtitle}</p>
          </div>
        </div>

        <div className="flex items-center gap-2.5 shrink-0 whitespace-nowrap -mt-0.5">
          {primaryHref && (
            <Link
              href={primaryHref}
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 hover:text-indigo-700 dark:hover:text-indigo-300"
            >
              {primaryLabel}
              <ArrowRight className="h-3 w-3" />
            </Link>
          )}
          {secondaryHref && secondaryLabel && (
            <Link
              href={secondaryHref}
              className="text-[11px] font-medium text-muted-foreground hover:text-foreground transition-colors"
            >
              {secondaryLabel}
            </Link>
          )}
        </div>
      </div>

      {/* 4 Clean Aligned Stat Tiles */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-4 flex-1">
        {metrics.map((m) => (
          <div
            key={m.label}
            className="rounded-lg border border-slate-200/70 dark:border-slate-800/80 bg-slate-50/60 dark:bg-slate-900/35 p-3 flex flex-col justify-between"
          >
            <span className="text-[11px] font-medium text-muted-foreground truncate">
              {m.label}
            </span>
            {isLoading ? (
              <div className="h-6 w-14 bg-muted animate-pulse rounded mt-2" />
            ) : (
              <span
                className={cn(
                  'text-xl font-bold tracking-tight tabular-nums mt-1.5 text-foreground',
                  m.valueClassName
                )}
              >
                {m.value}
              </span>
            )}
            {m.subtext && !isLoading && (
              <span className="text-[10px] text-muted-foreground mt-1 truncate">
                {m.subtext}
              </span>
            )}
          </div>
        ))}
      </div>

      {footer && (
        <div className="px-4 py-2.5 border-t border-border/50 text-[11px] text-muted-foreground flex flex-wrap items-center justify-between gap-2">
          {footer}
        </div>
      )}
    </section>
  );
}
