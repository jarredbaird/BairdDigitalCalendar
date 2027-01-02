import { daysLabel, inOrder } from "./lib/countdowns";
import { useNow } from "./lib/hooks";
import { countdownsDoc, useDoc } from "./lib/store";

/** The nearest countdown, for Home. Shows nothing when there's none to come. */
export default function NextCountdown() {
  const countdowns = useDoc(countdownsDoc);
  const now = useNow(60 * 1000);
  const coming = inOrder(countdowns, now).filter(({ days }) => days >= 0);
  if (coming.length === 0) return null;

  const { days } = coming[0];
  // Two birthdays can share a day.
  const sameDay = coming.filter((other) => other.days === days);

  return (
    <button
      className="next-countdown"
      onClick={() => (window.location.hash = "countdowns")}>
      <strong className="clock-date">{daysLabel(days)}</strong>
      <span className="clock-subdate">
        {days > 0 && "until "}
        {sameDay
          .map(({ countdown }) => `${countdown.emoji} ${countdown.title}`)
          .join(", ")}
      </span>
    </button>
  );
}
