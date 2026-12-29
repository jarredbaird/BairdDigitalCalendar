import { useState } from "react";
import { dayLabel } from "../lib/dates";
import { starTotal } from "../lib/people";
import {
  newId,
  peopleDoc,
  Person,
  Reward,
  rewardsDoc,
  starsDoc,
  useDoc,
} from "../lib/store";
import {
  Choice,
  ConfirmButton,
  Dialog,
  EmojiPicker,
  Face,
  Field,
  Group,
  PeoplePicker,
  Stepper,
  Toggle,
} from "../ui";

const REWARD_EMOJI = [
  "⭐", "🎁", "🍦", "🍕", "🍿", "🍩", "🎮", "📱",
  "🎬", "📚", "🧸", "🎨", "⚽", "🏊", "🚲", "🎢",
  "🦖", "🐶", "💵", "🛍️", "🌙", "🏕️", "🎳", "🧩",
];

export default function StarsPage() {
  const allPeople = useDoc(peopleDoc);
  const stars = useDoc(starsDoc);
  const rewards = useDoc(rewardsDoc);
  const people = allPeople.filter((person) => !person.hidden);
  const [order, setOrder] = useState<"low" | "high">("low");
  const [hideRedeemed, setHideRedeemed] = useState(true);
  const [giving, setGiving] = useState(false);
  const [editing, setEditing] = useState<Reward | "new" | null>(null);
  const [redeeming, setRedeeming] = useState<Reward | null>(null);
  const [history, setHistory] = useState<Person | null>(null);
  const [cheer, setCheer] = useState("");

  const redeem = async (reward: Reward) => {
    setRedeeming(null);
    const at = new Date().toISOString();
    let paid = false;
    await starsDoc.update((entries) => {
      // Someone may have spent the stars since the button was drawn.
      if (starTotal(entries, reward.personId) < reward.cost) return entries;
      paid = true;
      return [
        ...entries,
        {
          id: newId(),
          personId: reward.personId,
          amount: -reward.cost,
          reason: reward.title,
          at,
          rewardId: reward.id,
        },
      ];
    });
    if (!paid) return;
    if (!reward.renews) {
      await rewardsDoc.update((all) =>
        all.map((r) => (r.id === reward.id ? { ...r, redeemedAt: at } : r)),
      );
    }
    setCheer(`${reward.emoji} Enjoy!`);
    setTimeout(() => setCheer(""), 1800);
  };

  if (people.length === 0) {
    return (
      <div className="page">
        <p className="blank">
          Add your family in Settings, and everyone gets a star count here.
        </p>
      </div>
    );
  }

  return (
    <div className="page">
      <header className="page-head">
        <div className="row">
          <h1>Stars</h1>
          <button onClick={() => setGiving(true)}>⭐ Give stars</button>
        </div>
        <div className="row">
          <Toggle
            label="Hide redeemed"
            on={hideRedeemed}
            onChange={setHideRedeemed}
          />
          <Choice<"low" | "high">
            options={[
              { value: "low", label: "Fewest stars first" },
              { value: "high", label: "Most first" },
            ]}
            value={order}
            onChange={setOrder}
          />
        </div>
      </header>

      <div className="columns page-body">
        {people.map((person) => {
          const total = starTotal(stars, person.id);
          const theirs = rewards
            .filter((reward) => reward.personId === person.id)
            .filter((reward) => !hideRedeemed || !reward.redeemedAt)
            .sort((a, b) => (order === "low" ? a.cost - b.cost : b.cost - a.cost));
          return (
            <article
              className="column glass"
              key={person.id}
              style={{ borderTopColor: person.color }}>
              <button
                className="column-head"
                onClick={() => setHistory(person)}>
                <Face person={person} big />
                <h2>{person.name}</h2>
                <strong className="star-total">⭐ {total}</strong>
              </button>
              <div className="column-scroll">
                {theirs.length === 0 && (
                  <p className="empty-day">No rewards yet</p>
                )}
                {theirs.map((reward) => (
                  <div
                    className={`reward ${reward.redeemedAt ? "done" : ""}`}
                    key={reward.id}>
                    <button
                      className="reward-text"
                      onClick={() => setEditing(reward)}>
                      <span className="reward-emoji">{reward.emoji}</span>
                      <span>
                        <b>{reward.title}</b>
                        {reward.description && <small>{reward.description}</small>}
                      </span>
                    </button>
                    <div className="progress">
                      <i
                        style={{
                          width: `${Math.max(0, Math.min(100, (total / reward.cost) * 100))}%`,
                          background: person.color,
                        }}
                      />
                    </div>
                    <div className="reward-foot">
                      <small>
                        {Math.max(0, Math.min(total, reward.cost))} of {reward.cost} ⭐
                      </small>
                      {reward.redeemedAt ?
                        <small>
                          Redeemed {dayLabel(new Date(reward.redeemedAt))}
                        </small>
                      : <button
                          className="primary"
                          disabled={total < reward.cost}
                          onClick={() => setRedeeming(reward)}>
                          Redeem
                        </button>
                      }
                    </div>
                  </div>
                ))}
              </div>
            </article>
          );
        })}
      </div>

      <button
        className="add-button"
        aria-label="Add reward"
        onClick={() => setEditing("new")}>
        +
      </button>
      {cheer && <div className="cheer">{cheer}</div>}
      {giving && <GiveStars people={people} onClose={() => setGiving(false)} />}
      {editing && (
        <RewardForm
          reward={editing === "new" ? undefined : editing}
          people={people}
          onClose={() => setEditing(null)}
        />
      )}
      {redeeming && (
        <Dialog
          title={`${redeeming.emoji} ${redeeming.title}`}
          onClose={() => setRedeeming(null)}>
          <p>
            This uses {redeeming.cost} of{" "}
            {people.find((p) => p.id === redeeming.personId)?.name}'s stars.
          </p>
          <footer className="dialog-foot">
            <button onClick={() => setRedeeming(null)}>Not yet</button>
            <button className="primary" onClick={() => redeem(redeeming)}>
              Redeem
            </button>
          </footer>
        </Dialog>
      )}
      {history && (
        <Dialog
          title={`${history.name}'s stars`}
          onClose={() => setHistory(null)}>
          <ul className="history">
            {stars
              .filter((entry) => entry.personId === history.id && entry.amount)
              .slice(-50)
              .reverse()
              .map((entry) => (
                <li key={entry.id}>
                  <span>{entry.reason}</span>
                  <small>{dayLabel(new Date(entry.at))}</small>
                  <b>
                    {entry.amount > 0 ? "+" : "−"}
                    {Math.abs(entry.amount)}
                  </b>
                </li>
              ))}
          </ul>
        </Dialog>
      )}
    </div>
  );
}

