#!/usr/bin/env bash
# Startet einen Android-Emulator auf GitHub Actions (oder einem Linux-PC mit KVM):  API=34 GERAET=pixel_c bash tests/emulator.sh
set -euo pipefail
API=${API:-34}
GERAET=${GERAET:-pixel_c}
export ANDROID_AVD_HOME=$HOME/.android/avd # avdmanager und emulator suchen sonst an verschiedenen Orten
mkdir -p "$ANDROID_AVD_HOME"
SDK=${ANDROID_HOME:?ANDROID_HOME fehlt}
TOOLS=$(ls -d "$SDK"/cmdline-tools/*/bin | tail -1)
ABBILD="system-images;android-$API;default;x86_64"
{ yes 2>/dev/null || true; } | "$TOOLS/sdkmanager" --install "$ABBILD" emulator platform-tools >/tmp/sdkmanager.log 2>&1 || { tail -20 /tmp/sdkmanager.log; exit 1; }
echo no | "$TOOLS/avdmanager" create avd --force -n probe -k "$ABBILD" -d "$GERAET" >/dev/null
"$SDK/emulator/emulator" -avd probe -no-window -no-audio -no-boot-anim -no-snapshot -gpu swiftshader_indirect -memory 3072 >/tmp/emulator.log 2>&1 &
ADB="$SDK/platform-tools/adb"
timeout 60 "$ADB" wait-for-device || { tail -30 /tmp/emulator.log; exit 1; }
for _ in $(seq 120); do
  [ "$("$ADB" shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" = 1 ] && { echo "✔ Android $API läuft"; exit 0; }
  sleep 2
done
tail -30 /tmp/emulator.log; exit 1
