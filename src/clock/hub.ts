import { ClockBook, ClockEntry } from "../clocks";
import { ClockSession, SessionState } from "./session";

export type States = Record<string, SessionState>;

/**
 * One ClockSession per known clock, all connected at the same time (the clocks are independent, also over Wi-Fi). No UI code:
 * `apply` makes the sessions match the list of clocks, and the app's views subscribe to the combined states.
 */
export class ClockHub {
  private sessions = new Map<string, { session: ClockSession; config: string; unsubscribe: () => void }>();
  private listeners = new Set<() => void>();
  private snapshot: States = {};
  private order: ClockEntry[] = [];
  private reconciling = false;

  constructor(private make: () => ClockSession) {}

  getStates = (): States => this.snapshot;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  sessionOf(id: string): ClockSession | undefined {
    return this.sessions.get(id)?.session;
  }

  private changed(): void {
    this.reconcile();
    const next: States = {};
    for (const [id, { session }] of this.sessions) next[id] = session.getState();
    this.snapshot = next;
    this.listeners.forEach((l) => l());
  }

  /**
   * Two entries can be the same clock (one by name, one by address). A clock takes one network connection at a time and the
   * newest wins, so the two would knock each other out all day: the first entry keeps the clock, the later one is stopped (and
   * says so) for as long as both exist. Bluetooth is another link and not part of this.
   */
  private reconcile(): void {
    if (this.reconciling) return;
    this.reconciling = true;
    try {
      const owners = new Map<string, ClockEntry>();
      for (const entry of this.order) {
        const held = this.sessions.get(entry.id);
        const state = held?.session.getState();
        const key = entry.config.via === "ble" ? null : state?.info?.id;
        if (!held || !state || !key) continue;
        const owner = owners.get(key);
        if (!owner) {
          owners.set(key, entry);
          if (state.duplicateOf) held.session.configure(entry.config); // its twin is gone: take the clock
        } else if (!state.duplicateOf) {
          held.session.block(owner.name);
          this.sessions.get(owner.id)?.session.resume(); // the twin's connection pushed the owner out: take it back at once
        }
      }
    } finally {
      this.reconciling = false;
    }
  }

  /** Starts sessions for new clocks, restarts those whose way of connecting changed, stops those that are gone. */
  apply(book: ClockBook): void {
    this.order = book.clocks;
    const wanted = new Map<string, ClockEntry>(book.clocks.map((c) => [c.id, c]));
    for (const [id, held] of this.sessions) {
      if (!wanted.has(id)) {
        held.unsubscribe();
        held.session.stop();
        this.sessions.delete(id);
      }
    }
    for (const entry of book.clocks) {
      const config = JSON.stringify([entry.config, Boolean(entry.paused)]);
      const held = this.sessions.get(entry.id);
      if (held && held.config === config) continue;
      const start = (session: ClockSession) => (entry.paused ? session.pause(entry.config) : session.configure(entry.config));
      if (held) {
        held.config = config;
        start(held.session);
      } else {
        const session = this.make();
        this.sessions.set(entry.id, { session, config, unsubscribe: session.subscribe(() => this.changed()) });
        start(session);
      }
    }
    this.changed();
  }

  /** The app came back to the front: every clock connects afresh at once. */
  resumeAll(): void {
    for (const { session } of this.sessions.values()) session.resume();
  }

  stopAll(): void {
    for (const held of this.sessions.values()) {
      held.unsubscribe();
      held.session.stop();
    }
    this.sessions.clear();
    this.changed();
  }
}
