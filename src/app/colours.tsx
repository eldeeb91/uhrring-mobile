import { useEffect, useState } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { COLOUR_GROUPS, Colours, MAX_SAVED, THEMES, checkThemeName, coloursOfSettings, ledCss, normaliseColour, themeTitleOf } from "../themes";
import { Button, Card, NotConnected, Note, Page, Title, colors, useAction } from "../ui";
import { useClock } from "../clock-context";
import { loadPref, savePref } from "../prefs";

const Swatches = ({ values }: { values: Colours }) => (
  <View style={{ flexDirection: "row", gap: 4 }}>
    {COLOUR_GROUPS.map(([key]) => (
      <View key={key} style={[styles.swatch, { backgroundColor: ledCss(values[key] ?? "00000000") }]} />
    ))}
  </View>
);

export default function ColoursScreen() {
  const { state, session } = useClock();
  const { run, busy, view } = useAction();
  const [saved, setSaved] = useState<Record<string, Colours>>({});
  const [edit, setEdit] = useState<Record<string, string>>({});
  const [name, setName] = useState("");
  const connected = state.phase === "connected" && state.settings;
  const onClock = coloursOfSettings(state.settings);
  const clockKey = JSON.stringify(onClock);

  useEffect(() => {
    loadPref<Record<string, Colours>>("themes", {}).then(setSaved);
  }, []);
  useEffect(() => {
    setEdit(onClock); // the editor follows what the clock has until the user types
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clockKey]);

  /** The colours in the editor, or throws Error with a message fit to show. */
  const edited = (): Colours => Object.fromEntries(COLOUR_GROUPS.map(([key, title]) => {
    try {
      return [key, normaliseColour(edit[key] ?? "")];
    } catch (e) {
      throw new Error(`${title}: ${(e as Error).message}`);
    }
  }));

  const apply = async (colours: Colours, title: string): Promise<string> => {
    let restart = false;
    for (const [key] of COLOUR_GROUPS) restart = (await session.change(key, colours[key])) || restart;
    setEdit(colours);
    return `${title} is on the clock.` + (restart ? " Restart the clock for it to take effect." : "");
  };
  const send = (colours: Colours, title: string) => run(() => apply(colours, title));

  const saveTheme = () =>
    run(async () => {
      const themeName = checkThemeName(name);
      if (!saved[themeName] && Object.keys(saved).length >= MAX_SAVED) throw new Error(`at most ${MAX_SAVED} saved themes`);
      const next = { ...saved, [themeName]: edited() };
      await savePref("themes", next);
      setSaved(next);
      setName("");
      return `Saved the theme "${themeName}".`;
    });

  const remove = (themeName: string) =>
    run(async () => {
      const { [themeName]: _gone, ...rest } = saved;
      await savePref("themes", rest);
      setSaved(rest);
      return `Deleted "${themeName}".`;
    });

  if (!connected) {
    return (
      <Page>
        <Title>Colours</Title>
        <NotConnected />
      </Page>
    );
  }
  const now = themeTitleOf(onClock, saved);

  return (
    <Page>
      <Title>Colours</Title>
      <Note>The LED ring's colours. The clock keeps them, also without this app. Now on the clock: {now}.</Note>
      {THEMES.map((t) => (
        <Pressable key={t.key} disabled={busy} onPress={() => send(t.colours, t.title)}>
          <Card selected={now === t.title}>
            <Text style={styles.name}>{t.title}</Text>
            <Swatches values={t.colours} />
          </Card>
        </Pressable>
      ))}
      {Object.entries(saved).map(([themeName, values]) => (
        <Card key={themeName} selected={now === themeName}>
          <Pressable disabled={busy} onPress={() => send(values, themeName)} style={{ gap: 8 }}>
            <Text style={styles.name}>{themeName}</Text>
            <Swatches values={values} />
          </Pressable>
          <Button title="Delete" kind="plain" disabled={busy} onPress={() => remove(themeName)} />
        </Card>
      ))}
      <Card>
        <Text style={styles.name}>Your own colours</Text>
        <Note>Each colour is 6 hex digits (red, green, blue) or 8 (plus a white LED), like ff8000 or 00000005.</Note>
        {COLOUR_GROUPS.map(([key, title]) => {
          let shown = "#00000000";
          try {
            shown = ledCss(normaliseColour(edit[key] ?? ""));
          } catch {
            // typing in progress
          }
          return (
            <View key={key} style={styles.line}>
              <View style={[styles.swatch, { backgroundColor: shown }]} />
              <Text style={{ flex: 1 }}>{title}</Text>
              <TextInput style={styles.hex} autoCapitalize="none" autoCorrect={false} maxLength={9} value={edit[key] ?? ""} onChangeText={(text) => setEdit({ ...edit, [key]: text })} />
            </View>
          );
        })}
        <Button title="Send to the clock" disabled={busy} onPress={() => run(async () => apply(edited(), "Your colours"))} />
        <View style={styles.line}>
          <TextInput style={[styles.hex, { flex: 1, width: undefined }]} placeholder="Theme name" maxLength={30} value={name} onChangeText={setName} />
          <Button title="Save as theme" kind="plain" disabled={busy} onPress={saveTheme} />
        </View>
      </Card>
      {view}
    </Page>
  );
}

const styles = StyleSheet.create({
  name: { fontWeight: "600", fontSize: 16 },
  swatch: { width: 28, height: 28, borderRadius: 14, borderWidth: 1, borderColor: colors.line },
  line: { flexDirection: "row", alignItems: "center", gap: 8 },
  hex: { borderWidth: 1, borderColor: "#bbb", borderRadius: 8, padding: 8, backgroundColor: "#fff", width: 110, fontFamily: "Courier" },
});
