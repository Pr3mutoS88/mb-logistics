#!/usr/bin/env bash
# Baut alle Linux-Downloads nach installer/ausgabe/:
#
#   npm run installer
#
#   MB-Logistics-Desktop.deb      Desktop-App allein
#   MB-Logistics-Heimserver.run   Heimserver mit Web-App für iPhone/iPad
#   MB-Logistics-Komplett.run     Desktop-App und Heimserver zusammen
#
# Die .run-Dateien bestehen aus installer/installer.sh und einem angehängten tar.gz mit den fertigen Programmen.
# Optionen:  --ohne-pruefung   Tests überspringen
#            DEB=PFAD          vorhandenes Desktop-Paket verwenden statt neu zu bauen
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."

VERSION="$(node -p 'require("./package.json").version')"
SERVER_VERSION="$(sed -n 's/^const SERVER_VERSION = "\(.*\)";/\1/p' heimserver/heimserver.mjs)"
[ -n "$SERVER_VERSION" ] || { echo "SERVER_VERSION in heimserver/heimserver.mjs nicht gefunden"; exit 1; }
JAHR="$(date +%Y)"

if [ "${1:-}" != "--ohne-pruefung" ]; then
  echo "▶ Prüfen"
  npm run check
fi
if [ -z "${DEB:-}" ]; then
  echo "▶ Web-App und Desktop-App bauen"
  npm run tauri build
  DEB="$(ls -t "${CARGO_TARGET_DIR:-src-tauri/target}"/release/bundle/deb/*.deb | head -n1)"
fi
[ -f "$DEB" ] || { echo "Desktop-Paket nicht gefunden"; exit 1; }
[ -f dist/index.html ] || { echo "dist/ fehlt (npm run build)"; exit 1; }

ARBEIT="$(mktemp -d)"
trap 'rm -rf "$ARBEIT"' EXIT
mkdir -p installer/ausgabe

run_bauen() { # run_bauen VARIANTE DATEINAME
  local inhalt="$ARBEIT/$1" ziel="installer/ausgabe/$2"
  mkdir -p "$inhalt/heimserver"
  for datei in heimserver.mjs syncCore.mjs sicherheit.mjs einrichten.sh app-aktualisieren.sh ANLEITUNG.md; do
    cp -p "heimserver/$datei" "$inhalt/heimserver/"
  done
  cp -r dist "$inhalt/dist"
  if [ "$1" = "komplett" ]; then mkdir -p "$inhalt/pakete"; cp "$DEB" "$inhalt/pakete/"; fi
  tar -C "$inhalt" --owner=0 --group=0 -czf "$ARBEIT/$1.tar.gz" .
  sed -e "s/__VERSION__/$VERSION/g" -e "s/__SERVER_VERSION__/$SERVER_VERSION/g" -e "s/__YEAR__/$JAHR/g" \
    -e "s/__VARIANTE__/$1/g" -e "s/__DATEINAME__/$2/g" installer/installer.sh >"$ziel"
  printf '\n__NUTZDATEN_BEGINNEN__\n' >>"$ziel"
  cat "$ARBEIT/$1.tar.gz" >>"$ziel"
  chmod +x "$ziel"
  bash -n <(sed '/^__NUTZDATEN_BEGINNEN__$/q' "$ziel")
  echo "✔ $ziel ($(du -h "$ziel" | cut -f1))"
}
echo "▶ Installationsdateien packen"
cp "$DEB" installer/ausgabe/MB-Logistics-Desktop.deb
run_bauen heimserver MB-Logistics-Heimserver.run
run_bauen komplett MB-Logistics-Komplett.run
