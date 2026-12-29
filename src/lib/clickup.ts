import { api } from "./api";
import { hasPrefix } from "./people";
import { Person, Settings } from "./store";

const CLICKUP = "/api/clickup";
/** A list can hold thousands of tasks. The wall shows the first 500. */
const MAX_PAGES = 5;

export type ClickUpMember = { id: number; name: string };

export type Task = {
  id: string;
  name: string;
  description: string;
  status: string;
  assignees: ClickUpMember[];
  due: Date | null;
  dueHasTime: boolean;
  /** 1 is urgent, 4 is low, 0 is not set. */
  priority: number;
  teamId: string;
  listId: string;
  listName: string;
  /** From a ClickUp custom field called "Stars", if the task has one. */
  stars: number | null;
};

/** A place in ClickUp that holds others, or a list or view to show. */
export type Place = {
  kind: "team" | "space" | "folder" | "list" | "view";
  id: string;
  name: string;
};

export async function listTeams(): Promise<Place[]> {
  const data = await api(`${CLICKUP}/team`);
  return (data.teams || []).map((team: any) => ({
    kind: "team",
    id: team.id,
    name: team.name,
  }));
}

/** Everyone in a workspace, with or without tasks. */
export async function listMembers(teamId: string): Promise<ClickUpMember[]> {
  const data = await api(`${CLICKUP}/team`);
  const team = (data.teams || []).find((t: any) => String(t.id) === teamId);
  return (team?.members || []).map((member: any) => toMember(member.user));
}

export async function listPlacesIn(place: Place): Promise<Place[]> {
  const path = `${CLICKUP}/${place.kind}/${place.id}`;
  const named = (kind: Place["kind"], items: any[] = []): Place[] =>
    items.map((item) => ({ kind, id: String(item.id), name: item.name }));

  if (place.kind === "team") {
    const data = await api(`${path}/space?archived=false`);
    return named("space", data.spaces);
  }
  const views = async () => {
    const data = await api(`${path}/view`);
    // Only these kinds of view are made of tasks.
    const kinds = ["list", "board", "calendar", "table", "gantt", "timeline"];
    return named(
      "view",
      (data.views || []).filter((view: any) => kinds.includes(view.type)),
    );
  };
  if (place.kind === "space") {
    const [folders, lists, spaceViews] = await Promise.all([
      api(`${path}/folder?archived=false`),
      api(`${path}/list?archived=false`),
      views(),
    ]);
    return [
      ...named("list", lists.lists),
      ...named("folder", folders.folders),
      ...spaceViews,
    ];
  }
  if (place.kind === "folder") {
    const [lists, folderViews] = await Promise.all([
      api(`${path}/list?archived=false`),
      views(),
    ]);
    return [...named("list", lists.lists), ...folderViews];
  }
  return place.kind === "list" ? views() : [];
}

export async function listTasks(
  source: NonNullable<Settings["taskSource"]>,
): Promise<{ tasks: Task[]; more: boolean }> {
  const tasks: Task[] = [];
  for (let page = 0; page < MAX_PAGES; page++) {
    const data = await api(
      source.kind === "view" ?
        `${CLICKUP}/view/${source.id}/task?page=${page}`
      : `${CLICKUP}/list/${source.id}/task?page=${page}&order_by=due_date&subtasks=true&include_timl=true`,
    );
    const items: any[] = data.tasks || [];
    for (const item of items) {
      const type = item.status?.type;
      if (type !== "closed" && type !== "done") tasks.push(toTask(item));
    }
    const last =
      typeof data.last_page === "boolean" ? data.last_page : items.length < 100;
    if (last || items.length === 0) return { tasks, more: false };
  }
  return { tasks, more: true };
}

function toMember(user: any): ClickUpMember {
  return { id: user.id, name: user.username || user.email || "Someone" };
}

function toTask(item: any): Task {
  const field = (item.custom_fields || []).find(
    (f: any) => /^stars?$/i.test(String(f.name).trim()) && f.value != null,
  );
  const stars = field ? Number(field.value) : NaN;
  return {
    id: item.id,
    name: item.name,
    description: item.text_content || item.description || "",
    status: item.status?.status || "",
    assignees: (item.assignees || []).map(toMember),
    due: item.due_date ? new Date(Number(item.due_date)) : null,
    dueHasTime: Boolean(item.due_date_time),
    priority: Number(item.priority?.id || 0),
    teamId: String(item.team_id || ""),
    listId: String(item.list?.id || ""),
    listName: item.list?.name || "",
    stars: Number.isFinite(stars) ? stars : null,
  };
}

const doneStatuses: Record<string, string> = {};

/** Each list names its finished status itself: "done", "Closed", "complete"… */
async function doneStatus(listId: string): Promise<string> {
  if (!doneStatuses[listId]) {
    const list = await api(`${CLICKUP}/list/${listId}`);
    const statuses: any[] = list.statuses || [];
    const done =
      statuses.find((s) => s.type === "closed") ||
      statuses.find((s) => s.type === "done");
    if (!done) throw new Error("This list has no finished status.");
    doneStatuses[listId] = done.status;
  }
  return doneStatuses[listId];
}

export async function completeTask(task: Task) {
  const status = await doneStatus(task.listId);
  return setStatus(task.id, status);
}

export function setStatus(taskId: string, status: string) {
  return api(`${CLICKUP}/task/${taskId}`, { method: "PUT", body: { status } });
}

export function addTask(
  listId: string,
  task: {
    name: string;
    assignees: number[];
    due: Date | null;
    priority: number;
  },
): Promise<{ id: string }> {
  return api(`${CLICKUP}/list/${listId}/task`, {
    method: "POST",
    body: {
      name: task.name,
      assignees: task.assignees,
      due_date: task.due ? task.due.getTime() : undefined,
      due_date_time: task.due ? false : undefined,
      priority: task.priority || undefined,
    },
  });
}

/** The assignee decides the column. A title like "G: Homework" does too. */
export function isTaskOf(person: Person, task: Task): boolean {
  return (
    task.assignees.some((user) => person.clickupIds.includes(user.id)) ||
    hasPrefix(person, task.name)
  );
}
