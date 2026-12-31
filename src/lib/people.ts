import { newId, Person, StarEntry } from "./store";

export const COLORS = [
  "#6f9df0",
  "#ec86b0",
  "#6cc48f",
  "#f2b84b",
  "#a98bea",
  "#4fc3c9",
  "#f0826a",
  "#b7c46a",
];

export const FACES = [
  "😀", "😎", "🦊", "🐻", "🐼", "🐸", "🦁", "🐯",
  "🐵", "🦄", "🐙", "🐢", "🦖", "🐝", "🚀", "⚽",
  "🎨", "🎸", "🌈", "🌻", "👩", "👨", "👧", "👦",
];

/** "G: Soccer" belongs to the person whose prefix is "G:". */
export function hasPrefix(person: Person, title: string): boolean {
  const prefix = person.prefix.trim().toLowerCase();
  return prefix !== "" && title.trim().toLowerCase().startsWith(prefix);
}

export function personOfTitle(
  people: Person[],
  title: string,
): Person | undefined {
  return people.find((person) => hasPrefix(person, title));
}

export function withoutPrefix(person: Person | undefined, title: string) {
  if (!person || !hasPrefix(person, title)) return title;
  return title.trim().slice(person.prefix.trim().length).trim() || title;
}

export function withPrefix(person: Person | undefined, title: string) {
  return person && person.prefix.trim() && !hasPrefix(person, title) ?
      `${person.prefix.trim()} ${title}`
    : title;
}

/** The start of a title for a new person: "G:" unless someone else has it. */
export function freePrefix(people: Person[], name: string): string {
  const prefix = name.trim() ? `${name.trim()[0].toUpperCase()}:` : "";
  return people.some((person) => person.prefix === prefix) ? "" : prefix;
}

export function newPerson(
  people: Person[],
  name: string,
  clickupIds: number[],
): Person {
  return {
    id: newId(),
    name,
    emoji: FACES[people.length % FACES.length],
    color: COLORS[people.length % COLORS.length],
    clickupIds,
    prefix: freePrefix(people, name),
    hidden: false,
  };
}

export function starTotal(stars: StarEntry[], personId: string): number {
  return stars
    .filter((entry) => entry.personId === personId)
    .reduce((total, entry) => total + entry.amount, 0);
}
