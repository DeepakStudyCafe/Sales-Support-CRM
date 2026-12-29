"use client";

import { TaskTrackerView } from '@/components/task-tracker/TaskTrackerView';

export default function TaskTrackerPage() {
  return (
    <TaskTrackerView
      title="Task Tracker"
      subtitle="Manage internal team tasks, deadlines, priorities, and completion progress"
      breadcrumbs={[
        { label: 'Task Tracker' },
        { label: 'All Task' },
      ]}
    />
  );
}
