// Transitous (the MOTIS 2 API): free, worldwide timetables of the open data feeds of many countries.
// https://transitous.org/api/ ; live delays only where a country's feed has them (Departure.live says so).
import { FetchFn, fetchJson, queryString } from "./http";
import { Departure, DepartureQuery, DeparturesError, Mode, Station, TimetableProvider } from "./types";

export const BASE = "https://api.transitous.org/api/";
export const SOURCES_URL = "https://transitous.org/sources/";
const REQUEST_MODES: Record<Mode, string> = { rail: "RAIL", metro: "SUBWAY", tram: "TRAM", bus: "BUS,COACH" };

type Obj = Record<string, any>;

export function modeOf(motisMode: unknown): Mode {
  if (motisMode === "SUBWAY") return "metro";
  if (motisMode === "TRAM") return "tram";
  return motisMode === "BUS" || motisMode === "COACH" || motisMode === "TROLLEYBUS" ? "bus" : "rail";
}

/** A MOTIS time ('2026-12-03T19:14:00Z') as a Date; null when not a time. */
function motisTime(text: unknown): Date | null {
  if (typeof text !== "string") return null;
  const d = new Date(text);
  return Number.isNaN(d.getTime()) ? null : d;
}

export class MotisProvider implements TimetableProvider {
  readonly name = "motis" as const;

  constructor(
    private fetchFn: FetchFn = (...args) => fetch(...args),
    private base = BASE,
  ) {}

  private async call(path: string, params: Record<string, string | number>): Promise<unknown> {
    const reply = (await fetchJson(this.fetchFn, `${this.base}${path}?${queryString(params)}`)) as Obj;
    if (reply && !Array.isArray(reply) && reply.error) throw new DeparturesError(`the timetable refused: ${reply.error}`);
    return reply;
  }

  /** Stops whose name matches `query`, the best first. Several places can share a name, so the country is kept. */
  async findStations(query: string, limit = 8): Promise<Station[]> {
    const text = query.trim();
    if (!text) throw new DeparturesError("type a station name");
    const reply = await this.call("v1/geocode", { text, type: "STOP" });
    const found: Station[] = [];
    const seen = new Set<string>();
    for (const item of (Array.isArray(reply) ? reply : []) as Obj[]) {
      if (typeof item?.name !== "string" || !item.id || typeof item.lat !== "number" || typeof item.lon !== "number") continue;
      const key = [item.name.toLowerCase(), item.country ?? "", item.lat.toFixed(2), item.lon.toFixed(2)].join("|");
      if (seen.has(key)) continue;
      seen.add(key);
      found.push({ name: item.name, id: item.id, country: item.country ?? "", lat: item.lat, lon: item.lon, provider: "motis" });
    }
    return found.slice(0, limit);
  }

  /** The next departures at `station`, as they are now (MOTIS counts from now; `when` and `minutes` are not used). */
  async departures(station: Station, query: DepartureQuery = {}): Promise<Departure[]> {
    const params: Record<string, string | number> = { stopId: station.id, n: query.limit ?? 60 };
    const wanted = (query.modes ?? []).map((m) => REQUEST_MODES[m]).filter(Boolean);
    if (wanted.length) params.mode = wanted.join(",");
    const reply = (await this.call("v5/stoptimes", params)) as Obj;
    if (!Array.isArray(reply?.stopTimes)) throw new DeparturesError("the timetable's answer is not what was expected");
    const out: Departure[] = [];
    for (const item of reply.stopTimes as Obj[]) {
      const place: Obj = item.place ?? {};
      const planned = motisTime(place.scheduledDeparture);
      if (!planned) continue;
      const real = motisTime(place.departure);
      out.push({
        line: String(item.routeShortName || item.displayName || "").trim(),
        direction: item.headsign || "",
        planned,
        delay: real ? Math.max(0, Math.floor((real.getTime() - planned.getTime()) / 60000)) : 0,
        cancelled: Boolean(item.cancelled || place.cancelled),
        platform: place.track || place.scheduledTrack || "",
        mode: modeOf(item.mode),
        live: Boolean(item.realTime),
      });
    }
    return out;
  }
}