function GiveStars(props: { people: Person[]; onClose: () => void }) {
  const [chosen, setChosen] = useState<string[]>([]);
  const [amount, setAmount] = useState(1);
  const [reason, setReason] = useState("");

  const give = async () => {
    const at = new Date().toISOString();
    await starsDoc.update((entries) => [
      ...entries,
      ...chosen.map((personId) => ({
        id: newId(),
        personId,
        amount,
        reason: reason.trim() || (amount > 0 ? "Bonus stars" : "Stars taken away"),
        at,
      })),
    ]);
    props.onClose();
  };

  return (
    <Dialog title="Give stars" onClose={props.onClose}>
      <PeoplePicker people={props.people} chosen={chosen} onChange={setChosen} />
      <Group label="How many? Below zero takes stars away">
        <Stepper value={amount} min={-100} max={100} onChange={setAmount} />
      </Group>
      <Field label="What for? (optional)">
        <input value={reason} onChange={(e) => setReason(e.target.value)} />
      </Field>
      <footer className="dialog-foot">
        <button onClick={props.onClose}>Cancel</button>
        <button
          className="primary"
          disabled={chosen.length === 0 || amount === 0}
          onClick={give}>
          {amount < 0 ? "Take away" : "Give"}
        </button>
      </footer>
    </Dialog>
  );
}

function RewardForm(props: {
  reward?: Reward;
  people: Person[];
  onClose: () => void;
}) {
  const { reward } = props;
  const [title, setTitle] = useState(reward?.title || "");
  const [description, setDescription] = useState(reward?.description || "");
  const [emoji, setEmoji] = useState(reward?.emoji || "⭐");
  const [cost, setCost] = useState(reward?.cost || 10);
  const [renews, setRenews] = useState(reward ? reward.renews : true);
  const [chosen, setChosen] = useState<string[]>(
    reward ? [reward.personId] : [],
  );
  const [problem, setProblem] = useState("");

  const save = async () => {
    if (!title.trim()) return setProblem("Give the reward a name.");
    if (chosen.length === 0) return setProblem("Pick who can earn it.");
    const fields = {
      title: title.trim(),
      description: description.trim(),
      emoji,
      cost,
      renews,
    };
    await rewardsDoc.update((all) =>
      reward ?
        all.map((r) =>
          r.id === reward.id ?
            {
              ...r,
              ...fields,
              personId: chosen[0],
              // A redeemed reward that now renews can be earned again.
              redeemedAt: renews ? undefined : r.redeemedAt,
            }
          : r,
        )
      : [
          ...all,
          ...chosen.map((personId) => ({ id: newId(), personId, ...fields })),
        ],
    );
    props.onClose();
  };

  const remove = async () => {
    await rewardsDoc.update((all) => all.filter((r) => r.id !== reward!.id));
    props.onClose();
  };

  return (
    <Dialog title={reward ? "Edit reward" : "New reward"} onClose={props.onClose}>
      <Field label="Name">
        <input value={title} onChange={(e) => setTitle(e.target.value)} />
      </Field>
      <Field label="Description (optional)">
        <input
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />
      </Field>
      <EmojiPicker options={REWARD_EMOJI} value={emoji} onChange={setEmoji} />
      <Group label="Stars it costs">
        <Stepper value={cost} min={1} max={500} onChange={setCost} />
      </Group>
      <PeoplePicker
        one={Boolean(reward)}
        people={props.people}
        chosen={chosen}
        onChange={setChosen}
      />
      <Toggle
        label="Can be earned again after it's redeemed"
        on={renews}
        onChange={setRenews}
      />
      {problem && <p className="notice">{problem}</p>}
      <footer className="dialog-foot">
        {reward && (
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
