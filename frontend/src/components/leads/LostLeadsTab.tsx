"use client";

import React, { useState, useEffect, useCallback } from 'react';
import { DataTable, ColumnDef } from '@/components/tables/DataTable';
import { StatusBadge } from '@/components/shared/StatusBadge';
import { Card } from '@/components/ui/card';
import { PaginationMeta } from '@/types/api';
import { formatDate } from '@/lib/utils';
import { UserX, Phone, Building, Calendar, AlertOctagon } from 'lucide-react';
import api from '@/services/api';
import Link from 'next/link';
import { toast } from 'sonner';

export function LostLeadsTab() {
  const [leads, setLeads] = useState<any[]>([]);
  const [pagination, setPagination] = useState<PaginationMeta>({
    page: 1,
    limit: 10,
    total: 0,
    totalPages: 1,
  });
  const [isLoading, setIsLoading] = useState(true);

  const fetchLostLeads = useCallback(async () => {
    setIsLoading(true);
    try {
      const res = await api.get('/leads', {
        params: {
          page: pagination.page,
          limit: pagination.limit,
          status: 'Lost',
        },
      });
      if (res.data?.success && res.data.data) {
        setLeads(res.data.data);
        if (res.data.pagination) setPagination(res.data.pagination);
      }
    } catch {
      toast.error('Failed to load lost leads');
    } finally {
      setIsLoading(false);
    }
  }, [pagination.page, pagination.limit]);

  useEffect(() => {
    fetchLostLeads();
  }, [fetchLostLeads]);

  const columns: ColumnDef<any>[] = [
    {
      key: 'name',
      header: 'Lead Name',
      render: (l) => (
        <div className="flex flex-col">
          <Link href={`/contact-360?id=${l.id}`} className="font-bold text-xs text-indigo-600 hover:underline flex items-center gap-1.5">
            {l.first_name} {l.last_name || ''}
          </Link>
          <span className="text-[11px] text-slate-500 flex items-center gap-1 mt-0.5">
            <Building className="h-3 w-3" /> {l.company || 'Individual'}
          </span>
        </div>
      ),
    },
    {
      key: 'phone',
      header: 'Contact Info',
      render: (l) => (
        <div className="flex flex-col text-xs font-mono">
          <span className="font-medium flex items-center gap-1 text-slate-800 dark:text-slate-200">
            <Phone className="h-3 w-3 text-slate-400" /> {l.phone}
          </span>
          {l.email && <span className="text-[11px] text-slate-500 font-sans">{l.email}</span>}
        </div>
      ),
    },
    {
      key: 'lost_reason',
      header: 'Reason for Loss',
      render: (l) => (
        <div className="flex items-center gap-1.5 text-xs text-rose-600 dark:text-rose-400 font-medium">
          <AlertOctagon className="h-3.5 w-3.5 shrink-0" />
          <span>{l.lost_reason || 'Competitor / Budget constraints'}</span>
        </div>
      ),
    },
    {
      key: 'lost_at',
      header: 'Lost Date',
      render: (l) => (
        <div className="flex items-center gap-1 text-xs text-slate-500 font-mono">
          <Calendar className="h-3 w-3 text-slate-400" />
          <span>{l.lost_at ? formatDate(l.lost_at) : formatDate(l.updated_at)}</span>
        </div>
      ),
    },
    {
      key: 'assigned_to_name',
      header: 'Last Handled By',
      render: (l) => (
        <span className="text-xs text-slate-700 dark:text-slate-300 font-medium">
          {l.assigned_to_name || 'Unassigned'}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (l) => <StatusBadge status={l.status} />,
    },
  ];

  return (
    <div className="space-y-4 py-2">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white dark:bg-slate-900/60 p-3 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs">
        <div className="flex items-center gap-2">
          <UserX className="h-4 w-4 text-rose-600" />
          <div>
            <h3 className="font-bold text-sm text-slate-900 dark:text-slate-100">
              Lost Leads & Winback Opportunities
            </h3>
            <p className="text-xs text-slate-500">
              Audit dropped deals and plan re-engagement winback campaigns
            </p>
          </div>
        </div>
      </div>

      <Card className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 shadow-xs">
        <DataTable
          columns={columns}
          data={leads}
          pagination={pagination}
          isLoading={isLoading}
          onPageChange={(p) => setPagination((prev) => ({ ...prev, page: p }))}
          onLimitChange={(l) => setPagination((prev) => ({ ...prev, limit: l, page: 1 }))}
        />
      </Card>
    </div>
  );
}
