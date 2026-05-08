export async function fetchEvents() {
  try {
    const r = await fetch("/api/google/calendar");
    if (!r.ok) throw new Error("not authed");
    return r.json();
  } catch (err) {
    const now = new Date();
    const inOneHour = new Date(now.getTime() + 60 * 60 * 1000);
    const inTwoHours = new Date(now.getTime() + 2 * 60 * 60 * 1000);
    return [
      { id: "1", title: "Standup", start: now.toISOString() },
      { id: "2", title: "Planning", start: inOneHour.toISOString() },
      { id: "3", title: "1:1", start: inTwoHours.toISOString() },
    ];
  }
}
