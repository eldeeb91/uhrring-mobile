// The clock's text protocol (see usb-protocol.md in the UhrRing repository). A port of uhrring/protocol.py.

export const REPLY_PREFIX = "@ ";
export const DEVICE_NAME = "UhrRing";
export const NETWORK_PORT = 8265;
export const WEATHER_KEYS = ["temp", "code", "hi", "lo", "rain", "tcode", "thi", "tlo"] as const;

export class ProtocolError extends Error {}

export interface IdnInfo {
  name: string;
  chip: string;
  fw: string;
  id: string;
  display?: string;
}

export type BoardRow = { line: string; minute: number; delay: number; cancelled: boolean };

export const isReply = (line: string): boolean => line.startsWith(REPLY_PREFIX);

const IDN_RE = /^IDN ([^,]+),([^,]*),fw=([^,]*),id=([^,]*)(?:,display=(\w+))?/;

/** The identity in an IDN reply, or null when it is not an UhrRing. */
export function parseIdn(payload: string): IdnInfo | null {
  const m = IDN_RE.exec(payload);
  if (!m || m[1] !== DEVICE_NAME) return null;
  return { name: m[1], chip: m[2], fw: m[3], id: m[4].toLowerCase(), display: m[5] };
}

/** The JSON object after a tag such as STATUS or SETTINGS. */
export function parseJsonReply<T = Record<string, unknown>>(payload: string, tag: string): T {
  if (!payload.startsWith(tag + " ")) throw new ProtocolError(`expected ${tag}, got ${JSON.stringify(payload.slice(0, 40))}`);
  try {
    return JSON.parse(payload.slice(tag.length + 1)) as T;
  } catch {
    throw new ProtocolError(`unreadable ${tag} reply`);
  }
}

/** "TIME 2026-12-02 00:15:30 source=ntp": the clock's wall time as text and how it got it (null: not set). */
export function parseTimeReply(payload: string): { time: string; source: string | null } {
  const m = /^TIME (\d{4}-\d\d-\d\d \d\d:\d\d:\d\d) source=(\w+)$/.exec(payload);
  if (!m) throw new ProtocolError(`unreadable TIME reply: ${JSON.stringify(payload.slice(0, 60))}`);
  return { time: m[1], source: m[2] === "none" ? null : m[2] };
}

/** (token, port) from "TOKEN 0123-4567-89ab port=8265". Handle the token like a password. */
export function parseTokenReply(payload: string): { token: string; port: number } {
  const m = /^TOKEN ([0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}) port=(\d+)$/.exec(payload);
  if (!m) throw new ProtocolError("unreadable TOKEN reply");
  return { token: m[1], port: Number(m[2]) };
}

/** The token as xxxx-xxxx-xxxx, or "" when empty. Throws Error with a message fit to show when it cannot be one. */
export function normaliseToken(text: string): string {
  const plain = text.trim().replace(/-/g, "").toLowerCase();
  if (!plain) return "";
  if (!/^[0-9a-f]{12}$/.test(plain)) {
    throw new Error("the token is 12 letters and digits from 0 to 9 and a to f, like 0123-4567-89ab");
  }
  return `${plain.slice(0, 4)}-${plain.slice(4, 8)}-${plain.slice(8)}`;
}

const TRANSLITERATION: Record<string, string> = {
  ä: "ae", ö: "oe", ü: "ue", Ä: "Ae", Ö: "Oe", Ü: "Ue", ß: "ss", é: "e", è: "e", ô: "o",
};

const plainChar = (c: string): boolean => {
  const code = c.charCodeAt(0);
  return code >= 32 && code < 127 && c !== '"' && c !== "\\";
};

/** Text the clock's fonts and parser can take: umlauts spelled out, anything else odd dropped, at most `limit` characters. */
export function plainAscii(text: string, limit: number): string {
  const spelled = Array.from(text, (c) => TRANSLITERATION[c] ?? c).join("");
  return Array.from(spelled).filter(plainChar).join("").trim().slice(0, limit);
}

const compact = (members: Record<string, unknown>): string => "board-set " + JSON.stringify(members);

/** The command that gives the clock a departures board: at most 5 trains in order of their planned time. */
export function boardSetLine(rows: BoardRow[], station = ""): string {
  if (rows.length === 0) throw new Error("no trains: use board-clear to remove the board");
  if (rows.length > 5) throw new Error("a board has at most 5 trains");
  const members: Record<string, unknown> = {};
  if (plainAscii(station, 24)) members.station = plainAscii(station, 24);
  let last = -1;
  rows.forEach(({ line, minute, delay, cancelled }, i) => {
    if (!line || line.length > 7 || !Array.from(line).every(plainChar)) {
      throw new Error(`a line name is 1 to 7 plain characters, not ${JSON.stringify(line)}`);
    }
    if (!Number.isInteger(minute) || minute < 0 || minute > 2879 || minute < last) {
      throw new Error("the minutes must be 0 to 2879 and in order");
    }
    last = minute;
    if (!Number.isInteger(delay) || delay < -9 || delay > 120) throw new Error("a delay is -9 to 120 minutes");
    members[`l${i}`] = line;
    members[`m${i}`] = minute;
    if (delay) members[`d${i}`] = delay;
    if (cancelled) members[`x${i}`] = 1;
  });
  let text = compact(members);
  if (text.length > 240 && "station" in members) {
    delete members.station; // the clock does not draw the station: it is the first to go
    text = compact(members);
  }
  if (text.length > 240) throw new Error("the board is too long for one command");
  return text;
}

export interface WallTime {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

export const timeSetLine = (t: WallTime, manual = false): string => {
  const line = `time-set ${t.year} ${t.month} ${t.day} ${t.hour} ${t.minute} ${t.second}`;
  return manual ? line + " manual" : line;
};

export const wallTimeOf = (d: Date): WallTime => ({
  year: d.getFullYear(), month: d.getMonth() + 1, day: d.getDate(),
  hour: d.getHours(), minute: d.getMinutes(), second: d.getSeconds(),
});

export type WeatherValues = Record<(typeof WEATHER_KEYS)[number], number>;

export function weatherSetLine(values: Partial<WeatherValues>): string {
  const missing = WEATHER_KEYS.filter((k) => !(k in values));
  if (missing.length) throw new Error("missing weather values: " + missing.join(", "));
  const picked: Record<string, number | undefined> = {};
  for (const k of WEATHER_KEYS) picked[k] = values[k];
  return "weather-set " + JSON.stringify(picked);
}

export const settingSetLine = (key: string, value: unknown): string => `settings-set ${key} ${JSON.stringify(value)}`;
