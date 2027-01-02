import { useRef } from "react";
import FittingList from "../FittingList";
import NextCountdown from "../NextCountdown";
import { addDays, dayKey, dayLabel, nearDayLabel, startOfDay, timeLabel } from "../lib/dates";
import { CalendarEvent, eventsOnDay } from "../lib/google";
import { useEvents, useMinute } from "../lib/hooks";
import { mealsOn } from "../lib/meals";
import { personOfTitle, withoutPrefix } from "../lib/people";
import {
  mealsDoc,
  peopleDoc,
  Person,
  recipesDoc,
  settingsDoc,
  shownCalendars,
  starsDoc,
  useDoc,
} from "../lib/store";
import { isDueNow, TaskColumn, taskColumns, useFinishing, useTasks } from "../lib/tasks";
import { useWeather, WeatherPlace } from "../lib/weather";
import { Face } from "../ui";

/** Today and the days beside it. */
const HOME_DAYS = 4;
/** More tasks than this never fit in a column, so the rest are only counted. */
const MOST_ROWS = 12;
/** A second tap this soon was meant for the task that just moved away. */
const DOUBLE_TAP_MS = 800;

function weatherIcon(code: number): string {
  if (code === 0) return "☀️";
  if (code <= 2) return "🌤️";
  if (code <= 48) return "☁️";
  if (code <= 67) return "🌧️";
  if (code <= 77) return "❄️";
  if (code <= 82) return "🌦️";
  if (code <= 99) return "⛈️";
  return "☁️";
}

export default function HomePage() {
  const settings = useDoc(settingsDoc);
  const people = useDoc(peopleDoc);
  const now = useMinute();
  const today = startOfDay(now);
  const shown = shownCalendars(settings).length;
  const { events, problem } = useEvents(settings, today, HOME_DAYS);

  return (
    <main className="dashboard">
      <section className="glances">
        <Clock now={now} />
        <Weather place={settings.place} />
        <NextCountdown />
      </section>

      <section className="weekly-grid">
        {shown === 0 && (
          <article className="day-column today glass">
            <h2>Calendar</h2>
            <p className="empty-day">
              Sign in to Google and choose calendars in Settings to see them here.
            </p>
            <Dinner day={dayKey(today)} />
          </article>
        )}
        {shown > 0 &&
          Array.from({ length: HOME_DAYS }, (_, n) => addDays(today, n)).map(
            (day) => (
              <Day
                key={day.getTime()}
                day={day}
                now={now}
                events={eventsOnDay(events, day)}
                people={people}
              />
            ),
          )}
      </section>

      <FamilyTasks now={now} />

      {problem && <p className="notice">{problem}</p>}
    </main>
  );
}

function Clock({ now }: { now: Date }) {
  const [time, half] = timeLabel(now).split(/\s/);
  return (
    <article className="glance glass">
      <strong>
        {time}
        <small>{half}</small>
      </strong>
      <span>{dayLabel(now, { weekday: "long", month: "short", day: "numeric" })}</span>
    </article>
  );
}

function Weather({ place }: { place: WeatherPlace | null }) {
  const { weather, problem } = useWeather(place);
  return (
    <article className="glance glass">
      {!weather && (
        <p className="empty-day">{problem || "Waiting for the weather"}</p>
      )}
      {weather && (
        <>
          <strong>
            <i>{weatherIcon(weather.code)}</i>
            {weather.currentTemp}°
          </strong>
          <span>
            High {weather.todayMax}, low {weather.todayMin}
          </span>
        </>
      )}
    </article>
  );
}

