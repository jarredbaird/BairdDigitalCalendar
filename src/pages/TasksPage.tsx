import { useEffect, useState } from "react";
import { problemText } from "../lib/api";
import {
  addTask,
  changeTask,
  fieldsForView,
  isTaskOf,
  keepFields,
  listFields,
  listTasks,
  setFields,
  setStatus,
  Task,
  TaskHome,
  taskHome,
} from "../lib/clickup";
import { dayKey, dayLabel, fromDayKey, nearDayLabel, timeLabel } from "../lib/dates";
import { useNow } from "../lib/hooks";
import {
  personOfTitle,
  starTotal,
  withoutPrefix,
  withPrefix,
} from "../lib/people";
import {
  peopleDoc,
  Person,
  Settings,
  settingsDoc,
  StarEntry,
  starsDoc,
  taskStarsDoc,
  useDoc,
} from "../lib/store";
import { isDueNow, taskColumns, useFinishing, useTasks } from "../lib/tasks";
import {
  Choice,
  Dialog,
  Face,
  Field,
  Group,
  NOBODY,
  PeoplePicker,
  Stepper,
} from "../ui";

const PRIORITIES = ["", "Urgent", "High", "Normal", "Low"];

export default function TasksPage() {
  const settings = useDoc(settingsDoc);
  const people = useDoc(peopleDoc);
  const stars = useDoc(starsDoc);
  const now = useNow(60 * 1000);
  const { tasks, setTasks, more, problem, reload } = useTasks(
    settings.taskSource,
  );
  const { complete, starsFor, cheer, failed, setFailed } = useFinishing(
    setTasks,
    reload,
  );
  const [filter, setFilter] = useState<"now" | "all">("now");
  const [opened, setOpened] = useState<{ task: Task; person?: Person } | null>(
    null,
  );
  const [adding, setAdding] = useState(false);
  const [note, setNote] = useState("");

  useEffect(() => {
    if (!note) return;
    const clear = setTimeout(() => setNote(""), 30 * 1000);
    return () => clearTimeout(clear);
  }, [note]);

  const isShowing = async (taskId: string) => {
    const found = await listTasks(settings.taskSource!);
    setTasks(() => found.tasks);
    return found.more || found.tasks.some((task) => task.id === taskId);
  };
  const hiddenNote = (name: string) =>
    `“${name}” is in ClickUp, but ${settings.taskSource!.name} is set up not to show it.`;

  /** Says where a new task went when it isn't on the screen. */
  const added = async (task: NewTaskSaved) => {
    setAdding(false);
    setNote("");
    const shows = () => isShowing(task.id);
    const hidden = hiddenNote(task.name);
    task.kept.then(async (changed) => {
      if (changed && (await shows())) setNote((now) => (now === hidden ? "" : now));
    }).catch(() => {});
    try {
      // ClickUp can take a moment to put a new task in its views.
      if (!(await shows())) {
        await new Promise((done) => setTimeout(done, 6000));
        if (!(await shows())) return setNote(hidden);
      }
    } catch {
      // It's saved. The list catches up at the next refresh.
    }
    if (filter === "now" && task.due && dayKey(task.due) > dayKey(new Date())) {
      setNote(`“${task.name}” is saved. It's under All until the day it's due.`);
    } else if (task.unassigned && !settings.showUnassigned) {
      setNote(`“${task.name}” is saved. To see it, turn on Unassigned in Settings.`);
    }
  };

  /** Shows a changed task in its new column at once, then checks ClickUp. */
  const changed = async (task: Task) => {
    setNote("");
    setTasks((all) => all.map((t) => (t.id === task.id ? task : t)));
    // ClickUp can take a moment to change its views.
    await new Promise((done) => setTimeout(done, 4000));
    try {
      if (!(await isShowing(task.id))) setNote(hiddenNote(task.name));
    } catch {
      // It's saved. The list catches up at the next refresh.
    }
  };

  const undo = async (entry: StarEntry) => {
    setFailed("");
    try {
      await setStatus(entry.taskId!, entry.undo!.status);
      await starsDoc.update((entries) =>
        entries.filter((e) => e.id !== entry.id),
      );
      reload();
    } catch (err) {
      setFailed(
        `“${entry.reason}” is still marked done. ${problemText(err, "ClickUp")}`,
      );
    }
  };

  if (!settings.taskSource) {
    return (
      <div className="page">
        <p className="blank">
          Sign in to ClickUp in Settings and pick a list or view to show here.
        </p>
      </div>
    );
  }

  const today = dayKey(now);
  const columns = taskColumns(
    filter === "all" ? tasks : tasks.filter((task) => isDueNow(task, now)),
    settings,
    people,
    stars,
    now,
  );

  return (
    <div className="page">
      <header className="page-head">
        <h1>{settings.taskSource.name}</h1>
        <Choice<"now" | "all">
          options={[
            { value: "now", label: "Due now or no date" },
            { value: "all", label: "All" },
          ]}
          value={filter}
          onChange={setFilter}
        />
      </header>
      {(failed || problem) && <p className="notice">{failed || problem}</p>}
      {note && <p className="hint">{note}</p>}
      {more && <p className="hint">This is a long one. The calendar read the first 500 tasks, finished ones too.</p>}

      <div className="columns page-body">
        {columns.map(({ person, tasks: theirs, done }) => (
          <article
            className="column glass"
            key={person?.id || "unassigned"}
            style={{ borderTopColor: person?.color }}>
            <header className="column-head">
              {person && <Face person={person} big />}
              <div>
                <h2>{person ? person.name : "Unassigned"}</h2>
                <small>
                  {done.length} of {done.length + theirs.length} done today
                </small>
              </div>
              {person && <strong>⭐ {starTotal(stars, person.id)}</strong>}
            </header>
            <div className="column-scroll">
              {theirs.map((task) => (
                <div className="task" key={task.id}>
                  <button
                    className="check"
                    aria-label={`Mark ${task.name} done`}
                    onClick={() =>
                      person ? complete(task, person) : setOpened({ task })
                    }
                  />
                  <button
                    className="task-text"
                    onClick={() => setOpened({ task, person })}>
                    <span>{withoutPrefix(person, task.name)}</span>
                    <small>
                      {task.priority > 0 && (
                        <i className={`priority priority-${task.priority}`} />
                      )}
                      {task.due && (
                        <em className={dayKey(task.due) < today ? "late" : ""}>
                          {dueLabel(task, now)}
                        </em>
                      )}
                      {person && <> ⭐ {starsFor(task)}</>}
                    </small>
                  </button>
                </div>
              ))}
              {done.map((entry) => (
                <div className="task done" key={entry.id}>
                  <button
                    className="check on"
                    aria-label={`Mark ${entry.reason} not done`}
                    onClick={() => undo(entry)}>
                    ✓
                  </button>
                  <span className="task-text">{entry.reason}</span>
                </div>
              ))}
            </div>
          </article>
        ))}
      </div>

      <button
        className="add-button"
        aria-label="Add task"
        onClick={() => {
          setNote("");
          setAdding(true);
        }}>
        +
      </button>
      {cheer && <div className="cheer">{cheer}</div>}
      {opened && (
        <TaskDetails
          source={settings.taskSource}
          task={opened.task}
          people={people.filter((p) => !p.hidden)}
          stars={starsFor(opened.task)}
          now={now}
          onClose={() => setOpened(null)}
          onSaved={(task, inClickUp) => {
            setOpened(null);
            if (inClickUp) changed(task);
          }}
          onComplete={(task, chosen, stars) => {
            setOpened(null);
            // Someone who still has it keeps the credit for their column.
            complete(
              task,
              chosen.find((p) => p.id === opened.person?.id) || chosen[0],
              stars,
            );
          }}
        />
      )}
      {adding && (
        <NewTask
          source={settings.taskSource}
          tasks={tasks}
          people={people.filter((p) => !p.hidden)}
          defaultStars={settings.defaultStars}
          onClose={() => setAdding(false)}
          onSaved={added}
        />
      )}
    </div>
  );
}

