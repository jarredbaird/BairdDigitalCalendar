import { Fragment, useEffect, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import { api, problemText } from "../lib/api";
import { listPlacesIn, listTeams, Place } from "../lib/clickup";
import {
  findFamilyCalendar,
  GoogleAccount,
  GoogleCalendar,
  listAccounts,
  listCalendars,
} from "../lib/google";
import { FACES, newPerson } from "../lib/people";
import {
  peopleDoc,
  Person,
  rewardsDoc,
  Settings,
  settingsDoc,
  shownCalendars,
  starsDoc,
  useDoc,
} from "../lib/store";
import { findWeatherPlaces, WeatherPlace } from "../lib/weather";
import {
  ColorPicker,
  ConfirmButton,
  Dialog,
  EmojiPicker,
  Face,
  Field,
  Group,
  Stepper,
  Toggle,
} from "../ui";

type SignIns = { accounts: GoogleAccount[]; clickup: boolean };

export default function SettingsPage() {
  const settings = useDoc(settingsDoc);
  const people = useDoc(peopleDoc);
  const [signIns, setSignIns] = useState<SignIns | null>(null);
  const [dialog, setDialog] = useState<
    "calendars" | "family" | "tasks" | "weather" | null
  >(null);
  const [person, setPerson] = useState<Person | "new" | null>(null);

  const loadSignIns = () =>
    api<SignIns>("/api/config").then(setSignIns, () => setSignIns(null));
  useEffect(() => {
    loadSignIns();
  }, []);

  const change = (fields: Partial<Settings>) =>
    settingsDoc.update((all) => ({ ...all, ...fields }));

  return (
    <div className="page">
      <header className="page-head">
        <h1>Settings</h1>
      </header>
      <div className="page-body settings">
        <section className="glass column">
          <h2>Accounts</h2>
          {signIns?.accounts.map((account) => (
            <GoogleSignIn
              key={account.id}
              account={account}
              onRemoved={loadSignIns}
            />
          ))}
          <SignIn
            name={signIns?.accounts.length ? "Another Google account" : "Google"}
            path="/auth/google"
          />
          <SignIn
            name="ClickUp"
            path="/auth/clickup"
            signedIn={signIns?.clickup}
          />
          <Setting
            label="Calendars to show"
            value={
              shownCalendars(settings)
                .map((calendar) => calendar.name)
                .join(", ") || "None"
            }
            onChange={() => setDialog("calendars")}
          />
          <Setting
            label="New events go to"
            value={settings.calendarName || "Not chosen"}
            onChange={() => setDialog("family")}
          />
          <Setting
            label="Tasks from"
            value={settings.taskSource?.name || "Not chosen"}
            onChange={() => setDialog("tasks")}
          />
        </section>

        <section className="glass column">
          <h2>Family</h2>
          {people.map((p) => (
            <button
              className={`setting ${p.hidden ? "faded" : ""}`}
              key={p.id}
              onClick={() => setPerson(p)}>
              <span>
                <Face person={p} /> {p.name}
              </span>
              <span>{p.prefix}</span>
            </button>
          ))}
          <button onClick={() => setPerson("new")}>Add a person</button>
          <p className="hint">
            People with ClickUp tasks are added by themselves. Titles that start
            with someone's letters, like "G: Soccer", are theirs too.
          </p>
        </section>

        <section className="glass column">
          <h2>Display</h2>
          <Setting
            label="Weather for"
            value={settings.place?.name || "Choose your town"}
            onChange={() => setDialog("weather")}
          />
          <Group label="Days in the calendar's Schedule view">
            <Stepper
              value={settings.scheduleDays}
              min={1}
              max={7}
              onChange={(scheduleDays) => change({ scheduleDays })}
            />
          </Group>
          <Group label="Stars for a task that doesn't say">
            <Stepper
              value={settings.defaultStars}
              min={0}
              max={20}
              onChange={(defaultStars) => change({ defaultStars })}
            />
          </Group>
          <Toggle
            label="Show tasks nobody is assigned to"
            on={settings.showUnassigned}
            onChange={(showUnassigned) => change({ showUnassigned })}
          />
        </section>
      </div>

      {dialog === "calendars" && (
        <PickCalendars
          title="Which calendars show?"
          onClose={() => setDialog(null)}
          row={(calendar) => (
            <Toggle
              key={calendar.id}
              label={calendar.name}
              on={shownCalendars(settings).some((c) => c.id === calendar.id)}
              onChange={(on) =>
                settingsDoc.update((all) => {
                  const others = shownCalendars(all).filter(
                    (c) => c.id !== calendar.id,
                  );
                  return { ...all, calendars: on ? [...others, calendar] : others };
                })
              }
            />
          )}
        />
      )}
      {dialog === "family" && (
        <PickCalendars
          title="Where do new events go?"
          onClose={() => setDialog(null)}
          row={(calendar) =>
            calendar.canEdit && (
              <button
                key={calendar.id}
                className={calendar.id === settings.calendarId ? "on" : ""}
                onClick={() => {
                  settingsDoc.update((all) => chooseCalendar(all, calendar));
                  setDialog(null);
                }}>
                {calendar.name}
              </button>
            )
          }
        />
      )}
      {dialog === "tasks" && (
        <PickTasks
          onClose={() => setDialog(null)}
          onPick={(taskSource) => {
            change({ taskSource });
            setDialog(null);
          }}
        />
      )}
      {dialog === "weather" && (
        <PickTown
          onClose={() => setDialog(null)}
          onPick={(place) => {
            change({ place });
            setDialog(null);
          }}
        />
      )}
      {person && (
        <PersonForm
          person={person === "new" ? undefined : person}
          people={people}
          onClose={() => setPerson(null)}
        />
      )}
    </div>
  );
}

/** New events go to this calendar, so it shows too. */
function chooseCalendar(settings: Settings, calendar: GoogleCalendar): Settings {
  const shown = settings.calendars;
  return {
    ...settings,
    calendarId: calendar.id,
    calendarName: calendar.name,
    calendarAccount: calendar.account,
    calendars:
      shown && !shown.some((c) => c.id === calendar.id) ?
        [...shown, calendar]
      : shown,
  };
}

/** Picks the family calendar once, the first time Google is signed in. */
export async function chooseFamilyCalendar() {
  await settingsDoc.load();
  if (!settingsDoc.loaded || settingsDoc.value.calendarId) return;
  const accounts = (await listAccounts()).filter((account) => account.signedIn);
  if (accounts.length === 0) throw new Error("not signed in yet");
  for (const account of accounts) {
    const calendar = findFamilyCalendar(await listCalendars(account.id));
    if (!calendar) continue;
    await settingsDoc.update((all) =>
      all.calendarId ? all : chooseCalendar(all, calendar),
    );
    return;
  }
}

const onCalendar = navigator.userAgent.includes("BairdCalendar");

function SignIn(props: { name: string; path: string; signedIn?: boolean }) {
  return (
    <div className="setting">
      <span>{props.name}</span>
      {onCalendar ?
        <span>
          {props.signedIn ?
            "Signed in"
          : "Sign in from your Mac: calendar.sh signin"}
        </span>
      : <a className="button" href={props.path}>
          {props.signedIn ? "Signed in. Sign in again" : "Sign in"}
        </a>
      }
    </div>
  );
}

function GoogleSignIn(props: { account: GoogleAccount; onRemoved: () => void }) {
  const { id, email, signedIn } = props.account;
  const [problem, setProblem] = useState("");
  const remove = async () => {
    try {
      await api("/api/google/account", { method: "DELETE", account: id });
      // Calendars that only this account could read would show an error.
      await settingsDoc.update((all) => ({
        ...all,
        calendars: shownCalendars(all).filter((c) => c.account !== id),
        ...(all.calendarAccount === id && { calendarId: "", calendarName: "" }),
      }));
      props.onRemoved();
    } catch (err) {
      setProblem(problemText(err, "Google"));
    }
  };
  return (
    <div className="setting">
      <span>
        Google{email && `: ${email}`}
        {!signedIn && <small> (signed out, sign in again below)</small>}
        {problem && <small> {problem}</small>}
      </span>
      <ConfirmButton
        label="Remove"
        confirm="Remove it and its photos"
        onConfirm={remove}
      />
    </div>
  );
}

function Setting(props: { label: string; value: string; onChange: () => void }) {
  return (
    <button className="setting" onClick={props.onChange}>
      <span>{props.label}</span>
      <span>{props.value} ›</span>
    </button>
  );
}

/** The calendars of every signed-in Google account, each once. */
function PickCalendars(props: {
  title: string;
  row: (calendar: GoogleCalendar) => ReactNode;
  onClose: () => void;
}) {
  const [groups, setGroups] = useState<
    { email: string; calendars: GoogleCalendar[] }[] | null
  >(null);
  const [problem, setProblem] = useState("");
  useEffect(() => {
    const load = async () => {
      const accounts = (await listAccounts()).filter((a) => a.signedIn);
      if (accounts.length === 0) setProblem("Sign in to Google first.");
      const lists = await Promise.all(
        accounts.map((account) =>
          listCalendars(account.id).catch((err) => {
            setProblem(problemText(err, account.email || "Google"));
            return [];
          }),
        ),
      );
      // Two people can share a calendar. It goes with the first of them.
      const seen = new Set<string>();
      setGroups(
        accounts.map((account, n) => ({
          email: account.email,
          calendars: lists[n].filter((calendar) => {
            const isNew = !seen.has(calendar.id);
            seen.add(calendar.id);
            return isNew;
          }),
        })),
      );
    };
    load().catch((err) => setProblem(problemText(err, "Google")));
  }, []);
  return (
    <Dialog title={props.title} onClose={props.onClose}>
      {problem && <p className="notice">{problem}</p>}
      {!groups && !problem && <p>Loading…</p>}
      <div className="pick-list">
        {(groups || []).map(({ email, calendars }) => (
          <Fragment key={email}>
            {groups!.length > 1 && <h2>{email}</h2>}
            {calendars.map(props.row)}
          </Fragment>
        ))}
      </div>
    </Dialog>
  );
}

function PickTown(props: {
  onPick: (place: WeatherPlace) => void;
  onClose: () => void;
}) {
  const [name, setName] = useState("");
  const [towns, setTowns] = useState<WeatherPlace[] | null>(null);
  const [problem, setProblem] = useState("");
  const find = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setProblem("");
    setTowns(null);
    try {
      setTowns(await findWeatherPlaces(name.trim()));
    } catch {
      setProblem("Can't reach the weather service right now.");
    }
  };
  return (
    <Dialog title="Weather for which town?" onClose={props.onClose}>
      <form className="row" onSubmit={find}>
        <input
          className="search"
          placeholder="Town or ZIP code"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <button className="primary">Find</button>
      </form>
      {problem && <p className="notice">{problem}</p>}
      <div className="pick-list">
        {(towns || []).map((town) => (
          <button
            key={`${town.latitude},${town.longitude}`}
            onClick={() => props.onPick(town)}>
            {town.name}
          </button>
        ))}
        {towns && towns.length === 0 && (
          <p className="empty-day">No town by that name</p>
        )}
      </div>
    </Dialog>
  );
}

