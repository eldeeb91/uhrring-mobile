import { useEffect, useMemo, useRef, useState } from "react";
import { Switch, Text, TextInput, View } from "react-native";
import { WeatherValues } from "../clock/protocol";
import { EXPIRES_ON_CLOCK_H, Place, RETRY_AFTER_FAILURE_MS, describeWeather, fetchWeather, shown as plain, jsonFetcher, locate, weatherDue } from "../weather";
import { Button, Card, NotConnected, Note, Page, Title, colors, useAction } from "../ui";
import { loadWeatherPrefs, saveWeatherPrefs } from "../storage";
import { useClock } from "../clock-context";

const CHECK_EVERY_MS = 15_000;

interface Prefs {
  city: string;
  auto: boolean;
}

const DEFAULTS: Prefs = { city: "", auto: true };

const hhmm = (d: Date) => `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;

export default function Weather() {
  const { state, session } = useClock();
  const { run, busy, view } = useAction();
  const fetchJson = useMemo(() => jsonFetcher(), []);
  const places = useRef(new Map<string, Place>()); // a city is looked up once
  const [prefs, setPrefs] = useState<Prefs>(DEFAULTS);
  const [loaded, setLoaded] = useState(false);
  const [draft, setDraft] = useState("");
  const [shown, setShown] = useState<{ place: string; values: WeatherValues; at: Date } | null>(null);
  const pushedAt = useRef<number | null>(null); // on this connection
  const retryAt = useRef(0);
  const connected = state.phase === "connected";
  const clockCity = String(state.settings?.weather_city ?? "").trim();
  const city = prefs.city || clockCity;
  const pushing = prefs.auto && connected && Boolean(city);

  useEffect(() => {
    loadWeatherPrefs<Prefs>().then((saved) => {
      const merged = { ...DEFAULTS, ...saved };
      setPrefs(merged);
      setDraft(merged.city);
      setLoaded(true);
    });
  }, []);

  useEffect(() => {
    if (loaded && !draft && clockCity) setDraft(clockCity); // the clock's own city until one is saved here
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded, clockCity]);

  const change = (patch: Partial<Prefs>) => {
    const next = { ...prefs, ...patch };
    setPrefs(next);
    if (loaded) saveWeatherPrefs(next).catch(() => undefined);
  };

  const placeOf = async (name: string): Promise<Place> => {
    const key = name.trim().toLowerCase();
    let place = places.current.get(key);
    if (!place) {
      place = await locate(name, fetchJson);
      places.current.set(key, place);
    }
    return place;
  };

  /** Fetches the weather of `name` and shows it; with `push` it also goes to the clock. */
  const fetchFor = async (name: string, push: boolean): Promise<string> => {
    const place = await placeOf(name);
    const values = await fetchWeather(null, fetchJson, place);
    setShown({ place: place.name, values, at: new Date() });
    if (push) {
      await session.use((w) => w.pushWeather(values));
      pushedAt.current = Date.now();
      return `Pushed to the clock: ${place.name}, ${plain(values.temp)} degrees, today ${plain(values.lo)} to ${plain(values.hi)}.`;
    }
    return "";
  };

  // The newest state for the timer below, which lives longer than one render.
  const latest = useRef({ city, status: state.status, fetchFor });
  latest.current = { city, status: state.status, fetchFor };
  const inFlight = useRef(false);

  useEffect(() => {
    pushedAt.current = null; // a new connection or city: push at once
    retryAt.current = 0;
    if (!pushing) return;
    const tick = async () => {
      const { city: name, status } = latest.current;
      if (inFlight.current || !weatherDue({ now: Date.now(), pushedAt: pushedAt.current, retryAt: retryAt.current, statusWeather: status?.weather })) return;
      inFlight.current = true;
      await run(async () => {
        try {
          return await latest.current.fetchFor(name, true);
        } catch (e) {
          retryAt.current = Date.now() + RETRY_AFTER_FAILURE_MS;
          throw e;
        }
      });
      inFlight.current = false;
    };
    void tick();
    const id = setInterval(() => void tick(), CHECK_EVERY_MS);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pushing, city]);

  /** Checks the typed city with the weather service, keeps it, and returns it. */
  const accept = async (): Promise<string> => {
    const name = draft.trim();
    if (!name) throw new Error("enter a city first");
    await placeOf(name);
    if (name !== prefs.city) change({ city: name });
    return name;
  };

  const showWeather = () => run(async () => (await fetchFor(await accept(), false), ""));
  const pushNow = () =>
    run(async () => {
      const text = await fetchFor(await accept(), true);
      retryAt.current = 0;
      return text;
    });
  const clearPushed = () =>
    run(async () => {
      await session.use((w) => w.clearWeather());
      pushedAt.current = null;
      retryAt.current = Date.now() + RETRY_AFTER_FAILURE_MS; // do not push it straight back
      return prefs.auto ? "The clock no longer shows pushed weather. Automatic pushing is on and will send it again in a few minutes: switch it off to keep it away." : "The clock no longer shows pushed weather.";
    });

  return (
    <Page>
      <Title>Weather</Title>
      <Note>
        A clock without internet cannot fetch its own weather. This app fetches it (Open-Meteo, no account needed) and pushes the values to the clock.
      </Note>

      <Card>
        <Text style={{ fontWeight: "600" }}>City</Text>
        <TextInput
          value={draft}
          onChangeText={setDraft}
          onSubmitEditing={showWeather}
          placeholder="City, for example Graz"
          autoCapitalize="words"
          autoCorrect={false}
          returnKeyType="search"
          style={{ borderWidth: 1, borderColor: colors.line, borderRadius: 8, padding: 10, backgroundColor: "#fff" }}
        />
        {!prefs.city && clockCity ? <Note>This is the city stored on the clock. It is kept in this app once you show or push the weather.</Note> : null}
        <Button title="Show weather" disabled={busy || !draft.trim()} onPress={showWeather} />
        {shown && (
          <View style={{ gap: 2 }}>
            <Text style={{ fontWeight: "600" }}>
              {shown.place} (read {hhmm(shown.at)})
            </Text>
            {describeWeather(shown.values).map((line) => (
              <Text key={line}>{line}</Text>
            ))}
          </View>
        )}
      </Card>

      <Card>
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
          <Text style={{ flex: 1 }}>Push to the clock automatically while the app is open</Text>
          <Switch value={prefs.auto} onValueChange={(auto) => change({ auto })} />
        </View>
        <Note>
          Pushed right after connecting, then every 30 minutes, and again within about a minute if the clock has lost the weather. The clock drops pushed weather after {EXPIRES_ON_CLOCK_H} hours and at a restart, so the app must stay open (iOS suspends it in the background).
        </Note>
        <NotConnected />
        <Button title="Push now" disabled={busy || !connected || !draft.trim()} onPress={pushNow} />
        <Button title="Clear pushed weather" kind="plain" disabled={busy || !connected} onPress={clearPushed} />
      </Card>
      {view}
    </Page>
  );
}
