"use client";

import React, { useState, useEffect, useCallback, Suspense } from 'react';
import Link from 'next/link';
import { useSearchParams, useRouter } from 'next/navigation';
import { PageHeader } from '@/components/layout/PageHeader';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import { LoadingSpinner } from '@/components/shared/LoadingSpinner';
import { useAuth } from '@/contexts/AuthContext';
import api from '@/services/api';
import { cn } from '@/lib/utils';
import { toast } from 'sonner';
import {
  ALLOWED_FIXED_AMOUNTS,
  CreatorSummaryRow,
  CustomPaymentLinkRecord,
  CustomPaymentLinksSummary,
  LINK_STATUS_BADGE,
  formatInrFromPaise,
  formatInrFromRupees,
  formatIstDateTime,
  getLinkStats,
  resolveAmountDisplay,
  toLocalDateTimeInputValue,
} from '@/lib/customPaymentLinks';
import {
  Link2,
  Plus,
  Copy,
  Check,
  ExternalLink,
  Search,
  X,
  SlidersHorizontal,
  RefreshCw,
  CheckCircle2,
  IndianRupee,
  Clock,
  Ban,
  ShieldAlert,
  ShieldCheck,
  Users,
  Eye,
  ChevronLeft,
  ChevronRight,
  Loader2,
  BarChart3,
  Calendar,
} from 'lucide-react';

function CustomPaymentLinksContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const shouldOpenCreate = searchParams.get('create') === '1';

  const { user, isLoading: authLoading, hasPermission } = useAuth();
  const canView = hasPermission('custom-payment-links', 'all', 'view');
  const canCreate = hasPermission('custom-payment-links', 'all', 'create');
  const canCancel = hasPermission('custom-payment-links', 'all', 'cancel');

  // List & Summary state
  const [links, setLinks] = useState<CustomPaymentLinkRecord[]>([]);
  const [summary, setSummary] = useState<CustomPaymentLinksSummary | null>(null);
  const [creatorSummary, setCreatorSummary] = useState<CreatorSummaryRow[]>([]);
  const [showCreatorReport, setShowCreatorReport] = useState(false);

  const [page, setPage] = useState(1);
  const limit = 20;
  const [totalPages, setTotalPages] = useState(1);
  const [totalRecords, setTotalRecords] = useState(0);

  const [initialLoading, setInitialLoading] = useState(true);
  const [isFetching, setIsFetching] = useState(false);

  // Filters & Search
  const [searchInput, setSearchInput] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [showFilters, setShowFilters] = useState(false);
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [typeFilter, setTypeFilter] = useState('ALL');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [creatorFilter, setCreatorFilter] = useState('ALL');

  // Generator Drawer / Form
  const [showGenerator, setShowGenerator] = useState(shouldOpenCreate);
  const [paymentType, setPaymentType] = useState<'FIXED' | 'CUSTOMER_ENTERED'>('FIXED');
  const [selectedAmount, setSelectedAmount] = useState<number>(5000);
  const [description, setDescription] = useState('');
  const [expiresLocal, setExpiresLocal] = useState<string>(() =>
    toLocalDateTimeInputValue(new Date(Date.now() + 24 * 60 * 60 * 1000))
  );
  const [isCreating, setIsCreating] = useState(false);
  const [createdLinkBanner, setCreatedLinkBanner] = useState<CustomPaymentLinkRecord | null>(null);

  // Cancel & Copy state
  const [cancelTarget, setCancelTarget] = useState<CustomPaymentLinkRecord | null>(null);
  const [isCancelling, setIsCancelling] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  useEffect(() => {
    if (shouldOpenCreate && canCreate) {
      setShowGenerator(true);
    }
  }, [shouldOpenCreate, canCreate]);

  const copyText = async (text: string | undefined | null, key: string, label = 'Copied') => {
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
    setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1600);
  };

  const fetchLinks = useCallback(async () => {
    if (authLoading || !canView) return;
    setIsFetching(true);
    try {
      const params: Record<string, any> = { page, limit };
      if (appliedSearch.trim()) params.search = appliedSearch.trim();
      if (statusFilter !== 'ALL') params.status = statusFilter;
      if (typeFilter !== 'ALL') params.paymentType = typeFilter;
      if (fromDate) params.fromDate = fromDate;
      if (toDate) params.toDate = toDate;
      if (creatorFilter !== 'ALL') params.createdByAdminId = creatorFilter;

      const res = await api.get('/custom-payment-links', { params });
      if (res.data?.success) {
        setLinks(Array.isArray(res.data.data) ? res.data.data : []);
        if (res.data.summary) setSummary(res.data.summary);
        const pg = res.data.pagination || {};
        setTotalPages(Math.max(1, Number(pg.totalPages || 1)));
        setTotalRecords(Number(pg.total || pg.totalRecords || 0));
      }
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to load custom payment links');
    } finally {
      setIsFetching(false);
      setInitialLoading(false);
    }
  }, [authLoading, canView, page, limit, appliedSearch, statusFilter, typeFilter, fromDate, toDate, creatorFilter]);

  const fetchCreatorReport = useCallback(async () => {
    if (authLoading || !canView) return;
    try {
      const res = await api.get('/custom-payment-links/reports/summary');
      if (res.data?.success && Array.isArray(res.data.data)) {
        setCreatorSummary(res.data.data);
      }
    } catch {
      // non-fatal
    }
  }, [authLoading, canView]);

  useEffect(() => {
    fetchLinks();
  }, [fetchLinks]);

  useEffect(() => {
    fetchCreatorReport();
  }, [fetchCreatorReport]);

  const applyQuickExpiry = (hours: number) => {
    const target = new Date(Date.now() + hours * 60 * 60 * 1000);
    setExpiresLocal(toLocalDateTimeInputValue(target));
  };

  const handleCreateLink = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanDesc = description.trim();
    if (cleanDesc.length < 3 || cleanDesc.length > 500) {
      toast.error('Description must be between 3 and 500 characters');
      return;
    }

    const expDate = new Date(expiresLocal);
    if (Number.isNaN(expDate.getTime())) {
      toast.error('Please select a valid expiry date and time');
      return;
    }

    const nowMs = Date.now();
    if (expDate.getTime() < nowMs + 60 * 1000) {
      toast.error('Expiry date & time must be at least 1 minute in the future');
      return;
    }
    if (expDate.getTime() > nowMs + 365 * 24 * 60 * 60 * 1000) {
      toast.error('Expiry date & time cannot exceed 365 days');
      return;
    }

    setIsCreating(true);
    try {
      const body: Record<string, any> = {
        paymentType,
        description: cleanDesc,
        expiresAt: expDate.toISOString(),
      };
      if (paymentType === 'FIXED') {
        body.baseAmountInr = selectedAmount;
      }

      const res = await api.post('/custom-payment-links', body);
      if (res.data?.success && res.data?.data) {
        setCreatedLinkBanner(res.data.data);
        setDescription('');
        toast.success('Custom payment link generated!');
        if (shouldOpenCreate) {
          router.replace('/custom-payment-links', { scroll: false });
        }
        setPage(1);
        fetchLinks();
        fetchCreatorReport();
      }
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to generate custom payment link');
    } finally {
      setIsCreating(false);
    }
  };

  const handleConfirmCancel = async () => {
    if (!cancelTarget) return;
    const idOrUuid = cancelTarget.linkUuid || cancelTarget.id;
    setIsCancelling(true);
    try {
      const res = await api.post(`/custom-payment-links/${encodeURIComponent(String(idOrUuid))}/cancel`);
      if (res.data?.success) {
        toast.success(res.data.message || 'Custom payment link cancelled');
        setCancelTarget(null);
        fetchLinks();
        fetchCreatorReport();
      }
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to cancel custom payment link');
    } finally {
      setIsCancelling(false);
    }
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setPage(1);
    setAppliedSearch(searchInput.trim());
  };

  const activeFilterCount =
    (statusFilter !== 'ALL' ? 1 : 0) +
    (typeFilter !== 'ALL' ? 1 : 0) +
    (fromDate ? 1 : 0) +
    (toDate ? 1 : 0) +
    (creatorFilter !== 'ALL' ? 1 : 0);

  const handleClearFilters = () => {
    setSearchInput('');
    setAppliedSearch('');
    setStatusFilter('ALL');
    setTypeFilter('ALL');
    setFromDate('');
    setToDate('');
    setCreatorFilter('ALL');
    setPage(1);
  };

  if (authLoading) {
    return (
      <div className="py-24 flex justify-center">
        <LoadingSpinner size="lg" text="Loading permissions..." />
      </div>
    );
  }

  if (!canView) {
    return (
      <div className="mx-auto max-w-lg mt-12 rounded-2xl border bg-card p-8 text-center space-y-3">
        <ShieldAlert className="h-12 w-12 text-amber-500 mx-auto" />
        <h2 className="text-lg font-bold">Access Restricted</h2>
        <p className="text-xs text-muted-foreground">
          You do not have permission to view Custom Payment Links. Please contact your Super Admin.
        </p>
      </div>
    );
  }

  const gstPreview = Math.round(selectedAmount * 0.18);
  const totalPreview = selectedAmount + gstPreview;
  const expiryPreview = expiresLocal ? formatIstDateTime(new Date(expiresLocal).toISOString()) : { date: '-', time: '' };
  const minDateTime = toLocalDateTimeInputValue(new Date(Date.now() + 2 * 60 * 1000));
  const maxDateTime = toLocalDateTimeInputValue(new Date(Date.now() + 364 * 24 * 60 * 60 * 1000));
  const actorDisplayName =
    user?.fullName ||
    `${user?.firstName || ''} ${user?.lastName || ''}`.trim() ||
    user?.email ||
    'Admin';

  return (
    <div className="space-y-4">
      <PageHeader
        title="Custom Payment Links"
        subtitle="Generate GST-enabled Razorpay payment links and track customer payments live"
        breadcrumbs={[
          { label: 'All Payments Logs', href: '/all-payments-logs' },
          { label: 'Custom Payment Links' },
        ]}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setShowCreatorReport((v) => !v)}
              className="h-9 gap-1.5 text-xs"
            >
              <BarChart3 className="h-3.5 w-3.5" />
              {showCreatorReport ? 'Hide Creator Report' : 'Creator Summary'}
            </Button>

            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                fetchLinks();
                fetchCreatorReport();
              }}
              disabled={isFetching}
              className="h-9 gap-1.5 text-xs"
            >
              <RefreshCw className={cn('h-3.5 w-3.5', isFetching && 'animate-spin')} />
              Refresh
            </Button>

            {canCreate && (
              <Button
                type="button"
                size="sm"
                onClick={() => setShowGenerator((v) => !v)}
                className="h-9 gap-1.5 text-xs font-semibold bg-slate-900 hover:bg-slate-800 text-white dark:bg-slate-100 dark:hover:bg-slate-200 dark:text-slate-900"
              >
                <Plus className="h-3.5 w-3.5" />
                {showGenerator ? 'Hide Generator' : 'Create Custom Payment Link'}
              </Button>
            )}
          </div>
        }
      />

      {/* Top 5 KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
        <Card className="border-slate-200/80 dark:border-slate-800">
          <CardContent className="p-4">
            <div className="flex items-start justify-between">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Total Links</p>
                <h3 className="text-xl font-bold tabular-nums mt-1">
                  {Number(summary?.totalLinks ?? totalRecords).toLocaleString('en-IN')}
                </h3>
                <p className="text-[11px] text-muted-foreground mt-1">All generated links</p>
              </div>
              <div className="h-8 w-8 rounded-lg bg-indigo-50 text-indigo-600 dark:bg-indigo-950/60 dark:text-indigo-400 flex items-center justify-center">
                <Link2 className="h-4 w-4" />
              </div>
            </div>
          </CardContent>
        </Card>

        <Card className="border-slate-200/80 dark:border-slate-800">
          <CardContent className="p-4">
            <div className="flex items-start justify-between">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Active / Pending</p>
                <h3 className="text-xl font-bold tabular-nums text-emerald-700 dark:text-emerald-400 mt-1">
                  {Number(summary?.activeLinks ?? 0).toLocaleString('en-IN')}
                </h3>
                <p className="text-[11px] text-muted-foreground mt-1">Open for payment</p>
              </div>
              <div className="h-8 w-8 rounded-lg bg-emerald-50 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-400 flex items-center justify-center">
                <Clock className="h-4 w-4" />
              </div>
            </div>
          </CardContent>
        </Card>

        <Card className="border-slate-200/80 dark:border-slate-800">
          <CardContent className="p-4">
            <div className="flex items-start justify-between">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Paid Links</p>
                <h3 className="text-xl font-bold tabular-nums text-blue-700 dark:text-blue-400 mt-1">
                  {Number(summary?.paidLinks ?? 0).toLocaleString('en-IN')}
                </h3>
                <p className="text-[11px] text-muted-foreground mt-1">
                  {Number(summary?.totalSuccessfulPayments ?? 0).toLocaleString('en-IN')} paid transactions
                </p>
              </div>
              <div className="h-8 w-8 rounded-lg bg-blue-50 text-blue-600 dark:bg-blue-950/60 dark:text-blue-400 flex items-center justify-center">
                <CheckCircle2 className="h-4 w-4" />
              </div>
            </div>
          </CardContent>
        </Card>

        <Card className="border-slate-200/80 dark:border-slate-800">
          <CardContent className="p-4">
            <div className="flex items-start justify-between">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Total Collected</p>
                <h3 className="text-xl font-bold tabular-nums text-emerald-700 dark:text-emerald-400 mt-1">
                  {formatInrFromPaise(summary?.totalCollectedPaise ?? 0)}
                </h3>
                <p className="text-[11px] text-muted-foreground mt-1">Incl. 18% GST</p>
              </div>
              <div className="h-8 w-8 rounded-lg bg-emerald-50 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-400 flex items-center justify-center">
                <IndianRupee className="h-4 w-4" />
              </div>
            </div>
          </CardContent>
        </Card>

        <Card className="border-slate-200/80 dark:border-slate-800">
          <CardContent className="p-4">
            <div className="flex items-start justify-between">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Expired / Cancelled</p>
                <h3 className="text-xl font-bold tabular-nums text-amber-700 dark:text-amber-400 mt-1">
                  {(Number(summary?.expiredLinks ?? 0) + Number(summary?.cancelledLinks ?? 0)).toLocaleString('en-IN')}
                </h3>
                <p className="text-[11px] text-muted-foreground mt-1">
                  {Number(summary?.expiredLinks ?? 0)} expired &middot; {Number(summary?.cancelledLinks ?? 0)} cancelled
                </p>
              </div>
              <div className="h-8 w-8 rounded-lg bg-amber-50 text-amber-600 dark:bg-amber-950/60 dark:text-amber-400 flex items-center justify-center">
                <Ban className="h-4 w-4" />
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Newly Created Link Banner */}
      {createdLinkBanner && (
        <div className="rounded-xl border border-emerald-300 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/30 p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="space-y-1 min-w-0">
            <div className="flex items-center gap-2 text-xs font-bold text-emerald-800 dark:text-emerald-300">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>Custom Payment Link Generated Successfully</span>
            </div>
            {createdLinkBanner.publicPaymentUrl && (
              <p className="text-xs font-mono text-emerald-900 dark:text-emerald-200 truncate">
                {createdLinkBanner.publicPaymentUrl}
              </p>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {createdLinkBanner.publicPaymentUrl && (
              <>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => copyText(createdLinkBanner.publicPaymentUrl, 'created_url', 'Payment link')}
                  className="h-8 text-xs gap-1.5 bg-white dark:bg-slate-900"
                >
                  {copiedKey === 'created_url' ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                  Copy Link
                </Button>
                <a href={createdLinkBanner.publicPaymentUrl} target="_blank" rel="noopener noreferrer">
                  <Button type="button" size="sm" variant="outline" className="h-8 text-xs gap-1.5 bg-white dark:bg-slate-900">
                    <ExternalLink className="h-3.5 w-3.5" /> Open Public Page
                  </Button>
                </a>
              </>
            )}
            <Link href={`/custom-payment-links/${createdLinkBanner.linkUuid || createdLinkBanner.id}`}>
              <Button type="button" size="sm" className="h-8 text-xs gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white">
                <Eye className="h-3.5 w-3.5" /> View Details
              </Button>
            </Link>
          </div>
        </div>
      )}

      {/* Collapsible Generator Card (Matched 1:1 to Screenshot Design) */}
      {showGenerator && canCreate && (
        <Card className="border-slate-200 dark:border-slate-800 shadow-xs rounded-2xl overflow-hidden">
          <CardHeader className="pb-3.5 pt-4 px-6 border-b border-slate-100 dark:border-slate-800/80 bg-white dark:bg-slate-950 flex flex-row items-center justify-between gap-3">
            <div>
              <CardTitle className="text-base font-bold text-slate-900 dark:text-slate-100">
                Generate Payment Link
              </CardTitle>
              <p className="text-xs text-slate-500 mt-0.5">
                Created By: <strong className="text-slate-700 dark:text-slate-300">{actorDisplayName}</strong>{' '}
                {user?.roleName ? `(${user.roleName.toLowerCase().replace(/\s+/g, '')})` : ''}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-blue-50 dark:bg-blue-950/50 border border-blue-200/70 dark:border-blue-800 px-3 py-1 text-[11px] font-semibold text-blue-700 dark:text-blue-300">
                <Clock className="h-3.5 w-3.5" />
                Custom Expiry Date &amp; Time
              </span>
              <Button type="button" variant="ghost" size="sm" onClick={() => setShowGenerator(false)} className="h-7 w-7 p-0 text-slate-400 hover:text-slate-700">
                <X className="h-4 w-4" />
              </Button>
            </div>
          </CardHeader>
          <CardContent className="p-6 bg-white dark:bg-slate-950">
            <form onSubmit={handleCreateLink} className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              {/* Left 7 cols: Form Inputs */}
              <div className="lg:col-span-7 space-y-5">
                {/* Payment Type Radio Boxes */}
                <div className="space-y-2">
                  <Label className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    PAYMENT TYPE *
                  </Label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <button
                      type="button"
                      onClick={() => setPaymentType('FIXED')}
                      className={cn(
                        'rounded-xl border px-4 py-3.5 text-left transition-all',
                        paymentType === 'FIXED'
                          ? 'border-blue-500 ring-1 ring-blue-500/30 bg-blue-50/40 dark:bg-blue-950/20'
                          : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 hover:border-slate-300'
                      )}
                    >
                      <div className="text-xs font-bold text-slate-900 dark:text-slate-100">Fixed Amount</div>
                      <div className="text-[11px] text-slate-500 mt-1 leading-relaxed">
                        Select ₹1,000 – ₹13,000 + 18% GST via Razorpay Payment Link
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => setPaymentType('CUSTOMER_ENTERED')}
                      className={cn(
                        'rounded-xl border px-4 py-3.5 text-left transition-all',
                        paymentType === 'CUSTOMER_ENTERED'
                          ? 'border-blue-500 ring-1 ring-blue-500/30 bg-blue-50/40 dark:bg-blue-950/20'
                          : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 hover:border-slate-300'
                      )}
                    >
                      <div className="text-xs font-bold text-slate-900 dark:text-slate-100">Customer Entered Amount</div>
                      <div className="text-[11px] text-slate-500 mt-1 leading-relaxed">
                        Customer enters base amount on the hosted link &amp; confirms +18% GST
                      </div>
                    </button>
                  </div>
                </div>

                {/* Base Payment Amount Dropdown */}
                {paymentType === 'FIXED' ? (
                  <div className="space-y-2">
                    <Label className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                      BASE PAYMENT AMOUNT (₹1,000 TO ₹13,000) *
                    </Label>
                    <Select
                      value={String(selectedAmount)}
                      onValueChange={(v) => setSelectedAmount(Number(v))}
                    >
                      <SelectTrigger className="h-11 rounded-xl border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm font-semibold text-slate-900 dark:text-slate-100">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {ALLOWED_FIXED_AMOUNTS.map((amt) => {
                          const gstVal = Math.round(amt * 0.18);
                          const totalVal = amt + gstVal;
                          return (
                            <SelectItem key={amt} value={String(amt)} className="text-sm font-medium tabular-nums">
                              {formatInrFromRupees(amt)} (+ 18% GST = {formatInrFromRupees(totalVal)})
                            </SelectItem>
                          );
                        })}
                      </SelectContent>
                    </Select>
                  </div>
                ) : (
                  <div className="rounded-xl border border-dashed border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/30 p-3.5 text-xs text-slate-600 dark:text-slate-400">
                    Customer will enter the base payable amount on the AutomationCafe hosted page; 18% GST is automatically added at checkout.
                  </div>
                )}

                {/* Payment Description */}
                <div className="space-y-2">
                  <Label htmlFor="link-desc" className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    PAYMENT DESCRIPTION *
                  </Label>
                  <Input
                    id="link-desc"
                    type="text"
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="e.g. Website Development Services"
                    maxLength={500}
                    required
                    className="h-11 rounded-xl border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm"
                  />
                </div>

                {/* Link Expiry Date & Time */}
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Label htmlFor="link-expiry" className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                      LINK EXPIRY DATE &amp; TIME *
                    </Label>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {[
                        { label: '+1 Hr', hours: 1 },
                        { label: '+6 Hrs', hours: 6 },
                        { label: '+24 Hrs', hours: 24 },
                        { label: '+3 Days', hours: 72 },
                        { label: '+7 Days', hours: 168 },
                      ].map((chip) => (
                        <button
                          key={chip.label}
                          type="button"
                          onClick={() => applyQuickExpiry(chip.hours)}
                          className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 px-2.5 py-0.5 text-[11px] font-semibold text-slate-700 dark:text-slate-300 transition-colors"
                        >
                          {chip.label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="relative">
                    <Calendar className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400 pointer-events-none" />
                    <input
                      id="link-expiry"
                      type="datetime-local"
                      value={expiresLocal}
                      min={minDateTime}
                      max={maxDateTime}
                      onChange={(e) => setExpiresLocal(e.target.value)}
                      required
                      className="h-11 w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 pl-10 pr-3.5 text-sm font-medium text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
                    />
                  </div>
                  <p className="text-[11px] text-slate-500">
                    Link will automatically expire at your chosen date &amp; time, and customers will see a live reverse countdown.
                  </p>
                </div>

                {/* Customer details notice */}
                <div className="flex items-start gap-2.5 rounded-xl border border-slate-200/90 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 px-4 py-3 text-xs text-slate-600 dark:text-slate-400">
                  <ShieldCheck className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
                  <span>
                    Customer details (<strong>Full Name, Email, Mobile, and optional GSTIN</strong>) are collected directly from the customer when they open the payment link.
                  </span>
                </div>
              </div>

              {/* Right 5 cols: Billing & Link Summary + Submit Button */}
              <div className="lg:col-span-5 space-y-4">
                <div className="rounded-xl border border-slate-200/90 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/40 p-5 space-y-4">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    BILLING &amp; LINK SUMMARY
                  </div>

                  <div className="space-y-2.5 text-xs">
                    <div className="flex justify-between items-center">
                      <span className="text-slate-500">Mode</span>
                      <span className="font-bold text-slate-900 dark:text-slate-100">
                        {paymentType === 'FIXED' ? 'Fixed Amount' : 'Customer Entered'}
                      </span>
                    </div>
                    <div className="flex justify-between items-center">
                      <span className="text-slate-500">Base Amount</span>
                      <span className="font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                        {paymentType === 'FIXED' ? formatInrFromRupees(selectedAmount) : 'Dynamic'}
                      </span>
                    </div>
                    <div className="flex justify-between items-center">
                      <span className="text-slate-500">GST (18%)</span>
                      <span className="font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                        {paymentType === 'FIXED' ? formatInrFromRupees(gstPreview) : '18%'}
                      </span>
                    </div>

                    <div className="pt-2.5 border-t border-slate-200/80 dark:border-slate-800 flex justify-between items-center">
                      <span className="text-sm font-bold text-slate-900 dark:text-slate-100">Total Payable</span>
                      <span className="text-lg font-extrabold text-blue-600 dark:text-blue-400 tabular-nums">
                        {paymentType === 'FIXED' ? formatInrFromRupees(totalPreview) : 'Dynamic'}
                      </span>
                    </div>
                  </div>

                  <div className="space-y-1.5 text-xs pt-1">
                    <div className="flex justify-between items-center">
                      <span className="text-slate-500">Expires At</span>
                      <span className="font-semibold text-slate-800 dark:text-slate-200">
                        {expiryPreview.date}, {expiryPreview.time}
                      </span>
                    </div>
                    <div className="flex justify-between items-center">
                      <span className="text-slate-500">Created By</span>
                      <span className="font-semibold text-slate-800 dark:text-slate-200 truncate max-w-[200px]">
                        {actorDisplayName}
                      </span>
                    </div>
                  </div>
                </div>

                <Button
                  type="submit"
                  disabled={isCreating || description.trim().length < 3}
                  className="w-full h-11 rounded-xl text-xs font-bold gap-2 bg-blue-500 hover:bg-blue-600 text-white shadow-xs"
                >
                  {isCreating ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" /> Generating Custom Payment Link...
                    </>
                  ) : (
                    <>
                      <Link2 className="h-4 w-4" /> Generate Custom Payment Link
                    </>
                  )}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      {/* Creator Performance Summary */}
      {showCreatorReport && (
        <Card className="border-slate-200 dark:border-slate-800">
          <CardHeader className="pb-3 border-b flex flex-row items-center justify-between">
            <CardTitle className="text-sm font-bold flex items-center gap-2">
              <Users className="h-4 w-4 text-indigo-600" />
              Creator Performance Summary
            </CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-muted/40 border-b">
                  <tr className="text-left text-muted-foreground">
                    <th className="py-2.5 px-4 font-semibold">Creator Name</th>
                    <th className="py-2.5 px-4 font-semibold">Role</th>
                    <th className="py-2.5 px-4 font-semibold text-right">Links Created</th>
                    <th className="py-2.5 px-4 font-semibold text-right">Successful Payments</th>
                    <th className="py-2.5 px-4 font-semibold text-right">Total Collected</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {creatorSummary.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-6 text-center text-muted-foreground">
                        No creator summary records available yet.
                      </td>
                    </tr>
                  ) : (
                    creatorSummary.map((row, idx) => (
                      <tr key={`${row.createdByAdminId || row.createdByName || idx}`} className="hover:bg-muted/30">
                        <td className="py-2.5 px-4 font-semibold">{row.createdByName || 'Unknown Admin'}</td>
                        <td className="py-2.5 px-4 text-muted-foreground">{row.createdByRole || '-'}</td>
                        <td className="py-2.5 px-4 text-right tabular-nums">{Number(row.totalLinksCreated || 0)}</td>
                        <td className="py-2.5 px-4 text-right tabular-nums">{Number(row.totalSuccessfulPayments || 0)}</td>
                        <td className="py-2.5 px-4 text-right font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                          {formatInrFromPaise(row.totalCollectedPaise || 0)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Search, Filters & Links Table */}
      <Card className="border-slate-200/80 dark:border-slate-800 shadow-none hover:shadow-none">
        <CardContent className="p-3.5 space-y-3">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2 flex-1">
              <form onSubmit={handleSearchSubmit} className="flex items-center gap-1.5 flex-1 min-w-[240px] max-w-md">
                <div className="relative flex-1">
                  <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
                  <Input
                    value={searchInput}
                    onChange={(e) => setSearchInput(e.target.value)}
                    placeholder="Search link ID, token, description, creator..."
                    className="h-9 pl-8 pr-8 text-xs"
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
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
                <Button type="submit" size="sm" className="h-9 px-3.5 text-xs bg-blue-600 hover:bg-blue-700 text-white">
                  Search
                </Button>
              </form>

              <Button
                type="button"
                variant={showFilters || activeFilterCount > 0 ? 'default' : 'outline'}
                size="sm"
                onClick={() => setShowFilters((v) => !v)}
                className={cn('h-9 gap-1.5 text-xs', (showFilters || activeFilterCount > 0) && 'bg-indigo-600 hover:bg-indigo-700 text-white')}
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
                Filters
                {activeFilterCount > 0 && (
                  <span className="px-1.5 rounded-full bg-white/25 text-[10px] font-bold">{activeFilterCount}</span>
                )}
              </Button>

              {(activeFilterCount > 0 || appliedSearch) && (
                <Button type="button" variant="ghost" size="sm" onClick={handleClearFilters} className="h-9 text-xs text-rose-600 hover:text-rose-700">
                  <X className="h-3.5 w-3.5 mr-1" /> Clear
                </Button>
              )}
            </div>
          </div>

          {showFilters && (
            <div className="pt-3 border-t grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
              <div className="space-y-1">
                <label className="text-[11px] font-medium text-muted-foreground">Status</label>
                <Select value={statusFilter} onValueChange={(v) => { setStatusFilter(v); setPage(1); }}>
                  <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ALL">All Statuses</SelectItem>
                    <SelectItem value="ACTIVE">Active</SelectItem>
                    <SelectItem value="PAID">Paid</SelectItem>
                    <SelectItem value="EXPIRED">Expired</SelectItem>
                    <SelectItem value="CANCELLED">Cancelled</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-medium text-muted-foreground">Payment Type</label>
                <Select value={typeFilter} onValueChange={(v) => { setTypeFilter(v); setPage(1); }}>
                  <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ALL">All Types</SelectItem>
                    <SelectItem value="FIXED">Fixed Amount</SelectItem>
                    <SelectItem value="CUSTOMER_ENTERED">Customer Entered</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-medium text-muted-foreground">From Date</label>
                <Input type="date" value={fromDate} onChange={(e) => { setFromDate(e.target.value); setPage(1); }} className="h-8 text-xs" />
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-medium text-muted-foreground">To Date</label>
                <Input type="date" value={toDate} onChange={(e) => { setToDate(e.target.value); setPage(1); }} className="h-8 text-xs" />
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-medium text-muted-foreground">Creator</label>
                <Select value={creatorFilter} onValueChange={(v) => { setCreatorFilter(v); setPage(1); }}>
                  <SelectTrigger className="h-8 text-xs"><SelectValue placeholder="All Creators" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ALL">All Creators</SelectItem>
                    {creatorSummary
                      .filter((c) => c.createdByAdminId !== undefined && c.createdByAdminId !== null)
                      .map((c) => (
                        <SelectItem key={String(c.createdByAdminId)} value={String(c.createdByAdminId)}>
                          {c.createdByName || `Admin #${c.createdByAdminId}`}
                        </SelectItem>
                      ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
          )}

          {/* Table (Matched 1:1 to Screenshot Design & Columns) */}
          <div className="relative overflow-x-auto border rounded-xl bg-white dark:bg-slate-950">
            {isFetching && (
              <div className="absolute top-0 left-0 right-0 h-0.5 bg-blue-500 animate-pulse z-10" />
            )}
            <table className="w-full text-xs">
              <thead className="bg-slate-50/80 dark:bg-slate-900/50 border-b text-[11px] uppercase tracking-wide text-slate-500">
                <tr className="text-left">
                  <th className="py-3 px-3.5 font-semibold whitespace-nowrap">LINK ID</th>
                  <th className="py-3 px-3.5 font-semibold whitespace-nowrap">PAYMENT TYPE</th>
                  <th className="py-3 px-3.5 font-semibold whitespace-nowrap">DESCRIPTION</th>
                  <th className="py-3 px-3.5 font-semibold whitespace-nowrap">CREATED BY</th>
                  <th className="py-3 px-3.5 font-semibold whitespace-nowrap">BASE AMOUNT</th>
                  <th className="py-3 px-3.5 font-semibold whitespace-nowrap">GST (18%)</th>
                  <th className="py-3 px-3.5 font-semibold whitespace-nowrap">TOTAL AMOUNT</th>
                  <th className="py-3 px-3.5 font-semibold whitespace-nowrap">CUSTOMERS</th>
                  <th className="py-3 px-3.5 font-semibold whitespace-nowrap">COLLECTED</th>
                  <th className="py-3 px-3.5 font-semibold whitespace-nowrap">CREATED AT</th>
                  <th className="py-3 px-3.5 font-semibold whitespace-nowrap">EXPIRES AT</th>
                  <th className="py-3 px-3.5 font-semibold whitespace-nowrap">STATUS</th>
                  <th className="py-3 px-3.5 font-semibold text-right whitespace-nowrap">ACTIONS</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {initialLoading ? (
                  <tr>
                    <td colSpan={13} className="py-12 text-center">
                      <LoadingSpinner size="md" text="Loading custom payment links..." />
                    </td>
                  </tr>
                ) : links.length === 0 ? (
                  <tr>
                    <td colSpan={13} className="py-12 text-center text-muted-foreground">
                      No custom payment links match the selected filters.
                    </td>
                  </tr>
                ) : (
                  links.map((link) => {
                    const detailId = String(link.linkUuid || link.id);
                    const stats = getLinkStats(link);
                    const shortUuid = String(link.linkUuid || stats.token || '')
                      .replace(/-/g, '')
                      .slice(0, 8)
                      .toUpperCase();
                    const amt = resolveAmountDisplay(link);
                    const badgeStyle = LINK_STATUS_BADGE[String(link.status || '').toUpperCase()] || LINK_STATUS_BADGE.EXPIRED;
                    const created = formatIstDateTime(stats.createdRaw);
                    const exp = formatIstDateTime(stats.expiresRaw);
                    const isActive = String(link.status || '').toUpperCase() === 'ACTIVE';
                    const isFixed = link.paymentType === 'FIXED';

                    return (
                      <tr key={detailId} className="hover:bg-slate-50/70 dark:hover:bg-slate-900/40 transition-colors">
                        {/* LINK ID */}
                        <td className="py-3.5 px-3.5 align-middle whitespace-nowrap">
                          <Link href={`/custom-payment-links/${detailId}`} className="font-bold text-slate-900 dark:text-slate-100 hover:text-blue-600 block">
                            #{link.id}
                          </Link>
                          {shortUuid && (
                            <span className="text-[10px] font-mono text-slate-400 uppercase block mt-0.5">
                              {shortUuid}
                            </span>
                          )}
                        </td>

                        {/* PAYMENT TYPE */}
                        <td className="py-3.5 px-3.5 align-middle whitespace-nowrap">
                          <span
                            className={cn(
                              'inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-semibold',
                              isFixed
                                ? 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/50 dark:text-blue-300 dark:border-blue-800'
                                : 'bg-purple-50 text-purple-700 border-purple-200 dark:bg-purple-950/50 dark:text-purple-300 dark:border-purple-800'
                            )}
                          >
                            {isFixed ? 'Fixed' : 'Customer Entered'}
                          </span>
                        </td>

                        {/* DESCRIPTION */}
                        <td className="py-3.5 px-3.5 align-middle max-w-[230px]">
                          <Link href={`/custom-payment-links/${detailId}`} className="font-semibold text-slate-900 dark:text-slate-100 hover:text-blue-600 line-clamp-1 block">
                            {link.description}
                          </Link>
                          <div className="flex items-center gap-2 mt-0.5 text-[11px] text-slate-500">
                            <span className="truncate">Created By: {link.createdByName || '-'}</span>
                            {link.publicPaymentUrl && (
                              <a
                                href={link.publicPaymentUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-blue-600 hover:text-blue-700 shrink-0"
                                title="Open public payment page"
                              >
                                <ExternalLink className="h-3 w-3" />
                              </a>
                            )}
                          </div>
                        </td>

                        {/* CREATED BY */}
                        <td className="py-3.5 px-3.5 align-middle whitespace-nowrap">
                          <div className="font-semibold text-slate-900 dark:text-slate-100">
                            {link.createdByName || '-'}
                          </div>
                          {link.createdByRole && (
                            <div className="text-[10px] font-medium uppercase tracking-wide text-slate-400 mt-0.5">
                              {link.createdByRole}
                            </div>
                          )}
                        </td>

                        {/* BASE AMOUNT */}
                        <td className="py-3.5 px-3.5 align-middle whitespace-nowrap tabular-nums text-slate-700 dark:text-slate-300 font-medium">
                          {isFixed && amt.baseInr !== null ? formatInrFromRupees(amt.baseInr) : 'Dynamic'}
                        </td>

                        {/* GST (18%) */}
                        <td className="py-3.5 px-3.5 align-middle whitespace-nowrap tabular-nums text-slate-500">
                          {isFixed && amt.gstInr !== null ? formatInrFromRupees(amt.gstInr) : '18%'}
                        </td>

                        {/* TOTAL AMOUNT */}
                        <td className="py-3.5 px-3.5 align-middle whitespace-nowrap tabular-nums font-bold text-slate-900 dark:text-slate-100">
                          {isFixed && amt.totalInr !== null ? formatInrFromRupees(amt.totalInr) : 'Dynamic'}
                        </td>

                        {/* CUSTOMERS */}
                        <td className="py-3.5 px-3.5 align-middle whitespace-nowrap tabular-nums">
                          <div className="font-semibold text-slate-900 dark:text-slate-100">
                            {stats.attempts} attempts
                          </div>
                          <div className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                            {stats.paid} paid
                          </div>
                        </td>

                        {/* COLLECTED */}
                        <td className="py-3.5 px-3.5 align-middle whitespace-nowrap tabular-nums font-bold text-emerald-600 dark:text-emerald-400">
                          {formatInrFromPaise(stats.collectedPaise)}
                        </td>

                        {/* CREATED AT */}
                        <td className="py-3.5 px-3.5 align-middle whitespace-nowrap text-slate-600 dark:text-slate-300">
                          {created.date}{created.time ? `, ${created.time}` : ''}
                        </td>

                        {/* EXPIRES AT */}
                        <td className="py-3.5 px-3.5 align-middle whitespace-nowrap text-slate-600 dark:text-slate-300">
                          {exp.date}{exp.time ? `, ${exp.time}` : ''}
                        </td>

                        {/* STATUS */}
                        <td className="py-3.5 px-3.5 align-middle whitespace-nowrap">
                          <span className={cn('inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold', badgeStyle.pill)}>
                            <span className={cn('h-1.5 w-1.5 rounded-full', badgeStyle.dot)} />
                            {link.status}
                          </span>
                        </td>

                        {/* ACTIONS */}
                        <td className="py-3.5 px-3.5 align-middle text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <Link href={`/custom-payment-links/${detailId}`}>
                              <Button size="icon" variant="ghost" className="h-8 w-8 text-indigo-600 hover:bg-indigo-50" title="View Payments & Details">
                                <Eye className="h-4 w-4" />
                              </Button>
                            </Link>
                            {link.publicPaymentUrl && (
                              <Button
                                size="icon"
                                variant="ghost"
                                className="h-8 w-8 text-muted-foreground hover:text-foreground"
                                onClick={() => copyText(link.publicPaymentUrl, `act-${detailId}`, 'Payment link')}
                                title="Copy public payment link"
                              >
                                {copiedKey === `act-${detailId}` ? <Check className="h-4 w-4 text-emerald-600" /> : <Copy className="h-4 w-4" />}
                              </Button>
                            )}
                            {isActive && canCancel && (
                              <Button
                                size="icon"
                                variant="ghost"
                                className="h-8 w-8 text-rose-600 hover:bg-rose-50"
                                onClick={() => setCancelTarget(link)}
                                title="Cancel active link"
                              >
                                <Ban className="h-4 w-4" />
                              </Button>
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
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-1 text-xs text-muted-foreground">
            <span>
              Showing page <strong>{page}</strong> of <strong>{totalPages}</strong> ({totalRecords.toLocaleString('en-IN')} total links)
            </span>
            <div className="flex items-center gap-1.5">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="h-8 px-2.5 text-xs"
              >
                <ChevronLeft className="h-3.5 w-3.5 mr-1" /> Prev
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => p + 1)}
                className="h-8 px-2.5 text-xs"
              >
                Next <ChevronRight className="h-3.5 w-3.5 ml-1" />
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Cancel Link Confirmation Modal */}
      <Dialog open={Boolean(cancelTarget)} onOpenChange={(open) => !open && setCancelTarget(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base font-bold text-rose-600">
              <Ban className="h-5 w-5" /> Cancel Custom Payment Link
            </DialogTitle>
            <DialogDescription className="text-xs pt-1">
              Are you sure you want to cancel link <strong>#{cancelTarget?.id}</strong> ({cancelTarget?.description})? Customers will no longer be able to complete payment using this URL.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="outline" size="sm" onClick={() => setCancelTarget(null)}>
              Keep Active
            </Button>
            <Button type="button" variant="destructive" size="sm" disabled={isCancelling} onClick={handleConfirmCancel}>
              {isCancelling ? 'Cancelling...' : 'Confirm Cancel Link'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export default function CustomPaymentLinksPage() {
  return (
    <Suspense
      fallback={
        <div className="py-24 flex justify-center">
          <LoadingSpinner size="lg" text="Loading Custom Payment Links..." />
        </div>
      }
    >
      <CustomPaymentLinksContent />
    </Suspense>
  );
}
