/** Days are written as YYYY-MM-DD in the calendar's own time zone. */
export function dayKey(date: Date): string {
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
}

export function fromDayKey(key: string): Date {
  const [year, month, day] = key.split("-").map(Number);
  return new Date(year, month - 1, day);
}

export function addDays(date: Date, days: number): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
}

export function startOfDay(date: Date): Date {
  return addDays(date, 0);
}

export function startOfWeek(date: Date): Date {
  return addDays(date, -date.getDay());
}

export function daysBetween(from: string, to: string): number {
  const ms = fromDayKey(to).getTime() - fromDayKey(from).getTime();
  return Math.round(ms / 86400000);
}

export function two(n: number): string {
  return String(n).padStart(2, "0");
}

export function timeKey(date: Date): string {
  return `${two(date.getHours())}:${two(date.getMinutes())}`;
}

export function timeLabel(date: Date): string {
  return date.toLocaleTimeString([], {
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });
}

export function dayLabel(
  date: Date,
  options: Intl.DateTimeFormatOptions = {
    weekday: "short",
    month: "short",
    day: "numeric",
  },
): string {
  return date.toLocaleDateString([], options);
}

/** "Today", "Tomorrow" or the weekday. */
export function nearDayLabel(date: Date, now: Date): string {
  const days = daysBetween(dayKey(now), dayKey(date));
  if (days === 0) return "Today";
  if (days === 1) return "Tomorrow";
  return dayLabel(date, { weekday: "long" });
}
