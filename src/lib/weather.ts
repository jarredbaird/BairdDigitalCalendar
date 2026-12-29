import { useEffect, useState } from "react";
import { api } from "./api";
import { dayLabel, timeLabel } from "./dates";

/** A town to show the weather for. */
export type WeatherPlace = { name: string; latitude: number; longitude: number };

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

async function getJson(url: string) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`the weather service answered ${r.status}`);
  return r.json();
}

/** Looks up towns by name or postal code. */
export async function findWeatherPlaces(name: string): Promise<WeatherPlace[]> {
  const { results } = await getJson(
    "https://geocoding-api.open-meteo.com/v1/search" +
      `?name=${encodeURIComponent(name)}&count=8&language=en&format=json`,
  );
  return (results || []).map((found: any) => ({
    name: [found.name, found.admin1, found.country_code]
      .filter(Boolean)
      .join(", "),
    latitude: found.latitude,
    longitude: found.longitude,
  }));
}

async function fetchWeather(
  latitude: number,
  longitude: number,
): Promise<Weather> {
  const { current, daily } = await getJson(
    `https://api.open-meteo.com/v1/forecast?latitude=${latitude}&longitude=${longitude}` +
      "&current=temperature_2m,weather_code,wind_speed_10m" +
      "&daily=weather_code,temperature_2m_max,temperature_2m_min,sunrise" +
      "&temperature_unit=fahrenheit&wind_speed_unit=mph" +
      "&forecast_days=4&timezone=auto",
  );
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

type Location = { latitude: number; longitude: number };

/** The town chosen in Settings, or the place in .env, or where a browser is. */
async function findLocation(place: WeatherPlace | null): Promise<Location | null> {
  if (place) return place;
  const { latitude, longitude } = await api("/api/config");
  if (Number.isFinite(latitude) && Number.isFinite(longitude)) {
    return { latitude, longitude };
  }
  // A wall calendar can't tell where it is, and may never answer.
  const onCalendar = navigator.userAgent.includes("BairdCalendar");
  if (onCalendar || !navigator.geolocation) return null;
  return new Promise((resolve) => {
    navigator.geolocation.getCurrentPosition(
      (position) => resolve(position.coords),
      () => resolve(null),
      { timeout: 8000 },
    );
  });
}

/** The weather, refreshed every half hour, or why there is none yet. */
export function useWeather(place: WeatherPlace | null) {
  const [weather, setWeather] = useState<Weather | null>(null);
  const [problem, setProblem] = useState("");
  const { latitude, longitude } = place || {};
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    let current = true;
    const load = async () => {
      let wait = 30 * 60 * 1000;
      let found: Weather | null = null;
      let why = "";
      try {
        const location = await findLocation(place);
        if (location) {
          found = await fetchWeather(location.latitude, location.longitude);
        } else {
          why = "Choose your town in Settings to see the weather.";
        }
      } catch {
        // The network may not be up yet.
        why = "Can't reach the weather service. Trying again every minute.";
      }
      if (!current) return;
      // Without an answer, keep the last weather shown.
      if (found) setWeather(found);
      else wait = 60 * 1000;
      setProblem(why);
      timer = setTimeout(load, wait);
    };
    load();
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [latitude, longitude]);
  return { weather, problem };
}
