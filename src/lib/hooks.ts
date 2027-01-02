import { useEffect, useRef, useState } from "react";
import type { TouchEvent } from "react";
import {
  CalendarEvent,
  GoogleCalendar,
  listEvents,
  withoutRepeats,
} from "./google";
import { problemText } from "./api";
import { addDays, dayKey, startOfDay } from "./dates";
import { Settings, shownCalendars } from "./store";

/** The current time, redrawn every `everyMs`. */
export function useNow(everyMs: number): Date {
  const [now, setNow] = useState(new Date());
  useEffect(() => {
    const tick = setInterval(() => setNow(new Date()), everyMs);
    return () => clearInterval(tick);
  }, [everyMs]);
  return now;
}

/**
 * The current time, redrawn when the minute changes. It looks every second, so
 * it's right again soon after the screen has been off.
 */
export function useMinute(): Date {
  const minute = (time: Date) => Math.floor(time.getTime() / 60000);
  const [now, setNow] = useState(new Date());
  useEffect(() => {
    const tick = setInterval(() => {
      const next = new Date();
      setNow((shown) => (minute(shown) === minute(next) ? shown : next));
    }, 1000);
    return () => clearInterval(tick);
  }, []);
  return now;
}

/** Events of the calendars that show, for some days, refreshed every minute. */
export function useEvents(settings: Settings, from: Date, days: number) {
  const calendars = shownCalendars(settings);
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [problem, setProblem] = useState("");
  const [version, setVersion] = useState(0);
  const firstDay = dayKey(from);

  useEffect(() => {
    let current = true;
    const start = startOfDay(from);
    // Each calendar's last events stay shown while it can't be reached.
    const found = new Map<GoogleCalendar, CalendarEvent[]>();
    const load = async () => {
      let why = "";
      await Promise.all(
        calendars.map(async (calendar) => {
          try {
            found.set(
              calendar,
              await listEvents(calendar, start, addDays(start, days)),
            );
          } catch (err) {
            why = problemText(err, "Google");
          }
        }),
      );
      if (!current) return;
      setProblem(why);
      if (found.size > 0 || calendars.length === 0) {
        setEvents(
          withoutRepeats(calendars.flatMap((c) => found.get(c) || [])),
        );
      }
    };
    load();
    const refresh = setInterval(load, 60 * 1000);
    return () => {
      current = false;
      clearInterval(refresh);
    };
  }, [JSON.stringify(calendars), firstDay, days, version]);

  return { events, problem, reload: () => setVersion((v) => v + 1) };
}

/** Calls back with 1 for a swipe to the left (next) and -1 to the right. */
export function useSwipe(onSwipe: (direction: 1 | -1) => void) {
  const start = useRef<{ x: number; y: number } | null>(null);
  return {
    onTouchStart: (e: TouchEvent) => {
      const touch = e.touches[0];
      start.current =
        e.touches.length === 1 ? { x: touch.clientX, y: touch.clientY } : null;
    },
    onTouchEnd: (e: TouchEvent) => {
      if (!start.current) return;
      const touch = e.changedTouches[0];
      const x = touch.clientX - start.current.x;
      const y = touch.clientY - start.current.y;
      start.current = null;
      if (Math.abs(x) > 60 && Math.abs(x) > 2 * Math.abs(y)) {
        onSwipe(x < 0 ? 1 : -1);
      }
    },
  };
}

/** A tap does one thing, and holding for half a second does another. */
export function useLongPress() {
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const held = useRef(false);
  const cancel = () => clearTimeout(timer.current);
  useEffect(() => cancel, []);

  return (onTap: () => void, onHold: () => void) => ({
    onPointerDown: () => {
      held.current = false;
      cancel();
      timer.current = setTimeout(() => {
        held.current = true;
        onHold();
      }, 500);
    },
    onPointerUp: cancel,
    onPointerLeave: cancel,
    onPointerCancel: cancel,
    onContextMenu: (e: { preventDefault(): void }) => e.preventDefault(),
    onClick: () => {
      if (!held.current) onTap();
      held.current = false;
    },
  });
}
