"use client";

import React, { useState, useEffect, useCallback } from 'react';
import { PageHeader } from '@/components/layout/PageHeader';
import { DataTable, ColumnDef } from '@/components/tables/DataTable';
import { PriorityBadge } from '@/components/shared/PriorityBadge';
import { PaginationMeta } from '@/types/api';
import { formatDate } from '@/lib/utils';
import api from '@/services/api';
import { toast } from 'sonner';
import Link from 'next/link';

export default function UpcomingFollowUpsPage() {
  const [tasks, setTasks] = useState<any[]>([]);
  const [pagination, setPagination] = useState<PaginationMeta>({
    page: 1,
    limit: 10,
    total: 0,
    totalPages: 1,
  });
  const [isLoading, setIsLoading] = useState(true);

  const fetchTasks = useCallback(async () => {
    setIsLoading(true);
    try {
      const res = await api.get('/follow-ups', {
        params: {
          page: pagination.page,
          limit: pagination.limit,
          filter: 'upcoming',
        },
      });

      if (res.data.success && res.data.data) {
        setTasks(res.data.data);
        if (res.data.pagination) setPagination(res.data.pagination);
      }
    } catch {
      toast.error('Failed to load upcoming tasks');
    } finally {
      setIsLoading(false);
    }
  }, [pagination.page, pagination.limit]);

  useEffect(() => {
    fetchTasks();
  }, [fetchTasks]);

  const columns: ColumnDef<any>[] = [
    {
      key: 'title',
      header: 'Task',
      render: (t) => (
        <div className="flex flex-col">
          <span className="font-semibold text-xs">{t.title}</span>
          {(t.customer_id || t.lead_id) && (
            <Link
              href={`/contact-360?id=${t.customer_id || t.lead_id}`}
              className="text-[11px] text-indigo-600 hover:underline w-fit"
            >
              {(t.customer_name || t.lead_name || 'View Client 360°').trim()}
            </Link>
          )}
        </div>
      ),
    },
    { key: 'type', header: 'Type' },
    { key: 'priority', header: 'Priority', render: (t) => <PriorityBadge priority={t.priority} /> },
    { key: 'scheduled_at', header: 'Due Date & Time (IST)', render: (t) => formatDate(t.scheduled_at) },
    { key: 'assigned_to_name', header: 'Assigned Agent' },
  ];

  return (
    <div className="space-y-6 pb-16">
      <PageHeader
        title="Upcoming Follow-ups"
        subtitle="Forward-scheduled calls, proposals, and pipeline tasks"
        breadcrumbs={[
          { label: 'Follow-ups', href: '/follow-ups' },
          { label: 'Upcoming Follow-ups' },
        ]}
      />

      <DataTable
        columns={columns}
        data={tasks}
        pagination={pagination}
        isLoading={isLoading}
        onPageChange={(p) => setPagination((prev) => ({ ...prev, page: p }))}
      />
    </div>
  );
}

