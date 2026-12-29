import { useState } from "react";
import type { CSSProperties } from "react";
import {
  addDays,
  dayKey,
  dayLabel,
  fromDayKey,
  startOfDay,
  startOfWeek,
  timeKey,
  timeLabel,
} from "../lib/dates";
import {
  addEvent,
  CalendarEvent,
  changeEvent,
  deleteEvent,
  eventsOnDay,
  GoogleCalendar,
} from "../lib/google";
import { problemText } from "../lib/api";
import { useEvents, useLongPress, useNow, useSwipe } from "../lib/hooks";
import { personOfTitle, withoutPrefix, withPrefix } from "../lib/people";
import {
  familyCalendar,
  peopleDoc,
  Person,
  settingsDoc,
  shownCalendars,
  useDoc,
} from "../lib/store";
import {
  Choice,
  ConfirmButton,
  Dialog,
  Face,
  Field,
  PeoplePicker,
  Toggle,
} from "../ui";

type View = "day" | "week" | "month" | "schedule";
type Editing = { event?: CalendarEvent; day: Date; hour?: number };

const HOUR_REM = 3;
/** For a calendar without a color of its own. */
const PLAIN = "#9ebaff";

export default function CalendarPage() {
  const settings = useDoc(settingsDoc);
  const people = useDoc(peopleDoc);
  const now = useNow(60 * 1000);
  const [view, setView] = useState<View>("month");
  const [day, setDay] = useState(startOfDay(now));
  const [hidden, setHidden] = useState<string[]>([]);
  const [shown, setShown] = useState<CalendarEvent | null>(null);
  const [editing, setEditing] = useState<Editing | null>(null);

  const monthStart = new Date(day.getFullYear(), day.getMonth(), 1);
  const [from, days] = {
    day: [day, 1],
    week: [startOfWeek(day), 7],
    month: [startOfWeek(monthStart), 42],
    schedule: [day, settings.scheduleDays],
  }[view] as [Date, number];
  const calendars = shownCalendars(settings);
  const { events, problem, reload } = useEvents(settings, from, days);

  const visible = events.filter((event) => {
    const person = personOfTitle(people, event.title);
    return (
      !hidden.includes(person ? person.id : "everyone") &&
      !hidden.includes(event.calendar.id)
    );
  });
  const dates = Array.from({ length: days }, (_, n) => addDays(from, n));

  const move = (direction: 1 | -1) =>
    setDay(
      view === "month" ?
        new Date(day.getFullYear(), day.getMonth() + direction, 1)
      : addDays(day, direction * days),
    );
  const swipe = useSwipe(move);

  const toggle = (id: string) =>
    setHidden((ids) =>
      ids.includes(id) ? ids.filter((i) => i !== id) : [...ids, id],
    );

  if (calendars.length === 0) {
    return (
      <div className="page">
        <p className="blank">
          Sign in to Google and choose calendars in Settings, and they show here.
        </p>
      </div>
    );
  }

  const title =
    view === "month" ? dayLabel(day, { month: "long", year: "numeric" })
    : view === "day" ?
      dayLabel(day, { weekday: "long", month: "long", day: "numeric" })
    : `${dayLabel(from, { month: "short", day: "numeric" })} – ${dayLabel(
        addDays(from, days - 1),
        { month: "short", day: "numeric" },
      )}`;

  return (
    <div className="page">
      <header className="page-head">
        <div className="row">
          <button className="round" onClick={() => move(-1)} aria-label="Back">
            ‹
          </button>
          <button className="round" onClick={() => move(1)} aria-label="Next">
            ›
          </button>
          <h1>{title}</h1>
          <button onClick={() => setDay(startOfDay(now))}>Today</button>
        </div>
        <Choice<View>
          options={[
            { value: "day", label: "Day" },
            { value: "week", label: "Week" },
            { value: "month", label: "Month" },
            { value: "schedule", label: "Schedule" },
          ]}
          value={view}
          onChange={setView}
        />
      </header>

      <div className="row filter-row">
        <div className="chips">
          {people.map((person) => (
            <button
              key={person.id}
              className={`chip ${hidden.includes(person.id) ? "" : "on"}`}
              onClick={() => toggle(person.id)}>
              <Face person={person} /> {person.name}
            </button>
          ))}
          <button
            className={`chip ${hidden.includes("everyone") ? "" : "on"}`}
            onClick={() => toggle("everyone")}>
            Everyone
          </button>
          {calendars.length > 1 &&
            calendars.map(({ id, name, color }) => (
              <button
                key={id}
                className={`chip ${hidden.includes(id) ? "" : "on"}`}
                onClick={() => toggle(id)}>
                <i className="dot" style={{ background: color || PLAIN }} />
                {name}
              </button>
            ))}
        </div>
        {problem && <p className="notice">{problem}</p>}
      </div>

      <div className="page-body" {...swipe}>
        {view === "month" && (
          <MonthView
            dates={dates}
            month={day.getMonth()}
            now={now}
            events={visible}
            people={people}
            onEvent={setShown}
            onDay={(date) => {
              setDay(date);
              setView("day");
            }}
            onHold={(date) => setEditing({ day: date })}
          />
        )}
        {(view === "day" || view === "week") && (
          <HoursView
            dates={dates}
            now={now}
            events={visible}
            people={people}
            onEvent={setShown}
            onHour={(date, hour) => setEditing({ day: date, hour })}
          />
        )}
        {view === "schedule" && (
          <div className="schedule">
            {dates.map((date) => (
              <article className="glass column" key={dayKey(date)}>
                <h2>{dayLabel(date)}</h2>
                {eventsOnDay(visible, date).map((event) => (
                  <EventButton
                    key={event.id}
                    event={event}
                    people={people}
                    onTap={() => setShown(event)}
                  />
                ))}
              </article>
            ))}
          </div>
        )}
      </div>

      {settings.calendarId && (
        <button
          className="add-button"
          aria-label="Add event"
          onClick={() =>
            setEditing({ day: view === "month" ? startOfDay(now) : day })
          }>
          +
        </button>
      )}

      {shown && (
        <EventDetails
          event={shown}
          people={people}
          onClose={() => setShown(null)}
          onEdit={() => {
            setEditing({ event: shown, day: startOfDay(shown.start) });
            setShown(null);
          }}
          onDeleted={() => {
            setShown(null);
            reload();
          }}
        />
      )}
      {editing && (editing.event || settings.calendarId) && (
        <EventForm
          editing={editing}
          people={people}
          calendar={familyCalendar(settings)}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            reload();
          }}
        />
      )}
    </div>
  );
}

