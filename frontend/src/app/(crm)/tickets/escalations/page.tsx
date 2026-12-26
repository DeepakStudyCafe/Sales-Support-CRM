"use client";

import React, { Suspense } from 'react';
import { TicketsListView } from '@/components/tickets/TicketsListView';
import { LoadingSpinner } from '@/components/shared/LoadingSpinner';

export default function EscalationsTicketsPage() {
  return (
    <Suspense
      fallback={
        <div className="py-24 text-center">
          <LoadingSpinner size="lg" text="Loading Escalations & Overdue..." />
        </div>
      }
    >
      <TicketsListView
        mode="escalations"
        title="Escalations & Overdue"
        subtitle="Urgent, critical, and SLA-breached tickets requiring immediate attention"
        breadcrumbs={[
          { label: 'Support Management', href: '/tickets' },
          { label: 'Escalations & Overdue' },
        ]}
      />
    </Suspense>
  );
}
