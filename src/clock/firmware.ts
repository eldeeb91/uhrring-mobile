// Firmware for the clock: finding a release in the binary repository and checking an image. A port of uhrring/firmware.py.
// The clock publishes releases as `<base>channels/<channel>.json`:
//   {"version": "0.2.0", "build": "<source commit>", "target": "esp32c3", "image": "releases/<id>/uhrring.bin", "size": 912384, "sha256": "<64 hex>"}
import { sha256Hex } from "./sha256";

export const MIN_IMAGE = 64 * 1024; // the clock's own limits (one OTA slot)
export const MAX_IMAGE = 0x1a0000;
export const ESP32C3_CHIP_ID = 5;
export const CHANNELS = ["stable", "test"] as const;
const SHA_RE = /^[0-9a-f]{64}$/;

/** Something is wrong with a release or an image; the message is fit to show. */
export class FirmwareError extends Error {}

export interface Manifest {
  version: string;
  build: string;
  target: string;
  image: string;
  size: number;
  sha256: string;
}

/** Reads a URL into bytes, refusing more than `limit`. */
export type FetchBytes = (url: string, limit?: number) => Promise<Uint8Array>;

export async function fetchBytes(url: string, limit = MAX_IMAGE + 4096, timeoutMs = 30_000, fetchFn: typeof fetch = (...args) => fetch(...args)): Promise<Uint8Array> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchFn(url, { signal: controller.signal });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const announced = Number(response.headers?.get?.("content-length") ?? 0);
    if (announced > limit) throw new FirmwareError(`${url} is larger than ${limit} bytes`);
    const data = new Uint8Array(await response.arrayBuffer());
    if (data.length > limit) throw new FirmwareError(`${url} is larger than ${limit} bytes`);
    return data;
  } catch (e) {
    if (e instanceof FirmwareError) throw e;
    throw new FirmwareError(`could not download ${url}: ${controller.signal.aborted ? "timed out" : e instanceof Error ? e.message : String(e)}`);
  } finally {
    clearTimeout(timer);
  }
}

export const baseWithSlash = (base: string): string => (base.endsWith("/") ? base : base + "/");
export const channelUrl = (base: string, channel: string): string => `${baseWithSlash(base)}channels/${channel}.json`;

/** The channel's release; throws FirmwareError. */
export async function readManifest(base: string, channel: string, fetch: FetchBytes = fetchBytes): Promise<Manifest> {
  const body = await fetch(channelUrl(base, channel), 4096);
  let manifest: any;
  try {
    manifest = JSON.parse(new TextDecoder("utf-8").decode(body));
  } catch {
    throw new FirmwareError(`the release file of channel ${channel} is not JSON`);
  }
  const m = manifest ?? {};
  const ok =
    typeof m.version === "string" && typeof m.build === "string" && m.build !== "" &&
    m.target === "esp32c3" && typeof m.image === "string" && m.image !== "" &&
    Number.isInteger(m.size) && m.size >= MIN_IMAGE && m.size <= MAX_IMAGE &&
    typeof m.sha256 === "string" && SHA_RE.test(m.sha256) &&
    !m.image.includes("..") && !m.image.includes("://");
  if (!ok) throw new FirmwareError(`the release file of channel ${channel} is not valid`);
  return m as Manifest;
}

/** A different build than the one that runs (a channel can also be moved back to undo a release). */
export const updateAvailable = (manifest: Manifest, runningBuild: string): boolean => manifest.build !== runningBuild;

/** The release's image, checked against the manifest's size and checksum. */
export async function downloadImage(base: string, manifest: Manifest, fetch: FetchBytes = fetchBytes): Promise<Uint8Array> {
  const data = await fetch(baseWithSlash(base) + manifest.image);
  if (data.length !== manifest.size) throw new FirmwareError(`the downloaded image has ${data.length} bytes, the release says ${manifest.size}`);
  if (sha256Hex(data) !== manifest.sha256) throw new FirmwareError("the downloaded image does not match its checksum");
  checkImage(data);
  return data;
}

/** Refuse what is clearly not a firmware image for this clock (the clock checks it again, with its own checksum). */
export function checkImage(data: Uint8Array): void {
  if (data.length < MIN_IMAGE || data.length > MAX_IMAGE) {
    throw new FirmwareError(`a firmware image has ${MIN_IMAGE} to ${MAX_IMAGE} bytes, this one ${data.length}`);
  }
  if (data[0] !== 0xe9) throw new FirmwareError("this is not an ESP32 firmware image (build/uhrring.bin)");
  if ((data[12] | (data[13] << 8)) !== ESP32C3_CHIP_ID) throw new FirmwareError("this image is for another chip than the clock's ESP32-C3");
}
