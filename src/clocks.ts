import { ClockConfig } from "./clock/config";

/** One clock the phone knows: a name for the list and how to reach it. */
export interface ClockEntry {
  id: string;
  name: string;
  config: ClockConfig;
  /** The user stopped this clock from connecting (and from receiving pushes). */
  paused?: boolean;
}

/** All clocks, and the one whose screens are open. */
export interface ClockBook {
  clocks: ClockEntry[];
  selected: string | null;
}

export const EMPTY_BOOK: ClockBook = { clocks: [], selected: null };
export const MAX_CLOCKS = 12;
export const NAME_MAX = 30;

export const newId = (): string => Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-4);

/** "Wi-Fi 10.10.0.203" or "Bluetooth" for the list. */
export function describeVia(config: ClockConfig): string {
  return config.via === "ble" ? "Bluetooth" : `Wi-Fi ${config.host}`;
}

/** A name for a clock the user did not name: the Bluetooth name or the address, made unique. */
export function defaultName(config: ClockConfig, taken: string[]): string {
  const base = (config.via === "ble" ? config.deviceName : config.host) || "Clock";
  const names = new Set(taken.map((n) => n.toLowerCase()));
  if (!names.has(base.toLowerCase())) return base;
  for (let n = 2; ; n++) if (!names.has(`${base} ${n}`.toLowerCase())) return `${base} ${n}`;
}

/** The name as it will be kept; throws Error with a message fit to show. */
export function checkName(name: string, taken: string[]): string {
  const clean = name.split(/\s+/).filter(Boolean).join(" ");
  if (!clean) throw new Error("give the clock a name");
  if ([...clean].length > NAME_MAX) throw new Error(`a clock name has at most ${NAME_MAX} characters`);
  if (taken.some((t) => t.toLowerCase() === clean.toLowerCase())) throw new Error(`there is already a clock called "${clean}"`);
  return clean;
}

const sameWay = (a: ClockConfig, b: ClockConfig): boolean =>
  a.via === "ble" && b.via === "ble" ? a.deviceId === b.deviceId : a.via !== "ble" && b.via !== "ble" && a.host.toLowerCase() === b.host.toLowerCase();

/** The book with this entry added or, when it has a known id, replaced; the saved clock becomes the selected one when none was. */
export function saveEntry(book: ClockBook, entry: ClockEntry): ClockBook {
  const known = book.clocks.some((c) => c.id === entry.id);
  if (!known && book.clocks.length >= MAX_CLOCKS) throw new Error(`at most ${MAX_CLOCKS} clocks`);
  const twin = book.clocks.find((c) => c.id !== entry.id && sameWay(c.config, entry.config));
  if (twin) throw new Error(`this is already the clock "${twin.name}"`);
  const clocks = known ? book.clocks.map((c) => (c.id === entry.id ? { ...entry, paused: entry.paused ?? c.paused } : c)) : [...book.clocks, entry];
  return { clocks, selected: book.selected ?? entry.id };
}

export function removeEntry(book: ClockBook, id: string): ClockBook {
  const clocks = book.clocks.filter((c) => c.id !== id);
  return { clocks, selected: book.selected === id ? null : book.selected };
}

export function setPaused(book: ClockBook, id: string, paused: boolean): ClockBook {
  return { ...book, clocks: book.clocks.map((c) => (c.id === id ? { ...c, paused } : c)) };
}

export function selectEntry(book: ClockBook, id: string | null): ClockBook {
  return { ...book, selected: id !== null && book.clocks.some((c) => c.id === id) ? id : null };
}

function asConfig(data: any): ClockConfig | null {
  if (!data || typeof data !== "object" || typeof data.token !== "string" || !data.token) return null;
  const via = data.via === "ble" ? "ble" : "wifi";
  const config: ClockConfig = {
    via,
    host: typeof data.host === "string" ? data.host : "",
    token: data.token,
    deviceId: typeof data.deviceId === "string" && data.deviceId ? data.deviceId : undefined,
    deviceName: typeof data.deviceName === "string" && data.deviceName ? data.deviceName : undefined,
  };
  return via === "ble" ? (config.deviceId ? config : null) : config.host ? config : null;
}

/** The saved book from its text (damaged or unknown parts are left out, never an error). */
export function parseBook(text: string | null): ClockBook {
  let data: any;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    return EMPTY_BOOK;
  }
  const clocks: ClockEntry[] = [];
  for (const raw of Array.isArray(data?.clocks) ? data.clocks : []) {
    const config = asConfig(raw?.config);
    if (!config || typeof raw.id !== "string" || !raw.id || clocks.some((c) => c.id === raw.id)) continue;
    clocks.push({ id: raw.id, name: typeof raw.name === "string" && raw.name ? raw.name : defaultName(config, clocks.map((c) => c.name)), config, ...(raw.paused === true ? { paused: true } : {}) });
  }
  const selected = typeof data?.selected === "string" && clocks.some((c) => c.id === data.selected) ? data.selected : null;
  return { clocks, selected: selected ?? (clocks.length === 1 ? clocks[0].id : null) };
}

/** The book for an app that so far knew one clock. */
export function bookOfLegacy(config: ClockConfig | null): ClockBook {
  if (!config) return EMPTY_BOOK;
  const id = newId();
  return { clocks: [{ id, name: defaultName(config, []), config }], selected: id };
}
