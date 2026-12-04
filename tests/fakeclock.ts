import net from "node:net";

/** A clock behind a real TCP socket on this PC with the clock's network rules: `auth <token>` first, one client, newest wins. */
export class FakeNetworkClock {
  settings: Record<string, unknown> = { auto_dim: true, manual_brightness: 50, timezone_offset: 1 };
  received: string[] = [];
  connections = 0;
  noise = false;
  time = "2026-12-04 12:00:00";
  timeSource: string | null = "ntp";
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

  /** The reply line to a command line (null: none). Used by the Bluetooth fake as well. */
  handle(line: string): string | null {
    const [name, ...rest] = line.split(" ");
    const args = rest.join(" ");
    switch (name) {
      case "idn":
        return "@ IDN UhrRing,ESP32-C3,fw=0.2.1,id=ABCDEF,display=epd";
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
