"use client";

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { LoadingSpinner } from '@/components/shared/LoadingSpinner';

export default function LeadPipelineRedirect() {
  const router = useRouter();

  useEffect(() => {
    router.replace('/leads?tab=pipeline');
  }, [router]);

  return (
    <div className="py-24 text-center">
      <LoadingSpinner size="lg" text="Redirecting to Lead Pipeline in Leads Hub..." />
    </div>
  );
}
