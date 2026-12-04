import { useEffect, useState } from "react";
import { Pressable, Switch, Text, TextInput, View } from "react-native";
import { BoardPrefs, DEFAULT_BOARD_PREFS, defaultTimetable, normaliseBoardPrefs, pushBoard } from "../auto/board-auto";
import { publish } from "../auto/prefs-bus";
import { useAutoStatus } from "../auto/use-auto-status";
import { BoardResult, MODES, MODE_NAMES, Mode, PROVIDER_LABELS, ProviderName, Station } from "../trains";
import { Button, Card, NotConnected, Note, Page, Title, colors, useAction } from "../ui";
import { loadBoardPrefs, saveBoardPrefs } from "../storage";
import { useClock } from "../clock-context";

const hhmm = (d: Date) => `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;

export default function Trains() {
  const { id } = useClock();
  if (!id) {
    return (
      <Page>
        <Title>Trains</Title>
        <Note>Choose a clock first (Clocks tab).</Note>
      </Page>
    );
  }
  return <TrainsOf key={id} id={id} />; // a new clock starts the screen afresh: its own preferences, its own departures
}

function TrainsOf({ id }: { id: string }) {
  const { state, session, entry } = useClock();
  const { run, busy, view } = useAction();
  const timetable = defaultTimetable();
  const [prefs, setPrefs] = useState<BoardPrefs>(DEFAULT_BOARD_PREFS);
  const [loaded, setLoaded] = useState(false);
  const [query, setQuery] = useState("");
  const [routesDraft, setRoutesDraft] = useState("");
  const [found, setFound] = useState<Station[]>([]);
  const [result, setResult] = useState<BoardResult | null>(null);
  const [updated, setUpdated] = useState<Date | null>(null);
  const auto = useAutoStatus("board", id);
  const connected = state.phase === "connected";
  const { on, station, source, modes, routes, walk } = prefs;

  useEffect(() => {
    let alive = true;
    loadBoardPrefs(id).then((saved) => {
      if (!alive) return;
      const merged = normaliseBoardPrefs(saved);
      setPrefs(merged);
      setRoutesDraft(merged.routes);
      setQuery(merged.station?.name ?? "");
      setLoaded(true);
    });
    return () => {
      alive = false;
    };
  }, [id]);

  const change = (patch: Partial<BoardPrefs>) => {
    const next = { ...prefs, ...patch };
    setPrefs(next);
    if (loaded) saveBoardPrefs(id, next).catch(() => undefined);
  };

  /** Reads the timetable for the list below (nothing goes to the clock). */
  const refresh = async (): Promise<string> => {
    if (!station) return "";
    setResult(await timetable.board({ station, modes, routes, walkMinutes: walk }));
    setUpdated(new Date());
    return "";
  };

  useEffect(() => {
    if (loaded && station) void run(refresh);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded, station?.id, modes.join(), routes, walk]);

  const pushNow = () =>
    run(async () => {
      const pushed = await pushBoard(session, prefs, timetable, true);
      setResult(pushed.board);
      setUpdated(new Date());
      publish("board", id, { type: "pushed", shown: pushed.shown });
      return pushed.message;
    });

  const clearBoard = () =>
    run(async () => {
      await session.use((w) => w.clearBoard());
      publish("board", id, { type: "cleared" });
      return "The board is off the clock.";
    });

  const search = () =>
    run(async () => {
      const stations = await timetable.findStations(query, source);
      setFound(stations);
      return stations.length ? "" : `No station called ${JSON.stringify(query.trim())}.`;
    });

  const toggleMode = (mode: Mode) => {
    const next = modes.includes(mode) ? modes.filter((m) => m !== mode) : [...modes, mode];
    change({ modes: MODES.filter((m) => next.includes(m)) as Mode[] });
  };

  const commitRoutes = () => {
    if (routesDraft.trim() !== routes) change({ routes: routesDraft.trim() });
  };

  return (
    <Page>
      <Title>Trains</Title>
      <Note>
        For the clock: {entry?.name ?? id}. The next departures of a station, on the clock's e-paper. The app reads the timetable and pushes the board every 2 minutes while it is open and the clock is connected, whichever screen is open.
      </Note>

      <Card>
        <Text style={{ fontWeight: "600" }}>Station</Text>
        <View style={{ flexDirection: "row", gap: 6 }}>
          {(Object.keys(PROVIDER_LABELS) as ProviderName[]).map((name) => (
            <Button key={name} title={PROVIDER_LABELS[name]} kind={name === source ? "chosen" : "plain"} onPress={() => change({ source: name })} />
          ))}
        </View>
        <TextInput
          value={query}
          onChangeText={setQuery}
          onSubmitEditing={search}
          placeholder="Station name"
          autoCapitalize="words"
          autoCorrect={false}
          returnKeyType="search"
          style={{ borderWidth: 1, borderColor: colors.line, borderRadius: 8, padding: 10, backgroundColor: "#fff" }}
        />
        <Button title="Search" disabled={busy || !query.trim()} onPress={search} />
        {found.map((s) => (
          <Pressable
            key={`${s.provider}:${s.id}`}
            onPress={() => {
              change({ station: s, source: s.provider });
              setQuery(s.name);
              setFound([]);
            }}
          >
            <Card>
              <Text>{s.country ? `${s.name} (${s.country})` : s.name}</Text>
            </Card>
          </Pressable>
        ))}
        {station && (
          <Text style={{ color: colors.muted }}>
            Chosen: {station.name}
            {station.country ? ` (${station.country})` : ""} - read from {PROVIDER_LABELS[station.provider]}
          </Text>
        )}
      </Card>

      {station && (
        <Card>
          <Text style={{ fontWeight: "600" }}>What to show</Text>
          <View style={{ flexDirection: "row", gap: 6, flexWrap: "wrap" }}>
            {MODES.map((m) => (
              <Button key={m} title={MODE_NAMES[m]} kind={modes.includes(m) ? "chosen" : "plain"} onPress={() => toggleMode(m)} />
            ))}
          </View>
          <TextInput
            value={routesDraft}
            onChangeText={setRoutesDraft}
            onEndEditing={commitRoutes}
            onSubmitEditing={commitRoutes}
            placeholder="All lines, or: S 7 > Köflach; REX 7"
            autoCorrect={false}
            style={{ borderWidth: 1, borderColor: colors.line, borderRadius: 8, padding: 10, backgroundColor: "#fff" }}
          />
          <Note>Lines separated by ';', each with an optional direction after a '{">"}' sign. Empty: every line.</Note>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <Text style={{ flex: 1 }}>Walk to the station: {walk} min</Text>
            <Button title="-5" kind="plain" onPress={() => change({ walk: Math.max(0, walk - 5) })} />
            <Button title="+5" kind="plain" onPress={() => change({ walk: Math.min(60, walk + 5) })} />
          </View>
        </Card>
      )}

      {station && (
        <Card>
          <Text style={{ fontWeight: "600" }}>Next departures{updated ? ` (read ${hhmm(updated)})` : ""}</Text>
          {result && result.departures.length === 0 && <Text style={{ color: colors.muted }}>No departure to show: the board comes off the clock when there is none.</Text>}
          {result?.departures.map((d, i) => (
            <Text key={i} style={d.cancelled ? { color: colors.error } : undefined}>
              {hhmm(d.planned)}  {d.line}  {d.direction}
              {d.cancelled ? "  CANCELLED" : d.delay ? `  +${d.delay}` : ""}
            </Text>
          ))}
          {result && result.departures.length > 0 && !result.live && <Note>Timetable times: this source has no live delays here.</Note>}
          <Button title="Refresh" kind="plain" disabled={busy} onPress={() => run(refresh)} />
        </Card>
      )}

      <Card>
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
          <Text style={{ flex: 1 }}>Show the board on the clock{!station ? " (choose a station first)" : ""}</Text>
          <Switch value={on} disabled={!station} onValueChange={(value) => change({ on: value })} />
        </View>
        {auto && (
          <Text style={{ color: auto.ok ? colors.ok : colors.error }}>
            Automatic push at {hhmm(new Date(auto.at))}: {auto.message}
          </Text>
        )}
        <NotConnected />
        <Button title="Push now" disabled={busy || !station || !connected} onPress={pushNow} />
        <Button title="Clear board" kind="plain" disabled={busy || !connected} onPress={clearBoard} />
      </Card>
      {view}
    </Page>
  );
}
