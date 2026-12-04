import { beforeEach, describe, expect, it, vi } from "vitest";

const store = new Map<string, string>();
vi.mock("expo-secure-store", () => ({
  getItemAsync: async (k: string) => store.get(k) ?? null,
  setItemAsync: async (k: string, v: string) => void store.set(k, v),
  deleteItemAsync: async (k: string) => void store.delete(k),
}));

import { BoardPusher, PUSH_EVERY_MS, normaliseBoardPrefs, BoardPrefs } from "../src/auto/board-auto";
import { subscribe } from "../src/auto/prefs-bus";
import { ClockPort, WeatherPrefs, WeatherPusher, normaliseWeatherPrefs } from "../src/auto/weather-auto";
import type { SessionState } from "../src/clock/session";
import { loadBoardPrefs, loadWeatherPrefs, migrateGlobalPrefs, removeClockPrefs, saveBoardPrefs, saveWeatherPrefs } from "../src/storage";
import type { Timetable } from "../src/trains";

const MIN = 60_000;

/** A clock for the automatic loops: a mutable session state and a watch that records what it is told. */
function fakeClock(state: Partial<SessionState> = {}) {
  const calls: string[] = [];
  const s = { phase: "connected", info: null, status: { weather: { temp: 1 } }, settings: {}, error: null, refused: false, ...state } as SessionState;
  const watch = {
    pushWeather: async () => void calls.push("weather"),
    clearWeather: async () => void calls.push("clear-weather"),
    pushBoard: async (rows: unknown[], station: string) => void calls.push(`board:${rows.length}:${station}`),
    clearBoard: async () => void calls.push("clear-board"),
  };
  const port: ClockPort = { getState: () => s, use: async (work) => work(watch as never) };
  return { port, state: s, calls };
}

const GEOCODE = { results: [{ name: "Graz", latitude: 47.07, longitude: 15.45, country: "Austria", admin1: "Styria" }] };
const FORECAST = {
  current: { temperature_2m: 2.5, weather_code: 3 },
  daily: { weather_code: [61, 71], temperature_2m_max: [4.6, 1.5], temperature_2m_min: [-0.4, -3.6], precipitation_probability_max: [80, 20] },
};

function weatherSetup(state?: Partial<SessionState>, prefs: Partial<WeatherPrefs> = { city: "Graz" }) {
  const clock = fakeClock(state);
  const cities: string[] = [];
  const t = { now: 1_000_000 };
  let failing = false;
  const statuses: { ok: boolean; message: string }[] = [];
  const pusher = new WeatherPusher(
    clock.port,
    {
      now: () => t.now,
      places: new Map(),
      fetchJson: async (url) => {
        if (failing) throw new Error("could not reach the weather service (down)");
        if (url.includes("geocoding")) return cities.push(url), GEOCODE;
        return FORECAST;
      },
    },
    (s) => statuses.push(s),
  );
  pusher.setPrefs({ ...normaliseWeatherPrefs({}), ...prefs });
  return { ...clock, t, pusher, cities, statuses, fail: (v: boolean) => (failing = v) };
}

describe("the automatic weather push of a clock", () => {
  it("pushes right after connecting, then every 30 minutes, and soon again when the clock has lost the weather", async () => {
    const w = weatherSetup();
    await w.pusher.tick();
    await w.pusher.tick();
    expect(w.calls).toEqual(["weather"]);
    expect(w.cities).toHaveLength(1);

    w.t.now += 29 * MIN;
    await w.pusher.tick();
    expect(w.calls).toHaveLength(1);
    w.t.now += 1 * MIN;
    await w.pusher.tick();
    expect(w.calls).toHaveLength(2);

    w.state.status = { weather: null }; // the clock restarted and forgot it
    w.t.now += 30_000;
    await w.pusher.tick();
    expect(w.calls).toHaveLength(2);
    w.t.now += 30_000;
    await w.pusher.tick();
    expect(w.calls).toHaveLength(3);
  });

  it("uses the clock's own city until one is saved, and does nothing when switched off or not connected", async () => {
    const own = weatherSetup({ settings: { weather_city: "Graz" } }, { city: "" });
    await own.pusher.tick();
    expect(own.calls).toEqual(["weather"]);

    const off = weatherSetup(undefined, { city: "Graz", auto: false });
    await off.pusher.tick();
    const nocity = weatherSetup(undefined, { city: "" });
    await nocity.pusher.tick();
    const gone = weatherSetup({ phase: "error" });
    await gone.pusher.tick();
    expect([off.calls, nocity.calls, gone.calls]).toEqual([[], [], []]);
  });

  it("waits 5 minutes after a failure, and pushes again on a new connection", async () => {
    const w = weatherSetup();
    w.fail(true);
    await w.pusher.tick();
    expect(w.statuses.at(-1)).toMatchObject({ ok: false, message: expect.stringContaining("down") });
    w.fail(false);
    w.t.now += 4 * MIN;
    await w.pusher.tick();
    expect(w.calls).toEqual([]);
    w.t.now += 1 * MIN;
    await w.pusher.tick();
    expect(w.calls).toEqual(["weather"]);
    expect(w.statuses.at(-1)).toMatchObject({ ok: true });

    w.state.phase = "error"; // the connection was lost
    await w.pusher.tick();
    w.state.phase = "connected";
    await w.pusher.tick();
    expect(w.calls).toEqual(["weather", "weather"]);
  });

  it("does not push straight back what the screen has just cleared, nor push again what it has just pushed", async () => {
    const w = weatherSetup();
    w.pusher.handle({ type: "pushed" });
    await w.pusher.tick();
    expect(w.calls).toEqual([]);
    w.t.now += 30 * MIN;
    await w.pusher.tick();
    expect(w.calls).toHaveLength(1);
    w.pusher.handle({ type: "cleared" });
    w.state.status = { weather: null };
    w.t.now += 2 * MIN;
    await w.pusher.tick();
    expect(w.calls).toHaveLength(1);
    w.t.now += 3 * MIN;
    await w.pusher.tick();
    expect(w.calls).toHaveLength(2);
  });
});

