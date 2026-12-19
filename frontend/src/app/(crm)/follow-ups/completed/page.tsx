"use client";

import { FollowUpsHubView } from '@/components/followups/FollowUpsHubView';

export default function CompletedTasksPage() {
  return (
    <FollowUpsHubView
      lockedFilter="completed"
      title="Completed Tasks History"
      subtitle="Log of completed customer & lead follow-ups"
      breadcrumbs={[
        { label: 'Follow-ups', href: '/follow-ups' },
        { label: 'Completed Tasks' },
      ]}
    />
  );
}
