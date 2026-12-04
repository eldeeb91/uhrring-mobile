import net from "node:net";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ClockHub } from "../src/clock/hub";
import { ClockSession } from "../src/clock/session";
import { Connector } from "../src/clock/tcp";
import { EMPTY_BOOK, bookOfLegacy, checkName, defaultName, describeVia, parseBook, removeEntry, saveEntry, selectEntry } from "../src/clocks";
import { FakeNetworkClock } from "./fakeclock";

const wifi = (host: string, token = "0123-4567-89ab") => ({ via: "wifi" as const, host, token });
const ble = (deviceId: string, deviceName = "RingUhr-1") => ({ via: "ble" as const, host: "", token: "0123-4567-89ab", deviceId, deviceName });

describe("the list of clocks", () => {
  it("adds, replaces, selects and removes", () => {
    let book = saveEntry(EMPTY_BOOK, { id: "a", name: "Office", config: wifi("10.0.0.1") });
    expect(book.selected).toBe("a"); // the first clock is selected by itself
    book = saveEntry(book, { id: "b", name: "Home", config: ble("AA:BB") });
    expect(book.selected).toBe("a");
    book = saveEntry(book, { id: "b", name: "Home 2", config: ble("AA:BB") });
    expect(book.clocks.map((c) => c.name)).toEqual(["Office", "Home 2"]);
    expect(selectEntry(book, "b").selected).toBe("b");
    expect(selectEntry(book, "nope").selected).toBeNull();
    expect(removeEntry(selectEntry(book, "b"), "b")).toMatchObject({ selected: null, clocks: [{ id: "a" }] });
  });

  it("refuses the same clock twice (same address or same Bluetooth device)", () => {
    const book = saveEntry(EMPTY_BOOK, { id: "a", name: "Office", config: wifi("10.0.0.1") });
    expect(() => saveEntry(book, { id: "b", name: "Again", config: wifi("10.0.0.1") })).toThrow(/already the clock "Office"/);
    const withBle = saveEntry(book, { id: "c", name: "Desk", config: ble("AA:BB") });
    expect(() => saveEntry(withBle, { id: "d", name: "Desk 2", config: ble("AA:BB") })).toThrow(/already the clock "Desk"/);
  });

  it("names clocks and keeps names apart", () => {
    expect(defaultName(wifi("10.0.0.1"), [])).toBe("10.0.0.1");
    expect(defaultName(ble("AA", "RingUhr-1"), ["RingUhr-1"])).toBe("RingUhr-1 2");
    expect(checkName("  My   clock ", [])).toBe("My clock");
    expect(() => checkName("my clock", ["My Clock"])).toThrow(/already/);
    expect(() => checkName(" ", [])).toThrow(/name/);
    expect(describeVia(wifi("10.0.0.1"))).toBe("Wi-Fi 10.0.0.1");
    expect(describeVia(ble("AA"))).toBe("Bluetooth");
  });

  it("reads a saved list, leaving out what is damaged", () => {
    const text = JSON.stringify({
      selected: "gone",
      clocks: [
        { id: "a", name: "Office", config: wifi("10.0.0.1") },
        { id: "a", name: "Dup", config: wifi("10.0.0.2") },
        { id: "b", config: ble("AA:BB") },
        { id: "c", name: "No token", config: { via: "wifi", host: "10.0.0.3", token: "" } },
      ],
    });
    const book = parseBook(text);
    expect(book.clocks.map((c) => [c.id, c.name])).toEqual([["a", "Office"], ["b", "RingUhr-1"]]);
    expect(book.selected).toBeNull();
    expect(parseBook("not json")).toEqual(EMPTY_BOOK);
    expect(parseBook(JSON.stringify({ clocks: [{ id: "a", name: "Only", config: wifi("10.0.0.1") }] })).selected).toBe("a");
  });

  it("makes a one clock list from what an older version saved", () => {
    const book = bookOfLegacy(wifi("10.10.0.203"));
    expect(book.clocks).toHaveLength(1);
    expect(book.clocks[0]).toMatchObject({ name: "10.10.0.203", config: { host: "10.10.0.203" } });
    expect(book.selected).toBe(book.clocks[0].id);
    expect(bookOfLegacy(null)).toEqual(EMPTY_BOOK);
  });
});

