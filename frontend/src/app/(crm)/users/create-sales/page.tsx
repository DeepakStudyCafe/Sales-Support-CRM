"use client";

import { useEffect, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { LoadingSpinner } from '@/components/shared/LoadingSpinner';

function RedirectInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const edit = searchParams.get('edit');

  useEffect(() => {
    router.replace(edit ? `/users/create?edit=${encodeURIComponent(edit)}` : '/users/create');
  }, [edit, router]);

  return (
    <div className="py-20 flex justify-center">
      <LoadingSpinner text="Opening unified Create Agent form..." />
    </div>
  );
}

export default function CreateSalesUserRedirectPage() {
  return (
    <Suspense fallback={null}>
      <RedirectInner />
    </Suspense>
  );
}
