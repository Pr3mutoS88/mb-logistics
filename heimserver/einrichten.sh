#!/usr/bin/env bash
# MB Logistics – Heimserver einrichten und Angaben anzeigen (als normaler Benutzer, ohne sudo)
#
#   mb-logistics-heimserver                     Einrichten bzw. Einstellungen prüfen, Autostart aktivieren
#   mb-logistics-heimserver --info              Adressen, Sync-Schlüssel, Zertifikat-Fingerabdruck, Geräte anzeigen
#   mb-logistics-heimserver --neuer-schluessel  Neuen Sync-Schlüssel erzeugen (alter Schlüssel wird ungültig)
#   mb-logistics-heimserver --neues-zertifikat  Serverzertifikat neu ausstellen (z. B. nach Namenswechsel des PCs)
#                                               (geschieht 90 Tage vor Ablauf von selbst)
#   mb-logistics-heimserver --neue-zertifizierungsstelle
#                                               Zertifizierungsstelle neu erzeugen (beschränkt auf diesen PC und das
#                                               Heimnetz). Danach das Zertifikat auf iPhone/iPad neu installieren.
#   mb-logistics-heimserver --ordner=PFAD       Anderer Ordner für die Lagerdaten
#                                               (Standard: ~/Dokumente/MB-Logistics-Heimserver)
#   mb-logistics-heimserver --ohne-autostart    Ohne automatischen Start beim Anmelden
#
# Das Programm liegt in /usr/share/mb-logistics-heimserver und wird über die Aktualisierungsverwaltung erneuert.
# Lagerdaten, Schlüssel und Zertifikate liegen im Ordner daten/ und werden von Updates nie verändert.
# Im Quellcode-Ordner funktioniert das Skript auch direkt (./einrichten.sh); die Daten liegen dann daneben.
set -euo pipefail

PROGRAMM="$(cd "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")" && pwd)"
DIENST="mb-logistics-heimserver"
EINHEIT="$HOME/.config/systemd/user/$DIENST.service"
PAKET=0
[ -f "$PROGRAMM/.paket" ] && PAKET=1
BEFEHL="./einrichten.sh"
[ "$PAKET" = 1 ] && BEFEHL="mb-logistics-heimserver"
ORDNER=""
MENUE=0
NEUES_ZERT=0
NEUE_CA=0
NEUER_SCHLUESSEL=0
NUR_INFO=0
NUR_ZERT=0
AUTOSTART=1
for arg in "$@"; do
  case "$arg" in
    --neues-zertifikat) NEUES_ZERT=1 ;;
    --nur-zertifikat) NEUES_ZERT=1; NUR_ZERT=1 ;; # vom Heimserver aufgerufen, ohne Neustart
    --neue-zertifizierungsstelle) NEUE_CA=1; NEUES_ZERT=1 ;;
    --ohne-autostart) AUTOSTART=0 ;;
    --neuer-schluessel) NEUER_SCHLUESSEL=1 ;;
    --info) NUR_INFO=1 ;;
    --ordner=*) ORDNER="${arg#--ordner=}" ;;
    --menue) MENUE=1 ;;
    -h|--hilfe|--help) sed -n '2,18p' "$PROGRAMM/einrichten.sh" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "Unbekannte Option: $arg"; exit 1 ;;
  esac
done

# Start über das Anwendungsmenü: Fenster offen lassen, vorhandene Einrichtung nur anzeigen
if [ "$MENUE" = 1 ]; then
  if "$0" --info 2>/dev/null; then echo; else "$0" || true; fi
  read -r -p "Zum Schließen die Eingabetaste drücken … " _ || true
  exit 0
fi

if [ "$PAKET" = 1 ] && [ "$(id -u)" = 0 ]; then
  echo "Bitte ohne sudo ausführen: Der Heimserver läuft unter deinem Benutzerkonto."
  exit 1
fi

