import { useState } from "react";
import { daysLabel, inOrder } from "../lib/countdowns";
import { dayKey, dayLabel, fromDayKey } from "../lib/dates";
import { useNow } from "../lib/hooks";
import { Countdown, countdownsDoc, newId, useDoc } from "../lib/store";
import { ConfirmButton, Dialog, EmojiPicker, Field, Toggle } from "../ui";

const COUNTDOWN_EMOJI = [
  "🎂", "🎁", "🎉", "🎄", "🎃", "🦃", "🐣", "🎆",
  "❤️", "💍", "👶", "🎓", "🏫", "📚", "✈️", "🚗",
  "🏖️", "🏕️", "🎢", "🏰", "⚽", "🏊", "🎬", "⭐",
];

export default function CountdownsPage() {
  const countdowns = useDoc(countdownsDoc);
  const now = useNow(60 * 1000);
  const [editing, setEditing] = useState<Countdown | "new" | null>(null);

  return (
    <div className="page">
      <header className="page-head">
        <h1>Countdowns</h1>
      </header>

      {countdowns.length === 0 && (
        <p className="blank">
          No countdowns yet. Tap + to add a birthday, a trip or any other day to
          look forward to.
        </p>
      )}
      {countdowns.length > 0 && (
        <div className="countdowns page-body">
          {inOrder(countdowns, now).map(({ countdown, day, days }) => (
            <button
              className={`countdown glass ${days === 0 ? "today" : ""} ${days < 0 ? "faded" : ""}`}
              key={countdown.id}
              onClick={() => setEditing(countdown)}>
              <strong>{daysLabel(days)}</strong>
              <b>
                {countdown.emoji} {countdown.title}
              </b>
              <small>
                {dateLabel(day, now)}
                {countdown.yearly && ", every year"}
              </small>
            </button>
          ))}
        </div>
      )}

      <button
        className="add-button"
        aria-label="Add countdown"
        onClick={() => setEditing("new")}>
        +
      </button>
      {editing && (
        <CountdownForm
          countdown={editing === "new" ? undefined : editing}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  );
}

function dateLabel(day: string, now: Date): string {
  const date = fromDayKey(day);
  const sameYear = date.getFullYear() === now.getFullYear();
  return dayLabel(date, {
    weekday: "short",
    month: "long",
    day: "numeric",
    year: sameYear ? undefined : "numeric",
  });
}

function CountdownForm(props: { countdown?: Countdown; onClose: () => void }) {
  const { countdown } = props;
  const [title, setTitle] = useState(countdown?.title || "");
  const [emoji, setEmoji] = useState(countdown?.emoji || COUNTDOWN_EMOJI[0]);
  const [date, setDate] = useState(countdown?.date || "");
  const [yearly, setYearly] = useState(countdown ? countdown.yearly : true);
  const [problem, setProblem] = useState("");

  const save = async () => {
    if (!title.trim()) return setProblem("Give the countdown a name.");
    if (!date) return setProblem("Pick a date.");
    if (!yearly && date < dayKey(new Date())) {
      return setProblem("That day has passed. Pick a later one, or repeat it.");
    }
    const fields = { title: title.trim(), emoji, date, yearly };
    await countdownsDoc.update((all) =>
      countdown ?
        all.map((c) => (c.id === countdown.id ? { ...c, ...fields } : c))
      : [...all, { id: newId(), ...fields }],
    );
    props.onClose();
  };

  const remove = async () => {
    await countdownsDoc.update((all) =>
      all.filter((c) => c.id !== countdown!.id),
    );
    props.onClose();
  };

  return (
    <Dialog
      title={countdown ? "Edit countdown" : "New countdown"}
      onClose={props.onClose}>
      <Field label="Name">
        <input value={title} onChange={(e) => setTitle(e.target.value)} />
      </Field>
      <Field label={yearly ? "Date (any year)" : "Date"}>
        <input
          type="date"
          value={date}
          onChange={(e) => setDate(e.target.value)}
        />
      </Field>
      <Toggle label="Repeats every year" on={yearly} onChange={setYearly} />
      <EmojiPicker options={COUNTDOWN_EMOJI} value={emoji} onChange={setEmoji} />
      {problem && <p className="notice">{problem}</p>}
      <footer className="dialog-foot">
        {countdown && (
          <ConfirmButton
            label="Delete"
            confirm="Tap again to delete"
            onConfirm={remove}
          />
        )}
        <button onClick={props.onClose}>Cancel</button>
        <button className="primary" onClick={save}>
          Save
        </button>
      </footer>
    </Dialog>
  );
}
