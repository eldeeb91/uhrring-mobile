import { Tabs } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { ClockProvider } from "../clock-context";
import { colors } from "../ui";

export default function Layout() {
  return (
    <ClockProvider>
      <Tabs screenOptions={{ lazy: false, tabBarActiveTintColor: colors.accent, tabBarLabelStyle: { fontSize: 13 }, tabBarIconStyle: { display: "none" } }}>
        <Tabs.Screen name="index" options={{ title: "Home" }} />
        <Tabs.Screen name="clock" options={{ title: "Clock" }} />
        <Tabs.Screen name="screens" options={{ title: "Screens" }} />
        <Tabs.Screen name="more" options={{ title: "More" }} />
        <Tabs.Screen name="connect" options={{ title: "Connect" }} />
        <Tabs.Screen name="colours" options={{ href: null, title: "Colours" }} />
        <Tabs.Screen name="weather" options={{ href: null, title: "Weather" }} />
        <Tabs.Screen name="trains" options={{ href: null, title: "Trains" }} />
        <Tabs.Screen name="office" options={{ href: null, title: "Office" }} />
        <Tabs.Screen name="firmware" options={{ href: null, title: "Firmware" }} />
      </Tabs>
      <StatusBar style="auto" />
    </ClockProvider>
  );
}
