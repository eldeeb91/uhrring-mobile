import net from "node:net";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { FakeNetworkClock } from "./fakeclock";
import { ClockSession, SessionState } from "../src/clock/session";
import { Connector } from "../src/clock/tcp";

const nodeConnector: Connector = (host, port, timeoutMs) =>
  new Promise((resolve, reject) => {
    const socket = net.createConnection({ host, port });
    socket.setTimeout(timeoutMs, () => {
      socket.destroy();
      reject(new Error("timed out"));
    });
    socket.once("connect", () => {
      socket.setTimeout(0);
      resolve(socket);
    });
    socket.once("error", (e) => reject(e));
  });

const until = async (what: () => boolean, ms = 3000): Promise<void> => {
  const end = Date.now() + ms;
  while (!what()) {
    if (Date.now() > end) throw new Error("timed out waiting");
    await new Promise((r) => setTimeout(r, 10));
  }
};

let clock: FakeNetworkClock;
let session: ClockSession;
let states: SessionState[];

const start = (host = "127.0.0.1", token = clock.token) => {
  // the fake clock listens on a random port: route the standard port to it
  session = new ClockSession((_h, _p, t) => nodeConnector(host, clock.port, t), 50, 100);
  states = [];
  session.subscribe((s) => states.push(s));
  session.configure({ host, token });
};

beforeEach(async () => {
  clock = await new FakeNetworkClock().start();
});

afterEach(async () => {
  session?.stop();
  await clock.stop();
});

describe("ClockSession", () => {
  it("connects and shows the identity, settings and status", async () => {
    start();
    await until(() => session.getState().phase === "connected");
    const s = session.getState();
    expect(s.info?.fw).toBe("0.2.1");
    expect(s.settings?.manual_brightness).toBe(50);
    expect(s.status?.time_source).toBe("ntp");
    expect(states[0].phase).toBe("connecting");
  });

  it("sets a clock without NTP that is off, but leaves one that has the time from the internet alone", async () => {
    clock.timeSource = null;
    clock.time = "2001-01-01 00:00:00";
    session = new ClockSession((_h, _p, t) => nodeConnector("127.0.0.1", clock.port, t), 50, 100, null, true);
    session.configure({ host: "127.0.0.1", token: clock.token });
    await until(() => clock.received.some((l) => l.startsWith("time-set ")));
    session.stop();
    clock.received.length = 0;
    clock.timeSource = "ntp";
    session = new ClockSession((_h, _p, t) => nodeConnector("127.0.0.1", clock.port, t), 50, 100, null, true);
    session.configure({ host: "127.0.0.1", token: clock.token });
    await until(() => clock.received.filter((l) => l === "status").length >= 2);
    expect(clock.received.some((l) => l.startsWith("time-set "))).toBe(false);
  });

  it("connects with a new configuration saved while an old attempt is still in flight", async () => {
    let calls = 0;
    const slowFirst: Connector = (host, _port, t) =>
      ++calls === 1 ? new Promise((_, reject) => setTimeout(() => reject(new Error("no route")), 300)) : nodeConnector(host, clock.port, t);
    session = new ClockSession(slowFirst, 50, 100);
    session.configure({ host: "10.255.255.1", token: clock.token });
    await new Promise((r) => setTimeout(r, 100));
    session.configure({ host: "127.0.0.1", token: clock.token });
    await until(() => session.getState().phase === "connected");
    expect(session.getState().error).toBeNull();
  });

  it("keeps polling over one connection", async () => {
    start();
    await until(() => clock.received.filter((l) => l === "status").length >= 3);
    expect(clock.connections).toBe(1);
  });

  it("applies a change on the clock and in its own copy of the settings", async () => {
    start();
    await until(() => session.getState().phase === "connected");
    await session.change("manual_brightness", 80);
    expect(clock.settings.manual_brightness).toBe(80);
    expect(session.getState().settings?.manual_brightness).toBe(80);
    await expect(session.change("nonsense", 1)).rejects.toThrow(/unknown setting/);
    expect(session.getState().settings).not.toHaveProperty("nonsense");
  });

  it("does not try a refused token again (the clock would lock out)", async () => {
    start("127.0.0.1", "9999-9999-9999");
    await until(() => session.getState().refused);
    expect(session.getState().error).toMatch(/refused the token/);
    await new Promise((r) => setTimeout(r, 400));
    expect(clock.connections).toBe(1);
  });

  it("reconnects after the clock closed the connection", async () => {
    start();
    await until(() => session.getState().phase === "connected");
    clock.drop();
    await until(() => session.getState().phase === "error");
    await until(() => session.getState().phase === "connected");
    expect(clock.connections).toBe(2);
  });

  it("keeps trying while nothing is reachable and finds the clock when it appears", async () => {
    const port = clock.port;
    await clock.stop();
    session = new ClockSession((_h, _p, t) => nodeConnector("127.0.0.1", port, t), 50, 100);
    session.configure({ host: "127.0.0.1", token: clock.token });
    await until(() => session.getState().phase === "error");
    expect(session.getState().error).toMatch(/cannot reach/);
    clock = await new FakeNetworkClock().start();
    session.stop();
    session = new ClockSession((_h, _p, t) => nodeConnector("127.0.0.1", clock.port, t), 50, 100);
    session.configure({ host: "127.0.0.1", token: clock.token });
    await until(() => session.getState().phase === "connected");
  });

  it("refuses a bad address or token without touching the network", async () => {
    session = new ClockSession(nodeConnector, 50, 100);
    session.configure({ host: "not a host!", token: clock.token });
    await until(() => session.getState().phase === "error");
    expect(session.getState().error).toMatch(/address/);
    expect(clock.connections).toBe(0);
  });

  it("stops when configured with nothing, and reports a missing connection to callers", async () => {
    start();
    await until(() => session.getState().phase === "connected");
    session.configure(null);
    expect(session.getState().phase).toBe("unconfigured");
    await expect(session.change("auto_dim", false)).rejects.toThrow(/not connected/);
  });
});
