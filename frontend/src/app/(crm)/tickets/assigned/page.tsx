"use client";

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { LoadingSpinner } from '@/components/shared/LoadingSpinner';

export default function AssignedTicketsRedirect() {
  const router = useRouter();

  useEffect(() => {
    router.replace('/tickets?tab=assigned');
  }, [router]);

  return (
    <div className="py-24 text-center">
      <LoadingSpinner size="lg" text="Redirecting to Assigned Tickets in Support Hub..." />
    </div>
  );
}
