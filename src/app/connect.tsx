import { useEffect, useState } from "react";
import { Pressable, Text, TextInput, StyleSheet, View } from "react-native";
import { ClockConfig, checkBleConfig, checkConfig } from "../clock/config";
import { FoundClock, scanClocks } from "../clock/ble-native";
import { messageOf } from "../clock/session";
import { Button, Card, Note, Page, Title, colors } from "../ui";
import { useClock } from "../clock-context";
import { loadConfig } from "../storage";

type Via = "wifi" | "ble";

export default function Connect() {
  const { state, connect } = useClock();
  const [via, setVia] = useState<Via>("wifi");
  const [host, setHost] = useState("");
  const [token, setToken] = useState("");
  const [showToken, setShowToken] = useState(false);
  const [device, setDevice] = useState<{ id: string; name: string } | null>(null);
  const [found, setFound] = useState<FoundClock[]>([]);
  const [scanning, setScanning] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    loadConfig().then((c) => {
      if (!c) return;
      setToken(c.token);
      setHost(c.host);
      if (c.deviceId) setDevice({ id: c.deviceId, name: c.deviceName || "UhrRing" });
      setVia(c.via === "ble" ? "ble" : "wifi");
    });
  }, []);

  /** Both ways are remembered: the connection in use, and what was typed or picked for the other. */
  const remembered = (config: ClockConfig): ClockConfig => ({
    ...config,
    host: config.host || host.trim(),
    deviceId: config.deviceId ?? device?.id,
    deviceName: config.deviceName ?? device?.name,
  });

  const save = async () => {
    try {
      setProblem(null);
      await connect(remembered(via === "ble" ? checkBleConfig(device?.id ?? "", device?.name ?? "", token) : checkConfig(host, token)));
    } catch (e) {
      setProblem(messageOf(e));
    }
  };

  const search = async () => {
    setProblem(null);
    setScanning(true);
    try {
      const clocks = await scanClocks();
      setFound(clocks);
      if (clocks.length === 0) setProblem("No clock found. Is it powered, within a few metres, and not held by another phone or PC over Bluetooth?");
    } catch (e) {
      setProblem(messageOf(e));
    } finally {
      setScanning(false);
    }
  };

  return (
    <Page>
      <Title>Connect</Title>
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
          The clock's address is shown in the PC app's Status tab (and in your router). The phone must be on the same Wi-Fi as the clock.
        </Note>
      ) : (
        <Note>
          Works without Wi-Fi, close to the clock. The first time, the phone may ask to pair with the clock: accept. The clock serves one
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
        <Button title="Save and connect" onPress={save} />
      </Card>
      <Text style={state.phase === "error" ? { color: colors.error } : { color: colors.muted }}>
        {state.phase === "connected" ? "Connected." : state.phase === "connecting" ? "Connecting..." : state.error ?? "Not connected."}
      </Text>
      <Note>The token is in the PC app's Home Assistant tab, or over USB with `python -m uhrring token`. It is kept in the phone's secure storage.</Note>
    </Page>
  );
}

const styles = StyleSheet.create({
  input: { borderWidth: 1, borderColor: "#bbb", borderRadius: 8, padding: 10, backgroundColor: "#fff" },
});
