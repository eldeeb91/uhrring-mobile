# UhrRing mobile

A phone app (Android first, iOS next) for the UhrRing clock. React Native with Expo, TypeScript.
The clock side is in the `uhrring-firmware` repository, the PC app and the protocol documents are in `UhrRing`
(`docs/usb-protocol.md`).

## Status

- `src/clock/protocol.ts`: the clock's text protocol, a port of `uhrring/protocol.py`.
- `src/clock/tcp.ts`: the network link (TCP port 8265, `auth <token>`), and `watch.ts`: the commands as methods.
- `src/clock/session.ts`: keeps one connection alive (polls, reconnects, never retries a refused token, applies changes). No
  UI code, so it is tested without a phone.
- Screens (Expo Router tabs in `src/app/`): **Home** (status), **Clock** (automatic dimming, manual brightness, time zone, set
  the time), **Screens** (the e-paper catalog with pictures), **Connect** (address and token).
- Tests (`npm test`) run the protocol, the link and the session against a fake clock on a real local socket. `tests/vectors.json`
  holds what the Python library produces for the same inputs; regenerate it with `tools/make_vectors.py` when the protocol
  changes, so the two implementations cannot drift apart.

Not done yet: Preview and themes, Office hours, Firmware, Weather, Trains, a Bluetooth link, mDNS discovery, background work,
the iOS build.

## Plan

1. Phone screens, in this order: Clock (time, timezone), Screens catalog, Preview and themes, Office hours, Firmware,
   Weather (fetched in the app), Trains (HAFAS client in TypeScript). The Wi-Fi network list needs USB, so it stays on the PC.
2. A Bluetooth link (`react-native-ble-plx`) for places without Wi-Fi, and mDNS discovery of `_uhrring._tcp`.
3. Android: a foreground service for time sync, weather and the train board.
4. iOS: a GitHub Actions macOS job builds an unsigned `.ipa`; sign and install it from Windows with Sideloadly or AltStore
   (free Apple ID, valid 7 days). Step by step in [docs/ios.md](docs/ios.md). iOS suspends apps, so background pushing is not
   possible there: the PC or Home Assistant stays the always-on host.

## Limits to know

- The clock serves **one network connection at a time and the newest wins**: while the app is connected, Home Assistant and
  the desktop app are pushed out.
- `react-native-tcp-socket` and `expo-secure-store` are native modules: Expo Go cannot run the app, it needs a real build.
  This PC has no Android toolchain and little disk space, so the APK is built in the cloud by `.github/workflows/android.yml`
  (GitHub Actions: push to a GitHub repository, then download the APK from the run's Artifacts and install it on the phone).
  `.github/workflows/ios.yml` builds an unsigned iOS app the same way (untested).
- `expo-doctor` reports that `react-native-tcp-socket` is untested on the New Architecture. Verify on a device before building
  more on it; the fallback is a small native module of our own.

## Develop

Node.js 20 or newer. On this PC a portable Node is in `C:\VENV\node\node-v26.14.0-win-x64` (put it on `PATH`; PowerShell
blocks the `.ps1` shims, so call `npm.cmd` and `npx.cmd`).

    npm install
    npm test            protocol and link tests
    npm run typecheck
    npx expo-doctor
