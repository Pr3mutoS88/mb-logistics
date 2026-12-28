#!/usr/bin/env bash
# Baut die Linux-Pakete und den Installer nach installer/ausgabe/:
#
#   SCHLUESSEL=oeffentlicher-schluessel.asc npm run pakete
#
#   MB-Logistics-Desktop.deb      Paket mb-logistics (Desktop-App)
#   MB-Logistics-Heimserver.deb   Paket mb-logistics-heimserver (Heimserver mit Web-App für iPhone/iPad)
#   MB-Logistics-Heimserver.run   Installer mit Einrichtung, nur Heimserver
#   MB-Logistics-Komplett.run     Installer mit Einrichtung, Desktop-App und Heimserver
#   MB-Logistics-Web.tar.gz       eigenständige Web-App für die Produktseite (Ordner app/)
#
# Umgebung:
#   SCHLUESSEL   öffentlicher Schlüssel der Paketquelle (ASCII), wird in die Pakete eingesetzt. Pflicht.
#   APT_URL      Adresse der Paketquelle (Standard: Produktseite/apt)
#   DEB          fertiges Tauri-Paket verwenden statt neu zu bauen
#   PAKETVERSION abweichende Paketversion (nur für Tests)
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."

APT_URL="${APT_URL:-https://pr3mutos88.github.io/mb-logistics/apt}"
VERSION="$(node -p 'require("./package.json").version')"
PAKETVERSION="${PAKETVERSION:-$VERSION}"
AUS="$PWD/installer/ausgabe"
grep -q "BEGIN PGP PUBLIC KEY BLOCK" "${SCHLUESSEL:?SCHLUESSEL (öffentlicher Schlüssel) fehlt}" || { echo "Kein öffentlicher Schlüssel: $SCHLUESSEL"; exit 1; }
if grep -q "PRIVATE KEY" "$SCHLUESSEL"; then echo "ABBRUCH: $SCHLUESSEL enthält einen geheimen Schlüssel."; exit 1; fi

if [ -z "${DEB:-}" ]; then
  npm run tauri build
  DEB="$(ls -t "${CARGO_TARGET_DIR:-src-tauri/target}"/release/bundle/deb/*.deb | head -n1)"
fi
[ -f "$DEB" ] || { echo "Tauri-Paket nicht gefunden"; exit 1; }
[ -f dist/index.html ] || { echo "dist/ fehlt (npm run build)"; exit 1; }
[ -f dist-app/index.html ] || { echo "dist-app/ fehlt (npm run build:app)"; exit 1; }

T="$(mktemp -d)"
trap 'rm -rf "$T"' EXIT
mkdir -p "$AUS"

# ----------------------------------------------------- Eigenständige Web-App
tar -C dist-app --sort=name --owner=0 --group=0 --mode='u=rwX,go=rX' -czf "$AUS/MB-Logistics-Web.tar.gz" .
echo "✔ MB-Logistics-Web.tar.gz ($(du -h "$AUS/MB-Logistics-Web.tar.gz" | cut -f1))"

einsetzen() { # Vorlage mit Schlüssel und Adresse ausgeben
  node -e '
    const fs = require("fs"), [f, k, u] = process.argv.slice(1);
    process.stdout.write(fs.readFileSync(f, "utf8").replace("@APT_URL@", () => u).replace("@SCHLUESSEL@", () => fs.readFileSync(k, "utf8").trim()));
  ' "$1" "$SCHLUESSEL" "$APT_URL"
}
skript() { # skript ZIEL TEIL…   Teile zu einem Paketskript zusammensetzen
  local ziel="$1"; shift
  { printf '#!/bin/sh\nset -e\n'; for teil in "$@"; do einsetzen "$teil"; done; printf 'exit 0\n'; } >"$ziel"
  chmod 0755 "$ziel"
  sh -n "$ziel"
}
packen() { # packen WURZEL ZIEL   Größe und Prüfsummen neu berechnen, Paket bauen
  sed -i "/^Installed-Size:/d; s/^Version:.*/Version: $PAKETVERSION/" "$1/DEBIAN/control"
  sed -i "/^Version:/a Installed-Size: $(du -k -s --exclude=DEBIAN "$1" | cut -f1)" "$1/DEBIAN/control"
  (cd "$1" && find . -type f -not -path './DEBIAN/*' -printf '%P\0' | sort -z | xargs -0 md5sum >DEBIAN/md5sums)
  find "$1" -type d -exec chmod 0755 {} +
  dpkg-deb --root-owner-group -Zxz -b "$1" "$2" >/dev/null
  echo "✔ $(basename "$2") ($(du -h "$2" | cut -f1))"
}

