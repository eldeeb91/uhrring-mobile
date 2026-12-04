// A tiny publish/subscribe between the screens and the automatic pushing of each clock (no React in here).

export type Topic = "weather" | "board";

export type AutoEvent =
  | { type: "prefs" } // the screen saved this clock's preferences: reload them now
  | { type: "pushed"; shown?: boolean } // the screen pushed by hand: the automatic loop need not do it again at once
  | { type: "cleared" } // the screen took the pushed data off the clock
  | { type: "status" }; // the automatic loop has a new status to show

export interface AutoStatus {
  at: number; // when the last automatic push happened or failed
  ok: boolean;
  message: string;
}

type Listener = (event: AutoEvent) => void;

const listeners = new Map<string, Set<Listener>>();
const statuses = new Map<string, AutoStatus>();
const key = (topic: Topic, clockId: string) => `${topic}:${clockId}`;

export function subscribe(topic: Topic, clockId: string, listener: Listener): () => void {
  const k = key(topic, clockId);
  if (!listeners.has(k)) listeners.set(k, new Set());
  listeners.get(k)!.add(listener);
  return () => void listeners.get(k)?.delete(listener);
}

export function publish(topic: Topic, clockId: string, event: AutoEvent): void {
  listeners.get(key(topic, clockId))?.forEach((l) => l(event));
}

/** What the automatic push of this clock did last (for the screens to show). */
export const getStatus = (topic: Topic, clockId: string): AutoStatus | undefined => statuses.get(key(topic, clockId));

export function setStatus(topic: Topic, clockId: string, status: AutoStatus | undefined): void {
  if (status) statuses.set(key(topic, clockId), status);
  else statuses.delete(key(topic, clockId));
  publish(topic, clockId, { type: "status" });
}
