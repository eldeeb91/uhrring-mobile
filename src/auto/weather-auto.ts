// The automatic weather push of one clock: the rules of the loop that used to live in the Weather screen, without any UI.
import type { WeatherValues } from "../clock/protocol";
import type { SessionState } from "../clock/session";
import type { Watch } from "../clock/watch";
import { FetchJson, Place, RETRY_AFTER_FAILURE_MS, fetchWeather, jsonFetcher, locate, weatherDue } from "../weather";
import type { AutoEvent, AutoStatus } from "./prefs-bus";

/** What the automatic loops need of a clock; a ClockSession fits. */
export interface ClockPort {
  getState(): SessionState;
  use<T>(work: (watch: Watch) => Promise<T>): Promise<T>;
}

export interface WeatherPrefs {
  city: string; // empty: the city stored on the clock
  auto: boolean; // push by itself while the app is open
}

export const DEFAULT_WEATHER_PREFS: WeatherPrefs = { city: "", auto: true };

export function normaliseWeatherPrefs(raw: unknown): WeatherPrefs {
  const data = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  return { city: typeof data.city === "string" ? data.city.trim() : "", auto: typeof data.auto === "boolean" ? data.auto : true };
}

export interface WeatherDeps {
  fetchJson: FetchJson;
  now: () => number;
  places: Map<string, Place>; // a city is looked up once
}

let shared: WeatherDeps | null = null;

/** The real network, one cache of places for all clocks. */
export const defaultWeatherDeps = (): WeatherDeps => (shared ??= { fetchJson: jsonFetcher(), now: Date.now, places: new Map() });

/** The city stored on the clock itself. */
export const clockCity = (state: SessionState): string => String(state.settings?.weather_city ?? "").trim();

export async function placeOf(name: string, deps: WeatherDeps): Promise<Place> {
  const key = name.trim().toLowerCase();
  let place = deps.places.get(key);
  if (!place) {
    place = await locate(name, deps.fetchJson);
    deps.places.set(key, place);
  }
  return place;
}

/** Fetches the weather of `city` and pushes it to the clock. */
export async function pushWeather(port: ClockPort, city: string, deps: WeatherDeps): Promise<{ place: Place; values: WeatherValues }> {
  const place = await placeOf(city, deps);
  const values = await fetchWeather(null, deps.fetchJson, place);
  await port.use((w) => w.pushWeather(values));
  return { place, values };
}

export class WeatherPusher {
  private prefs: WeatherPrefs | null = null;
  private pushedAt: number | null = null; // on this connection
  private retryAt = 0;
  private lastCity: string | null = null;
  private inFlight = false;

  constructor(
    private port: ClockPort,
    private deps: WeatherDeps = defaultWeatherDeps(),
    private onStatus: (status: AutoStatus) => void = () => undefined,
  ) {}

  setPrefs(prefs: WeatherPrefs): void {
    this.prefs = prefs;
  }

  /** The screen pushed or cleared by hand. */
  handle(event: AutoEvent): void {
    if (event.type === "pushed") {
      this.pushedAt = this.deps.now();
      this.retryAt = 0;
    } else if (event.type === "cleared") {
      this.pushedAt = null;
      this.retryAt = this.deps.now() + RETRY_AFTER_FAILURE_MS; // do not push it straight back
    }
  }

  /** Pushes when it is due: right after connecting, every 30 minutes, and soon again when the clock has lost the weather. */
  async tick(): Promise<void> {
    const state = this.port.getState();
    const city = this.prefs?.city || clockCity(state);
    if (!this.prefs?.auto || state.phase !== "connected" || !city) {
      this.pushedAt = null; // a new connection or city: push at once
      this.retryAt = 0;
      this.lastCity = null;
      return;
    }
    if (this.lastCity !== null && city !== this.lastCity) {
      this.pushedAt = null; // another city: push at once
      this.retryAt = 0;
    }
    this.lastCity = city;
    const now = this.deps.now();
    if (this.inFlight || !weatherDue({ now, pushedAt: this.pushedAt, retryAt: this.retryAt, statusWeather: state.status?.weather })) return;
    this.inFlight = true;
    try {
      const { place, values } = await pushWeather(this.port, city, this.deps);
      this.pushedAt = this.deps.now();
      this.onStatus({ at: this.pushedAt, ok: true, message: `${place.name}: ${values.temp ?? "-"} degrees` });
    } catch (e) {
      this.retryAt = this.deps.now() + RETRY_AFTER_FAILURE_MS;
      this.onStatus({ at: this.deps.now(), ok: false, message: e instanceof Error ? e.message : String(e) });
    } finally {
      this.inFlight = false;
    }
  }
}
