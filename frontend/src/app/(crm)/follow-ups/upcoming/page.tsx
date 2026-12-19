"use client";

import { FollowUpsHubView } from '@/components/followups/FollowUpsHubView';

export default function UpcomingFollowUpsPage() {
  return (
    <FollowUpsHubView
      lockedFilter="upcoming"
      title="Upcoming Follow-ups"
      subtitle="Upcoming scheduled calls, lead follow-ups, and tasks"
      breadcrumbs={[
        { label: 'Follow-ups', href: '/follow-ups' },
        { label: 'Upcoming Follow-ups' },
      ]}
    />
  );
}
