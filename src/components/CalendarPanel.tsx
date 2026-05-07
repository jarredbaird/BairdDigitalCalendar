import React, { useEffect, useState } from "react";
import { fetchEvents } from "../services/calendar";

export default function CalendarPanel() {
  const [events, setEvents] = useState<
    Array<{ id: string; title: string; start: string }>
  >([]);

  useEffect(() => {
    fetchEvents().then(setEvents);
  }, []);

  return (
    <div className="panel calendar">
      <h2>Today / Upcoming</h2>
      <ul>
        {events.map((e) => (
          <li key={e.id}>
            <strong>{e.title}</strong>
            <div className="time">{new Date(e.start).toLocaleString()}</div>
          </li>
        ))}
      </ul>
    </div>
  );
}
