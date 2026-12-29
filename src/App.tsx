import React, { useEffect, useState } from "react";
import {
  createPickerSession,
  fetchPhotos,
  getPickerSession,
} from "./services/photos";

type CalendarEvent = {
  id: string;
  title: string;
  start: string;
};

type GoogleCalendar = {
  id: string;
  summary: string;
  primary?: boolean;
  accessRole?: string;
};

type WeatherDay = {
  label: string;
  code: number;
  tempMax: number;
  tempMin: number;
  sunrise: string;
};

type WeatherSnapshot = {
  currentTemp: number;
  windSpeed: number;
  code: number;
  days: WeatherDay[];
};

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

function isPlaceholder(photos: string[]): boolean {
  return photos.every((url) => url.includes("picsum.photos"));
}

function sameList(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((item, idx) => item === b[idx]);
}

function toTimeLabel(dateInput: string): string {
  if (!dateInput.includes("T")) return "All day";
  const d = new Date(dateInput);
  return d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

function formatSunrise(dateString: string): string {
  const d = new Date(dateString);
  if (Number.isNaN(d.getTime())) return "--";
  return d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

export default function App() {
  const [backgroundPhotos, setBackgroundPhotos] = useState<string[]>([]);
  const [currentPhotoIdx, setCurrentPhotoIdx] = useState(0);
  const [previousPhotoIdx, setPreviousPhotoIdx] = useState<number | null>(null);
  const [pickerSessionId, setPickerSessionId] = useState<string | null>(null);
  const [pickerPending, setPickerPending] = useState(false);
  const [pickerMessage, setPickerMessage] = useState<string>("");
  const [now, setNow] = useState(new Date());
  const [calendarList, setCalendarList] = useState<GoogleCalendar[]>([]);
  const [selectedCalendarIds, setSelectedCalendarIds] = useState<string[]>([]);
  const [eventsByCalendar, setEventsByCalendar] = useState<
    Record<string, CalendarEvent[]>
  >({});
  const [calendarPickerOpen, setCalendarPickerOpen] = useState(false);
  const [calendarPickerPending, setCalendarPickerPending] = useState(false);
  const [calendarPickerMessage, setCalendarPickerMessage] =
    useState<string>("");
  const [calendarProblem, setCalendarProblem] = useState("");
  const [weather, setWeather] = useState<WeatherSnapshot | null>(null);
  const [showPanels, setShowPanels] = useState(true);
  const inactivityTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(
    null,
  );

  const parsedInterval = Number(import.meta.env.VITE_SLIDESHOW_INTERVAL_MS);
  const ROTATE_MS =
    Number.isFinite(parsedInterval) && parsedInterval >= 5_000 ?
      parsedInterval
    : 60_000;

  useEffect(() => {
    const savedSessionId = localStorage.getItem("googlePickerSessionId");
    if (savedSessionId) setPickerSessionId(savedSessionId);

    // Try loading photos from the most recent picker session. Look again now and
    // then, since the wall calendar's photos are chosen from a computer.
    const loadPhotos = async () => {
      const photos = await fetchPhotos(
        localStorage.getItem("googlePickerSessionId") || undefined,
      );
      setBackgroundPhotos((prev) =>
        prev.length > 0 && (isPlaceholder(photos) || sameList(prev, photos)) ?
          prev
        : photos,
      );
    };
    loadPhotos();
    const refresh = setInterval(loadPhotos, 5 * 60 * 1000);
    return () => clearInterval(refresh);
  }, []);

  useEffect(() => {
    const tick = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(tick);
  }, []);

  const resetInactivityTimer = () => {
    if (inactivityTimerRef.current) {
      clearTimeout(inactivityTimerRef.current);
    }
    setShowPanels(true);
    inactivityTimerRef.current = setTimeout(() => {
      setShowPanels(false);
    }, 5000);
  };

  useEffect(() => {
    resetInactivityTimer();
    const handleActivity = () => resetInactivityTimer();

    window.addEventListener("mousemove", handleActivity);
    window.addEventListener("mousedown", handleActivity);
    window.addEventListener("keydown", handleActivity);
    window.addEventListener("touchstart", handleActivity);

    return () => {
      window.removeEventListener("mousemove", handleActivity);
      window.removeEventListener("mousedown", handleActivity);
      window.removeEventListener("keydown", handleActivity);
      window.removeEventListener("touchstart", handleActivity);
      if (inactivityTimerRef.current) {
        clearTimeout(inactivityTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    const savedRaw = localStorage.getItem("selectedGoogleCalendarIds");
    if (!savedRaw) return;
    try {
      const saved = JSON.parse(savedRaw) as string[];
      if (Array.isArray(saved)) {
        setSelectedCalendarIds(saved.slice(0, 4));
      }
    } catch {
      // Ignore malformed localStorage value.
    }
  }, []);

  useEffect(() => {
    if (selectedCalendarIds.length === 0) {
      setEventsByCalendar({});
      return;
    }

    localStorage.setItem(
      "selectedGoogleCalendarIds",
      JSON.stringify(selectedCalendarIds),
    );

    // After a restart only the ids are known, so ask for the names once.
    let named = calendarList.length > 0;
    const loadCalendarNames = async () => {
      if (named) return;
      const r = await fetch("/api/google/calendars");
      if (!r.ok) return;
      setCalendarList(await r.json());
      named = true;
    };

    const loadCalendarEvents = async () => {
      try {
        const pairs = await Promise.all(
          selectedCalendarIds.map(async (calendarId) => {
            const r = await fetch(
              `/api/google/calendar/${encodeURIComponent(calendarId)}/events?maxResults=5`,
            );
            if (r.status === 401) throw new Error("signed out");
            if (!r.ok) throw new Error("calendar events unavailable");
            const data = await r.json();
            return [calendarId, Array.isArray(data) ? data : []] as const;
          }),
        );
        const nextState: Record<string, CalendarEvent[]> = {};
        for (const [calendarId, items] of pairs) {
          nextState[calendarId] = items;
        }
        setEventsByCalendar(nextState);
        setCalendarProblem("");
        await loadCalendarNames();
      } catch (err: any) {
        // Keep the last events shown, and say why they may be old.
        setCalendarProblem(
          err?.message === "signed out" ?
            "Sign in to Google to see new events."
          : "Can't reach Google Calendar. Trying again.",
        );
      }
    };

    loadCalendarEvents();
    const refresh = setInterval(loadCalendarEvents, 60_000);
    return () => clearInterval(refresh);
  }, [selectedCalendarIds]);

  useEffect(() => {
    let latest: { latitude: number; longitude: number } | null = null;
    let retry: ReturnType<typeof setTimeout> | undefined;

    const loadWeather = async () => {
      if (!latest) return;
      try {
        const url =
          `https://api.open-meteo.com/v1/forecast?latitude=${latest.latitude}&longitude=${latest.longitude}` +
          "&current=temperature_2m,weather_code,wind_speed_10m" +
          "&daily=weather_code,temperature_2m_max,temperature_2m_min,sunrise" +
          "&temperature_unit=fahrenheit&wind_speed_unit=mph" +
          "&forecast_days=4&timezone=auto";

        const r = await fetch(url);
        if (!r.ok) throw new Error("weather unavailable");
        const data = await r.json();

        const dailyDates: string[] = data?.daily?.time || [];
        const dailyCodes: number[] = data?.daily?.weather_code || [];
        const dailyMax: number[] = data?.daily?.temperature_2m_max || [];
        const dailyMin: number[] = data?.daily?.temperature_2m_min || [];
        const dailySunrise: string[] = data?.daily?.sunrise || [];

        const days = dailyDates.map((dateStr, idx) => {
          // Without a time, the date is read as UTC and lands a day early here.
          const d = new Date(`${dateStr}T00:00`);
          return {
            label:
              idx === 0 ? "Today" : (
                d.toLocaleDateString([], { weekday: "short" })
              ),
            code: dailyCodes[idx] ?? 2,
            tempMax: Math.round(dailyMax[idx] ?? 0),
            tempMin: Math.round(dailyMin[idx] ?? 0),
            sunrise: formatSunrise(dailySunrise[idx] || ""),
          };
        });

        setWeather({
          currentTemp: Math.round(data.current.temperature_2m),
          windSpeed: Math.round(data.current.wind_speed_10m),
          code: data.current.weather_code,
          days,
        });
      } catch {
        // Keep the last weather shown. The network may not be up yet.
        clearTimeout(retry);
        retry = setTimeout(loadWeather, 60 * 1000);
      }
    };

    const refresh = setInterval(loadWeather, 30 * 60 * 1000);

    const findLocation = async () => {
      // A wall calendar has no location of its own, so it can be set in .env.
      try {
        const r = await fetch("/api/config");
        const { latitude, longitude } = await r.json();
        if (Number.isFinite(latitude) && Number.isFinite(longitude)) {
          latest = { latitude, longitude };
          loadWeather();
          return;
        }
      } catch {
        // Ask the browser instead.
      }
      if (navigator.geolocation) {
        navigator.geolocation.getCurrentPosition(
          (position) => {
            latest = position.coords;
            loadWeather();
          },
          () => {},
          { enableHighAccuracy: false, timeout: 8000 },
        );
      }
    };
    findLocation();

    return () => {
      clearInterval(refresh);
      clearTimeout(retry);
    };
  }, []);

  // Rotate photos at configurable intervals (default 60 seconds).
  useEffect(() => {
    if (backgroundPhotos.length < 2) return;
    const interval = setInterval(() => {
      setCurrentPhotoIdx((prev) => {
        setPreviousPhotoIdx(prev);
        return (prev + 1) % backgroundPhotos.length;
      });
    }, ROTATE_MS);
    return () => clearInterval(interval);
  }, [backgroundPhotos, ROTATE_MS]);

  const open = (path: string) => (window.location.href = path);

  const startPhotoPicker = async () => {
    try {
      setPickerMessage("");
      setPickerPending(true);
      const session = await createPickerSession();
      const sessionId = session.id;
      setPickerSessionId(sessionId);
      localStorage.setItem("googlePickerSessionId", sessionId);
      setPickerMessage(
        "Picker opened. Select photos, then click Done in Google Photos.",
      );

      const pickerUrl =
        session.pickerUri.endsWith("/autoclose") ?
          session.pickerUri
        : `${session.pickerUri}/autoclose`;
      window.open(pickerUrl, "_blank", "noopener,noreferrer");

      const startedAt = Date.now();
      const timeoutMs = 3 * 60 * 1000;
      const poll = async () => {
        if (Date.now() - startedAt > timeoutMs) {
          setPickerMessage(
            "Timed out waiting for photo selection. Click Choose Photos and try again.",
          );
          setPickerPending(false);
          return;
        }
        try {
          const status = await getPickerSession(sessionId);
          if (status.mediaItemsSet) {
            const photos = await fetchPhotos(sessionId);
            setBackgroundPhotos(photos);
            setCurrentPhotoIdx(0);
            setPreviousPhotoIdx(null);
            setPickerPending(false);
            setPickerMessage("Photos updated successfully.");
            return;
          }
        } catch (err) {
          setPickerMessage(
            "Waiting for Google Photos selection to complete...",
          );
        }
        setTimeout(poll, 2500);
      };

      setTimeout(poll, 1500);
    } catch (err: any) {
      setPickerMessage(
        err?.message ||
          "Could not start photo picker. Sign in with Google and try again.",
      );
      setPickerPending(false);
    }
  };

  const currentPhoto =
    backgroundPhotos[currentPhotoIdx] || backgroundPhotos[0] || "";
  const previousPhoto =
    previousPhotoIdx !== null ? backgroundPhotos[previousPhotoIdx] || "" : "";
  const isUsingPlaceholders =
    backgroundPhotos.length > 0 && isPlaceholder(backgroundPhotos);

  const selectedCalendars = selectedCalendarIds
    .map((id) => calendarList.find((c) => c.id === id) || { id, summary: id })
    .slice(0, 4);

  const toggleCalendarSelection = (calendarId: string) => {
    setSelectedCalendarIds((prev) => {
      if (prev.includes(calendarId)) {
        return prev.filter((id) => id !== calendarId);
      }
      if (prev.length >= 4) return prev;
      return [...prev, calendarId];
    });
  };

  const startCalendarPicker = async () => {
    try {
      setCalendarPickerMessage("");
      setCalendarPickerPending(true);
      setCalendarPickerOpen(true);

      const priorityNames = [
        "Family",
        "jarredbaird@gmail.com",
        "Homeschooling",
      ];
      const r = await fetch("/api/google/calendars");
      if (!r.ok) {
        let detail = "Could not load calendars.";
        try {
          const json = await r.json();
          detail = json?.error || json?.message || detail;
        } catch {
          // Ignore JSON parse errors.
        }
        if (r.status === 401) {
          throw new Error(
            "Not authorized on the server yet. Click Google Sign-In, complete auth, then click Choose Calendars again.",
          );
        }
        if (r.status === 404) {
          throw new Error(
            "Calendar API route not found on the backend. Restart the server and try again.",
          );
        }
        throw new Error(`Could not load calendars (${r.status}): ${detail}`);
      }

      const data = await r.json();
      const incoming: GoogleCalendar[] = Array.isArray(data) ? data : [];
      const sorted = [...incoming].sort((a, b) => {
        const aPriority = priorityNames.findIndex((name) =>
          a.summary.toLowerCase().includes(name.toLowerCase()),
        );
        const bPriority = priorityNames.findIndex((name) =>
          b.summary.toLowerCase().includes(name.toLowerCase()),
        );
        const scoreA = aPriority === -1 ? 999 : aPriority;
        const scoreB = bPriority === -1 ? 999 : bPriority;
        if (scoreA !== scoreB) return scoreA - scoreB;
        if (a.primary && !b.primary) return -1;
        if (!a.primary && b.primary) return 1;
        return a.summary.localeCompare(b.summary);
      });

      setCalendarList(sorted);

      setSelectedCalendarIds((prev) => {
        const validPrev = prev.filter((id) =>
          sorted.some((cal) => cal.id === id),
        );
        if (validPrev.length > 0) return validPrev.slice(0, 4);
        return sorted.slice(0, 4).map((cal) => cal.id);
      });

      setCalendarPickerMessage("Choose up to 4 calendars to display.");
    } catch (err: any) {
      setCalendarPickerMessage(
        err?.message || "Unable to load calendars right now.",
      );
    } finally {
      setCalendarPickerPending(false);
    }
  };

  const twoDigits = (n: number) => String(n).padStart(2, "0");
  const timeMain = `${twoDigits(now.getHours())}:${twoDigits(now.getMinutes())}`;
  const seconds = twoDigits(now.getSeconds());
  const weekday = now.toLocaleDateString([], { weekday: "long" });
  const monthDay = now.toLocaleDateString([], {
    month: "long",
    day: "numeric",
  });

  return (
    <div className={`app ${!showPanels ? "panels-hidden" : ""}`}>
      {currentPhoto && (
        <div
          className="bg-layer bg-current"
          style={{ backgroundImage: `url("${currentPhoto}")` }}
        />
      )}
      {previousPhoto && previousPhotoIdx !== null && (
        <div
          key={`${previousPhotoIdx}-${currentPhotoIdx}`}
          className="bg-layer bg-previous"
          style={{ backgroundImage: `url("${previousPhoto}")` }}
        />
      )}
      <div className="app-overlay">
        <div className="utility-controls">
          <button onClick={() => open("/auth/google")}>Google Sign-In</button>
          <button onClick={startPhotoPicker}>
            {pickerPending ? "Waiting..." : "Choose Photos"}
          </button>
          <button onClick={startCalendarPicker}>
            {calendarPickerPending ?
              "Loading Calendars..."
            : "Choose Calendars"}
          </button>
        </div>

        {calendarPickerOpen && (
          <section className="calendar-picker glass">
            <div className="calendar-picker-header">
              <div className="calendar-picker-title">
                Visible Calendars (up to 4)
              </div>
              <button
                className="calendar-picker-close"
                onClick={() => setCalendarPickerOpen(false)}>
                Done
              </button>
            </div>
            {calendarPickerMessage && (
              <div className="calendar-picker-message">
                {calendarPickerMessage}
              </div>
            )}
            <div className="calendar-picker-list">
              {calendarList.map((calendar) => {
                const checked = selectedCalendarIds.includes(calendar.id);
                const disableUnchecked =
                  !checked && selectedCalendarIds.length >= 4;
                return (
                  <label
                    key={calendar.id}
                    className={`calendar-option ${disableUnchecked ? "disabled" : ""}`}>
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={disableUnchecked}
                      onChange={() => toggleCalendarSelection(calendar.id)}
                    />
                    <span>{calendar.summary}</span>
                  </label>
                );
              })}
            </div>
          </section>
        )}

        <main className="dashboard">
          <section className="clock-block glass">
            <div className="clock-time">
              <span>{timeMain}</span>
              <small>{seconds}</small>
            </div>
            <div className="clock-day">
              <div className="clock-date">{weekday}</div>
              <div className="clock-subdate">{monthDay}</div>
            </div>
            <div className="photo-source-inline">
              {isUsingPlaceholders ?
                "Using placeholder photos"
              : "Using your Google Photos"}
            </div>
          </section>

          <section className="weekly-grid">
            {selectedCalendars.map((calendar) => {
              const events = eventsByCalendar[calendar.id] || [];
              return (
                <article className="day-column glass" key={calendar.id}>
                  <h2>{calendar.summary}</h2>
                  {events.length === 0 && (
                    <p className="empty-day">No upcoming events</p>
                  )}
                  <ul>
                    {events.slice(0, 5).map((event) => (
                      <li key={`${calendar.id}-${event.id}`}>
                        <span className="event-time">
                          {toTimeLabel(event.start)}
                        </span>
                        <span className="event-title">{event.title}</span>
                      </li>
                    ))}
                  </ul>
                </article>
              );
            })}
            {selectedCalendars.length === 0 && (
              <article className="day-column glass">
                <h2>Select a Calendar</h2>
                <p className="empty-day">
                  Use the picker above to choose calendars to display.
                </p>
              </article>
            )}
          </section>

          <section className="weather-strip glass">
            {weather ?
              <>
                <div className="weather-current">
                  <div className="weather-temp">
                    <span>{weatherIcon(weather.code)}</span> {weather.currentTemp}°
                  </div>
                  <div className="weather-stats">
                    <div className="weather-stat">Wind {weather.windSpeed} mph</div>
                    <div className="weather-stat">
                      Sunrise {weather.days[0]?.sunrise || "--"}
                    </div>
                  </div>
                </div>

                <div className="weather-days">
                  {weather.days.map((d, idx) => (
                    <div className="weather-day" key={`${d.label}-${idx}`}>
                      <div className="weather-label">{d.label}</div>
                      <div className="weather-icon">{weatherIcon(d.code)}</div>
                      <div className="weather-range">
                        <span>{d.tempMax}°</span> {d.tempMin}°
                      </div>
                    </div>
                  ))}
                </div>
              </>
            : <p className="empty-day">Waiting for the weather</p>}
          </section>
        </main>

        {calendarProblem && (
          <p className="picker-message picker-message-dashboard">
            {calendarProblem}
          </p>
        )}

        {pickerMessage && (
          <p className="picker-message picker-message-dashboard">
            {pickerMessage}
          </p>
        )}
      </div>
    </div>
  );
}
