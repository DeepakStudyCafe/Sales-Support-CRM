"use client";

import React, { useState, useEffect, useCallback } from 'react';
import { PageHeader } from '@/components/layout/PageHeader';
import { DataTable, ColumnDef } from '@/components/tables/DataTable';
import { Button } from '@/components/ui/button';
import { StatusBadge } from '@/components/shared/StatusBadge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { PaginationMeta } from '@/types/api';
import { formatDate } from '@/lib/utils';
import { PhoneCall, Volume2, ArrowDownLeft, ArrowUpRight, RefreshCw, User } from 'lucide-react';
import api from '@/services/api';
import Link from 'next/link';
import { toast } from 'sonner';

export default function CallHistoryPage() {
  const [calls, setCalls] = useState<any[]>([]);
  const [pagination, setPagination] = useState<PaginationMeta>({
    page: 1,
    limit: 10,
    total: 0,
    totalPages: 1,
  });
  const [isLoading, setIsLoading] = useState(true);
  const [isSyncing, setIsSyncing] = useState(false);
  const [directionFilter, setDirectionFilter] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');

  const handleSyncLogs = async () => {
    setIsSyncing(true);
    try {
      const res = await api.post('/calls/sync-logs');
      if (res.data?.success) {
        toast.success(res.data.message || 'Call logs & recordings synced from IVR Solutions');
        fetchCalls();
      }
    } catch (err: any) {
      toast.error(err.response?.data?.message || 'Failed to sync logs from IVR Solutions');
    } finally {
      setIsSyncing(false);
    }
  };

  const fetchCalls = useCallback(async () => {
    setIsLoading(true);
    try {
      const res = await api.get('/calls/history', {
        params: {
          page: pagination.page,
          limit: pagination.limit,
          direction: directionFilter !== 'all' ? directionFilter : undefined,
          search: searchQuery || undefined,
        },
      });

      if (res.data.success && res.data.data) {
        setCalls(res.data.data);
        if (res.data.pagination) {
          setPagination((prev) => {
            const next = res.data.pagination;
            if (
              prev.page === next.page &&
              prev.limit === next.limit &&
              prev.total === next.total &&
              prev.totalPages === next.totalPages
            ) {
              return prev;
            }
            return next;
          });
        }
      }
    } catch {
      toast.error('Failed to load call logs');
    } finally {
      setIsLoading(false);
    }
  }, [pagination.page, pagination.limit, directionFilter, searchQuery]);

  useEffect(() => {
    fetchCalls();
  }, [fetchCalls]);

  const handlePageChange = useCallback((p: number) => {
    setPagination((prev) => ({ ...prev, page: p }));
  }, []);

  const handleLimitChange = useCallback((l: number) => {
    setPagination((prev) => ({ ...prev, limit: l, page: 1 }));
  }, []);

  const handleSearch = useCallback((q: string) => {
    setSearchQuery(q);
    setPagination((prev) => ({ ...prev, page: 1 }));
  }, []);

  const getContactHref = (c: any) => {
    if (c.customer_id || c.resolved_customer_id) return `/contact-360?id=${c.customer_id || c.resolved_customer_id}`;
    if (c.lead_id || c.resolved_lead_id) return `/contact-360?id=${c.lead_id || c.resolved_lead_id}`;
    const ph = c.direction === 'outbound' ? (c.customer_number || c.caller_number) : (c.caller_number || c.customer_number);
    return `/contact-360?phone=${encodeURIComponent(ph || '')}`;
  };

  const columns: ColumnDef<any>[] = [
    {
      key: 'client',
      header: 'Client Name & Email',
      render: (c) => {
        const clientName = c.contact_name || c.customer_name || c.lead_name || 'Unknown Contact';
        const clientEmail = c.contact_email || c.customer_email || c.lead_email;
        return (
          <div className="flex flex-col gap-0.5 min-w-[150px]">
            <Link
              href={getContactHref(c)}
              className="font-semibold text-xs text-indigo-600 dark:text-indigo-400 hover:underline line-clamp-1"
              title="Open Client 360° Details"
            >
              {clientName}
            </Link>
            <span className="text-[11px] text-muted-foreground line-clamp-1">
              {clientEmail || 'No email'}
            </span>
          </div>
        );
      },
    },
    {
      key: 'direction',
      header: 'Direction',
      render: (c) => (
        <span className="inline-flex items-center gap-1 text-xs font-semibold capitalize">
          {c.direction === 'inbound' ? (
            <>
              <ArrowDownLeft className="h-3.5 w-3.5 text-blue-500" /> Inbound
            </>
          ) : (
            <>
              <ArrowUpRight className="h-3.5 w-3.5 text-emerald-500" /> Outbound
            </>
          )}
        </span>
      ),
    },
    { key: 'customer_number', header: 'Customer Number' },
    {
      key: 'caller_number',
      header: 'Agent / Ext',
      render: (c) => (c.agent_extension ? `Ext ${c.agent_extension}` : c.direction === 'outbound' ? c.caller_number || '-' : c.did_number || '-'),
    },
    {
      key: 'agent_name',
      header: 'Assigned Agent',
      render: (c) => c.agent_name || 'Unassigned / IVR',
    },
    {
      key: 'status',
      header: 'Call Status',
      render: (c) => <StatusBadge status={c.status} />,
    },
    {
      key: 'outcome',
      header: 'Disposition',
      render: (c) => (c.outcome ? <StatusBadge status={c.outcome} /> : '-'),
    },
    {
      key: 'duration',
      header: 'Duration',
      render: (c) => `${c.duration || 0}s`,
    },
    {
      key: 'recording_url',
      header: 'Audio',
      render: (c) =>
        c.recording_url ? (
          <a
            href={c.recording_url}
            target="_blank"
            rel="noreferrer"
            className="text-primary hover:underline text-xs inline-flex items-center gap-1 font-medium"
          >
            <Volume2 className="h-3.5 w-3.5" /> Play
          </a>
        ) : (
          <span className="text-muted-foreground text-xs">-</span>
        ),
    },
    {
      key: 'initiated_at',
      header: 'Date & Time (IST)',
      render: (c) => formatDate(c.initiated_at),
    },
    {
      key: 'view_user',
      header: 'View User',
      render: (c) => {
        let url = '/contact-360';
        if (c.customer_id) url = `/contact-360?id=${c.customer_id}`;
        else if (c.lead_id) url = `/contact-360?id=${c.lead_id}`;
        else {
          const ph = c.direction === 'outbound' ? (c.customer_number || c.caller_number) : (c.caller_number || c.customer_number);
          url = `/contact-360?phone=${encodeURIComponent(ph || '')}`;
        }
        return (
          <Link href={url}>
            <Button size="sm" variant="outline" className="h-7 px-2 text-xs font-semibold gap-1 text-primary hover:bg-primary/10">
              <User className="h-3 w-3" /> View 360
            </Button>
          </Link>
        );
      },
    },
  ];

  return (
    <div className="space-y-6 pb-16">
      <PageHeader
        title="Telephony Call History"
        subtitle="Complete synchronized interaction records, durations, audio recordings and dispositions"
        breadcrumbs={[
          { label: 'Calling & IVR', href: '/calling/history' },
          { label: 'Call History' },
        ]}
        actions={
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              variant="outline"
              onClick={handleSyncLogs}
              disabled={isSyncing}
              className="h-9 gap-1.5 text-xs font-semibold"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
              {isSyncing ? 'Syncing...' : 'Sync IVR Logs'}
            </Button>
            <Link href="/calling/click-to-call">
              <Button size="sm" className="h-9 gap-1.5 text-xs font-semibold">
                <PhoneCall className="h-3.5 w-3.5" /> Make a Call
              </Button>
            </Link>
          </div>
        }
      />

      <DataTable
        columns={columns}
        data={calls}
        pagination={pagination}
        isLoading={isLoading}
        onPageChange={handlePageChange}
        onLimitChange={handleLimitChange}
        onSearch={handleSearch}
        searchPlaceholder="Search by client name, email, or phone..."
        filterSlot={
          <Select
            value={directionFilter}
            onValueChange={(val) => {
              setDirectionFilter(val);
              setPagination((prev) => ({ ...prev, page: 1 }));
            }}
          >
            <SelectTrigger className="w-[120px] h-9 text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Calls</SelectItem>
              <SelectItem value="inbound">Inbound</SelectItem>
              <SelectItem value="outbound">Outbound</SelectItem>
            </SelectContent>
          </Select>
        }
      />
    </div>
  );
}

