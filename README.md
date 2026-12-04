# UhrRing mobile

A phone app (Android first, iOS next) for the UhrRing clock. React Native with Expo, TypeScript.
The clock side is in the `uhrring-firmware` repository, the PC app and the protocol documents are in `UhrRing`
(`docs/usb-protocol.md`).

## Status (version 0.2.0)

- `src/clock/protocol.ts`: the clock's text protocol, a port of `uhrring/protocol.py`.
- Links: `tcp.ts` (Wi-Fi, TCP port 8265, `auth <token>`) and `ble.ts` / `ble-native.ts` (Bluetooth LE with
  `react-native-ble-plx`: scan, pair, `auth <token>`, same lines). `watch.ts`: the commands as methods, including the
  firmware push (`pushFirmware`).
- `src/clock/session.ts`: keeps one connection alive (polls, reconnects, never retries a refused token, applies changes, sets
  the time of a clock without NTP when it is off, connects afresh when the app comes back to the front). `src/clock/hub.ts`
  keeps one session per clock, all connected at the same time; `src/clocks.ts` is the list of clocks (names, how to reach each
  one, which is selected), kept in the phone's secure storage. No UI code in any of them, so they are tested without a phone.
- Screens (Expo Router tabs in `src/app/`): **Clocks** (the list with each clock's status and way of connecting; Add and Edit
  open the Connect screen), then, for the selected clock: **Status**, **Clock** (dimming, brightness, time zone, set the time),
  **Screens** (the e-paper catalog), **More** (**Colours**, **Weather**, **Trains**, **Office**, **Firmware**). All screens start
  with the app. Weather (every 30 minutes) and the train board (every 2 minutes) are pushed by themselves, to every connected
  clock (`src/auto/`), with the city and station kept per clock.
- `src/trains/` (ÖBB HAFAS and Transitous MOTIS), `src/weather/` (Open-Meteo), `src/themes.ts`, `src/office.ts`,
  `src/clock/firmware.ts` + `sha256.ts`: ports of the PC app's logic, tested with mocked network.
- Tests (`npm test`) run the protocol, both links, the session, the ports and the firmware push against a fake clock (a real
  local socket, or a fake Bluetooth connection). `tests/vectors.json` holds what the Python library produces for the same
  inputs; regenerate it with `tools/make_vectors.py` when the protocol changes, so the two implementations cannot drift apart.
- The app icon is drawn by `tools/make_icon.py` (Pillow).

Not done yet: the e-paper preview picture, mDNS discovery, background work (Android foreground service), the PC app's
station/line pickers for trains, installing a firmware from a file. Nothing of this was tried on a phone before 0.2.0 except the
Wi-Fi link on an iPhone.

## Plan

1. Test on real phones (Bluetooth and the pushes are untested), fix what breaks.
2. mDNS discovery of `_uhrring._tcp`, the e-paper preview picture.
3. Android: a foreground service for time sync, weather and the train board.
4. iOS: a GitHub Actions macOS job builds an unsigned `.ipa`; sign and install it from Windows with Sideloadly or AltStore
   (free Apple ID, valid 7 days). Step by step in [docs/ios.md](docs/ios.md). iOS suspends apps, so background pushing is not
   possible there: the PC or Home Assistant stays the always-on host.

## Limits to know

- The clock serves **one network connection at a time and the newest wins**: while the app is connected, Home Assistant and
  the desktop app are pushed out. Bluetooth is a separate client, but the clock serves one Bluetooth client at a time.
- `react-native-tcp-socket`, `react-native-ble-plx` and `expo-secure-store` are native modules: Expo Go cannot run the app, it
  needs a real build. The APK is built by GitLab CI (`.gitlab-ci.yml`) and the unsigned iOS app by GitHub Actions
  (`.github/workflows/ios.yml`).
- Pushed weather expires on the clock after 3 hours and at a restart, and iOS suspends the app in the background: weather and
  trains stay on the e-paper only while the app is open (or the PC app / Home Assistant does it).
- Some Wi-Fi networks isolate phones from other devices (the clock is then unreachable over Wi-Fi from the phone): use Bluetooth
  or a VPN into that network.

## Develop

Node.js 20 or newer. On this PC a portable Node is in `C:\VENV\node\node-v26.14.0-win-x64` (put it on `PATH`; PowerShell
blocks the `.ps1` shims, so call `npm.cmd` and `npx.cmd`).

    npm install
    npm test            protocol and link tests
    npm run typecheck
    npx expo-doctor
