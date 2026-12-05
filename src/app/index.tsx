import Constants from "expo-constants";
import { router } from "expo-router";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Button, Card, Note, Page, Title, colors } from "../ui";
import { useClocks } from "../clock-context";
import { describeVia } from "../clocks";
import { SessionState } from "../clock/session";

/** How a clock is doing, in words and a colour. */
export function statusOf(state: SessionState | undefined): { text: string; color: string } {
  switch (state?.phase) {
    case "connected":
      return { text: "Connected", color: colors.ok };
    case "connecting":
      return { text: "Connecting...", color: "#b26a00" };
    case "error":
      return { text: state.duplicateOf ? "Same clock as another entry" : state.refused ? "Token refused" : "Disconnected", color: state.duplicateOf ? "#b26a00" : colors.error };
    default:
      return state?.paused ? { text: "Paused: not connecting", color: colors.muted } : { text: "Not connected", color: colors.muted };
  }
}

export default function Clocks() {
  const clocks = useClocks();

  const open = (id: string) => {
    clocks.select(id);
    router.push("/status");
  };
  const edit = (id: string | "new") => {
    clocks.edit(id);
    router.push("/connect");
  };

  return (
    <Page>
      <Title>Clocks</Title>
      {clocks.ready && clocks.entries.length === 0 && <Note>No clock yet. Add one: over Wi-Fi (its address) or over Bluetooth (close to it).</Note>}
      {clocks.entries.map((entry) => {
        const state = clocks.states[entry.id];
        const { text, color } = statusOf(state);
        const selected = clocks.selectedId === entry.id;
        return (
          <Pressable key={entry.id} onPress={() => open(entry.id)}>
            <Card selected={selected}>
              <View style={styles.line}>
                <View style={[styles.dot, { backgroundColor: color }]} />
                <Text style={styles.name}>{entry.name}</Text>
              </View>
              <Text style={{ color }}>{text}</Text>
              <Text style={{ color: colors.muted }}>{describeVia(entry.config)}</Text>
              {state?.phase === "connected" && state.info && (
                <Text style={{ color: colors.muted }}>
                  Firmware {state.info.fw}
                  {state.status?.build ? ` (build ${state.status.build})` : ""}, {state.status?.time ?? ""}
                </Text>
              )}
              {state?.phase === "error" && state.error && <Text style={{ color: colors.muted, fontSize: 12 }}>{state.error}</Text>}
              <View style={styles.line}>
                <Button title="Open" onPress={() => open(entry.id)} />
                <Button title={entry.paused ? "Resume" : "Pause"} kind="plain" onPress={() => clocks.setPaused(entry.id, !entry.paused)} />
                <Button title="Edit" kind="plain" onPress={() => edit(entry.id)} />
              </View>
            </Card>
          </Pressable>
        );
      })}
      <Button title="Add a clock" onPress={() => edit("new")} />
      <Note>
        Version {Constants.expoConfig?.version ?? "?"}. All clocks stay connected while the app is open. A clock serves one network
        connection at a time and the newest wins, so Home Assistant and the PC app are pushed out of a clock this app is connected to.
      </Note>
    </Page>
  );
}

const styles = StyleSheet.create({
  line: { flexDirection: "row", alignItems: "center", gap: 8 },
  dot: { width: 12, height: 12, borderRadius: 6 },
  name: { fontSize: 18, fontWeight: "600", color: colors.text, flexShrink: 1 },
});
