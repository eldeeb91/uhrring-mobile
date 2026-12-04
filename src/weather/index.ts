// Weather for the clock, fetched here (Open-Meteo, no key) and pushed to it. A port of uhrring/pcweather.py and the timing of
// the weather push in uhrring/service.py.
import { WEATHER_KEYS, WeatherValues } from "../clock/protocol";

export const GEOCODE_URL = "https://geocoding-api.open-meteo.com/v1/search?name=%s&count=1&format=json";
export const FORECAST_URL =
  "https://api.open-meteo.com/v1/forecast?latitude=%s&longitude=%s" +
  "&current=temperature_2m,weather_code" +
  "&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max" +
  "&timezone=auto&forecast_days=2";

export const PUSH_EVERY_MS = 30 * 60_000; // weather_minutes of the desktop app, 30 by default
export const RETRY_AFTER_FAILURE_MS = 5 * 60_000; // WEATHER_RETRY_S
export const EMPTY_RETRY_MS = 60_000; // the clock lost its pushed weather (restart): push again soon
export const EXPIRES_ON_CLOCK_H = 3; // the clock drops pushed weather after this long

/** The weather could not be looked up; the message is fit to show. */
export class WeatherError extends Error {}

/** The weather service answered, and knows no such place (a typo), as opposed to not being reachable. */
export class UnknownPlace extends WeatherError {}

export type FetchFn = typeof fetch;
export type FetchJson = (url: string) => Promise<unknown>;

export interface Place {
  latitude: number;
  longitude: number;
  name: string; // "Graz, Styria, Austria"
}

/** A JSON reader on the global fetch (or an injected one). */
export function jsonFetcher(fetchFn: FetchFn = (...args) => fetch(...args), timeoutMs = 10_000): FetchJson {
  return async (url) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetchFn(url, { signal: controller.signal, headers: { Accept: "application/json" } });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return JSON.parse(await response.text());
    } catch (e) {
      const why = controller.signal.aborted ? "timed out" : e instanceof Error ? e.message : String(e);
      throw new WeatherError(`could not reach the weather service (${why})`);
    } finally {
      clearTimeout(timer);
    }
  };
}

const fill = (template: string, ...values: (string | number)[]): string => values.reduce<string>((text, v) => text.replace("%s", String(v)), template);

/** The latitude, longitude and display name of a city. */
export async function locate(city: string, fetchJson: FetchJson = jsonFetcher()): Promise<Place> {
  const name = city.trim();
  if (!name) throw new WeatherError("enter a city first");
  const reply = (await fetchJson(fill(GEOCODE_URL, encodeURIComponent(name)))) as { results?: Record<string, any>[] } | null;
  const first = reply && !Array.isArray(reply) ? reply.results?.[0] : undefined;
  if (!first) throw new UnknownPlace(`no place called ${JSON.stringify(name)} was found`);
  if (typeof first.latitude !== "number" || typeof first.longitude !== "number") throw new WeatherError("the weather service sent something unexpected");
  const place = ["name", "admin1", "country"].map((k) => first[k]).filter(Boolean).map(String).join(", ");
  return { latitude: first.latitude, longitude: first.longitude, name: place || name };
}

/** Python's round(): halves go to the even number, so the clock gets the same values from both apps. */
export function roundHalfEven(value: number): number {
  const floor = Math.floor(value);
  if (value - floor === 0.5) return floor % 2 === 0 ? floor : floor + 1;
  return Math.round(value);
}

// A missing number stays null, as in the Python app (the clock reads null as "not known").
const whole = (value: number | null | undefined): number => (value === null || value === undefined ? (null as unknown as number) : roundHalfEven(value) || 0);

/** The numbers the clock needs, the same way the clock's own weather.py reads them. */
export function parseForecast(data: any): WeatherValues {
  try {
    const { current, daily } = data;
    const values: WeatherValues = {
      temp: whole(current.temperature_2m),
      code: current.weather_code,
      hi: whole(daily.temperature_2m_max[0]),
      lo: whole(daily.temperature_2m_min[0]),
      rain: whole(daily.precipitation_probability_max[0]),
      tcode: daily.weather_code[1],
      thi: whole(daily.temperature_2m_max[1]),
      tlo: whole(daily.temperature_2m_min[1]),
    };
    if (values.code === undefined || values.tcode === undefined) throw new Error("no code");
    return values;
  } catch {
    throw new WeatherError("the weather service sent something unexpected");
  }
}

/** The values for Watch.pushWeather, for a city name or a latitude and longitude. */
export async function fetchWeather(city: string | null, fetchJson: FetchJson = jsonFetcher(), coordinates?: { latitude: number; longitude: number }): Promise<WeatherValues> {
  const { latitude, longitude } = coordinates ?? (await locate(city ?? "", fetchJson));
  const values = parseForecast(await fetchJson(fill(FORECAST_URL, latitude, longitude)));
  return Object.fromEntries(WEATHER_KEYS.map((k) => [k, values[k]])) as WeatherValues;
}

export interface DueInput {
  now: number; // ms
  pushedAt: number | null; // when this app last pushed on this connection (null: not yet)
  retryAt?: number; // do not try before this (after a failure)
  intervalMs?: number;
  statusWeather: unknown; // the "weather" member of the clock's status
}

/** Whether to push now: right after connecting, every interval, and again soon when the clock shows no weather (it lost it). */
export function weatherDue({ now, pushedAt, retryAt = 0, intervalMs = PUSH_EVERY_MS, statusWeather }: DueInput): boolean {
  if (now < retryAt) return false;
  if (pushedAt === null) return true;
  const elapsed = now - pushedAt;
  return elapsed >= intervalMs || ((statusWeather === null || statusWeather === undefined) && elapsed >= EMPTY_RETRY_MS);
}

const WMO: [number[], string][] = [
  [[0], "Clear sky"], [[1], "Mostly clear"], [[2], "Partly cloudy"], [[3], "Overcast"], [[45, 48], "Fog"],
  [[51, 53, 55], "Drizzle"], [[56, 57], "Freezing drizzle"], [[61], "Light rain"], [[63], "Rain"], [[65], "Heavy rain"],
  [[66, 67], "Freezing rain"], [[71], "Light snow"], [[73], "Snow"], [[75], "Heavy snow"], [[77], "Snow grains"],
  [[80, 81], "Rain showers"], [[82], "Violent rain showers"], [[85, 86], "Snow showers"], [[95], "Thunderstorm"], [[96, 99], "Thunderstorm with hail"],
];

/** A WMO weather code in words. */
export const shown = (value: number | null | undefined, unit = ""): string => (value === null || value === undefined || Number.isNaN(value) ? "-" : `${value}${unit}`);

export const describeCode = (code: number | null | undefined): string =>
  code === null || code === undefined ? "-" : WMO.find(([codes]) => codes.includes(code))?.[1] ?? `Weather code ${code}`;

export const describeWeather = (v: WeatherValues): string[] => [
  `Now: ${shown(v.temp, "°")}, ${describeCode(v.code)}`,
  `Today: ${shown(v.lo, "°")} to ${shown(v.hi, "°")}, rain ${shown(v.rain, "%")}`,
  `Tomorrow: ${shown(v.tlo, "°")} to ${shown(v.thi, "°")}, ${describeCode(v.tcode)}`,
];
