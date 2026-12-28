"use client";

import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import Link from 'next/link';
import * as XLSX from 'xlsx';
import { PageHeader } from '@/components/layout/PageHeader';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import { LoadingSpinner } from '@/components/shared/LoadingSpinner';
import { useAuth } from '@/contexts/AuthContext';
import { usePersistedTableScroll, useUrlPageState } from '@/hooks/useUrlPageState';
import api from '@/services/api';
import { cn } from '@/lib/utils';
import { toast } from 'sonner';
import {
  CreditCard,
  CheckCircle2,
  RotateCcw,
  XCircle,
  IndianRupee,
  Search,
  X,
  SlidersHorizontal,
  Download,
  RefreshCw,
  Copy,
  Check,
  User,
  Mail,
  Phone,
  Eye,
  ChevronLeft,
  ChevronRight,
  ShieldAlert,
  AlertTriangle,
  Loader2,
  Code2,
  Link2,
} from 'lucide-react';

interface PaymentLogRecord {
  Id: number;
  Gateway: string;
  CustomerName?: string | null;
  PaymentId?: string | null;
  OrderId?: string | null;
  Amount: number;
  Currency?: string | null;
  Status: string;
  PaymentDate?: string | null;
  CustomerEmail?: string | null;
  CustomerContact?: string | null;
  Method?: string | null;
  RawData?: string | Record<string, unknown> | null;
  CreatedAt?: string | null;
}

interface PaymentSummary {
  TotalTransactions: number;
  TotalRevenue: number;
  TotalSuccess: number;
  TotalFailed: number;
  TotalRefunded: number;
  RefundedAmount: number;
  TotalCreated: number;
}

interface GatewayOption {
  id: string;
  configured: boolean;
}

const DEFAULT_GATEWAYS = ['AutomationCafe', 'BannerBuddy', 'StudyCafe'];

const STATUS_PILL_MAP: Record<string, { pill: string; dot: string }> = {
  captured: {
    pill: 'bg-emerald-50 text-emerald-700 border-emerald-200/80 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800',
    dot: 'bg-emerald-500',
  },
  success: {
    pill: 'bg-emerald-50 text-emerald-700 border-emerald-200/80 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800',
    dot: 'bg-emerald-500',
  },
  failed: {
    pill: 'bg-rose-50 text-rose-700 border-rose-200/80 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800',
    dot: 'bg-rose-500',
  },
  refunded: {
    pill: 'bg-amber-50 text-amber-700 border-amber-200/80 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800',
    dot: 'bg-amber-500',
  },
  created: {
    pill: 'bg-sky-50 text-sky-700 border-sky-200/80 dark:bg-sky-950/50 dark:text-sky-300 dark:border-sky-800',
    dot: 'bg-sky-500',
  },
};

function getIstDateIso(offsetDays = 0): string {
  const istNow = new Date(Date.now() + 5.5 * 3600 * 1000 + offsetDays * 86400 * 1000);
  return istNow.toISOString().slice(0, 10);
}

function formatFullInr(amount?: number | null): string {
  const num = Number(amount || 0);
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Number.isFinite(num) ? num : 0);
}

