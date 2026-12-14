"use client";

import React, { useState, useEffect, useCallback } from 'react';
import { PageHeader } from '@/components/layout/PageHeader';
import { DataTable, ColumnDef } from '@/components/tables/DataTable';
import { Button } from '@/components/ui/button';
import { PaginationMeta } from '@/types/api';
import { formatDate } from '@/lib/utils';
import { Volume2, Mail, Phone, User } from 'lucide-react';
import api from '@/services/api';
import { toast } from 'sonner';
import Link from 'next/link';

export default function CallRecordingsPage() {
  const [recordings, setRecordings] = useState<any[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [pagination, setPagination] = useState<PaginationMeta>({
    page: 1,
    limit: 10,
    total: 0,
    totalPages: 1,
  });
  const [isLoading, setIsLoading] = useState(true);

  const fetchRecordings = useCallback(async () => {
    setIsLoading(true);
    try {
      const res = await api.get('/calls/history', {
        params: {
          page: pagination.page,
          limit: pagination.limit,
          hasRecording: 'true',
          search: searchQuery || undefined,
        },
      });

      if (res.data.success && res.data.data) {
        const withRecordings = res.data.data.filter(
          (c: any) => c.recording_url && !String(c.recording_url).trim().endsWith('/')
        );
        setRecordings(withRecordings);
        if (res.data.pagination) setPagination(res.data.pagination);
      }
    } catch {
      toast.error('Failed to load call recordings');
    } finally {
      setIsLoading(false);
    }
  }, [pagination.page, pagination.limit, searchQuery]);

  useEffect(() => {
    fetchRecordings();
  }, [fetchRecordings]);

  const getContactHref = (c: any) => {
    const targetId = c.customer_id || c.resolved_customer_id || c.lead_id || c.resolved_lead_id;
    if (targetId) return `/contact-360?id=${targetId}`;
    const ph = c.direction === 'outbound' ? c.customer_number || c.caller_number : c.caller_number || c.customer_number;
    return `/contact-360?phone=${encodeURIComponent(ph || '')}`;
  };

  const columns: ColumnDef<any>[] = [
    {
      key: 'client',
      header: 'Client Name & Email',
      render: (c) => {
        const clientName = c.contact_name || c.customer_name || c.lead_name || 'Unknown Contact';
        const clientEmail = c.contact_email || c.customer_email || c.lead_email;
        const href = getContactHref(c);

        return (
          <div className="flex flex-col gap-0.5 min-w-[160px]">
            <Link
              href={href}
              className="font-semibold text-xs text-indigo-600 dark:text-indigo-400 hover:underline flex items-center gap-1"
              title="Open Client 360° Details"
            >
              {clientName}
            </Link>
            {clientEmail ? (
              <span className="text-[11px] text-muted-foreground flex items-center gap-1">
                <Mail className="h-3 w-3 text-slate-400 shrink-0" />
                <span className="truncate max-w-[180px]">{clientEmail}</span>
              </span>
            ) : (
              <span className="text-[11px] text-muted-foreground/70 italic">No email recorded</span>
            )}
          </div>
        );
      },
    },
    {
      key: 'customer_number',
      header: 'Customer Number',
      render: (c) => {
        const href = getContactHref(c);
        const ph = c.direction === 'outbound' ? c.customer_number || c.caller_number : c.caller_number || c.customer_number;
        return (
          <Link
            href={href}
            className="inline-flex items-center gap-1.5 font-mono text-xs font-semibold text-foreground hover:text-indigo-600 hover:underline"
          >
            <Phone className="h-3 w-3 text-emerald-600 shrink-0" />
            {ph || '-'}
          </Link>
        );
      },
    },
    {
      key: 'caller_number',
      header: 'Agent / Extension',
      render: (c) => {
        const agentDisplay =
          c.agent_name ||
          (Array.isArray(c.dialed_agents) && c.dialed_agents.length > 0
            ? c.dialed_agents.map((a: any) => a.name).filter(Boolean).join(', ')
            : null) ||
          'Unassigned / IVR';
        return (
          <div className="flex flex-col text-xs">
            <span className="font-medium text-foreground">{agentDisplay}</span>
            <span className="text-[11px] text-muted-foreground font-mono">
              {c.agent_extension
                ? `Ext ${c.agent_extension}`
                : c.direction === 'outbound' && c.caller_number
                  ? c.caller_number
                  : c.did_number || '-'}
            </span>
          </div>
        );
      },
    },
    {
      key: 'duration',
      header: 'Duration',
      render: (c) => <span className="font-mono text-xs">{c.duration || 0} seconds</span>,
    },
    {
      key: 'audio',
      header: 'Audio Player',
      render: (c) => (
        <audio key={c.recording_url} controls src={c.recording_url} className="h-8 max-w-[210px]" preload="none" />
      ),
    },
    {
      key: 'initiated_at',
      header: 'Recorded Date (IST)',
      render: (c) => <span className="text-xs text-muted-foreground">{formatDate(c.initiated_at)}</span>,
    },
    {
      key: 'actions',
      header: 'Client 360',
      render: (c) => (
        <Link href={getContactHref(c)}>
          <Button size="sm" variant="outline" className="h-7 px-2.5 text-xs font-semibold gap-1 text-indigo-600 hover:bg-indigo-50 border-indigo-200 dark:border-indigo-800">
            <User className="h-3 w-3" /> View 360
          </Button>
        </Link>
      ),
    },
  ];

  return (
    <div className="space-y-6 pb-16">
      <PageHeader
        title="Call Audio Recordings"
        subtitle="Play synchronized IVR call recordings"
        breadcrumbs={[
          { label: 'Calling & IVR', href: '/calling/history' },
          { label: 'Call Recordings' },
        ]}
      />

      <DataTable
        columns={columns}
        data={recordings}
        pagination={pagination}
        isLoading={isLoading}
        onPageChange={(p) => setPagination((prev) => ({ ...prev, page: p }))}
        onLimitChange={(l) => setPagination((prev) => ({ ...prev, limit: l, page: 1 }))}
        onSearch={(q) => {
          setSearchQuery(q);
          setPagination((prev) => ({ ...prev, page: 1 }));
        }}
        searchPlaceholder="Search by client name, email, or phone..."
      />
    </div>
  );
}
