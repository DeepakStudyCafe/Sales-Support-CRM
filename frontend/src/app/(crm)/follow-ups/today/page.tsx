"use client";

import { FollowUpsHubView } from '@/components/followups/FollowUpsHubView';

export default function TodayFollowUpsPage() {
  return (
    <FollowUpsHubView
      lockedFilter="today"
      title="Today's Follow-up Queue"
      subtitle="Tasks and lead callbacks scheduled for today"
      breadcrumbs={[
        { label: 'Follow-ups', href: '/follow-ups' },
        { label: "Today's Follow-ups" },
      ]}
    />
  );
}
