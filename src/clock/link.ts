import { REPLY_PREFIX } from "./protocol";

/** A line based connection to the clock. Same shape as the Python links (USB, Bluetooth, network). */
export interface ClockLink {
  writeLine(line: string): Promise<void>;
  /** Raw bytes without a line ending, for a firmware image. Only links that can carry them have it. */
  writeRaw?(data: Uint8Array): Promise<void>;
  /** The next complete line without its line ending, or null when none arrived in `timeoutMs`. Rejects when the connection has gone. */
  readLine(timeoutMs: number): Promise<string | null>;
  drain(): void;
  close(): void;
}

export class LinkError extends Error {}

/** Turns received text into lines and lets a reader wait for the next one. */
export class LineQueue {
  private lines: string[] = [];
  private partial = "";
  private waiter: (() => void) | null = null;
  private failure: LinkError | null = null;

  push(text: string): void {
    this.partial += text;
    let end = this.partial.indexOf("\n");
    while (end >= 0) {
      this.lines.push(this.partial.slice(0, end).replace(/\r$/, ""));
      this.partial = this.partial.slice(end + 1);
      end = this.partial.indexOf("\n");
    }
    this.wake();
  }

  /** The connection ended: lines already received can still be read, then readLine rejects. */
  fail(error: LinkError): void {
    this.failure ??= error;
    this.wake();
  }

  clear(): void {
    this.lines = [];
    this.partial = "";
  }

  private wake(): void {
    const waiter = this.waiter;
    this.waiter = null;
    waiter?.();
  }

  async read(timeoutMs: number): Promise<string | null> {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      const line = this.lines.shift();
      if (line !== undefined) return line;
      if (this.failure) throw this.failure;
      const remaining = deadline - Date.now();
      if (remaining <= 0) return null;
      await new Promise<void>((resolve) => {
        const timer = setTimeout(() => {
          this.waiter = null;
          resolve();
        }, remaining);
        this.waiter = () => {
          clearTimeout(timer);
          resolve();
        };
      });
    }
  }
}

export const isClockReply = (line: string): boolean => line.startsWith(REPLY_PREFIX);
