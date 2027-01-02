import type { ReactNode } from "react";
import NextCountdown from "../NextCountdown";
import {
  addDays,
  dayLabel,
  nearDayLabel,
  startOfDay,
  timeLabel,
  two,
} from "../lib/dates";
import { eventsOnDay } from "../lib/google";
import { useEvents, useNow } from "../lib/hooks";
import { personOfTitle, withoutPrefix } from "../lib/people";
import { peopleDoc, settingsDoc, shownCalendars, useDoc } from "../lib/store";
import { useWeather } from "../lib/weather";

const HOME_DAYS = 4;

function weatherIcon(code: number): string {
  if (code === 0) return "☀️";
  if (code <= 2) return "🌤️";
  if (code <= 48) return "☁️";
  if (code <= 67) return "🌧️";
  if (code <= 77) return "❄️";
  if (code <= 82) return "🌦️";
  if (code <= 99) return "⛈️";
  return "☁️";
}

function Clock(props: { children?: ReactNode }) {
  const now = useNow(1000);
  return (
    <section className="clock-block glass">
      <div className="clock-time">
        <span>{`${two(now.getHours())}:${two(now.getMinutes())}`}</span>
        <small>{two(now.getSeconds())}</small>
      </div>
      <div className="clock-day">
        <div className="clock-date">{dayLabel(now, { weekday: "long" })}</div>
        <div className="clock-subdate">
          {dayLabel(now, { month: "long", day: "numeric" })}
        </div>
      </div>
      {props.children}
    </section>
  );
}

export default function HomePage() {
  const settings = useDoc(settingsDoc);
  const people = useDoc(peopleDoc);
  const now = useNow(30 * 1000);
  const { weather, problem: noWeather } = useWeather(settings.place);
  const today = startOfDay(now);
  const shown = shownCalendars(settings).length;
  const { events, problem } = useEvents(settings, today, HOME_DAYS);

  return (
    <main className="dashboard">
      <Clock>
        <NextCountdown />
      </Clock>

      <section className="weekly-grid">
        {shown === 0 && (
          <article className="day-column glass">
            <h2>Calendar</h2>
            <p className="empty-day">
              Sign in to Google and choose calendars in Settings to see them here.
            </p>
          </article>
        )}
        {shown > 0 &&
          Array.from({ length: HOME_DAYS }, (_, n) => addDays(today, n)).map(
            (day) => {
              const found = eventsOnDay(events, day).filter(
                (event) => event.allDay || event.end >= now,
              );
              return (
                <article className="day-column glass" key={day.getTime()}>
                  <h2>{nearDayLabel(day, now)}</h2>
                  {found.length === 0 && (
                    <p className="empty-day">Nothing planned</p>
                  )}
                  <ul>
                    {found.map((event) => {
                      const person = personOfTitle(people, event.title);
                      return (
                        <li
                          key={event.id}
                          style={{
                            borderColor: person?.color || event.calendar.color,
                          }}>
                          <span className="event-time">
                            {event.allDay ? "All day" : timeLabel(event.start)}
                          </span>
                          <span className="event-title">
                            {person && `${person.emoji} `}
                            {withoutPrefix(person, event.title)}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                </article>
              );
            },
          )}
      </section>

      <section className="weather-strip glass">
        {!weather && (
          <p className="empty-day">{noWeather || "Waiting for the weather"}</p>
        )}
        {weather && (
          <>
            <div className="weather-current">
              <div className="weather-temp">
                <span>{weatherIcon(weather.code)}</span> {weather.currentTemp}°
              </div>
              <div className="weather-stats">
                <div className="weather-stat">Wind {weather.windSpeed} mph</div>
                <div className="weather-stat">
                  Sunrise {weather.days[0]?.sunrise}
                </div>
              </div>
            </div>
            <div className="weather-days">
              {weather.days.map((day) => (
                <div className="weather-day" key={day.label}>
                  <div className="weather-label">{day.label}</div>
                  <div className="weather-icon">{weatherIcon(day.code)}</div>
                  <div className="weather-range">
                    <span>{day.tempMax}°</span> {day.tempMin}°
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </section>

      {problem && <p className="notice">{problem}</p>}
    </main>
  );
}
