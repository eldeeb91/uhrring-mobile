import { createHash } from "node:crypto";
import net from "node:net";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { FakeNetworkClock } from "./fakeclock";
import { ClockLink } from "../src/clock/link";
import { FirmwareError, Manifest, checkImage, downloadImage, fetchBytes, readManifest, updateAvailable } from "../src/clock/firmware";
import { ClockSession } from "../src/clock/session";
import { sha256Hex } from "../src/clock/sha256";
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

/** Bytes that look like an ESP32-C3 image header followed by data that contains newlines and text. */
function makeImage(size = 100_000, chip = 5, magic = 0xe9): Uint8Array {
  const data = new Uint8Array(size);
  for (let i = 0; i < size; i++) data[i] = (i * 7 + 3) % 251;
  data[0] = magic;
  data[12] = chip;
  data[13] = 0;
  if (size > 5100) {
    data.set(new TextEncoder().encode("reboot\n"), 200);
    data.set(new TextEncoder().encode("status\n"), 5000);
  }
  return data;
}

const nodeHash = (data: Uint8Array) => createHash("sha256").update(data).digest("hex");
const ascii = (text: string) => new TextEncoder().encode(text);

describe("sha256Hex", () => {
  it("matches the known vectors", () => {
    expect(sha256Hex(new Uint8Array())).toBe("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
    expect(sha256Hex(ascii("abc"))).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
    expect(sha256Hex(ascii("abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq"))).toBe("248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1");
    expect(sha256Hex(ascii("abcdefghbcdefghicdefghijdefghijkefghijklfghijklmghijklmnhijklmnoijklmnopjklmnopqklmnopqrlmnopqrsmnopqrstnopqrstu"))).toBe(
      "cf5b16a778af8380036ce59e7b0492370b249b11e8f07a51afac45037afee9d1",
    );
  });

  it("agrees with node's crypto around the block borders and for a whole image", () => {
    for (const size of [1, 55, 56, 63, 64, 65, 119, 120, 128, 1000, 100_000]) {
      const part = makeImage(Math.max(size, 14)).subarray(0, size);
      expect(sha256Hex(part)).toBe(nodeHash(part));
    }
  });
});

describe("images and releases", () => {
  const IMAGE = makeImage(80_000);
  const manifest = (change: Record<string, unknown> = {}) => ({
    version: "0.3.0", build: "abc1234", target: "esp32c3", image: "releases/abc1234/uhrring.bin", size: IMAGE.length, sha256: nodeHash(IMAGE), ...change,
  });
  const fetcher = (body: unknown, image: Uint8Array = IMAGE) => {
    const asked: string[] = [];
    const fn = async (url: string) => (asked.push(url), url.endsWith(".json") ? ascii(typeof body === "string" ? body : JSON.stringify(body)) : image);
    return { fn, asked };
  };

  it("refuses what is not an image for this clock", () => {
    checkImage(makeImage());
    expect(() => checkImage(makeImage(100_000, 5, 0))).toThrow("not an ESP32");
    expect(() => checkImage(makeImage(100_000, 9))).toThrow("another chip");
    expect(() => checkImage(makeImage(1000))).toThrow("a firmware image has 65536 to 1703936 bytes, this one 1000");
  });

  it("reads the channel file from the clock's address and refuses a broken one", async () => {
    const { fn, asked } = fetcher(manifest());
    expect((await readManifest("https://example.test/bin", "stable", fn)).build).toBe("abc1234");
    expect(asked).toEqual(["https://example.test/bin/channels/stable.json"]);

    for (const change of [{ target: "esp32" }, { size: 10 }, { size: true }, { sha256: "XYZ" }, { image: "../x.bin" }, { image: "http://evil/x.bin" }, { build: "" }]) {
      await expect(readManifest("https://example.test/", "stable", fetcher(manifest(change)).fn), JSON.stringify(change)).rejects.toThrow(FirmwareError);
    }
    await expect(readManifest("https://example.test/", "stable", fetcher("<html>").fn)).rejects.toThrow("not JSON");
    expect(updateAvailable(manifest() as Manifest, "old0000")).toBe(true);
    expect(updateAvailable(manifest() as Manifest, "abc1234")).toBe(false);
  });

  it("accepts a download that matches the release and refuses a short or corrupt one", async () => {
    const m = manifest() as Manifest;
    const { fn, asked } = fetcher(m);
    expect(await downloadImage("https://example.test/bin", m, fn)).toEqual(IMAGE);
    expect(asked).toEqual(["https://example.test/bin/releases/abc1234/uhrring.bin"]);
    await expect(downloadImage("https://example.test/", m, fetcher(m, ascii("short")).fn)).rejects.toThrow("has 5 bytes");
    const flipped = IMAGE.slice();
    flipped[5000] ^= 1;
    await expect(downloadImage("https://example.test/", m, fetcher(m, flipped).fn)).rejects.toThrow("does not match its checksum");
  });

  it("fetchBytes explains HTTP errors, unreachable servers and oversized files", async () => {
    const response = (status: number, body = new Uint8Array(10)) => ({ ok: status < 400, status, headers: new Headers(), arrayBuffer: async () => body.buffer }) as Response;
    const using = (r: () => Response) => (async () => r()) as unknown as typeof fetch;
    expect((await fetchBytes("https://example.test/a", 100, 1000, using(() => response(200)))).length).toBe(10);
    await expect(fetchBytes("https://example.test/a", 100, 1000, using(() => response(404)))).rejects.toThrow("could not download https://example.test/a: HTTP 404");
    await expect(fetchBytes("https://example.test/a", 5, 1000, using(() => response(200)))).rejects.toThrow("is larger than 5 bytes");
    const down = (async () => {
      throw new TypeError("Network request failed");
    }) as unknown as typeof fetch;
    await expect(fetchBytes("https://example.test/a", 100, 1000, down)).rejects.toThrow("Network request failed");
  });
});

describe("Watch.pushFirmware against a clock on a real socket", () => {
  let clock: FakeNetworkClock;
  const links: TcpLink[] = [];
  const connect = async () => {
    const link = await TcpLink.connect(nodeConnector, "127.0.0.1", clock.token, clock.port, 2000);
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

  it("delivers the image whole and within the clock's buffers, reporting progress", async () => {
    const image = makeImage();
    const seen: [number, number][] = [];
    await new Watch(await connect()).pushFirmware(image, (done, total) => seen.push([done, total]));
    expect(Buffer.from(clock.otaInstalled!).equals(Buffer.from(image))).toBe(true); // newlines and "reboot" inside it did nothing
    expect(clock.received).toEqual([`ota-begin ${image.length} ${nodeHash(image)}`]);
    expect(clock.otaMaxAhead).toBeLessThanOrEqual(3072);
    expect(seen[seen.length - 1]).toEqual([image.length, image.length]);
    expect(seen.map(([d]) => d)).toEqual([...seen.map(([d]) => d)].sort((a, b) => a - b));
    expect(seen.length).toBeGreaterThan(20);
  });

  it("is not disturbed by the session's status polling", async () => {
    const image = makeImage();
    const session = new ClockSession((_h, _p, t) => nodeConnector("127.0.0.1", clock.port, t), 5, 50);
    session.configure({ host: "127.0.0.1", token: clock.token });
    try {
      for (let i = 0; session.getState().phase !== "connected"; i++) {
        if (i > 300) throw new Error("not connected");
        await new Promise((r) => setTimeout(r, 10));
      }
      const polls: Promise<void>[] = [];
      const push = session.use((w) => w.pushFirmware(image, (done) => done > 20_000 && polls.length < 3 && polls.push(session.refresh()))); // poll in mid-transfer
      await push;
      await Promise.all(polls);
      expect(polls.length).toBeGreaterThan(0);
      expect(Buffer.from(clock.otaInstalled!).equals(Buffer.from(image))).toBe(true);
      expect(session.getState().phase).toBe("connected"); // and polling carries on afterwards
    } finally {
      session.stop();
    }
  });

  it("gives the clock's refusal as the error and sends nothing", async () => {
    clock.otaRefuse = "the clock is busy with another update";
    await expect(new Watch(await connect()).pushFirmware(makeImage())).rejects.toThrow("busy with another update");
    expect(clock.otaInstalled).toBeNull();
  });

  it("reports a failed check at the end", async () => {
    clock.otaFinalError = "the image was refused: ESP_ERR_OTA_VALIDATE_FAILED";
    await expect(new Watch(await connect()).pushFirmware(makeImage())).rejects.toThrow(WatchError);
    expect(clock.otaInstalled).toBeNull();
  });

  it("ends with a timeout when the clock stops acknowledging, without running ahead", async () => {
    clock.otaSilent = true;
    await expect(new Watch(await connect()).pushFirmware(makeImage(), undefined, { stallMs: 300 })).rejects.toThrow(WatchTimeout);
    expect(clock.otaMaxAhead).toBeLessThanOrEqual(3072);
  });

  it("does not offer an unsuitable image, and a link without raw bytes cannot carry it", async () => {
    const watch = new Watch(await connect());
    await expect(watch.pushFirmware(makeImage(100_000, 2))).rejects.toThrow(FirmwareError);
    expect(clock.received).toEqual([]);

    const written: string[] = [];
    const usb: ClockLink = { writeLine: async (l) => void written.push(l), readLine: async () => null, drain: () => undefined, close: () => undefined };
    await expect(new Watch(usb).pushFirmware(makeImage())).rejects.toThrow("over Bluetooth or Wi-Fi");
    expect(written).toEqual([]);
  });

  it("asks the clock to check for an update", async () => {
    await new Watch(await connect()).update();
    expect(clock.received).toEqual(["update"]);
  });
});
