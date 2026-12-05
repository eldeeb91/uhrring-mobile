import { router } from "expo-router";
import { useEffect, useState } from "react";
import { Alert, Pressable, Text, TextInput, StyleSheet, View } from "react-native";
import { checkBleConfig, checkConfig } from "../clock/config";
import { FoundClock, scanClocks } from "../clock/ble-native";
import { messageOf } from "../clock/session";
import { checkName, defaultName } from "../clocks";
import { Button, Card, Note, Page, Title, colors } from "../ui";
import { useClocks } from "../clock-context";

type Via = "wifi" | "ble";

/** Adds a clock or changes one (the Clocks tab opens it with Add or Edit). */
export default function Connect() {
  const clocks = useClocks();
  const existing = clocks.entries.find((c) => c.id === clocks.editing) ?? null;
  const [name, setName] = useState("");
  const [via, setVia] = useState<Via>("wifi");
  const [host, setHost] = useState("");
  const [token, setToken] = useState("");
  const [showToken, setShowToken] = useState(true);
  const [device, setDevice] = useState<{ id: string; name: string } | null>(null);
  const [found, setFound] = useState<FoundClock[]>([]);
  const [scanning, setScanning] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  // The form follows what is being edited (the screen stays mounted: it is not recreated for each clock).
  useEffect(() => {
    const c = existing?.config;
    setName(existing?.name ?? "");
    setVia(c?.via === "ble" ? "ble" : "wifi");
    setHost(c?.host ?? "");
    setToken(c?.token ?? "");
    setShowToken(!existing); // a new token is typed in the clear (so a typo is seen); a saved one stays hidden until asked for
    setDevice(c?.deviceId ? { id: c.deviceId, name: c.deviceName || "UhrRing" } : null);
    setFound([]);
    setProblem(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clocks.editing, existing?.id]);

  const done = () => {
    clocks.edit(null);
    router.navigate("/");
  };

  const save = (connect: boolean) => {
    try {
      setProblem(null);
      // Both ways are remembered, so switching between them does not lose what was typed or picked for the other.
      const config = {
        ...(via === "ble" ? checkBleConfig(device?.id ?? "", device?.name ?? "", token) : checkConfig(host, token)),
      };
      config.host = config.host || host.trim();
      config.deviceId = config.deviceId ?? device?.id;
      config.deviceName = config.deviceName ?? device?.name;
      const others = clocks.entries.filter((c) => c.id !== existing?.id).map((c) => c.name);
      const chosen = name.trim() ? checkName(name, others) : defaultName(config, others);
      // "Save" does not connect: a clock whose connection details changed (or a new one) is kept paused; changing only the name
      // leaves a running clock running. "and connect" lets it connect.
      const changed = !existing || JSON.stringify(existing.config) !== JSON.stringify(config);
      clocks.save({ id: existing?.id, name: chosen, config, paused: connect ? false : changed ? true : undefined });
      done();
    } catch (e) {
      setProblem(messageOf(e));
    }
  };

  const remove = () => {
    if (!existing) return;
    Alert.alert(`Remove "${existing.name}"?`, "The clock itself is not changed. You can add it again later.", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Remove",
        style: "destructive",
        onPress: () => {
          clocks.remove(existing.id);
          done();
        },
      },
    ]);
  };

  const search = async () => {
    setProblem(null);
    setScanning(true);
    try {
      const list = await scanClocks();
      setFound(list);
      if (list.length === 0) setProblem("No clock found. Is it powered, within a few metres, and not held by another phone or PC over Bluetooth?");
    } catch (e) {
      setProblem(messageOf(e));
    } finally {
      setScanning(false);
    }
  };

  return (
    <Page>
      <Title back="clocks">{existing ? "Edit clock" : "Add a clock"}</Title>
      <Card>
        <TextInput style={styles.input} placeholder="Name (optional), e.g. Office" value={name} onChangeText={setName} maxLength={40} />
      </Card>
      <View style={{ flexDirection: "row", gap: 8 }}>
        <View style={{ flex: 1 }}>
          <Button title="Wi-Fi" kind={via === "wifi" ? "chosen" : "plain"} onPress={() => setVia("wifi")} />
        </View>
        <View style={{ flex: 1 }}>
          <Button title="Bluetooth" kind={via === "ble" ? "chosen" : "plain"} onPress={() => setVia("ble")} />
        </View>
      </View>
      {via === "wifi" ? (
        <Note>
          The clock's address (like 10.10.0.203, shown in the PC app's Status tab and in your router) or its name (like
          ringuhr-02825c.local). The phone must be on the same Wi-Fi as the clock. Several clocks work at the same time; add each clock
          only once, a second entry for the same clock is stopped.
        </Note>
      ) : (
        <Note>
          Works without Wi-Fi, close to the clock. The first time, the phone may ask to pair with the clock: accept. A clock serves one
          Bluetooth client at a time, so disconnect the PC app's Bluetooth first.
        </Note>
      )}
      <Card>
        {via === "wifi" ? (
          <TextInput style={styles.input} placeholder="Clock address, e.g. 10.10.0.203" autoCapitalize="none" autoCorrect={false} keyboardType="url" value={host} onChangeText={setHost} />
        ) : (
          <>
            <Text style={{ color: colors.muted }}>{device ? `Clock: ${device.name}` : "No clock chosen yet."}</Text>
            <Button title={scanning ? "Searching..." : "Search for clocks"} kind="plain" disabled={scanning} onPress={search} />
            {found.map((c) => (
              <Pressable key={c.id} onPress={() => setDevice({ id: c.id, name: c.name })}>
                <Card selected={device?.id === c.id}>
                  <Text style={{ fontWeight: "600" }}>{c.name}</Text>
                  <Text style={{ color: colors.muted }}>signal {c.rssi} dBm</Text>
                </Card>
              </Pressable>
            ))}
          </>
        )}
        <TextInput style={styles.input} placeholder="Token, e.g. 0123-4567-89ab" autoCapitalize="none" autoCorrect={false} secureTextEntry={!showToken} value={token} onChangeText={setToken} />
        <Button title={showToken ? "Hide token" : "Show token"} kind="plain" onPress={() => setShowToken(!showToken)} />
        {problem && <Text style={{ color: colors.error }}>{problem}</Text>}
        <Button title={existing ? "Save and reconnect" : "Add and connect"} onPress={() => save(true)} />
        <Button title={existing ? "Save without connecting" : "Add without connecting"} kind="plain" onPress={() => save(false)} />
        {existing && <Button title="Remove this clock" kind="plain" onPress={remove} />}
      </Card>
      <Note>The token is in the PC app's Home Assistant tab, or over USB with `python -m uhrring token`. It is kept in the phone's secure storage.</Note>
    </Page>
  );
}

const styles = StyleSheet.create({
  input: { borderWidth: 1, borderColor: "#bbb", borderRadius: 8, padding: 10, backgroundColor: "#fff" },
});
