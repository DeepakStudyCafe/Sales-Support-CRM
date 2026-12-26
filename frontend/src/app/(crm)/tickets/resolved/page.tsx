"use client";

import React, { Suspense } from 'react';
import { TicketsListView } from '@/components/tickets/TicketsListView';
import { LoadingSpinner } from '@/components/shared/LoadingSpinner';

export default function ResolvedTicketsPage() {
  return (
    <Suspense
      fallback={
        <div className="py-24 text-center">
          <LoadingSpinner size="lg" text="Loading Resolved & Closed..." />
        </div>
      }
    >
      <TicketsListView
        mode="resolved"
        title="Resolved & Closed"
        subtitle="Completed support tickets and historical resolutions"
        breadcrumbs={[
          { label: 'Support Management', href: '/tickets' },
          { label: 'Resolved & Closed' },
        ]}
      />
    </Suspense>
  );
}
