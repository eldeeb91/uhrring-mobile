import { Link } from "expo-router";
import { Pressable, Text } from "react-native";
import { Card, Note, Page, Title, colors } from "../ui";

const ITEMS: { href: "/colours" | "/office" | "/weather" | "/trains" | "/firmware"; title: string; text: string }[] = [
  { href: "/colours", title: "Colours", text: "Themes and your own colours for the LED ring." },
  { href: "/weather", title: "Weather", text: "The weather on the e-paper, fetched here and pushed to the clock." },
  { href: "/trains", title: "Trains", text: "The departure board for your station on the e-paper." },
  { href: "/office", title: "Office", text: "Working hours: the clock rests outside them." },
  { href: "/firmware", title: "Firmware", text: "Check for or install a new firmware, also without Wi-Fi." },
];

export default function More() {
  return (
    <Page>
      <Title>More</Title>
      {ITEMS.map(({ href, title, text }) => (
        <Link key={href} href={href} asChild>
          <Pressable>
            <Card>
              <Text style={{ fontWeight: "600", fontSize: 17, color: colors.accent }}>{title}</Text>
              <Text style={{ color: colors.muted }}>{text}</Text>
            </Card>
          </Pressable>
        </Link>
      ))}
      <Note>Tap the More tab again to come back to this list.</Note>
    </Page>
  );
}
