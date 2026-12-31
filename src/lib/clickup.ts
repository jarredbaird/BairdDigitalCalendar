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

/** A custom field to fill in on a new task, like GTD: Next Action. */
export type FieldValue = {
  id: string;
  value: string | string[];
  name: string;
  valueName: string;
};

type ViewFilter = { field: string; op: string; values?: unknown };

/** Where a new task can go from the list or view that shows. */
export type TaskHome = {
  lists: { id: string; name: string }[];
  /** The view's own name, or "" for a list. */
  viewName: string;
  filters: ViewFilter[];
};

export async function taskHome(
  source: NonNullable<Settings["taskSource"]>,
  tasks: Task[],
): Promise<TaskHome> {
  if (source.kind === "list") {
    return { lists: [{ id: source.id, name: source.name }], viewName: "", filters: [] };
  }
  const { view } = await api(`${CLICKUP}/view/${source.id}`);
  const { op, fields = [], filter_group_ops: groupOps = [] } = view.filters || {};
  // Where any one filter will do, there's no telling which one to meet.
  const filters = op === "OR" || groupOps.includes("OR") ? [] : fields;
  const LIST = 6;
  if (Number(view.parent?.type) === LIST) {
    const list = await api(`${CLICKUP}/list/${view.parent.id}`);
    return {
      lists: [{ id: String(view.parent.id), name: list.name }],
      viewName: view.name,
      filters,
    };
  }
  // A view of a folder or space shows several lists. Offer the ones in it.
  const lists = new Map(tasks.map((task) => [task.listId, task.listName]));
  return {
    lists: Array.from(lists, ([id, name]) => ({ id, name })),
    viewName: view.name,
    filters,
  };
}

/** The choices a view filters by, so that a task made in it shows in it. */
export async function fieldsForView(
  listId: string,
  filters: ViewFilter[],
): Promise<FieldValue[]> {
  const wanted = filters.filter(
    ({ field, op, values }) =>
      field.startsWith("cf_") &&
      op === "EQ" &&
      Array.isArray(values) &&
      values.length === 1 &&
      values[0] != null,
  );
  if (wanted.length === 0) return [];
  const data = await api(`${CLICKUP}/list/${listId}/field`);
  const found: FieldValue[] = [];
  for (const filter of wanted) {
    const field = (data.fields || []).find((f: any) => `cf_${f.id}` === filter.field);
    if (field?.type !== "drop_down" && field?.type !== "labels") continue;
    const value = String((filter.values as unknown[])[0]);
    const options: any[] = field.type_config?.options || [];
    const option =
      options.find((o) => o.id === value) ||
      options.find((o) => String(o.orderindex) === value);
    if (!option) continue;
    found.push({
      id: field.id,
      value: field.type === "labels" ? [option.id] : option.id,
      name: field.name,
      valueName: option.name || option.label,
    });
  }
  return found;
}

export function addTask(
  listId: string,
  task: {
    name: string;
    assignees: number[];
    due: Date | null;
    priority: number;
    fields: FieldValue[];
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
      custom_fields:
        task.fields.length > 0 ?
          task.fields.map(({ id, value }) => ({ id, value }))
        : undefined,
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
