import { useEffect, useState } from "react";
import { Switch, Text, TextInput, View } from "react-native";
import { WeatherValues } from "../clock/protocol";
import { DEFAULT_WEATHER_PREFS, WeatherPrefs, clockCity, defaultWeatherDeps, normaliseWeatherPrefs, placeOf, pushWeather } from "../auto/weather-auto";
import { publish } from "../auto/prefs-bus";
import { useAutoStatus } from "../auto/use-auto-status";
import { EXPIRES_ON_CLOCK_H, describeWeather, fetchWeather, shown as plain } from "../weather";
import { Button, Card, NotConnected, Note, Page, Title, colors, useAction } from "../ui";
import { loadWeatherPrefs, saveWeatherPrefs } from "../storage";
import { useClock } from "../clock-context";

const hhmm = (d: Date) => `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;

export default function Weather() {
  const { id } = useClock();
  if (!id) {
    return (
      <Page>
        <Title>Weather</Title>
        <Note>Choose a clock first (Clocks tab).</Note>
      </Page>
    );
  }
  return <WeatherOf key={id} id={id} />; // a new clock starts the screen afresh: its own preferences, its own values
}

function WeatherOf({ id }: { id: string }) {
  const { state, session, entry } = useClock();
  const { run, busy, view } = useAction();
  const [prefs, setPrefs] = useState<WeatherPrefs>(DEFAULT_WEATHER_PREFS);
  const [loaded, setLoaded] = useState(false);
  const [draft, setDraft] = useState("");
  const [shown, setShown] = useState<{ place: string; values: WeatherValues; at: Date } | null>(null);
  const auto = useAutoStatus("weather", id);
  const connected = state.phase === "connected";
  const fromClock = clockCity(state);

  useEffect(() => {
    let alive = true;
    loadWeatherPrefs(id).then((saved) => {
      if (!alive) return;
      const merged = normaliseWeatherPrefs(saved);
      setPrefs(merged);
      setDraft(merged.city);
      setLoaded(true);
    });
    return () => {
      alive = false;
    };
  }, [id]);

  useEffect(() => {
    if (loaded && !draft && fromClock) setDraft(fromClock); // the clock's own city until one is saved here
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded, fromClock]);

  const change = (patch: Partial<WeatherPrefs>) => {
    const next = { ...prefs, ...patch };
    setPrefs(next);
    if (loaded) saveWeatherPrefs(id, next).catch(() => undefined);
  };

  /** Checks the typed city with the weather service, keeps it, and returns it. */
  const accept = async (): Promise<string> => {
    const name = draft.trim();
    if (!name) throw new Error("enter a city first");
    await placeOf(name, defaultWeatherDeps());
    if (name !== prefs.city) change({ city: name });
    return name;
  };

  const showWeather = () =>
    run(async () => {
      const deps = defaultWeatherDeps();
      const place = await placeOf(await accept(), deps);
      setShown({ place: place.name, values: await fetchWeather(null, deps.fetchJson, place), at: new Date() });
      return "";
    });

  const pushNow = () =>
    run(async () => {
      const { place, values } = await pushWeather(session, await accept(), defaultWeatherDeps());
      setShown({ place: place.name, values, at: new Date() });
      publish("weather", id, { type: "pushed" });
      return `Pushed to the clock: ${place.name}, ${plain(values.temp)} degrees, today ${plain(values.lo)} to ${plain(values.hi)}.`;
    });

  const clearPushed = () =>
    run(async () => {
      await session.use((w) => w.clearWeather());
      publish("weather", id, { type: "cleared" });
      return prefs.auto
        ? "The clock no longer shows pushed weather. Automatic pushing is on and will send it again in a few minutes: switch it off to keep it away."
        : "The clock no longer shows pushed weather.";
    });

  return (
    <Page>
      <Title>Weather</Title>
      <Note>
        For the clock: {entry?.name ?? id}. A clock without internet cannot fetch its own weather. This app fetches it (Open-Meteo, no account needed) and pushes the values to the clock.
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
        {!prefs.city && fromClock ? <Note>This is the city stored on the clock. It is kept in this app once you show or push the weather.</Note> : null}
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
          <Switch value={prefs.auto} disabled={!loaded} onValueChange={(on) => change({ auto: on })} />
        </View>
        <Note>
          Pushed right after connecting, then every 30 minutes, and again within about a minute if the clock has lost the weather. It works for every connected clock, whichever screen is open. The clock drops pushed weather after {EXPIRES_ON_CLOCK_H} hours and at a restart, so the app must stay open (iOS suspends it in the background).
        </Note>
        {auto && (
          <Text style={{ color: auto.ok ? colors.ok : colors.error }}>
            Automatic push at {hhmm(new Date(auto.at))}: {auto.message}
          </Text>
        )}
        <NotConnected />
        <Button title="Push now" disabled={busy || !connected || !draft.trim()} onPress={pushNow} />
        <Button title="Clear pushed weather" kind="plain" disabled={busy || !connected} onPress={clearPushed} />
      </Card>
      {view}
    </Page>
  );
}
