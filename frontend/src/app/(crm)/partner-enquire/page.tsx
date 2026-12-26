"use client";

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { PageHeader } from '@/components/layout/PageHeader';
import { StatsCard } from '@/components/dashboard/StatsCard';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { LoadingSpinner } from '@/components/shared/LoadingSpinner';
import { AccessRestrictedCard } from '@/components/external/AccessRestrictedCard';
import {
  copyToClipboard,
  formatIstDateTimeParts,
  getInitials,
} from '@/components/external/externalFormat';
import { useAuth } from '@/contexts/AuthContext';
import { useUrlPageState } from '@/hooks/useUrlPageState';
import api from '@/services/api';
import { cn } from '@/lib/utils';
import { toast } from 'sonner';
import {
  Handshake,
  Clock,
  CheckCircle2,
  Search,
  X,
  RefreshCw,
  Mail,
  Phone,
  Building2,
  Copy,
  Check,
  ChevronLeft,
  ChevronRight,
  Loader2,
} from 'lucide-react';

interface PartnerInquiryRecord {
  InquiryID: string | number;
  Name: string;
  Email?: string | null;
  Mobile?: string | null;
  Profession?: string | null;
  CompanyName?: string | null;
  City?: string | null;
  PartnerType?: string | null;
  Message?: string | null;
  CreatedAt?: string | null;
  IsContacted: boolean | number;
}

