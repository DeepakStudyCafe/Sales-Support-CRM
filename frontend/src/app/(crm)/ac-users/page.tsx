"use client";

import React, { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { PageHeader } from '@/components/layout/PageHeader';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { LoadingSpinner } from '@/components/shared/LoadingSpinner';
import { AccessRestrictedCard } from '@/components/external/AccessRestrictedCard';
import { ExternalPlan } from '@/components/external/UserMembershipModals';
import {
  copyToClipboard,
  formatInrAmount,
  formatIstDate,
  getIstDateIso,
} from '@/components/external/externalFormat';
import { useAuth } from '@/contexts/AuthContext';
import { usePersistedTableScroll, useUrlPageState } from '@/hooks/useUrlPageState';
import api from '@/services/api';
import { cn } from '@/lib/utils';
import { toast } from 'sonner';
import {
  Search,
  X,
  SlidersHorizontal,
  Download,
  UserPlus,
  RefreshCw,
  Copy,
  Check,
  Mail,
  Phone,
  Eye,
  Pencil,
  ChevronLeft,
  ChevronRight,
  Loader2,
  FileText,
  Landmark,
  Sparkles,
  Clock,
  Star,
  ShieldCheck,
} from 'lucide-react';

interface UserPaymentItem {
  Id: number;
  Gateway: string;
  PaymentId?: string | null;
  OrderId?: string | null;
  Amount: number;
  Currency?: string | null;
  Status: string;
  PaymentDate?: string | null;
  Method?: string | null;
}

interface ExternalUserRecord {
  UserID: string | number;
  Username: string;
  FullName?: string | null;
  Email?: string | null;
  Mobile?: string | null;
  IsPremium: boolean | number;
  IsActive: boolean | number;
  AllowedDeviceLimit?: number | null;
  TrialExpiryDate?: string | null;
  LastLogin?: string | null;
  CreatedAt?: string | null;
  PlanID?: string | number | null;
  PlanName?: string | null;
  DeviceCount?: number | null;
  GrantorName?: string | null;
  PDFScanned?: number | null;
  PDFScannedLimit?: number | null;
  BankPDFScanned?: number | null;
  BankPDFScannedLimit?: number | null;
  BankPDFPlumberScanned?: number | null;
  RazorpayPaymentID?: string | null;
  Profession?: string | null;
  State?: string | null;
  ReferralCode?: string | null;
  MyReferralCode?: string | null;
  IsTrialExtended?: boolean | number;
  TrialExtendedCount?: number | null;
  IsPartialPayment?: boolean | number;
  PartialPaymentDetails?: string | null;
  IsExpired?: boolean | number;
  DaysRemaining?: number | null;
  Payments?: UserPaymentItem[];
}

const AVATAR_COLORS = [
  'bg-blue-500',
  'bg-emerald-500',
  'bg-sky-500',
  'bg-teal-500',
  'bg-indigo-500',
  'bg-violet-500',
];

const QUICK_SCAN_PILLS: Array<{ id: string; label: string }> = [
  { id: 'all', label: 'All Scans' },
  { id: 'bank', label: 'Bank Scans (>0)' },
  { id: 'plumber', label: 'Plumber Scans (>0)' },
  { id: 'pdf', label: 'PDF Scans (>0)' },
  { id: 'any', label: 'Any Active (>0)' },
  { id: 'bank_reached', label: 'Bank Limit Reached' },
  { id: 'pdf_reached', label: 'PDF Limit Reached' },
  { id: 'zero', label: 'Zero Scans' },
  { id: 'high', label: 'Top Usage' },
];

function getAvatarBg(id: string | number): string {
  const num = String(id)
    .split('')
    .reduce((acc, ch) => acc + ch.charCodeAt(0), 0);
  return AVATAR_COLORS[num % AVATAR_COLORS.length];
}

function formatShortPaymentDate(raw?: string | null): string {
  if (!raw) return '-';
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return String(raw);
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: '2-digit',
  }).format(d);
}

function getPaymentStatusMeta(status?: string | null): { dot: string; badge: string; label: string } {
  const s = String(status || '').toLowerCase();
  if (s === 'captured' || s === 'success') {
    return {
      dot: 'bg-emerald-500',
      badge: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300',
      label: status || 'Captured',
    };
  }
  if (s === 'failed') {
    return {
      dot: 'bg-rose-500',
      badge: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300',
      label: status || 'Failed',
    };
  }
  if (s === 'refunded') {
    return {
      dot: 'bg-amber-500',
      badge: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300',
      label: status || 'Refunded',
    };
  }
  if (s === 'authorized') {
    return {
      dot: 'bg-sky-500',
      badge: 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/50 dark:text-sky-300',
      label: status || 'Authorized',
    };
  }
  return {
    dot: 'bg-slate-400',
    badge: 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300',
    label: status || 'Created',
  };
}

