import { normaliseToken } from "./protocol";

export interface ClockConfig {
  host: string;
  token: string;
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
