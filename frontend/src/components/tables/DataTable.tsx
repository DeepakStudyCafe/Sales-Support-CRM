"use client";

import React, { useState } from 'react';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Checkbox } from '@/components/ui/checkbox';
import { EmptyState } from '@/components/shared/EmptyState';
import { LoadingSpinner } from '@/components/shared/LoadingSpinner';
import { PaginationMeta } from '@/types/api';
import { TablePagination } from './TablePagination';
import {
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Search,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  Download,
} from 'lucide-react';
import { useDebounce } from '@/hooks/useDebounce';
import { BulkActionToolbar, BulkActionItem } from '@/components/shared/BulkActionToolbar';

export interface ColumnDef<T> {
  key: string;
  header: string;
  sortable?: boolean;
  render?: (row: T) => React.ReactNode;
  cell?: (row: T) => React.ReactNode;
}

export interface DataTablePaginationProps extends Partial<PaginationMeta> {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  onPageChange?: (page: number) => void;
  onLimitChange?: (limit: number) => void;
}

export interface DataTableProps<T> {
  columns: ColumnDef<T>[];
  data: T[];
  pagination: DataTablePaginationProps;
  isLoading?: boolean;
  error?: string;
  onPageChange?: (page: number) => void;
  onLimitChange?: (limit: number) => void;
  onSearch?: (query: string) => void;
  onSort?: (column: string, order: 'asc' | 'desc') => void;
  searchPlaceholder?: string;
  searchWidthClassName?: string;
  singleLineToolbar?: boolean;
  tableWrapperClassName?: string;
  tableWrapperRef?: React.Ref<HTMLDivElement>;
  search?: {
    value: string;
    onChange: (value: string) => void;
    placeholder?: string;
  };
  emptyState?: {
    icon?: any;
    title: string;
    description: string;
    actionLabel?: string;
    onAction?: () => void;
  };
  onExport?: () => void;
  selectedIds?: string[];
  onSelectChange?: (selectedIds: string[]) => void;
  idKey?: keyof T;
  filterSlot?: React.ReactNode;
  extraActionsSlot?: React.ReactNode;
  bulkActions?: BulkActionItem[];
  onSelectAllFiltered?: () => void;
  isAllFilteredSelected?: boolean;
  hideToolbar?: boolean;
}

