"use client";

import React, { Suspense } from 'react';
import { TicketsListView } from '@/components/tickets/TicketsListView';
import { LoadingSpinner } from '@/components/shared/LoadingSpinner';

export default function AllTicketsPage() {
  return (
    <Suspense
      fallback={
        <div className="py-24 text-center">
          <LoadingSpinner size="lg" text="Loading All Tickets..." />
        </div>
      }
    >
      <TicketsListView
        mode="all"
        title="All Tickets"
        subtitle="View and manage all customer support tickets across teams"
        breadcrumbs={[
          { label: 'Support Management', href: '/tickets' },
          { label: 'All Tickets' },
        ]}
      />
    </Suspense>
  );
}
