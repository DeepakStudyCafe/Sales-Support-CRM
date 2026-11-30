"use client";

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { LoadingSpinner } from '@/components/shared/LoadingSpinner';

export default function TicketEscalationsRedirect() {
  const router = useRouter();

  useEffect(() => {
    router.replace('/tickets?tab=escalations');
  }, [router]);

  return (
    <div className="py-24 text-center">
      <LoadingSpinner size="lg" text="Redirecting to Escalations in Support Hub..." />
    </div>
  );
}
