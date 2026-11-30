"use client";

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { LoadingSpinner } from '@/components/shared/LoadingSpinner';

export default function SLAManagementRedirect() {
  const router = useRouter();

  useEffect(() => {
    router.replace('/tickets?tab=sla');
  }, [router]);

  return (
    <div className="py-24 text-center">
      <LoadingSpinner size="lg" text="Redirecting to SLA Management in Support Hub..." />
    </div>
  );
}
