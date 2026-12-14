"use client";

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';

export default function IncomingCallTrackerRedirectPage() {
  const router = useRouter();
  useEffect(() => {
    router.replace('/calling/inbound');
  }, [router]);
  return null;
}