# Ordner mit den Lagerdaten: Vorgabe, sonst der bisher eingerichtete, sonst der Standard
if [ -z "$ORDNER" ] && [ "$PAKET" = 0 ]; then ORDNER="$PROGRAMM"; fi
if [ -z "$ORDNER" ] && [ -f "$EINHEIT" ]; then ORDNER="$(sed -n 's/^WorkingDirectory=//p' "$EINHEIT" | head -n1)"; fi
[ -n "$ORDNER" ] || ORDNER="$HOME/Dokumente/MB-Logistics-Heimserver"
[ "$NUR_INFO" = 1 ] || mkdir -p "$ORDNER"
if [ -d "$ORDNER" ]; then ORDNER="$(cd "$ORDNER" && pwd)"; fi
DATEN="$ORDNER/daten"
ZERT="$DATEN/zertifikate"
EINST="$DATEN/einstellungen.json"
if [ "$NUR_INFO" = 1 ] && [ ! -f "$EINST" ]; then echo "Noch nicht eingerichtet. Einrichten mit: $BEFEHL"; exit 1; fi

# Als Paket immer das Node.js des Systems verwenden, das apt mit aktualisiert (nicht z. B. eines aus nvm)
NODE="$(command -v node || true)"
[ "$PAKET" = 1 ] && [ -x /usr/bin/node ] && NODE=/usr/bin/node
if [ -z "$NODE" ]; then echo "Node.js wurde nicht gefunden. Bitte zuerst Node.js installieren."; exit 1; fi
if ! command -v openssl >/dev/null; then echo "openssl wurde nicht gefunden: sudo apt install openssl"; exit 1; fi

mkdir -p "$ZERT" "$DATEN/sicherungen"
chmod 700 "$DATEN"

HOST="$(hostname | tr '[:upper:]' '[:lower:]')"
LOCALNAME="$HOST.local"

# ---------- Einstellungen + Sync-Schlüssel ----------
neuer_schluessel() {
  # Zufälliger Schlüssel ohne verwechselbare Zeichen (kein 0/O, 1/I)
  "$NODE" -e 'const c="ABCDEFGHJKLMNPQRSTUVWXYZ23456789",r=require("crypto");let s="";for(let i=0;i<8;i++)s+=c[r.randomInt(c.length)];console.log(s.slice(0,4)+"-"+s.slice(4))'
}
fingerabdruck() {
  openssl x509 -in "$ZERT/mb-logistics-ca.crt" -noout -fingerprint -sha256 2>/dev/null | sed 's/.*=//; s/:/ /g'
}

if [ "$NUR_INFO" = 1 ]; then
  NAME="$("$NODE" -e 'console.log(JSON.parse(require("fs").readFileSync(process.argv[1],"utf8")).hostname)' "$EINST")"
  echo "  Einrichtung iPhone/iPad:  http://$NAME:8080/"
  echo "  App-Adresse:              https://$NAME:8443/"
  echo "  Sync-Schlüssel:           $("$NODE" -e 'console.log(JSON.parse(require("fs").readFileSync(process.argv[1],"utf8")).syncKey)' "$EINST")"
  echo "  Zertifikat (SHA-256):     $(fingerabdruck)"
  [ -f "$ZERT/erlaubte-netze.txt" ] && echo "  Erlaubte Netze:           $(tr '\n' ' ' <"$ZERT/erlaubte-netze.txt")"
  # Geräteübersicht: wer hat wann zuletzt synchronisiert?
  if [ -f "$DATEN/lager.json" ]; then
    echo
    echo "  Geräte (letzter Abgleich):"
    "$NODE" -e '
      const s = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"));
      const list = Object.values(s.devices || {}).sort((a, b) => String(b.lastSync).localeCompare(String(a.lastSync)));
      if (!list.length) console.log("    noch keine");
      const now = Date.now();
      for (const d of list) {
        const days = Math.floor((now - Date.parse(d.lastSync)) / 864e5);
        const when = new Date(d.lastSync).toLocaleString("de-DE", { dateStyle: "short", timeStyle: "short" });
        const hint = days >= 14 ? `  ← seit ${days} Tagen nicht synchronisiert` : "";
        console.log(`    ${String(d.name || "Unbekannt").padEnd(28)} ${when}${hint}`);
      }' "$DATEN/lager.json" || echo "    (lager.json nicht lesbar)"
  fi
  exit 0
