"use client";

import React, { Suspense } from 'react';
import { TicketsListView } from '@/components/tickets/TicketsListView';
import { LoadingSpinner } from '@/components/shared/LoadingSpinner';

export default function AssignedTicketsPage() {
  return (
    <Suspense
      fallback={
        <div className="py-24 text-center">
          <LoadingSpinner size="lg" text="Loading Assigned Queue..." />
        </div>
      }
    >
      <TicketsListView
        mode="assigned"
        title="Assigned Queue"
        subtitle="Filter support tickets by assigned support engineer or unassigned queue"
        breadcrumbs={[
          { label: 'Support Management', href: '/tickets' },
          { label: 'Assigned Queue' },
        ]}
      />
    </Suspense>
  );
}
