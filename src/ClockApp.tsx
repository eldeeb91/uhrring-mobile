import { StatusBar } from "expo-status-bar";
import { useCallback, useEffect, useRef, useState } from "react";
import { Button, SafeAreaView, ScrollView, StyleSheet, Switch, Text, TextInput, View } from "react-native";
import { ClockConfig, checkConfig, loadConfig, saveConfig } from "./config";
import { nativeConnector } from "./clock/native";
import { TcpLink } from "./clock/tcp";
import { Watch } from "./clock/watch";

const POLL_MS = 5000; // the clock closes a connection that is quiet for 30 s

const messageOf = (e: unknown): string => (e instanceof Error ? e.message : String(e));

export default function ClockApp() {
  const [config, setConfig] = useState<ClockConfig>({ host: "", token: "" });
  const [status, setStatus] = useState<Record<string, any> | null>(null);
  const [settings, setSettings] = useState<Record<string, any> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const watch = useRef<Watch | null>(null);

  useEffect(() => {
    loadConfig().then(setConfig);
  }, []);

  const disconnect = useCallback(() => {
    watch.current?.close();
    watch.current = null;
  }, []);

  const refresh = useCallback(async () => {
    try {
      if (!watch.current) {
        const { host, token } = checkConfig(config.host, config.token);
        watch.current = new Watch(await TcpLink.connect(nativeConnector, host, token));
        setSettings(await watch.current.settings());
      }
      setStatus(await watch.current.status());
      setError(null);
    } catch (e) {
      disconnect();
      setStatus(null);
      setError(messageOf(e));
    }
  }, [config, disconnect]);

  useEffect(() => {
    if (!config.host || !config.token) return;
    refresh();
    const timer = setInterval(refresh, POLL_MS);
    return () => {
      clearInterval(timer);
      disconnect();
    };
  }, [config, refresh, disconnect]);

  const change = async (key: string, value: unknown) => {
    try {
      await watch.current?.setSetting(key, value);
      setSettings((old) => ({ ...old, [key]: value }));
    } catch (e) {
      setError(messageOf(e));
    }
  };

  return (
    <SafeAreaView style={styles.screen}>
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.title}>UhrRing</Text>
        <ConnectForm
          initial={config}
          onSave={async (c) => {
            await saveConfig(c);
            disconnect();
            setConfig(c);
          }}
        />
        <Text style={error ? styles.error : styles.ok}>{error ?? (status ? "Connected" : "Not connected")}</Text>
        {status && (
          <View style={styles.card}>
            <Text>
              Time: {status.time} ({status.time_source ?? "not set"})
            </Text>
            <Text>
              Wi-Fi: {status.wifi?.ssid ?? "-"} {status.wifi?.ip ?? ""}
            </Text>
            <Text>LED brightness: {status.brightness ?? "-"}</Text>
          </View>
        )}
        {settings && "auto_dim" in settings && (
          <View style={styles.card}>
            <View style={styles.row}>
              <Text>Dim automatically with the room light</Text>
              <Switch value={Boolean(settings.auto_dim)} onValueChange={(on) => change("auto_dim", on)} />
            </View>
            <View style={styles.row}>
              <Text>Manual brightness: {settings.manual_brightness}%</Text>
              <Button title="-10" onPress={() => change("manual_brightness", Math.max(1, Number(settings.manual_brightness) - 10))} />
              <Button title="+10" onPress={() => change("manual_brightness", Math.min(100, Number(settings.manual_brightness) + 10))} />
            </View>
          </View>
        )}
        <Text style={styles.note}>
          The clock serves one network connection at a time: while this app is connected, Home Assistant is pushed out.
        </Text>
      </ScrollView>
      <StatusBar style="auto" />
    </SafeAreaView>
  );
}

function ConnectForm({ initial, onSave }: { initial: ClockConfig; onSave: (c: ClockConfig) => Promise<void> }) {
  const [host, setHost] = useState(initial.host);
  const [token, setToken] = useState(initial.token);
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => {
    setHost(initial.host);
    setToken(initial.token);
  }, [initial]);
  return (
    <View style={styles.card}>
      <TextInput style={styles.input} placeholder="Clock address (10.10.0.203)" autoCapitalize="none" autoCorrect={false} value={host} onChangeText={setHost} />
      <TextInput style={styles.input} placeholder="Token (0123-4567-89ab)" autoCapitalize="none" autoCorrect={false} secureTextEntry value={token} onChangeText={setToken} />
      {problem && <Text style={styles.error}>{problem}</Text>}
      <Button
        title="Save and connect"
        onPress={() => {
          try {
            setProblem(null);
            onSave(checkConfig(host, token));
          } catch (e) {
            setProblem(messageOf(e));
          }
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#fff" },
  content: { padding: 16, gap: 12 },
  title: { fontSize: 28, fontWeight: "600" },
  card: { borderWidth: 1, borderColor: "#ddd", borderRadius: 8, padding: 12, gap: 8 },
  row: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  input: { borderWidth: 1, borderColor: "#bbb", borderRadius: 6, padding: 8 },
  error: { color: "#b00020" },
  ok: { color: "#2e7d32" },
  note: { color: "#666", fontSize: 12 },
});