function dueLabel(task: Task, now: Date): string {
  const due = task.due!;
  const late = dayKey(due) < dayKey(now);
  const near = !late && due.getTime() - now.getTime() < 6 * 86400000;
  const day = near ? nearDayLabel(due, now) : dayLabel(due);
  return task.dueHasTime ? `${day}, ${timeLabel(due)}` : day;
}

async function joinView(source: NonNullable<Settings["taskSource"]>, task: Task) {
  const home = await taskHome(source, [task]);
  await setFields(task.id, fieldsForView(home.ways, await listFields(task.listId)));
}

function TaskDetails(props: {
  source: NonNullable<Settings["taskSource"]>;
  task: Task;
  people: Person[];
  stars: number;
  now: Date;
  onClose: () => void;
  /** With whether ClickUp has something new, or only the stars changed. */
  onSaved: (task: Task, inClickUp: boolean) => void;
  onComplete: (task: Task, people: Person[], stars: number) => void;
}) {
  const { task, people } = props;
  const byTitle = personOfTitle(people, task.name);
  const before = people.filter((p) => isTaskOf(p, task)).map((p) => p.id);
  const nameBefore = withoutPrefix(byTitle, task.name);
  const [name, setName] = useState(nameBefore);
  const [personIds, setPersonIds] = useState(before.length > 0 ? before : [NOBODY]);
  const [stars, setStars] = useState(props.stars);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState("");

  const hasAccount = (id: string) =>
    (people.find((p) => p.id === id)?.clickupIds.length || 0) > 0;
  const choose = (ids: string[]) => {
    // A title has room for one letter, so the last one picked by title stays.
    const titled = ids.filter((id) => id !== NOBODY && !hasAccount(id));
    const last = titled[titled.length - 1];
    setPersonIds(ids.filter((id) => !titled.includes(id) || id === last));
  };

  /** What the task is after saving, or null if that didn't work. */
  const save = async (): Promise<Task | null> => {
    const title = name.trim();
    if (!title) {
      setProblem("Give the task a name.");
      return null;
    }
    if (personIds.length === 0) {
      setProblem("Pick who it's for, or Unassigned.");
      return null;
    }
    const nobody = personIds.includes(NOBODY);
    const moved =
      nobody ? before.length > 0 : [...personIds].sort().join() !== [...before].sort().join();
    setProblem("");
    setSaving(true);
    try {
      let saved = task;
      if (moved || title !== nameBefore) {
        const chosen = people.filter((p) => personIds.includes(p.id));
        const has = (p: Person) =>
          task.assignees.some((user) => p.clickupIds.includes(user.id));
        const assign = chosen
          .filter((p) => p.clickupIds.length > 0 && !has(p))
          .map((p) => p.clickupIds[0]);
        const unassign = task.assignees
          .map((user) => user.id)
          .filter(
            (id) =>
              nobody ||
              people.some((p) => p.clickupIds.includes(id) && !chosen.includes(p)),
          );
        const titled = moved ? chosen.find((p) => p.clickupIds.length === 0) : byTitle;
        const newName = withPrefix(titled, title);
        await changeTask(task.id, { name: newName, assign, unassign });
        saved = {
          ...task,
          name: newName,
          assignees: [
            ...task.assignees.filter((user) => !unassign.includes(user.id)),
            ...chosen
              .filter((p) => assign.includes(p.clickupIds[0]))
              .map((p) => ({ id: p.clickupIds[0], name: p.name })),
          ],
        };
        // "G: Homework" can be in a view for its letter alone. Without the
        // letter, it needs the choices that the view asks of the others.
        if (byTitle && !titled) {
          await joinView(props.source, saved).catch(() => {
            // It's saved. The page says if the view leaves it out.
          });
        }
      }
      if (stars !== props.stars) {
        await taskStarsDoc.update((all) => ({ ...all, [task.id]: stars }));
      }
      return saved;
    } catch (err) {
      setProblem(`That wasn't saved. ${problemText(err, "ClickUp")}`);
      setSaving(false);
      return null;
    }
  };

  return (
    <Dialog title="Task" onClose={props.onClose}>
      <Field label="Name">
        <input value={name} onChange={(e) => setName(e.target.value)} />
      </Field>
      <p className="hint">
        {[
          task.listName,
          task.status,
          PRIORITIES[task.priority],
          task.due && `Due ${dueLabel(task, props.now)}`,
        ]
          .filter(Boolean)
          .join(" · ")}
      </p>
      {task.description && <p className="notes">{task.description}</p>}
      <Group label="Who it's for">
        <PeoplePicker
          people={people}
          chosen={personIds}
          onChange={choose}
          nobody="Unassigned"
        />
      </Group>
      <Group label="Stars for finishing it">
        <Stepper value={stars} min={0} max={100} onChange={setStars} />
      </Group>
      {personIds.includes(NOBODY) && (
        <p className="hint">Nobody gets the stars while it's unassigned.</p>
      )}
      {problem && <p className="notice">{problem}</p>}
      <footer className="dialog-foot">
        <button onClick={props.onClose}>Cancel</button>
        <button
          disabled={saving}
          onClick={async () => {
            const saved = await save();
            if (saved) props.onSaved(saved, saved !== task);
          }}>
          Save
        </button>
        <button
          className="primary"
          disabled={saving}
          onClick={async () => {
            const saved = await save();
            if (!saved) return;
            const chosen = people.filter((p) => personIds.includes(p.id));
            props.onComplete(saved, chosen, stars);
          }}>
          Save and complete
        </button>
      </footer>
    </Dialog>
  );
}

