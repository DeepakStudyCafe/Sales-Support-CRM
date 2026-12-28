"use client";

import React, { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import * as XLSX from 'xlsx';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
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
  DialogFooter,
} from '@/components/ui/dialog';
import { LoadingSpinner } from '@/components/shared/LoadingSpinner';
import { useAuth } from '@/contexts/AuthContext';
import api from '@/services/api';
import { cn } from '@/lib/utils';
import { toast } from 'sonner';
import {
  ATTEMPT_STATUS_BADGE,
  CustomPaymentLinkRecord,
  CustomerPaymentAttemptRecord,
  LINK_STATUS_BADGE,
  LinkAuditLogRecord,
  formatInrFromPaise,
  formatInrFromRupees,
  formatIstDateTime,
  getLinkStats,
  resolveAmountDisplay,
} from '@/lib/customPaymentLinks';
import {
  ArrowLeft,
  Copy,
  Check,
  ExternalLink,
  Ban,
  Search,
  Download,
  Clock,
  ShieldAlert,
  ShieldCheck,
  History,
  Eye,
  ChevronLeft,
  ChevronRight,
  X,
  Users,
  Wallet,
  CheckCircle2,
  Link2,
} from 'lucide-react';

export default function CustomPaymentLinkDetailPage() {
  const params = useParams();
  const linkId = String(params?.id || '');

  const { isLoading: authLoading, hasPermission } = useAuth();
  const canView = hasPermission('custom-payment-links', 'all', 'view');
  const canCancel = hasPermission('custom-payment-links', 'all', 'cancel');
  const canExport = hasPermission('custom-payment-links', 'all', 'export');

  const [link, setLink] = useState<CustomPaymentLinkRecord | null>(null);
  const [auditLogs, setAuditLogs] = useState<LinkAuditLogRecord[]>([]);
  const [attempts, setAttempts] = useState<CustomerPaymentAttemptRecord[]>([]);
  const [totals, setTotals] = useState<{
    totalSuccessfulPayments?: number;
    totalCollectedPaise?: number;
    totalAttempts?: number;
  }>({});

  const [page, setPage] = useState(1);
  const limit = 20;
  const [totalPages, setTotalPages] = useState(1);
  const [totalAttempts, setTotalAttempts] = useState(0);

  const [searchInput, setSearchInput] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');

  const [isLoading, setIsLoading] = useState(true);
  const [isCustomersFetching, setIsCustomersFetching] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [isCancelOpen, setIsCancelOpen] = useState(false);
  const [isCancelling, setIsCancelling] = useState(false);
  const [selectedAttempt, setSelectedAttempt] = useState<CustomerPaymentAttemptRecord | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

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

  const fetchLinkDetails = useCallback(async () => {
    if (authLoading || !canView || !linkId) return;
    setIsLoading(true);
    try {
      const res = await api.get(`/custom-payment-links/${encodeURIComponent(linkId)}`);
      if (res.data?.success && res.data?.data) {
        const d = res.data.data;
        setLink(d.link || d);
        setAuditLogs(Array.isArray(d.auditLogs) ? d.auditLogs : []);
      }
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to load custom payment link details');
    } finally {
      setIsLoading(false);
    }
  }, [authLoading, canView, linkId]);

  const fetchCustomers = useCallback(async () => {
    if (authLoading || !canView || !linkId) return;
    setIsCustomersFetching(true);
    try {
      const qParams: Record<string, any> = { page, limit };
      if (appliedSearch.trim()) qParams.search = appliedSearch.trim();
      if (statusFilter !== 'ALL') qParams.status = statusFilter;

      const res = await api.get(`/custom-payment-links/${encodeURIComponent(linkId)}/customers`, {
        params: qParams,
      });
      if (res.data?.success) {
        setAttempts(Array.isArray(res.data.data) ? res.data.data : []);
        if (res.data.totals) setTotals(res.data.totals);
        const pg = res.data.pagination || {};
        setTotalPages(Math.max(1, Number(pg.totalPages || 1)));
        setTotalAttempts(Number(pg.total || pg.totalRecords || 0));
      }
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to load customer payment attempts');
    } finally {
      setIsCustomersFetching(false);
    }
  }, [authLoading, canView, linkId, page, limit, appliedSearch, statusFilter]);

  useEffect(() => {
    fetchLinkDetails();
  }, [fetchLinkDetails]);

  useEffect(() => {
    fetchCustomers();
  }, [fetchCustomers]);

  const handleCancelLink = async () => {
    if (!link) return;
    setIsCancelling(true);
    try {
      const res = await api.post(`/custom-payment-links/${encodeURIComponent(linkId)}/cancel`);
      if (res.data?.success) {
        toast.success(res.data.message || 'Custom payment link cancelled');
        setIsCancelOpen(false);
        fetchLinkDetails();
      }
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to cancel link');
    } finally {
      setIsCancelling(false);
    }
  };

  const handleExportCustomers = async () => {
    if (!linkId) return;
    setIsExporting(true);
    try {
      const qParams: Record<string, any> = { page: 1, limit: 100 };
      if (appliedSearch.trim()) qParams.search = appliedSearch.trim();
      if (statusFilter !== 'ALL') qParams.status = statusFilter;

      const res = await api.get(`/custom-payment-links/${encodeURIComponent(linkId)}/customers`, {
        params: qParams,
      });
      const list: CustomerPaymentAttemptRecord[] = Array.isArray(res.data?.data) ? res.data.data : [];
      if (list.length === 0) {
        toast.info('No customer payment records to export.');
        return;
      }

      const sheetRows = list.map((row) => {
        const amt = resolveAmountDisplay(row);
        const dt = formatIstDateTime(row.paidAtUtc || row.paidAt || row.createdAtUtc || row.createdAt);
        return {
          'Customer Name': row.fullName || row.customerName || '-',
          Email: row.email || row.customerEmail || '-',
          Phone: row.mobile || row.customerPhone || row.customerMobile || '-',
          GSTIN: row.gstin || '-',
          'Base Amount (INR)': amt.baseInr ?? 0,
          'GST (INR)': amt.gstInr ?? 0,
          'Total Paid (INR)': amt.totalInr ?? 0,
          'Payment Status': row.status,
          'Razorpay Payment ID': row.razorpayPaymentId || '-',
          'Razorpay Order ID': row.razorpayOrderId || '-',
          'Payment Method': row.paymentMethod || row.method || '-',
          'Verification Source': row.verificationSource || '-',
          'Payment Date': `${dt.date}${dt.time ? `, ${dt.time}` : ''}`.trim(),
          'Failure Reason': row.failureReason || '-',
        };
      });

      const ws = XLSX.utils.json_to_sheet(sheetRows);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'Customer Payments');
      XLSX.writeFile(wb, `custom-link-${link?.id || linkId}-payments.xlsx`);
      toast.success(`Exported ${list.length} records`);
    } catch {
      toast.error('Failed to export customer payments');
    } finally {
      setIsExporting(false);
    }
  };

  if (authLoading || isLoading) {
    return (
      <div className="py-24 flex justify-center">
        <LoadingSpinner size="lg" text="Loading custom payment link..." />
      </div>
    );
  }

  if (!canView) {
    return (
      <div className="mx-auto max-w-lg mt-12 rounded-2xl border bg-card p-8 text-center space-y-3">
        <ShieldAlert className="h-12 w-12 text-amber-500 mx-auto" />
        <h2 className="text-lg font-bold">Access Restricted</h2>
        <p className="text-xs text-muted-foreground">You do not have permission to view this page.</p>
      </div>
    );
  }

  if (!link) {
    return (
      <div className="mx-auto max-w-lg mt-12 rounded-2xl border bg-card p-8 text-center space-y-3">
        <h2 className="text-lg font-bold">Custom Payment Link Not Found</h2>
        <Link href="/custom-payment-links">
          <Button size="sm" variant="outline">
            <ChevronLeft className="h-4 w-4 mr-1" /> Back to Custom Payment Links
          </Button>
        </Link>
      </div>
    );
  }

  const amt = resolveAmountDisplay(link);
  const linkStats = getLinkStats(link);
  const badgeStyle = LINK_STATUS_BADGE[String(link.status || '').toUpperCase()] || LINK_STATUS_BADGE.EXPIRED;
  const expiryFmt = formatIstDateTime(linkStats.expiresRaw);
  const createdFmt = formatIstDateTime(linkStats.createdRaw);
  const isFixed = link.paymentType === 'FIXED';
  const isCancelledOrExpired = ['CANCELLED', 'EXPIRED'].includes(String(link.status || '').toUpperCase());

  const collectedPaise = Number(totals.totalCollectedPaise ?? linkStats.collectedPaise ?? 0);
  const paidCount = Number(totals.totalSuccessfulPayments ?? linkStats.paid ?? 0);
  const attemptCount = Number(totals.totalAttempts ?? linkStats.attempts ?? totalAttempts ?? 0);

  return (
    <div className="space-y-4">
      {/* Top Link Hero Header Card (Matched 1:1 to Screenshot Design) */}
      <Card className="border-slate-200/90 dark:border-slate-800 rounded-2xl shadow-xs">
        <CardContent className="p-5 space-y-4">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="flex items-start gap-3.5 min-w-0">
              <Link
                href="/custom-payment-links"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors mt-0.5"
                title="Back to Custom Payment Links"
              >
                <ArrowLeft className="h-4 w-4" />
              </Link>
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="text-lg sm:text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
                    Link #{link.id} &mdash; {link.description}
                  </h1>
                  <Badge variant="outline" className="text-[11px] font-semibold bg-slate-100/80 dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300">
                    {isFixed ? 'Fixed' : 'Customer Entered'}
                  </Badge>
                  <Badge variant="outline" className={cn('text-[11px] font-bold', badgeStyle.pill)}>
                    {link.status}
                  </Badge>
                </div>
                <p className="text-xs text-slate-500">
                  Created By:{' '}
                  <strong className="text-slate-700 dark:text-slate-300">{link.createdByName || '-'}</strong>
                  {link.createdByRole ? ` (${link.createdByRole})` : ''} &bull; Created on{' '}
                  {createdFmt.date}
                  {createdFmt.time ? `, ${createdFmt.time}` : ''} &bull; Expires on{' '}
                  <strong className="text-slate-700 dark:text-slate-300">
                    {expiryFmt.date}
                    {expiryFmt.time ? `, ${expiryFmt.time}` : ''}
                  </strong>
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {link.publicPaymentUrl && (
                <>
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => copyText(link.publicPaymentUrl, 'detail_url', 'Payment URL')}
                    className="h-9 gap-1.5 text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white rounded-xl px-3.5"
                  >
                    {copiedKey === 'detail_url' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                    Copy Payment URL
                  </Button>
                  <a href={link.publicPaymentUrl} target="_blank" rel="noopener noreferrer">
                    <Button type="button" variant="outline" size="sm" className="h-9 gap-1.5 text-xs font-semibold rounded-xl">
                      <ExternalLink className="h-3.5 w-3.5" /> Open Public Link
                    </Button>
                  </a>
                </>
              )}

              {!isCancelledOrExpired && canCancel && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setIsCancelOpen(true)}
                  className="h-9 gap-1.5 text-xs font-semibold rounded-xl border-rose-200 bg-rose-50/70 text-rose-600 hover:bg-rose-100 hover:text-rose-700 dark:border-rose-900 dark:bg-rose-950/30 dark:text-rose-400"
                >
                  <Ban className="h-3.5 w-3.5" /> Cancel Link
                </Button>
              )}
            </div>
          </div>

          {/* Public Payment URL Strip */}
          {link.publicPaymentUrl && (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 px-4 py-2.5 text-xs">
              <div className="flex items-center gap-2 min-w-0">
                <Link2 className="h-3.5 w-3.5 text-blue-600 shrink-0" />
                <a
                  href={link.publicPaymentUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-mono text-slate-700 dark:text-slate-300 hover:text-blue-600 truncate"
                >
                  {link.publicPaymentUrl}
                </a>
              </div>
              {link.razorpayAccountAlias && (
                <span className="text-[11px] text-slate-500 shrink-0">
                  Account: <strong className="font-mono text-slate-800 dark:text-slate-200">{link.razorpayAccountAlias}</strong>
                </span>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      {/* 4 KPI Summary Cards (Matched 1:1 to Screenshot) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        <Card className="border-slate-200/80 dark:border-slate-800 rounded-2xl shadow-xs">
          <CardContent className="p-4 space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">TOTAL COLLECTED</span>
              <Wallet className="h-4 w-4 text-emerald-600" />
            </div>
            <div className="text-2xl font-extrabold text-emerald-600 dark:text-emerald-400 tabular-nums">
              {formatInrFromPaise(collectedPaise)}
            </div>
            <p className="text-[11px] text-slate-500">Verified successful payments only</p>
          </CardContent>
        </Card>

        <Card className="border-slate-200/80 dark:border-slate-800 rounded-2xl shadow-xs">
          <CardContent className="p-4 space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">SUCCESSFUL PAYMENTS</span>
              <CheckCircle2 className="h-4 w-4 text-blue-600" />
            </div>
            <div className="text-2xl font-extrabold text-slate-900 dark:text-slate-100 tabular-nums">
              {paidCount}
            </div>
            <p className="text-[11px] text-slate-500">Out of {attemptCount} total attempts</p>
          </CardContent>
        </Card>

        <Card className="border-slate-200/80 dark:border-slate-800 rounded-2xl shadow-xs">
          <CardContent className="p-4 space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">LINK AMOUNT</span>
              <ShieldCheck className="h-4 w-4 text-violet-600" />
            </div>
            <div className="text-xl font-extrabold text-slate-900 dark:text-slate-100 tabular-nums">
              {isFixed && amt.totalInr !== null ? formatInrFromRupees(amt.totalInr) : 'Customer Entered'}
            </div>
            <p className="text-[11px] text-slate-500">
              {isFixed && amt.baseInr !== null && amt.gstInr !== null
                ? `Base ${formatInrFromRupees(amt.baseInr)} + ${formatInrFromRupees(amt.gstInr)} GST`
                : '18% GST added automatically'}
            </p>
          </CardContent>
        </Card>

        <Card className="border-slate-200/80 dark:border-slate-800 rounded-2xl shadow-xs">
          <CardContent className="p-4 space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">VALIDITY</span>
              <Clock className="h-4 w-4 text-amber-600" />
            </div>
            <div className="text-base font-extrabold text-slate-900 dark:text-slate-100 pt-0.5">
              {expiryFmt.date}
              {expiryFmt.time ? `, ${expiryFmt.time}` : ''}
            </div>
            <p className="text-[11px] text-slate-500">Custom expiry (UTC stored)</p>
          </CardContent>
        </Card>
      </div>

      {/* Customers Who Used This Link Card (Matched 1:1 to Screenshot Design) */}
      <Card className="border-slate-200/80 dark:border-slate-800 rounded-2xl shadow-xs overflow-hidden">
        <CardHeader className="p-5 pb-4 border-b border-slate-100 dark:border-slate-800/80 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <CardTitle className="text-base font-bold flex items-center gap-2 text-slate-900 dark:text-slate-100">
              <Users className="h-4 w-4 text-blue-600" />
              Customers Who Used This Link
            </CardTitle>
            <p className="text-xs text-slate-500 mt-0.5">
              Every customer submission and payment attempt is stored separately with GST breakdown.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                setPage(1);
                setAppliedSearch(searchInput.trim());
              }}
              className="relative w-56"
            >
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
              <Input
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Search customer, email, GST..."
                className="h-9 pl-8 pr-7 text-xs rounded-xl bg-white dark:bg-slate-950"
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
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </form>

            <Select value={statusFilter} onValueChange={(v) => { setStatusFilter(v); setPage(1); }}>
              <SelectTrigger className="w-[125px] h-9 text-xs rounded-xl bg-white dark:bg-slate-950">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">All Status</SelectItem>
                <SelectItem value="PAID">Paid</SelectItem>
                <SelectItem value="INITIATED">Initiated</SelectItem>
                <SelectItem value="PENDING">Pending</SelectItem>
                <SelectItem value="FAILED">Failed</SelectItem>
                <SelectItem value="CANCELLED">Cancelled</SelectItem>
                <SelectItem value="EXPIRED">Expired</SelectItem>
              </SelectContent>
            </Select>

            {canExport && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleExportCustomers}
                disabled={isExporting}
                className="h-9 gap-1.5 text-xs font-semibold rounded-xl border-emerald-200 bg-emerald-50/70 text-emerald-700 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-300"
              >
                <Download className="h-3.5 w-3.5" /> Export Excel
              </Button>
            )}
          </div>
        </CardHeader>

        <CardContent className="p-0">
          <div className="relative overflow-x-auto">
            {isCustomersFetching && (
              <div className="absolute top-0 left-0 right-0 h-0.5 bg-blue-500 animate-pulse z-10" />
            )}
            <table className="w-full text-xs">
              <thead className="bg-slate-50/80 dark:bg-slate-900/50 border-b text-[11px] uppercase tracking-wide text-slate-500">
                <tr className="text-left">
                  <th className="py-3 px-4 font-semibold whitespace-nowrap">CUSTOMER NAME</th>
                  <th className="py-3 px-4 font-semibold whitespace-nowrap">EMAIL</th>
                  <th className="py-3 px-4 font-semibold whitespace-nowrap">PHONE</th>
                  <th className="py-3 px-4 font-semibold whitespace-nowrap">GSTIN</th>
                  <th className="py-3 px-4 font-semibold whitespace-nowrap">BASE AMOUNT</th>
                  <th className="py-3 px-4 font-semibold whitespace-nowrap">GST</th>
                  <th className="py-3 px-4 font-semibold whitespace-nowrap">TOTAL PAID</th>
                  <th className="py-3 px-4 font-semibold whitespace-nowrap">PAYMENT STATUS</th>
                  <th className="py-3 px-4 font-semibold whitespace-nowrap">PAYMENT DATE</th>
                  <th className="py-3 px-4 font-semibold text-right whitespace-nowrap">DETAILS</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {attempts.length === 0 ? (
                  <tr>
                    <td colSpan={10} className="py-12 text-center text-muted-foreground">
                      No customer payment attempts recorded yet.
                    </td>
                  </tr>
                ) : (
                  attempts.map((a, idx) => {
                    const rowKey = String(a.transactionUuid || a.transactionId || a.id || idx);
                    const custName = a.fullName || a.customerName || 'Guest Customer';
                    const custEmail = a.email || a.customerEmail || '-';
                    const custPhone = a.mobile || a.customerPhone || a.customerMobile || '-';
                    const aAmt = resolveAmountDisplay(a);
                    const dt = formatIstDateTime(a.paidAtUtc || a.paidAt || a.createdAtUtc || a.createdAt);
                    const pill =
                      ATTEMPT_STATUS_BADGE[String(a.status || '').toUpperCase()] ||
                      'bg-slate-100 text-slate-700 border-slate-200';
                    return (
                      <tr
                        key={rowKey}
                        onClick={() => setSelectedAttempt(a)}
                        className="hover:bg-slate-50/70 dark:hover:bg-slate-900/40 cursor-pointer transition-colors"
                      >
                        <td className="py-3.5 px-4 font-bold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                          {custName}
                        </td>
                        <td className="py-3.5 px-4 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                          {custEmail}
                        </td>
                        <td className="py-3.5 px-4 text-slate-600 dark:text-slate-300 whitespace-nowrap tabular-nums">
                          {custPhone}
                        </td>
                        <td className="py-3.5 px-4 text-slate-600 dark:text-slate-300 whitespace-nowrap font-mono text-[11px]">
                          {a.gstin || '—'}
                        </td>
                        <td className="py-3.5 px-4 text-slate-700 dark:text-slate-300 whitespace-nowrap tabular-nums">
                          {aAmt.baseInr !== null ? formatInrFromRupees(aAmt.baseInr) : '—'}
                        </td>
                        <td className="py-3.5 px-4 text-slate-500 whitespace-nowrap tabular-nums">
                          {aAmt.gstInr !== null ? formatInrFromRupees(aAmt.gstInr) : '—'}
                        </td>
                        <td className="py-3.5 px-4 font-bold text-slate-900 dark:text-slate-100 whitespace-nowrap tabular-nums">
                          {aAmt.totalInr !== null ? formatInrFromRupees(aAmt.totalInr) : '—'}
                        </td>
                        <td className="py-3.5 px-4 whitespace-nowrap">
                          <Badge variant="outline" className={cn('text-[10px] font-bold rounded-full px-2.5 py-0.5', pill)}>
                            {a.status}
                          </Badge>
                        </td>
                        <td className="py-3.5 px-4 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                          {dt.date}{dt.time ? `, ${dt.time}` : ''}
                        </td>
                        <td className="py-3.5 px-4 text-right whitespace-nowrap">
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="h-7 px-2.5 rounded-lg text-[11px] font-semibold gap-1 border-slate-200 dark:border-slate-700"
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedAttempt(a);
                            }}
                          >
                            <Eye className="h-3 w-3" /> Inspect
                          </Button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          <div className="flex items-center justify-between text-xs text-muted-foreground px-5 py-3 border-t border-slate-100 dark:border-slate-800/80">
            <span>
              Page <strong>{page}</strong> of <strong>{totalPages}</strong> ({totalAttempts} attempts)
            </span>
            <div className="flex items-center gap-1.5">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="h-7 px-2 text-xs"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => p + 1)}
                className="h-7 px-2 text-xs"
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Audit Log Timeline Card */}
      <Card className="border-slate-200/80 dark:border-slate-800 rounded-2xl shadow-xs">
        <CardHeader className="pb-3 border-b border-slate-100 dark:border-slate-800/80">
          <CardTitle className="text-sm font-bold flex items-center gap-2">
            <History className="h-4 w-4 text-muted-foreground" />
            Audit Log Timeline ({auditLogs.length})
          </CardTitle>
        </CardHeader>
        <CardContent className="p-5 max-h-80 overflow-y-auto">
          {auditLogs.length === 0 ? (
            <p className="text-xs text-muted-foreground text-center py-4">No audit events recorded yet.</p>
          ) : (
            <div className="relative pl-4 space-y-3.5 before:absolute before:left-1.5 before:top-1.5 before:bottom-1.5 before:w-px before:bg-border">
              {auditLogs.map((log, idx) => {
                const dt = formatIstDateTime(log.createdAtUtc || log.createdAt);
                const msgText = log.details || log.message || log.description;
                return (
                  <div key={String(log.id || idx)} className="relative text-xs space-y-0.5">
                    <span className="absolute -left-[13px] top-1.5 h-2 w-2 rounded-full bg-indigo-500" />
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-foreground">{log.action || log.eventType || 'Event'}</span>
                      <span className="text-[10px] text-muted-foreground whitespace-nowrap">
                        {dt.date}{dt.time ? `, ${dt.time}` : ''}
                      </span>
                    </div>
                    {msgText && <p className="text-muted-foreground leading-snug">{msgText}</p>}
                    {(log.actorName || log.actorType) && (
                      <p className="text-[10px] text-muted-foreground">
                        By {log.actorName || log.actorType}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Attempt Detail Modal */}
      <Dialog open={Boolean(selectedAttempt)} onOpenChange={(open) => !open && setSelectedAttempt(null)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="text-base font-bold">Customer Payment Attempt Details</DialogTitle>
            <DialogDescription className="text-xs">
              Live attempt telemetry from AutomationCafe
            </DialogDescription>
          </DialogHeader>
          {selectedAttempt && (
            <div className="space-y-3 text-xs py-2">
              <div className="grid grid-cols-2 gap-3 rounded-lg border p-3 bg-muted/20">
                <div>
                  <span className="text-muted-foreground block">Customer Name</span>
                  <span className="font-semibold">{selectedAttempt.fullName || selectedAttempt.customerName || '-'}</span>
                </div>
                <div>
                  <span className="text-muted-foreground block">Status</span>
                  <span className="font-bold">{selectedAttempt.status}</span>
                </div>
                <div>
                  <span className="text-muted-foreground block">Email</span>
                  <span className="font-medium break-all">{selectedAttempt.email || selectedAttempt.customerEmail || '-'}</span>
                </div>
                <div>
                  <span className="text-muted-foreground block">Phone</span>
                  <span className="font-mono">{selectedAttempt.mobile || selectedAttempt.customerPhone || selectedAttempt.customerMobile || '-'}</span>
                </div>
                <div>
                  <span className="text-muted-foreground block">GSTIN</span>
                  <span className="font-mono">{selectedAttempt.gstin || '-'}</span>
                </div>
                <div>
                  <span className="text-muted-foreground block">Method</span>
                  <span className="uppercase font-medium">{selectedAttempt.paymentMethod || selectedAttempt.method || '-'}</span>
                </div>
              </div>

              <div className="space-y-1.5 rounded-lg border p-3 font-mono text-[11px]">
                <div className="flex justify-between gap-2">
                  <span className="text-muted-foreground">Payment ID:</span>
                  <span>{selectedAttempt.razorpayPaymentId || '-'}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-muted-foreground">Order ID:</span>
                  <span>{selectedAttempt.razorpayOrderId || '-'}</span>
                </div>
                {selectedAttempt.razorpayPaymentLinkId && (
                  <div className="flex justify-between gap-2">
                    <span className="text-muted-foreground">Payment Link ID:</span>
                    <span>{selectedAttempt.razorpayPaymentLinkId}</span>
                  </div>
                )}
                <div className="flex justify-between gap-2">
                  <span className="text-muted-foreground">Verification Source:</span>
                  <span>{selectedAttempt.verificationSource || '-'}</span>
                </div>
              </div>

              {selectedAttempt.failureReason && (
                <div className="rounded-lg border border-rose-200 bg-rose-50 dark:bg-rose-950/30 p-3 text-rose-700 dark:text-rose-300">
                  <strong>Failure Reason:</strong> {selectedAttempt.failureReason}
                </div>
              )}
            </div>
          )}
          <DialogFooter>
            <Button size="sm" variant="outline" onClick={() => setSelectedAttempt(null)}>Close</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Cancel Link Confirmation Modal */}
      <Dialog open={isCancelOpen} onOpenChange={setIsCancelOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base font-bold text-rose-600">
              <Ban className="h-5 w-5" /> Cancel Custom Payment Link
            </DialogTitle>
            <DialogDescription className="text-xs pt-1">
              Cancelling link <strong>#{link.id}</strong> immediately disables checkout for customers. This cannot be undone.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="outline" size="sm" onClick={() => setIsCancelOpen(false)}>
              Keep Active
            </Button>
            <Button type="button" variant="destructive" size="sm" disabled={isCancelling} onClick={handleCancelLink}>
              {isCancelling ? 'Cancelling...' : 'Confirm Cancel'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