# ---------------------------------------------------------------- Desktop-App
D="$T/desktop"
dpkg-deb -R "$DEB" "$D"
for s in postinst postrm preinst prerm; do [ ! -e "$D/DEBIAN/$s" ] || { echo "Unerwartetes Paketskript $s im Tauri-Paket"; exit 1; }; done
skript "$D/DEBIAN/postinst" pakete/paketquelle.sh
sed 's/@ANDERES@/mb-logistics-heimserver/' pakete/postrm.sh >"$T/postrm-d"
skript "$D/DEBIAN/postrm" "$T/postrm-d"
packen "$D" "$AUS/MB-Logistics-Desktop.deb"

# ----------------------------------------------------------------- Heimserver
H="$T/heimserver"
P="$H/usr/share/mb-logistics-heimserver"
mkdir -p "$H/DEBIAN" "$P" "$H/usr/bin" "$H/usr/share/applications" "$H/usr/share/icons/hicolor/512x512/apps" "$H/usr/share/doc/mb-logistics-heimserver"
install -m 0644 heimserver/heimserver.mjs heimserver/syncCore.mjs heimserver/sicherheit.mjs heimserver/zertifikat.mjs heimserver/ANLEITUNG.md "$P/"
install -m 0755 heimserver/einrichten.sh "$P/"
: >"$P/.paket"
cp -r dist "$P/app"
find "$P/app" -type f -exec chmod 0644 {} +
ln -s ../share/mb-logistics-heimserver/einrichten.sh "$H/usr/bin/mb-logistics-heimserver"
install -m 0644 pakete/mb-logistics-heimserver.desktop "$H/usr/share/applications/"
install -m 0644 public/pwa-512.png "$H/usr/share/icons/hicolor/512x512/apps/mb-logistics-heimserver.png"
install -m 0644 public/THIRD-PARTY-NOTICES.txt "$H/usr/share/doc/mb-logistics-heimserver/"
cat >"$H/DEBIAN/control" <<EOF
Package: mb-logistics-heimserver
Version: $PAKETVERSION
Architecture: all
Maintainer: Maximilian Baumbach <Pr3mutoS88@users.noreply.github.com>
Depends: nodejs (>= 18), openssl
Recommends: avahi-daemon
Section: utils
Priority: optional
Homepage: https://pr3mutos88.github.io/mb-logistics/
Description: MB Logistics Heimserver
 Stellt MB Logistics im eigenen WLAN für iPhone und iPad bereit und gleicht
 die Lagerdaten aller Geräte ab. Einrichten mit: mb-logistics-heimserver
EOF
skript "$H/DEBIAN/postinst" pakete/paketquelle.sh pakete/heimserver-dienst.sh pakete/heimserver-postinst.sh
skript "$H/DEBIAN/prerm" pakete/heimserver-dienst.sh pakete/heimserver-prerm.sh
sed 's/@ANDERES@/mb-logistics/' pakete/postrm.sh >"$T/postrm-h"
skript "$H/DEBIAN/postrm" "$T/postrm-h"
packen "$H" "$AUS/MB-Logistics-Heimserver.deb"

# ------------------------------------------------------------------ Installer
run_bauen() { # run_bauen VARIANTE DATEINAME PAKET…
  local art="$1" ziel="$AUS/$2" inhalt="$T/run-$1"; shift 2
  mkdir -p "$inhalt"
  cp "$@" "$inhalt/"
  sed -e "s/__VERSION__/$PAKETVERSION/g" -e "s/__YEAR__/$(date +%Y)/g" -e "s/__VARIANTE__/$art/g" \
    -e "s/__DATEINAME__/$(basename "$ziel")/g" installer/installer.sh >"$ziel"
  printf '\n__NUTZDATEN_BEGINNEN__\n' >>"$ziel"
  tar -C "$inhalt" --owner=0 --group=0 -cf - . >>"$ziel"
  chmod +x "$ziel"
  echo "✔ $(basename "$ziel") ($(du -h "$ziel" | cut -f1))"
}
run_bauen heimserver MB-Logistics-Heimserver.run "$AUS/MB-Logistics-Heimserver.deb"
run_bauen komplett MB-Logistics-Komplett.run "$AUS/MB-Logistics-Heimserver.deb" "$AUS/MB-Logistics-Desktop.deb"
