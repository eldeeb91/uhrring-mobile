import { describe, expect, it } from "vitest";
import { boardSetLine } from "../src/clock/protocol";
import { HafasProvider, MotisProvider, Station, Timetable, parseRoutes, select, toRows, DeparturesError } from "../src/trains";
import { fetchJson } from "../src/trains/http";

// Trimmed replies recorded from the ÖBB planner (Graz Hbf, 3 Dec 2026) and Transitous.
const HAFAS_BOARD = {
  common: {
    prodL: [
      { name: "S 1 (Zug-Nr. 4023)", nameS: "S 1", cls: 32 },
      { name: "REX 7 (Zug-Nr. 8455)", nameS: "REX 7", cls: 16 },
      { name: "S 3 (Zug-Nr. 4720)", nameS: "S 3", cls: 32 },
      { name: "S 61 (Zug-Nr. 8565)", cls: 32 },
    ],
  },
  jnyL: [
    { date: "20261203", prodX: 0, dirTxt: "Leibnitz", stbStop: { dPltfS: { txt: "4A-C" }, dPltfR: { txt: "3D-E" }, dTimeS: "153500" } },
    { date: "20261203", prodX: 1, dirTxt: "Köflach", stbStop: { dPltfS: { txt: "9" }, dTimeS: "154800", dTimeR: "154800" } },
    { date: "20261203", prodX: 2, dirTxt: "Fehring", stbStop: { dTimeS: "160800", dTimeR: "161000" } },
    { date: "20261203", prodX: 3, dirTxt: "Lannach", stbStop: { dTimeS: "235500", dTimeR: "01000000", dCncl: true } },
    { date: "20261203", prodX: 0, stbStop: {} },
  ],
};

const MOTIS_STOPTIMES = {
  stopTimes: [
    { place: { scheduledDeparture: "2026-12-03T19:14:00Z", departure: "2026-12-03T19:16:00Z", track: "8" }, mode: "SUBURBAN", realTime: true, headsign: "Köflach", routeShortName: "S7" },
    { place: { scheduledDeparture: "2026-12-03T19:20:00Z", departure: "2026-12-03T19:20:00Z" }, mode: "TRAM", realTime: false, headsign: "Eggenberg", displayName: "1" },
    { place: { cancelled: true, scheduledDeparture: "2026-12-03T19:25:00Z", scheduledTrack: "D" }, mode: "BUS", headsign: "Ragnitz", routeShortName: "Bus 58" },
    { place: {}, mode: "BUS", routeShortName: "no time" },
  ],
};

const reply = (body: unknown, status = 200) => ({ ok: status < 400, status, text: async () => JSON.stringify(body) }) as Response;

function fakeFetch(handler: (url: string, init?: RequestInit) => unknown) {
  const calls: { url: string; init?: RequestInit }[] = [];
  const fn = (async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    return handler(url, init);
  }) as unknown as typeof fetch;
  return { fn, calls };
}

const at = (h: number, m: number, day = 3) => new Date(2026, 11, day, h, m);
const GRAZ: Station = { name: "Graz Hbf", id: "A=1@O=Graz Hbf@", country: "", lat: 0, lon: 0, provider: "oebb" };

describe("HAFAS (ÖBB)", () => {
  it("reads stations and a StationBoard in the HAFAS way", async () => {
    const { fn, calls } = fakeFetch((_url, init) => {
      const req = JSON.parse(String(init?.body)).svcReqL[0];
      return reply(
        req.meth === "LocMatch"
          ? { svcResL: [{ err: "OK", res: { match: { locL: [{ lid: "A=1@O=Graz Hbf@", name: "Graz Hbf", type: "S", crd: { x: 15417500, y: 47072500 } }, { lid: "x", name: "A street", type: "A" }] } } }] }
          : { svcResL: [{ err: "OK", res: HAFAS_BOARD }] },
      );
    });
    const provider = new HafasProvider(fn);
    const [station] = await provider.findStations("graz hbf");
    expect(station).toMatchObject({ name: "Graz Hbf", id: "A=1@O=Graz Hbf@", provider: "oebb", lat: 47.0725, lon: 15.4175 });

    const found = await provider.departures(station, { when: at(15, 0), modes: ["rail", "bus"] });
    expect(found).toHaveLength(4);
    expect(found[0]).toMatchObject({ line: "S 1", direction: "Leibnitz", delay: 0, platform: "3D-E", planned: at(15, 35) });
    expect(found[2]).toMatchObject({ line: "S 3", delay: 2 });
    expect(found[3]).toMatchObject({ line: "S 61", cancelled: true, delay: 5, planned: at(23, 55) }); // real time on the next day, line name without the train number

    const req = JSON.parse(String(calls[1].init?.body)).svcReqL[0];
    expect(req.req).toMatchObject({ date: "20261203", time: "150000", stbLoc: { lid: "A=1@O=Graz Hbf@" }, jnyFltrL: [{ value: "127" }] });
  });

  it("explains a refusal and an unexpected answer", async () => {
    const refusing = new HafasProvider(fakeFetch(() => reply({ svcResL: [{ err: "FAIL", errTxt: "no way" }] })).fn);
    await expect(refusing.departures(GRAZ)).rejects.toThrow("no way");
    const odd = new HafasProvider(fakeFetch(() => reply({ svcResL: [{ err: "OK", res: { nothing: 1 } }] })).fn);
    await expect(odd.departures(GRAZ)).rejects.toThrow(/not what was expected/);
    await expect(odd.findStations("  ")).rejects.toThrow(DeparturesError);
  });
});

