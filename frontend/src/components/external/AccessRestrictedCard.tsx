"use client";

import React from 'react';
import Link from 'next/link';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { ShieldAlert } from 'lucide-react';

interface AccessRestrictedCardProps {
  moduleLabel: string;
}

export function AccessRestrictedCard({ moduleLabel }: AccessRestrictedCardProps) {
  return (
    <div className="py-16 flex justify-center">
      <Card className="max-w-md w-full border-rose-200 dark:border-rose-900/60">
        <CardContent className="p-8 text-center space-y-4">
          <div className="mx-auto h-12 w-12 rounded-full bg-rose-100 dark:bg-rose-950/60 text-rose-600 flex items-center justify-center">
            <ShieldAlert className="h-6 w-6" />
          </div>
          <div className="space-y-1">
            <h2 className="text-lg font-bold text-foreground">Access Restricted</h2>
            <p className="text-xs text-muted-foreground">
              You do not have permission to access <strong>{moduleLabel}</strong>. Please contact your Super Admin to enable permissions in Roles &amp; Permissions.
            </p>
          </div>
          <Link href="/dashboard" className="inline-block">
            <Button size="sm" variant="outline" className="text-xs">
              Back to Dashboard
            </Button>
          </Link>
        </CardContent>
      </Card>
    </div>
  );
}
