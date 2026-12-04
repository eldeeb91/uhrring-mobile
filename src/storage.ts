import * as SecureStore from "expo-secure-store";
import { ClockConfig } from "./clock/config";

const KEY = "uhrring.clock";

/**
 * The clock's address (Wi-Fi), its Bluetooth device and the token, and which of the two is in use. Both ways are kept, so switching
 * from one to the other does not forget the other. The token is a password for the clock, so it lives in the system's secure storage.
 */
export async function loadConfig(): Promise<ClockConfig | null> {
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

export async function saveConfig(config: ClockConfig): Promise<void> {
  await SecureStore.setItemAsync(KEY, JSON.stringify(config));
}

const BOARD_KEY = "uhrring.board";

/** What the Trains screen keeps (the station, its filters, and whether the board is switched on). */
export async function loadBoardPrefs<T extends object>(): Promise<Partial<T> | null> {
  try {
    const text = await SecureStore.getItemAsync(BOARD_KEY);
    const data = text ? JSON.parse(text) : null;
    return data && typeof data === "object" ? data : null;
  } catch {
    return null;
  }
}

export async function saveBoardPrefs(prefs: object): Promise<void> {
  await SecureStore.setItemAsync(BOARD_KEY, JSON.stringify(prefs));
}

const WEATHER_KEY = "uhrring.weather";

/** What the Weather screen keeps (the city and whether the app pushes the weather by itself). */
export async function loadWeatherPrefs<T extends object>(): Promise<Partial<T> | null> {
  try {
    const text = await SecureStore.getItemAsync(WEATHER_KEY);
    const data = text ? JSON.parse(text) : null;
    return data && typeof data === "object" ? data : null;
  } catch {
    return null;
  }
}

export async function saveWeatherPrefs(prefs: object): Promise<void> {
  await SecureStore.setItemAsync(WEATHER_KEY, JSON.stringify(prefs));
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