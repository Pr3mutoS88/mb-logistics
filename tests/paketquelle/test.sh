#!/usr/bin/env bash
# Prüft Pakete, Paketquelle und Umstieg auf einem Wegwerf-Rechner (GitHub Actions). Nicht auf dem eigenen PC ausführen:
# Der Test installiert und entfernt MB Logistics.
#
#   DEB=tauri-paket.deb WEGWERF_RECHNER=ja bash tests/paketquelle/test.sh
#
# Ablauf: Heimserver im Stil von 2.8.1 anlegen → setup.sh → Umstieg prüfen → neue Version in die Quelle legen
# → „apt upgrade“ → prüfen, dass der Heimserver neu gestartet und die Lagerdaten unverändert sind → entfernen.
set -euo pipefail
[ "${WEGWERF_RECHNER:-}" = ja ] || { sed -n '2,6p' "$0"; exit 2; }
[ "$(id -u)" != 0 ] || { echo "Als normaler Benutzer mit sudo ausführen"; exit 2; }
cd "$(dirname "${BASH_SOURCE[0]}")/../.."
export XDG_RUNTIME_DIR="/run/user/$(id -u)" DBUS_SESSION_BUS_ADDRESS="unix:path=/run/user/$(id -u)/bus"
DEB="$(readlink -f "${DEB:?DEB fehlt}")"; export DEB
VERSION="$(node -p 'require("./package.json").version')"
NEU="$VERSION+test1"
T="$(mktemp -d)"
export GNUPGHOME="$T/gnupg"; mkdir -m 700 "$GNUPGHOME"
HS="$HOME/Dokumente/MB-Logistics-Heimserver"
DIENST=mb-logistics-heimserver
[ ! -e "$HS" ] || { echo "$HS gibt es schon – Abbruch"; exit 2; }

