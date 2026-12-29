import { api } from "./api";
import { addDays, dayKey, fromDayKey } from "./dates";

const CALENDAR = "/api/google/calendar";

export type GoogleCalendar = {
  id: string;
  name: string;
  canEdit: boolean;
};

export type CalendarEvent = {
  id: string;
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

export async function listCalendars(): Promise<GoogleCalendar[]> {
  const data = await api(`${CALENDAR}/users/me/calendarList?maxResults=250`);
  return (data.items || []).map((item: any) => ({
    id: item.id,
    name: item.summaryOverride || item.summary || item.id,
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
  calendarId: string,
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
    const data = await api(`${eventsPath(calendarId)}?${query}`);
    for (const item of data.items || []) {
      if (item.status !== "cancelled" && item.start) events.push(toEvent(item));
    }
    pageToken = data.nextPageToken || "";
  } while (pageToken);
  return events;
}

function eventsPath(calendarId: string): string {
  return `${CALENDAR}/calendars/${encodeURIComponent(calendarId)}/events`;
}

function toEvent(item: any): CalendarEvent {
  const allDay = Boolean(item.start.date);
  const start = allDay ? fromDayKey(item.start.date) : new Date(item.start.dateTime);
  const end =
    allDay ?
      fromDayKey(item.end?.date || dayKey(addDays(start, 1)))
    : new Date(item.end?.dateTime || item.start.dateTime);
  return {
    id: item.id,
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

export function addEvent(calendarId: string, draft: EventDraft) {
  const recurrence = draft.rule ? [`RRULE:${draft.rule}`] : undefined;
  return api(eventsPath(calendarId), {
    method: "POST",
    body: { ...toGoogle(draft), recurrence },
  });
}

export function changeEvent(calendarId: string, id: string, draft: EventDraft) {
  return api(`${eventsPath(calendarId)}/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: toGoogle(draft),
  });
}

export function deleteEvent(calendarId: string, id: string) {
  return api(`${eventsPath(calendarId)}/${encodeURIComponent(id)}`, {
    method: "DELETE",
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
