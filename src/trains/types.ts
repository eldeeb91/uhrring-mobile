// Departures for the clock's train board. A port of uhrring/departures.py (types and helpers).

export const MODES = ["rail", "metro", "tram", "bus"] as const;
export type Mode = (typeof MODES)[number];
export const MODE_NAMES: Record<Mode, string> = { rail: "train", metro: "metro", tram: "tram", bus: "bus" };

export const MAX_ROWS = 5; // what the clock takes
export const LINE_MAX = 7; // characters of a line name on the clock
export const LOOKAHEAD_MIN = 150; // how far ahead to ask

export type ProviderName = "oebb" | "motis";

/** The timetable could not be read; the message is fit to show. */
export class DeparturesError extends Error {}

export interface Departure {
  line: string; // "S 61"
  direction: string; // where the train goes, as the timetable says
  planned: Date;
  delay: number; // minutes late (0: on time or not known)
  cancelled: boolean;
  platform: string;
  mode: Mode;
  live: boolean; // the delay comes from live data (false: timetable only)
}

export interface Station {
  name: string;
  id: string; // the source's own identifier
  country: string; // "AT", when the source says
  lat: number; // 0, 0: not known
  lon: number;
  provider: ProviderName;
}

export interface DepartureQuery {
  when?: Date;
  minutes?: number;
  limit?: number;
  modes?: readonly Mode[];
}

/** A timetable source. Everything that talks to a server is behind this, so another source can replace one. */
export interface TimetableProvider {
  readonly name: ProviderName;
  findStations(query: string, limit?: number): Promise<Station[]>;
  departures(station: Station, query?: DepartureQuery): Promise<Departure[]>;
}

/** A route: a line and, when it matters, the direction ("S 7 > Köflach"). An empty part matches anything. */
export type Route = [line: string, direction: string];

const FOLDED: Record<string, string> = { ä: "ae", ö: "oe", ü: "ue", ß: "ss", é: "e", è: "e", ê: "e", à: "a", â: "a", ô: "o", ç: "c" };

/** A name for comparing: lower case with umlauts spelled out, so 'Koeflach' finds 'Köflach'. */
export const fold = (text: string): string => Array.from(text.toLowerCase(), (c) => FOLDED[c] ?? c).join("");

/** A line name for comparing: 'S 61 (Zug-Nr. 8563)' -> 's61'. */
export const normalLine = (text: string): string => text.replace(/\(.*?\)/g, "").replace(/\s+/g, "").toLowerCase();

export const stripBrackets = (text: string): string => text.replace(/\(.*?\)/g, "");

export function splitList(text: string): string[] {
  return (text || "").split(/[,;]/).map((p) => p.trim()).filter(Boolean);
}

/** 'S 7 > Köflach; REX 7; * > Lannach' -> [['S 7','Köflach'], ['REX 7',''], ['','Lannach']]. Entries are separated by ';'. */
export function parseRoutes(text: string): Route[] {
  const routes: Route[] = [];
  for (const part of (text || "").split(";")) {
    if (!part.trim()) continue;
    const at = part.indexOf(">");
    const line = (at < 0 ? part : part.slice(0, at)).trim();
    const direction = at < 0 ? "" : part.slice(at + 1).trim();
    routes.push([line === "*" ? "" : line, direction]);
  }
  return routes;
}

export const routesText = (routes: Route[]): string => routes.map(([line, direction]) => (direction ? `${line || "*"} > ${direction}` : line)).join("; ");
