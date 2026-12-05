import { BleLink, BleOpener } from "./ble";
import { ClockConfig, checkBleConfig, checkConfig, networkHost } from "./config";
import { ClockLink } from "./link";
import { IdnInfo } from "./protocol";
import { needsTime } from "./timesync";
import { AuthRefused, Connector, TcpLink } from "./tcp";
import { Watch } from "./watch";

export type Phase = "unconfigured" | "connecting" | "connected" | "error";

export interface SessionState {
  phase: Phase;
  info: IdnInfo | null;
  status: Record<string, any> | null;
  settings: Record<string, any> | null;
  error: string | null;
  /** The token was refused: nothing is retried until the configuration changes. */
  refused: boolean;
  /** Set when this entry is the same clock as another one (named here): it is not connected, to leave the clock to the other. */
  duplicateOf: string | null;
  /** The user paused this clock: no connection is made and nothing is pushed until it is resumed. */
  paused: boolean;
}

const EMPTY: SessionState = { phase: "unconfigured", info: null, status: null, settings: null, error: null, refused: false, duplicateOf: null, paused: false };

export const messageOf = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/**
 * Keeps one connection to the clock: connects, polls the status (the clock closes a quiet connection after 30 s), reconnects
 * after a loss, and applies changes. No UI in here, so it is tested without a phone.
 */
export class ClockSession {
  private state: SessionState = EMPTY;
  private listeners = new Set<(s: SessionState) => void>();
  private config: ClockConfig | null = null;
  private watch: Watch | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private generation = 0; // changes with every configure/stop: a late answer of an old connection is ignored
  private running: Promise<void> | null = null;
  private runningGeneration = 0;

  constructor(
    private connector: Connector,
    private pollMs = 5000,
    private retryMs = 15000, // after a loss: another client such as Home Assistant may have taken the clock, do not fight it
    private bluetooth: BleOpener | null = null,
    private autoTime = false, // set a clock without NTP when it is off, as the PC app does
  ) {}

  getState = (): SessionState => this.state;

  subscribe = (listener: (s: SessionState) => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  private set(patch: Partial<SessionState>): void {
    this.state = { ...this.state, ...patch };
    this.listeners.forEach((l) => l(this.state));
  }

  /** Connect with this address and token (null: disconnect and stay quiet). */
  configure(config: ClockConfig | null): void {
    this.stop();
    this.config = config;
    if (!config) {
      this.set({ ...EMPTY });
      return;
    }
    this.set({ ...EMPTY, phase: "connecting" });
    this.schedule(0);
  }

  stop(): void {
    this.generation++;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.watch?.close();
    this.watch = null;
  }

  /**
   * This clock is already open under another entry (a clock takes one network connection at a time, the newest wins): stop here
   * instead of the two fighting over it. Changing the entry connects it again.
   */
  block(ownerName: string): void {
    this.stop();
    this.set({
      phase: "error",
      status: null,
      error: `This is the same clock as "${ownerName}". A clock takes one Wi-Fi connection at a time: remove one of the two.`,
      refused: true,
      duplicateOf: ownerName,
    });
  }

  /** Disconnects and stays quiet (the configuration is kept) until `configure` is called again. */
  pause(config: ClockConfig): void {
    this.stop();
    this.config = config;
    this.set({ ...EMPTY, paused: true });
  }

  /**
   * The app is in front again. A phone suspends the app and its sockets, so the connection may be dead (or the wait before the
   * next try long over): connect afresh now. A refused token or a paused clock is left alone.
   */
  resume(): void {
    if (!this.config || this.state.refused || this.state.paused) return;
    this.stop();
    this.schedule(0);
  }

  private schedule(ms: number): void {
    const generation = this.generation;
    this.timer = setTimeout(() => {
      this.timer = null;
      if (generation === this.generation) void this.refresh();
    }, ms);
  }

  private openLink(config: ClockConfig): Promise<ClockLink> {
    if (config.via === "ble") {
      if (!this.bluetooth) throw new Error("Bluetooth is not available in this build");
      const { deviceId, token } = checkBleConfig(config.deviceId ?? "", config.deviceName ?? "", config.token);
      return BleLink.connect(this.bluetooth, deviceId!, token);
    }
    const { host, token } = checkConfig(config.host, config.token);
    return TcpLink.connect(this.connector, networkHost(host), token);
  }

  /** One round: connect when needed, read the status. Safe to call at any time. */
  refresh(): Promise<void> {
    // A round of an older configuration may still be waiting for a connection: the new round starts after it, never in its place.
    if (this.running && this.runningGeneration === this.generation) return this.running;
    const previous = this.running ?? Promise.resolve();
    const run: Promise<void> = previous
      .catch(() => undefined)
      .then(() => this.round())
      .finally(() => {
        if (this.running === run) this.running = null;
      });
    this.running = run;
    this.runningGeneration = this.generation;
    return run;
  }

  private async round(): Promise<void> {
    const generation = this.generation;
    if (!this.config) return;
    let next = this.pollMs;
    try {
      if (!this.watch) {
        const link = await this.openLink(this.config);
        const watch = new Watch(link);
        if (generation !== this.generation) return watch.close();
        this.watch = watch;
        const [info, settings] = [await watch.idn(), await watch.settings()];
        if (generation !== this.generation) return;
        this.set({ info, settings });
      }
      const status = await this.watch!.status();
      if (generation !== this.generation) return;
      if (this.autoTime && needsTime(status, new Date())) {
        try {
          await this.watch!.setTime();
          Object.assign(status, await this.watch!.status());
        } catch {
          // best effort: the next poll tries again
        }
        if (generation !== this.generation) return;
      }
      this.set({ phase: "connected", status, error: null, refused: false });
    } catch (e) {
      if (generation !== this.generation) return;
      this.watch?.close();
      this.watch = null;
      const refused = e instanceof AuthRefused;
      this.set({ phase: "error", status: null, error: messageOf(e), refused });
      if (refused) return;
      // A Bluetooth link mostly breaks from a weak signal, not from another client taking the clock: try again soon.
      next = this.config?.via === "ble" ? Math.min(this.retryMs, 4000) : this.retryMs;
    }
    this.schedule(next);
  }

  /** Runs `work` on the connected clock; rejects with a message fit to show when there is no connection. */
  async use<T>(work: (watch: Watch) => Promise<T>): Promise<T> {
    if (!this.watch) throw new Error("the clock is not connected");
    return work(this.watch);
  }

  /** Change a setting and keep the local copy in step. */
  async change(key: string, value: unknown): Promise<boolean> {
    const needsRestart = await this.use((w) => w.setSetting(key, value));
    this.set({ settings: { ...this.state.settings, [key]: value } });
    return needsRestart;
  }
}
