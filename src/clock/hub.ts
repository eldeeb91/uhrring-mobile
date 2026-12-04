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
    const next: States = {};
    for (const [id, { session }] of this.sessions) next[id] = session.getState();
    this.snapshot = next;
    this.listeners.forEach((l) => l());
  }

  /** Starts sessions for new clocks, restarts those whose way of connecting changed, stops those that are gone. */
  apply(book: ClockBook): void {
    const wanted = new Map<string, ClockEntry>(book.clocks.map((c) => [c.id, c]));
    for (const [id, held] of this.sessions) {
      if (!wanted.has(id)) {
        held.unsubscribe();
        held.session.stop();
        this.sessions.delete(id);
      }
    }
    for (const entry of book.clocks) {
      const config = JSON.stringify(entry.config);
      const held = this.sessions.get(entry.id);
      if (held && held.config === config) continue;
      if (held) {
        held.config = config;
        held.session.configure(entry.config);
      } else {
        const session = this.make();
        this.sessions.set(entry.id, { session, config, unsubscribe: session.subscribe(() => this.changed()) });
        session.configure(entry.config);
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
