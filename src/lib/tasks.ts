import { useEffect, useState } from "react";
import { problemText } from "./api";
import { completeTask, isTaskOf, listMembers, listTasks, Task } from "./clickup";
import { dayKey } from "./dates";
import { newPerson, withoutPrefix } from "./people";
import {
  newId,
  peopleDoc,
  Person,
  Settings,
  settingsDoc,
  StarEntry,
  starsDoc,
  taskStarsDoc,
  useDoc,
} from "./store";

type Held = { key: string; tasks: Task[]; more: boolean };

/** What was last on the screen, for the next page that shows tasks. */
let lastHeld: Held = { key: "", tasks: [], more: false };

/** The tasks of a list or view, refreshed every two minutes. */
export function useTasks(source: Settings["taskSource"]) {
  const key = source ? `${source.kind}/${source.id}` : "";
  const [held, setHeld] = useState(lastHeld);
  const [problem, setProblem] = useState("");
  const [version, setVersion] = useState(0);

  // Another list's tasks don't count.
  const ours = (from: Held): Held =>
    from.key === key ? from : { key, tasks: [], more: false };

  useEffect(() => {
    lastHeld = held;
  }, [held]);

  useEffect(() => {
    if (!source) return;
    let current = true;
    const load = async () => {
      try {
        const found = await listTasks(source);
        if (!current) return;
        setHeld({ key, ...found });
        setProblem("");
        await matchPeople(found.tasks);
      } catch (err) {
        if (current) setProblem(problemText(err, "ClickUp"));
      }
    };
    load();
    const refresh = setInterval(load, 2 * 60 * 1000);
    return () => {
      current = false;
      clearInterval(refresh);
    };
  }, [key, version]);

  return {
    tasks: ours(held).tasks,
    more: ours(held).more,
    /** Whether the tasks have been read at least once. */
    loaded: held.key === key,
    problem,
    setTasks: (change: (tasks: Task[]) => Task[]) =>
      setHeld((now) => ({ ...ours(now), tasks: change(ours(now).tasks) })),
    reload: () => setVersion((v) => v + 1),
  };
}

/**
 * Links ClickUp's members to the people here by first name, so someone added
 * here before joining ClickUp keeps their column. Anyone else who has a task
 * gets a new one.
 */
async function matchPeople(tasks: Task[]) {
  await peopleDoc.load();
  if (!peopleDoc.loaded) return;
  const assigned = tasks.flatMap((task) => task.assignees);
  const anyoneUnlinked = peopleDoc.value.some((p) => p.clickupIds.length === 0);
  const members =
    anyoneUnlinked && tasks[0]?.teamId ? await listMembers(tasks[0].teamId) : [];

  const matched = (people: Person[]) => {
    let next = people;
    const known = (id: number) => next.some((p) => p.clickupIds.includes(id));
    for (const { id, name } of [...assigned, ...members]) {
      if (known(id)) continue;
      const match = next.find(
        (p) => p.clickupIds.length === 0 && firstName(p.name) === firstName(name),
      );
      if (match) {
        next = next.map((p) => (p === match ? { ...p, clickupIds: [id] } : p));
      } else if (assigned.some((user) => user.id === id)) {
        next = [...next, newPerson(next, name.split(" ")[0], [id])];
      }
    }
    return next;
  };
  if (matched(peopleDoc.value) !== peopleDoc.value) await peopleDoc.update(matched);
}

/** "sam" for "Sam Smith", and for "sam.smith@example.com". */
function firstName(name: string): string {
  return name.trim().toLowerCase().split(/[\s.@]/)[0];
}

/** Marks tasks done in ClickUp and gives their stars. */
export function useFinishing(
  setTasks: (change: (tasks: Task[]) => Task[]) => void,
  reload: () => void,
) {
  const settings = useDoc(settingsDoc);
  const taskStars = useDoc(taskStarsDoc);
  const [failed, setFailed] = useState("");
  const [cheer, setCheer] = useState("");

  const starsFor = (task: Task) =>
    taskStars[task.id] ?? task.stars ?? settings.defaultStars;

  const complete = async (task: Task, person?: Person, stars = starsFor(task)) => {
    setFailed("");
    setTasks((all) => all.filter((t) => t.id !== task.id));
    try {
      await completeTask(task);
    } catch (err) {
      setTasks((all) => [...all, task]);
      setFailed(
        `“${task.name}” wasn't marked done. ${problemText(err, "ClickUp")}`,
      );
      return;
    }
    const amount = person ? stars : 0;
    await starsDoc.update((entries) => [
      ...entries,
      {
        id: newId(),
        personId: person?.id || "",
        amount,
        reason: withoutPrefix(person, task.name),
        at: new Date().toISOString(),
        taskId: task.id,
        undo: { status: task.status },
      },
    ]);
    if (person && amount > 0) {
      setCheer(`${person.emoji} +${amount} ⭐`);
      setTimeout(() => setCheer(""), 1800);
    }
    // A repeating task comes back with its next date.
    reload();
  };

  return { complete, starsFor, cheer, failed, setFailed };
}

export function isDueNow(task: Task, now: Date): boolean {
  return !task.due || dayKey(task.due) <= dayKey(now);
}

export type TaskColumn = {
  /** Nobody in the column for unassigned tasks. */
  person?: Person;
  tasks: Task[];
  /** What was finished here today. */
  done: StarEntry[];
};

/** A column for each person who isn't hidden, the most pressing tasks first. */
export function taskColumns(
  tasks: Task[],
  settings: Settings,
  people: Person[],
  stars: StarEntry[],
  now: Date,
): TaskColumn[] {
  const sorted = [...tasks].sort(
    (a, b) =>
      (a.due?.getTime() ?? Infinity) - (b.due?.getTime() ?? Infinity) ||
      (a.priority || 5) - (b.priority || 5) ||
      0,
  );
  const doneToday = stars.filter(
    (entry) => entry.undo && dayKey(new Date(entry.at)) === dayKey(now),
  );
  const columns: TaskColumn[] = people
    .filter((person) => !person.hidden)
    .map((person) => ({
      person,
      tasks: sorted.filter((task) => isTaskOf(person, task)),
      done: doneToday.filter((entry) => entry.personId === person.id),
    }));
  if (settings.showUnassigned) {
    columns.push({
      tasks: sorted.filter(
        (task) =>
          task.assignees.length === 0 &&
          !people.some((person) => isTaskOf(person, task)),
      ),
      done: doneToday.filter((entry) => entry.personId === ""),
    });
  }
  return columns;
}
