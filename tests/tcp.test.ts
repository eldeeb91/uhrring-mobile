import net from "node:net";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { FakeNetworkClock } from "./fakeclock";
import { LinkError } from "../src/clock/link";
import { Connector, TcpLink } from "../src/clock/tcp";
import { Watch, WatchError, WatchTimeout } from "../src/clock/watch";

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

let clock: FakeNetworkClock;
const links: TcpLink[] = [];

const connect = async (token = clock.token): Promise<TcpLink> => {
  const link = await TcpLink.connect(nodeConnector, "127.0.0.1", token, clock.port, 2000);
  links.push(link);
  return link;
};

beforeEach(async () => {
  clock = await new FakeNetworkClock().start();
});

afterEach(async () => {
  links.splice(0).forEach((l) => l.close());
  await clock.stop();
});

describe("TcpLink and Watch against a clock on a real socket", () => {
  it("talks to the clock after authenticating", async () => {
    const watch = new Watch(await connect());
    expect((await watch.idn()).fw).toBe("0.2.1");
    expect((await watch.status()).wifi.ip).toBe("10.10.0.203");
    expect(await watch.getTime()).toEqual({ time: "2026-12-04 12:00:00", source: "ntp" });
  });

  it("changes a setting and reads it back", async () => {
    const watch = new Watch(await connect());
    expect(await watch.setSetting("manual_brightness", 80)).toBe(false);
    expect((await watch.settings()).manual_brightness).toBe(80);
    await expect(watch.setSetting("nonsense", 1)).rejects.toThrow(WatchError);
  });

  it("skips the clock's ordinary log lines", async () => {
    clock.noise = true;
    const watch = new Watch(await connect());
    expect((await watch.idn()).name).toBe("UhrRing");
  });

  it("refuses a wrong token in words", async () => {
    await expect(connect("9999-9999-9999")).rejects.toThrow(/refused the token/);
  });

  it("says when nothing listens", async () => {
    const port = clock.port;
    await clock.stop();
    await expect(TcpLink.connect(nodeConnector, "127.0.0.1", clock.token, port, 1000)).rejects.toThrow(/cannot reach 127.0.0.1/);
    clock = await new FakeNetworkClock().start(); // for afterEach
  });

  it("gives up when the connector never answers", async () => {
    const hangs: Connector = () => new Promise(() => {});
    await expect(TcpLink.connect(hangs, "10.0.0.9", clock.token, 8265, 50)).rejects.toThrow(/cannot reach 10.0.0.9: no answer/);
  });

  it("reports a closed connection but not a quiet one", async () => {
    const link = await connect();
    expect(await link.readLine(100)).toBeNull();
    clock.drop();
    await expect(link.readLine(2000)).rejects.toThrow(/closed the connection/);
  });

  it("lets the newest client take the clock from the first", async () => {
    const first = await connect();
    const second = await connect();
    await expect(first.readLine(2000)).rejects.toThrow(LinkError);
    expect((await new Watch(second).idn()).name).toBe("UhrRing");
  });

  it("times out when the clock does not answer", async () => {
    const watch = new Watch(await connect(), 200);
    await expect(watch.request("unanswered-but-known")).rejects.toThrow(WatchError); // the fake answers ERR unknown command
    clock.received.length = 0;
    const silent = new Watch({ writeLine: async () => undefined, readLine: async () => null, drain: () => undefined, close: () => undefined }, 100);
    await expect(silent.idn()).rejects.toThrow(WatchTimeout);
  });

  it("runs requests one at a time", async () => {
    const watch = new Watch(await connect());
    const [idn, status, time] = await Promise.all([watch.idn(), watch.status(), watch.getTime()]);
    expect([idn.name, status.time_source, time.source]).toEqual(["UhrRing", "ntp", "ntp"]);
  });
});