const PLACE_ICONS = { team: "🏢", space: "🗂️", folder: "📁", list: "☰", view: "👁" };

/** Walks down ClickUp from workspace to list or view. */
function PickTasks(props: {
  onPick: (source: NonNullable<Settings["taskSource"]>) => void;
  onClose: () => void;
}) {
  const [trail, setTrail] = useState<Place[]>([]);
  const [places, setPlaces] = useState<Place[] | null>(null);
  const [search, setSearch] = useState("");
  const [problem, setProblem] = useState("");
  const here = trail[trail.length - 1];

  useEffect(() => {
    let current = true;
    setPlaces(null);
    setSearch("");
    setProblem("");
    (here ? listPlacesIn(here) : listTeams()).then(
      (found) => {
        if (!current) return;
        // Most people have one workspace, so skip straight into it.
        if (!here && found.length === 1) setTrail(found);
        else setPlaces(found);
      },
      (err) => current && setProblem(problemText(err, "ClickUp")),
    );
    return () => {
      current = false;
    };
  }, [here]);

  const pick = (place: Place) => {
    if (place.kind === "list" || place.kind === "view") {
      const name = here?.kind === "list" ? `${here.name}: ${place.name}` : place.name;
      props.onPick({ kind: place.kind, id: place.id, name });
    } else {
      setTrail([...trail, place]);
    }
  };
  const found = (places || []).filter((place) =>
    place.name.toLowerCase().includes(search.trim().toLowerCase()),
  );

  return (
    <Dialog title={here ? here.name : "Tasks from ClickUp"} onClose={props.onClose}>
      <div className="row">
        {trail.length > 1 && (
          <button onClick={() => setTrail(trail.slice(0, -1))}>‹ Back</button>
        )}
        <input
          className="search"
          placeholder="Search here"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>
      {problem && <p className="notice">{problem}</p>}
      {!places && !problem && <p>Loading…</p>}
      <div className="pick-list">
        {found.map((place) => (
          <div className="pick-row" key={`${place.kind}-${place.id}`}>
            <button onClick={() => pick(place)}>
              {PLACE_ICONS[place.kind]} {place.name}
            </button>
            {place.kind === "list" && (
              <button onClick={() => setTrail([...trail, place])}>Views ›</button>
            )}
          </div>
        ))}
        {places && found.length === 0 && (
          <p className="empty-day">Nothing here</p>
        )}
      </div>
    </Dialog>
  );
}

