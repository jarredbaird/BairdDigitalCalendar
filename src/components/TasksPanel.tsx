import React, { useEffect, useState } from "react";
import { fetchTasks } from "../services/tasks";

export default function TasksPanel() {
  const [tasks, setTasks] = useState<
    Array<{ id: string; name: string; status: string }>
  >([]);

  useEffect(() => {
    fetchTasks().then(setTasks);
  }, []);

  return (
    <div className="panel tasks">
      <h2>Tasks</h2>
      <ul>
        {tasks.map((t) => (
          <li key={t.id} className={t.status}>
            {t.name} <em>({t.status})</em>
          </li>
        ))}
      </ul>
    </div>
  );
}
