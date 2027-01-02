import { daysLabel, inOrder } from "./lib/countdowns";
import { useNow } from "./lib/hooks";
import { countdownsDoc, useDoc } from "./lib/store";

/** The nearest countdown, as a pane for Home. */
export default function NextCountdown() {
  const countdowns = useDoc(countdownsDoc);
  const now = useNow(60 * 1000);
  const coming = inOrder(countdowns, now).filter(({ days }) => days >= 0);
  const days = coming[0]?.days;
  // Two birthdays can share a day.
  const sameDay = coming.filter((other) => other.days === days);

  return (
    <button
      className="glance next-countdown glass"
      onClick={() => (window.location.hash = "countdowns")}>
      {coming.length === 0 && (
        <p className="empty-day">No countdowns yet. Tap to add one.</p>
      )}
      {coming.length > 0 && (
        <>
          <strong>{daysLabel(days)}</strong>
          <span className="two-lines">
            {days > 0 && "until "}
            {sameDay
              .map(({ countdown }) => `${countdown.emoji} ${countdown.title}`)
              .join(", ")}
          </span>
        </>
      )}
    </button>
  );
}
