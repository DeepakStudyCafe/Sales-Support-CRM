"use client";

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { PageHeader } from '@/components/layout/PageHeader';
import { StatsCard } from '@/components/dashboard/StatsCard';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Switch } from '@/components/ui/switch';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import { ConfirmDialog } from '@/components/shared/ConfirmDialog';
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
  FileSpreadsheet,
  Clock,
  CheckCircle2,
  Search,
  X,
  RefreshCw,
  Mail,
  Phone,
  MapPin,
  Building2,
  Copy,
  Check,
  MessageSquare,
  Trash2,
  Pencil,
  ChevronLeft,
  ChevronRight,
  Loader2,
} from 'lucide-react';

interface TallyInquiryRecord {
  InquiryID: string | number;
  Name: string;
  Email?: string | null;
  Mobile?: string | null;
  City?: string | null;
  PartnerType?: string | null;
  CompanyName?: string | null;
  Message?: string | null;
  CreatedAt?: string | null;
  IsContacted: boolean | number;
  ResponseText?: string | null;
  ContactedAt?: string | null;
  AdminID?: string | number | null;
  AdminName?: string | null;
}

export default function TallyEnquirePage() {
  const { user, isLoading: authLoading, hasPermission } = useAuth();
  const canView = hasPermission('tally-enquire', 'all', 'view');
  const canEdit = hasPermission('tally-enquire', 'all', 'edit');
  const canDelete = user?.roleName === 'Super Admin' || hasPermission('tally-enquire', 'all', 'delete');

  const [items, setItems] = useState<TallyInquiryRecord[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [search, setSearch] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'contacted'>('all');
  const [typeFilter, setTypeFilter] = useState<string>('all');
  const [sortOrder, setSortOrder] = useState<'newest' | 'oldest' | 'name_asc' | 'city_asc'>('newest');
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
  const setPageSize = useCallback(
    (val: number) => setPagination((prev) => ({ ...prev, limit: val })),
    [setPagination]
  );
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Update Modal state
  const [editingRow, setEditingRow] = useState<TallyInquiryRecord | null>(null);
  const [editContacted, setEditContacted] = useState<boolean>(true);
  const [editNotes, setEditNotes] = useState<string>('');
  const [isSaving, setIsSaving] = useState<boolean>(false);

  // Delete Confirm state
  const [deleteTarget, setDeleteTarget] = useState<TallyInquiryRecord | null>(null);

  const fetchInquiries = useCallback(async (opts?: { silent?: boolean }) => {
    if (authLoading || !canView) return;
    if (!opts?.silent) setIsLoading(true);
    try {
      const res = await api.get('/external-inquiries/tally-partner');
      if (res.data?.success) {
        setItems(Array.isArray(res.data.data) ? res.data.data : []);
      }
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to load Tally inquiries');
    } finally {
      if (!opts?.silent) setIsLoading(false);
    }
  }, [authLoading, canView]);

  useEffect(() => {
    fetchInquiries();
  }, [fetchInquiries]);

  const partnerTypeOptions = useMemo(() => {
    const set = new Set<string>();
    for (const row of items) {
      const t = String(row.PartnerType || '').trim();
      if (t) set.add(t);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [items]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = items.filter((row) => {
      const contacted = Boolean(row.IsContacted);
      if (statusFilter === 'pending' && contacted) return false;
      if (statusFilter === 'contacted' && !contacted) return false;
      if (typeFilter !== 'all' && String(row.PartnerType || '').trim() !== typeFilter) return false;

      if (dateFrom || dateTo) {
        const dStr = row.CreatedAt ? new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(row.CreatedAt)) : '';
        if (dateFrom && (!dStr || dStr < dateFrom)) return false;
        if (dateTo && (!dStr || dStr > dateTo)) return false;
      }

      if (q) {
        const hay = [row.Name, row.Email, row.Mobile, row.CompanyName, row.City, row.PartnerType, row.Message]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    list.sort((a, b) => {
      if (sortOrder === 'oldest') {
        return new Date(a.CreatedAt || 0).getTime() - new Date(b.CreatedAt || 0).getTime();
      }
      if (sortOrder === 'name_asc') {
        return String(a.Name || '').localeCompare(String(b.Name || ''));
      }
      if (sortOrder === 'city_asc') {
        return String(a.City || '').localeCompare(String(b.City || ''));
      }
      return new Date(b.CreatedAt || 0).getTime() - new Date(a.CreatedAt || 0).getTime();
    });

    return list;
  }, [items, search, statusFilter, typeFilter, dateFrom, dateTo, sortOrder]);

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

  const openEditModal = (row: TallyInquiryRecord) => {
    setEditingRow(row);
    setEditContacted(Boolean(row.IsContacted));
    setEditNotes(row.ResponseText || '');
  };

  const handleSaveUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingRow || !canEdit) return;
    setIsSaving(true);
    try {
      await api.patch(`/external-inquiries/tally-partner/${editingRow.InquiryID}`, {
        isContacted: editContacted,
        responseText: editNotes.trim() || null,
      });
      toast.success('Tally inquiry updated');
      setEditingRow(null);
      await fetchInquiries({ silent: true });
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to update inquiry');
    } finally {
      setIsSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget || !canDelete) return;
    try {
      await api.delete(`/external-inquiries/tally-partner/${deleteTarget.InquiryID}`);
      toast.success('Tally inquiry deleted');
      setDeleteTarget(null);
      await fetchInquiries({ silent: true });
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to delete inquiry');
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
    return <AccessRestrictedCard moduleLabel="Tally Enquire" />;
  }

  const hasFilters = Boolean(search.trim()) || statusFilter !== 'all' || typeFilter !== 'all' || Boolean(dateFrom) || Boolean(dateTo);

  return (
    <div className="space-y-4">
      <PageHeader
        title="Tally Enquire"
        subtitle="Manage Tally Partner inquiries, contact follow-ups, and response notes"
        breadcrumbs={[{ label: 'Tally Enquire' }]}
        actions={
          <Button type="button" variant="outline" size="sm" onClick={() => fetchInquiries()} className="h-9 gap-1.5 text-xs">
            <RefreshCw className={cn('h-3.5 w-3.5', isLoading && 'animate-spin')} />
            Refresh
          </Button>
        }
      />

      {/* Summary KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <StatsCard title="Total Inquiries" value={totalCount} subtext="All Tally partner leads" icon={FileSpreadsheet} iconColor="text-indigo-600" isLoading={isLoading && items.length === 0} />
        <StatsCard title="Pending Follow-up" value={pendingCount} subtext="Awaiting contact" icon={Clock} iconColor="text-amber-600" isLoading={isLoading && items.length === 0} />
        <StatsCard title="Contacted" value={contactedCount} subtext="Follow-up recorded" icon={CheckCircle2} iconColor="text-emerald-600" isLoading={isLoading && items.length === 0} />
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
              placeholder="Search Name, Email, Mobile, Company, City..."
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
            <SelectTrigger className="h-9 w-[135px] text-xs bg-background">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Statuses</SelectItem>
              <SelectItem value="pending">Pending</SelectItem>
              <SelectItem value="contacted">Contacted</SelectItem>
            </SelectContent>
          </Select>

          <Select
            value={typeFilter}
            onValueChange={(v) => {
              setTypeFilter(v);
              setPage(1);
            }}
          >
            <SelectTrigger className="h-9 w-[165px] text-xs bg-background">
              <SelectValue placeholder="All Requirements" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Partner Types</SelectItem>
              {partnerTypeOptions.map((pt) => (
                <SelectItem key={pt} value={pt}>
                  {pt}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select value={sortOrder} onValueChange={(v: any) => setSortOrder(v)}>
            <SelectTrigger className="h-9 w-[130px] text-xs bg-background">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="newest">Newest First</SelectItem>
              <SelectItem value="oldest">Oldest First</SelectItem>
              <SelectItem value="name_asc">Name A–Z</SelectItem>
              <SelectItem value="city_asc">City A–Z</SelectItem>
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
              className="h-9 w-[132px] text-xs bg-background"
            />
            <span className="text-xs text-muted-foreground">–</span>
            <Input
              type="date"
              value={dateTo}
              onChange={(e) => {
                setDateTo(e.target.value);
                setPage(1);
              }}
              className="h-9 w-[132px] text-xs bg-background"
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
                setTypeFilter('all');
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
                <th className="px-4 py-3 font-semibold">Inquiry / Contact</th>
                <th className="px-4 py-3 font-semibold">Company &amp; City</th>
                <th className="px-4 py-3 font-semibold">Requirement</th>
                <th className="px-4 py-3 font-semibold">Message</th>
                <th className="px-4 py-3 font-semibold">Status &amp; Notes</th>
                <th className="px-4 py-3 font-semibold">Created</th>
                {(canEdit || canDelete) && <th className="px-4 py-3 font-semibold text-right">Actions</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60">
              {paginatedRows.length === 0 && !isLoading ? (
                <tr>
                  <td colSpan={7} className="px-4 py-16 text-center text-xs text-muted-foreground">
                    No Tally Partner inquiries found matching your filters.
                  </td>
                </tr>
              ) : (
                paginatedRows.map((row) => {
                  const contacted = Boolean(row.IsContacted);
                  const created = formatIstDateTimeParts(row.CreatedAt);
                  return (
                    <tr key={String(row.InquiryID)} className="hover:bg-slate-50/80 dark:hover:bg-slate-900/40 transition-colors">
                      {/* Avatar + Name + Email/Mobile */}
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
                                <span className="truncate max-w-[200px]">{row.Email}</span>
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

                      {/* Company & City */}
                      <td className="px-4 py-3.5 align-top">
                        <div className="flex flex-col gap-0.5 text-[12px]">
                          <span className="font-medium text-foreground flex items-center gap-1">
                            <Building2 className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                            {row.CompanyName || '-'}
                          </span>
                          <span className="text-muted-foreground flex items-center gap-1">
                            <MapPin className="h-3 w-3 shrink-0" />
                            {row.City || '-'}
                          </span>
                        </div>
                      </td>

                      {/* PartnerType */}
                      <td className="px-4 py-3.5 align-top whitespace-nowrap">
                        {row.PartnerType ? (
                          <span className="inline-flex items-center px-2.5 py-0.5 rounded-md border border-blue-200/80 bg-blue-50/70 text-blue-700 dark:border-blue-800/70 dark:bg-blue-950/50 dark:text-blue-300 text-[11px] font-semibold">
                            {row.PartnerType}
                          </span>
                        ) : (
                          <span className="text-muted-foreground">-</span>
                        )}
                      </td>

                      {/* Message */}
                      <td className="px-4 py-3.5 align-top max-w-[260px]">
                        <p className="text-xs text-muted-foreground whitespace-pre-wrap line-clamp-3">
                          {row.Message || '-'}
                        </p>
                      </td>

                      {/* Contacted Status & Response Notes */}
                      <td className="px-4 py-3.5 align-top min-w-[180px]">
                        <div className="flex flex-col items-start gap-1">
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
                          {row.ResponseText && (
                            <p className="text-[11.5px] text-foreground flex items-start gap-1">
                              <MessageSquare className="h-3 w-3 text-muted-foreground mt-0.5 shrink-0" />
                              <span className="line-clamp-2">{row.ResponseText}</span>
                            </p>
                          )}
                          {row.AdminName && (
                            <span className="text-[11px] text-muted-foreground">By: {row.AdminName}</span>
                          )}
                        </div>
                      </td>

                      {/* Created */}
                      <td className="px-4 py-3.5 align-top whitespace-nowrap text-[12px]">
                        <div className="flex flex-col leading-tight">
                          <span className="font-medium text-foreground">{created.dateStr}</span>
                          <span className="text-[11px] text-muted-foreground">{created.timeStr}</span>
                        </div>
                      </td>

                      {/* Actions */}
                      {(canEdit || canDelete) && (
                        <td className="px-4 py-3.5 align-top text-right whitespace-nowrap">
                          <div className="flex items-center justify-end gap-1.5">
                            {canEdit && (
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                onClick={() => openEditModal(row)}
                                className="h-7 px-2.5 text-[11px] gap-1"
                              >
                                <Pencil className="h-3 w-3" />
                                Update
                              </Button>
                            )}
                            {canDelete && (
                              <Button
                                type="button"
                                size="icon"
                                variant="ghost"
                                onClick={() => setDeleteTarget(row)}
                                className="h-7 w-7 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                                title="Delete Inquiry"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </Button>
                            )}
                          </div>
                        </td>
                      )}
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
            Showing <strong className="text-foreground tabular-nums">{paginatedRows.length}</strong> of{' '}
            <strong className="text-foreground tabular-nums">{filtered.length}</strong> filtered inquiries
          </div>
          <div className="flex items-center gap-3">
            <div className="flex items-center gap-1.5">
              <span className="text-muted-foreground">Rows:</span>
              <Select
                value={String(pageSize)}
                onValueChange={(v) => {
                  setPageSize(Number(v));
                  setPage(1);
                }}
              >
                <SelectTrigger className="h-8 w-[68px] text-xs bg-background">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="10">10</SelectItem>
                  <SelectItem value="20">20</SelectItem>
                  <SelectItem value="50">50</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="flex items-center gap-1">
              <Button size="sm" variant="outline" disabled={page <= 1} onClick={() => setPage((p) => p - 1)} className="h-8 px-2 text-xs">
                <ChevronLeft className="h-3.5 w-3.5" /> Prev
              </Button>
              <span className="px-2 tabular-nums font-medium">
                {Math.min(page, totalPages)} / {totalPages}
              </span>
              <Button size="sm" variant="outline" disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)} className="h-8 px-2 text-xs">
                Next <ChevronRight className="h-3.5 w-3.5" />
              </Button>
            </div>
          </div>
        </div>
      </Card>

      {/* Update Status & Response Notes Modal */}
      <Dialog open={!!editingRow} onOpenChange={(open) => !open && setEditingRow(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="text-base">Update Tally Inquiry</DialogTitle>
            <DialogDescription className="text-xs">
              Update contacted status &amp; internal response notes for <strong>{editingRow?.Name}</strong>
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSaveUpdate} className="space-y-4">
            <div className="flex items-center justify-between rounded-lg border px-3 py-2.5 bg-muted/20">
              <div>
                <p className="text-xs font-semibold">Mark as Contacted</p>
                <p className="text-[11px] text-muted-foreground">Toggle off to keep in Pending</p>
              </div>
              <Switch checked={editContacted} onCheckedChange={setEditContacted} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="tally-response-notes" className="text-xs font-semibold">
                Response Notes
              </Label>
              <Textarea
                id="tally-response-notes"
                rows={4}
                placeholder="Enter call outcome, follow-up details, or remarks..."
                value={editNotes}
                onChange={(e) => setEditNotes(e.target.value)}
                className="text-xs"
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" size="sm" onClick={() => setEditingRow(null)} className="text-xs">
                Cancel
              </Button>
              <Button type="submit" size="sm" disabled={isSaving} className="text-xs bg-indigo-600 hover:bg-indigo-700 text-white gap-1.5">
                {isSaving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                Save Changes
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={!!deleteTarget}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
        onConfirm={handleConfirmDelete}
        title="Delete Tally Inquiry"
        description={`Are you sure you want to permanently delete the inquiry from ${deleteTarget?.Name}?`}
        confirmLabel="Delete Inquiry"
        variant="destructive"
      />
    </div>
  );
}
