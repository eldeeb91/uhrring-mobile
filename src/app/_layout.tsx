import { Tabs } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { ClockProvider } from "../clock-context";
import { colors } from "../ui";

export default function Layout() {
  return (
    <ClockProvider>
      <Tabs screenOptions={{ tabBarActiveTintColor: colors.accent, tabBarLabelStyle: { fontSize: 13 }, tabBarIconStyle: { display: "none" } }}>
        <Tabs.Screen name="index" options={{ title: "Home" }} />
        <Tabs.Screen name="clock" options={{ title: "Clock" }} />
        <Tabs.Screen name="screens" options={{ title: "Screens" }} />
        <Tabs.Screen name="connect" options={{ title: "Connect" }} />
      </Tabs>
      <StatusBar style="auto" />
    </ClockProvider>
  );
}
