import { useEffect, useState } from "react";
import { StyleSheet, Switch, Text, TextInput, View } from "react-native";
import { DAYS, DEFAULT_FORM, EPAPER, LEDS, MESSAGE_MAX, OLED, OfficeForm, collect, formOf } from "../office";
import { Button, Card, NotConnected, Note, Page, Title, colors, useAction } from "../ui";
import { useClock } from "../clock-context";

function Choice({ label, options, value, onChange }: { label: string; options: [string, string][]; value: string; onChange: (key: string) => void }) {
  return (
    <View style={{ gap: 6 }}>
      <Text>{label}</Text>
      <View style={{ flexDirection: "row", gap: 6, flexWrap: "wrap" }}>
        {options.map(([key, title]) => (
          <Button key={key} title={title} kind={key === value ? "chosen" : "plain"} onPress={() => onChange(key)} />
        ))}
      </View>
    </View>
  );
}

export default function Office() {
  const { state, session } = useClock();
  const { run, busy, view } = useAction();
  const [form, setForm] = useState<OfficeForm>(DEFAULT_FORM);
  const settings = state.settings;
  const connected = state.phase === "connected" && settings;
  const settingsKey = JSON.stringify(settings);

  useEffect(() => {
    setForm(formOf(settings)); // follows the clock until the user changes something here and sends it
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settingsKey]);

  if (!connected) {
    return (
      <Page>
        <Title>Office</Title>
        <NotConnected />
      </Page>
    );
  }
  const set = <K extends keyof OfficeForm>(key: K, value: OfficeForm[K]) => setForm({ ...form, [key]: value });
  const send = () =>
    run(async () => {
      const values = collect(form);
      let restart = false;
      for (const [key, value] of Object.entries(values)) restart = (await session.change(key, value)) || restart;
      return "Sent. The clock follows the new office settings." + (restart ? " Restart it for them to take effect." : "");
    });

  return (
    <Page>
      <Title>Office</Title>
      <Note>
        A clock in an office has nobody to look at it at night or at the weekend. In office mode it rests outside the working hours, by its own
        clock (no phone, PC or network needed): the LEDs go off, the e-paper shows a message and the OLED goes blank. It wakes by itself when the
        working hours begin.
      </Note>
      <Card>
        <View style={styles.line}>
          <Text style={{ flex: 1 }}>Office mode</Text>
          <Switch value={form.mode} onValueChange={(on) => set("mode", on)} />
        </View>
        <View style={styles.line}>
          <Text>Working hours</Text>
          <TextInput style={styles.time} value={form.start} onChangeText={(t) => set("start", t)} maxLength={5} />
          <Text>to</Text>
          <TextInput style={styles.time} value={form.end} onChangeText={(t) => set("end", t)} maxLength={5} />
        </View>
        <Text>Working days</Text>
        <View style={{ flexDirection: "row", gap: 4, flexWrap: "wrap" }}>
          {DAYS.map((day, i) => (
            <Button key={day} title={day} kind={form.days[i] ? "chosen" : "plain"} onPress={() => set("days", form.days.map((d, j) => (j === i ? !d : d)))} />
          ))}
        </View>
      </Card>
      <Card>
        <Text style={{ fontWeight: "600" }}>Outside the working hours</Text>
        <Choice label="LEDs" options={LEDS} value={form.leds} onChange={(k) => set("leds", k)} />
        <Choice label="E-paper" options={EPAPER} value={form.epaper} onChange={(k) => set("epaper", k)} />
        <Choice label="OLED" options={OLED} value={form.oled} onChange={(k) => set("oled", k)} />
        <Text>Own message</Text>
        <TextInput style={styles.input} value={form.message} onChangeText={(t) => set("message", t)} maxLength={MESSAGE_MAX + 8} />
        <Note>Empty: the clock picks a funny one of its own each day. Your own: Title|line|line|line, at most {MESSAGE_MAX} characters.</Note>
      </Card>
      <Button title="Send to the clock" disabled={busy} onPress={send} />
      <Button title="Read again from the clock" kind="plain" disabled={busy} onPress={() => setForm(formOf(settings))} />
      {view}
    </Page>
  );
}

const styles = StyleSheet.create({
  line: { flexDirection: "row", alignItems: "center", gap: 8 },
  time: { borderWidth: 1, borderColor: "#bbb", borderRadius: 8, padding: 8, backgroundColor: "#fff", width: 70, textAlign: "center", color: colors.text },
  input: { borderWidth: 1, borderColor: "#bbb", borderRadius: 8, padding: 10, backgroundColor: "#fff" },
});
