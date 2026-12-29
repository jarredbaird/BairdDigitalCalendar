import { useEffect, useRef, useState } from "react";
import type { TouchEvent } from "react";
import { CalendarEvent, listEvents } from "./google";
import { problemText } from "./api";
import { addDays, dayKey, startOfDay } from "./dates";
import { Settings } from "./store";

/** The current time, redrawn every `everyMs`. */
export function useNow(everyMs: number): Date {
  const [now, setNow] = useState(new Date());
  useEffect(() => {
    const tick = setInterval(() => setNow(new Date()), everyMs);
    return () => clearInterval(tick);
  }, [everyMs]);
  return now;
}

/** Events of the family calendar for some days, refreshed every minute. */
export function useEvents(settings: Settings, from: Date, days: number) {
  const { calendarId } = settings;
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [problem, setProblem] = useState("");
  const [version, setVersion] = useState(0);
  const firstDay = dayKey(from);

  useEffect(() => {
    if (!calendarId) return;
    let current = true;
    const start = startOfDay(from);
    const load = async () => {
      try {
        const found = await listEvents(calendarId, start, addDays(start, days));
        if (!current) return;
        setEvents(found);
        setProblem("");
      } catch (err) {
        // Keep the last events shown, and say why they may be old.
        if (current) setProblem(problemText(err, "Google"));
      }
    };
    load();
    const refresh = setInterval(load, 60 * 1000);
    return () => {
      current = false;
      clearInterval(refresh);
    };
  }, [calendarId, firstDay, days, version]);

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