type NewTaskSaved = {
  id: string;
  name: string;
  due: Date | null;
  unassigned: boolean;
  /** Whether its ClickUp choices had to be put back, once that's known. */
  kept: Promise<boolean>;
};

function NewTask(props: {
  source: NonNullable<Settings["taskSource"]>;
  tasks: Task[];
  people: Person[];
  defaultStars: number;
  onClose: () => void;
  onSaved: (task: NewTaskSaved) => void;
}) {
  const [home, setHome] = useState<TaskHome | null>(null);
  const [listId, setListId] = useState("");
  const [choices, setChoices] = useState<any[] | null>(null);
  const [name, setName] = useState("");
  const [personIds, setPersonIds] = useState<string[]>([]);
  const [due, setDue] = useState("");
  const [priority, setPriority] = useState(0);
  const [stars, setStars] = useState(props.defaultStars);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState("");

  useEffect(() => {
    let current = true;
    taskHome(props.source, props.tasks).then(
      (found) => {
        if (!current) return;
        setHome(found);
        if (found.lists.length > 0) setListId(found.lists[0].id);
        else setProblem("Pick a list in Settings to add the first task.");
      },
      (err) => current && setProblem(problemText(err, "ClickUp")),
    );
    return () => {
      current = false;
    };
  }, []);

  useEffect(() => {
    if (!home || !listId) return;
    let current = true;
    setChoices(null);
    listFields(listId).then(
      (found) => current && setChoices(found),
      // Without them the task is still saved, and the page says if it's hidden.
      () => current && setChoices([]),
    );
    return () => {
      current = false;
    };
  }, [home, listId]);

  const fields = home && choices && fieldsForView(home.ways, choices);

  const save = async () => {
    if (!fields) return;
    if (!name.trim()) return setProblem("Give the task a name.");
    if (personIds.length === 0) {
      return setProblem("Pick who it's for, or Unassigned.");
    }
    const chosen = props.people.filter((p) => personIds.includes(p.id));
    // Someone without a ClickUp account gets the task by its title, so two of
    // them get one each.
    const byTitle = chosen.filter((person) => person.clickupIds.length === 0);
    const dueDay = due ? fromDayKey(due) : null;
    setSaving(true);
    try {
      let saved: NewTaskSaved | null = null;
      for (const person of byTitle.length > 0 ? byTitle : [undefined]) {
        const { id } = await addTask(listId, {
          name: withPrefix(person, name.trim()),
          assignees: chosen.flatMap((p) => p.clickupIds.slice(0, 1)),
          due: dueDay,
          priority,
          fields,
        });
        // If the next one fails, trying again shouldn't add this one twice.
        if (person) setPersonIds((ids) => ids.filter((other) => other !== person.id));
        if (stars !== props.defaultStars) {
          await taskStarsDoc.update((all) => ({ ...all, [id]: stars }));
        }
        saved = {
          id,
          name: name.trim(),
          due: dueDay,
          unassigned: chosen.length === 0,
          kept: keepFields(id, fields),
        };
      }
      props.onSaved(saved!);
    } catch (err) {
      setProblem(problemText(err, "ClickUp"));
      setSaving(false);
    }
  };

  return (
    <Dialog title="New task" onClose={props.onClose}>
      <Field label="Name">
        <input value={name} onChange={(e) => setName(e.target.value)} />
      </Field>
      <PeoplePicker
        people={props.people}
        chosen={personIds}
        onChange={setPersonIds}
        nobody="Unassigned"
      />
      <div className="fields">
        <Field label="Due (optional)">
          <input
            type="date"
            value={due}
            onChange={(e) => setDue(e.target.value)}
          />
        </Field>
        <Group label="Stars">
          <Stepper value={stars} min={0} max={100} onChange={setStars} />
        </Group>
      </div>
      <Choice<number>
        options={[0, 4, 3, 2, 1].map((value) => ({
          value,
          label: PRIORITIES[value] || "No priority",
        }))}
        value={priority}
        onChange={setPriority}
      />
      {home && home.lists.length > 1 && (
        <Field label="List">
          <select value={listId} onChange={(e) => setListId(e.target.value)}>
            {home.lists.map((list) => (
              <option key={list.id} value={list.id}>
                {list.name}
              </option>
            ))}
          </select>
        </Field>
      )}
      {home?.viewName && fields && (
        <p className="hint">
          Goes to {home.lists.find((list) => list.id === listId)?.name}
          {fields.length > 0 &&
            `, with ${fields.map((f) => `${f.name} set to ${f.valueName}`).join(" and ")}`}
          .
        </p>
      )}
      {problem && <p className="notice">{problem}</p>}
      <footer className="dialog-foot">
        <button onClick={props.onClose}>Cancel</button>
        <button className="primary" disabled={saving || !fields} onClick={save}>
          {saving ? "Saving…" : "Save"}
        </button>
      </footer>
    </Dialog>
  );
}