fi

if [ "$NEUER_SCHLUESSEL" = 1 ] && [ -f "$EINST" ]; then
  NEU="$(neuer_schluessel)"
  "$NODE" -e 'const fs=require("fs"),[f,k]=process.argv.slice(1);const c=JSON.parse(fs.readFileSync(f,"utf8"));c.syncKey=k;fs.writeFileSync(f,JSON.stringify(c,null,2)+"\n")' "$EINST" "$NEU"
  echo "Neuer Sync-Schlüssel erzeugt. Der alte Schlüssel ist ab dem Neustart des Heimservers ungültig."
fi

if [ ! -f "$EINST" ]; then
  SCHLUESSEL="$(neuer_schluessel)"
  cat >"$EINST" <<EOF
{
  "hostname": "$LOCALNAME",
  "httpsPort": 8443,
  "httpPort": 8080,
  "syncKey": "$SCHLUESSEL",
  "keepBackups": 30
}
EOF
  chmod 600 "$EINST"
  echo "Einstellungen angelegt: $EINST"
fi
SCHLUESSEL="$("$NODE" -e 'console.log(JSON.parse(require("fs").readFileSync(process.argv[1],"utf8")).syncKey)' "$EINST")"
LOCALNAME="$("$NODE" -e 'console.log(JSON.parse(require("fs").readFileSync(process.argv[1],"utf8")).hostname)' "$EINST")"

# ---------- Zertifikate ----------
if [ "$NUR_ZERT" = 1 ] && [ ! -f "$ZERT/mb-logistics-ca.key" ]; then echo "Zertifizierungsstelle fehlt: $ZERT"; exit 1; fi
# Eigene kleine Zertifizierungsstelle. Sie ist per „Name Constraints“ fest auf diesen PC und das Heimnetz
# beschränkt: iPhone/iPad akzeptieren damit keine Zertifikate für andere Adressen – selbst wenn jemand den
# Schlüssel stehlen würde. Sie bleibt erhalten, damit Geräte nicht neu eingerichtet werden müssen.
CA_KEY="$ZERT/mb-logistics-ca.key"
CA_CRT="$ZERT/mb-logistics-ca.crt"
NETZE="$ZERT/erlaubte-netze.txt"

if [ "$NEUE_CA" = 1 ] && [ -f "$CA_KEY" ]; then
  ALT="$ZERT/alt-$(date +%Y%m%d-%H%M%S)"
  mkdir -p "$ALT"
  mv "$ZERT"/mb-logistics-ca.* "$ZERT"/server.* "$ALT"/ 2>/dev/null || true
  rm -f "$NETZE"
  chmod -R go-rwx "$ALT"
  echo "Bisherige Zertifikate verschoben nach: $ALT"
fi

