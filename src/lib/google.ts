import { api } from "./api";
import { addDays, dayKey, fromDayKey } from "./dates";

const CALENDAR = "/api/google/calendar";

export type GoogleAccount = { id: string; email: string; signedIn: boolean };

export type GoogleCalendar = {
  /** The signed-in account it's read with. */
  account: string;
  id: string;
  name: string;
  color: string;
  canEdit: boolean;
};

export type CalendarEvent = {
  id: string;
  calendar: GoogleCalendar;
  /** The same in every calendar of the people invited. */
  sharedId: string;
  title: string;
  notes: string;
  location: string;
  allDay: boolean;
  start: Date;
  /** When it ends. For an all-day event, midnight after its last day. */
  end: Date;
  /** One of a repeating series. */
  repeats: boolean;
};

export type EventDraft = {
  title: string;
  notes: string;
  allDay: boolean;
  start: Date;
  end: Date;
  /** A recurrence rule without "RRULE:", or "" for an event that happens once. */
  rule: string;
};

export async function listAccounts(): Promise<GoogleAccount[]> {
  return (await api("/api/config")).accounts;
}

export async function listCalendars(account: string): Promise<GoogleCalendar[]> {
  const data = await api(`${CALENDAR}/users/me/calendarList?maxResults=250`, {
    account,
  });
  return (data.items || []).map((item: any) => ({
    account,
    id: item.id,
    name: item.summaryOverride || item.summary || item.id,
    color: item.backgroundColor || "",
    canEdit: item.accessRole === "owner" || item.accessRole === "writer",
  }));
}

/** Google makes this calendar for a family group. Otherwise go by its name. */
export function findFamilyCalendar(
  calendars: GoogleCalendar[],
): GoogleCalendar | undefined {
  return (
    calendars.find((c) => /^family\d+@group\.calendar\.google\.com$/.test(c.id)) ||
    calendars.find((c) => c.name.trim().toLowerCase() === "family") ||
    calendars.find((c) => c.name.toLowerCase().includes("family"))
  );
}

export async function listEvents(
  calendar: GoogleCalendar,
  from: Date,
  to: Date,
): Promise<CalendarEvent[]> {
  const events: CalendarEvent[] = [];
  let pageToken = "";
  do {
    const query = new URLSearchParams({
      timeMin: from.toISOString(),
      timeMax: to.toISOString(),
      singleEvents: "true",
      orderBy: "startTime",
      maxResults: "250",
    });
    if (pageToken) query.set("pageToken", pageToken);
    const data = await api(`${eventsPath(calendar)}?${query}`, {
      account: calendar.account,
    });
    for (const item of data.items || []) {
      if (item.status !== "cancelled" && item.start) {
        events.push(toEvent(item, calendar));
      }
    }
    pageToken = data.nextPageToken || "";
  } while (pageToken);
  return events;
}

function eventsPath(calendar: GoogleCalendar): string {
  return `${CALENDAR}/calendars/${encodeURIComponent(calendar.id)}/events`;
}

function eventPath(event: CalendarEvent): string {
  return `${eventsPath(event.calendar)}/${encodeURIComponent(event.id)}`;
}

function toEvent(item: any, calendar: GoogleCalendar): CalendarEvent {
  const allDay = Boolean(item.start.date);
  const start = allDay ? fromDayKey(item.start.date) : new Date(item.start.dateTime);
  const end =
    allDay ?
      fromDayKey(item.end?.date || dayKey(addDays(start, 1)))
    : new Date(item.end?.dateTime || item.start.dateTime);
  return {
    id: item.id,
    calendar,
    sharedId: `${item.iCalUID || item.id} ${start.getTime()}`,
    title: item.summary || "No title",
    notes: item.description || "",
    location: item.location || "",
    allDay,
    start,
    end,
    repeats: Boolean(item.recurringEventId),
  };
}

function toGoogle(draft: EventDraft) {
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  // The unused kind of date is cleared, for an event that changes to all day.
  const point = (date: Date) =>
    draft.allDay ?
      { date: dayKey(date), dateTime: null, timeZone: null }
    : { date: null, dateTime: date.toISOString(), timeZone };
  return {
    summary: draft.title,
    description: draft.notes,
    start: point(draft.start),
    end: point(draft.end),
  };
}

export function addEvent(calendar: GoogleCalendar, draft: EventDraft) {
  const recurrence = draft.rule ? [`RRULE:${draft.rule}`] : undefined;
  return api(eventsPath(calendar), {
    method: "POST",
    account: calendar.account,
    body: { ...toGoogle(draft), recurrence },
  });
}

export function changeEvent(event: CalendarEvent, draft: EventDraft) {
  return api(eventPath(event), {
    method: "PATCH",
    account: event.calendar.account,
    body: toGoogle(draft),
  });
}

export function deleteEvent(event: CalendarEvent) {
  return api(eventPath(event), {
    method: "DELETE",
    account: event.calendar.account,
  });
}

export function isOnDay(event: CalendarEvent, day: Date): boolean {
  const next = addDays(day, 1);
  // An event with no length still belongs to the day it starts on.
  return event.start < next && (event.end > day || event.start >= day);
}

export function eventsOnDay(events: CalendarEvent[], day: Date) {
  return events
    .filter((event) => isOnDay(event, day))
    .sort(
      (a, b) =>
        Number(b.allDay) - Number(a.allDay) ||
        a.start.getTime() - b.start.getTime(),
    );
}

/** Lists an event once when it's in several calendars, like an invitation. */
export function withoutRepeats(events: CalendarEvent[]): CalendarEvent[] {
  const seen = new Set<string>();
  return events.filter((event) => {
    const isNew = !seen.has(event.sharedId);
    seen.add(event.sharedId);
    return isNew;
  });
}
