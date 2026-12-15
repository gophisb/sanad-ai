"use client";

import { useState } from "react";
import TaskPanel from "@/components/TaskPanel";
import type { TaskDetailJson } from "@/lib/view";

export default function TaskView({ initialTask }: { initialTask: TaskDetailJson }) {
  const [task, setTask] = useState<TaskDetailJson>(initialTask);
  return <TaskPanel task={task} onChange={setTask} />;
}
