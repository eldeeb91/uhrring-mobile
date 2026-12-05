import { normaliseToken } from "./protocol";

export interface ClockConfig {
  /** How the phone reaches the clock; an older saved configuration has no `via` and means Wi-Fi. */
  via?: "wifi" | "ble";
  /** Wi-Fi: the clock's address. Empty for Bluetooth. */
  host: string;
  token: string;
  /** Bluetooth: the platform's identifier of the clock and its name for display. */
  deviceId?: string;
  deviceName?: string;
}

/** Throws Error with a message fit to show when the clock chosen by Bluetooth or its token cannot be right. */
export function checkBleConfig(deviceId: string, deviceName: string, token: string): ClockConfig {
  if (!deviceId.trim()) throw new Error("search for the clock and pick it from the list");
  const cleanToken = normaliseToken(token);
  if (!cleanToken) throw new Error("enter the clock's token");
  return { via: "ble", host: "", token: cleanToken, deviceId: deviceId.trim(), deviceName: deviceName.trim() };
}

/** A bare name such as "ringuhr-02825c" is looked up as "ringuhr-02825c.local" (the clock's name on the local network). */
export function networkHost(host: string): string {
  return /^[A-Za-z][A-Za-z0-9-]*$/.test(host) ? `${host}.local` : host;
}

/** Throws Error with a message fit to show when the address or token cannot be right. */
export function checkConfig(host: string, token: string): ClockConfig {
  const cleanHost = host.trim();
  if (!/^[A-Za-z0-9.\-]{1,100}$/.test(cleanHost)) {
    throw new Error("the clock's address is an IP address or a name such as ringuhr-02825c.local");
  }
  const cleanToken = normaliseToken(token);
  if (!cleanToken) throw new Error("enter the clock's token");
  return { via: "wifi", host: cleanHost, token: cleanToken };
}