if [ ! -f "$CA_KEY" ]; then
  # Heimnetze dieses PCs ermitteln (z. B. 192.168.2.0/24), ohne Loopback und ohne Docker/virtuelle Brücken.
  "$NODE" -e '
    const os = require("os");
    const nets = new Set();
    for (const [name, list] of Object.entries(os.networkInterfaces()))
      for (const n of list || []) {
        if (n.family !== "IPv4" || n.internal || /^(docker|br-|veth|virbr|lxc|tun|tap)/.test(name)) continue;
        const ip = n.address.split(".").map(Number), mask = n.netmask.split(".").map(Number);
        nets.add(ip.map((b, i) => b & mask[i]).join(".") + "/" + n.netmask);
      }
    console.log([...nets].join("\n"));
  ' >"$NETZE"
  CONSTRAINTS="permitted;DNS:$LOCALNAME,permitted;DNS:$HOST,permitted;DNS:localhost,permitted;IP:127.0.0.0/255.0.0.0"
  while read -r netz; do
    [ -n "$netz" ] && CONSTRAINTS="$CONSTRAINTS,permitted;IP:$netz"
  done <"$NETZE"
  openssl req -x509 -newkey rsa:2048 -nodes -sha256 -days 3650 \
    -keyout "$CA_KEY" -out "$CA_CRT" \
    -subj "/CN=MB Logistics Heimnetz ($HOST)/O=MB Logistics" \
    -addext "basicConstraints=critical,CA:TRUE,pathlen:0" \
    -addext "keyUsage=critical,keyCertSign,cRLSign" \
    -addext "nameConstraints=critical,$CONSTRAINTS" 2>/dev/null
  chmod 600 "$CA_KEY"
  echo "Zertifizierungsstelle erstellt – nur gültig für: $LOCALNAME, $HOST, localhost, 127.0.0.0/8, $(tr '\n' ' ' <"$NETZE")"
  NEUES_ZERT=1
elif ! openssl x509 -in "$CA_CRT" -noout -ext nameConstraints 2>/dev/null | grep -q "Permitted"; then
  echo
  echo "HINWEIS: Die vorhandene Zertifizierungsstelle ist noch nicht auf dein Heimnetz beschränkt."
  echo "         Empfohlen: $BEFEHL --neue-zertifizierungsstelle  (danach Zertifikat auf iPhone/iPad neu installieren)"
  echo
fi

if [ ! -f "$ZERT/server.crt" ] || [ "$NEUES_ZERT" = 1 ]; then
  SAN="DNS:$LOCALNAME,DNS:$HOST,DNS:localhost,IP:127.0.0.1"
  # Nur IP-Adressen aufnehmen, die in den erlaubten Netzen liegen (sonst wäre das Zertifikat ungültig).
  for ip in $(hostname -I 2>/dev/null || true); do
    case "$ip" in *:*) continue ;; esac
    if [ ! -f "$NETZE" ] || "$NODE" -e '
      const [ip, file] = process.argv.slice(1);
      const toInt = (a) => a.split(".").reduce((s, b) => (s << 8) + Number(b), 0) >>> 0;
      const ok = require("fs").readFileSync(file, "utf8").split("\n").filter(Boolean).some((l) => {
        const [net, mask] = l.split("/"); return ((toInt(ip) & toInt(mask)) >>> 0) === toInt(net);
      });
      process.exit(ok ? 0 : 1);
    ' "$ip" "$NETZE"; then SAN="$SAN,IP:$ip"; fi
  done
  # Erst vollständig ausstellen und prüfen, dann ersetzen: Schlägt etwas fehl, bleibt das bisherige Zertifikat gültig.
  NEU="$ZERT/server-neu"
  cat >"$ZERT/server.ext" <<EOF
basicConstraints=CA:FALSE
keyUsage=critical,digitalSignature,keyEncipherment
extendedKeyUsage=serverAuth
subjectAltName=$SAN
EOF
  openssl req -newkey rsa:2048 -nodes -sha256 -keyout "$NEU.key" -out "$NEU.csr" \
    -subj "/CN=$LOCALNAME/O=MB Logistics" 2>/dev/null
  # Apple akzeptiert Serverzertifikate mit höchstens 825 Tagen Laufzeit.
  openssl x509 -req -in "$NEU.csr" -CA "$CA_CRT" -CAkey "$CA_KEY" \
    -CAcreateserial -out "$NEU.crt" -days 825 -sha256 -extfile "$ZERT/server.ext" 2>/dev/null
  chmod 600 "$NEU.key"
  rm -f "$NEU.csr"
  openssl verify -CAfile "$CA_CRT" "$NEU.crt" >/dev/null || { rm -f "$NEU".*; echo "FEHLER: Serverzertifikat ist ungültig."; exit 1; }
  mv "$NEU.key" "$ZERT/server.key"
  mv "$NEU.crt" "$ZERT/server.crt"
  echo "Serverzertifikat ausgestellt für: $SAN"
