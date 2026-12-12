"use client";

import React from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { cn } from '@/lib/utils';

export function buildPageNumbers(currentPage: number, totalPages: number): Array<number | '...'> {
  const total = Math.max(1, totalPages);
  if (total <= 7) {
    return Array.from({ length: total }, (_, i) => i + 1);
  }

  const pages: Array<number | '...'> = [1];
  const start = Math.max(2, currentPage - 1);
  const end = Math.min(total - 1, currentPage + 1);

  if (start > 2) pages.push('...');
  for (let p = start; p <= end; p++) {
    pages.push(p);
  }
  if (end < total - 1) pages.push('...');
  pages.push(total);

  return pages;
}

interface TablePaginationProps {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  itemCount: number;
  isLoading?: boolean;
  onPageChange: (page: number) => void;
  onLimitChange?: (limit: number) => void;
  className?: string;
}

export function TablePagination({
  page,
  limit,
  total,
  totalPages,
  itemCount,
  isLoading = false,
  onPageChange,
  onLimitChange,
  className,
}: TablePaginationProps) {
  const safeTotalPages = Math.max(1, totalPages || 1);
  const pages = buildPageNumbers(page, safeTotalPages);

  return (
    <div
      className={cn(
        'flex flex-col sm:flex-row items-center justify-between gap-3 border-t border-border bg-muted/20 px-4 py-2.5 text-xs text-muted-foreground',
        className
      )}
    >
      <div className="flex items-center gap-3 flex-wrap">
        <span className="font-medium text-muted-foreground">
          Page <strong className="text-foreground">{page}</strong> of{' '}
          <strong className="text-foreground">{safeTotalPages}</strong>
          <span className="mx-1.5 text-border">•</span>
          <strong className="text-indigo-600 dark:text-indigo-400">{total}</strong> total
        </span>

        {onLimitChange && (
          <div className="flex items-center gap-1.5">
            <span>Rows:</span>
            <Select value={String(limit)} onValueChange={(val) => onLimitChange(Number(val))}>
              <SelectTrigger className="h-7 w-[66px] text-xs bg-background">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="10">10</SelectItem>
                <SelectItem value="25">25</SelectItem>
                <SelectItem value="50">50</SelectItem>
                <SelectItem value="100">100</SelectItem>
              </SelectContent>
            </Select>
          </div>
        )}
      </div>

      <div className="flex items-center gap-1 flex-wrap">
        <Button
          variant="outline"
          size="icon"
          className="h-7 w-7 bg-background"
          onClick={() => onPageChange(page - 1)}
          disabled={page <= 1 || isLoading}
          aria-label="Previous page"
        >
          <ChevronLeft className="h-3.5 w-3.5" />
        </Button>

        {pages.map((p, idx) =>
          p === '...' ? (
            <span key={`ellipsis-${idx}`} className="px-1.5 text-xs text-muted-foreground select-none">
              ...
            </span>
          ) : (
            <Button
              key={p}
              variant={p === page ? 'default' : 'outline'}
              size="sm"
              className={cn(
                'h-7 min-w-[28px] px-2 text-xs font-medium',
                p === page
                  ? 'bg-indigo-600 text-white hover:bg-indigo-700 border-indigo-600 shadow-2xs'
                  : 'bg-background text-foreground hover:bg-muted'
              )}
              onClick={() => onPageChange(p)}
              disabled={isLoading}
            >
              {p}
            </Button>
          )
        )}

        <Button
          variant="outline"
          size="icon"
          className="h-7 w-7 bg-background"
          onClick={() => onPageChange(page + 1)}
          disabled={page >= safeTotalPages || isLoading}
          aria-label="Next page"
        >
          <ChevronRight className="h-3.5 w-3.5" />
        </Button>
      </div>
    </div>
  );
}
