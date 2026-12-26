#!/usr/bin/env bash
# Baut die Android-App (APK) – ohne Android Studio und ohne Gradle.
# Benötigt (Ubuntu/Linux Mint):
#   sudo apt install openjdk-17-jdk android-sdk-platform-23 aapt apksigner zipalign dalvik-exchange nodejs npm
# Aufruf im Ordner android/:   bash scripts/build-apk.sh
# Ergebnis:                    ausgabe/MB-Lager-Tablet-<Version>.apk
#
# Der Signaturschlüssel liegt NICHT im Repository. Ordner mit mb-lager-tablet.jks und passwort.txt
# als keystore/ ablegen oder den Pfad in KEYSTORE_DIR angeben.
set -euo pipefail
cd "$(dirname "$0")/.."

VERSION=$(node -p "require('./package.json').version")
IFS=. read -r MA MI PA <<< "$VERSION"
VERSION_CODE=$((MA * 10000 + MI * 100 + PA))

SDK=${ANDROID_SDK:-/usr/lib/android-sdk}
ANDROID_JAR=${ANDROID_JAR:-$SDK/platforms/android-23/android.jar}
DX=${DX:-$(ls "$SDK"/build-tools/*/dx 2>/dev/null | head -1)}
KEYSTORE_DIR=${KEYSTORE_DIR:-keystore}
KEYSTORE=$KEYSTORE_DIR/mb-lager-tablet.jks
ALIAS=mb-lager-tablet

fehlt() { echo "FEHLT: $1"; echo "  → $2"; exit 1; }
[ -f "$ANDROID_JAR" ] || fehlt "android.jar" "sudo apt install android-sdk-platform-23"
[ -n "$DX" ] && [ -x "$DX" ] || fehlt "dx" "sudo apt install dalvik-exchange"
command -v aapt >/dev/null || fehlt "aapt" "sudo apt install aapt"
command -v zipalign >/dev/null || fehlt "zipalign" "sudo apt install zipalign"
command -v apksigner >/dev/null || fehlt "apksigner" "sudo apt install apksigner"
command -v javac >/dev/null || fehlt "javac" "sudo apt install openjdk-17-jdk"
[ -f "$KEYSTORE" ] || fehlt "Signaturschlüssel $KEYSTORE" "Ordner mit dem Schlüssel über KEYSTORE_DIR angeben (nie neu erzeugen, sonst sind keine Updates möglich)"

echo "== MB Lager Tablet $VERSION (Code $VERSION_CODE)"

if [ "${1:-}" != "--ohne-web" ]; then
  [ -d node_modules ] || npm ci
  node scripts/build-web.mjs
fi
[ -f dist/www/index.html ] || fehlt "dist/www" "npm run build:web"

B=build/apk
rm -rf "$B"
mkdir -p "$B/assets" "$B/classes" ausgabe
cp -r dist/www "$B/assets/www"
sed -e "s/@VERSION_CODE@/$VERSION_CODE/" -e "s/@VERSION_NAME@/$VERSION/" android/AndroidManifest.xml > "$B/AndroidManifest.xml"

echo "== Ressourcen"
aapt package -f -M "$B/AndroidManifest.xml" -S android/res -A "$B/assets" -I "$ANDROID_JAR" -F "$B/unsigned.apk"

echo "== Java übersetzen"
javac -nowarn -Xlint:-options -source 8 -target 8 -encoding UTF-8 -bootclasspath "$ANDROID_JAR" -d "$B/classes" \
  $(find android/java -name '*.java') 2>&1 | grep -v "^Picked up JAVA_TOOL_OPTIONS" || true
[ -f "$B/classes/de/mblogistics/tablet/MainActivity.class" ] || { echo "Java-Übersetzung fehlgeschlagen"; exit 1; }
"$DX" --dex --output="$B/classes.dex" "$B/classes" 2>&1 | grep -v "^Picked up JAVA_TOOL_OPTIONS" || true
(cd "$B" && aapt add unsigned.apk classes.dex >/dev/null)

echo "== Ausrichten und signieren"
zipalign -f -p 4 "$B/unsigned.apk" "$B/aligned.apk"
PASS=$(cat "$KEYSTORE_DIR/passwort.txt")
OUT="ausgabe/MB-Lager-Tablet-$VERSION.apk"
apksigner sign --ks "$KEYSTORE" --ks-key-alias "$ALIAS" --ks-pass "pass:$PASS" --key-pass "pass:$PASS" --out "$OUT" "$B/aligned.apk" 2>&1 | grep -v "^Picked up JAVA_TOOL_OPTIONS" || true
apksigner verify "$OUT" 2>&1 | grep -v "^Picked up JAVA_TOOL_OPTIONS" || true
rm -f "$OUT.idsig"

echo "== Fertig: $OUT ($(du -h "$OUT" | cut -f1))"
aapt dump badging "$OUT" | grep -E "^(package|sdkVersion|targetSdkVersion|uses-permission)" | sed 's/^/   /'
