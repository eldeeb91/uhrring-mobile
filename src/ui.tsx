import { ReactNode, useState } from "react";
import { Link } from "expo-router";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { messageOf } from "./clock/session";
import { useClock } from "./clock-context";

export const colors = { accent: "#2b7de9", line: "#d9d9d9", text: "#1c1c1e", muted: "#6b6b70", error: "#b00020", ok: "#2e7d32", card: "#f6f7f9" };

export function Page({ children }: { children: ReactNode }) {
  return (
    <ScrollView style={styles.page} contentContainerStyle={styles.pageContent}>
      {children}
    </ScrollView>
  );
}

const MORE_SCREENS = ["Colours", "Weather", "Trains", "Office", "Firmware"];

/** The title of a screen; on a screen of the More list (or with `back`), with a way back. */
export const Title = ({ children, back }: { children: ReactNode; back?: "more" | "clocks" }) => {
  const to = back ?? (typeof children === "string" && MORE_SCREENS.includes(children) ? "more" : null);
  return (
    <>
      {to && (
        <Link href={to === "more" ? "/more" : "/"} style={styles.back}>
          {to === "more" ? "‹ More" : "‹ Clocks"}
        </Link>
      )}
      <Text style={styles.title}>{children}</Text>
    </>
  );
};
export const Note = ({ children }: { children: ReactNode }) => <Text style={styles.note}>{children}</Text>;

export function Card({ children, selected = false }: { children: ReactNode; selected?: boolean }) {
  return <View style={[styles.card, selected && { borderColor: colors.accent, borderWidth: 2 }]}>{children}</View>;
}

export function Row({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.row}>
      <Text style={styles.rowLabel}>{label}</Text>
      <Text style={styles.rowValue}>{value}</Text>
    </View>
  );
}

export function Button({ title, onPress, disabled = false, kind = "primary" }: { title: string; onPress: () => void; disabled?: boolean; kind?: "primary" | "plain" | "chosen" }) {
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.button, kind === "plain" && styles.buttonPlain, kind === "chosen" && styles.buttonChosen, (disabled || pressed) && { opacity: 0.5 }]}
    >
      <Text style={[styles.buttonText, kind === "plain" && { color: colors.accent }, kind === "chosen" && { color: "#fff" }]}>{title}</Text>
    </Pressable>
  );
}

/** What a screen shows in place of its controls while there is no connection. */
export function NotConnected() {
  const { state } = useClock();
  if (state.phase === "connected") return null;
  return (
    <Card>
      {state.phase === "connecting" && <ActivityIndicator />}
      <Text style={state.phase === "error" ? styles.error : styles.noteText}>
        {state.paused ? "This clock is paused: resume it in the Clocks tab to connect." : state.phase === "unconfigured" ? "No clock chosen: pick one in the Clocks tab (or add one there)." : state.error ?? "Connecting..."}
      </Text>
    </Card>
  );
}

/** Runs a change on the clock and says how it went. */
export function useAction() {
  const [message, setMessage] = useState<{ text: string; failed: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const run = async (work: () => Promise<string | void>) => {
    setBusy(true);
    try {
      const text = await work();
      setMessage(text ? { text, failed: false } : null);
    } catch (e) {
      setMessage({ text: messageOf(e), failed: true });
    } finally {
      setBusy(false);
    }
  };
  const view = message && <Text style={message.failed ? styles.error : styles.ok}>{message.text}</Text>;
  return { run, busy, view };
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: "#fff" },
  pageContent: { padding: 16, gap: 12 },
  title: { fontSize: 24, fontWeight: "600", color: colors.text },
  back: { color: colors.accent, fontSize: 16, paddingVertical: 4 },
  note: { color: colors.muted, fontSize: 13 },
  noteText: { color: colors.muted },
  card: { borderWidth: 1, borderColor: colors.line, borderRadius: 10, padding: 12, gap: 8, backgroundColor: colors.card },
  row: { flexDirection: "row", justifyContent: "space-between", gap: 12 },
  rowLabel: { color: colors.muted },
  rowValue: { color: colors.text, flexShrink: 1, textAlign: "right" },
  button: { backgroundColor: colors.accent, borderRadius: 8, paddingVertical: 10, paddingHorizontal: 14, alignItems: "center", minWidth: 56 },
  buttonPlain: { backgroundColor: "transparent", borderWidth: 1, borderColor: colors.accent },
  buttonChosen: { backgroundColor: colors.accent },
  buttonText: { color: "#fff", fontWeight: "600" },
  error: { color: colors.error },
  ok: { color: colors.ok },
});
