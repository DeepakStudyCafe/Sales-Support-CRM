import React from 'react';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '@/components/ui/card';
import { LoadingSpinner } from '@/components/shared/LoadingSpinner';
import { Calendar } from 'lucide-react';

interface ChartCardProps {
  title: string;
  description?: string;
  dateRangeLabel?: string;
  isLoading?: boolean;
  children: React.ReactNode;
  actionSlot?: React.ReactNode;
}

export function ChartCard({
  title,
  description,
  dateRangeLabel,
  isLoading = false,
  children,
  actionSlot,
}: ChartCardProps) {
  return (
    <Card className="border-slate-200/80 dark:border-slate-800 bg-card shadow-[0_1px_2px_rgba(15,23,42,0.04)] overflow-hidden">
      <CardHeader className="flex flex-row items-center justify-between gap-3 px-4 py-3.5 border-b border-border/60">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 flex-wrap">
            <CardTitle className="text-sm font-semibold text-foreground leading-tight">{title}</CardTitle>
            {dateRangeLabel && (
              <span
                title="Data date range displayed in this chart"
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 text-[10px] font-medium text-muted-foreground tabular-nums shrink-0"
              >
                <Calendar className="h-3 w-3 text-indigo-600/80 dark:text-indigo-400" />
                {dateRangeLabel}
              </span>
            )}
          </div>
          {description && (
            <CardDescription className="text-[11px] text-muted-foreground mt-0.5 truncate">
              {description}
            </CardDescription>
          )}
        </div>
        {actionSlot && <div className="shrink-0">{actionSlot}</div>}
      </CardHeader>
      <CardContent className="p-4">
        {isLoading ? (
          <div className="h-64 flex items-center justify-center">
            <LoadingSpinner size="md" />
          </div>
        ) : (
          children
        )}
      </CardContent>
    </Card>
  );
}
