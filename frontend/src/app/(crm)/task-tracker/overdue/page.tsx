"use client";

import { TaskTrackerView } from '@/components/task-tracker/TaskTrackerView';

export default function OverdueTasksPage() {
  return (
    <TaskTrackerView
      lockedFilter="overdue"
      title="Overdue Tasks"
      subtitle="Pending internal tasks whose due date & time has passed"
      breadcrumbs={[
        { label: 'Task Tracker', href: '/task-tracker' },
        { label: 'Overdue Tasks' },
      ]}
    />
  );
}
