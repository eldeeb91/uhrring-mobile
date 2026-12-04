// The HAFAS endpoint of the ÖBB timetable app (the one the hafas-client project uses). It is not an official public API.
import { FetchFn, fetchJson } from "./http";
import { Departure, DepartureQuery, DeparturesError, LOOKAHEAD_MIN, MODES, Mode, Station, TimetableProvider, stripBrackets } from "./types";

export const ENDPOINT = "https://fahrplan.oebb.at/bin/mgate.exe";
const HAFAS_BASE = {
  lang: "de",
  ver: "1.45",
  auth: { type: "AID", aid: "OWDL4fE4ixNiPBBm" },
  client: { type: "IPH", id: "OEBB", v: "6030600", name: "oebbPROD-ADHOC" },
};
const PRODUCTS: Record<Mode, number> = { rail: 63, bus: 64, metro: 256, tram: 512 }; // bit masks of the product classes
const UNEXPECTED = "the timetable's answer is not what was expected";

type Obj = Record<string, any>;

const pad = (n: number): string => String(n).padStart(2, "0");

/** A Date from a day and HAFAS's 'HHMMSS' ('DDHHMMSS' when the time is on a later day); null when not a time. */
export function hafasClock(day: Date, text: unknown): Date | null {
  if (typeof text !== "string" || text.length < 6 || !/^\d+$/.test(text)) return null;
  const extra = Number(text.slice(0, -6) || 0);
  return new Date(day.getFullYear(), day.getMonth(), day.getDate() + extra, Number(text.slice(-6, -4)), Number(text.slice(-4, -2)));
}

function hafasMode(cls: unknown): Mode {
  return cls === 64 ? "bus" : cls === 256 ? "metro" : cls === 512 ? "tram" : "rail";
}

/** The departures in a StationBoard reply. Entries without a time are skipped. */
export function parseDepartures(res: Obj): Departure[] {
  const products = res?.common?.prodL;
  if (!Array.isArray(products)) throw new DeparturesError(UNEXPECTED);
  const out: Departure[] = [];
  for (const jny of (res.jnyL ?? []) as Obj[]) {
    const stop = jny?.stbStop;
    const product = stop && products[jny.prodX ?? stop.dProdX ?? 0];
    const date = /^(\d{4})(\d\d)(\d\d)$/.exec(String(jny?.date));
    if (!stop || !product || !date) continue;
    const day = new Date(Number(date[1]), Number(date[2]) - 1, Number(date[3]));
    const planned = hafasClock(day, stop.dTimeS);
    const real = hafasClock(day, stop.dTimeR);
    if (!planned) continue;
    const line = (product.nameS || stripBrackets(product.name ?? "")).trim();
    out.push({
      line,
      direction: jny.dirTxt || "",
      planned,
      delay: real ? Math.max(0, Math.floor((real.getTime() - planned.getTime()) / 60000)) : 0,
      cancelled: Boolean(stop.dCncl),
      platform: (stop.dPltfR || stop.dPltfS || {}).txt || "",
      mode: hafasMode(product.cls),
      live: true, // the planner gives a delay when there is one
    });
  }
  return out;
}

export class HafasProvider implements TimetableProvider {
  readonly name = "oebb" as const;

  constructor(
    private fetchFn: FetchFn = (...args) => fetch(...args),
    private endpoint = ENDPOINT,
  ) {}

  private async call(meth: string, req: Obj): Promise<Obj> {
    const body = { ...HAFAS_BASE, svcReqL: [{ meth, req, cfg: {} }] };
    const reply = (await fetchJson(this.fetchFn, this.endpoint, {
      method: "POST",
      body: JSON.stringify(body),
      headers: { "Content-Type": "application/json" },
    })) as Obj;
    const refused = (item: Obj | undefined) => {
      if (item && item.err !== undefined && item.err !== null && item.err !== "OK") {
        throw new DeparturesError(`the timetable refused: ${item.errTxt || item.err}`);
      }
    };
    refused(reply);
    const item = reply?.svcResL?.[0];
    refused(item);
    if (!item || typeof item.res !== "object" || item.res === null) throw new DeparturesError(UNEXPECTED);
    return item.res;
  }

  /** Stations whose name starts like `query`. */
  async findStations(query: string, limit = 6): Promise<Station[]> {
    const name = query.trim();
    if (!name) throw new DeparturesError("type a station name");
    const res = await this.call("LocMatch", { input: { loc: { type: "S", name }, maxLoc: limit, field: "S" } });
    const found: Station[] = [];
    for (const loc of (res.match?.locL ?? []) as Obj[]) {
      if (loc.lid && loc.name && (loc.type ?? "S") === "S") {
        found.push({ name: loc.name, id: loc.lid, country: "", lat: (loc.crd?.y ?? 0) / 1e6, lon: (loc.crd?.x ?? 0) / 1e6, provider: "oebb" });
      }
    }
    return found;
  }

  async departures(station: Station, query: DepartureQuery = {}): Promise<Departure[]> {
    const when = query.when ?? new Date();
    const modes = query.modes?.length ? query.modes : (["rail"] as const);
    const mask = MODES.filter((m) => modes.includes(m)).reduce((sum, m) => sum + PRODUCTS[m], 0) || PRODUCTS.rail;
    const res = await this.call("StationBoard", {
      type: "DEP",
      date: `${when.getFullYear()}${pad(when.getMonth() + 1)}${pad(when.getDate())}`,
      time: `${pad(when.getHours())}${pad(when.getMinutes())}${pad(when.getSeconds())}`,
      stbLoc: { type: "S", lid: station.id },
      jnyFltrL: [{ type: "PROD", mode: "INC", value: String(mask) }],
      dur: query.minutes ?? LOOKAHEAD_MIN,
      maxJny: query.limit ?? 60,
    });
    return parseDepartures(res);
  }
}
