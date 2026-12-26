#!/usr/bin/env bash
# MB Logistics einrichten: Paketquelle eintragen und installieren (Linux Mint 22, Ubuntu 24.04 oder neuer, 64 Bit).
#
#   sudo bash setup.sh               Desktop-App; gibt es auf dem PC schon einen Heimserver, wird er mit umgestellt
#   sudo bash setup.sh komplett      Desktop-App und Heimserver
#   sudo bash setup.sh heimserver    nur der Heimserver (für iPhone/iPad)
#
# Einmalig pro Rechner, auch wenn MB Logistics schon installiert ist. Danach erscheinen neue Versionen in der
# Aktualisierungsverwaltung. Lagerdaten werden nicht verändert.
set -euo pipefail

APT_URL="@APT_URL@"
FINGERABDRUCK="@FINGERABDRUCK@"
SCHLUESSEL="/etc/apt/keyrings/mb-logistics.asc"
QUELLE="/etc/apt/sources.list.d/mb-logistics.sources"

[ "$(id -u)" = 0 ] || { echo "Bitte mit Administratorrechten ausführen: sudo bash $0"; exit 1; }
if [ "$(dpkg --print-architecture)" != amd64 ]; then echo "MB Logistics gibt es nur für 64-Bit-PCs (amd64)."; exit 1; fi

# Benutzer, der sudo aufgerufen hat: Unter seinem Konto läuft der Heimserver.
NUTZER="${SUDO_USER:-}"
[ "$NUTZER" != root ] || NUTZER=""
HEIM=""
[ -z "$NUTZER" ] || HEIM="$(getent passwd "$NUTZER" | cut -d: -f6)"
HEIMSERVER_DA=0
[ -n "$HEIM" ] && [ -f "$HEIM/.config/systemd/user/mb-logistics-heimserver.service" ] && HEIMSERVER_DA=1

case "${1:-}" in
  "") PAKETE=(mb-logistics); [ "$HEIMSERVER_DA" = 0 ] || PAKETE+=(mb-logistics-heimserver) ;;
  komplett) PAKETE=(mb-logistics mb-logistics-heimserver) ;;
  heimserver) PAKETE=(mb-logistics-heimserver) ;;
  *) echo "Unbekannte Auswahl: $1 (möglich: komplett, heimserver)"; exit 1 ;;
esac

if ! command -v gpg >/dev/null 2>&1; then apt-get update; apt-get install -y gnupg; fi
laden() { # laden URL ZIEL
  if command -v curl >/dev/null 2>&1; then curl -fsSL --proto '=https' "$1" -o "$2"; else wget -q --https-only -O "$2" "$1"; fi
}
T="$(mktemp -d)"
trap 'rm -rf "$T"' EXIT

echo "▶ Schlüssel der Paketquelle laden und prüfen …"
laden "$APT_URL/mb-logistics.asc" "$T/schluessel.asc" || { echo "✖ $APT_URL ist nicht erreichbar. Internetverbindung prüfen."; exit 1; }
IST="$(gpg --batch --show-keys --with-colons "$T/schluessel.asc" 2>/dev/null | awk -F: '/^fpr:/ && !n++ {print $10}')"
if [ "$IST" != "$FINGERABDRUCK" ]; then
  echo "✖ Der Schlüssel passt nicht zum erwarteten Fingerabdruck. Es wurde nichts geändert."
  echo "  erwartet: $FINGERABDRUCK"
  echo "  erhalten: ${IST:-keiner}"
  exit 1
fi

echo "▶ Paketquelle eintragen …"
install -d -m 0755 /etc/apt/keyrings
install -m 0644 "$T/schluessel.asc" "$SCHLUESSEL"
cat >"$QUELLE" <<EOF
Types: deb
URIs: $APT_URL
Suites: stable
Components: main
Architectures: amd64
Signed-By: $SCHLUESSEL
EOF
chmod 0644 "$QUELLE"
apt-get update
# apt meldet eine nicht erreichbare Quelle nur als Warnung, deshalb hier ausdrücklich prüfen
STAND="$(apt-cache policy "${PAKETE[0]}")"
if ! grep -qF "$APT_URL" <<<"$STAND"; then echo "✖ Die Paketquelle konnte nicht geladen werden. Bitte später erneut versuchen."; exit 1; fi

echo "▶ Installieren …"
apt-get install -y "${PAKETE[@]}"

if [[ " ${PAKETE[*]} " == *" mb-logistics-heimserver "* ]]; then
  UID_NUTZER=""
  [ -z "$NUTZER" ] || UID_NUTZER="$(id -u "$NUTZER")"
  if [ -n "$UID_NUTZER" ] && [ -S "/run/user/$UID_NUTZER/bus" ]; then
    echo "▶ Heimserver für $NUTZER einrichten …"
    (cd / && runuser -u "$NUTZER" -- env HOME="$HEIM" USER="$NUTZER" XDG_RUNTIME_DIR="/run/user/$UID_NUTZER" \
      DBUS_SESSION_BUS_ADDRESS="unix:path=/run/user/$UID_NUTZER/bus" mb-logistics-heimserver)
  else
    echo "Noch ein Schritt, ohne sudo im eigenen Benutzerkonto:  mb-logistics-heimserver"
  fi
fi

echo
echo "✔ Fertig. Neue Versionen erscheinen ab jetzt in der Aktualisierungsverwaltung."
