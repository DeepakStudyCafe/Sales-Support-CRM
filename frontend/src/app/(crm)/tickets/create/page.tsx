"use client";

import React, { Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { PageHeader } from '@/components/layout/PageHeader';
import { CreateTicketTab } from '@/components/tickets/CreateTicketTab';
import { Button } from '@/components/ui/button';
import { LoadingSpinner } from '@/components/shared/LoadingSpinner';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';

function CreateTicketPageContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const leadId = searchParams.get('leadId') || undefined;
  const customerId = searchParams.get('customerId') || undefined;

  return (
    <div className="space-y-4">
      <PageHeader
        title="Create Support Ticket"
        subtitle="Log a new customer issue, assign a support engineer, and initialize SLA tracking"
        breadcrumbs={[
          { label: 'Support Management', href: '/tickets' },
          { label: 'All Tickets', href: '/tickets' },
          { label: 'Create Ticket' },
        ]}
        actions={
          <Link href="/tickets">
            <Button variant="outline" size="sm" className="h-9 gap-1.5 text-xs">
              <ArrowLeft className="h-3.5 w-3.5" /> Back to All Tickets
            </Button>
          </Link>
        }
      />

      <CreateTicketTab
        initialLeadId={leadId}
        initialCustomerId={customerId}
        onSuccess={() => router.push('/tickets')}
        onCancel={() => router.push('/tickets')}
      />
    </div>
  );
}

export default function CreateTicketPage() {
  return (
    <Suspense
      fallback={
        <div className="py-24 text-center">
          <LoadingSpinner size="lg" text="Loading Create Ticket Form..." />
        </div>
      }
    >
      <CreateTicketPageContent />
    </Suspense>
  );
}
