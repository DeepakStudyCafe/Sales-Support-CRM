import React from 'react';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '@/components/ui/card';
import { LoadingSpinner } from '@/components/shared/LoadingSpinner';

interface ChartCardProps {
  title: string;
  description?: string;
  isLoading?: boolean;
  children: React.ReactNode;
  actionSlot?: React.ReactNode;
}

export function ChartCard({
  title,
  description,
  isLoading = false,
  children,
  actionSlot,
}: ChartCardProps) {
  return (
    <Card className="border-slate-200/80 dark:border-slate-800 bg-card shadow-[0_1px_2px_rgba(15,23,42,0.04)] overflow-hidden">
      <CardHeader className="flex flex-row items-center justify-between gap-3 px-4 py-3.5 border-b border-border/60">
        <div className="min-w-0">
          <CardTitle className="text-sm font-semibold text-foreground leading-tight">{title}</CardTitle>
          {description && (
            <CardDescription className="text-[11px] text-muted-foreground mt-0.5 truncate">
              {description}
            </CardDescription>
          )}
        </div>
        {actionSlot}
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
