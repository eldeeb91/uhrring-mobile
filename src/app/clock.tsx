import { Switch, Text, View } from "react-native";
import { BRIGHTNESS_PRESETS, clampBrightness, clampTimezone, formatOffset } from "../screens";
import { Button, Card, NotConnected, Note, Page, Title, useAction } from "../ui";
import { useClock } from "../clock-context";

export default function ClockScreen() {
  const { state, session } = useClock();
  const { settings } = state;
  const { run, busy, view } = useAction();
  if (state.phase !== "connected" || !settings) {
    return (
      <Page>
        <Title>Clock</Title>
        <NotConnected />
      </Page>
    );
  }
  const autoDim = Boolean(settings.auto_dim);
  const brightness = Number(settings.manual_brightness ?? 50);
  const zone = Number(settings.timezone_offset ?? 0);
  const change = (key: string, value: unknown, done: string) => run(async () => (await session.change(key, value), done));

  return (
    <Page>
      <Title>Clock</Title>
      <Card>
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
          <Text style={{ flex: 1 }}>Dim automatically with the room light</Text>
          <Switch value={autoDim} disabled={busy} onValueChange={(on) => change("auto_dim", on, on ? "Automatic dimming is on." : "Automatic dimming is off.")} />
        </View>
        <Text>Manual brightness: {brightness}%{autoDim ? " (used when automatic dimming is off)" : ""}</Text>
        <View style={{ flexDirection: "row", gap: 6, flexWrap: "wrap" }}>
          {BRIGHTNESS_PRESETS.map((p) => (
            <Button key={p} title={`${p}%`} kind={p === brightness ? "chosen" : "plain"} disabled={busy} onPress={() => change("manual_brightness", p, `Brightness set to ${p}%.`)} />
          ))}
        </View>
        <View style={{ flexDirection: "row", gap: 8 }}>
          <Button title="-5" kind="plain" disabled={busy} onPress={() => change("manual_brightness", clampBrightness(brightness - 5), "Brightness changed.")} />
          <Button title="+5" kind="plain" disabled={busy} onPress={() => change("manual_brightness", clampBrightness(brightness + 5), "Brightness changed.")} />
        </View>
      </Card>
      <Card>
        <Text>Time zone: {formatOffset(zone)} (hours from UTC, without daylight saving)</Text>
        <View style={{ flexDirection: "row", gap: 8 }}>
          <Button title="-1 h" kind="plain" disabled={busy} onPress={() => change("timezone_offset", clampTimezone(zone - 1), "Time zone changed.")} />
          <Button title="+1 h" kind="plain" disabled={busy} onPress={() => change("timezone_offset", clampTimezone(zone + 1), "Time zone changed.")} />
        </View>
      </Card>
      <Card>
        <Text>Time</Text>
        <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
          <Button title="Set from this phone" disabled={busy} onPress={() => run(async () => (await session.use((w) => w.setTime()), "The clock was set from this phone."))} />
          <Button title="Get from the internet" kind="plain" disabled={busy} onPress={() => run(async () => (await session.use((w) => w.syncTime()), "The clock asked the internet for the time."))} />
        </View>
      </Card>
      {view}
      <Note>Changes are kept by the clock itself, also without this app.</Note>
    </Page>
  );
}
