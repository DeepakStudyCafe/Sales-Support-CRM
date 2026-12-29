"use client";

import { TaskTrackerView } from '@/components/task-tracker/TaskTrackerView';

export default function TodayTasksPage() {
  return (
    <TaskTrackerView
      lockedFilter="today"
      title="Today's Tasks"
      subtitle="Internal tasks scheduled and due today (IST)"
      breadcrumbs={[
        { label: 'Task Tracker', href: '/task-tracker' },
        { label: "Today's Tasks" },
      ]}
    />
  );
}
