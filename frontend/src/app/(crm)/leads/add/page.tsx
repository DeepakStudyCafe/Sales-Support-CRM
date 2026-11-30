"use client";

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { LoadingSpinner } from '@/components/shared/LoadingSpinner';

export default function AddLeadRedirect() {
  const router = useRouter();

  useEffect(() => {
    router.replace('/leads?tab=add');
  }, [router]);

  return (
    <div className="py-24 text-center">
      <LoadingSpinner size="lg" text="Redirecting to Add Lead in Leads Hub..." />
    </div>
  );
}
