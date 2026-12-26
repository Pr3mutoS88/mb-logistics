#!/usr/bin/env bash
# Baut alte, aktuelle und nächste Version mit einem Wegwerf-Schlüssel und startet tests/update.mjs auf dem laufenden Emulator.
set -euo pipefail
cd "$(dirname "$0")/.."
ERSTE=8074fcf25066d06f83ee00a963ae5c0160d6dbe2 # Quellcode der ersten veröffentlichten Version 1.0.1
T=$(mktemp -d)
export KEYSTORE_DIR=$T/schluessel WEGWERF_GERAET=ja
mkdir "$KEYSTORE_DIR" "$T/alt" "$T/neuer"
echo wegwerf123 >"$KEYSTORE_DIR/passwort.txt"
keytool -genkeypair -keystore "$KEYSTORE_DIR/mb-lager-tablet.jks" -alias mb-lager-tablet -storepass wegwerf123 -keypass wegwerf123 \
  -keyalg RSA -keysize 2048 -validity 30 -dname "CN=Wegwerf" 2>/dev/null

git fetch -q --depth=1 origin "$ERSTE"
git archive "$ERSTE" . | tar -x -C "$T/alt"
ln -s "$PWD/node_modules" "$T/alt/node_modules"
(cd "$T/alt" && bash scripts/build-apk.sh)

IFS=. read -r a b c <<<"$(node -p 'require("./package.json").version')"
export TEST_BASIS=http://10.0.2.2:8000/
bash scripts/build-apk.sh && cp "ausgabe/MB-Lager-Tablet-$a.$b.$c.apk" "$T/neu.apk"
export TEST_VERSION=$a.$b.$((c + 1))
bash scripts/build-apk.sh --ohne-web && cp "ausgabe/MB-Lager-Tablet-$TEST_VERSION.apk" "$T/neuer/MB-Lager-Tablet.apk"
node scripts/version-json.mjs "$T/neuer/MB-Lager-Tablet.apk" >"$T/neuer/version.json"
rm -r ausgabe # Testfassungen nicht liegen lassen

ALT=$(ls "$T"/alt/ausgabe/*.apk) NEU=$T/neu.apk NEUER_ORDNER=$T/neuer node tests/update.mjs