export function DataTable<T extends Record<string, any>>({
  columns,
  data,
  pagination,
  isLoading = false,
  onPageChange,
  onLimitChange,
  onSearch,
  onSort,
  searchPlaceholder = 'Search records...',
  searchWidthClassName,
  singleLineToolbar = false,
  tableWrapperClassName,
  tableWrapperRef,
  search,
  emptyState,
  onExport,
  selectedIds = [],
  onSelectChange,
  idKey = 'id' as keyof T,
  filterSlot,
  extraActionsSlot,
  bulkActions = [],
  onSelectAllFiltered,
  isAllFilteredSelected = false,
  hideToolbar = false,
}: DataTableProps<T>) {
  const [internalSearch, setInternalSearch] = useState('');
  const [sortCol, setSortCol] = useState<string | null>(null);
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('desc');

  const debouncedSearch = useDebounce(internalSearch, 400);

  const internalWrapperRef = React.useRef<HTMLDivElement | null>(null);
  const pendingScrollRestoreRef = React.useRef<number | null>(null);

  const assignWrapperRef = React.useCallback(
    (node: HTMLDivElement | null) => {
      internalWrapperRef.current = node;
      if (typeof tableWrapperRef === 'function') {
        tableWrapperRef(node);
      } else if (tableWrapperRef && typeof tableWrapperRef === 'object') {
        (tableWrapperRef as React.MutableRefObject<HTMLDivElement | null>).current = node;
      }
    },
    [tableWrapperRef]
  );

  // Restore saved scroll position once after mount when returning from a subpage
  React.useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      const urlPage = Math.max(
        1,
        Number(new URLSearchParams(window.location.search).get('page') || pagination.page || 1) || 1
      );
      const key = `crm_dt_scroll:${window.location.pathname}:p${urlPage}`;
      const saved = sessionStorage.getItem(key);
      if (saved !== null) {
        const val = Number(saved);
        if (Number.isFinite(val) && val > 0) {
          pendingScrollRestoreRef.current = val;
        }
      }
    } catch {
      // ignore
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  React.useEffect(() => {
    const el = internalWrapperRef.current;
    if (!el || typeof window === 'undefined') return;
    const onScroll = () => {
      try {
        const key = `crm_dt_scroll:${window.location.pathname}:p${pagination.page}`;
        sessionStorage.setItem(key, String(el.scrollTop));
      } catch {
        // ignore
      }
    };
    el.addEventListener('scroll', onScroll, { passive: true });
    return () => el.removeEventListener('scroll', onScroll);
  }, [pagination.page]);

  React.useEffect(() => {
    if (!isLoading && data.length > 0 && pendingScrollRestoreRef.current !== null && internalWrapperRef.current) {
      const target = pendingScrollRestoreRef.current;
      pendingScrollRestoreRef.current = null;
      requestAnimationFrame(() => {
        if (internalWrapperRef.current) {
          internalWrapperRef.current.scrollTop = target;
        }
      });
    }
  }, [isLoading, data]);

  const effectivePageChange = onPageChange || pagination?.onPageChange || (() => {});
  const effectiveLimitChange = onLimitChange || pagination?.onLimitChange;

  const onSearchRef = React.useRef(onSearch);
  React.useEffect(() => {
    onSearchRef.current = onSearch;
  }, [onSearch]);

  const isInitialMount = React.useRef(true);
  React.useEffect(() => {
    if (isInitialMount.current) {
      isInitialMount.current = false;
      if (!debouncedSearch) return;
    }
    if (onSearchRef.current) {
      onSearchRef.current(debouncedSearch);
    }
  }, [debouncedSearch]);

  const handleSort = (columnKey: string) => {
    if (!onSort) return;
    const newOrder = sortCol === columnKey && sortOrder === 'asc' ? 'desc' : 'asc';
    setSortCol(columnKey);
    setSortOrder(newOrder);
    onSort(columnKey, newOrder);
  };

  const handleSelectAll = (checked: boolean) => {
    if (!onSelectChange) return;
    if (checked) {
      const allIds = data.map((d) => String(d[idKey]));
      onSelectChange(allIds);
    } else {
      onSelectChange([]);
    }
  };

  const handleSelectRow = (id: string, checked: boolean) => {
    if (!onSelectChange) return;
    if (checked) {
      onSelectChange([...selectedIds, id]);
    } else {
      onSelectChange(selectedIds.filter((item) => item !== id));
    }
  };

  const isAllSelected = data.length > 0 && selectedIds.length === data.length;

  return (
    <div className="space-y-4">
      {/* Search and Filters Bar */}
      {!hideToolbar && (
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
          <div
            className={
              singleLineToolbar
                ? 'flex flex-1 items-center gap-2 flex-nowrap overflow-x-auto pb-0.5 min-w-0'
                : 'flex flex-1 items-center gap-2 flex-wrap'
            }
          >
            {search ? (
              <div className={`relative shrink-0 ${searchWidthClassName || 'w-64 sm:w-80'}`}>
                <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                <Input
                  placeholder={search.placeholder || searchPlaceholder}
                  value={search.value}
                  onChange={(e) => search.onChange(e.target.value)}
                  className="pl-9 h-9 text-xs"
                />
              </div>
            ) : onSearch ? (
              <div className={`relative shrink-0 ${searchWidthClassName || 'w-64 sm:w-80'}`}>
                <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                <Input
                  placeholder={searchPlaceholder}
                  value={internalSearch}
                  onChange={(e) => setInternalSearch(e.target.value)}
                  className="pl-9 h-9 text-xs"
                />
              </div>
            ) : null}
            {filterSlot && (
              <div className={singleLineToolbar ? 'flex items-center gap-2 flex-nowrap shrink-0' : 'flex items-center gap-2 flex-wrap min-w-0'}>
                {filterSlot}
              </div>
            )}
          </div>

          <div className="flex items-center gap-2">
            {extraActionsSlot}
            {onExport && (
              <Button variant="outline" size="sm" onClick={onExport} className="h-9 gap-1.5 text-xs">
                <Download className="h-3.5 w-3.5" />
                Export
              </Button>
            )}
          </div>
        </div>
      )}

      {/* Cross-page selection notification banner */}
      {isAllSelected && pagination.total > data.length && onSelectAllFiltered && (
        <div className="bg-indigo-50/80 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800 rounded-xl py-2 px-4 text-xs flex items-center justify-center gap-2 text-indigo-900 dark:text-indigo-200 animate-in fade-in duration-150">
          <span>
            {isAllFilteredSelected
              ? `All ${pagination.total} records across all pages are selected.`
              : `All ${data.length} records on this page are selected.`}
          </span>
          <button
            type="button"
            onClick={onSelectAllFiltered}
            className="font-semibold underline hover:text-indigo-600 dark:hover:text-indigo-300 ml-1"
          >
            {isAllFilteredSelected
              ? `Clear selection`
              : `Select all ${pagination.total} records matching current filter`}
          </button>
        </div>
      )}

      {/* Table Container with Sticky Header, Scrollable Body, and Integrated Pagination */}
      <div className="relative rounded-xl border bg-card shadow-sm overflow-hidden">
        {isLoading && data.length > 0 && (
          <div className="absolute top-0 left-0 right-0 h-0.5 bg-indigo-100 dark:bg-indigo-950 overflow-hidden z-30">
            <div className="h-full w-full bg-indigo-600 animate-pulse" />
          </div>
        )}
        <Table
          wrapperRef={assignWrapperRef}
          wrapperClassName={tableWrapperClassName || 'min-h-[580px] max-h-[calc(100vh-170px)] overflow-auto'}
        >
          <TableHeader className="sticky top-0 z-20 bg-indigo-50/95 dark:bg-slate-900/95 backdrop-blur-xs shadow-[0_1px_0_0_hsl(var(--border))]">
            <TableRow>
              {onSelectChange && (
                <TableHead className="w-10 px-2 text-center text-indigo-700 dark:text-indigo-300">
                  <Checkbox
                    checked={isAllSelected}
                    onCheckedChange={(checked) => handleSelectAll(!!checked)}
                    aria-label="Select all"
                  />
                </TableHead>
              )}
              {columns.map((col) => (
                <TableHead
                  key={col.key}
                  className={`whitespace-nowrap px-3 text-xs font-semibold text-indigo-700 dark:text-indigo-300 ${col.sortable ? 'cursor-pointer select-none hover:text-indigo-900 dark:hover:text-indigo-200' : ''}`}
                  onClick={() => col.sortable && handleSort(col.key)}
                >
                  <div className="flex items-center gap-1.5">
                    <span>{col.header}</span>
                    {col.sortable && (
                      <span className="text-muted-foreground">
                        {sortCol === col.key ? (
                          sortOrder === 'asc' ? (
                            <ArrowUp className="h-3.5 w-3.5 text-primary" />
                          ) : (
                            <ArrowDown className="h-3.5 w-3.5 text-primary" />
                          )
                        ) : (
                          <ArrowUpDown className="h-3 w-3 opacity-50" />
                        )}
                      </span>
                    )}
                  </div>
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody className="[&_td]:text-xs [&_td]:font-sans [&_td]:py-2.5 [&_td]:px-3 [&_tr:nth-child(odd)]:bg-white [&_tr:nth-child(even)]:bg-slate-50/90 dark:[&_tr:nth-child(odd)]:bg-slate-950 dark:[&_tr:nth-child(even)]:bg-slate-900/40">
            {isLoading && data.length === 0 ? (
              <TableRow>
                <TableCell
                  colSpan={columns.length + (onSelectChange ? 1 : 0)}
                  className="h-48 text-center"
                >
                  <LoadingSpinner text="Loading records..." />
                </TableCell>
              </TableRow>
            ) : !isLoading && data.length === 0 ? (
              <TableRow>
                <TableCell
                  colSpan={columns.length + (onSelectChange ? 1 : 0)}
                  className="h-48 text-center"
                >
                  {emptyState ? (
                    <EmptyState
                      icon={emptyState.icon}
                      title={emptyState.title}
                      description={emptyState.description}
                      actionLabel={emptyState.actionLabel}
                      onAction={emptyState.onAction}
                    />
                  ) : (
                    <EmptyState />
                  )}
                </TableCell>
              </TableRow>
            ) : (
              data.map((row, idx) => {
                const rowId = String(row[idKey] ?? idx);
                const isSelected = selectedIds.includes(rowId);
                return (
                  <TableRow
                    key={rowId}
                    data-state={isSelected ? 'selected' : undefined}
                    className="hover:bg-muted/40 transition-colors"
                  >
                    {onSelectChange && (
                      <TableCell className="text-center">
                        <Checkbox
                          checked={isSelected}
                          onCheckedChange={(checked) => handleSelectRow(rowId, !!checked)}
                          aria-label={`Select row ${rowId}`}
                        />
                      </TableCell>
                    )}
                    {columns.map((col) => (
                      <TableCell key={col.key}>
                        {col.cell ? col.cell(row) : col.render ? col.render(row) : row[col.key] ?? '-'}
                      </TableCell>
                    ))}
                  </TableRow>
                );
              })
            )}
          </TableBody>
        </Table>

        {/* Integrated Numbered Pagination Footer */}
        <TablePagination
          page={pagination.page}
          limit={pagination.limit}
          total={pagination.total}
          totalPages={pagination.totalPages}
          itemCount={data.length}
          isLoading={isLoading}
          onPageChange={effectivePageChange}
          onLimitChange={effectiveLimitChange}
        />
      </div>

      {/* Floating Bulk Action Toolbar */}
      {selectedIds.length > 0 && bulkActions.length > 0 && (
        <BulkActionToolbar
          selectedCount={selectedIds.length}
          totalCount={pagination.total}
          onClearSelection={() => onSelectChange && onSelectChange([])}
          onSelectAllFiltered={onSelectAllFiltered}
          isAllFilteredSelected={isAllFilteredSelected}
          actions={bulkActions}
        />
      )}
    </div>
  );
}
