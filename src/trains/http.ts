import { DeparturesError } from "./types";

export type FetchFn = typeof fetch;

const MAX_REPLY = 2_000_000;
const TIMEOUT_MS = 25_000;

/** Reads a JSON reply with the global fetch (or an injected one). One slow answer is asked again; other failures are not repeated. */
export async function fetchJson(fetchFn: FetchFn, url: string, init: RequestInit = {}, timeoutMs = TIMEOUT_MS, attempts = 2): Promise<unknown> {
  for (let attempt = 1; ; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetchFn(url, { ...init, signal: controller.signal, headers: { Accept: "application/json", ...(init.headers as Record<string, string>) } });
      if (!response.ok) throw new DeparturesError(`the timetable answered with HTTP ${response.status}`);
      const text = await response.text();
      if (text.length > MAX_REPLY) throw new DeparturesError("the timetable answered with too much data");
      try {
        return JSON.parse(text);
      } catch {
        throw new DeparturesError("the timetable did not answer with JSON");
      }
    } catch (e) {
      if (e instanceof DeparturesError) throw e;
      const slow = controller.signal.aborted;
      if (slow && attempt < attempts) continue;
      const why = slow ? "timed out" : e instanceof Error ? e.message : String(e);
      throw new DeparturesError(`the timetable cannot be reached: ${why}`);
    } finally {
      clearTimeout(timer);
    }
  }
}

export const queryString = (params: Record<string, string | number>): string =>
  Object.entries(params).map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`).join("&");
