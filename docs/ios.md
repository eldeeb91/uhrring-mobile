# UhrRing on an iPhone (no Mac, no paid Apple account)

Apple only lets apps onto a phone when they are signed. Without the $99 developer account the way is: build an **unsigned**
app in the cloud, then sign it yourself with a **free Apple ID** while installing it from Windows. The signature lasts
**7 days**, then the app stops opening until it is signed again (AltStore does that by itself while your PC is on the same
network; Sideloadly needs a manual re-sign).

## What happens where

| Step | Where |
|---|---|
| Build the unsigned `.ipa` | GitHub Actions, macOS runner (`.github/workflows/ios.yml`). GitLab has no free macOS runners, so this repository needs a GitHub copy. Free for public repositories. |
| Sign and install | Your Windows PC: Sideloadly or AltStore, a USB cable, your Apple ID |
| Use | The iPhone, on the same Wi-Fi as the clock |

## One-time setup

1. **GitHub copy.** Create an empty public repository on GitHub and push this one to it (`git remote add github <url>`,
   `git push github main`). The iOS build then starts by itself on every push, or run it from the Actions tab
   ("iOS (unsigned)" > Run workflow). Keep GitLab as the main repository; GitHub is only the place the iOS build runs.
2. **On the PC:** install Sideloadly (https://sideloadly.io) and, because it needs them, Apple's **iTunes** and **iCloud** for
   Windows, the versions from apple.com, not the Microsoft Store ones. A work PC may block this: try it on a private PC if so.
3. **On the iPhone:** Settings > Privacy & Security > **Developer Mode** on (the phone restarts).

## Every build

1. GitHub > Actions > the run > Artifacts > download `uhrring-ios-unsigned-ipa` and unzip it to get `UhrRing-unsigned.ipa`.
2. Connect the iPhone with USB and trust the PC. Open Sideloadly, drop the `.ipa` in, enter your Apple ID, press Start.
3. On the iPhone: Settings > General > **VPN & Device Management** > your Apple ID > **Trust**.
4. Open UhrRing. The first connection asks for **Local Network** access (Wi-Fi) or **Bluetooth** access: allow it, or the app
   cannot reach the clock. Over Bluetooth, iOS may also ask once to pair with the clock: accept.

## Limits

- 7 days, then it has to be signed again. A free Apple ID may have only 3 apps signed at a time.
- Apple's rules for free accounts can change; Sideloadly or AltStore can break after an iOS update.
- Background work is not possible: iOS suspends the app in the background, so it cannot keep the clock's time or weather
  pushed while closed: the PC app or Home Assistant does that.
- The cloud build works (it needs the `macos-26` image: Expo SDK 58 requires Xcode 26.4 or newer, `macos-15` is too old). The
  app connected to the clock from an iPhone (over a VPN to the clock's network), so the native TCP library works on iOS.

## If "Connecting" never ends

The phone must reach the clock's address on TCP port 8265. A connection that hangs means the network drops the phone's
packets (Wi-Fi client isolation or a separate guest network: the PC can reach the clock but not the phone), or Local Network
access is off (Settings > Privacy & Security > Local Network > UhrRing). The app gives up after about 7 seconds and says
so. A VPN into the clock's network gets around client isolation.
