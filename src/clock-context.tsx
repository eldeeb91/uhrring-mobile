import { createContext, ReactNode, useContext, useEffect, useMemo, useSyncExternalStore } from "react";
import { nativeConnector } from "./clock/native";
import { bleOpener } from "./clock/ble-native";
import { ClockConfig } from "./clock/config";
import { ClockSession, SessionState } from "./clock/session";
import { loadConfig, saveConfig } from "./storage";

interface ClockApi {
  state: SessionState;
  session: ClockSession;
  /** Saves the address and token and connects. */
  connect(config: ClockConfig): Promise<void>;
}

const Context = createContext<ClockApi | null>(null);

export function ClockProvider({ children }: { children: ReactNode }) {
  const session = useMemo(() => new ClockSession(nativeConnector, 5000, 15000, bleOpener, true), []);
  const state = useSyncExternalStore(session.subscribe, session.getState);

  useEffect(() => {
    loadConfig().then((config) => config && session.configure(config));
    return () => session.stop();
  }, [session]);

  const api = useMemo<ClockApi>(
    () => ({
      state,
      session,
      connect: async (config) => {
        await saveConfig(config);
        session.configure(config);
      },
    }),
    [state, session],
  );
  return <Context.Provider value={api}>{children}</Context.Provider>;
}

export function useClock(): ClockApi {
  const api = useContext(Context);
  if (!api) throw new Error("useClock needs a ClockProvider");
  return api;
}