export default function PartnerEnquirePage() {
  const { isLoading: authLoading, hasPermission } = useAuth();
  const canView = hasPermission('partner-enquire', 'all', 'view');
  const canEdit = hasPermission('partner-enquire', 'all', 'edit');

  const [items, setItems] = useState<PartnerInquiryRecord[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [search, setSearch] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'contacted'>('all');
  const [dateFrom, setDateFrom] = useState<string>('');
  const [dateTo, setDateTo] = useState<string>('');
  const { pagination, setPagination } = useUrlPageState(20, 'pageSize');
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
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const fetchInquiries = useCallback(async () => {
    if (authLoading || !canView) return;
    setIsLoading(true);
    try {
      const res = await api.get('/external-inquiries/partner');
      if (res.data?.success) {
        const raw: PartnerInquiryRecord[] = Array.isArray(res.data.data) ? res.data.data : [];
        // Standard Partner Inquiries view filters !item.City to match AutomationCafe's Partner Inquiries module
        setItems(raw.filter((item) => !item.City || String(item.City).trim() === ''));
      }
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to load Partner inquiries');
    } finally {
      setIsLoading(false);
    }
  }, [authLoading, canView]);

  useEffect(() => {
    fetchInquiries();
  }, [fetchInquiries]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((row) => {
      const contacted = Boolean(row.IsContacted);
      if (statusFilter === 'pending' && contacted) return false;
      if (statusFilter === 'contacted' && !contacted) return false;

      if (dateFrom || dateTo) {
        const dStr = row.CreatedAt ? new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(row.CreatedAt)) : '';
        if (dateFrom && (!dStr || dStr < dateFrom)) return false;
        if (dateTo && (!dStr || dStr > dateTo)) return false;
      }

      if (q) {
        const hay = [row.Name, row.Email, row.Mobile, row.CompanyName, row.Profession, row.PartnerType, row.Message]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [items, search, statusFilter, dateFrom, dateTo]);

  const totalCount = items.length;
  const contactedCount = useMemo(() => items.filter((r) => Boolean(r.IsContacted)).length, [items]);
  const pendingCount = totalCount - contactedCount;

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const paginatedRows = useMemo(() => {
    const safePage = Math.min(page, totalPages);
    const start = (safePage - 1) * pageSize;
    return filtered.slice(start, start + pageSize);
  }, [filtered, page, pageSize, totalPages]);

  const handleCopy = async (text: string | null | undefined, key: string, label: string) => {
    if (await copyToClipboard(text)) {
      setCopiedKey(key);
      toast.success(`${label} copied`);
      setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1400);
    }
  };

  const handleToggleContacted = async (row: PartnerInquiryRecord) => {
    if (!canEdit) return;
    const idStr = String(row.InquiryID);
    const nextVal = !Boolean(row.IsContacted);
    setTogglingId(idStr);
    try {
      await api.patch(`/external-inquiries/partner/${idStr}`, { isContacted: nextVal });
      toast.success(`Marked as ${nextVal ? 'Contacted' : 'Pending'}`);
      setItems((prev) =>
        prev.map((item) => (String(item.InquiryID) === idStr ? { ...item, IsContacted: nextVal } : item))
      );
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to update status');
    } finally {
      setTogglingId(null);
    }
  };

  if (authLoading) {
    return (
      <div className="py-24 flex justify-center">
        <LoadingSpinner size="lg" text="Verifying permissions..." />
      </div>
    );
  }

  if (!canView) {
    return <AccessRestrictedCard moduleLabel="Partner Enquire" />;
  }

  const hasFilters = Boolean(search.trim()) || statusFilter !== 'all' || Boolean(dateFrom) || Boolean(dateTo);

  return (
    <div className="space-y-4">
      <PageHeader
        title="Partner Enquire"
        subtitle="Manage Partner program inquiries and outreach status"
        breadcrumbs={[{ label: 'Partner Enquire' }]}
        actions={
          <Button type="button" variant="outline" size="sm" onClick={fetchInquiries} className="h-9 gap-1.5 text-xs">
            <RefreshCw className={cn('h-3.5 w-3.5', isLoading && 'animate-spin')} />
            Refresh
          </Button>
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <StatsCard title="Total Partner Inquiries" value={totalCount} subtext="Standard partner leads" icon={Handshake} iconColor="text-indigo-600" isLoading={isLoading && items.length === 0} />
        <StatsCard title="Pending" value={pendingCount} subtext="Awaiting outreach" icon={Clock} iconColor="text-amber-600" isLoading={isLoading && items.length === 0} />
        <StatsCard title="Contacted" value={contactedCount} subtext="Outreach completed" icon={CheckCircle2} iconColor="text-emerald-600" isLoading={isLoading && items.length === 0} />
      </div>

      {/* Filters Toolbar */}
      <Card className="border-slate-200/80 dark:border-slate-800 bg-card shadow-none hover:shadow-none">
        <CardContent className="p-3.5 flex flex-wrap items-center gap-2.5">
          <div className="relative flex-1 min-w-[230px] max-w-sm">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground pointer-events-none" />
            <Input
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Search Name, Email, Mobile, Company..."
              className="h-9 pl-8 pr-8 text-xs bg-background"
            />
            {search && (
              <button
                type="button"
                onClick={() => {
                  setSearch('');
                  setPage(1);
                }}
                className="absolute right-2 top-1/2 -translate-y-1/2 p-0.5 rounded text-muted-foreground hover:text-foreground"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <Select
            value={statusFilter}
            onValueChange={(v: any) => {
              setStatusFilter(v);
              setPage(1);
            }}
          >
            <SelectTrigger className="h-9 w-[140px] text-xs bg-background">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Statuses</SelectItem>
              <SelectItem value="pending">Pending</SelectItem>
              <SelectItem value="contacted">Contacted</SelectItem>
            </SelectContent>
          </Select>

          <div className="flex items-center gap-1.5">
            <Input
              type="date"
              value={dateFrom}
              onChange={(e) => {
                setDateFrom(e.target.value);
                setPage(1);
              }}
              className="h-9 w-[135px] text-xs bg-background"
            />
            <span className="text-xs text-muted-foreground">–</span>
            <Input
              type="date"
              value={dateTo}
              onChange={(e) => {
                setDateTo(e.target.value);
                setPage(1);
              }}
              className="h-9 w-[135px] text-xs bg-background"
            />
          </div>

          {hasFilters && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                setSearch('');
                setStatusFilter('all');
                setDateFrom('');
                setDateTo('');
                setPage(1);
              }}
              className="h-9 px-2.5 text-xs bg-rose-50 text-rose-600 border border-rose-200 hover:bg-rose-100 gap-1"
            >
              <X className="h-3.5 w-3.5" />
              Clear
            </Button>
          )}
        </CardContent>
      </Card>

      {/* Main Table */}
      <Card className="relative overflow-hidden border-slate-200/80 dark:border-slate-800 bg-card shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
        {isLoading && (
          <div className="absolute top-0 left-0 right-0 h-0.5 bg-blue-100 dark:bg-blue-950 overflow-hidden z-20">
            <div className="h-full w-full bg-blue-600 animate-pulse" />
          </div>
        )}

        <div className="overflow-x-auto h-[calc(100vh-200px)] min-h-[560px] overflow-y-auto">
          <table className="w-full text-[13px] text-left border-collapse">
            <thead className="sticky top-0 z-10 bg-slate-50/95 dark:bg-slate-900/95 backdrop-blur-xs border-b border-border/80 text-[11px] uppercase tracking-wider text-muted-foreground">
              <tr>
                <th className="px-4 py-3 font-semibold">Partner Contact</th>
                <th className="px-4 py-3 font-semibold">Company &amp; Profession</th>
                <th className="px-4 py-3 font-semibold">Message</th>
                <th className="px-4 py-3 font-semibold">Status</th>
                <th className="px-4 py-3 font-semibold">Created</th>
                {canEdit && <th className="px-4 py-3 font-semibold text-right">Action</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60">
              {paginatedRows.length === 0 && !isLoading ? (
                <tr>
                  <td colSpan={canEdit ? 6 : 5} className="px-4 py-16 text-center text-xs text-muted-foreground">
                    No Partner inquiries found matching your filters.
                  </td>
                </tr>
              ) : (
                paginatedRows.map((row) => {
                  const contacted = Boolean(row.IsContacted);
                  const created = formatIstDateTimeParts(row.CreatedAt);
                  const busy = togglingId === String(row.InquiryID);
                  return (
                    <tr key={String(row.InquiryID)} className="hover:bg-slate-50/80 dark:hover:bg-slate-900/40 transition-colors">
                      <td className="px-4 py-3.5 align-top">
                        <div className="flex items-start gap-2.5">
                          <div className="h-8 w-8 rounded-full bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200/70 dark:border-indigo-800 flex items-center justify-center text-[11px] font-bold shrink-0">
                            {getInitials(row.Name)}
                          </div>
                          <div className="flex flex-col gap-0.5 min-w-[180px]">
                            <span className="font-semibold text-foreground">{row.Name || '-'}</span>
                            {row.Email && (
                              <div className="group/em flex items-center gap-1.5 text-[12px] text-muted-foreground">
                                <Mail className="h-3 w-3 text-blue-500 shrink-0" />
                                <span className="truncate max-w-[210px]">{row.Email}</span>
                                <button
                                  type="button"
                                  onClick={() => handleCopy(row.Email, `em:${row.InquiryID}`, 'Email')}
                                  className="opacity-0 group-hover/em:opacity-100 p-0.5 rounded hover:bg-muted"
                                >
                                  {copiedKey === `em:${row.InquiryID}` ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3" />}
                                </button>
                              </div>
                            )}
                            {row.Mobile && (
                              <div className="group/ph flex items-center gap-1.5 text-[12px] text-muted-foreground">
                                <Phone className="h-3 w-3 text-emerald-600 shrink-0" />
                                <span>{row.Mobile}</span>
                                <button
                                  type="button"
                                  onClick={() => handleCopy(row.Mobile, `ph:${row.InquiryID}`, 'Phone')}
                                  className="opacity-0 group-hover/ph:opacity-100 p-0.5 rounded hover:bg-muted"
                                >
                                  {copiedKey === `ph:${row.InquiryID}` ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3" />}
                                </button>
                              </div>
                            )}
                          </div>
                        </div>
                      </td>

                      <td className="px-4 py-3.5 align-top">
                        <div className="flex flex-col gap-0.5 text-[12px]">
                          <span className="font-medium text-foreground flex items-center gap-1">
                            <Building2 className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                            {row.CompanyName || '-'}
                          </span>
                          <span className="text-muted-foreground">
                            {row.Profession || row.PartnerType || '-'}
                          </span>
                        </div>
                      </td>

                      <td className="px-4 py-3.5 align-top max-w-[280px]">
                        <p className="text-xs text-muted-foreground whitespace-pre-wrap line-clamp-3">
                          {row.Message || '-'}
                        </p>
                      </td>

                      <td className="px-4 py-3.5 align-top whitespace-nowrap">
                        <span
                          className={cn(
                            'inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full border text-[11px] font-semibold',
                            contacted
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800'
                              : 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800'
                          )}
                        >
                          <span className={cn('h-1.5 w-1.5 rounded-full', contacted ? 'bg-emerald-500' : 'bg-amber-500')} />
                          {contacted ? 'Contacted' : 'Pending'}
                        </span>
                      </td>

                      <td className="px-4 py-3.5 align-top whitespace-nowrap text-[12px]">
                        <div className="flex flex-col leading-tight">
                          <span className="font-medium text-foreground">{created.dateStr}</span>
                          <span className="text-[11px] text-muted-foreground">{created.timeStr}</span>
                        </div>
                      </td>

                      {canEdit && (
                        <td className="px-4 py-3.5 align-top text-right whitespace-nowrap">
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={busy}
                            onClick={() => handleToggleContacted(row)}
                            className={cn(
                              'h-7 px-2.5 text-[11px] gap-1',
                              contacted
                                ? 'text-amber-700 border-amber-200 hover:bg-amber-50'
                                : 'text-emerald-700 border-emerald-200 hover:bg-emerald-50'
                            )}
                          >
                            {busy && <Loader2 className="h-3 w-3 animate-spin" />}
                            {contacted ? 'Mark Pending' : 'Mark Contacted'}
                          </Button>
                        </td>
                      )}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Numeric Pagination Footer */}
        <div className="px-4 py-3 border-t border-border/70 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs bg-muted/15">
          <div className="text-muted-foreground">
            Showing <strong className="text-foreground tabular-nums">{paginatedRows.length}</strong> of{' '}
            <strong className="text-foreground tabular-nums">{filtered.length}</strong> inquiries
          </div>
          <div className="flex items-center gap-1">
            <Button size="sm" variant="outline" disabled={page <= 1} onClick={() => setPage((p) => p - 1)} className="h-8 px-2 text-xs">
              <ChevronLeft className="h-3.5 w-3.5" /> Prev
            </Button>
            {Array.from({ length: Math.min(5, totalPages) }, (_, i) => {
              const start = Math.max(1, Math.min(page - 2, totalPages - 4));
              const pg = start + i;
              if (pg > totalPages) return null;
              return (
                <Button
                  key={pg}
                  size="sm"
                  variant={pg === page ? 'default' : 'outline'}
                  onClick={() => setPage(pg)}
                  className={cn('h-8 w-8 p-0 text-xs', pg === page && 'bg-indigo-600 text-white')}
                >
                  {pg}
                </Button>
              );
            })}
            <Button size="sm" variant="outline" disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)} className="h-8 px-2 text-xs">
              Next <ChevronRight className="h-3.5 w-3.5" />
            </Button>
          </div>
        </div>
      </Card>
    </div>
  );
}
