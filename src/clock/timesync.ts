/** Seconds the clock is off from `now` (both as wall time), or null when its time cannot be read. */
export function clockDriftSeconds(status: Record<string, any> | null, now: Date): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})$/.exec(String(status?.time ?? ""));
  if (!m) return null;
  const theirs = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]), Number(m[6]));
  return Math.abs(now.getTime() - theirs.getTime()) / 1000;
}

export const DRIFT_LIMIT_S = 2;

/** A clock with Wi-Fi asks NTP itself; any other is set when it is off by more than DRIFT_LIMIT_S (like the PC app does). */
export function needsTime(status: Record<string, any> | null, now: Date): boolean {
  if (status?.time_source === "ntp") return false;
  const drift = clockDriftSeconds(status, now);
  return drift === null || drift > DRIFT_LIMIT_S;
}