const STATION = { name: "Graz Hbf", id: "A=1@O=Graz Hbf@", country: "", lat: 0, lon: 0, provider: "oebb" as const };

function boardSetup(prefs: Partial<BoardPrefs> = {}) {
  const clock = fakeClock();
  const t = { now: new Date(2026, 11, 4, 12, 0).getTime() };
  const rows = { current: [{ line: "S 7", minute: 740, delay: 0, cancelled: false }] };
  const timetable = { board: vi.fn(async () => ({ departures: [], rows: rows.current, live: true })) } as unknown as Timetable;
  const pusher = new BoardPusher(clock.port, timetable, () => t.now);
  const set = (p: Partial<BoardPrefs>) => pusher.setPrefs({ ...normaliseBoardPrefs({}), on: true, station: STATION, ...p });
  set(prefs);
  return { ...clock, t, rows, pusher, timetable, set };
}

describe("the automatic train board of a clock", () => {
  it("pushes at once, then every 2 minutes, and at once again when the preferences change", async () => {
    const b = boardSetup();
    await b.pusher.tick();
    await b.pusher.tick();
    expect(b.calls).toEqual(["board:1:Graz Hbf"]);
    b.t.now += PUSH_EVERY_MS - 1;
    await b.pusher.tick();
    expect(b.calls).toHaveLength(1);
    b.t.now += 1;
    await b.pusher.tick();
    expect(b.calls).toHaveLength(2);
    b.set({ routes: "S 7" });
    await b.pusher.tick();
    expect(b.calls).toHaveLength(3);
  });

  it("takes the board off when no train is left, once, and when it is switched off", async () => {
    const b = boardSetup();
    await b.pusher.tick();
    b.rows.current = [];
    b.t.now += PUSH_EVERY_MS;
    await b.pusher.tick();
    b.t.now += PUSH_EVERY_MS;
    await b.pusher.tick();
    expect(b.calls).toEqual(["board:1:Graz Hbf", "clear-board"]);

    b.rows.current = [{ line: "S 7", minute: 760, delay: 0, cancelled: false }];
    b.t.now += PUSH_EVERY_MS;
    await b.pusher.tick();
    b.set({ on: false });
    await Promise.resolve();
    await Promise.resolve();
    expect(b.calls.slice(-2)).toEqual(["board:1:Graz Hbf", "clear-board"]);
  });

  it("does nothing when off, without a station or without a connection", async () => {
    const off = boardSetup({ on: false });
    await off.pusher.tick();
    const none = boardSetup({ station: null });
    await none.pusher.tick();
    const gone = boardSetup();
    gone.state.phase = "connecting";
    await gone.pusher.tick();
    expect([off.calls, none.calls, gone.calls]).toEqual([[], [], []]);
  });

  it("reads preferences saved by older versions safely", () => {
    expect(normaliseBoardPrefs({ on: true, station: { name: "x" }, modes: ["bus", "plane"], walk: 99 })).toMatchObject({ on: true, station: null, modes: ["bus"], walk: 60 });
    expect(normaliseWeatherPrefs({ city: " Graz " })).toEqual({ city: "Graz", auto: true });
  });
});

describe("preferences per clock", () => {
  beforeEach(() => store.clear());

  it("keeps each clock's weather and board preferences apart and tells that clock's automatic push", async () => {
    const seen: string[] = [];
    const off = [subscribe("weather", "a", (e) => seen.push("a:" + e.type)), subscribe("board", "b", (e) => seen.push("b:" + e.type))];
    await saveWeatherPrefs("a", { city: "Graz", auto: true });
    await saveWeatherPrefs("b", { city: "Wien", auto: false });
    await saveBoardPrefs("b", { on: true });
    expect(await loadWeatherPrefs("a")).toEqual({ city: "Graz", auto: true });
    expect(await loadWeatherPrefs("b")).toEqual({ city: "Wien", auto: false });
    expect(await loadBoardPrefs("a")).toBeNull();
    expect(seen).toEqual(["a:prefs", "b:prefs"]);
    off.forEach((f) => f());
  });

  it("moves the old global preferences to the first clock once, and removes them with a clock", async () => {
    store.set("uhrring.weather", JSON.stringify({ city: "Graz", auto: true }));
    store.set("uhrring.board", JSON.stringify({ on: true }));
    store.set("uhrring.weather.second", JSON.stringify({ city: "Linz" })); // already there: not overwritten
    await migrateGlobalPrefs("first");
    expect(await loadWeatherPrefs("first")).toEqual({ city: "Graz", auto: true });
    expect(await loadBoardPrefs("first")).toEqual({ on: true });
    expect([...store.keys()].filter((k) => k === "uhrring.weather" || k === "uhrring.board")).toEqual([]);

    store.set("uhrring.weather", JSON.stringify({ city: "Old" }));
    await migrateGlobalPrefs("second");
    expect(await loadWeatherPrefs("second")).toEqual({ city: "Linz" });
    expect(store.has("uhrring.weather")).toBe(false);

    await removeClockPrefs("first");
    expect(await loadWeatherPrefs("first")).toBeNull();
    expect(await loadBoardPrefs("first")).toBeNull();
    expect(await loadWeatherPrefs("second")).toEqual({ city: "Linz" });
  });
});
