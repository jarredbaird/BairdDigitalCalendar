import { useEffect, useState } from "react";
import { api } from "../lib/api";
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
import { peopleDoc, settingsDoc, useDoc } from "../lib/store";

type WeatherDay = {
  label: string;
  code: number;
  tempMax: number;
  tempMin: number;
  sunrise: string;
};

type Weather = {
  currentTemp: number;
  windSpeed: number;
  code: number;
  days: WeatherDay[];
};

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

async function fetchWeather(latitude: number, longitude: number) {
  const r = await fetch(
    `https://api.open-meteo.com/v1/forecast?latitude=${latitude}&longitude=${longitude}` +
      "&current=temperature_2m,weather_code,wind_speed_10m" +
      "&daily=weather_code,temperature_2m_max,temperature_2m_min,sunrise" +
      "&temperature_unit=fahrenheit&wind_speed_unit=mph" +
      "&forecast_days=4&timezone=auto",
  );
  if (!r.ok) throw new Error("weather unavailable");
  const { current, daily } = await r.json();
  const days: WeatherDay[] = daily.time.map((date: string, idx: number) => ({
    // Without a time, the date is read as UTC and lands a day early here.
    label:
      idx === 0 ? "Today" : (
        dayLabel(new Date(`${date}T00:00`), { weekday: "short" })
      ),
    code: daily.weather_code[idx],
    tempMax: Math.round(daily.temperature_2m_max[idx]),
    tempMin: Math.round(daily.temperature_2m_min[idx]),
    sunrise: timeLabel(new Date(daily.sunrise[idx])),
  }));
  return {
    currentTemp: Math.round(current.temperature_2m),
    windSpeed: Math.round(current.wind_speed_10m),
    code: current.weather_code,
    days,
  };
}

/** A wall calendar has no location of its own, so .env can hold it. */
async function findLocation(): Promise<{ latitude: number; longitude: number }> {
  const { latitude, longitude } = await api("/api/config");
  if (Number.isFinite(latitude) && Number.isFinite(longitude)) {
    return { latitude, longitude };
  }
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error("no location"));
    navigator.geolocation.getCurrentPosition(
      (position) => resolve(position.coords),
      reject,
      { timeout: 8000 },
    );
  });
}

function useWeather(): Weather | null {
  const [weather, setWeather] = useState<Weather | null>(null);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    let current = true;
    const load = async () => {
      let wait = 30 * 60 * 1000;
      try {
        const { latitude, longitude } = await findLocation();
        const found = await fetchWeather(latitude, longitude);
        if (current) setWeather(found);
      } catch {
        // Keep the last weather shown. The network may not be up yet.
        wait = 60 * 1000;
      }
      if (current) timer = setTimeout(load, wait);
    };
    load();
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, []);
  return weather;
}

function Clock() {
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
    </section>
  );
}

export default function HomePage() {
  const settings = useDoc(settingsDoc);
  const people = useDoc(peopleDoc);
  const now = useNow(30 * 1000);
  const weather = useWeather();
  const today = startOfDay(now);
  const { events, problem } = useEvents(settings, today, HOME_DAYS);

  return (
    <main className="dashboard">
      <Clock />

      <section className="weekly-grid">
        {!settings.calendarId && (
          <article className="day-column glass">
            <h2>Family calendar</h2>
            <p className="empty-day">
              Sign in to Google in Settings to see it here.
            </p>
          </article>
        )}
        {settings.calendarId &&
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
                          style={{ borderColor: person?.color }}>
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
        {!weather && <p className="empty-day">Waiting for the weather</p>}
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
