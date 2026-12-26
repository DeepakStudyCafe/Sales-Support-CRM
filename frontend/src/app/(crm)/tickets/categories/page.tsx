"use client";

import React from 'react';
import { PageHeader } from '@/components/layout/PageHeader';
import { TicketCategoriesTab } from '@/components/tickets/TicketCategoriesTab';
import { Button } from '@/components/ui/button';
import Link from 'next/link';
import { Plus } from 'lucide-react';

export default function TicketCategoriesPage() {
  return (
    <div className="space-y-4">
      <PageHeader
        title="Ticket Categories"
        subtitle="Configure support categories, default priority rules, and classification tags"
        breadcrumbs={[
          { label: 'Support Management', href: '/tickets' },
          { label: 'Ticket Categories' },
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

      <TicketCategoriesTab />
    </div>
  );
}
