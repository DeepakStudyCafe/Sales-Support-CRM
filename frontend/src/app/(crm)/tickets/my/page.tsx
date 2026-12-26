"use client";

import React, { Suspense } from 'react';
import { TicketsListView } from '@/components/tickets/TicketsListView';
import { LoadingSpinner } from '@/components/shared/LoadingSpinner';

export default function MyTicketsPage() {
  return (
    <Suspense
      fallback={
        <div className="py-24 text-center">
          <LoadingSpinner size="lg" text="Loading My Tickets..." />
        </div>
      }
    >
      <TicketsListView
        mode="my"
        title="My Tickets"
        subtitle="Support tickets currently assigned directly to you"
        breadcrumbs={[
          { label: 'Support Management', href: '/tickets' },
          { label: 'My Tickets' },
        ]}
      />
    </Suspense>
  );
}
