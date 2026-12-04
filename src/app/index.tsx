import Constants from "expo-constants";
import { Card, NotConnected, Note, Page, Row, Title, colors } from "../ui";
import { useClock } from "../clock-context";

const percent = (fraction: unknown): string => (typeof fraction === "number" ? `${Math.round(fraction * 100)}%` : "-");

export default function Home() {
  const { state } = useClock();
  const { status, info } = state;
  const wifi = status?.wifi;
  return (
    <Page>
      <Title>UhrRing</Title>
      <NotConnected />
      {status && (
        <Card>
          <Row label="Time" value={`${status.time} (${status.time_source ?? "not set"})`} />
          <Row label="Wi-Fi" value={wifi?.connected ? `${wifi.ssid} (${wifi.rssi} dBm)` : "not connected"} />
          <Row label="Address" value={wifi?.ip ?? "-"} />
          <Row label="Internet" value={wifi?.internet ? "yes" : "no"} />
          <Row label="LED brightness" value={percent(status.brightness)} />
          <Row label="Room temperature" value={typeof status.temperature === "number" ? `${status.temperature.toFixed(1)} °C` : "-"} />
          {info && <Row label="Firmware" value={`${info.fw}${status.build ? ` (build ${status.build})` : ""}${info.display ? `, ${info.display}` : ""}`} />}
        </Card>
      )}
      <Note>
        The clock serves one network connection at a time and the newest wins: while this app is connected, Home Assistant and the PC app
        are pushed out. App version {Constants.expoConfig?.version ?? "?"}.
      </Note>
    </Page>
  );
}
