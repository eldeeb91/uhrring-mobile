import { useEffect, useState } from "react";
import { Text, TextInput, StyleSheet } from "react-native";
import { checkConfig } from "../clock/config";
import { messageOf } from "../clock/session";
import { Button, Card, Note, Page, Title, colors } from "../ui";
import { useClock } from "../clock-context";
import { loadConfig } from "../storage";

export default function Connect() {
  const { state, connect } = useClock();
  const [host, setHost] = useState("");
  const [token, setToken] = useState("");
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    loadConfig().then((c) => {
      if (c) {
        setHost(c.host);
        setToken(c.token);
      }
    });
  }, []);

  const save = async () => {
    try {
      setProblem(null);
      await connect(checkConfig(host, token));
    } catch (e) {
      setProblem(messageOf(e));
    }
  };

  return (
    <Page>
      <Title>Connect</Title>
      <Note>
        The clock's address is shown in the PC app's Status tab (and in your router). The token is in the PC app's Home Assistant tab, or
        over USB with `python -m uhrring token`. The phone must be on the same Wi-Fi as the clock.
      </Note>
      <Card>
        <TextInput style={styles.input} placeholder="Clock address, e.g. 10.10.0.203" autoCapitalize="none" autoCorrect={false} keyboardType="url" value={host} onChangeText={setHost} />
        <TextInput style={styles.input} placeholder="Token, e.g. 0123-4567-89ab" autoCapitalize="none" autoCorrect={false} secureTextEntry value={token} onChangeText={setToken} />
        {problem && <Text style={{ color: colors.error }}>{problem}</Text>}
        <Button title="Save and connect" onPress={save} />
      </Card>
      <Text style={state.phase === "error" ? { color: colors.error } : { color: colors.muted }}>
        {state.phase === "connected" ? "Connected." : state.phase === "connecting" ? "Connecting..." : state.error ?? "Not connected."}
      </Text>
      <Note>The token is kept in the phone's secure storage.</Note>
    </Page>
  );
}

const styles = StyleSheet.create({
  input: { borderWidth: 1, borderColor: "#bbb", borderRadius: 8, padding: 10, backgroundColor: "#fff" },
});
