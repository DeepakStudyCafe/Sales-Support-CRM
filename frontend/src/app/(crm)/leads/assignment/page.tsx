"use client";

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { LoadingSpinner } from '@/components/shared/LoadingSpinner';

export default function LeadAssignmentRedirect() {
  const router = useRouter();

  useEffect(() => {
    router.replace('/leads?tab=assignment');
  }, [router]);

  return (
    <div className="py-24 text-center">
      <LoadingSpinner size="lg" text="Redirecting to Lead Assignment in Leads Hub..." />
    </div>
  );
}
