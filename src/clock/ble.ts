import { ClockLink, LineQueue, LinkError } from "./link";
import { authenticate } from "./tcp";

export const SERVICE_UUID = "b7d2e5a0-3c41-4f6a-9d18-c20a6b5e0001";
export const RX_UUID = "b7d2e5a0-3c41-4f6a-9d18-c20a6b5e0002"; // the phone writes
export const TX_UUID = "b7d2e5a0-3c41-4f6a-9d18-c20a6b5e0003"; // the clock notifies

const WRITE_PIECE = 20; // the smallest ATT payload
const MAX_PIECE = 244;
const AUTH_MS = 8000;
const decoder = new TextDecoder("utf-8");

/** An open Bluetooth connection to a clock's GATT service, below the line protocol. */
export interface BleConnection {
  /** Bytes per write the connection agreed on. */
  readonly piece: number;
  write(data: Uint8Array, withResponse: boolean): Promise<void>;
  close(): void;
}

/** Connects to a device and subscribes to the clock's notifications; `onData` gets each piece, `onLost` is called once on a loss. */
export type BleOpener = (deviceId: string, onData: (data: Uint8Array) => void, onLost: (reason: string) => void) => Promise<BleConnection>;

/** Bytes per write for a connection that agreed an `mtu` (the ATT header takes 3 bytes). */
export const pieceFor = (mtu: number | null | undefined): number => Math.max(WRITE_PIECE, Math.min((mtu ?? 23) - 3, MAX_PIECE));

/**
 * The clock over Bluetooth LE: the protocol's text lines written to the RX characteristic, the answers notified in pieces on TX
 * (put together here). The first line is `auth <token>`, as on the network link.
 */
export class BleLink implements ClockLink {
  private queue = new LineQueue();
  private closed = false;
  private writes: Promise<unknown> = Promise.resolve();

  private constructor(private connection: BleConnection) {}

  static async connect(open: BleOpener, deviceId: string, token: string): Promise<BleLink> {
    let link: BleLink | null = null;
    const early: Uint8Array[] = [];
    let lost: string | null = null;
    const onData = (data: Uint8Array) => (link ? link.receive(data) : early.push(data));
    const onLost = (reason: string) => {
      if (link) link.lose(reason);
      else lost = reason;
    };
    let connection: BleConnection;
    try {
      connection = await open(deviceId, onData, onLost);
    } catch (e) {
      throw new LinkError(`cannot reach the clock by Bluetooth: ${e instanceof Error ? e.message : String(e)}`);
    }
    link = new BleLink(connection);
    early.forEach((d) => link!.receive(d));
    if (lost !== null) link.lose(lost);
    try {
      await authenticate(link, token, AUTH_MS);
    } catch (e) {
      link.close();
      throw e;
    }
    return link;
  }

  private receive(data: Uint8Array): void {
    this.queue.push(decoder.decode(data, { stream: true }));
  }

  private lose(reason: string): void {
    this.queue.fail(new LinkError(this.closed ? "closed" : reason));
  }

  /** Writes in order: a reply or a second command must never overtake an earlier piece. */
  private enqueue(work: () => Promise<void>): Promise<void> {
    const run = this.writes.then(work);
    this.writes = run.catch(() => undefined);
    return run.catch((e) => {
      throw new LinkError(`lost the Bluetooth connection: ${e instanceof Error ? e.message : String(e)}`);
    });
  }

  private async send(data: Uint8Array, withResponse: boolean): Promise<void> {
    const piece = this.connection.piece;
    for (let at = 0; at < data.length; at += piece) {
      await this.connection.write(data.subarray(at, at + piece), withResponse);
    }
  }

  writeLine(line: string): Promise<void> {
    return this.enqueue(() => this.send(new TextEncoder().encode(line + "\n"), true));
  }

  /** A firmware image: written without waiting for each piece to be acknowledged (the clock's own answers pace the sender). */
  writeRaw(data: Uint8Array): Promise<void> {
    return this.enqueue(() => this.send(data, false));
  }

  readLine(timeoutMs: number): Promise<string | null> {
    return this.queue.read(timeoutMs);
  }

  drain(): void {
    this.queue.clear();
  }

  close(): void {
    this.closed = true;
    try {
      this.connection.close();
    } catch {
      // already gone
    }
  }
}
