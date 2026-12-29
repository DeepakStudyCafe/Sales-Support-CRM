"use client";

import { TaskTrackerView } from '@/components/task-tracker/TaskTrackerView';

export default function UpcomingTasksPage() {
  return (
    <TaskTrackerView
      lockedFilter="upcoming"
      title="Upcoming Tasks"
      subtitle="Internal tasks scheduled for upcoming days"
      breadcrumbs={[
        { label: 'Task Tracker', href: '/task-tracker' },
        { label: 'Upcoming Tasks' },
      ]}
    />
  );
}
