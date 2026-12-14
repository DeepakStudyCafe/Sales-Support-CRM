"use client";

import React, { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { PageHeader } from '@/components/layout/PageHeader';
import { TablePagination } from '@/components/tables/TablePagination';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import api from '@/services/api';
import { toast } from 'sonner';
import {
  Search,
  RefreshCw,
  Eye,
  Phone,
  Ban,
  Clock,
  Copy,
  Check,
  Download,
} from 'lucide-react';

const formatDurSecs = (sec?: number | null): string => `${Math.max(0, Number(sec || 0))} Secs`;

const formatLastCallTime = (dateStr?: string | null): string => {
  if (!dateStr) return '-';
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return '-';
  const parts = new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(d);
  const g = (t: string) => parts.find((p) => p.type === t)?.value || '';
  return `${g('year')}-${g('month')}-${g('day')} ${g('hour')}:${g('minute')}:${g('second')}`;
};

export default function IncomingCallTrackerPage() {
  const [rows, setRows] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [pagination, setPagination] = useState({ page: 1, limit: 15, total: 0, totalPages: 1 });
  const [copiedPhone, setCopiedPhone] = useState<string | null>(null);

  const [timelineOpen, setTimelineOpen] = useState(false);
  const [timelineData, setTimelineData] = useState<any>(null);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search), 300);
    return () => clearTimeout(t);
  }, [search]);

  const fetchCallers = useCallback(async () => {
    setIsLoading(true);
    try {
      const res = await api.get('/calls/callers', {
        params: {
          page: pagination.page,
          limit: pagination.limit,
          search: debouncedSearch.trim() || undefined,
          dateFrom: dateFrom || undefined,
          dateTo: dateTo || undefined,
        },
      });
      if (res.data?.success) {
        setRows(res.data.data || []);
        if (res.data.pagination) setPagination((p) => ({ ...p, ...res.data.pagination }));
      }
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to load incoming call tracker');
    } finally {
      setIsLoading(false);
    }
  }, [pagination.page, pagination.limit, debouncedSearch, dateFrom, dateTo]);

  useEffect(() => {
    fetchCallers();
  }, [fetchCallers]);

  const openTimeline = async (phone: string) => {
    try {
      const res = await api.get(`/calls/callers/${encodeURIComponent(phone)}/timeline`);
      setTimelineData(res.data?.data || null);
      setTimelineOpen(true);
    } catch {
      toast.error('Failed to load caller timeline');
    }
  };

  const blockCaller = async (phone: string) => {
    try {
      await api.post('/ivr/blocked-numbers', { phone, reason: 'Blocked from Incoming Call Tracker' });
      toast.success(`Caller ${phone} blocked`);
      fetchCallers();
    } catch {
      toast.error('Failed to block caller');
    }
  };

  const handleCopy = async (val: string) => {
    try {
      await navigator.clipboard.writeText(val);
      setCopiedPhone(val);
      toast.success(`Copied: ${val}`);
      setTimeout(() => setCopiedPhone(null), 1500);
    } catch {}
  };

  const handleExport = () => {
    if (!rows.length) return;
    const headers = ['Number', 'Contact', 'Calls', 'Total Duration (s)', 'Last Call', 'Last Flow', 'Last Attended', 'Callback Status'];
    const lines = rows.map((r) => [
      r.phone,
      r.contact_name || '(Not in contacts)',
      r.call_count,
      r.total_duration,
      formatLastCallTime(r.last_call_at),
      r.last_flow || '-',
      r.last_attended_by || '-',
      r.callback_status,
    ]);
    const csv = [headers.join(','), ...lines.map((l) => l.map((v) => `"${v ?? ''}"`).join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'incoming-call-tracker.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4 pb-8">
      <PageHeader
        title="Incoming Call Tracker"
        subtitle="Unique inbound callers, total call frequency, last attended agent, and callback tracking"
        breadcrumbs={[
          { label: 'Calling & IVR', href: '/calling/inbound' },
          { label: 'Incoming Call Tracker' },
        ]}
        actions={
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={handleExport} className="h-9 gap-1.5 text-xs">
              <Download className="h-3.5 w-3.5" /> Export CSV
            </Button>
            <Button size="sm" onClick={fetchCallers} className="h-9 gap-1.5 text-xs">
              <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? 'animate-spin' : ''}`} /> Refresh
            </Button>
          </div>
        }
      />

      <div className="rounded-xl border border-border bg-card p-3.5 shadow-xs flex flex-wrap items-center justify-between gap-3">
        <div className="relative w-full sm:w-72">
          <Search className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <Input
            className="pl-9 h-9 text-xs"
            placeholder="Search caller number..."
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPagination((p) => ({ ...p, page: 1 }));
            }}
          />
        </div>
        <div className="flex items-center gap-2">
          <Input type="date" className="h-9 text-xs w-[138px]" value={dateFrom} onChange={(e) => { setDateFrom(e.target.value); setPagination((p) => ({ ...p, page: 1 })); }} />
          <span className="text-xs text-muted-foreground">-</span>
          <Input type="date" className="h-9 text-xs w-[138px]" value={dateTo} onChange={(e) => { setDateTo(e.target.value); setPagination((p) => ({ ...p, page: 1 })); }} />
        </div>
      </div>

      <div className="rounded-xl border border-border bg-card shadow-sm overflow-hidden">
        <div className="min-h-[540px] max-h-[calc(100vh-170px)] overflow-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead className="sticky top-0 z-20 bg-indigo-50/95 dark:bg-slate-900/95 shadow-[0_1px_0_0_hsl(var(--border))]">
              <tr className="text-xs font-semibold text-indigo-700 dark:text-indigo-300">
                <th className="py-3 px-3 whitespace-nowrap">Numbers</th>
                <th className="py-3 px-3 whitespace-nowrap">No. of calls</th>
                <th className="py-3 px-3 whitespace-nowrap">Total Call Duration</th>
                <th className="py-3 px-3 whitespace-nowrap">Last Call</th>
                <th className="py-3 px-3 whitespace-nowrap">Last Flow</th>
                <th className="py-3 px-3 whitespace-nowrap">Last Attended</th>
                <th className="py-3 px-3 whitespace-nowrap">Call Back Status</th>
                <th className="py-3 px-3 whitespace-nowrap text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border [&_tr:nth-child(odd)]:bg-white [&_tr:nth-child(even)]:bg-slate-50/90">
              {isLoading ? (
                <tr><td colSpan={8} className="p-10 text-center text-muted-foreground">Loading caller tracker...</td></tr>
              ) : rows.length === 0 ? (
                <tr><td colSpan={8} className="p-10 text-center text-muted-foreground">No incoming callers found.</td></tr>
              ) : (
                rows.map((r) => (
                  <tr key={r.phone} className="hover:bg-indigo-50/30 transition-colors">
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <div className="flex items-center gap-1.5">
                        <button type="button" onClick={() => openTimeline(r.phone)} className="font-mono font-semibold text-indigo-600 hover:underline">
                          {r.phone}
                        </button>
                        <button type="button" onClick={() => handleCopy(r.phone)} className="text-slate-400 hover:text-indigo-600" title="Copy number">
                          {copiedPhone === r.phone ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3" />}
                        </button>
                        <Link href={`/calling/click-to-call?phone=${encodeURIComponent(r.phone)}`} className="text-emerald-600 hover:text-emerald-700" title="Call Back">
                          <Phone className="h-3.5 w-3.5" />
                        </Link>
                        {Boolean(r.is_blocked) && <Badge variant="destructive" className="text-[10px] px-1.5 py-0">Blocked</Badge>}
                      </div>
                      <div className="text-[11px] text-muted-foreground">{r.contact_name || '(Not in contacts)'}</div>
                    </td>
                    <td className="py-2.5 px-3 font-semibold">{r.call_count}</td>
                    <td className="py-2.5 px-3 font-mono">{formatDurSecs(r.total_duration)}</td>
                    <td className="py-2.5 px-3 font-mono text-muted-foreground whitespace-nowrap">{formatLastCallTime(r.last_call_at)}</td>
                    <td className="py-2.5 px-3">{r.last_flow || '-'}</td>
                    <td className="py-2.5 px-3 font-medium text-indigo-700">{r.last_attended_by || '-'}</td>
                    <td className="py-2.5 px-3">
                      <span className={r.callback_status === 'Attended' ? 'font-semibold text-emerald-600' : 'font-semibold text-rose-600'}>
                        {r.callback_status}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-right">
                      <div className="flex items-center justify-end gap-1">
                        <Button size="sm" variant="outline" className="h-7 text-xs gap-1" onClick={() => openTimeline(r.phone)}>
                          <Eye className="h-3.5 w-3.5" /> View
                        </Button>
                        {!r.is_blocked && (
                          <Button size="icon" variant="ghost" className="h-7 w-7 text-rose-600" onClick={() => blockCaller(r.phone)} title="Block Caller">
                            <Ban className="h-3.5 w-3.5" />
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <TablePagination
          page={pagination.page}
          limit={pagination.limit}
          total={pagination.total}
          totalPages={pagination.totalPages}
          itemCount={rows.length}
          isLoading={isLoading}
          onPageChange={(p) => setPagination((prev) => ({ ...prev, page: p }))}
          onLimitChange={(limit) => setPagination((prev) => ({ ...prev, limit, page: 1 }))}
        />
      </div>

      <Dialog open={timelineOpen} onOpenChange={setTimelineOpen}>
        <DialogContent className="sm:max-w-xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Clock className="h-4 w-4 text-indigo-600" /> Caller Timeline — {timelineData?.phone}
            </DialogTitle>
            <DialogDescription className="text-xs">
              {timelineData?.contact ? `${timelineData.contact.name || timelineData.contact.first_name || ''} (${timelineData.contact.email || ''})` : 'Unlinked Caller'}
              {timelineData?.isBlocked ? ' • Blocked' : ''}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2.5 py-2 text-xs">
            {(timelineData?.calls || []).map((tc: any) => (
              <div key={tc.id} className="p-3 rounded-lg border border-border flex items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <Badge variant="outline" className="text-[10px] capitalize">{tc.direction}</Badge>
                    <Badge variant="secondary" className="text-[10px] capitalize">{tc.status}</Badge>
                    {tc.call_flow_name && <Badge variant="outline" className="text-[10px]">{tc.call_flow_name}</Badge>}
                    <span className="text-muted-foreground">{formatLastCallTime(tc.initiated_at || tc.created_at)}</span>
                  </div>
                  <p className="text-muted-foreground mt-1">
                    Agent: <strong>{tc.agent_name || tc.attended_by || tc.agent_extension || '-'}</strong> • Duration: {formatDurSecs(tc.duration)}
                  </p>
                  {tc.notes && <p className="mt-1 text-foreground">{tc.notes}</p>}
                </div>
                {tc.recording_url && (
                  <audio controls preload="none" className="h-7 w-36 shrink-0"><source src={tc.recording_url} /></audio>
                )}
              </div>
            ))}
          </div>
          <DialogFooter>
            <Button size="sm" onClick={() => setTimelineOpen(false)}>Close</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
