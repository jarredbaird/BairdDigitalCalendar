import { useEffect, useState } from "react";
import { api } from "./api";
import type { GoogleCalendar } from "./google";
import type { WeatherPlace } from "./weather";

/**
 * Things made on the calendar (people, stars, recipes…), kept by the server as
 * one JSON document for each kind. Every screen that uses a document sees a
 * change at once.
 */
class Doc<T> {
  value: T;
  loaded = false;
  problem = "";
  private listeners = new Set<() => void>();
  private queue: Promise<unknown> = Promise.resolve();

  constructor(
    private name: string,
    private empty: T,
  ) {
    this.value = empty;
  }

  listen(listener: () => void): () => void {
    this.listeners.add(listener);
    if (!this.loaded) this.load();
    return () => this.listeners.delete(listener);
  }

  load(): Promise<unknown> {
    return this.inTurn(async () => {
      if (!this.loaded) this.set(await this.read());
    });
  }

  /** Changes the newest saved copy, so another open page's change isn't lost. */
  update(change: (value: T) => T): Promise<unknown> {
    return this.inTurn(async () => {
      const next = change(await this.read());
      await api(`/api/store/${this.name}`, { method: "PUT", body: next });
      this.set(next);
    });
  }

  private async read(): Promise<T> {
    const saved = await api<T | null>(`/api/store/${this.name}`);
    if (saved === null || Array.isArray(this.empty)) return saved || this.empty;
    return { ...this.empty, ...saved };
  }

  private inTurn(work: () => Promise<void>): Promise<unknown> {
    const run = this.queue.then(work).then(
      () => this.report(""),
      () => this.report("That couldn't be saved or loaded. Try again."),
    );
    this.queue = run;
    return run;
  }

  private set(value: T) {
    this.value = value;
    this.loaded = true;
    this.listeners.forEach((listener) => listener());
  }

  private report(problem: string) {
    if (problem === this.problem) return;
    this.problem = problem;
    this.listeners.forEach((listener) => listener());
  }
}

export function useDoc<T>(doc: Doc<T>): T {
  const [, redraw] = useState(0);
  useEffect(() => doc.listen(() => redraw((n) => n + 1)), [doc]);
  return doc.value;
}

export type Person = {
  id: string;
  name: string;
  emoji: string;
  color: string;
  /** ClickUp members whose tasks go in this person's column. */
  clickupIds: number[];
  /** Start of a title that marks it as theirs, like "G:". */
  prefix: string;
  /** Left out of the Tasks and Stars pages. */
  hidden: boolean;
};

export type Settings = {
  /** The family calendar, which new events go to. */
  calendarId: string;
  calendarName: string;
  /** The Google account it's read with. */
  calendarAccount: string;
  /** The calendars that show, or null for the family calendar alone. */
  calendars: GoogleCalendar[] | null;
  taskSource: { kind: "list" | "view"; id: string; name: string } | null;
  scheduleDays: number;
  /** Stars for a task that doesn't say how many it's worth. */
  defaultStars: number;
  showUnassigned: boolean;
  /** The town to show the weather for. */
  place: WeatherPlace | null;
};

export type StarEntry = {
  id: string;
  /** Empty for a finished task that nobody was given. */
  personId: string;
  amount: number;
  reason: string;
  at: string;
  taskId?: string;
  rewardId?: string;
  /** What the task looked like before it was completed, to undo it. */
  undo?: { status: string };
};

export type Reward = {
  id: string;
  title: string;
  description: string;
  emoji: string;
  cost: number;
  personId: string;
  /** Can be redeemed again after it's been redeemed. */
  renews: boolean;
  redeemedAt?: string;
};

export type Recipe = {
  id: string;
  name: string;
  category: string;
  description: string;
  /** One ingredient on each line. */
  ingredients: string;
};

export type MealCategory = {
  id: string;
  name: string;
  color: string;
  hidden: boolean;
};

export type PlannedMeal = {
  id: string;
  recipeId: string;
  category: string;
  /** The first day, as YYYY-MM-DD. */
  date: string;
  /** Days between repeats, or 0 for a meal planned once. */
  everyDays: number;
  /** The last day it can fall on, or "" for no end. */
  until: string;
  /** Days taken out of a repeating meal. */
  skip: string[];
};

export type Meals = {
  categories: MealCategory[];
  plan: PlannedMeal[];
  /** Shopping list lines ticked off, by the Sunday their week starts on. */
  bought: { week: string; lines: string[] };
};

export type Countdown = {
  id: string;
  title: string;
  emoji: string;
  /** The day, as YYYY-MM-DD. The year doesn't matter when it's yearly. */
  date: string;
  /** Comes round every year, like a birthday. */
  yearly: boolean;
};

export const peopleDoc = new Doc<Person[]>("people", []);
export const settingsDoc = new Doc<Settings>("settings", {
  calendarId: "",
  calendarName: "",
  calendarAccount: "1",
  calendars: null,
  taskSource: null,
  scheduleDays: 4,
  defaultStars: 1,
  showUnassigned: true,
  place: null,
});
export const starsDoc = new Doc<StarEntry[]>("stars", []);
export const rewardsDoc = new Doc<Reward[]>("rewards", []);
/** Stars for a ClickUp task, by task id, where someone changed them here. */
export const taskStarsDoc = new Doc<Record<string, number>>("taskstars", {});
export const recipesDoc = new Doc<Recipe[]>("recipes", []);
export const mealsDoc = new Doc<Meals>("meals", {
  categories: [
    { id: "breakfast", name: "Breakfast", color: "#f2b84b", hidden: false },
    { id: "lunch", name: "Lunch", color: "#6cc48f", hidden: false },
    { id: "dinner", name: "Dinner", color: "#6f9df0", hidden: false },
    { id: "dessert", name: "Dessert", color: "#ec86b0", hidden: false },
  ],
  plan: [],
  bought: { week: "", lines: [] },
});
export const countdownsDoc = new Doc<Countdown[]>("countdowns", []);

const docs = [
  peopleDoc,
  settingsDoc,
  starsDoc,
  rewardsDoc,
  taskStarsDoc,
  recipesDoc,
  mealsDoc,
  countdownsDoc,
] as Doc<any>[];

export function familyCalendar(settings: Settings): GoogleCalendar {
  return {
    account: settings.calendarAccount,
    id: settings.calendarId,
    name: settings.calendarName,
    color: "",
    canEdit: true,
  };
}

export function shownCalendars(settings: Settings): GoogleCalendar[] {
  if (settings.calendars) return settings.calendars;
  return settings.calendarId ? [familyCalendar(settings)] : [];
}

/** The message to show when something couldn't be saved, or "". */
export function useSaveProblem(): string {
  const [problem, setProblem] = useState("");
  useEffect(() => {
    const check = () =>
      setProblem(docs.map((doc) => doc.problem).find(Boolean) || "");
    const stops = docs.map((doc) => doc.listen(check));
    return () => stops.forEach((stop) => stop());
  }, []);
  return problem;
}

export function newId(): string {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}
