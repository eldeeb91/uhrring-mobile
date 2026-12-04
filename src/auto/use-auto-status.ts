import { useSyncExternalStore } from "react";
import { AutoStatus, Topic, getStatus, subscribe } from "./prefs-bus";

/** What the automatic push of a clock did last (undefined: nothing yet). */
export function useAutoStatus(topic: Topic, clockId: string): AutoStatus | undefined {
  return useSyncExternalStore(
    (onChange) => subscribe(topic, clockId, onChange),
    () => getStatus(topic, clockId),
  );
}