fi

[ "$NUR_ZERT" = 0 ] || exit 0

if [ ! -f "$PROGRAMM/app/index.html" ]; then
  echo "Hinweis: Neben dem Programm fehlt der Ordner app/ mit der gebauten Web-App (npm run build, dist/ nach app/ kopieren)."
fi

# ---------- Autostart (systemd-Benutzerdienst) ----------
if [ "$AUTOSTART" = 1 ] && command -v systemctl >/dev/null; then
  mkdir -p "$(dirname "$EINHEIT")"
  cat >"$EINHEIT" <<EOF
[Unit]
Description=MB Logistics Heimserver (Lagerverwaltung im Heimnetz)
After=network-online.target
ConditionPathExists=$PROGRAMM/heimserver.mjs

[Service]
Environment="MB_DATEN=$DATEN"
ExecStart="$NODE" "$PROGRAMM/heimserver.mjs"
WorkingDirectory=$ORDNER
Restart=on-failure
RestartSec=5

[Install]
WantedBy=default.target
EOF
  # Umstieg von Version 2.8 und älter: Das Programm lag früher selbst im Datenordner. Damit nichts verwechselt wird,
  # kommen die alten Programmdateien in einen Unterordner. Der Ordner daten/ bleibt, wo er ist.
  if [ "$PAKET" = 1 ] && [ -f "$ORDNER/heimserver.mjs" ] && [ ! -e "$ORDNER/../package.json" ]; then
    ALTPROG="$ORDNER/altes-programm"
    [ ! -e "$ALTPROG" ] || ALTPROG="$ALTPROG-$(date +%Y%m%d-%H%M%S)"
    mkdir -p "$ALTPROG"
    for teil in heimserver.mjs syncCore.mjs sicherheit.mjs zertifikat.mjs einrichten.sh app-aktualisieren.sh ANLEITUNG.md app app-alt; do
      [ ! -e "$ORDNER/$teil" ] || mv "$ORDNER/$teil" "$ALTPROG/"
    done
    echo "Umgestellt auf das Paket. Alte Programmdateien (nicht mehr nötig): $ALTPROG"
  fi
  systemctl --user daemon-reload
  systemctl --user enable --now "$DIENST.service" >/dev/null
  systemctl --user restart "$DIENST.service"
  echo "Autostart aktiv: Der Heimserver startet automatisch, sobald du am PC angemeldet bist."
fi

if command -v ufw >/dev/null; then
  echo
  echo "Optional (zusätzlicher Schutz): Firewall nur für dein Heimnetz öffnen:"
  if [ -f "$ZERT/erlaubte-netze.txt" ]; then
    while read -r netz; do
      [ -n "$netz" ] && echo "  sudo ufw allow from ${netz%%/*}/$("$NODE" -e 'console.log(process.argv[1].split(".").reduce((s,b)=>s+Number(b).toString(2).split("1").length-1,0))' "${netz#*/}") to any port 8443,8080 proto tcp"
    done <"$ZERT/erlaubte-netze.txt"
  fi
  echo "  sudo ufw enable"
fi

echo
echo "=============================================================="
echo " MB Logistics Heimserver ist eingerichtet."
echo
echo "  Einrichtung iPhone/iPad (in Safari öffnen):  http://$LOCALNAME:8080/"
echo "  App-Adresse:                                 https://$LOCALNAME:8443/"
echo "  Sync-Schlüssel (in der App eingeben):        $SCHLUESSEL"
echo "  Desktop-App auf diesem PC:                   http://127.0.0.1:8080"
echo "  Zertifikat-Fingerabdruck (SHA-256):"
echo "    $(fingerabdruck)"
echo "=============================================================="
