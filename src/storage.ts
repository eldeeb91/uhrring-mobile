import * as SecureStore from "expo-secure-store";
import { ClockConfig } from "./clock/config";
import { ClockBook, bookOfLegacy, parseBook } from "./clocks";
import { publish } from "./auto/prefs-bus";

const KEY = "uhrring.clock";
const BOOK_KEY = "uhrring.clocks";

/** The one clock older versions of the app knew (for the move to the list of clocks). */
export async function loadLegacyConfig(): Promise<ClockConfig | null> {
  try {
    const text = await SecureStore.getItemAsync(KEY);
    const data = text ? JSON.parse(text) : null;
    if (!data?.token) return null;
    const config: ClockConfig = {
      via: data.via === "ble" ? "ble" : "wifi",
      host: String(data.host ?? ""),
      token: String(data.token),
      deviceId: data.deviceId ? String(data.deviceId) : undefined,
      deviceName: data.deviceName ? String(data.deviceName) : undefined,
    };
    return config.via === "ble" ? (config.deviceId ? config : null) : config.host ? config : null;
  } catch {
    return null;
  }
}

/**
 * The clocks (address or Bluetooth device, token) and which one is selected. The tokens are passwords for the clocks, so the list
 * lives in the system's secure storage. `migrated` is true when it was made from the single clock of an older version.
 */
export async function loadBook(): Promise<{ book: ClockBook; migrated: boolean }> {
  try {
    const text = await SecureStore.getItemAsync(BOOK_KEY);
    if (text) return { book: parseBook(text), migrated: false };
  } catch {
    // unreadable: start from what an older version left, if anything
  }
  const book = bookOfLegacy(await loadLegacyConfig());
  if (book.clocks.length) await saveBook(book).catch(() => undefined);
  return { book, migrated: book.clocks.length > 0 };
}

export async function saveBook(book: ClockBook): Promise<void> {
  await SecureStore.setItemAsync(BOOK_KEY, JSON.stringify(book));
}

type PrefsKind = "board" | "weather";

/** The key of a clock's preferences (a secure-store key has only letters, digits, '.', '-' and '_'). */
const prefsKey = (kind: PrefsKind, clockId: string) => `uhrring.${kind}.${clockId.replace(/[^A-Za-z0-9._-]/g, "_")}`;

async function readPrefs<T extends object>(key: string): Promise<Partial<T> | null> {
  try {
    const text = await SecureStore.getItemAsync(key);
    const data = text ? JSON.parse(text) : null;
    return data && typeof data === "object" ? data : null;
  } catch {
    return null;
  }
}

async function writePrefs(kind: PrefsKind, clockId: string, prefs: object): Promise<void> {
  await SecureStore.setItemAsync(prefsKey(kind, clockId), JSON.stringify(prefs));
  publish(kind, clockId, { type: "prefs" }); // the automatic push of that clock takes them up at once
}

/** What the Trains screen keeps for a clock (the station, its filters, and whether the board is switched on). */
export const loadBoardPrefs = <T extends object>(clockId: string) => readPrefs<T>(prefsKey("board", clockId));
export const saveBoardPrefs = (clockId: string, prefs: object) => writePrefs("board", clockId, prefs);

/** What the Weather screen keeps for a clock (the city and whether the app pushes the weather by itself). */
export const loadWeatherPrefs = <T extends object>(clockId: string) => readPrefs<T>(prefsKey("weather", clockId));
export const saveWeatherPrefs = (clockId: string, prefs: object) => writePrefs("weather", clockId, prefs);

/** Forgets a removed clock's weather and board preferences. */
export async function removeClockPrefs(clockId: string): Promise<void> {
  for (const kind of ["weather", "board"] as const) await SecureStore.deleteItemAsync(prefsKey(kind, clockId)).catch(() => undefined);
}

/** Older versions kept one set of weather and board preferences: it goes to the given clock (once; the old keys are removed). */
export async function migrateGlobalPrefs(toClockId: string): Promise<void> {
  for (const kind of ["weather", "board"] as const) {
    const old = `uhrring.${kind}`;
    try {
      const text = await SecureStore.getItemAsync(old);
      if (text === null || text === undefined) continue;
      if ((await SecureStore.getItemAsync(prefsKey(kind, toClockId))) == null) await SecureStore.setItemAsync(prefsKey(kind, toClockId), text);
      await SecureStore.deleteItemAsync(old);
    } catch {
      // kept where it is: the next start tries again
    }
  }
}

const FIRMWARE_KEY = "uhrring.firmware";

/** What the Firmware screen keeps (the release repository's address and the channel; empty: the clock's own settings). */
export async function loadFirmwarePrefs<T extends object>(): Promise<Partial<T> | null> {
  try {
    const text = await SecureStore.getItemAsync(FIRMWARE_KEY);
    const data = text ? JSON.parse(text) : null;
    return data && typeof data === "object" ? data : null;
  } catch {
    return null;
  }
}

export async function saveFirmwarePrefs(prefs: object): Promise<void> {
  await SecureStore.setItemAsync(FIRMWARE_KEY, JSON.stringify(prefs));
}