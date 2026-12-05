import { createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { AppState } from "react-native";
import { nativeConnector } from "./clock/native";
import { bleOpener } from "./clock/ble-native";
import { ClockConfig } from "./clock/config";
import { ClockHub, States } from "./clock/hub";
import { ClockSession, SessionState } from "./clock/session";
import { ClockBook, ClockEntry, EMPTY_BOOK, newId, removeEntry, saveEntry, selectEntry, setPaused } from "./clocks";
import { loadBook, migrateGlobalPrefs, removeClockPrefs, saveBook } from "./storage";
import { AutoPush } from "./auto/AutoPush";

const makeSession = () => new ClockSession(nativeConnector, 5000, 15000, bleOpener, true);

/** The clock whose screens are open. When none is chosen: an idle session, so the screens need no special case. */
interface ClockApi {
  id: string | null;
  entry: ClockEntry | null;
  state: SessionState;
  session: ClockSession;
}

interface ClocksApi {
  /** False until the saved list has been read. */
  ready: boolean;
  entries: ClockEntry[];
  states: States;
  selectedId: string | null;
  sessionOf(id: string): ClockSession | undefined;
  select(id: string | null): void;
  /** Adds a clock (no `id`) or changes one. `paused` true: kept without connecting; false: connects at once; absent: unchanged. Returns its id. Throws Error with a message fit to show. */
  save(clock: { id?: string; name: string; config: ClockConfig; paused?: boolean }): string;
  remove(id: string): void;
  /** Stops a clock from connecting (and from receiving pushes), or lets it connect again. Remembered. */
  setPaused(id: string, paused: boolean): void;
  /** What the Connect screen is editing: a clock's id, "new" for a clock to add, or null. */
  editing: string | null;
  edit(id: string | "new" | null): void;
}

const ClockContext = createContext<ClockApi | null>(null);
const ClocksContext = createContext<ClocksApi | null>(null);

export function ClockProvider({ children }: { children: ReactNode }) {
  const hub = useMemo(() => new ClockHub(makeSession), []);
  const idle = useMemo(() => new ClockSession(nativeConnector), []);
  const [book, setBook] = useState<ClockBook>(EMPTY_BOOK);
  const [ready, setReady] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const bookRef = useRef(book);
  bookRef.current = book;
  const states = useSyncExternalStore(hub.subscribe, hub.getStates);

  useEffect(() => {
    let alive = true;
    loadBook().then(async ({ book: saved, migrated }) => {
      if (!alive) return;
      // an older version had one set of weather and train settings: they go to the clock that was its only one
      if (migrated && saved.selected) await migrateGlobalPrefs(saved.selected).catch(() => undefined);
      if (!alive) return;
      setBook(saved);
      bookRef.current = saved;
      hub.apply(saved);
      setReady(true);
    });
    const subscription = AppState.addEventListener("change", (next) => {
      if (next === "active") hub.resumeAll();
    });
    return () => {
      alive = false;
      subscription.remove();
      hub.stopAll();
    };
  }, [hub]);

  /** Makes `next` the book: kept on the phone, and the sessions follow. */
  const commit = useCallback(
    (next: ClockBook) => {
      setBook(next);
      bookRef.current = next;
      hub.apply(next);
      void saveBook(next);
    },
    [hub],
  );

  const clocks = useMemo<ClocksApi>(
    () => ({
      ready,
      entries: book.clocks,
      states,
      selectedId: book.selected,
      sessionOf: (id) => hub.sessionOf(id),
      select: (id) => commit(selectEntry(bookRef.current, id)),
      save: ({ id, name, config, paused }) => {
        const entryId = id ?? newId();
        commit(saveEntry(bookRef.current, { id: entryId, name, config, paused }));
        return entryId;
      },
      remove: (id) => {
        commit(removeEntry(bookRef.current, id));
        void removeClockPrefs(id).catch(() => undefined);
      },
      setPaused: (id, paused) => commit(setPaused(bookRef.current, id, paused)),
      editing,
      edit: setEditing,
    }),
    [ready, book, states, editing, hub, commit],
  );

  const selected = book.clocks.find((c) => c.id === book.selected) ?? null;
  const clock = useMemo<ClockApi>(() => {
    const session = (selected && hub.sessionOf(selected.id)) || idle;
    return { id: selected?.id ?? null, entry: selected, session, state: (selected && states[selected.id]) || idle.getState() };
  }, [selected, states, hub, idle]);

  return (
    <ClocksContext.Provider value={clocks}>
      <ClockContext.Provider value={clock}>
        {children}
        {/* the weather and the train board are pushed to every connected clock, whichever screen is open */}
        {book.clocks.map((entry) => {
          const session = hub.sessionOf(entry.id);
          return session ? <AutoPush key={entry.id} clockId={entry.id} session={session} /> : null;
        })}
      </ClockContext.Provider>
    </ClocksContext.Provider>
  );
}

/** The selected clock. */
export function useClock(): ClockApi {
  const api = useContext(ClockContext);
  if (!api) throw new Error("useClock needs a ClockProvider");
  return api;
}

/** All clocks. */
export function useClocks(): ClocksApi {
  const api = useContext(ClocksContext);
  if (!api) throw new Error("useClocks needs a ClockProvider");
  return api;
}
