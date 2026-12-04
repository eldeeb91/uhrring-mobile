import { ClockLink, LinkError } from "./link";
import { checkImage } from "./firmware";
import {
  IdnInfo, ProtocolError, REPLY_PREFIX, WallTime, WeatherValues, boardSetLine, isReply, parseIdn, parseJsonReply, parseTimeReply,
  settingSetLine, timeSetLine, wallTimeOf, weatherSetLine, BoardRow,
} from "./protocol";
import { sha256Hex } from "./sha256";

export const DEFAULT_TIMEOUT_MS = 5000;

/** The clock refused a command; the message is its own explanation. */
export class WatchError extends Error {}
export class WatchTimeout extends WatchError {}

export interface FirmwareOptions {
  stallMs?: number; // no acknowledgement for this long while sending: give up (20 s)
  finishMs?: number; // no answer for this long after the last byte: give up (60 s)
  chunk?: number; // bytes per write (1024)
  sha256?: string; // the image's checksum when the caller has it already
}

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

  /** Starts the clock's own firmware update check (it needs the clock's internet). The clock restarts when it installs one. */
  async update(): Promise<void> {
    await this.request("update");
  }

  /**
   * Sends a firmware image, which the clock checks, installs and restarts with (the old firmware comes back by itself when the
   * new one does not run well). Only over Bluetooth or Wi-Fi, the links that carry raw bytes. `progress(done, total)` is called
   * as the clock acknowledges bytes. The whole transfer holds the request queue, so the session's status polling waits and
   * cannot disturb it. Rejects with WatchError (the clock's reason, or a stall) or the link's own error.
   */
  async pushFirmware(image: Uint8Array, progress?: (done: number, total: number) => void, options: FirmwareOptions = {}): Promise<void> {
    checkImage(image);
    const writeRaw = this.link.writeRaw?.bind(this.link);
    if (!writeRaw) throw new WatchError("a firmware update goes over Bluetooth or Wi-Fi: set the connection to one of them, or unplug the cable");
    const { stallMs = 20000, finishMs = 60000, chunk = 1024 } = options;
    const digest = options.sha256 ?? sha256Hex(image);
    const run = this.busy.then(async () => {
      const total = image.length;
      const reply = await this.exchange(`ota-begin ${total} ${digest}`, 15000);
      const ready = /^OK ota-ready (\d+) (\d+)$/.exec(reply);
      if (!ready) throw new WatchError(`unexpected answer to ota-begin: ${reply.slice(0, 60)}`);
      const maxInflight = Number(ready[2]);
      let sent = 0;
      let acked = 0;
      let progressAt = Date.now();
      for (;;) {
        const canSend = sent < total && sent - acked < maxInflight;
        const line = await this.link.readLine(canSend ? 0 : Math.min(500, stallMs));
        if (line !== null) {
          if (!isReply(line)) continue;
          const payload = line.slice(REPLY_PREFIX.length);
          if (payload.startsWith("ERR")) throw new WatchError(payload.slice(4) || "the clock refused the image");
          if (payload === "OK ota-done") {
            progress?.(total, total);
            return;
          }
          const counted = /^OTA (\d+)$/.exec(payload);
          if (counted && Number(counted[1]) > acked) {
            acked = Number(counted[1]);
            progressAt = Date.now();
            progress?.(acked, total);
          }
          continue;
        }
        if (canSend) {
          const n = Math.min(chunk, total - sent, maxInflight - (sent - acked));
          await writeRaw(image.subarray(sent, sent + n));
          sent += n;
          continue;
        }
        if (Date.now() - progressAt > (sent >= total ? finishMs : stallMs)) {
          throw new WatchTimeout(`the clock stopped answering during the firmware update (${acked} of ${total} bytes)`);
        }
      }
    });
    this.busy = run.catch(() => undefined);
    return run;
  }
}

export { LinkError };
