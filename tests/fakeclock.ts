import { createHash } from "node:crypto";
import net from "node:net";

/** A clock behind a real TCP socket on this PC with the clock's network rules: `auth <token>` first, one client, newest wins. */
export class FakeNetworkClock {
  settings: Record<string, unknown> = { auto_dim: true, manual_brightness: 50, timezone_offset: 1 };
  received: string[] = [];
  connections = 0;
  noise = false;
  time = "2026-12-04 12:00:00";
  timeSource: string | null = "ntp";
  /** Firmware push (OTA) mode: set `otaRefuse` or `otaFinalError` to make it fail, `otaSilent` to never acknowledge. */
  otaRefuse: string | null = null;
  otaFinalError: string | null = null;
  otaSilent = false;
  otaInstalled: Buffer | null = null;
  otaMaxAhead = 0; // the most unacknowledged bytes the clock ever held
  private ota: { size: number; sha: string; data: Buffer; acked: number } | null = null;
  private server: net.Server;
  private client: net.Socket | null = null;
  port = 0;

  constructor(readonly token = "0123-4567-89ab") {
    this.server = net.createServer((socket) => this.accept(socket));
  }

  async start(): Promise<this> {
    await new Promise<void>((resolve) => this.server.listen(0, "127.0.0.1", resolve));
    this.port = (this.server.address() as net.AddressInfo).port;
    return this;
  }

  /** The clock closes the connection (another client took it, or it was idle too long). */
  drop(): void {
    this.client?.destroy();
    this.client = null;
  }

  async stop(): Promise<void> {
    this.drop();
    await new Promise<void>((resolve) => this.server.close(() => resolve()));
  }

  private accept(socket: net.Socket): void {
    this.connections++;
    this.client?.destroy();
    this.client = socket;
    let buffer = "";
    let authenticated = false;
    socket.on("error", () => undefined);
    socket.on("data", (chunk) => {
      if (authenticated && this.ota) {
        this.receiveRaw(socket, Buffer.from(chunk));
        return;
      }
      buffer += chunk.toString("utf8");
      for (let end = buffer.indexOf("\n"); end >= 0; end = buffer.indexOf("\n")) {
        const line = buffer.slice(0, end).trim();
        buffer = buffer.slice(end + 1);
        if (!authenticated) {
          authenticated = line === "auth " + this.token;
          socket.write(authenticated ? "@ OK\n" : "@ ERR authenticate first: auth <token>\n");
          if (!authenticated) socket.end();
          continue;
        }
        this.received.push(line);
        if (this.noise) socket.write("I (1234) uhrring: heap 123456 bytes free\n");
        const reply = this.handle(line);
        if (reply) socket.write(reply + "\n");
      }
    });
  }

  /** The raw bytes of a firmware push: acknowledged every 2048 bytes, checked at the end. */
  private receiveRaw(socket: net.Socket, chunk: Buffer): void {
    const ota = this.ota!;
    ota.data = Buffer.concat([ota.data, chunk.subarray(0, ota.size - ota.data.length)]);
    this.otaMaxAhead = Math.max(this.otaMaxAhead, ota.data.length - ota.acked);
    if (ota.data.length >= ota.size) {
      this.ota = null;
      if (this.otaFinalError) socket.write(`@ ERR ${this.otaFinalError}\n`);
      else if (createHash("sha256").update(ota.data).digest("hex") !== ota.sha) socket.write("@ ERR the checksum does not match\n");
      else {
        this.otaInstalled = ota.data;
        socket.write("@ OK ota-done\n");
      }
    } else if (!this.otaSilent && ota.data.length - ota.acked >= 2048) {
      ota.acked = ota.data.length;
      socket.write(`@ OTA ${ota.acked}\n`);
    }
  }

  /** The reply line to a command line (null: none). Used by the Bluetooth fake as well. */
  handle(line: string): string | null {
    const [name, ...rest] = line.split(" ");
    const args = rest.join(" ");
    switch (name) {
      case "update":
        return "@ OK checking";
      case "ota-begin": {
        const [size, sha] = args.split(" ");
        if (!/^\d+$/.test(size ?? "") || !/^[0-9a-f]{64}$/.test(sha ?? "")) return "@ ERR usage: ota-begin SIZE SHA256";
        if (this.otaRefuse) return `@ ERR ${this.otaRefuse}`;
        this.ota = { size: Number(size), sha, data: Buffer.alloc(0), acked: 0 };
        this.otaMaxAhead = 0;
        return "@ OK ota-ready 2048 3072";
      }
      case "idn":
        return `@ IDN UhrRing,ESP32-C3,fw=0.2.1,id=${this.token.replace(/-/g, "").toUpperCase()},display=epd`;
      case "status":
        return "@ STATUS " + JSON.stringify({ time: this.time, time_source: this.timeSource, brightness: 0.5, wifi: { ip: "10.10.0.203" } });
      case "settings-get":
        return "@ SETTINGS " + JSON.stringify(this.settings);
      case "settings-set": {
        const [key, ...value] = args.split(" ");
        if (!(key in this.settings)) return `@ ERR unknown setting: ${key}`;
        this.settings[key] = JSON.parse(value.join(" "));
        return "@ OK";
      }
      case "time-get":
        return "@ TIME 2026-12-04 12:00:00 source=ntp";
      case "time-set":
        return "@ OK";
      default:
        return `@ ERR unknown command: ${name}`;
    }
  }
}
