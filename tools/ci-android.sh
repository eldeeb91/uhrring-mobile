#!/usr/bin/env bash
# Builds the Android APK on a plain Linux machine (a GitLab shell runner): installs Java 17, Node 22 and the Android command
# line tools into ~/.cache/uhrring-ci the first time (no root needed, reused afterwards), then runs the tests and Gradle.
# Needs: bash, curl or wget, tar, gzip, git, and about 12 GB of free disk space. Gradle downloads the rest of the Android SDK.
set -euo pipefail

CACHE="${UHRRING_CI_CACHE:-$HOME/.cache/uhrring-ci}"
mkdir -p "$CACHE"

fetch() { # url file
  if command -v curl >/dev/null; then curl -fsSL --retry 3 -o "$2" "$1"; else wget -q -O "$2" "$1"; fi
}

for tool in tar gzip git; do command -v "$tool" >/dev/null || { echo "missing $tool"; exit 1; }; done
command -v curl >/dev/null || command -v wget >/dev/null || { echo "missing curl or wget"; exit 1; }
echo "free disk: $(df -h "$CACHE" | tail -n 1)"; echo "memory: $(free -m | awk 'NR==2{print $2" MB"}')"

if [ ! -x "$CACHE/jdk/bin/java" ]; then
  echo "== installing Java 17"
  fetch "https://api.adoptium.net/v3/binary/latest/17/ga/linux/x64/jdk/hotspot/normal/eclipse" "$CACHE/jdk.tgz"
  rm -rf "$CACHE/jdk" && mkdir "$CACHE/jdk" && tar -xzf "$CACHE/jdk.tgz" -C "$CACHE/jdk" --strip-components=1 && rm "$CACHE/jdk.tgz"
fi
if [ ! -x "$CACHE/node/bin/node" ]; then
  echo "== installing Node 22"
  fetch "https://nodejs.org/dist/latest-v22.x/SHASUMS256.txt" "$CACHE/shasums.txt"
  file="$(grep -o 'node-v[0-9.]*-linux-x64\.tar\.gz' "$CACHE/shasums.txt" | head -n 1)"
  fetch "https://nodejs.org/dist/latest-v22.x/$file" "$CACHE/node.tgz"
  rm -rf "$CACHE/node" && mkdir "$CACHE/node" && tar -xzf "$CACHE/node.tgz" -C "$CACHE/node" --strip-components=1 && rm "$CACHE/node.tgz"
fi
export JAVA_HOME="$CACHE/jdk" ANDROID_HOME="$CACHE/android-sdk"
export PATH="$JAVA_HOME/bin:$CACHE/node/bin:$PATH"
if [ ! -x "$ANDROID_HOME/cmdline-tools/latest/bin/sdkmanager" ]; then
  echo "== installing the Android command line tools"
  fetch "https://dl.google.com/android/repository/commandlinetools-linux-11076708_latest.zip" "$CACHE/cmdline.zip"
  rm -rf "$CACHE/cmdline-unpack" && mkdir -p "$CACHE/cmdline-unpack" "$ANDROID_HOME/cmdline-tools"
  (cd "$CACHE/cmdline-unpack" && jar xf "$CACHE/cmdline.zip")  # the JDK's jar tool: no unzip needed
  rm -rf "$ANDROID_HOME/cmdline-tools/latest" && mv "$CACHE/cmdline-unpack/cmdline-tools" "$ANDROID_HOME/cmdline-tools/latest"
  chmod +x "$ANDROID_HOME"/cmdline-tools/latest/bin/*
  rm -rf "$CACHE/cmdline-unpack" "$CACHE/cmdline.zip"
fi
# Accepting the licences lets Gradle download the platform, build tools, NDK and CMake it needs by itself.
yes | "$ANDROID_HOME/cmdline-tools/latest/bin/sdkmanager" --licenses >/dev/null || true

java -version 2>&1 | head -n 1
node --version

report() { echo "== memory at exit:"; free -m; }
trap 'status=$?; [ $status -ne 0 ] && report' EXIT

npm ci
npm test
npm run typecheck
npx expo prebuild --platform android --no-install
cd android
# Stale Gradle/Kotlin daemons of an earlier (killed) run would keep holding memory.
./gradlew --stop || true
pkill -u "$(id -u)" -f KotlinCompileDaemon || true
# The runner has 7 GB: cap Gradle (3 GB) and the Kotlin compiler (1.5 GB) and compile with two workers, so the Linux
# out-of-memory killer does not stop the build. --build-cache lets a retry reuse what an earlier run already compiled.
./gradlew assembleRelease -PreactNativeArchitectures=arm64-v8a --no-daemon --max-workers=2 --build-cache \
  -Dorg.gradle.jvmargs="-Xmx3g -XX:MaxMetaspaceSize=768m -XX:+HeapDumpOnOutOfMemoryError" \
  -Dorg.gradle.parallel=false -Pkotlin.daemon.jvmargs="-Xmx1536m"
ls -l app/build/outputs/apk/release/
