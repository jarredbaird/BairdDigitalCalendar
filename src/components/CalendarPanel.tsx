import React, { useEffect, useState } from "react";
import { fetchEvents } from "../services/calendar";

interface CalEvent {
  id: string;
  title: string;
  start: string;
}

export default function CalendarPanel() {
  const [events, setEvents] = useState<CalEvent[]>([]);
  const [currentDate, setCurrentDate] = useState(new Date());
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    fetchEvents()
      .then(setEvents)
      .finally(() => setLoading(false));
  }, []);

  const daysInMonth = (date: Date) =>
    new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate();
  const firstDayOfMonth = (date: Date) =>
    new Date(date.getFullYear(), date.getMonth(), 1).getDay();

  const days = [];
  const totalCells = firstDayOfMonth(currentDate) + daysInMonth(currentDate);
  const weeksToShow = Math.ceil(totalCells / 7);

  // Empty cells before month starts
  for (let i = 0; i < firstDayOfMonth(currentDate); i++) {
    days.push(null);
  }

  // Days of the month
  for (let i = 1; i <= daysInMonth(currentDate); i++) {
    days.push(i);
  }

  const getEventsForDay = (day: number) => {
    return events.filter((e) => {
      const eventDate = new Date(e.start);
      return (
        eventDate.getDate() === day &&
        eventDate.getMonth() === currentDate.getMonth() &&
        eventDate.getFullYear() === currentDate.getFullYear()
      );
    });
  };

  const monthName = currentDate.toLocaleDateString("en-US", {
    month: "long",
    year: "numeric",
  });

  return (
    <div className="panel calendar-full">
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          marginBottom: 16,
        }}>
        <h2 style={{ margin: 0 }}>{monthName}</h2>
        <div style={{ display: "flex", gap: 8 }}>
          <button
            onClick={() =>
              setCurrentDate(
                new Date(currentDate.getFullYear(), currentDate.getMonth() - 1),
              )
            }
            style={{ padding: "4px 8px" }}>
            ← Prev
          </button>
          <button
            onClick={() => setCurrentDate(new Date())}
            style={{ padding: "4px 8px" }}>
            Today
          </button>
          <button
            onClick={() =>
              setCurrentDate(
                new Date(currentDate.getFullYear(), currentDate.getMonth() + 1),
              )
            }
            style={{ padding: "4px 8px" }}>
            Next →
          </button>
        </div>
      </div>

      {loading && <p>Loading events...</p>}

      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(7, 1fr)",
          gap: 1,
          backgroundColor: "rgba(255, 255, 255, 0.35)",
        }}>
        {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => (
          <div
            key={d}
            style={{
              padding: 8,
              backgroundColor: "rgba(0, 0, 0, 0.62)",
              color: "white",
              textAlign: "center",
              fontWeight: "bold",
              fontSize: 12,
            }}>
            {d}
          </div>
        ))}

        {days.map((day, idx) => {
          const dayEvents = day ? getEventsForDay(day) : [];
          const isToday =
            day &&
            day === new Date().getDate() &&
            currentDate.getMonth() === new Date().getMonth() &&
            currentDate.getFullYear() === new Date().getFullYear();

          return (
            <div
              key={idx}
              style={{
                minHeight: 80,
                padding: 4,
                backgroundColor:
                  isToday ? "rgba(232, 245, 233, 0.78)"
                  : day ? "rgba(255, 255, 255, 0.62)"
                  : "rgba(245, 245, 245, 0.35)",
                borderRight: "1px solid rgba(255, 255, 255, 0.35)",
                borderBottom: "1px solid rgba(255, 255, 255, 0.35)",
                fontSize: 12,
              }}>
              {day && (
                <>
                  <div
                    style={{
                      fontWeight: "bold",
                      marginBottom: 4,
                      color: isToday ? "green" : "black",
                    }}>
                    {day}
                  </div>
                  <div style={{ fontSize: 10 }}>
                    {dayEvents.map((e) => (
                      <div
                        key={e.id}
                        style={{
                          backgroundColor: "rgba(187, 222, 251, 0.75)",
                          padding: 2,
                          marginBottom: 2,
                          borderRadius: 2,
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          whiteSpace: "nowrap",
                        }}
                        title={e.title}>
                        {e.title}
                      </div>
                    ))}
                  </div>
                </>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
