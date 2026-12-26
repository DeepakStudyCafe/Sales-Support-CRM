"use client";

import React from 'react';
import { PageHeader } from '@/components/layout/PageHeader';
import { SLAManagementTab } from '@/components/tickets/SLAManagementTab';
import { Button } from '@/components/ui/button';
import Link from 'next/link';
import { Plus } from 'lucide-react';

export default function SLAManagementPage() {
  return (
    <div className="space-y-4">
      <PageHeader
        title="SLA Management"
        subtitle="Manage First Response and Resolution SLA deadlines by ticket priority"
        breadcrumbs={[
          { label: 'Support Management', href: '/tickets' },
          { label: 'SLA Management' },
        ]}
        actions={
          <Link href="/tickets/create">
            <Button
              size="sm"
              className="h-9 gap-1.5 text-xs font-semibold bg-primary hover:bg-primary/90 text-primary-foreground"
            >
              <Plus className="h-3.5 w-3.5" /> Create Ticket
            </Button>
          </Link>
        }
      />

      <SLAManagementTab />
    </div>
  );
}