const nodeConnector = (clocks: Record<string, FakeNetworkClock>): Connector => (host, _port, timeoutMs) =>
  new Promise((resolve, reject) => {
    const target = clocks[host];
    if (!target) return reject(new Error("no route"));
    const socket = net.createConnection({ host: "127.0.0.1", port: target.port });
    socket.setTimeout(timeoutMs, () => {
      socket.destroy();
      reject(new Error("timed out"));
    });
    socket.once("connect", () => {
      socket.setTimeout(0);
      resolve(socket);
    });
    socket.once("error", reject);
  });

const until = async (what: () => boolean, ms = 3000): Promise<void> => {
  const end = Date.now() + ms;
  while (!what()) {
    if (Date.now() > end) throw new Error("timed out waiting");
    await new Promise((r) => setTimeout(r, 10));
  }
};

describe("ClockHub and the connections of several clocks", () => {
  let one: FakeNetworkClock;
  let two: FakeNetworkClock;
  let hub: ClockHub;

  beforeEach(async () => {
    one = await new FakeNetworkClock("1111-1111-1111").start();
    two = await new FakeNetworkClock("2222-2222-2222").start();
    const connector = nodeConnector({ "clock-one": one, "clock-two": two });
    hub = new ClockHub(() => new ClockSession(connector, 50, 100));
  });
  afterEach(async () => {
    hub.stopAll();
    await one.stop();
    await two.stop();
  });

  it("connects every clock at once, each with its own token", async () => {
    let book = saveEntry(EMPTY_BOOK, { id: "1", name: "One", config: wifi("clock-one", "1111-1111-1111") });
    book = saveEntry(book, { id: "2", name: "Two", config: wifi("clock-two", "2222-2222-2222") });
    hub.apply(book);
    await until(() => hub.getStates()["1"]?.phase === "connected" && hub.getStates()["2"]?.phase === "connected");
    expect(one.connections).toBe(1);
    expect(two.connections).toBe(1);
  });

  it("keeps one clock's loss to that clock, and follows added, changed and removed clocks", async () => {
    let book = saveEntry(EMPTY_BOOK, { id: "1", name: "One", config: wifi("clock-one", "1111-1111-1111") });
    book = saveEntry(book, { id: "2", name: "Two", config: wifi("clock-two", "2222-2222-2222") });
    hub.apply(book);
    await until(() => hub.getStates()["2"]?.phase === "connected");
    await two.stop();
    await until(() => hub.getStates()["2"]?.phase === "error");
    expect(hub.getStates()["1"]?.phase).toBe("connected");

    const first = hub.sessionOf("1");
    hub.apply(removeEntry(book, "2"));
    expect(hub.sessionOf("2")).toBeUndefined();
    expect(hub.sessionOf("1")).toBe(first); // an unchanged clock keeps its session and connection
    expect(Object.keys(hub.getStates())).toEqual(["1"]);
    two = await new FakeNetworkClock("2222-2222-2222").start(); // for afterEach
  });

  it("connects afresh on resume, but not with a token the clock refused", async () => {
    let book = saveEntry(EMPTY_BOOK, { id: "1", name: "One", config: wifi("clock-one", "1111-1111-1111") });
    book = saveEntry(book, { id: "2", name: "Wrong", config: wifi("clock-two", "9999-9999-9999") });
    hub.apply(book);
    await until(() => hub.getStates()["1"]?.phase === "connected" && hub.getStates()["2"]?.refused);
    const before = [one.connections, two.connections];
    hub.resumeAll();
    await until(() => one.connections === before[0] + 1 && hub.getStates()["1"]?.phase === "connected");
    await new Promise((r) => setTimeout(r, 300));
    expect(two.connections).toBe(before[1]);
  });
});
