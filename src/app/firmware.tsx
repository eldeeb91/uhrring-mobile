import { useEffect, useState } from "react";
import { Alert, Text, TextInput, View } from "react-native";
import { CHANNELS, Manifest, downloadImage, readManifest, updateAvailable } from "../clock/firmware";
import { Button, Card, NotConnected, Note, Page, Title, colors, useAction } from "../ui";
import { loadFirmwarePrefs, saveFirmwarePrefs } from "../storage";
import { useClock } from "../clock-context";

interface Prefs {
  base: string; // empty: the clock's update_url
  channel: string; // empty: the clock's update_channel
}

const confirm = (what: string): Promise<boolean> =>
  new Promise((resolve) =>
    Alert.alert(
      "Install firmware?",
      `Send ${what} to the clock?\n\nIt takes a few minutes. The clock restarts when it is done and the connection drops. Keep this app open and the phone near the clock.`,
      [
        { text: "Cancel", style: "cancel", onPress: () => resolve(false) },
        { text: "Install", style: "destructive", onPress: () => resolve(true) },
      ],
      { cancelable: true, onDismiss: () => resolve(false) },
    ),
  );

export default function Firmware() {
  const { state, session } = useClock();
  const { run, busy, view } = useAction();
  const [prefs, setPrefs] = useState<Prefs>({ base: "", channel: "" });
  const [loaded, setLoaded] = useState(false);
  const [baseDraft, setBaseDraft] = useState("");
  const [release, setRelease] = useState<{ manifest: Manifest; base: string; channel: string } | null>(null);
  const [phase, setPhase] = useState<"" | "downloading" | "sending">("");
  const [percent, setPercent] = useState(0);
  const connected = state.phase === "connected";

  useEffect(() => {
    loadFirmwarePrefs<Prefs>().then((saved) => {
      setPrefs({ base: String(saved?.base ?? ""), channel: String(saved?.channel ?? "") });
      setBaseDraft(String(saved?.base ?? ""));
      setLoaded(true);
    });
  }, []);

  const base = (prefs.base || String(state.settings?.update_url ?? "")).trim();
  const channel = prefs.channel || String(state.settings?.update_channel ?? "") || "stable";
  const running = String(state.status?.build ?? "");

  const change = (patch: Partial<Prefs>) => {
    const next = { ...prefs, ...patch };
    setPrefs(next);
    setRelease(null);
    if (loaded) saveFirmwarePrefs(next).catch(() => undefined);
  };

  const needBase = () => {
    if (!base) throw new Error("the clock has no update address: enter the release address below");
    return base;
  };

  const askClock = () =>
    run(async () => {
      await session.use((w) => w.update());
      return "The clock is checking for an update on its own internet connection. It restarts by itself if it installs one.";
    });

  const look = () =>
    run(async () => {
      const manifest = await readManifest(needBase(), channel);
      setRelease({ manifest, base, channel });
      return "";
    });

  const install = () =>
    run(async () => {
      const manifest = release?.base === base && release.channel === channel ? release.manifest : await readManifest(needBase(), channel);
      setRelease({ manifest, base, channel });
      if (!(await confirm(`firmware ${manifest.version} (build ${manifest.build})`))) return "Cancelled.";
      try {
        setPhase("downloading");
        const image = await downloadImage(base, manifest);
        setPhase("sending");
        setPercent(0);
        await session.use((w) =>
          w.pushFirmware(
            image,
            (done, total) => setPercent((old) => (Math.floor((done * 100) / total) === old ? old : Math.floor((done * 100) / total))),
            { sha256: manifest.sha256 },
          ),
        );
      } finally {
        setPhase("");
      }
      return "Installed. The clock restarts with the new firmware; the connection drops and comes back by itself.";
    });

  return (
    <Page>
      <Title>Firmware</Title>
      <Note>A clock with internet updates itself. A clock without internet is updated from this phone: it downloads the release and sends it over the current connection (Wi-Fi or Bluetooth).</Note>
      <NotConnected />

      <Card>
        <Text style={{ fontWeight: "600" }}>On the clock</Text>
        <Text>
          Firmware {state.info?.fw ?? "?"}
          {running ? ` (build ${running})` : ""}
        </Text>
        {release && release.base === base && release.channel === channel && (
          <Text style={{ color: updateAvailable(release.manifest, running) ? colors.accent : colors.muted }}>
            In channel {release.channel}: {release.manifest.version}, build {release.manifest.build} -{" "}
            {updateAvailable(release.manifest, running) ? "a different build" : "the same build"}
          </Text>
        )}
      </Card>

      <Card>
        <Text style={{ fontWeight: "600" }}>The clock updates itself</Text>
        <Note>Needs the clock's own Wi-Fi with internet access.</Note>
        <Button title="Ask the clock to check for an update" disabled={busy || !connected} onPress={askClock} />
      </Card>

      <Card>
        <Text style={{ fontWeight: "600" }}>Download and install from this phone</Text>
        <View style={{ flexDirection: "row", gap: 6 }}>
          {CHANNELS.map((c) => (
            <Button key={c} title={c} kind={c === channel ? "chosen" : "plain"} disabled={busy} onPress={() => change({ channel: c })} />
          ))}
        </View>
        <TextInput
          value={baseDraft}
          onChangeText={setBaseDraft}
          onEndEditing={() => baseDraft.trim() !== prefs.base && change({ base: baseDraft.trim() })}
          placeholder={String(state.settings?.update_url ?? "") || "Release address (https://...)"}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="url"
          style={{ borderWidth: 1, borderColor: colors.line, borderRadius: 8, padding: 10, backgroundColor: "#fff" }}
        />
        <Note>The address and channel are the clock's own settings unless you enter others here.</Note>
        <Button title="Look at the latest release" kind="plain" disabled={busy || !base} onPress={look} />
        <Button title="Download and install the latest release now" disabled={busy || !connected || !base} onPress={install} />
        {phase !== "" && (
          <View style={{ gap: 4 }}>
            <Text>{phase === "downloading" ? "Downloading the firmware..." : `Sending the firmware: ${percent}%`}</Text>
            <View style={{ height: 10, borderRadius: 5, backgroundColor: colors.line, overflow: "hidden" }}>
              <View style={{ height: 10, width: `${phase === "downloading" ? 0 : percent}%`, backgroundColor: colors.accent }} />
            </View>
          </View>
        )}
        <Text style={{ color: colors.error }}>
          The clock restarts when it has the image and the connection drops. It takes a few minutes: keep this app open and the phone near the clock. The clock checks the image before it switches to it, and goes back to the old firmware by itself if the new one does not run well.
        </Text>
      </Card>
      {view}
    </Page>
  );
}
