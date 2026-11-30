"use client";

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { LoadingSpinner } from '@/components/shared/LoadingSpinner';

export default function LeadSourcesRedirect() {
  const router = useRouter();

  useEffect(() => {
    router.replace('/leads?tab=sources');
  }, [router]);

  return (
    <div className="py-24 text-center">
      <LoadingSpinner size="lg" text="Redirecting to Lead Sources in Leads Hub..." />
    </div>
  );
}
