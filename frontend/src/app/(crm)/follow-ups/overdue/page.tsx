"use client";

import { FollowUpsHubView } from '@/components/followups/FollowUpsHubView';

export default function OverdueTasksPage() {
  return (
    <FollowUpsHubView
      lockedFilter="overdue"
      title="Overdue Tasks & Breaches"
      subtitle="Overdue follow-ups and callbacks needing immediate attention"
      breadcrumbs={[
        { label: 'Follow-ups', href: '/follow-ups' },
        { label: 'Overdue Tasks' },
      ]}
    />
  );
}
