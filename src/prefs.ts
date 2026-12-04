import * as SecureStore from "expo-secure-store";

/** Small settings of the app itself (not of the clock), kept as JSON under one key each. Not secret, but the store is already there. */
export async function loadPref<T>(key: string, fallback: T): Promise<T> {
  try {
    const text = await SecureStore.getItemAsync("uhrring." + key);
    return text ? (JSON.parse(text) as T) : fallback;
  } catch {
    return fallback;
  }
}

export async function savePref(key: string, value: unknown): Promise<void> {
  await SecureStore.setItemAsync("uhrring." + key, JSON.stringify(value));
}
