// The automatic train board push of one clock: the rules of the loop that used to live in the Trains screen, without any UI.
import { MODES, Mode, ProviderName, Station, Timetable } from "../trains";
import type { BoardResult } from "../trains";
import type { AutoEvent, AutoStatus } from "./prefs-bus";
import type { ClockPort } from "./weather-auto";

export const PUSH_EVERY_MS = 120_000; // the clock drops a board that is 20 minutes old

export interface BoardPrefs {
  on: boolean;
  station: Station | null;
  source: ProviderName;
  modes: Mode[];
  routes: string;
  walk: number; // minutes to the station
}

export const DEFAULT_BOARD_PREFS: BoardPrefs = { on: false, station: null, source: "oebb", modes: ["rail"], routes: "", walk: 0 };

const isStation = (s: any): s is Station =>
  s && typeof s.name === "string" && typeof s.id === "string" && (s.provider === "oebb" || s.provider === "motis");

export function normaliseBoardPrefs(raw: unknown): BoardPrefs {
  const d = (raw && typeof raw === "object" ? raw : {}) as Record<string, any>;
  const modes = Array.isArray(d.modes) ? MODES.filter((m) => d.modes.includes(m)) : DEFAULT_BOARD_PREFS.modes;
  return {
    on: d.on === true,
    station: isStation(d.station) ? { ...d.station, country: d.station.country ?? "", lat: Number(d.station.lat) || 0, lon: Number(d.station.lon) || 0 } : null,
    source: d.source === "motis" ? "motis" : "oebb",
    modes: modes.length ? [...modes] : [...DEFAULT_BOARD_PREFS.modes],
    routes: typeof d.routes === "string" ? d.routes : "",
    walk: Number.isFinite(d.walk) ? Math.min(60, Math.max(0, Math.round(d.walk))) : 0,
  };
}

let shared: Timetable | null = null;
export const defaultTimetable = (): Timetable => (shared ??= new Timetable());

export interface BoardPush {
  board: BoardResult;
  shown: boolean; // a board is on the clock afterwards
  message: string;
}

/**
 * Reads the timetable and gives the clock the board, or takes it off when there is no train to show and `mayBeShown` (a board
 * of ours may be on the clock).
 */
export async function pushBoard(port: ClockPort, prefs: BoardPrefs, timetable: Timetable, mayBeShown: boolean, now = new Date()): Promise<BoardPush> {
  const station = prefs.station;
  if (!station) throw new Error("choose a station first");
  const board = await timetable.board({ station, modes: prefs.modes, routes: prefs.routes, walkMinutes: prefs.walk, now });
  if (board.rows.length) {
    await port.use((w) => w.pushBoard(board.rows, station.name));
    return { board, shown: true, message: `The board with ${board.rows.length} train${board.rows.length === 1 ? "" : "s"} is on the clock.` };
  }
  if (mayBeShown) await port.use((w) => w.clearBoard());
  return { board, shown: false, message: "No train to show: the board is off the clock." };
}

export class BoardPusher {
  private prefs: BoardPrefs | null = null;
  private shown = false; // this app put a board on the clock that is still there
  private nextAt = 0;
  private inFlight = false;

  constructor(
    private port: ClockPort,
    private timetable: Timetable = defaultTimetable(),
    private now: () => number = Date.now,
    private onStatus: (status: AutoStatus) => void = () => undefined,
  ) {}

  /** New preferences: they take effect at once (a push right away; switching off takes the board off the clock). */
  setPrefs(next: BoardPrefs): void {
    const before = this.prefs;
    this.prefs = next;
    this.nextAt = 0;
    if (before?.on && !next.on && this.shown && this.port.getState().phase === "connected") void this.takeOff();
  }

  /** The screen pushed or cleared by hand. */
  handle(event: AutoEvent): void {
    if (event.type === "pushed") {
      this.shown = event.shown ?? true;
      this.nextAt = this.now() + PUSH_EVERY_MS;
    } else if (event.type === "cleared") {
      this.shown = false;
      this.nextAt = this.now() + PUSH_EVERY_MS;
    }
  }

  private async takeOff(): Promise<void> {
    try {
      await this.port.use((w) => w.clearBoard());
      this.shown = false;
    } catch (e) {
      this.onStatus({ at: this.now(), ok: false, message: e instanceof Error ? e.message : String(e) });
    }
  }

  /** Pushes right after connecting or a change, then every 2 minutes. */
  async tick(): Promise<void> {
    const prefs = this.prefs;
    if (!prefs?.on || !prefs.station || this.port.getState().phase !== "connected") {
      this.nextAt = 0; // a new connection: push at once
      return;
    }
    if (this.inFlight || this.now() < this.nextAt) return;
    this.inFlight = true;
    try {
      const result = await pushBoard(this.port, prefs, this.timetable, this.shown, new Date(this.now()));
      this.shown = result.shown;
      this.onStatus({ at: this.now(), ok: true, message: result.message });
    } catch (e) {
      this.onStatus({ at: this.now(), ok: false, message: e instanceof Error ? e.message : String(e) });
    } finally {
      this.nextAt = this.now() + PUSH_EVERY_MS;
      this.inFlight = false;
    }
  }
}
