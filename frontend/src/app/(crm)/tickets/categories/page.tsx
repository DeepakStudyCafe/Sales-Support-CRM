"use client";

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { LoadingSpinner } from '@/components/shared/LoadingSpinner';

export default function TicketCategoriesRedirect() {
  const router = useRouter();

  useEffect(() => {
    router.replace('/tickets?tab=categories');
  }, [router]);

  return (
    <div className="py-24 text-center">
      <LoadingSpinner size="lg" text="Redirecting to Ticket Categories in Support Hub..." />
    </div>
  );
}
