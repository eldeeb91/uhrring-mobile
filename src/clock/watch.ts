import { ClockLink, LinkError } from "./link";
import {
  IdnInfo, ProtocolError, REPLY_PREFIX, WallTime, WeatherValues, boardSetLine, isReply, parseIdn, parseJsonReply, parseTimeReply,
  settingSetLine, timeSetLine, wallTimeOf, weatherSetLine, BoardRow,
} from "./protocol";

export const DEFAULT_TIMEOUT_MS = 5000;

/** The clock refused a command; the message is its own explanation. */
export class WatchError extends Error {}
export class WatchTimeout extends WatchError {}

/** The commands of a clock as methods, over any line link. One request at a time. */
export class Watch {
  private busy: Promise<unknown> = Promise.resolve();

  constructor(
    readonly link: ClockLink,
    private timeoutMs = DEFAULT_TIMEOUT_MS,
  ) {}

  close(): void {
    this.link.close();
  }

  /** Sends a command and returns the reply text after the '@ ' marker. Rejects with WatchError for ERR. */
  request(line: string, timeoutMs?: number): Promise<string> {
    const run = this.busy.then(() => this.exchange(line, timeoutMs ?? this.timeoutMs));
    this.busy = run.catch(() => undefined);
    return run;
  }

  private async exchange(line: string, timeoutMs: number): Promise<string> {
    this.link.drain();
    await this.link.writeLine(line);
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      const remaining = deadline - Date.now();
      if (remaining <= 0) throw new WatchTimeout(`no answer to ${line.split(" ", 1)[0]}`);
      const received = await this.link.readLine(remaining);
      if (received === null || !isReply(received)) continue; // nothing yet, or an ordinary log line of the clock
      const payload = received.slice(REPLY_PREFIX.length);
      if (payload.startsWith("ERR")) throw new WatchError(payload.slice(4) || "refused");
      return payload;
    }
  }

  // ---- reading ----

  async idn(): Promise<IdnInfo> {
    const info = parseIdn(await this.request("idn"));
    if (!info) throw new ProtocolError("this is not an UhrRing");
    return info;
  }

  async status(): Promise<Record<string, any>> {
    return parseJsonReply(await this.request("status", 5000), "STATUS");
  }

  async getTime(): Promise<{ time: string; source: string | null }> {
    return parseTimeReply(await this.request("time-get"));
  }

  async settings(): Promise<Record<string, any>> {
    return parseJsonReply(await this.request("settings-get"), "SETTINGS");
  }

  // ---- changing ----

  async setTime(moment: WallTime = wallTimeOf(new Date()), manual = false): Promise<void> {
    await this.request(timeSetLine(moment, manual));
  }

  /** Changes a setting. Resolves true when it only takes effect after a restart. */
  async setSetting(key: string, value: unknown): Promise<boolean> {
    return (await this.request(settingSetLine(key, value))).endsWith("restart");
  }

  async syncTime(): Promise<void> {
    await this.request("sync-time", 15000);
  }

  async pushWeather(values: Partial<WeatherValues>): Promise<void> {
    await this.request(weatherSetLine(values));
  }

  async clearWeather(): Promise<void> {
    await this.request("weather-clear");
  }

  async pushBoard(rows: BoardRow[], station = ""): Promise<void> {
    await this.request(boardSetLine(rows, station));
  }

  async clearBoard(): Promise<void> {
    await this.request("board-clear");
  }

  async reboot(): Promise<void> {
    await this.request("reboot");
  }
}

export { LinkError };