ok() { printf '\033[32m✔\033[0m %s\n' "$1"; }
nein() { printf '\033[31m✖ %s\033[0m\n' "$1"; systemctl --user status "$DIENST" --no-pager 2>&1 | tail -n 20 || true; exit 1; }
warten() { for _ in $(seq 20); do curl -fsS http://127.0.0.1:8080/ >/dev/null 2>&1 && return 0; sleep 0.5; done; return 1; }
summe() { (cd "$HS/daten" && find . -type f ! -name '*.tmp' -print0 | sort -z | xargs -0 sha256sum | sha256sum); }
kennung() { systemctl --user show -p MainPID --value "$DIENST"; }

# ---------------------------------------------------------------- Wegwerf-Schlüssel und Paketquelle auf 127.0.0.1
gpg --batch --quiet --passphrase '' --quick-gen-key "MB Logistics TEST" ed25519 sign never
FPR="$(gpg --batch --list-secret-keys --with-colons | awk -F: '/^fpr:/ && !n++ {print $10}')"
export SCHLUESSEL="$T/test.asc" APT_URL="http://127.0.0.1:9000/apt"
gpg --batch --armor --export "$FPR" >"$SCHLUESSEL"
mkdir -p "$T/web"
(cd "$T/web" && exec python3 -m http.server 9000 --bind 127.0.0.1 >/dev/null 2>&1) &
WEB=$!
trap 'kill $WEB 2>/dev/null || true' EXIT
quelle() { # quelle VERSION
  PAKETVERSION="$1" bash scripts/pakete-bauen.sh >/dev/null
  [ ! -e "$T/web/apt" ] || mv "$T/web/apt" "$T/alt-$RANDOM"
  bash scripts/paketquelle-bauen.sh installer/ausgabe "$T/web/apt" "$APT_URL" "$FPR"
}
quelle "$VERSION"

# ---------------------------------------------------------------- Heimserver wie in 2.8.1 (Programm im Datenordner)
mkdir -p "$HS" "$HOME/.config/systemd/user"
cp heimserver/* "$HS/"; cp -r dist "$HS/app"
(cd "$HS" && ./einrichten.sh --ohne-autostart >/dev/null)
echo '{"probe":"unveraendert"}' >"$HS/daten/sicherungen/probe.json"
cat >"$HOME/.config/systemd/user/$DIENST.service" <<EOF
[Unit]
Description=alt
[Service]
ExecStart=$(command -v node) $HS/heimserver.mjs
WorkingDirectory=$HS
Restart=on-failure
[Install]
WantedBy=default.target
EOF
systemctl --user daemon-reload
systemctl --user enable --now "$DIENST" 2>/dev/null
warten || nein "alter Heimserver startet nicht"
VORHER="$(summe)"

# ---------------------------------------------------------------- Einrichten über setup.sh, ohne Auswahl
curl -fsS "$APT_URL/setup.sh" | sed "s/--proto '=https'//" >"$T/setup.sh"
sed "s/^FINGERABDRUCK=.*/FINGERABDRUCK=\"$(printf '0%.0s' $(seq 40))\"/" "$T/setup.sh" >"$T/falsch.sh"
if sudo bash "$T/falsch.sh" >/dev/null 2>&1; then nein "falscher Fingerabdruck wurde angenommen"; fi
[ ! -e /etc/apt/sources.list.d/mb-logistics.sources ] || nein "trotz falschem Fingerabdruck eingetragen"
ok "falscher Schlüssel wird abgelehnt"
sudo bash "$T/setup.sh" >"$T/setup.log" 2>&1 || { cat "$T/setup.log"; nein "setup.sh fehlgeschlagen"; }
for p in mb-logistics mb-logistics-heimserver; do
  [ "$(dpkg-query -W -f='${Version}' $p)" = "$VERSION" ] || nein "$p nicht in Version $VERSION"
done
ok "Desktop-App und vorhandener Heimserver umgestellt"
warten || nein "Heimserver läuft nach dem Umstieg nicht"
grep -q /usr/share/mb-logistics-heimserver/heimserver.mjs <<<"$(systemctl --user show -p ExecStart --value "$DIENST")" || nein "läuft nicht aus dem Paket"
[ "$(summe)" = "$VORHER" ] || nein "Lagerdaten verändert"
[ ! -e "$HS/heimserver.mjs" ] && [ -f "$HS/altes-programm/heimserver.mjs" ] || nein "alte Programmdateien nicht verschoben"
grep -q "MB Logistics" <<<"$(curl -fsS --cacert "$HS/daten/zertifikate/mb-logistics-ca.crt" https://localhost:8443/)" || nein "Web-App nicht über HTTPS"
grep -q "Sync-Schlüssel" <<<"$(mb-logistics-heimserver --info)" || nein "--info"
ok "Lagerdaten, Zertifikate und Sync-Schlüssel unverändert"

# ---------------------------------------------------------------- Weiterer PC: Zertifikat des Heimservers bestätigen
CA_DATEI=/usr/local/share/ca-certificates/mb-logistics-heimserver.crt
if echo n | sudo bash "$T/setup.sh" verbinden=localhost >"$T/verbinden.log" 2>&1; then nein "ohne Bestätigung verbunden"; fi
[ ! -e "$CA_DATEI" ] || nein "Zertifikat trotz Ablehnung installiert"
if curl -fsS https://localhost:8443/ >/dev/null 2>&1; then nein "Zertifikat galt schon vorher"; fi
echo j | sudo bash "$T/setup.sh" verbinden=localhost >"$T/verbinden.log" 2>&1 || { cat "$T/verbinden.log"; nein "verbinden fehlgeschlagen"; }
curl -fsS https://localhost:8443/ >/dev/null || nein "Heimserver wird nach dem Verbinden nicht vertraut"
SYNC="$(node -p 'JSON.parse(require("fs").readFileSync(process.argv[1])).syncKey' "$HS/daten/einstellungen.json")"
grep -qi "access-control-allow-origin: tauri://localhost" <<<"$(curl -fsS -D - -o /dev/null -H "Origin: tauri://localhost" -H "X-Sync-Key: $SYNC" https://localhost:8443/api/status)" ||
  nein "Desktop-App eines anderen PCs darf nicht zugreifen"
sudo rm "$CA_DATEI"; sudo update-ca-certificates --fresh >/dev/null
[ "$(summe)" = "$VORHER" ] || nein "Lagerdaten durch das Verbinden verändert"
ok "weiterer PC kann sich mit dem Heimserver verbinden"

# ---------------------------------------------------------------- Update über apt
ALT_PID="$(kennung)"
quelle "$NEU"
sudo apt-get update >/dev/null
grep -qF "($NEU" <<<"$(apt-get -s upgrade | grep "^Inst mb-logistics-heimserver")" || nein "Update wird nicht angeboten"
sudo apt-get upgrade -y >"$T/upgrade.log" 2>&1 || { cat "$T/upgrade.log"; nein "Update fehlgeschlagen"; }
[ "$(dpkg-query -W -f='${Version}' mb-logistics-heimserver)" = "$NEU" ] || nein "Heimserver nicht aktualisiert"
[ "$(dpkg-query -W -f='${Version}' mb-logistics)" = "$NEU" ] || nein "Desktop-App nicht aktualisiert"
warten || nein "Heimserver läuft nach dem Update nicht"
[ "$(kennung)" != "$ALT_PID" ] || nein "Heimserver wurde nicht neu gestartet"
[ "$(summe)" = "$VORHER" ] || nein "Lagerdaten durch das Update verändert"
ok "Update über apt: Heimserver neu gestartet, Lagerdaten unverändert"

# ---------------------------------------------------------------- Entfernen
sudo apt-get purge -y mb-logistics >/dev/null 2>&1
[ -e /etc/apt/sources.list.d/mb-logistics.sources ] || nein "Quelle zu früh entfernt"
sudo apt-get purge -y mb-logistics-heimserver >/dev/null 2>&1
[ ! -e /etc/apt/sources.list.d/mb-logistics.sources ] || nein "Quelle nicht entfernt"
systemctl --user is-active --quiet "$DIENST" && nein "Heimserver läuft noch"
[ "$(summe)" = "$VORHER" ] || nein "Lagerdaten durch das Entfernen verändert"
ok "Entfernen lässt die Lagerdaten stehen"

# ---------------------------------------------------------------- Installer (.run) auf leerem Stand
mv "$HS" "$T/alter-heimserver"
echo j | bash installer/ausgabe/MB-Logistics-Komplett.run --text >"$T/run.log" 2>&1 </dev/stdin || { cat "$T/run.log"; nein "Installer fehlgeschlagen"; }
warten || nein "Heimserver läuft nach dem Installer nicht"
[ -e /etc/apt/sources.list.d/mb-logistics.sources ] || nein "Installer trägt die Paketquelle nicht ein"
echo j | bash installer/ausgabe/MB-Logistics-Komplett.run --text --deinstallieren >"$T/run2.log" 2>&1 || { cat "$T/run2.log"; nein "Deinstallieren"; }
[ -f "$HS/daten/einstellungen.json" ] || nein "Deinstallieren hat Lagerdaten entfernt"
ok "Installer: Neuinstallation und Entfernen"
echo "Alle Prüfungen bestanden"
