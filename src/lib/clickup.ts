import { api } from "./api";
import { hasPrefix } from "./people";
import { Person, Settings } from "./store";

const CLICKUP = "/api/clickup";
/** A list can hold thousands of tasks. The wall reads the first 500. */
const MAX_TASKS = 500;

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
  let read = 0;
  for (let page = 0; read < MAX_TASKS; page++) {
    const data = await api(
      source.kind === "view" ?
        `${CLICKUP}/view/${source.id}/task?page=${page}`
      : `${CLICKUP}/list/${source.id}/task?page=${page}&order_by=due_date&subtasks=true&include_timl=true`,
    );
    const items: any[] = data.tasks || [];
    read += items.length;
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
  /** ClickUp gives a choice back by its place among the others. */
  orderindex?: number;
  name: string;
  valueName: string;
};

type ViewFilter = { field: string; op: string; values?: unknown };

/** Where a new task can go from the list or view that shows. */
export type TaskHome = {
  lists: { id: string; name: string }[];
  /** The view's own name, or "" for a list. */
  viewName: string;
  /** Each way into the view: filters that a task has to meet together. */
  ways: ViewFilter[][];
};

export async function taskHome(
  source: NonNullable<Settings["taskSource"]>,
  tasks: Task[],
): Promise<TaskHome> {
  if (source.kind === "list") {
    return { lists: [{ id: source.id, name: source.name }], viewName: "", ways: [] };
  }
  const { view } = await api(`${CLICKUP}/view/${source.id}`);
  const ways = waysInto(view.filters || {});
  const LIST = 6;
  if (Number(view.parent?.type) === LIST) {
    const list = await api(`${CLICKUP}/list/${view.parent.id}`);
    return {
      lists: [{ id: String(view.parent.id), name: list.name }],
      viewName: view.name,
      ways,
    };
  }
  // A view of a folder or space shows several lists. Offer the ones in it.
  const lists = new Map(tasks.map((task) => [task.listId, task.listName]));
  return {
    lists: Array.from(lists, ([id, name]) => ({ id, name })),
    viewName: view.name,
    ways,
  };
}

type FilterGroup = (number | FilterGroup)[];

/**
 * ClickUp keeps "(A and B) or C" as the filters [A, B, C], the groups
 * [[0, 1], [2]] and the words between them, ["AND", "OR"]. That's two ways in:
 * A with B, or C.
 */
function waysInto(view: {
  op?: string;
  fields?: ViewFilter[];
  filter_groups?: FilterGroup;
  filter_group_ops?: string[];
}): ViewFilter[][] {
  const { op, fields = [] } = view;
  if (!view.filter_groups?.length || !view.filter_group_ops?.length) {
    return op === "OR" ? fields.map((filter) => [filter]) : [fields];
  }
  const words = [...view.filter_group_ops];
  const waysOf = (item: number | FilterGroup): ViewFilter[][] => {
    if (typeof item === "number") return [[fields[item]]];
    let ways = waysOf(item[0]);
    for (const next of item.slice(1)) {
      const word = words.shift();
      const more = waysOf(next);
      ways =
        word === "OR" ?
          [...ways, ...more]
        : ways.flatMap((way) => more.map((other) => [...way, ...other]));
    }
    return ways;
  };
  return waysOf(view.filter_groups);
}

/** ClickUp's custom fields for the tasks in a list. */
export async function listFields(listId: string): Promise<any[]> {
  const data = await api(`${CLICKUP}/list/${listId}/field`);
  return data.fields || [];
}

/** The choices that put a new task in the view it's made in. */
export function fieldsForView(ways: ViewFilter[][], listFields: any[]): FieldValue[] {
  // A way in that asks for a name, like "G:", is met by the name alone.
  const way = ways.find((filters) => filters.every((f) => f.field !== "name")) || [];
  const found: FieldValue[] = [];
  for (const { field: key, op, values } of way) {
    if (!Array.isArray(values) || values.length !== 1) continue;
    const field = listFields.find((f) => `cf_${f.id}` === key);
    if (field?.type !== "drop_down" && field?.type !== "labels") continue;
    const options: any[] = field.type_config?.options || [];
    const nameOf = (option: any) => String(option.name || option.label);
    const asked =
      options.find((o) => o.id === values[0]) ||
      options.find((o) => String(o.orderindex) === String(values[0]));
    if (!asked) continue;
    // "Work type is not Development" is met by a choice called "Not Development".
    const opposite = `not ${nameOf(asked)}`.toLowerCase();
    const option =
      op === "EQ" ? asked
      : op === "NOT" ? options.find((o) => nameOf(o).toLowerCase() === opposite)
      : undefined;
    if (!option) continue;
    found.push({
      id: field.id,
      value: field.type === "labels" ? [option.id] : option.id,
      orderindex: option.orderindex,
      name: field.name,
      valueName: nameOf(option),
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

/** Changes the name and who has it. Anyone not mentioned keeps the task. */
export function changeTask(
  taskId: string,
  change: { name: string; assign: number[]; unassign: number[] },
) {
  return api(`${CLICKUP}/task/${taskId}`, {
    method: "PUT",
    body: {
      name: change.name,
      assignees: { add: change.assign, rem: change.unassign },
    },
  });
}

/** Sets the choices that a task doesn't have yet, and says how many. */
export async function setFields(taskId: string, fields: FieldValue[]): Promise<number> {
  if (fields.length === 0) return 0;
  const task = await api(`${CLICKUP}/task/${taskId}`);
  const missing = fields.filter((field) => {
    const now = (task.custom_fields || []).find((f: any) => f.id === field.id)?.value;
    return ![String(field.value), String(field.orderindex)].includes(String(now));
  });
  for (const { id, value } of missing) {
    await api(`${CLICKUP}/task/${taskId}/field/${id}`, {
      method: "POST",
      body: { value },
    });
  }
  return missing.length;
}

/** Seconds between looks at a new task. An automation can take a while. */
const LOOKS = [2, 2, 3, 5, 8, 15, 30, 60];

/**
 * A list can have an automation that gives every new task its own choices, like
 * GTD: Inbox, just after it's made. This puts back the ones made here. True if
 * it had to.
 */
export async function keepFields(taskId: string, fields: FieldValue[]) {
  if (fields.length === 0) return false;
  let changed = false;
  for (const seconds of LOOKS) {
    await new Promise((done) => setTimeout(done, seconds * 1000));
    try {
      if ((await setFields(taskId, fields)) > 0) changed = true;
      else if (changed) return true;
    } catch {
      // Look again next time.
    }
  }
  return changed;
}

/** The assignee decides the column. A title like "G: Homework" does too. */
export function isTaskOf(person: Person, task: Task): boolean {
  return (
    task.assignees.some((user) => person.clickupIds.includes(user.id)) ||
    hasPrefix(person, task.name)
  );
}
