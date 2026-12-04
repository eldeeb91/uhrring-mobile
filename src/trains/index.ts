// From departures to the rows the clock draws. A port of select / to_rows / the board part of uhrring/service.py.
import { BoardRow, plainAscii } from "../clock/protocol";
import { HafasProvider } from "./hafas";
import { FetchFn } from "./http";
import { MotisProvider } from "./motis";
import {
  Departure, DepartureQuery, LINE_MAX, MAX_ROWS, Mode, ProviderName, Route, Station, TimetableProvider, fold, normalLine, parseRoutes,
} from "./types";

export * from "./types";
export { HafasProvider } from "./hafas";
export { MotisProvider, SOURCES_URL } from "./motis";
export type { FetchFn } from "./http";

export const PROVIDER_LABELS: Record<ProviderName, string> = { oebb: "ÖBB", motis: "Transitous" };

export function routeMatches([line, direction]: Route, d: Departure): boolean {
  return (!line || normalLine(line) === normalLine(d.line)) && (!direction || fold(d.direction).includes(fold(direction)));
}

/** The departures of the wanted routes (all when none are given) that leave at least `minimumMinutes` from `now` (the walk to
 * the station), in order of their planned time, at most what the clock takes. */
export function select(departures: Departure[], routes: Route[] = [], now = new Date(), minimumMinutes = 0): Departure[] {
  const earliest = now.getTime() + minimumMinutes * 60000;
  return departures
    .filter((d) => (!routes.length || routes.some((r) => routeMatches(r, d))) && d.planned.getTime() + d.delay * 60000 >= earliest)
    .sort((a, b) => a.planned.getTime() - b.planned.getTime())
    .slice(0, MAX_ROWS);
}

const dayNumber = (d: Date): number => Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86400000);

/** The clock's rows: minutes after midnight of `today` (1440 and more is the next day). */
export function toRows(departures: Departure[], today = new Date()): BoardRow[] {
  const rows: BoardRow[] = [];
  for (const d of departures) {
    const minute = (dayNumber(d.planned) - dayNumber(today)) * 1440 + d.planned.getHours() * 60 + d.planned.getMinutes();
    const line = plainAscii(d.line, LINE_MAX);
    if (line && minute >= 0 && minute <= 2879) rows.push({ line, minute, delay: Math.min(d.delay, 120), cancelled: d.cancelled });
  }
  return rows;
}

export interface BoardOptions {
  station: Station;
  modes?: readonly Mode[];
  routes?: string; // "S 7 > Köflach; REX 7" (empty: all)
  walkMinutes?: number;
  now?: Date;
}

export interface BoardResult {
  departures: Departure[]; // what is chosen, to show
  rows: BoardRow[]; // what the clock takes
  live: boolean; // the source has live delays for the chosen trains
}

/** A timetable with both sources. The source of a station is the one that knows its id (Station.provider). */
export class Timetable {
  private providers: Record<ProviderName, TimetableProvider>;

  constructor(fetchFn?: FetchFn) {
    this.providers = { oebb: new HafasProvider(fetchFn), motis: new MotisProvider(fetchFn) };
  }

  findStations(query: string, source: ProviderName = "oebb", limit?: number): Promise<Station[]> {
    return this.providers[source].findStations(query, limit);
  }

  departures(station: Station, query?: DepartureQuery): Promise<Departure[]> {
    return this.providers[station.provider].departures(station, query);
  }

  /** Reads the timetable and picks what the board shows. Empty `rows`: nothing to show, the board should come off. */
  async board({ station, modes = ["rail"], routes = "", walkMinutes = 0, now = new Date() }: BoardOptions): Promise<BoardResult> {
    const found = await this.departures(station, { when: now, modes });
    const chosen = select(found, parseRoutes(routes), now, walkMinutes);
    return { departures: chosen, rows: toRows(chosen, now), live: chosen.some((d) => d.live) };
  }
}
