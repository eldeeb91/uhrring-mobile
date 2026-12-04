import * as SecureStore from "expo-secure-store";
import { ClockConfig } from "./clock/config";

const KEY = "uhrring.clock";

/** The clock's address and token. The token is a password for the clock, so it lives in the system's secure storage. */
export async function loadConfig(): Promise<ClockConfig | null> {
  try {
    const text = await SecureStore.getItemAsync(KEY);
    const data = text ? JSON.parse(text) : null;
    return data?.host && data?.token ? { host: String(data.host), token: String(data.token) } : null;
  } catch {
    return null;
  }
}

export async function saveConfig(config: ClockConfig): Promise<void> {
  await SecureStore.setItemAsync(KEY, JSON.stringify(config));
}