describe("Transitous (MOTIS)", () => {
  it("keeps country and position, drops duplicates, and reads stop times", async () => {
    const { fn, calls } = fakeFetch((url) =>
      reply(
        url.includes("geocode")
          ? [
              { name: "Graz Hauptbahnhof", id: "at:46:3040", country: "AT", lat: 47.0725, lon: 15.4175 },
              { name: "Graz Hauptbahnhof", id: "other-feed", country: "AT", lat: 47.0726, lon: 15.4174 },
              { name: "Graz Hbf", id: "it:1", country: "IT", lat: 47.0678, lon: 15.4156 },
            ]
          : MOTIS_STOPTIMES,
      ),
    );
    const provider = new MotisProvider(fn);
    const stations = await provider.findStations("Graz Hbf");
    expect(stations.map((s) => [s.id, s.country, s.provider])).toEqual([["at:46:3040", "AT", "motis"], ["it:1", "IT", "motis"]]);
    expect(calls[0].url).toBe("https://api.transitous.org/api/v1/geocode?text=Graz%20Hbf&type=STOP");

    const found = await provider.departures(stations[0], { modes: ["rail", "bus"] });
    expect(calls[1].url).toContain("stopId=at%3A46%3A3040");
    expect(calls[1].url).toContain("mode=RAIL%2CBUS%2CCOACH");
    expect(found.map((d) => [d.line, d.delay, d.cancelled, d.mode, d.live, d.platform])).toEqual([
      ["S7", 2, false, "rail", true, "8"],
      ["1", 0, false, "tram", false, ""],
      ["Bus 58", 0, true, "bus", false, "D"],
    ]);
  });
});

describe("the board", () => {
  it("picks the wanted routes after the walk and makes rows the clock accepts", async () => {
    const found = await new HafasProvider(fakeFetch(() => reply({ svcResL: [{ err: "OK", res: HAFAS_BOARD }] })).fn).departures(GRAZ);
    expect(parseRoutes("S 3; REX 7 > koeflach; * > Lannach")).toEqual([["S 3", ""], ["REX 7", "koeflach"], ["", "Lannach"]]);

    const chosen = select(found, parseRoutes("S 3; REX 7 > koeflach; * > Lannach"), at(15, 0), 0);
    expect(chosen.map((d) => d.line)).toEqual(["REX 7", "S 3", "S 61"]);
    expect(select(found, [], at(15, 0), 50).map((d) => d.line)).toEqual(["S 3", "S 61"]); // 15:35 and 15:48 are too soon with a 50 minute walk

    const rows = toRows(chosen, at(15, 0));
    expect(rows).toEqual([
      { line: "REX 7", minute: 948, delay: 0, cancelled: false },
      { line: "S 3", minute: 968, delay: 2, cancelled: false },
      { line: "S 61", minute: 1435, delay: 5, cancelled: true },
    ]);
    expect(toRows(chosen, at(15, 0, 2))[0].minute).toBe(948 + 1440); // the next day counts on
    expect(boardSetLine(rows, "Graz Hbf")).toContain('"l0":"REX 7"');
  });

  it("Timetable.board uses the source of the station", async () => {
    const { fn, calls } = fakeFetch(() => reply(MOTIS_STOPTIMES));
    const station: Station = { name: "Graz", id: "at:46:3040", country: "AT", lat: 47.07, lon: 15.41, provider: "motis" };
    const board = await new Timetable(fn).board({ station, now: new Date("2026-12-03T19:00:00Z") });
    expect(calls[0].url).toContain("api.transitous.org");
    expect(board.rows.map((r) => r.line)).toEqual(["S7", "1", "Bus 58"]);
    expect(board.live).toBe(true);
  });
});

describe("fetchJson", () => {
  it("asks a slow server again once, but reports HTTP errors and unreachable servers at once", async () => {
    let n = 0;
    const slow = (async (_url: string, init: RequestInit) => {
      if (++n === 1) await new Promise((_r, reject) => init.signal!.addEventListener("abort", () => reject(new Error("aborted"))));
      return reply({ ok: 1 });
    }) as unknown as typeof fetch;
    expect(await fetchJson(slow, "https://example.test/", {}, 20)).toEqual({ ok: 1 });
    expect(n).toBe(2);

    await expect(fetchJson(fakeFetch(() => reply({}, 503)).fn, "https://example.test/")).rejects.toThrow("HTTP 503");
    const down = (async () => {
      throw new TypeError("Network request failed");
    }) as unknown as typeof fetch;
    await expect(fetchJson(down, "https://example.test/")).rejects.toThrow(/cannot be reached: Network request failed/);
  });
});
