"use client";

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { LoadingSpinner } from '@/components/shared/LoadingSpinner';

export default function ResolvedTicketsRedirect() {
  const router = useRouter();

  useEffect(() => {
    router.replace('/tickets?tab=resolved');
  }, [router]);

  return (
    <div className="py-24 text-center">
      <LoadingSpinner size="lg" text="Redirecting to Resolved Tickets in Support Hub..." />
    </div>
  );
}
