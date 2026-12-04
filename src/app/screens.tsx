import { Image, Pressable, Text } from "react-native";
import { SCREENS } from "../screens";
import { Card, NotConnected, Note, Page, Title, colors, useAction } from "../ui";
import { useClock } from "../clock-context";

const PICTURES: Record<string, number> = {
  auto: require("../../assets/screens/home.png"),
  home: require("../../assets/screens/home.png"),
  trains: require("../../assets/screens/trains.png"),
  date: require("../../assets/screens/date.png"),
  message: require("../../assets/screens/message.png"),
  blank: require("../../assets/screens/blank.png"),
};

export default function Screens() {
  const { state, session } = useClock();
  const { run, busy, view } = useAction();
  const current = state.settings?.epd_screen;
  const connected = state.phase === "connected" && state.settings;

  const choose = (key: string, title: string) =>
    run(async () => {
      await session.change("epd_screen", key);
      return key === "auto" ? "The clock chooses its screen by itself again." : `The e-paper shows the ${title.toLowerCase()} in about 20 seconds.`;
    });

  return (
    <Page>
      <Title>Screens</Title>
      <Note>Choose what the e-paper shows. The clock keeps the choice, also without this app. The panel takes about 20 seconds to change.</Note>
      <NotConnected />
      {connected &&
        SCREENS.map(({ key, title, text }) => (
          <Pressable key={key} disabled={busy || key === current} onPress={() => choose(key, title)}>
            <Card selected={key === current}>
              <Image source={PICTURES[key]} style={{ width: "100%", aspectRatio: 400 / 300, borderWidth: 1, borderColor: colors.line }} resizeMode="contain" />
              <Text style={{ fontWeight: "600", fontSize: 16 }}>{title}</Text>
              {key === current && <Text style={{ color: colors.accent, fontWeight: "600" }}>Showing now</Text>}
              <Text style={{ color: colors.muted }}>{text}</Text>
            </Card>
          </Pressable>
        ))}
      {view}
    </Page>
  );
}
