"use client";

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { LoadingSpinner } from '@/components/shared/LoadingSpinner';

export default function LostLeadsRedirect() {
  const router = useRouter();

  useEffect(() => {
    router.replace('/leads?tab=lost');
  }, [router]);

  return (
    <div className="py-24 text-center">
      <LoadingSpinner size="lg" text="Redirecting to Lost Leads in Leads Hub..." />
    </div>
  );
}
