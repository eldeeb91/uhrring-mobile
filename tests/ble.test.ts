import { describe, expect, it } from "vitest";
import { fromBase64, toBase64 } from "../src/clock/base64";
import { BleConnection, BleLink, BleOpener, pieceFor } from "../src/clock/ble";
import { LinkError } from "../src/clock/link";
import { AuthRefused } from "../src/clock/tcp";
import { Watch } from "../src/clock/watch";
import { FakeNetworkClock } from "./fakeclock";

/** A clock behind the Bluetooth opener: lines written in pieces, answers notified in pieces of 20 bytes. */
function fakeBle(clock: FakeNetworkClock, piece = 20) {
  const writes: { size: number; withResponse: boolean }[] = [];
  let lose: (reason: string) => void = () => undefined;
  const opener: BleOpener = async (_id, onData, onLost) => {
    lose = onLost;
    let buffer = "";
    let authenticated = false;
    const notify = (text: string) => {
      const bytes = new TextEncoder().encode(text);
      for (let at = 0; at < bytes.length; at += 20) onData(bytes.subarray(at, at + 20));
    };
    const connection: BleConnection = {
      piece,
      write: async (data, withResponse) => {
        writes.push({ size: data.length, withResponse });
        buffer += new TextDecoder().decode(data);
        for (let end = buffer.indexOf("\n"); end >= 0; end = buffer.indexOf("\n")) {
          const line = buffer.slice(0, end);
          buffer = buffer.slice(end + 1);
          if (!authenticated) {
            authenticated = line === "auth " + clock.token;
            notify(authenticated ? "@ OK\n" : "@ ERR authenticate first: auth <token>\n");
          } else {
            const reply = clock.handle(line);
            if (reply) notify(reply + "\n");
          }
        }
      },
      close: () => undefined,
    };
    return connection;
  };
  return { opener, writes, lose: (r: string) => lose(r) };
}

describe("base64", () => {
  it("round trips bytes of every length", () => {
    for (let n = 0; n < 9; n++) {
      const bytes = Uint8Array.from({ length: n }, (_, i) => (i * 37 + 200) & 255);
      expect(fromBase64(toBase64(bytes))).toEqual(bytes);
    }
    expect(toBase64(new TextEncoder().encode("auth"))).toBe("YXV0aA==");
  });
});

describe("BleLink", () => {
  const clock = new FakeNetworkClock();

  it("authenticates and talks to the clock in small pieces", async () => {
    const { opener, writes } = fakeBle(clock);
    const watch = new Watch(await BleLink.connect(opener, "AA:BB", clock.token));
    expect((await watch.idn()).display).toBe("epd");
    expect((await watch.status()).wifi.ip).toBe("10.10.0.203"); // the answer is longer than one notification
    expect(writes.every((w) => w.size <= 20 && w.withResponse)).toBe(true);
    expect(writes.length).toBeGreaterThan(2);
  });

  it("uses bigger pieces when the connection allows them, and none above the limit", () => {
    expect(pieceFor(23)).toBe(20);
    expect(pieceFor(185)).toBe(182);
    expect(pieceFor(517)).toBe(244);
    expect(pieceFor(undefined)).toBe(20);
  });

  it("refuses a wrong token in words", async () => {
    await expect(BleLink.connect(fakeBle(clock).opener, "AA:BB", "9999-9999-9999")).rejects.toBeInstanceOf(AuthRefused);
  });

  it("says when the clock cannot be opened", async () => {
    const failing: BleOpener = async () => {
      throw new Error("Bluetooth is switched off");
    };
    await expect(BleLink.connect(failing, "AA:BB", clock.token)).rejects.toThrow(/cannot reach the clock by Bluetooth: Bluetooth is switched off/);
  });

  it("reports a lost connection to a waiting reader", async () => {
    const fake = fakeBle(clock);
    const link = await BleLink.connect(fake.opener, "AA:BB", clock.token);
    const waiting = link.readLine(2000);
    fake.lose("the clock went out of Bluetooth range");
    await expect(waiting).rejects.toThrow(LinkError);
  });

  it("writes a firmware image without waiting for acknowledgements", async () => {
    const fake = fakeBle(clock, 100);
    const link = await BleLink.connect(fake.opener, "AA:BB", clock.token);
    fake.writes.length = 0;
    await link.writeRaw!(new Uint8Array(250));
    expect(fake.writes).toEqual([
      { size: 100, withResponse: false },
      { size: 100, withResponse: false },
      { size: 50, withResponse: false },
    ]);
  });
});