function eventColor(people: Person[], event: CalendarEvent): string {
  return personOfTitle(people, event.title)?.color || event.calendar.color || PLAIN;
}

function EventButton(props: {
  event: CalendarEvent;
  people: Person[];
  onTap: () => void;
  small?: boolean;
  style?: CSSProperties;
}) {
  const { event, people } = props;
  const person = personOfTitle(people, event.title);
  return (
    <button
      className={`event ${props.small ? "event-small" : ""}`}
      style={{ borderColor: eventColor(people, event), ...props.style }}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => {
        e.stopPropagation();
        props.onTap();
      }}>
      {!event.allDay && <time>{timeLabel(event.start)}</time>}
      <span>{withoutPrefix(person, event.title)}</span>
    </button>
  );
}

function MonthView(props: {
  dates: Date[];
  month: number;
  now: Date;
  events: CalendarEvent[];
  people: Person[];
  onEvent: (event: CalendarEvent) => void;
  onDay: (date: Date) => void;
  onHold: (date: Date) => void;
}) {
  const press = useLongPress();
  const MAX_SHOWN = 3;
  return (
    <div className="month">
      {props.dates.slice(0, 7).map((date) => (
        <div className="month-weekday" key={date.getDay()}>
          {dayLabel(date, { weekday: "short" })}
        </div>
      ))}
      {props.dates.map((date) => {
        const found = eventsOnDay(props.events, date);
        const today = dayKey(date) === dayKey(props.now);
        return (
          <div
            key={dayKey(date)}
            role="button"
            className={`month-day glass ${date.getMonth() === props.month ? "" : "faded"} ${today ? "today" : ""}`}
            {...press(
              () => props.onDay(date),
              () => props.onHold(date),
            )}>
            <b>{date.getDate()}</b>
            {found.slice(0, MAX_SHOWN).map((event) => (
              <EventButton
                key={event.id}
                small
                event={event}
                people={props.people}
                onTap={() => props.onEvent(event)}
              />
            ))}
            {found.length > MAX_SHOWN && (
              <small>{found.length - MAX_SHOWN} more</small>
            )}
          </div>
        );
      })}
    </div>
  );
}

