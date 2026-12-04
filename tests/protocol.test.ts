import { describe, expect, it } from "vitest";
import vectors from "./vectors.json";
import {
  ProtocolError, boardSetLine, normaliseToken, parseIdn, parseJsonReply, parseTimeReply, parseTokenReply, plainAscii, settingSetLine,
  timeSetLine, weatherSetLine,
} from "../src/clock/protocol";

// tests/vectors.json is written by tools/make_vectors.py from the Python library, the reference implementation.
describe("protocol: same output as the Python library", () => {
  it("builds the board command", () => {
    for (const v of vectors.board) {
      const rows = v.rows.map(([line, minute, delay, cancelled]) => ({ line, minute, delay, cancelled })) as never[];
      expect(boardSetLine(rows, v.station)).toBe(v.line);
    }
  });

  it("builds the weather, time and setting commands", () => {
    expect(weatherSetLine(vectors.weather.values)).toBe(vectors.weather.line);
    for (const v of vectors.time) {
      const [year, month, day, hour, minute, second] = v.t;
      expect(timeSetLine({ year, month, day, hour, minute, second }, v.manual)).toBe(v.line);
    }
    for (const v of vectors.setting) expect(settingSetLine(v.key, v.value)).toBe(v.line);
  });

  it("keeps only text the clock can show", () => {
    for (const v of vectors.plain) expect(plainAscii(v.in, v.limit)).toBe(v.out);
  });

  it("normalises tokens the same way", () => {
    for (const v of vectors.tokens) {
      if ("error" in v) expect(() => normaliseToken(v.in)).toThrow();
      else expect(normaliseToken(v.in)).toBe(v.out);
    }
  });

  it("reads the identity", () => {
    expect(parseIdn("IDN UhrRing,ESP32-C3,fw=0.2.1,id=ABCDEF,display=epd")).toEqual(vectors.idn);
  });
});

describe("protocol: refusals and parsing", () => {
  it("refuses what the clock would refuse", () => {
    expect(() => boardSetLine([])).toThrow(/no trains/);
    expect(() => boardSetLine([{ line: "TOOLONGNAME", minute: 1, delay: 0, cancelled: false }])).toThrow(/1 to 7/);
    expect(() => boardSetLine([{ line: "S1", minute: 5, delay: 0, cancelled: false }, { line: "S2", minute: 4, delay: 0, cancelled: false }])).toThrow(/in order/);
    expect(() => weatherSetLine({ temp: 1 })).toThrow(/missing weather values/);
  });

  it("parses replies", () => {
    expect(parseIdn("IDN Other,ESP32,fw=1,id=a")).toBeNull();
    expect(parseTimeReply("TIME 2026-12-02 00:15:30 source=none")).toEqual({ time: "2026-12-02 00:15:30", source: null });
    expect(parseTokenReply("TOKEN 0123-4567-89ab port=8265")).toEqual({ token: "0123-4567-89ab", port: 8265 });
    expect(() => parseJsonReply("STATUS {oops", "STATUS")).toThrow(ProtocolError);
    expect(() => parseJsonReply("TIME x", "STATUS")).toThrow(/expected STATUS/);
  });
});