export default function ExternalUsersPage() {
  const { isLoading: authLoading, hasPermission } = useAuth();
  const canView = hasPermission('external-users', 'all', 'view');
  const canCreate = hasPermission('external-users', 'all', 'create');
  const canEdit = hasPermission('external-users', 'all', 'edit');
  const canExport = hasPermission('external-users', 'all', 'export');

  const [users, setUsers] = useState<ExternalUserRecord[]>([]);
  const [plans, setPlans] = useState<ExternalPlan[]>([]);
  const [grantors, setGrantors] = useState<string[]>([]);
  const { pagination, setPagination, urlReady } = useUrlPageState(20, 'pageSize');
  const page = pagination.page;
  const pageSize = pagination.limit;
  const setPage = useCallback(
    (val: number | ((p: number) => number)) =>
      setPagination((prev) => ({
        ...prev,
        page: typeof val === 'function' ? val(prev.page) : val,
      })),
    [setPagination]
  );
  const setPageSize = useCallback(
    (val: number) => setPagination((prev) => ({ ...prev, limit: val })),
    [setPagination]
  );
  const [totalPages, setTotalPages] = useState<number>(1);
  const [totalRecords, setTotalRecords] = useState<number>(0);

  // Filters
  const [searchInput, setSearchInput] = useState<string>('');
  const [appliedSearch, setAppliedSearch] = useState<string>('');
  const [showFilters, setShowFilters] = useState<boolean>(false);
  const [datePreset, setDatePreset] = useState<'all' | 'today' | 'yesterday' | 'custom'>('all');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [planFilter, setPlanFilter] = useState<string>('all');
  const [paymentTypeFilter, setPaymentTypeFilter] = useState<string>('all');
  const [grantedByFilter, setGrantedByFilter] = useState<string>('all');
  const [pdfScanFilter, setPdfScanFilter] = useState<string>('all');
  const [fromDate, setFromDate] = useState<string>('');
  const [toDate, setToDate] = useState<string>('');

  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isExporting, setIsExporting] = useState<boolean>(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const tableScrollRef = usePersistedTableScroll('ac-users', page, !isLoading && users.length > 0);

  useEffect(() => {
    const t = getIstDateIso(0);
    const y = getIstDateIso(-1);
    if (!fromDate && !toDate) setDatePreset('all');
    else if (fromDate === t && toDate === t) setDatePreset('today');
    else if (fromDate === y && toDate === y) setDatePreset('yesterday');
    else setDatePreset('custom');
  }, [fromDate, toDate]);

  const handleDatePreset = (val: string) => {
    if (val === 'all') {
      setFromDate('');
      setToDate('');
      setDatePreset('all');
    } else if (val === 'today') {
      const t = getIstDateIso(0);
      setFromDate(t);
      setToDate(t);
      setDatePreset('today');
    } else if (val === 'yesterday') {
      const y = getIstDateIso(-1);
      setFromDate(y);
      setToDate(y);
      setDatePreset('yesterday');
    }
    setPage(1);
  };

  useEffect(() => {
    if (authLoading || !canView) return;
    api
      .get('/external-users/plans')
      .then((res) => {
        const list = Array.isArray(res.data?.data) ? res.data.data : [];
        setPlans(list);
      })
      .catch(() => {});
  }, [authLoading, canView]);

  const buildParams = useCallback(
    (includePaging = true) => {
      const params: Record<string, any> = {};
      if (includePaging) {
        params.page = page;
        params.pageSize = pageSize;
      }
      if (appliedSearch.trim()) params.search = appliedSearch.trim();
      if (statusFilter !== 'all') params.status = statusFilter;
      if (planFilter !== 'all') params.plan = planFilter;
      if (paymentTypeFilter !== 'all') params.paymentType = paymentTypeFilter;
      if (grantedByFilter !== 'all') params.grantedBy = grantedByFilter;
      if (pdfScanFilter !== 'all') params.pdfScan = pdfScanFilter;
      if (fromDate) params.fromDate = fromDate;
      if (toDate) params.toDate = toDate;
      return params;
    },
    [
      page,
      pageSize,
      appliedSearch,
      statusFilter,
      planFilter,
      paymentTypeFilter,
      grantedByFilter,
      pdfScanFilter,
      fromDate,
      toDate,
    ]
  );

  const fetchUsers = useCallback(async (opts?: { silent?: boolean }) => {
    if (authLoading || !canView || !urlReady) return;
    if (!opts?.silent) setIsLoading(true);
    try {
      const res = await api.get('/external-users', { params: buildParams(true) });
      if (res.data?.success) {
        setUsers(Array.isArray(res.data.data) ? res.data.data : []);
        const pg = res.data.pagination || {};
        setTotalRecords(Number(pg.total ?? 0));
        setTotalPages(Math.max(1, Number(pg.totalPages ?? 1)));
        if (Array.isArray(res.data.grantors)) {
          setGrantors(
            res.data.grantors
              .map((g: any) => (typeof g === 'string' ? g : g?.name || g?.GrantorName || ''))
              .filter(Boolean)
          );
        }
      }
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to load users');
    } finally {
      if (!opts?.silent) setIsLoading(false);
    }
  }, [authLoading, canView, urlReady, buildParams]);

  useEffect(() => {
    fetchUsers();
  }, [fetchUsers]);

  const handleCopy = async (text: string | null | undefined, key: string, label: string) => {
    if (await copyToClipboard(text)) {
      setCopiedKey(key);
      toast.success(`${label} copied`);
      setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1400);
    }
  };

  const handleExportExcel = async () => {
    if (!canExport || isExporting) return;
    setIsExporting(true);
    try {
      const res = await api.get('/external-users/export/excel', {
        params: buildParams(false),
        responseType: 'blob',
      });
      const blob = new Blob([res.data], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `automationcafe_users_${getIstDateIso(0)}.xlsx`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      window.URL.revokeObjectURL(url);
      toast.success('Users exported to Excel');
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to export users');
    } finally {
      setIsExporting(false);
    }
  };

  const handleClearFilters = () => {
    setSearchInput('');
    setAppliedSearch('');
    setDatePreset('all');
    setStatusFilter('all');
    setPlanFilter('all');
    setPaymentTypeFilter('all');
    setGrantedByFilter('all');
    setPdfScanFilter('all');
    setFromDate('');
    setToDate('');
    setPage(1);
  };

  if (authLoading) {
    return (
      <div className="py-24 flex justify-center">
        <LoadingSpinner size="lg" text="Verifying permissions..." />
      </div>
    );
  }

  if (!canView) {
    return <AccessRestrictedCard moduleLabel="User Management" />;
  }

  const activeFilterCount = [
    statusFilter !== 'all',
    planFilter !== 'all',
    paymentTypeFilter !== 'all',
    grantedByFilter !== 'all',
    pdfScanFilter !== 'all',
    Boolean(fromDate),
    Boolean(toDate),
  ].filter(Boolean).length;

  const hasAnyFilter = activeFilterCount > 0 || Boolean(appliedSearch.trim());
  const startRec = totalRecords === 0 ? 0 : (page - 1) * pageSize + 1;
  const endRec = Math.min(page * pageSize, totalRecords);

  const visiblePageNumbers = (() => {
    const pages: number[] = [];
    let start = Math.max(1, page - 2);
    const end = Math.min(totalPages, start + 4);
    start = Math.max(1, end - 4);
    for (let i = start; i <= end; i++) pages.push(i);
    return pages;
  })();

  return (
    <div className="space-y-4">
      <PageHeader
        title="User Management"
        subtitle={`AutomationCafe user directory, payments, scan quotas, and memberships (${totalRecords.toLocaleString('en-IN')} total)`}
        breadcrumbs={[{ label: 'User Management' }]}
        actions={
          <div className="flex items-center gap-2 flex-wrap">
            {canExport && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleExportExcel}
                disabled={isExporting}
                className="h-9 gap-1.5 text-xs border-emerald-600/35 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/25"
              >
                {isExporting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
                Export
              </Button>
            )}
            <Button type="button" variant="outline" size="sm" onClick={() => fetchUsers()} className="h-9 gap-1.5 text-xs">
              <RefreshCw className={cn('h-3.5 w-3.5', isLoading && 'animate-spin')} />
              Refresh
            </Button>
            {canCreate && (
              <Link href="/ac-users/create">
                <Button size="sm" className="h-9 gap-1.5 text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white">
                  <UserPlus className="h-3.5 w-3.5" />
                  Add User
                </Button>
              </Link>
            )}
          </div>
        }
      />

      {/* Top Search & Filter Bar */}
      <Card className="border-slate-200/80 dark:border-slate-800 bg-card shadow-none hover:shadow-none">
        <CardContent className="p-3.5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2 flex-1">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  setPage(1);
                  setAppliedSearch(searchInput.trim());
                }}
                className="flex items-center gap-1.5 flex-1 min-w-[260px] max-w-md"
              >
                <div className="relative flex-1">
                  <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground pointer-events-none" />
                  <Input
                    value={searchInput}
                    onChange={(e) => setSearchInput(e.target.value)}
                    placeholder="Search Username, Full Name, Email, Mobile, Profession, Referral..."
                    className="h-9 pl-8 pr-8 text-xs bg-background"
                  />
                  {searchInput && (
                    <button
                      type="button"
                      onClick={() => {
                        setSearchInput('');
                        if (appliedSearch) {
                          setAppliedSearch('');
                          setPage(1);
                        }
                      }}
                      className="absolute right-2 top-1/2 -translate-y-1/2 p-0.5 rounded text-muted-foreground hover:text-foreground"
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
                  (showFilters || activeFilterCount > 0) && 'bg-indigo-600 hover:bg-indigo-700 text-white'
                )}
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
                Filters
                {activeFilterCount > 0 && (
                  <span className="ml-0.5 px-1.5 rounded-full bg-white/25 text-[10px] font-bold">
                    {activeFilterCount}
                  </span>
                )}
              </Button>

              {hasAnyFilter && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={handleClearFilters}
                  className="h-9 px-2.5 text-xs bg-rose-50 text-rose-600 border border-rose-200 hover:bg-rose-100 gap-1"
                >
                  <X className="h-3.5 w-3.5" />
                  Clear Filters
                </Button>
              )}
            </div>
          </div>

          {showFilters && (
            <div className="pt-3 border-t border-border/70 space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-8 gap-2.5">
                <div className="space-y-1">
                  <label className="text-[11px] font-medium text-muted-foreground">Quick Date</label>
                  <Select value={datePreset === 'custom' ? 'all' : datePreset} onValueChange={handleDatePreset}>
                    <SelectTrigger className="h-8 text-xs bg-background">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">All Days</SelectItem>
                      <SelectItem value="today">Today</SelectItem>
                      <SelectItem value="yesterday">Yesterday</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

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
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">All Statuses</SelectItem>
                      <SelectItem value="active">Active Only</SelectItem>
                      <SelectItem value="banned">Banned Users</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-medium text-muted-foreground">Plan</label>
                  <Select
                    value={planFilter}
                    onValueChange={(v) => {
                      setPlanFilter(v);
                      setPage(1);
                    }}
                  >
                    <SelectTrigger className="h-8 text-xs bg-background">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">All Plans</SelectItem>
                      <SelectItem value="trial">Trial (Active)</SelectItem>
                      <SelectItem value="premium">Membership</SelectItem>
                      <SelectItem value="extended">Trial Extended</SelectItem>
                      <SelectItem value="expired">Expired</SelectItem>
                      <SelectItem value="expired_trial">Expired Trial</SelectItem>
                      <SelectItem value="expired_premium">Expired Membership</SelectItem>
                      {plans.map((p) => (
                        <SelectItem key={String(p.PlanID)} value={String(p.PlanID)}>
                          {p.PlanName}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-medium text-muted-foreground">Payment Type</label>
                  <Select
                    value={paymentTypeFilter}
                    onValueChange={(v) => {
                      setPaymentTypeFilter(v);
                      setPage(1);
                    }}
                  >
                    <SelectTrigger className="h-8 text-xs bg-background">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">All Payments</SelectItem>
                      <SelectItem value="full">Full</SelectItem>
                      <SelectItem value="partial">Partial</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-medium text-muted-foreground">Granted By</label>
                  <Select
                    value={grantedByFilter}
                    onValueChange={(v) => {
                      setGrantedByFilter(v);
                      setPage(1);
                    }}
                  >
                    <SelectTrigger className="h-8 text-xs bg-background">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">All Grantors</SelectItem>
                      {grantors.map((g) => (
                        <SelectItem key={g} value={g}>
                          {g}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-medium text-muted-foreground">Scan Quotas</label>
                  <Select
                    value={pdfScanFilter}
                    onValueChange={(v) => {
                      setPdfScanFilter(v);
                      setPage(1);
                    }}
                  >
                    <SelectTrigger className="h-8 text-xs bg-background">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">All Scans</SelectItem>
                      <SelectItem value="bank">Bank Scans (&gt;0)</SelectItem>
                      <SelectItem value="bank_reached">Bank Limit Reached</SelectItem>
                      <SelectItem value="bank_zero">Bank Zero Scans</SelectItem>
                      <SelectItem value="plumber">Plumber Scans (&gt;0)</SelectItem>
                      <SelectItem value="plumber_zero">Plumber Zero</SelectItem>
                      <SelectItem value="pdf">PDF Scans (&gt;0)</SelectItem>
                      <SelectItem value="pdf_reached">PDF Limit Reached</SelectItem>
                      <SelectItem value="pdf_zero">PDF Zero Scans</SelectItem>
                      <SelectItem value="any">Any Active (&gt;0)</SelectItem>
                      <SelectItem value="zero">Zero Scans</SelectItem>
                      <SelectItem value="high">Top Usage</SelectItem>
                      <SelectItem value="low">Low Usage</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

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
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] font-semibold text-muted-foreground mr-1">Quick Scans:</span>
                {QUICK_SCAN_PILLS.map((pill) => {
                  const active = pdfScanFilter === pill.id;
                  return (
                    <button
                      key={pill.id}
                      type="button"
                      onClick={() => {
                        setPdfScanFilter(pill.id);
                        setPage(1);
                      }}
                      className={cn(
                        'px-2.5 py-1 rounded-full border text-[11px] font-medium transition-colors',
                        active
                          ? 'bg-blue-600 text-white border-blue-600'
                          : 'bg-background hover:bg-muted text-foreground border-border'
                      )}
                    >
                      {pill.label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Main Table Card (Light Pastel Blue Header matching Screenshot 1) */}
      <Card className="relative overflow-hidden border-slate-200/80 dark:border-slate-800 bg-card shadow-none">
        {isLoading && (
          <div className="absolute top-0 left-0 right-0 h-0.5 bg-blue-100 dark:bg-blue-950 overflow-hidden z-20">
            <div className="h-full w-full bg-blue-600 animate-pulse" />
          </div>
        )}

        <div ref={tableScrollRef} className="overflow-x-auto h-[calc(100vh-145px)] min-h-[65vh] overflow-y-auto">
          <table className="w-full text-[13px] text-left border-collapse">
            <thead className="sticky top-0 z-10 bg-slate-50/95 dark:bg-slate-900/95 backdrop-blur-xs border-b border-slate-200/80 dark:border-slate-800 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              <tr>
                <th className="px-4 py-3.5 whitespace-nowrap">User</th>
                <th className="px-4 py-3.5 whitespace-nowrap">Payment</th>
                <th className="px-4 py-3.5 whitespace-nowrap">Contact</th>
                <th className="px-4 py-3.5 whitespace-nowrap">PDF Scans</th>
                <th className="px-4 py-3.5 whitespace-nowrap">Plan &amp; Grantor</th>
                <th className="px-4 py-3.5 whitespace-nowrap">Expiry Date</th>
                <th className="px-4 py-3.5 text-right whitespace-nowrap">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
              {users.length === 0 && !isLoading ? (
                <tr>
                  <td colSpan={7} className="px-4 py-16 text-center text-xs text-muted-foreground">
                    No users found matching your filters.
                  </td>
                </tr>
              ) : (
                users.map((u) => {
                  const payments = Array.isArray(u.Payments) ? u.Payments : [];
                  const visiblePayments = payments.slice(0, 3);
                  const extraPaymentsCount = Math.max(0, payments.length - 3);
                  const active = Boolean(u.IsActive);
                  const premium = Boolean(u.IsPremium);
                  const expired = Boolean(u.IsExpired);
                  const isLifetime = premium && !u.TrialExpiryDate;

                  const avatarInitial = String(u.FullName || u.Username || '?')
                    .trim()
                    .charAt(0)
                    .toUpperCase();

                  const planLabel = premium
                    ? u.PlanName || 'Premium'
                    : expired
                      ? 'Trial Expired'
                      : Boolean(u.IsTrialExtended)
                        ? 'Trial Extended'
                        : 'Free Trial';

                  return (
                    <tr
                      key={String(u.UserID)}
                      className={cn(
                        'transition-colors',
                        !active
                          ? 'bg-rose-50/55 hover:bg-rose-50/80 dark:bg-rose-950/25 dark:hover:bg-rose-950/35'
                          : 'hover:bg-slate-50/70 dark:hover:bg-slate-900/40'
                      )}
                    >
                      {/* 1. USER */}
                      <td className="px-4 py-3.5 align-middle">
                        <div className="flex items-center gap-3 min-w-[195px]">
                          <div className="relative shrink-0">
                            <div
                              className={cn(
                                'h-9 w-9 rounded-xl text-white flex items-center justify-center text-sm font-bold shadow-2xs',
                                getAvatarBg(u.UserID)
                              )}
                            >
                              {avatarInitial}
                            </div>
                            {!active && (
                              <span
                                title="Banned User"
                                className="absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full bg-rose-600 border-2 border-white dark:border-slate-950"
                              />
                            )}
                          </div>
                          <div className="flex flex-col min-w-0">
                            <div className="flex items-center gap-1.5">
                              <Link
                                href={`/ac-users/${u.UserID}`}
                                onClick={() => {
                                  try {
                                    sessionStorage.setItem('ac_users_return_url', window.location.pathname + window.location.search);
                                  } catch {}
                                }}
                                className="font-semibold text-[13.5px] text-slate-900 dark:text-slate-100 hover:text-blue-600 hover:underline truncate max-w-[165px]"
                              >
                                {u.FullName || u.Username}
                              </Link>
                              {!active && (
                                <span className="px-1.5 py-0.5 rounded bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300 text-[10px] font-bold">
                                  Banned
                                </span>
                              )}
                            </div>
                            <span className="text-[11.5px] text-slate-400 dark:text-slate-500">
                              #{u.UserID} &middot; @{u.Username}
                            </span>
                          </div>
                        </div>
                      </td>

                      {/* 2. PAYMENT */}
                      <td className="px-4 py-3.5 align-middle min-w-[235px]">
                        {payments.length === 0 ? (
                          <span className="text-xs text-slate-300 dark:text-slate-600">—</span>
                        ) : (
                          <div className="flex flex-col gap-1">
                            {visiblePayments.map((p) => {
                              const meta = getPaymentStatusMeta(p.Status);
                              return (
                                <div key={p.Id} className="flex items-center justify-between gap-3 text-[12px] whitespace-nowrap">
                                  <div className="flex items-center gap-1.5 min-w-0">
                                    <span className={cn('h-1.5 w-1.5 rounded-full shrink-0', meta.dot)} />
                                    <span className="font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                                      {formatInrAmount(p.Amount)}
                                    </span>
                                    {p.PaymentId && (
                                      <span className="text-slate-400 dark:text-slate-500 truncate max-w-[110px]" title={p.PaymentId}>
                                        {p.PaymentId}
                                      </span>
                                    )}
                                  </div>
                                  <span className="text-[11px] text-slate-400 dark:text-slate-500 tabular-nums shrink-0">
                                    {formatShortPaymentDate(p.PaymentDate)}
                                  </span>
                                </div>
                              );
                            })}
                            {extraPaymentsCount > 0 && (
                              <div className="relative group/pay inline-block">
                                <button
                                  type="button"
                                  className="text-left text-[11.5px] font-semibold text-blue-600 hover:underline dark:text-blue-400"
                                >
                                  +{extraPaymentsCount} more
                                </button>
                                <div className="hidden group-hover/pay:block group-focus-within/pay:block absolute left-0 top-full z-30 mt-1 w-96 rounded-xl border bg-popover p-3 shadow-xl space-y-2">
                                  <p className="text-xs font-semibold text-foreground border-b pb-1.5">
                                    All Payments ({payments.length})
                                  </p>
                                  <div className="max-h-60 overflow-y-auto space-y-2">
                                    {payments.map((p) => {
                                      const meta = getPaymentStatusMeta(p.Status);
                                      return (
                                        <div
                                          key={p.Id}
                                          className="flex items-center justify-between gap-2 text-[11.5px] py-1.5 border-b border-border/50 last:border-0"
                                        >
                                          <div className="space-y-0.5">
                                            <div className="flex items-center gap-1.5">
                                              <Badge variant="outline" className={cn('text-[10px] py-0 px-1.5', meta.badge)}>
                                                {meta.label}
                                              </Badge>
                                              <span className="font-bold text-foreground tabular-nums">
                                                {formatInrAmount(p.Amount)}
                                              </span>
                                            </div>
                                            <div className="text-[11px] text-muted-foreground">
                                              {p.PaymentId || '-'} &bull; {p.Gateway}
                                            </div>
                                          </div>
                                          <div className="text-right text-[11px] text-muted-foreground shrink-0">
                                            {formatShortPaymentDate(p.PaymentDate)}
                                          </div>
                                        </div>
                                      );
                                    })}
                                  </div>
                                </div>
                              </div>
                            )}
                          </div>
                        )}
                      </td>

                      {/* 3. CONTACT */}
                      <td className="px-4 py-3.5 align-middle min-w-[205px]">
                        <div className="flex flex-col gap-1 text-[12.5px]">
                          {u.Email ? (
                            <div className="group/em flex items-center gap-1.5 text-slate-700 dark:text-slate-300">
                              <Mail className="h-3.5 w-3.5 text-sky-600 shrink-0" />
                              <span className="truncate max-w-[185px]">{u.Email}</span>
                              <button
                                type="button"
                                onClick={() => handleCopy(u.Email, `em:${u.UserID}`, 'Email')}
                                className="opacity-0 group-hover/em:opacity-100 p-0.5 rounded hover:bg-muted"
                              >
                                {copiedKey === `em:${u.UserID}` ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3 text-slate-400" />}
                              </button>
                            </div>
                          ) : (
                            <span className="text-muted-foreground">-</span>
                          )}
                          {u.Mobile && (
                            <div className="group/ph flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
                              <Phone className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                              <span>{u.Mobile}</span>
                              <button
                                type="button"
                                onClick={() => handleCopy(u.Mobile, `ph:${u.UserID}`, 'Mobile')}
                                className="opacity-0 group-hover/ph:opacity-100 p-0.5 rounded hover:bg-muted"
                              >
                                {copiedKey === `ph:${u.UserID}` ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3 text-slate-400" />}
                              </button>
                            </div>
                          )}
                        </div>
                      </td>

                      {/* 4. PDF SCANS */}
                      <td className="px-4 py-3.5 align-middle whitespace-nowrap text-[12px]">
                        <div className="flex flex-col gap-1 tabular-nums">
                          <div className="flex items-center gap-1.5">
                            <FileText className="h-3.5 w-3.5 text-rose-500 shrink-0" />
                            <span className="text-slate-500 dark:text-slate-400">PDF Scanned:</span>
                            <strong className="text-slate-900 dark:text-slate-100">{u.PDFScanned ?? 0}</strong>
                            <span className="text-slate-400">/ {u.PDFScannedLimit ?? 0}</span>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <Landmark className="h-3.5 w-3.5 text-indigo-500 shrink-0" />
                            <span className="text-slate-500 dark:text-slate-400">Bank Statement:</span>
                            <strong className="text-slate-900 dark:text-slate-100">{u.BankPDFScanned ?? 0}</strong>
                            <span className="text-slate-400">/ {u.BankPDFScannedLimit ?? 0}</span>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <Sparkles className="h-3.5 w-3.5 text-amber-500 shrink-0" />
                            <span className="text-slate-500 dark:text-slate-400">PDF Plumber:</span>
                            <strong className="text-slate-900 dark:text-slate-100">{u.BankPDFPlumberScanned ?? 0}</strong>
                          </div>
                        </div>
                      </td>

                      {/* 5. PLAN & GRANTOR */}
                      <td className="px-4 py-3.5 align-middle whitespace-nowrap">
                        <div className="flex flex-col items-start gap-1">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            {premium ? (
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full border border-amber-200/80 bg-amber-50 text-amber-700 dark:border-amber-800/70 dark:bg-amber-950/50 dark:text-amber-300 text-[11.5px] font-semibold">
                                <Star className="h-3 w-3 fill-amber-500 text-amber-500 shrink-0" />
                                {planLabel}
                              </span>
                            ) : (
                              <span
                                className={cn(
                                  'inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full border text-[11.5px] font-semibold',
                                  expired
                                    ? 'border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-300'
                                    : 'border-blue-200/80 bg-blue-50 text-blue-600 dark:border-blue-800/70 dark:bg-blue-950/50 dark:text-blue-300'
                                )}
                              >
                                <Clock className="h-3 w-3 shrink-0" />
                                {planLabel}
                              </span>
                            )}

                            {isLifetime ? (
                              <span className="px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200/80 dark:bg-indigo-950/50 dark:text-indigo-300 dark:border-indigo-800 text-[10.5px] font-bold uppercase tracking-wide">
                                LIFETIME
                              </span>
                            ) : u.DaysRemaining !== null && u.DaysRemaining !== undefined ? (
                              <span
                                className={cn(
                                  'px-2 py-0.5 rounded-full border text-[11px] font-medium',
                                  expired
                                    ? 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300'
                                    : 'bg-slate-50 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700'
                                )}
                              >
                                {expired ? 'Expired' : `${u.DaysRemaining}d left`}
                              </span>
                            ) : null}

                            {Boolean(u.IsPartialPayment) && (
                              <span className="px-1.5 py-0.5 rounded bg-amber-50 text-amber-700 border border-amber-200 text-[10px] font-semibold">
                                Partial
                              </span>
                            )}
                          </div>

                          <div className="flex items-center gap-1 text-[11.5px] text-slate-400 dark:text-slate-500">
                            {u.GrantorName ? (
                              <>
                                <ShieldCheck className="h-3 w-3 text-slate-400 shrink-0" />
                                <span>
                                  Granted by <strong className="text-slate-600 dark:text-slate-300 font-medium">{u.GrantorName}</strong>
                                </span>
                              </>
                            ) : u.RazorpayPaymentID ? (
                              <span>Online Paid #{u.RazorpayPaymentID}</span>
                            ) : (
                              <span className="italic">Self-registered</span>
                            )}
                          </div>
                        </div>
                      </td>

                      {/* 6. EXPIRY DATE */}
                      <td className="px-4 py-3.5 align-middle whitespace-nowrap text-[12.5px]">
                        <span className={cn('font-medium', expired ? 'text-rose-600' : 'text-slate-700 dark:text-slate-200')}>
                          {isLifetime ? 'Lifetime' : u.TrialExpiryDate ? formatIstDate(u.TrialExpiryDate) : '-'}
                        </span>
                      </td>

                      {/* 7. ACTIONS */}
                      <td className="px-4 py-3.5 align-middle text-right whitespace-nowrap">
                        <div className="flex items-center justify-end gap-1">
                          <Link
                            href={`/ac-users/${u.UserID}`}
                            title="View Profile"
                            onClick={() => {
                              try {
                                sessionStorage.setItem('ac_users_return_url', window.location.pathname + window.location.search);
                              } catch {}
                            }}
                          >
                            <Button size="icon" variant="ghost" className="h-8 w-8 text-blue-600 hover:bg-blue-50">
                              <Eye className="h-4 w-4" />
                            </Button>
                          </Link>
                          {canEdit && (
                            <Link
                              href={`/ac-users/create?id=${u.UserID}`}
                              title="Edit User"
                              onClick={() => {
                                try {
                                  sessionStorage.setItem('ac_users_return_url', window.location.pathname + window.location.search);
                                } catch {}
                              }}
                            >
                              <Button size="icon" variant="ghost" className="h-8 w-8 text-slate-600 hover:bg-muted">
                                <Pencil className="h-4 w-4" />
                              </Button>
                            </Link>
                          )}
                        </div>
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
            Displaying <strong className="text-foreground tabular-nums">{startRec.toLocaleString('en-IN')}</strong> –{' '}
            <strong className="text-foreground tabular-nums">{endRec.toLocaleString('en-IN')}</strong> of{' '}
            <strong className="text-foreground tabular-nums">{totalRecords.toLocaleString('en-IN')}</strong> users
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-1.5">
              <span className="text-muted-foreground">Rows per page:</span>
              <Select
                value={String(pageSize)}
                onValueChange={(v) => {
                  setPageSize(Number(v));
                  setPage(1);
                }}
              >
                <SelectTrigger className="h-8 w-[72px] text-xs bg-background">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="20">20</SelectItem>
                  <SelectItem value="30">30</SelectItem>
                  <SelectItem value="50">50</SelectItem>
                  <SelectItem value="100">100</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="flex items-center gap-1">
              <Button
                size="sm"
                variant="outline"
                disabled={page <= 1 || isLoading}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="h-8 px-2 text-xs gap-1"
              >
                <ChevronLeft className="h-3.5 w-3.5" /> Prev
              </Button>
              {visiblePageNumbers.map((pg) => (
                <Button
                  key={pg}
                  size="sm"
                  variant={pg === page ? 'default' : 'outline'}
                  disabled={isLoading}
                  onClick={() => setPage(pg)}
                  className={cn('h-8 w-8 p-0 text-xs tabular-nums', pg === page && 'bg-blue-600 hover:bg-blue-700 text-white')}
                >
                  {pg}
                </Button>
              ))}
              <Button
                size="sm"
                variant="outline"
                disabled={page >= totalPages || isLoading}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="h-8 px-2 text-xs gap-1"
              >
                Next <ChevronRight className="h-3.5 w-3.5" />
              </Button>
            </div>
          </div>
        </div>
      </Card>
    </div>
  );
}
