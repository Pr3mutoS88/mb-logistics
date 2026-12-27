#!/usr/bin/env bash
# Baut die Android-App (APK) – ohne Android Studio und ohne Gradle.
# Benötigt (Ubuntu/Linux Mint):
#   sudo apt install openjdk-17-jdk android-sdk-platform-23 aapt apksigner zipalign dalvik-exchange nodejs npm zip unzip
# Aufruf im Ordner android/:   bash scripts/build-apk.sh
# Ergebnis:                    ausgabe/MB-Lager-Tablet-<Version>.apk
#
# --ohne-web     vorhandenes dist/www verwenden
# --unsigniert   nur bauen (build/apk/aligned.apk), signieren später mit scripts/signieren.sh
#
# Der Signaturschlüssel liegt NICHT im Repository. Ordner mit mb-lager-tablet.jks und passwort.txt
# als keystore/ ablegen oder den Pfad in KEYSTORE_DIR angeben.
#
# Nur für tests/update-test.sh: TEST_BASIS=http://…/ (andere Update-Adresse, Debug-Zugriff) und TEST_VERSION.
set -euo pipefail
cd "$(dirname "$0")/.."

OHNE_WEB=""; UNSIGNIERT=""
for a in "$@"; do case "$a" in
  --ohne-web) OHNE_WEB=1 ;;
  --unsigniert) UNSIGNIERT=1 ;;
  *) echo "Unbekannt: $a"; exit 1 ;;
esac; done

VERSION=${TEST_VERSION:-$(node -p "require('./package.json').version")}
IFS=. read -r MA MI PA <<< "$VERSION"
VERSION_CODE=$((MA * 10000 + MI * 100 + PA))

SDK=${ANDROID_SDK:-/usr/lib/android-sdk}
ANDROID_JAR=${ANDROID_JAR:-$SDK/platforms/android-23/android.jar}
DX=${DX:-$(ls "$SDK"/build-tools/*/dx 2>/dev/null | head -1)}

fehlt() { echo "FEHLT: $1"; echo "  → $2"; exit 1; }
[ -f "$ANDROID_JAR" ] || fehlt "android.jar" "sudo apt install android-sdk-platform-23"
[ -n "$DX" ] && [ -x "$DX" ] || fehlt "dx" "sudo apt install dalvik-exchange"
command -v aapt >/dev/null || fehlt "aapt" "sudo apt install aapt"
command -v zipalign >/dev/null || fehlt "zipalign" "sudo apt install zipalign"
command -v zip >/dev/null && command -v unzip >/dev/null || fehlt "zip" "sudo apt install zip unzip"
command -v javac >/dev/null || fehlt "javac" "sudo apt install openjdk-17-jdk"

echo "== MB Logistics für Android $VERSION (Code $VERSION_CODE)"

if [ -z "$OHNE_WEB" ]; then
  [ -d node_modules ] || npm ci
  node scripts/build-web.mjs
fi
[ -f dist/www/index.html ] || fehlt "dist/www" "npm run build:web"

B=build/apk
rm -rf "$B"
mkdir -p "$B/assets" "$B/classes" "$B/gen" ausgabe
cp -r dist/www "$B/assets/www"
sed -e "s/@VERSION_CODE@/$VERSION_CODE/" -e "s/@VERSION_NAME@/$VERSION/" android/AndroidManifest.xml > "$B/AndroidManifest.xml"
cp -r android/res "$B/res"
if [ -n "${TEST_BASIS:-}" ]; then
  echo "== TESTFASSUNG mit Update-Adresse $TEST_BASIS – nicht weitergeben"
  sed -i "s#\(name=\"update_basis\">\)[^<]*#\1$TEST_BASIS#" "$B/res/values/strings.xml"
  sed -i 's#<application#<application android:debuggable="true" android:usesCleartextTraffic="true"#' "$B/AndroidManifest.xml"
fi

echo "== Ressourcen"
aapt package -f -M "$B/AndroidManifest.xml" -S "$B/res" -A "$B/assets" -J "$B/gen" -I "$ANDROID_JAR" -F "$B/unsigned.apk"

(cd "$B" && unzip -qo unsigned.apk AndroidManifest.xml -d manifest && node ../../scripts/dienst-typ.mjs manifest/AndroidManifest.xml \
  && cd manifest && zip -q ../unsigned.apk AndroidManifest.xml) # „aapt remove“ hinterließe ein Archiv, das zipalign ablehnt

echo "== Java übersetzen"
javac -nowarn -Xlint:-options -source 8 -target 8 -encoding UTF-8 -bootclasspath "$ANDROID_JAR" -d "$B/classes" \
  $(find android/java "$B/gen" -name '*.java') 2>&1 | grep -v "^Picked up JAVA_TOOL_OPTIONS" || true
[ -f "$B/classes/de/mblogistics/tablet/MainActivity.class" ] || { echo "Java-Übersetzung fehlgeschlagen"; exit 1; }
"$DX" --dex --output="$B/classes.dex" "$B/classes" 2>&1 | grep -v "^Picked up JAVA_TOOL_OPTIONS" || true
(cd "$B" && aapt add unsigned.apk classes.dex >/dev/null)

zipalign -f -p 4 "$B/unsigned.apk" "$B/aligned.apk"
[ -z "$UNSIGNIERT" ] || { echo "== Fertig, noch ohne Signatur: $B/aligned.apk"; exit 0; }
bash scripts/signieren.sh "$B/aligned.apk" "ausgabe/MB-Lager-Tablet-$VERSION.apk"
