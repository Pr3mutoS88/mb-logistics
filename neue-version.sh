#!/usr/bin/env bash
# MB Logistics – neue Version mit einem Befehl installieren.
#
# Im entpackten Quellcode-Ordner ausführen:
#   bash neue-version.sh
#
# Was passiert:
#   1. Pakete installieren, Tests ausführen, Web-App bauen
#   2. Heimserver: Programmdateien und App aktualisieren (der Ordner daten/ wird nie angefasst), Dienst neu starten
#   3. Desktop-App bauen und installieren (fragt nach dem Passwort für „sudo“)
#
# Optionen:
#   --ohne-desktop   Desktop-App nicht neu bauen (z. B. wenn sich nur die Web-App geändert hat)
#   --heimserver=PFAD  anderer Heimserver-Ordner (Standard: ~/Dokumente/MB-Logistics-Heimserver)
set -euo pipefail

QUELLE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
HEIMSERVER="${MB_HEIMSERVER:-$HOME/Dokumente/MB-Logistics-Heimserver}"
DESKTOP=1
for arg in "$@"; do
  case "$arg" in
    --ohne-desktop) DESKTOP=0 ;;
    --heimserver=*) HEIMSERVER="${arg#--heimserver=}" ;;
    -h|--help) sed -n 2,16p "$0"; exit 0 ;;
    *) echo "Unbekannte Option: $arg (Hilfe: bash neue-version.sh --help)"; exit 1 ;;
  esac
done

schritt() { printf '\n\033[1;32m▶ %s\033[0m\n' "$1"; }
fehler() { printf '\n\033[1;31m✖ %s\033[0m\n' "$1"; exit 1; }

cd "$QUELLE"
VERSION="$(node -p 'require("./package.json").version')"
echo "MB Logistics $VERSION installieren"
echo "Quellcode:  $QUELLE"
echo "Heimserver: $HEIMSERVER"
[ -f "$HEIMSERVER/daten/einstellungen.json" ] || fehler "Im Ordner $HEIMSERVER ist kein eingerichteter Heimserver (daten/einstellungen.json fehlt). Pfad mit --heimserver=… angeben."

schritt "1/5 Pakete installieren"
if [ -f package-lock.json ]; then npm ci --no-audit --no-fund; else npm install --no-audit --no-fund; fi

schritt "2/5 Tests"
npm test || fehler "Tests fehlgeschlagen – es wurde nichts installiert."

schritt "3/5 Web-App bauen"
npm run build

schritt "4/5 Heimserver aktualisieren"
for datei in heimserver.mjs syncCore.mjs sicherheit.mjs einrichten.sh app-aktualisieren.sh ANLEITUNG.md; do
  if [ -f "heimserver/$datei" ]; then
    cp "heimserver/$datei" "$HEIMSERVER/$datei.neu"
    mv "$HEIMSERVER/$datei.neu" "$HEIMSERVER/$datei"
  fi
done
chmod +x "$HEIMSERVER/einrichten.sh" "$HEIMSERVER/app-aktualisieren.sh"
"$HEIMSERVER/app-aktualisieren.sh" "$QUELLE/dist"
if systemctl --user cat mb-logistics-heimserver >/dev/null 2>&1; then
  systemctl --user restart mb-logistics-heimserver
  for _ in 1 2 3 4 5 6 7 8 9 10; do
    sleep 1
    journalctl --user -u mb-logistics-heimserver --since "-15s" --no-pager 2>/dev/null | grep -q "läuft" && break
  done
  if systemctl --user is-active --quiet mb-logistics-heimserver; then
    journalctl --user -u mb-logistics-heimserver -n 3 --no-pager -o cat | grep -m1 "läuft" || true
  else
    journalctl --user -u mb-logistics-heimserver -n 20 --no-pager
    fehler "Der Heimserver ist nach dem Neustart nicht gestartet (Ausgabe oben)."
  fi
else
  echo "Hinweis: Kein Autostart-Dienst eingerichtet – den Heimserver bitte selbst neu starten (node heimserver.mjs)."
fi

if [ "$DESKTOP" = 1 ]; then
  schritt "5/5 Desktop-App bauen und installieren"
  npm run tauri build
  DEB="$(ls -t src-tauri/target/release/bundle/deb/*.deb | head -n1)"
  sudo apt install -y "./$DEB"
else
  schritt "5/5 Desktop-App übersprungen (--ohne-desktop)"
fi

printf '\n\033[1;32m✔ MB Logistics %s ist installiert.\033[0m\n' "$VERSION"
echo "iPhone/iPad: App im WLAN öffnen – oben erscheint „Neue Version verfügbar“ → „Jetzt aktualisieren“."
echo "(Einmalig beim Wechsel von 2.2.x: App im WLAN öffnen, dann ganz schließen und neu öffnen.)"