function formatCompactInr(amount?: number | null): string {
  const num = Number(amount || 0);
  if (!Number.isFinite(num)) return '₹0';
  const abs = Math.abs(num);
  const sign = num < 0 ? '-' : '';
  if (abs >= 1e7) {
    return `${sign}₹${(abs / 1e7).toFixed(2).replace(/\.00$/, '')} Cr`;
  }
  if (abs >= 1e5) {
    return `${sign}₹${(abs / 1e5).toFixed(2).replace(/\.00$/, '')} L`;
  }
  if (abs >= 1e3) {
    return `${sign}₹${(abs / 1e3).toFixed(1).replace(/\.0$/, '')}K`;
  }
  return `${sign}₹${abs.toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;
}

function formatAmountDigits(amount?: number | null): string {
  const num = Number(amount || 0);
  return new Intl.NumberFormat('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Number.isFinite(num) ? num : 0);
}

function formatPaymentDateParts(rawDate?: string | null): { dateStr: string; timeStr: string } {
  if (!rawDate) return { dateStr: '-', timeStr: '' };
  const d = new Date(rawDate);
  if (Number.isNaN(d.getTime())) return { dateStr: String(rawDate), timeStr: '' };
  const dateStr = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(d);
  const timeStr = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
  })
    .format(d)
    .toUpperCase();
  return { dateStr, timeStr };
}

function parseRawDataObject(raw?: string | Record<string, unknown> | null): Record<string, any> | null {
  if (!raw) return null;
  if (typeof raw === 'object') return raw as Record<string, any>;
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : null;
    } catch {
      return null;
    }
  }
  return null;
}

function resolveCustomerName(row: PaymentLogRecord): string {
  const direct = String(row.CustomerName || '').trim();
  if (direct) return direct;

  const rawObj = parseRawDataObject(row.RawData);
  const notes = rawObj?.notes && typeof rawObj.notes === 'object' ? rawObj.notes : null;
  const fallback =
    notes?.name ||
    notes?.customer_name ||
    notes?.full_name ||
    notes?.student_name ||
    notes?.user_name ||
    rawObj?.customer_name ||
    rawObj?.name ||
    '';
  return String(fallback || '').trim();
}

export default function AllPaymentsLogsPage() {
  const { isLoading: authLoading, hasPermission } = useAuth();
  const canView = hasPermission('all-payments-logs', 'all', 'view');
  const canViewSummary = hasPermission('all-payments-logs', 'all', 'summary');
  const canExport = hasPermission('all-payments-logs', 'all', 'export');
  const canSync = hasPermission('all-payments-logs', 'all', 'sync');
  const canCreateCustomLink = hasPermission('custom-payment-links', 'all', 'create');

  const [rows, setRows] = useState<PaymentLogRecord[]>([]);
  const [summary, setSummary] = useState<PaymentSummary | null>(null);
  const [gateways, setGateways] = useState<GatewayOption[]>(
    DEFAULT_GATEWAYS.map((id) => ({ id, configured: true }))
  );
  const { pagination, setPagination, urlReady } = useUrlPageState(20, 'limit');
  const page = pagination.page;
  const limit = pagination.limit;
  const setPage = useCallback(
    (val: number | ((p: number) => number)) =>
      setPagination((prev) => ({
        ...prev,
        page: typeof val === 'function' ? val(prev.page) : val,
      })),
    [setPagination]
  );
  const setLimit = useCallback(
    (val: number) => setPagination((prev) => ({ ...prev, limit: val })),
    [setPagination]
  );
  const [totalPages, setTotalPages] = useState<number>(1);
  const [totalRecords, setTotalRecords] = useState<number>(0);

  // Search & Filter states
  const [searchInput, setSearchInput] = useState<string>('');
  const [appliedSearch, setAppliedSearch] = useState<string>('');
  const [showFilters, setShowFilters] = useState<boolean>(false);
  const [datePreset, setDatePreset] = useState<'all' | 'today' | 'yesterday' | 'custom'>('all');
  const [gatewayFilter, setGatewayFilter] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [fromDate, setFromDate] = useState<string>('');
  const [toDate, setToDate] = useState<string>('');
  const [minAmountInput, setMinAmountInput] = useState<string>('');
  const [maxAmountInput, setMaxAmountInput] = useState<string>('');
  const [debouncedMinAmount, setDebouncedMinAmount] = useState<string>('');
  const [debouncedMaxAmount, setDebouncedMaxAmount] = useState<string>('');

  // Loading & Interaction states
  const [initialLoading, setInitialLoading] = useState<boolean>(true);
  const [isFetching, setIsFetching] = useState<boolean>(false);
  const [isSyncing, setIsSyncing] = useState<boolean>(false);
  const [isExporting, setIsExporting] = useState<boolean>(false);
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [rawModalRow, setRawModalRow] = useState<PaymentLogRecord | null>(null);
  const [copiedRaw, setCopiedRaw] = useState<boolean>(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  const masterCheckboxRef = useRef<HTMLInputElement>(null);
  const tableScrollRef = usePersistedTableScroll('all-payments-logs', page, !initialLoading && rows.length > 0);

  // Debounce minAmount & maxAmount by 350ms
  useEffect(() => {
    const nextMin = minAmountInput.trim();
    const nextMax = maxAmountInput.trim();
    if (nextMin === debouncedMinAmount && nextMax === debouncedMaxAmount) return;
    const t = setTimeout(() => {
      setDebouncedMinAmount(nextMin);
      setDebouncedMaxAmount(nextMax);
      setPage(1);
    }, 350);
    return () => clearTimeout(t);
  }, [minAmountInput, maxAmountInput, debouncedMinAmount, debouncedMaxAmount]);

  // Keep datePreset synced bidirectionally with fromDate / toDate
  useEffect(() => {
    const todayIso = getIstDateIso(0);
    const yesterdayIso = getIstDateIso(-1);
    if (!fromDate && !toDate) {
      setDatePreset('all');
    } else if (fromDate === todayIso && toDate === todayIso) {
      setDatePreset('today');
    } else if (fromDate === yesterdayIso && toDate === yesterdayIso) {
      setDatePreset('yesterday');
    } else {
      setDatePreset('custom');
    }
  }, [fromDate, toDate]);

  const handleDatePresetChange = (val: string) => {
    if (val === 'all') {
      setDatePreset('all');
      setFromDate('');
      setToDate('');
    } else if (val === 'today') {
      const t = getIstDateIso(0);
      setDatePreset('today');
      setFromDate(t);
      setToDate(t);
    } else if (val === 'yesterday') {
      const y = getIstDateIso(-1);
      setDatePreset('yesterday');
      setFromDate(y);
      setToDate(y);
    }
    setPage(1);
  };

  const buildFilterQueryParams = useCallback(
    (includePaging = true) => {
      const params: Record<string, string | number> = {};
      if (includePaging) {
        params.page = page;
        params.limit = limit;
      }
      if (gatewayFilter !== 'ALL') params.gateway = gatewayFilter;
      else params.gateway = 'ALL';

      if (statusFilter !== 'ALL') params.status = statusFilter;
      else params.status = 'ALL';

      if (appliedSearch.trim()) params.search = appliedSearch.trim();
      if (fromDate) params.fromDate = fromDate;
      if (toDate) params.toDate = toDate;
      if (debouncedMinAmount !== '') params.minAmount = debouncedMinAmount;
      if (debouncedMaxAmount !== '') params.maxAmount = debouncedMaxAmount;
      return params;
    },
    [
      page,
      limit,
      gatewayFilter,
      statusFilter,
      appliedSearch,
      fromDate,
      toDate,
      debouncedMinAmount,
      debouncedMaxAmount,
    ]
  );

  // Load gateway options once
  useEffect(() => {
    if (authLoading || !canView) return;
    api
      .get('/all-payments/gateways')
      .then((res) => {
        if (res.data?.success && Array.isArray(res.data.gateways) && res.data.gateways.length > 0) {
          setGateways(res.data.gateways);
        }
      })
      .catch(() => {});
  }, [authLoading, canView]);

  const fetchPayments = useCallback(async () => {
    if (authLoading || !canView || !urlReady) return;
    setIsFetching(true);
    setErrorBanner(null);
    try {
      const res = await api.get('/all-payments', {
        params: buildFilterQueryParams(true),
      });
      if (res.data?.success) {
        setRows(Array.isArray(res.data.data) ? res.data.data : []);
        const pg = res.data.pagination || {};
        setTotalPages(Math.max(1, Number(pg.totalPages || 1)));
        setTotalRecords(Number(pg.totalRecords || 0));
        if (canViewSummary && res.data.summary) {
          setSummary(res.data.summary);
        } else if (!canViewSummary) {
          setSummary(null);
        }
      }
    } catch (err: any) {
      const msg = err?.response?.data?.message || 'Failed to load live payment logs';
      setErrorBanner(msg);
      toast.error(msg);
    } finally {
      setIsFetching(false);
      setInitialLoading(false);
    }
  }, [authLoading, canView, urlReady, canViewSummary, buildFilterQueryParams]);

  useEffect(() => {
    fetchPayments();
  }, [fetchPayments]);

  // Master checkbox indeterminate support
  const visibleIds = useMemo(() => rows.map((r) => r.Id), [rows]);
  const allPageSelected =
    visibleIds.length > 0 && visibleIds.every((id) => selectedIds.includes(id));
  const somePageSelected =
    visibleIds.some((id) => selectedIds.includes(id)) && !allPageSelected;

  useEffect(() => {
    if (masterCheckboxRef.current) {
      masterCheckboxRef.current.indeterminate = somePageSelected;
    }
  }, [somePageSelected]);

  const toggleSelectAllPage = () => {
    if (allPageSelected) {
      setSelectedIds((prev) => prev.filter((id) => !visibleIds.includes(id)));
    } else {
      setSelectedIds((prev) => Array.from(new Set([...prev, ...visibleIds])));
    }
  };

  const toggleRowSelect = (id: number) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleCopy = async (text: string | null | undefined, key: string, label = 'Copied') => {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    }
    setCopiedKey(key);
    toast.success(`${label} copied`);
    setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1500);
  };

  const handleSearchSubmit = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setPage(1);
    setAppliedSearch(searchInput.trim());
  };

  const handleClearSearchInput = () => {
    setSearchInput('');
    if (appliedSearch !== '') {
      setPage(1);
      setAppliedSearch('');
    }
  };

  const handleClearAllFilters = () => {
    setSearchInput('');
    setAppliedSearch('');
    setDatePreset('all');
    setGatewayFilter('ALL');
    setStatusFilter('ALL');
    setFromDate('');
    setToDate('');
    setMinAmountInput('');
    setMaxAmountInput('');
    setDebouncedMinAmount('');
    setDebouncedMaxAmount('');
    setPage(1);
  };

  const activeFilterCount = [
    gatewayFilter !== 'ALL',
    statusFilter !== 'ALL',
    Boolean(fromDate),
    Boolean(toDate),
    debouncedMinAmount !== '',
    debouncedMaxAmount !== '',
  ].filter(Boolean).length;

  const hasAnyActiveFilterOrSearch = activeFilterCount > 0 || Boolean(appliedSearch.trim());

  const handleExportExcel = async () => {
    if (!canExport || isExporting) return;
    setIsExporting(true);
    try {
      const params: Record<string, string | number> = {
        ...buildFilterQueryParams(false),
        format: 'json',
      };
      if (selectedIds.length > 0) {
        params.ids = selectedIds.join(',');
      }

      const res = await api.get('/all-payments/export', { params });
      const exportRows: PaymentLogRecord[] = Array.isArray(res.data?.data)
        ? res.data.data
        : Array.isArray(res.data)
          ? res.data
          : [];

      if (exportRows.length === 0) {
        toast.info('No payment records matched your export selection.');
        return;
      }

      const formattedRows = exportRows.map((row) => {
        const { dateStr, timeStr } = formatPaymentDateParts(row.PaymentDate || row.CreatedAt);
        return {
          Gateway: row.Gateway || '',
          'Payment ID': row.PaymentId || '',
          'Order ID': row.OrderId || '',
          'Amount (₹)': Number(row.Amount || 0),
          Currency: row.Currency || 'INR',
          Status: row.Status || '',
          'Payment Date': timeStr ? `${dateStr} ${timeStr}` : dateStr,
          'Customer Name': resolveCustomerName(row) || '',
          'Customer Email': row.CustomerEmail || '',
          'Customer Phone': row.CustomerContact || '',
          'Payment Method': row.Method ? String(row.Method).toUpperCase() : '',
        };
      });

      const ws = XLSX.utils.json_to_sheet(formattedRows);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'All Payments Logs');
      const fileDate = getIstDateIso(0);
      XLSX.writeFile(wb, `all-payments-logs_${fileDate}.xlsx`);
      toast.success(
        selectedIds.length > 0
          ? `Exported ${formattedRows.length} selected payment record(s).`
          : `Exported ${formattedRows.length} filtered payment record(s) to Excel.`
      );
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to export payment logs');
    } finally {
      setIsExporting(false);
    }
  };

  const handleSyncLatest = async () => {
    if (!canSync || isSyncing) return;
    setIsSyncing(true);
    try {
      const res = await api.post('/all-payments/sync', {
        gateway: 'ALL',
        mode: 'incremental',
      });
      const d = res.data || {};
      const synced = Number(d.totalSynced ?? 0);
      const created = Number(d.totalNew ?? 0);
      const updated = Number(d.totalUpdated ?? 0);

      toast.success(
        d.message || `Sync completed: ${synced} checked (${created} new, ${updated} updated).`
      );

      if (Array.isArray(d.skippedAccounts) && d.skippedAccounts.length > 0) {
        const skippedNames = d.skippedAccounts
          .map((s: any) => (typeof s === 'string' ? s : s?.gateway || 'Unknown'))
          .join(', ');
        toast.info(`Skipped accounts: ${skippedNames}`);
      }
      if (Array.isArray(d.failedAccounts) && d.failedAccounts.length > 0) {
        const failedNames = d.failedAccounts
          .map((f: any) => (typeof f === 'string' ? f : f?.gateway || 'Unknown'))
          .join(', ');
        toast.warning(`Some gateways reported sync issues: ${failedNames}`);
      }

      setSelectedIds([]);
      if (page !== 1) {
        setPage(1);
      } else {
        await fetchPayments();
      }
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Live Razorpay sync failed');
    } finally {
      setIsSyncing(false);
    }
  };

  const parsedModalRawJson = useMemo(() => {
    if (!rawModalRow) return '';
    const parsed = parseRawDataObject(rawModalRow.RawData);
    if (parsed) return JSON.stringify(parsed, null, 2);
    if (typeof rawModalRow.RawData === 'string' && rawModalRow.RawData.trim()) {
      return rawModalRow.RawData;
    }
    return JSON.stringify(rawModalRow, null, 2);
  }, [rawModalRow]);

  const handleCopyRawJson = async () => {
    if (!parsedModalRawJson) return;
    try {
      await navigator.clipboard.writeText(parsedModalRawJson);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = parsedModalRawJson;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    }
    setCopiedRaw(true);
    toast.success('Raw JSON copied');
    setTimeout(() => setCopiedRaw(false), 1500);
  };

  if (authLoading) {
    return (
      <div className="py-24 flex justify-center">
        <LoadingSpinner size="lg" text="Verifying permissions..." />
      </div>
    );
  }

  if (!canView) {
    return (
      <div className="py-16 flex justify-center">
        <Card className="max-w-md w-full border-rose-200 dark:border-rose-900/60">
          <CardContent className="p-8 text-center space-y-4">
            <div className="mx-auto h-12 w-12 rounded-full bg-rose-100 dark:bg-rose-950/60 text-rose-600 flex items-center justify-center">
              <ShieldAlert className="h-6 w-6" />
            </div>
            <div className="space-y-1">
              <h2 className="text-lg font-bold text-foreground">Access Restricted</h2>
              <p className="text-xs text-muted-foreground">
                You do not have permission to view <strong>All Payments Logs</strong>. Please contact your Super Admin to enable access in Roles &amp; Permissions.
              </p>
            </div>
            <Link href="/dashboard" className="inline-block">
              <Button size="sm" variant="outline" className="text-xs">
                Back to Dashboard
              </Button>
            </Link>
          </CardContent>
        </Card>
      </div>
    );
  }

  const totalTx = Number(summary?.TotalTransactions ?? 0);
  const totalSuccess = Number(summary?.TotalSuccess ?? 0);
  const conversionPct = totalTx > 0 ? ((totalSuccess / totalTx) * 100).toFixed(1) : '0.0';
  const startRecord = totalRecords === 0 ? 0 : (page - 1) * limit + 1;
  const endRecord = Math.min(page * limit, totalRecords);

  const visiblePageNumbers = (() => {
    const pages: number[] = [];
    const maxButtons = 5;
    let start = Math.max(1, page - Math.floor(maxButtons / 2));
    const end = Math.min(totalPages, start + maxButtons - 1);
    start = Math.max(1, end - maxButtons + 1);
    for (let i = start; i <= end; i++) pages.push(i);
    return pages;
  })();

  return (
    <div className="space-y-4">
      <PageHeader
        title="All Payments Logs"
        subtitle="Live Razorpay transactions, gateway revenue summaries, and real-time sync"
        breadcrumbs={[{ label: 'All Payments Logs' }]}
      />

      {/* Server config / Upstream error alert */}
      {errorBanner && (
        <div className="flex items-start gap-2.5 p-3.5 rounded-xl border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-xs text-rose-700 dark:text-rose-300">
          <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
          <div className="flex-1">
            <p className="font-semibold">Unable to fetch live payment logs</p>
            <p className="opacity-90 mt-0.5">{errorBanner}</p>
          </div>
          <Button
            size="sm"
            variant="outline"
            onClick={fetchPayments}
            className="h-7 px-2.5 text-xs border-rose-300 dark:border-rose-700"
          >
            Retry
          </Button>
        </div>
      )}

      {/* 5 Top KPI Summary Cards (when authorized for financial summary) */}
      {canViewSummary && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
          {/* 1. Total Transactions */}
          <Card className="border-slate-200/80 dark:border-slate-800 bg-card shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
            <CardContent className="p-4">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground truncate">
                    Total Transactions
                  </p>
                  {initialLoading && !summary ? (
                    <div className="h-7 w-20 bg-muted animate-pulse rounded mt-1.5" />
                  ) : (
                    <h3 className="text-xl font-bold tracking-tight text-foreground tabular-nums mt-1.5">
                      {totalTx.toLocaleString('en-IN')}
                    </h3>
                  )}
                  <p className="text-[11px] text-muted-foreground mt-1 truncate">
                    {gatewayFilter === 'ALL' ? 'Across all gateways' : gatewayFilter}
                  </p>
                </div>
                <div className="h-8 w-8 rounded-lg bg-indigo-50 dark:bg-indigo-950/50 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
                  <CreditCard className="h-4 w-4" />
                </div>
              </div>
            </CardContent>
          </Card>

          {/* 2. Success / Paid Orders */}
          <Card className="border-slate-200/80 dark:border-slate-800 bg-card shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
            <CardContent className="p-4">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground truncate">
                    Success / Paid Orders
                  </p>
                  {initialLoading && !summary ? (
                    <div className="h-7 w-20 bg-muted animate-pulse rounded mt-1.5" />
                  ) : (
                    <h3 className="text-xl font-bold tracking-tight text-foreground tabular-nums mt-1.5">
                      {totalSuccess.toLocaleString('en-IN')}
                    </h3>
                  )}
                  <p className="text-[11px] text-blue-600 dark:text-blue-400 font-medium mt-1 truncate">
                    {conversionPct}% conversion rate
                  </p>
                </div>
                <div className="h-8 w-8 rounded-lg bg-blue-50 dark:bg-blue-950/50 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
                  <CheckCircle2 className="h-4 w-4" />
                </div>
              </div>
            </CardContent>
          </Card>

          {/* 3. Refunds Issued */}
          <Card
            title={summary ? formatFullInr(summary.RefundedAmount) : undefined}
            className="border-slate-200/80 dark:border-slate-800 bg-card shadow-[0_1px_2px_rgba(15,23,42,0.04)]"
          >
            <CardContent className="p-4">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground truncate">
                    Refunds Issued
                  </p>
                  {initialLoading && !summary ? (
                    <div className="h-7 w-20 bg-muted animate-pulse rounded mt-1.5" />
                  ) : (
                    <h3 className="text-xl font-bold tracking-tight text-amber-700 dark:text-amber-400 tabular-nums mt-1.5">
                      {formatCompactInr(summary?.RefundedAmount ?? 0)}
                    </h3>
                  )}
                  <p className="text-[11px] text-muted-foreground mt-1 truncate">
                    {Number(summary?.TotalRefunded ?? 0).toLocaleString('en-IN')} refunded
                  </p>
                </div>
                <div className="h-8 w-8 rounded-lg bg-amber-50 dark:bg-amber-950/50 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
                  <RotateCcw className="h-4 w-4" />
                </div>
              </div>
            </CardContent>
          </Card>

          {/* 4. Failed / Drop-offs */}
          <Card className="border-slate-200/80 dark:border-slate-800 bg-card shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
            <CardContent className="p-4">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground truncate">
                    Failed / Drop-offs
                  </p>
                  {initialLoading && !summary ? (
                    <div className="h-7 w-20 bg-muted animate-pulse rounded mt-1.5" />
                  ) : (
                    <h3 className="text-xl font-bold tracking-tight text-rose-700 dark:text-rose-400 tabular-nums mt-1.5">
                      {Number(summary?.TotalFailed ?? 0).toLocaleString('en-IN')}
                    </h3>
                  )}
                  <p className="text-[11px] text-muted-foreground mt-1 truncate">
                    {Number(summary?.TotalCreated ?? 0).toLocaleString('en-IN')} initiated / created
                  </p>
                </div>
                <div className="h-8 w-8 rounded-lg bg-rose-50 dark:bg-rose-950/50 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
                  <XCircle className="h-4 w-4" />
                </div>
              </div>
            </CardContent>
          </Card>

          {/* 5. Total Revenue */}
          <Card
            title={summary ? formatFullInr(summary.TotalRevenue) : undefined}
            className="border-slate-200/80 dark:border-slate-800 bg-card shadow-[0_1px_2px_rgba(15,23,42,0.04)]"
          >
            <CardContent className="p-4">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground truncate">
                    Total Revenue
                  </p>
                  {initialLoading && !summary ? (
                    <div className="h-7 w-20 bg-muted animate-pulse rounded mt-1.5" />
                  ) : (
                    <h3 className="text-xl font-bold tracking-tight text-emerald-700 dark:text-emerald-400 tabular-nums mt-1.5">
                      {formatCompactInr(summary?.TotalRevenue ?? 0)}
                    </h3>
                  )}
                  <p className="text-[11px] text-muted-foreground mt-1 truncate">
                    {totalSuccess.toLocaleString('en-IN')} paid orders
                  </p>
                </div>
                <div className="h-8 w-8 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                  <IndianRupee className="h-4 w-4" />
                </div>
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {/* Action Toolbar, Search & Expandable Filter Panel */}
      <Card className="border-slate-200/80 dark:border-slate-800 bg-card shadow-none hover:shadow-none">
        <CardContent className="p-3.5 space-y-3">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
            {/* Left: Search Form + Filters Toggle + Clear */}
            <div className="flex flex-wrap items-center gap-2 flex-1">
              <form onSubmit={handleSearchSubmit} className="flex items-center gap-1.5 flex-1 min-w-[260px] max-w-md">
                <div className="relative flex-1">
                  <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground pointer-events-none" />
                  <Input
                    type="text"
                    value={searchInput}
                    onChange={(e) => setSearchInput(e.target.value)}
                    placeholder="Search Email, Phone, Order ID, Payment ID..."
                    className="h-9 pl-8 pr-8 text-xs bg-background"
                  />
                  {searchInput && (
                    <button
                      type="button"
                      onClick={handleClearSearchInput}
                      title="Clear search"
                      className="absolute right-2 top-1/2 -translate-y-1/2 p-0.5 rounded text-muted-foreground hover:text-foreground hover:bg-muted"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
                <Button type="submit" size="sm" className="h-9 px-3.5 text-xs font-medium bg-blue-600 hover:bg-blue-700 text-white">
                  Search
                </Button>
              </form>

              <Button
                type="button"
                variant={showFilters || activeFilterCount > 0 ? 'default' : 'outline'}
                size="sm"
                onClick={() => setShowFilters((v) => !v)}
                className={cn(
                  'h-9 gap-1.5 text-xs',
                  showFilters || activeFilterCount > 0
                    ? 'bg-indigo-600 hover:bg-indigo-700 text-white'
                    : ''
                )}
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
                Filters
                {activeFilterCount > 0 && (
                  <span className="ml-0.5 px-1.5 py-0.2 rounded-full bg-white/25 text-[10px] font-bold">
                    {activeFilterCount}
                  </span>
                )}
              </Button>

              {hasAnyActiveFilterOrSearch && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={handleClearAllFilters}
                  className="h-9 px-2.5 text-xs bg-rose-50 text-rose-600 border border-rose-200 hover:bg-rose-100 hover:text-rose-700 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800/60 gap-1"
                >
                  <X className="h-3.5 w-3.5" />
                  Clear Filters
                </Button>
              )}
            </div>

            {/* Right: Create Custom Link, Export & Sync Actions */}
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {canCreateCustomLink && (
                <Link href="/custom-payment-links?create=1">
                  <Button
                    type="button"
                    size="sm"
                    className="h-9 gap-1.5 text-xs font-semibold bg-slate-900 hover:bg-slate-800 text-white dark:bg-slate-100 dark:hover:bg-slate-200 dark:text-slate-900"
                  >
                    <Link2 className="h-3.5 w-3.5" />
                    Create Custom Payment Link
                  </Button>
                </Link>
              )}

              {canExport && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleExportExcel}
                  disabled={isExporting}
                  className="h-9 gap-1.5 text-xs border-emerald-600/35 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/25"
                >
                  {isExporting ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Download className="h-3.5 w-3.5" />
                  )}
                  {selectedIds.length > 0
                    ? `Export Selected (${selectedIds.length})`
                    : 'Export to Excel'}
                </Button>
              )}

              {canSync && (
                <Button
                  type="button"
                  size="sm"
                  onClick={handleSyncLatest}
                  disabled={isSyncing}
                  className="h-9 gap-1.5 text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white"
                >
                  <RefreshCw className={cn('h-3.5 w-3.5', isSyncing && 'animate-spin')} />
                  {isSyncing ? 'Syncing All Accounts...' : 'Sync Latest'}
                </Button>
              )}
            </div>
          </div>

          {/* Expandable Filter Panel */}
          {showFilters && (
            <div className="pt-3 border-t border-border/70 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7 gap-2.5">
              {/* Quick Date Preset */}
              <div className="space-y-1">
                <label className="text-[11px] font-medium text-muted-foreground">Quick Date</label>
                <Select value={datePreset === 'custom' ? 'all' : datePreset} onValueChange={handleDatePresetChange}>
                  <SelectTrigger className="h-8 text-xs bg-background">
                    <SelectValue placeholder="All Days" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Days</SelectItem>
                    <SelectItem value="today">Today</SelectItem>
                    <SelectItem value="yesterday">Yesterday</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              {/* Gateway */}
              <div className="space-y-1">
                <label className="text-[11px] font-medium text-muted-foreground">Gateway</label>
                <Select
                  value={gatewayFilter}
                  onValueChange={(v) => {
                    setGatewayFilter(v);
                    setPage(1);
                  }}
                >
                  <SelectTrigger className="h-8 text-xs bg-background">
                    <SelectValue placeholder="All Gateways" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ALL">All Gateways</SelectItem>
                    {gateways.map((gw) => (
                      <SelectItem key={gw.id} value={gw.id}>
                        {gw.id} {!gw.configured ? '(Unconfigured)' : ''}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              {/* Status */}
              <div className="space-y-1">
                <label className="text-[11px] font-medium text-muted-foreground">Status</label>
                <Select
                  value={statusFilter}
                  onValueChange={(v) => {
                    setStatusFilter(v);
                    setPage(1);
                  }}
                >
                  <SelectTrigger className="h-8 text-xs bg-background">
                    <SelectValue placeholder="All Statuses" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ALL">All Statuses</SelectItem>
                    <SelectItem value="captured">Captured</SelectItem>
                    <SelectItem value="failed">Failed</SelectItem>
                    <SelectItem value="refunded">Refunded</SelectItem>
                    <SelectItem value="created">Created</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              {/* From Date */}
              <div className="space-y-1">
                <label className="text-[11px] font-medium text-muted-foreground">From Date</label>
                <Input
                  type="date"
                  value={fromDate}
                  onChange={(e) => {
                    setFromDate(e.target.value);
                    setPage(1);
                  }}
                  className="h-8 text-xs bg-background"
                />
              </div>

              {/* To Date */}
              <div className="space-y-1">
                <label className="text-[11px] font-medium text-muted-foreground">To Date</label>
                <Input
                  type="date"
                  value={toDate}
                  onChange={(e) => {
                    setToDate(e.target.value);
                    setPage(1);
                  }}
                  className="h-8 text-xs bg-background"
                />
              </div>

              {/* Min Amount */}
              <div className="space-y-1">
                <label className="text-[11px] font-medium text-muted-foreground">Min Amount (₹)</label>
                <Input
                  type="number"
                  min="0"
                  placeholder="0"
                  value={minAmountInput}
                  onChange={(e) => setMinAmountInput(e.target.value)}
                  className="h-8 text-xs font-mono bg-background"
                />
              </div>

              {/* Max Amount */}
              <div className="space-y-1">
                <label className="text-[11px] font-medium text-muted-foreground">Max Amount (₹)</label>
                <Input
                  type="number"
                  min="0"
                  placeholder="Any"
                  value={maxAmountInput}
                  onChange={(e) => setMaxAmountInput(e.target.value)}
                  className="h-8 text-xs font-mono bg-background"
                />
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Main Data Table Card */}
      <Card className="relative overflow-hidden border-slate-200/80 dark:border-slate-800 bg-card shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
        {/* Subtle top progress bar during background refetch / sync */}
        {(isFetching || isSyncing) && (
          <div className="absolute top-0 left-0 right-0 h-0.5 bg-blue-100 dark:bg-blue-950 overflow-hidden z-20">
            <div className="h-full w-full bg-blue-600 animate-pulse" />
          </div>
        )}

        <div ref={tableScrollRef} className="overflow-x-auto h-[calc(100vh-175px)] min-h-[60vh] overflow-y-auto">
          <table className="w-full text-xs text-left border-collapse">
            <thead className="sticky top-0 z-10 bg-slate-50/95 dark:bg-slate-900/95 backdrop-blur-xs border-b border-border/80 text-[11px] uppercase tracking-wider text-muted-foreground">
              <tr>
                <th className="w-10 px-3 py-3 text-center">
                  <input
                    ref={masterCheckboxRef}
                    type="checkbox"
                    checked={allPageSelected}
                    onChange={toggleSelectAllPage}
                    disabled={rows.length === 0}
                    aria-label="Select all rows on current page"
                    className="h-3.5 w-3.5 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 cursor-pointer"
                  />
                </th>
                <th className="px-3.5 py-3 font-semibold whitespace-nowrap">Gateway</th>
                <th className="px-3.5 py-3 font-semibold whitespace-nowrap">Payment &amp; Order ID</th>
                <th className="px-3.5 py-3 font-semibold whitespace-nowrap">Amount</th>
                <th className="px-3.5 py-3 font-semibold whitespace-nowrap">Customer Contact</th>
                <th className="px-3.5 py-3 font-semibold whitespace-nowrap">Status</th>
                <th className="px-3.5 py-3 font-semibold whitespace-nowrap">Date &amp; Time</th>
                <th className="px-3.5 py-3 font-semibold text-right whitespace-nowrap">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60">
              {initialLoading && rows.length === 0 ? (
                Array.from({ length: 8 }).map((_, idx) => (
                  <tr key={idx}>
                    <td colSpan={8} className="px-4 py-3.5">
                      <div className="h-5 bg-muted/60 animate-pulse rounded w-full" />
                    </td>
                  </tr>
                ))
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-16 text-center">
                    <div className="flex flex-col items-center justify-center space-y-2 text-muted-foreground">
                      <CreditCard className="h-8 w-8 opacity-40" />
                      <p className="text-sm font-medium text-foreground">No payment logs found</p>
                      <p className="text-xs max-w-sm">
                        Try clearing filters, adjusting the date range, or clicking Sync Latest to fetch new transactions.
                      </p>
                    </div>
                  </td>
                </tr>
              ) : (
                rows.map((row) => {
                  const isSelected = selectedIds.includes(row.Id);
                  const statusKey = String(row.Status || '').toLowerCase().trim();
                  const statusStyle = STATUS_PILL_MAP[statusKey] || {
                    pill: 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
                    dot: 'bg-slate-400',
                  };

                  const customerName = resolveCustomerName(row);
                  const { dateStr, timeStr } = formatPaymentDateParts(row.PaymentDate || row.CreatedAt);

                  return (
                    <tr
                      key={row.Id}
                      className={cn(
                        'transition-colors hover:bg-slate-50/80 dark:hover:bg-slate-900/50',
                        isSelected && 'bg-indigo-50/40 dark:bg-indigo-950/20'
                      )}
                    >
                      {/* Checkbox */}
                      <td className="px-3 py-3 text-center align-middle">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => toggleRowSelect(row.Id)}
                          aria-label={`Select payment ${row.PaymentId || row.Id}`}
                          className="h-3.5 w-3.5 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 cursor-pointer"
                        />
                      </td>

                      {/* Gateway */}
                      <td className="px-3.5 py-3.5 align-middle whitespace-nowrap">
                        <span className="inline-flex items-center px-3 py-1 rounded-lg border border-blue-200/80 bg-blue-50/70 text-blue-700 dark:border-blue-800/70 dark:bg-blue-950/50 dark:text-blue-300 text-[12px] font-semibold">
                          {row.Gateway || '-'}
                        </span>
                      </td>

                      {/* Payment & Order ID */}
                      <td className="px-3.5 py-3.5 align-middle whitespace-nowrap">
                        <div className="flex flex-col gap-0.5">
                          <div className="group/copy flex items-center gap-1.5">
                            <span className="font-semibold text-slate-800 dark:text-slate-100 text-[13px] tracking-[-0.01em]">
                              {row.PaymentId || '-'}
                            </span>
                            {row.PaymentId && (
                              <button
                                type="button"
                                onClick={() => handleCopy(row.PaymentId, `pay:${row.Id}`, 'Payment ID')}
                                title="Copy Payment ID"
                                className="opacity-0 group-hover/copy:opacity-100 focus:opacity-100 p-0.5 rounded hover:bg-muted text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 transition-opacity"
                              >
                                {copiedKey === `pay:${row.Id}` ? (
                                  <Check className="h-3.5 w-3.5 text-emerald-600" />
                                ) : (
                                  <Copy className="h-3.5 w-3.5" />
                                )}
                              </button>
                            )}
                          </div>
                          {row.OrderId && (
                            <div className="group/order flex items-center gap-1.5 text-[11.5px] font-normal text-slate-400 dark:text-slate-500">
                              <span>{row.OrderId}</span>
                              <button
                                type="button"
                                onClick={() => handleCopy(row.OrderId, `ord:${row.Id}`, 'Order ID')}
                                title="Copy Order ID"
                                className="opacity-0 group-hover/order:opacity-100 focus:opacity-100 p-0.5 rounded hover:bg-muted text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 transition-opacity"
                              >
                                {copiedKey === `ord:${row.Id}` ? (
                                  <Check className="h-3 w-3 text-emerald-600" />
                                ) : (
                                  <Copy className="h-3 w-3" />
                                )}
                              </button>
                            </div>
                          )}
                        </div>
                      </td>

                      {/* Amount + Method */}
                      <td className="px-3.5 py-3.5 align-middle whitespace-nowrap">
                        <div className="flex flex-col items-start gap-0.5">
                          <span className="font-bold tabular-nums text-[14px] text-slate-900 dark:text-slate-100">
                            <span className="text-emerald-600 dark:text-emerald-400 mr-0.5">₹</span>
                            {formatAmountDigits(row.Amount)}
                          </span>
                          {row.Method && (
                            <span className="text-[10.5px] font-medium uppercase tracking-wide text-slate-400 dark:text-slate-500 leading-none">
                              {row.Method}
                            </span>
                          )}
                        </div>
                      </td>

                      {/* Customer Contact */}
                      <td className="px-3.5 py-3.5 align-middle">
                        <div className="flex flex-col gap-1 min-w-[205px]">
                          {customerName && (
                            <div className="group/cn flex items-center gap-1.5 text-[13px]">
                              <User className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                              <span className="font-semibold text-slate-900 dark:text-slate-100 truncate max-w-[220px]">
                                {customerName}
                              </span>
                              <button
                                type="button"
                                onClick={() => handleCopy(customerName, `cname:${row.Id}`, 'Customer Name')}
                                title="Copy Name"
                                className="opacity-0 group-hover/cn:opacity-100 focus:opacity-100 p-0.5 rounded hover:bg-muted text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 transition-opacity"
                              >
                                {copiedKey === `cname:${row.Id}` ? (
                                  <Check className="h-3.5 w-3.5 text-emerald-600" />
                                ) : (
                                  <Copy className="h-3.5 w-3.5" />
                                )}
                              </button>
                            </div>
                          )}
                          {row.CustomerEmail && (
                            <div className="group/em flex items-center gap-1.5 text-[12.5px] font-normal text-slate-600 dark:text-slate-300">
                              <Mail className="h-3.5 w-3.5 text-blue-500 shrink-0" />
                              <span className="truncate max-w-[220px]">{row.CustomerEmail}</span>
                              <button
                                type="button"
                                onClick={() => handleCopy(row.CustomerEmail, `email:${row.Id}`, 'Email')}
                                title="Copy Email"
                                className="opacity-0 group-hover/em:opacity-100 focus:opacity-100 p-0.5 rounded hover:bg-muted text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 transition-opacity"
                              >
                                {copiedKey === `email:${row.Id}` ? (
                                  <Check className="h-3.5 w-3.5 text-emerald-600" />
                                ) : (
                                  <Copy className="h-3.5 w-3.5" />
                                )}
                              </button>
                            </div>
                          )}
                          {row.CustomerContact && (
                            <div className="group/ph flex items-center gap-1.5 text-[12.5px] font-normal text-slate-600 dark:text-slate-300">
                              <Phone className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                              <span>{row.CustomerContact}</span>
                              <button
                                type="button"
                                onClick={() => handleCopy(row.CustomerContact, `phone:${row.Id}`, 'Phone')}
                                title="Copy Phone"
                                className="opacity-0 group-hover/ph:opacity-100 focus:opacity-100 p-0.5 rounded hover:bg-muted text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 transition-opacity"
                              >
                                {copiedKey === `phone:${row.Id}` ? (
                                  <Check className="h-3.5 w-3.5 text-emerald-600" />
                                ) : (
                                  <Copy className="h-3.5 w-3.5" />
                                )}
                              </button>
                            </div>
                          )}
                          {!customerName && !row.CustomerEmail && !row.CustomerContact && (
                            <span className="text-muted-foreground">-</span>
                          )}
                        </div>
                      </td>

                      {/* Status */}
                      <td className="px-3.5 py-3.5 align-middle whitespace-nowrap">
                        <span
                          className={cn(
                            'inline-flex items-center gap-1.5 px-3 py-1 rounded-full border text-[12px] font-semibold lowercase',
                            statusStyle.pill
                          )}
                        >
                          <span className={cn('h-1.5 w-1.5 rounded-full shrink-0', statusStyle.dot)} />
                          {row.Status || 'unknown'}
                        </span>
                      </td>

                      {/* Date & Time */}
                      <td className="px-3.5 py-3.5 align-middle whitespace-nowrap">
                        <div className="flex flex-col leading-tight gap-0.5">
                          <span className="text-[12.5px] font-medium text-slate-700 dark:text-slate-200">{dateStr}</span>
                          {timeStr && (
                            <span className="text-[11.5px] font-normal text-slate-400 dark:text-slate-500">
                              {timeStr}
                            </span>
                          )}
                        </div>
                      </td>

                      {/* Actions */}
                      <td className="px-3.5 py-3.5 align-middle text-right whitespace-nowrap">
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => setRawModalRow(row)}
                          className="h-7 px-3 rounded-full bg-blue-50/80 hover:bg-blue-100 text-blue-600 hover:text-blue-700 border border-blue-200/70 dark:bg-blue-950/50 dark:hover:bg-blue-950/80 dark:text-blue-300 dark:border-blue-800/60 text-[12px] font-semibold gap-1.5"
                        >
                          <Eye className="h-3.5 w-3.5" />
                          View Raw
                        </Button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Footer */}
        <div className="px-4 py-3 border-t border-border/70 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs bg-muted/15">
          <div className="text-muted-foreground">
            Displaying <strong className="text-foreground tabular-nums">{startRecord.toLocaleString('en-IN')}</strong> –{' '}
            <strong className="text-foreground tabular-nums">{endRecord.toLocaleString('en-IN')}</strong> of{' '}
            <strong className="text-foreground tabular-nums">{totalRecords.toLocaleString('en-IN')}</strong> transactions
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-1.5">
              <span className="text-muted-foreground">Rows per page:</span>
              <Select
                value={String(limit)}
                onValueChange={(v) => {
                  setLimit(Number(v));
                  setPage(1);
                }}
              >
                <SelectTrigger className="h-8 w-[72px] text-xs bg-background">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="20">20</SelectItem>
                  <SelectItem value="50">50</SelectItem>
                  <SelectItem value="100">100</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="flex items-center gap-1">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={page <= 1 || isFetching}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="h-8 px-2 text-xs gap-1"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
                Prev
              </Button>

              {visiblePageNumbers.map((pg) => (
                <Button
                  key={pg}
                  type="button"
                  variant={pg === page ? 'default' : 'outline'}
                  size="sm"
                  disabled={isFetching}
                  onClick={() => setPage(pg)}
                  className={cn(
                    'h-8 w-8 p-0 text-xs tabular-nums',
                    pg === page && 'bg-indigo-600 hover:bg-indigo-700 text-white'
                  )}
                >
                  {pg}
                </Button>
              ))}

              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={page >= totalPages || isFetching}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="h-8 px-2 text-xs gap-1"
              >
                Next
                <ChevronRight className="h-3.5 w-3.5" />
              </Button>
            </div>
          </div>
        </div>
      </Card>

      {/* View Raw Payload Modal */}
      <Dialog open={!!rawModalRow} onOpenChange={(open) => !open && setRawModalRow(null)}>
        <DialogContent className="max-w-2xl max-h-[85vh] flex flex-col">
          <DialogHeader className="pb-2 border-b">
            <div className="flex items-center justify-between gap-2 pr-6">
              <div className="flex items-center gap-2">
                <div className="h-8 w-8 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 flex items-center justify-center">
                  <Code2 className="h-4 w-4" />
                </div>
                <div>
                  <DialogTitle className="text-base font-bold">
                    Raw Gateway Payload
                  </DialogTitle>
                  <DialogDescription className="text-xs font-mono">
                    {rawModalRow?.Gateway} &bull; {rawModalRow?.PaymentId || rawModalRow?.OrderId || `ID #${rawModalRow?.Id}`}
                  </DialogDescription>
                </div>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleCopyRawJson}
                className="h-8 gap-1.5 text-xs"
              >
                {copiedRaw ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                {copiedRaw ? 'Copied' : 'Copy JSON'}
              </Button>
            </div>
          </DialogHeader>

          <div className="flex-1 overflow-auto rounded-lg border bg-slate-950 text-slate-100 p-4 mt-2">
            <pre className="text-[11px] font-mono leading-relaxed whitespace-pre-wrap break-all">
              {parsedModalRawJson}
            </pre>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
