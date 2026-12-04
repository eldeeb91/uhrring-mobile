import { Tabs } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { ClockProvider } from "../clock-context";
import { colors } from "../ui";

/**
 * A screen reached from the More list, without a button of its own in the tab bar. (`href: null` would hide it as well, but
 * in this Expo Router version a hidden tab cannot be opened: it redirects to the first tab.)
 */
const hiddenTab = (title: string) => ({ title, tabBarButton: () => null, tabBarItemStyle: { display: "none" as const } });

export default function Layout() {
  return (
    <ClockProvider>
      <Tabs screenOptions={{ lazy: false, tabBarActiveTintColor: colors.accent, tabBarLabelStyle: { fontSize: 13 }, tabBarIconStyle: { display: "none" } }}>
        <Tabs.Screen name="index" options={{ title: "Home" }} />
        <Tabs.Screen name="clock" options={{ title: "Clock" }} />
        <Tabs.Screen name="screens" options={{ title: "Screens" }} />
        <Tabs.Screen name="more" options={{ title: "More" }} />
        <Tabs.Screen name="connect" options={{ title: "Connect" }} />
        <Tabs.Screen name="colours" options={hiddenTab("Colours")} />
        <Tabs.Screen name="weather" options={hiddenTab("Weather")} />
        <Tabs.Screen name="trains" options={hiddenTab("Trains")} />
        <Tabs.Screen name="office" options={hiddenTab("Office")} />
        <Tabs.Screen name="firmware" options={hiddenTab("Firmware")} />
      </Tabs>
      <StatusBar style="auto" />
    </ClockProvider>
  );
}