/** Puts events that overlap side by side. */
function inLanes(events: CalendarEvent[]) {
  const placed: { event: CalendarEvent; lane: number; lanes: number }[] = [];
  let group: typeof placed = [];
  let groupEnd = 0;
  const closeGroup = () => {
    const lanes = Math.max(0, ...group.map((p) => p.lane + 1));
    group.forEach((p) => (p.lanes = lanes));
    group = [];
  };
  for (const event of events) {
    if (event.start.getTime() >= groupEnd) closeGroup();
    let lane = 0;
    while (
      group.some((p) => p.lane === lane && p.event.end > event.start)
    ) {
      lane++;
    }
    const place = { event, lane, lanes: 1 };
    group.push(place);
    placed.push(place);
    groupEnd = Math.max(groupEnd, event.end.getTime());
  }
  closeGroup();
  return placed;
}

function HoursView(props: {
  dates: Date[];
  now: Date;
  events: CalendarEvent[];
  people: Person[];
  onEvent: (event: CalendarEvent) => void;
  onHour: (date: Date, hour: number) => void;
}) {
  const hours = Array.from({ length: 24 }, (_, hour) => hour);
  const columns = {
    gridTemplateColumns: `4.5rem repeat(${props.dates.length}, minmax(0, 1fr))`,
  };
  // Open at 7 in the morning rather than at midnight.
  const scrollToMorning = (box: HTMLDivElement | null) => {
    if (!box || box.dataset.placed) return;
    box.dataset.placed = "yes";
    box.scrollTop = (box.scrollHeight * 7) / 24;
  };
  return (
    <div className="hours glass">
      <div className="hours-head" style={columns}>
        <span />
        {props.dates.map((date) => (
          <div
            key={dayKey(date)}
            className={dayKey(date) === dayKey(props.now) ? "today" : ""}>
            <b>{dayLabel(date, { weekday: "short", day: "numeric" })}</b>
            {eventsOnDay(props.events, date)
              .filter((event) => event.allDay)
              .map((event) => (
                <EventButton
                  key={event.id}
                  small
                  event={event}
                  people={props.people}
                  onTap={() => props.onEvent(event)}
                />
              ))}
          </div>
        ))}
      </div>
      <div className="hours-scroll" ref={scrollToMorning}>
        <div className="hours-body" style={columns}>
          <div>
            {hours.map((hour) => (
              <div className="hour-label" key={hour}>
                {hour > 0 &&
                  new Date(2000, 0, 1, hour).toLocaleTimeString([], {
                    hour: "numeric",
                  })}
              </div>
            ))}
          </div>
          {props.dates.map((date) => {
            const timed = eventsOnDay(props.events, date).filter(
              (event) => !event.allDay,
            );
            return (
              <div className="hours-day" key={dayKey(date)}>
                {hours.map((hour) => (
                  <button
                    key={hour}
                    className="hour-slot"
                    aria-label={`Add at ${hour}:00`}
                    onClick={() => props.onHour(date, hour)}
                  />
                ))}
                {inLanes(timed).map(({ event, lane, lanes }) => {
                  const start = Math.max(0, hoursInto(date, event.start));
                  const end = Math.min(24, hoursInto(date, event.end));
                  return (
                    <EventButton
                      key={event.id}
                      event={event}
                      people={props.people}
                      onTap={() => props.onEvent(event)}
                      style={{
                        position: "absolute",
                        top: `${start * HOUR_REM}rem`,
                        height: `${Math.max(0.75, end - start) * HOUR_REM}rem`,
                        left: `${(lane / lanes) * 100}%`,
                        width: `${100 / lanes}%`,
                      }}
                    />
                  );
                })}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function hoursInto(day: Date, time: Date): number {
  if (time < day) return 0;
  if (time >= addDays(day, 1)) return 24;
  return time.getHours() + time.getMinutes() / 60;
}

function EventDetails(props: {
  event: CalendarEvent;
  people: Person[];
  onClose: () => void;
  onEdit: () => void;
  onDeleted: () => void;
}) {
  const { event } = props;
  const person = personOfTitle(props.people, event.title);
  const [problem, setProblem] = useState("");
  const lastDay = event.allDay ? addDays(event.end, -1) : event.end;
  const oneDay = dayKey(event.start) === dayKey(lastDay);

  const remove = async () => {
    try {
      await deleteEvent(event);
      props.onDeleted();
    } catch (err) {
      setProblem(problemText(err, "Google"));
    }
  };

  return (
    <Dialog title={withoutPrefix(person, event.title)} onClose={props.onClose}>
      {person && (
        <p>
          <Face person={person} /> {person.name}
        </p>
      )}
      <p>
        {dayLabel(event.start)}
        {!oneDay && ` to ${dayLabel(lastDay)}`}
        {event.allDay ?
          ", all day"
        : `, ${timeLabel(event.start)} to ${timeLabel(event.end)}`}
      </p>
      {event.location && <p>{event.location}</p>}
      {event.notes && <p className="notes">{plainText(event.notes)}</p>}
      {event.repeats && event.calendar.canEdit && (
        <p className="hint">
          This event repeats. Changes here are for this day only.
        </p>
      )}
      {problem && <p className="notice">{problem}</p>}
      {event.calendar.name && <p className="hint">{event.calendar.name}</p>}
      {event.calendar.canEdit && (
        <footer className="dialog-foot">
          <ConfirmButton
            label="Delete"
            confirm="Tap again to delete"
            onConfirm={remove}
          />
          <button className="primary" onClick={props.onEdit}>
            Edit
          </button>
        </footer>
      )}
    </Dialog>
  );
}

/** Google keeps notes written on its own site as HTML. */
function plainText(notes: string): string {
  const page = new DOMParser().parseFromString(
    notes.replace(/<br\s*\/?>/gi, "\n"),
    "text/html",
  );
  return page.body.textContent || "";
}

const REPEATS = [
  { value: "", label: "Never" },
  { value: "FREQ=DAILY", label: "Every day" },
  { value: "FREQ=WEEKLY", label: "Every week" },
  { value: "FREQ=WEEKLY;INTERVAL=2", label: "Every 2 weeks" },
  { value: "FREQ=MONTHLY", label: "Every month" },
  { value: "FREQ=YEARLY", label: "Every year" },
];

function EventForm(props: {
  editing: Editing;
  people: Person[];
  /** Where a new event goes. */
  calendar: GoogleCalendar;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { event, day, hour } = props.editing;
  const owner = event && personOfTitle(props.people, event.title);
  const start =
    event?.start ||
    new Date(day.getFullYear(), day.getMonth(), day.getDate(), hour ?? 12);
  const end = event?.end || new Date(start.getTime() + 60 * 60 * 1000);

  const [title, setTitle] = useState(
    event ? withoutPrefix(owner, event.title) : "",
  );
  const [personIds, setPersonIds] = useState<string[]>(owner ? [owner.id] : []);
  const [allDay, setAllDay] = useState(event?.allDay || false);
  const [startDay, setStartDay] = useState(dayKey(start));
  const [startTime, setStartTime] = useState(timeKey(start));
  const [endDay, setEndDay] = useState(
    dayKey(event?.allDay ? addDays(end, -1) : end),
  );
  const [endTime, setEndTime] = useState(timeKey(end));
  const [repeat, setRepeat] = useState("");
  const [until, setUntil] = useState("");
  const [notes, setNotes] = useState(event ? plainText(event.notes) : "");
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState("");

  const save = async () => {
    if (!title.trim()) return setProblem("Give the event a title.");
    if (!startDay || !endDay || (!allDay && (!startTime || !endTime))) {
      return setProblem("Fill in when it starts and ends.");
    }
    const at = (date: string, time: string) => new Date(`${date}T${time}`);
    const from = allDay ? fromDayKey(startDay) : at(startDay, startTime);
    const to = allDay ? addDays(fromDayKey(endDay), 1) : at(endDay, endTime);
    if (to <= from) return setProblem("It has to end after it starts.");

    // Google wants the last moment in UTC, or a plain date for an all-day event.
    const lastMoment = until && addDays(fromDayKey(until), 1).getTime() - 1000;
    const untilText =
      !until ? ""
      : allDay ? until.replace(/-/g, "")
      : new Date(lastMoment as number).toISOString().replace(/[-:]|\.\d+/g, "");
    const person = props.people.find((p) => p.id === personIds[0]);
    const draft = {
      title: withPrefix(person, title.trim()),
      notes,
      allDay,
      start: from,
      end: to,
      rule: repeat && untilText ? `${repeat};UNTIL=${untilText}` : repeat,
    };
    setSaving(true);
    try {
      if (event) await changeEvent(event, draft);
      else await addEvent(props.calendar, draft);
      props.onSaved();
    } catch (err) {
      setProblem(problemText(err, "Google"));
      setSaving(false);
    }
  };

  return (
    <Dialog title={event ? "Edit event" : "New event"} onClose={props.onClose}>
      <Field label="Title">
        <input value={title} onChange={(e) => setTitle(e.target.value)} />
      </Field>
      {props.people.length > 0 && (
        <PeoplePicker
          one
          people={props.people}
          chosen={personIds}
          onChange={setPersonIds}
        />
      )}
      <Toggle label="All day" on={allDay} onChange={setAllDay} />
      <div className="fields">
        <Field label="Starts">
          <input
            type="date"
            value={startDay}
            onChange={(e) => {
              setStartDay(e.target.value);
              if (e.target.value > endDay) setEndDay(e.target.value);
            }}
          />
        </Field>
        {!allDay && (
          <Field label="At">
            <input
              type="time"
              value={startTime}
              onChange={(e) => setStartTime(e.target.value)}
            />
          </Field>
        )}
        <Field label="Ends">
          <input
            type="date"
            value={endDay}
            onChange={(e) => setEndDay(e.target.value)}
          />
        </Field>
        {!allDay && (
          <Field label="At">
            <input
              type="time"
              value={endTime}
              onChange={(e) => setEndTime(e.target.value)}
            />
          </Field>
        )}
      </div>
      {!event && (
        <div className="fields">
          <Field label="Repeats">
            <select value={repeat} onChange={(e) => setRepeat(e.target.value)}>
              {REPEATS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </Field>
          {repeat && (
            <Field label="Until (optional)">
              <input
                type="date"
                value={until}
                onChange={(e) => setUntil(e.target.value)}
              />
            </Field>
          )}
        </div>
      )}
      <Field label="Notes">
        <textarea
          rows={3}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
        />
      </Field>
      {problem && <p className="notice">{problem}</p>}
      <footer className="dialog-foot">
        <button onClick={props.onClose}>Cancel</button>
        <button className="primary" disabled={saving} onClick={save}>
          {saving ? "Saving…" : "Save"}
        </button>
      </footer>
    </Dialog>
  );
}
