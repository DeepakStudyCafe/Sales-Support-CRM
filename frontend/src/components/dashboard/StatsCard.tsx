import React from 'react';
import { Card, CardContent } from '@/components/ui/card';
import { LucideIcon, TrendingUp, TrendingDown } from 'lucide-react';
import { cn } from '@/lib/utils';

export interface StatsCardProps {
  title: string;
  value: string | number;
  subtext?: string;
  change?: number;
  changeLabel?: string;
  icon: LucideIcon;
  iconColor?: string;
  trend?: 'up' | 'down' | 'neutral';
  isLoading?: boolean;
  onClick?: () => void;
}

export function StatsCard({
  title,
  value,
  subtext,
  change,
  changeLabel = 'vs last month',
  icon: Icon,
  iconColor = 'text-primary',
  trend = 'neutral',
  isLoading = false,
  onClick,
}: StatsCardProps) {
  return (
    <Card
      onClick={onClick}
      className={cn(
        "group relative overflow-hidden border-slate-200/80 dark:border-slate-800 bg-card shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition-all duration-150 hover:shadow-sm hover:border-slate-300 dark:hover:border-slate-700",
        onClick && "cursor-pointer active:scale-[0.99]"
      )}
    >
      <CardContent className="p-4 sm:p-5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs font-medium text-muted-foreground truncate">{title}</p>
            <div className="mt-2">
              {isLoading ? (
                <div className="h-7 w-20 bg-muted animate-pulse rounded" />
              ) : (
                <h3 className="text-2xl font-bold tracking-tight text-foreground tabular-nums">{value}</h3>
              )}
            </div>
            {subtext && !isLoading && (
              <p className="mt-1 text-[11px] text-muted-foreground truncate">{subtext}</p>
            )}
          </div>
          <div className={cn("h-9 w-9 rounded-lg border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 flex items-center justify-center shrink-0", iconColor)}>
            <Icon className="h-4 w-4" />
          </div>
        </div>

        {change !== undefined && (
          <div className="mt-2.5 flex items-center text-xs gap-1.5">
            {trend === 'up' && (
              <span className="flex items-center text-emerald-600 dark:text-emerald-400 font-semibold gap-0.5">
                <TrendingUp className="h-3.5 w-3.5" />
                +{change}%
              </span>
            )}
            {trend === 'down' && (
              <span className="flex items-center text-rose-600 dark:text-rose-400 font-semibold gap-0.5">
                <TrendingDown className="h-3.5 w-3.5" />
                -{change}%
              </span>
            )}
            <span className="text-muted-foreground">{changeLabel}</span>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