function PersonForm(props: {
  person?: Person;
  people: Person[];
  onClose: () => void;
}) {
  const [draft, setDraft] = useState<Person>(
    props.person || newPerson(props.people, "", []),
  );
  const [problem, setProblem] = useState("");
  const set = (fields: Partial<Person>) => setDraft({ ...draft, ...fields });

  const save = async () => {
    const name = draft.name.trim();
    if (!name) return setProblem("Give them a name.");
    const saved = { ...draft, name, prefix: draft.prefix.trim() };
    const taken = props.people.find(
      (p) =>
        p.id !== saved.id &&
        saved.prefix !== "" &&
        p.prefix.toLowerCase() === saved.prefix.toLowerCase(),
    );
    if (taken) return setProblem(`${taken.name} already uses ${saved.prefix}`);
    await peopleDoc.update((all) =>
      props.person ?
        all.map((p) => (p.id === saved.id ? saved : p))
      : [...all, saved],
    );
    props.onClose();
  };
  const remove = async () => {
    await rewardsDoc.update((all) =>
      all.filter((reward) => reward.personId !== draft.id),
    );
    await starsDoc.update((all) =>
      all.filter((entry) => entry.personId !== draft.id),
    );
    await peopleDoc.update((all) => all.filter((p) => p.id !== draft.id));
    props.onClose();
  };

  return (
    <Dialog
      title={props.person ? props.person.name : "New person"}
      onClose={props.onClose}>
      <div className="fields">
        <Field label="Name">
          <input
            value={draft.name}
            onChange={(e) => {
              const name = e.target.value;
              const others = props.people.filter((p) => p.id !== draft.id);
              set(
                props.person ? { name } : (
                  { name, prefix: newPerson(others, name, []).prefix }
                ),
              );
            }}
          />
        </Field>
        <Field label="Their titles start with">
          <input
            value={draft.prefix}
            onChange={(e) => set({ prefix: e.target.value })}
          />
        </Field>
      </div>
      <EmojiPicker
        options={FACES}
        value={draft.emoji}
        onChange={(emoji) => set({ emoji })}
      />
      <ColorPicker value={draft.color} onChange={(color) => set({ color })} />
      <Toggle
        label="Show on the Tasks and Stars pages"
        on={!draft.hidden}
        onChange={(on) => set({ hidden: !on })}
      />
      {problem && <p className="notice">{problem}</p>}
      <footer className="dialog-foot">
        {props.person && props.person.clickupIds.length === 0 && (
          <ConfirmButton
            label="Remove"
            confirm="Remove them and their stars"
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
