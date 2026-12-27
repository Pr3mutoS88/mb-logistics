#!/usr/bin/env bash
# MB Logistics einrichten: Paketquelle eintragen und installieren (Linux Mint 22, Ubuntu 24.04 oder neuer, 64 Bit).
#
#   sudo bash setup.sh               Desktop-App; gibt es auf dem PC schon einen Heimserver, wird er mit umgestellt
#   sudo bash setup.sh komplett      Desktop-App und Heimserver
#   sudo bash setup.sh heimserver    nur der Heimserver (für iPhone/iPad)
#   sudo bash setup.sh verbinden=NAME   Desktop-App auf einem weiteren PC, die das Lager des Heimservers NAME mitbenutzt,
#                                    z. B. verbinden=linux-max.local (NAME zeigt dort: mb-logistics-heimserver --info)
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

SERVER=""
case "${1:-}" in
  verbinden=*) PAKETE=(mb-logistics); SERVER="${1#verbinden=}"
    [[ "$SERVER" =~ ^[A-Za-z0-9.-]+$ ]] || { echo "Ungültiger PC-Name: $SERVER"; exit 1; } ;;
  "") PAKETE=(mb-logistics); [ "$HEIMSERVER_DA" = 0 ] || PAKETE+=(mb-logistics-heimserver) ;;
  komplett) PAKETE=(mb-logistics mb-logistics-heimserver) ;;
  heimserver) PAKETE=(mb-logistics-heimserver) ;;
  *) echo "Unbekannte Auswahl: $1 (möglich: komplett, heimserver, verbinden=PC-NAME)"; exit 1 ;;
esac

if ! command -v gpg >/dev/null 2>&1; then apt-get update; apt-get install -y gnupg; fi
laden() { # laden URL ZIEL
  if command -v curl >/dev/null 2>&1; then curl -fsSL --proto '=https' "$1" -o "$2"; else wget -q --https-only -O "$2" "$1"; fi
}
T="$(mktemp -d)"
trap 'rm -rf "$T"' EXIT

# Weiterer PC: Zertifikat des Heimservers holen und bestätigen lassen, bevor irgendetwas geändert wird
if [ -n "$SERVER" ]; then
  echo "▶ Zertifikat von $SERVER laden …"
  ADRESSE="http://$SERVER:8080/mb-logistics-zertifikat.crt"
  if command -v curl >/dev/null 2>&1; then curl -fsS --noproxy '*' -m 15 "$ADRESSE" -o "$T/ca.crt"; else wget -q --no-proxy -T 15 -O "$T/ca.crt" "$ADRESSE"; fi ||
    { echo "✖ $SERVER ist nicht erreichbar. Ist der PC mit dem Heimserver an und im selben Netz?"; exit 1; }
  ANGABEN="$(openssl x509 -in "$T/ca.crt" -noout -ext nameConstraints 2>/dev/null || true)"
  if ! grep -q "Permitted" <<<"$ANGABEN"; then
    echo "✖ Das Zertifikat ist nicht auf dein Heimnetz beschränkt und wird deshalb nicht installiert."
    echo "  Auf $SERVER ausführen: mb-logistics-heimserver --neue-zertifizierungsstelle"
    exit 1
  fi
  echo "  Fingerabdruck: $(openssl x509 -in "$T/ca.crt" -noout -fingerprint -sha256 | sed 's/.*=//; s/:/ /g')"
  echo "  Er muss mit der Anzeige auf $SERVER übereinstimmen (dort: mb-logistics-heimserver --info)."
  read -r -p "  Stimmt er überein? [j/N] " ANTWORT || true
  case "${ANTWORT:-}" in j|J|ja|Ja) ;; *) echo "Abgebrochen. Es wurde nichts geändert."; exit 1 ;; esac
fi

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

if [ -n "$SERVER" ]; then
  install -d -m 0755 /usr/local/share/ca-certificates
  install -m 0644 "$T/ca.crt" /usr/local/share/ca-certificates/mb-logistics-heimserver.crt
  update-ca-certificates >/dev/null
  echo "▶ In der App unter „Synchronisieren“ eintragen:"
  echo "    Heimserver-Adresse:  https://$SERVER:8443"
  echo "    Sync-Schlüssel:      zeigt auf $SERVER der Befehl mb-logistics-heimserver --info"
fi

echo
echo "✔ Fertig. Neue Versionen erscheinen ab jetzt in der Aktualisierungsverwaltung."