/** Today shows times and dinner. The days after it only say what's on. */
function Day(props: {
  day: Date;
  now: Date;
  events: CalendarEvent[];
  people: Person[];
}) {
  const { day, now, events, people } = props;
  const isToday = dayKey(day) === dayKey(now);
  const left = events.filter((event) => event.allDay || event.end >= now);
  return (
    <article className={`day-column glass ${isToday ? "today" : ""}`}>
      <h2>{nearDayLabel(day, now)}</h2>
      {left.length === 0 && (
        <p className="empty-day">
          {events.length > 0 ? "Nothing more today" : "Nothing planned"}
        </p>
      )}
      <FittingList>
        {left.map((event) => {
          const person = personOfTitle(people, event.title);
          return (
            <li
              className="day-event"
              key={event.id}
              style={{ borderColor: person?.color || event.calendar.color }}>
              {isToday && (
                <time>{event.allDay ? "All day" : timeLabel(event.start)}</time>
              )}
              <span className="two-lines">
                {person && `${person.emoji} `}
                {withoutPrefix(person, event.title)}
              </span>
            </li>
          );
        })}
      </FittingList>
      {isToday && <Dinner day={dayKey(day)} />}
    </article>
  );
}

function Dinner({ day }: { day: string }) {
  const meals = useDoc(mealsDoc);
  const recipes = useDoc(recipesDoc);
  const dinner = meals.categories.find((category) => category.id === "dinner");
  if (!dinner || dinner.hidden) return null;
  const names = mealsOn(meals, day, dinner.id)
    .map((meal) => recipes.find((recipe) => recipe.id === meal.recipeId)?.name)
    .filter(Boolean);
  return (
    <p className="dinner two-lines">
      🍽️ {dinner.name}: {names.join(", ") || "nothing planned"}
    </p>
  );
}

function FamilyTasks({ now }: { now: Date }) {
  const settings = useDoc(settingsDoc);
  const people = useDoc(peopleDoc);
  const stars = useDoc(starsDoc);
  const { tasks, setTasks, loaded, problem, reload } = useTasks(settings.taskSource);
  const { complete, cheer, failed } = useFinishing(setTasks, reload);
  const lastTap = useRef(0);

  if (!settings.taskSource || !loaded) {
    const why =
      !settingsDoc.loaded || settings.taskSource ?
        problem || "Waiting for the tasks"
      : "Sign in to ClickUp in Settings and pick a list or view to see tasks here.";
    return (
      <section className="home-tasks">
        <article className="home-column glass">
          <p className="empty-day">{why}</p>
        </article>
      </section>
    );
  }

  const finish = (column: TaskColumn, id: string) => {
    if (Date.now() - lastTap.current < DOUBLE_TAP_MS) return;
    lastTap.current = Date.now();
    const task = column.tasks.find((t) => t.id === id);
    if (task) complete(task, column.person);
  };
  const columns = taskColumns(
    tasks.filter((task) => isDueNow(task, now)),
    settings,
    people,
    stars,
    now,
  ).filter((column) => column.person || column.tasks.length > 0);

  return (
    <>
      <section className="home-tasks">
        {columns.map((column) => (
          <HomeColumn
            key={column.person?.id || "unassigned"}
            column={column}
            onFinish={(id) => finish(column, id)}
          />
        ))}
      </section>
      {(failed || problem) && <p className="notice">{failed || problem}</p>}
      {cheer && <div className="cheer">{cheer}</div>}
    </>
  );
}

function openTasks() {
  window.location.hash = "tasks";
}

function HomeColumn(props: {
  column: TaskColumn;
  onFinish: (taskId: string) => void;
}) {
  const { person, tasks, done } = props.column;
  return (
    <article
      className="home-column glass"
      style={{ borderTopColor: person?.color }}>
      <button className="home-person" onClick={openTasks}>
        {person && <Face person={person} />}
        <h2>{person ? person.name : "Unassigned"}</h2>
      </button>
      {tasks.length === 0 && (
        <p className="empty-day">{done.length > 0 ? "All done" : "Nothing due"}</p>
      )}
      <FittingList total={tasks.length}>
        {tasks.slice(0, MOST_ROWS).map((task) => (
          <li className="home-task" key={task.id}>
            <button
              className="check"
              aria-label={`Mark ${task.name} done`}
              // On Tasks, an unassigned one asks who gets the stars.
              onClick={() => (person ? props.onFinish(task.id) : openTasks())}
            />
            <button className="home-task-name" onClick={openTasks}>
              <span className="two-lines">{withoutPrefix(person, task.name)}</span>
            </button>
          </li>
        ))}
      </FittingList>
    </article>
  );
}
