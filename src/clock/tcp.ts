import { ClockLink, LineQueue, LinkError } from "./link";
import { NETWORK_PORT, REPLY_PREFIX } from "./protocol";

/** The clock said no to the token. Trying again with the same token only runs into the clock's lock-out. */
export class AuthRefused extends LinkError {}

/** What a TCP socket has to offer; react-native-tcp-socket and node:net both fit. */
export interface RawSocket {
  write(data: string | Uint8Array): unknown;
  on(event: "data", listener: (data: string | Uint8Array) => void): unknown;
  on(event: "error", listener: (error: Error) => void): unknown;
  on(event: "close", listener: () => void): unknown;
  destroy(): unknown;
}

/** Opens a connection; rejects (with a message fit to show) when the clock cannot be reached. */
export type Connector = (host: string, port: number, timeoutMs: number) => Promise<RawSocket>;

const AUTH_MS = 6000;
const decoder = new TextDecoder("utf-8");

/** Sends `auth <token>` and checks the answer; the first line of every network or Bluetooth connection. */
export async function authenticate(link: ClockLink, token: string, waitMs = AUTH_MS): Promise<void> {
  await link.writeLine("auth " + token.trim());
  const reply = await link.readLine(waitMs);
  if (reply === REPLY_PREFIX + "OK") return;
  if (reply === null) throw new LinkError("the clock did not answer the token");
  if (reply.includes("ERR")) {
    throw new AuthRefused("the clock refused the token (after a few wrong ones it locks out for a while)");
  }
  throw new LinkError("that is not the clock's network port");
}

/**
 * The clock over its network connection (TCP port 8265): the same lines as over USB after `auth <token>`.
 * The clock accepts ONE network client at a time and the newest wins, so Home Assistant and this app push each other out.
 */
export class TcpLink implements ClockLink {
  private queue = new LineQueue();
  private closed = false;

  private constructor(private socket: RawSocket) {
    socket.on("data", (data) => this.queue.push(typeof data === "string" ? data : decoder.decode(data, { stream: true })));
    socket.on("error", (e) => this.queue.fail(new LinkError(`lost the connection: ${e.message}`)));
    socket.on("close", () =>
      this.queue.fail(
        new LinkError(this.closed ? "closed" : "the clock closed the connection (another client, such as Home Assistant, may have taken it)"),
      ),
    );
  }

  static async connect(connector: Connector, host: string, token: string, port = NETWORK_PORT, connectMs = 6000): Promise<TcpLink> {
    let socket: RawSocket;
    let timer: ReturnType<typeof setTimeout> | undefined;
    // The native connect timeout is not honoured everywhere (iOS), so enforce one here too.
    const expired = new Promise<never>((_, reject) => {
      timer = setTimeout(
        () => reject(new Error(`no answer after ${Math.round(connectMs / 1000)} s (is the clock on this Wi-Fi? on iPhone, is Local Network allowed for UhrRing?)`)),
        connectMs + 1000,
      );
    });
    try {
      socket = await Promise.race([connector(host, port, connectMs), expired]);
    } catch (e) {
      throw new LinkError(`cannot reach ${host}: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      clearTimeout(timer);
    }
    const link = new TcpLink(socket);
    try {
      await link.authenticate(token);
    } catch (e) {
      link.close();
      throw e;
    }
    return link;
  }

  private async authenticate(token: string): Promise<void> {
    await authenticate(this, token);
  }

  async writeLine(line: string): Promise<void> {
    this.send(line + "\n");
  }

  async writeRaw(data: Uint8Array): Promise<void> {
    this.send(data);
  }

  private send(data: string | Uint8Array): void {
    try {
      this.socket.write(data);
    } catch (e) {
      throw new LinkError(`lost the connection: ${e instanceof Error ? e.message : String(e)}`);
    }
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
      this.socket.destroy();
    } catch {
      // already gone
    }
  }
}
