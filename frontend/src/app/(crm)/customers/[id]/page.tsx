"use client";

import { useEffect } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { LoadingSpinner } from '@/components/shared/LoadingSpinner';

export default function CustomerProfileRedirectPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();

  useEffect(() => {
    if (id) {
      router.replace(`/contact-360?id=${id}`);
    } else {
      router.replace('/contact-360');
    }
  }, [id, router]);

  return (
    <div className="flex min-h-[60vh] items-center justify-center">
      <LoadingSpinner size="lg" text="Opening Client 360° profile..." />
    </div>
  );
}
