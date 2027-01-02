import { dayKey, daysBetween } from "./dates";
import { Countdown } from "./store";

export type DaysLeft = {
  countdown: Countdown;
  /** The day it counts to, as YYYY-MM-DD. */
  day: string;
  /** Below zero once a day that doesn't come round again has passed. */
  days: number;
};

/** The day to count to: for a yearly one, the next time it comes round. */
function nextDay(countdown: Countdown, now: Date): string {
  if (!countdown.yearly) return countdown.date;
  const [, month, day] = countdown.date.split("-").map(Number);
  const inYear = (year: number) => {
    // February 29 falls on the 28th in most years.
    const lastDay = new Date(year, month, 0).getDate();
    return dayKey(new Date(year, month - 1, Math.min(day, lastDay)));
  };
  const thisYear = inYear(now.getFullYear());
  return thisYear >= dayKey(now) ? thisYear : inYear(now.getFullYear() + 1);
}

/** The nearest first, then the ones that have passed, the latest of them first. */
export function inOrder(countdowns: Countdown[], now: Date): DaysLeft[] {
  return countdowns
    .map((countdown) => {
      const day = nextDay(countdown, now);
      return { countdown, day, days: daysBetween(dayKey(now), day) };
    })
    .sort((a, b) =>
      a.days >= 0 && b.days >= 0 ? a.days - b.days : b.days - a.days,
    );
}

export function daysLabel(days: number): string {
  if (days === 0) return "Today";
  const count = Math.abs(days);
  return `${count} ${count === 1 ? "day" : "days"}${days < 0 ? " ago" : ""}`;
}
