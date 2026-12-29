"use client";

import { TaskTrackerView } from '@/components/task-tracker/TaskTrackerView';

export default function CompletedTasksPage() {
  return (
    <TaskTrackerView
      lockedFilter="completed"
      title="Completed Tasks"
      subtitle="Archive of finished internal tasks and completion notes"
      breadcrumbs={[
        { label: 'Task Tracker', href: '/task-tracker' },
        { label: 'Completed Tasks' },
      ]}
    />
  );
}
