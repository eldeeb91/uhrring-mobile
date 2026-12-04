import * as SecureStore from "expo-secure-store";
import { normaliseToken } from "./clock/protocol";

export interface ClockConfig {
  host: string;
  token: string;
}

const KEY = "uhrring.clock";

/** The clock's address and token. The token is a password for the clock, so it lives in the system's secure storage. */
export async function loadConfig(): Promise<ClockConfig> {
  try {
    const text = await SecureStore.getItemAsync(KEY);
    const data = text ? JSON.parse(text) : {};
    return { host: String(data.host ?? ""), token: String(data.token ?? "") };
  } catch {
    return { host: "", token: "" };
  }
}

/** Throws Error with a message fit to show when the address or token cannot be right. */
export function checkConfig(host: string, token: string): ClockConfig {
  const cleanHost = host.trim();
  if (!/^[A-Za-z0-9.\-]{1,100}$/.test(cleanHost)) {
    throw new Error("the clock's address is an IP address or a name such as ringuhr-02825c.local");
  }
  const cleanToken = normaliseToken(token);
  if (!cleanToken) throw new Error("enter the clock's token");
  return { host: cleanHost, token: cleanToken };
}

export async function saveConfig(config: ClockConfig): Promise<void> {
  await SecureStore.setItemAsync(KEY, JSON.stringify(config));
}
