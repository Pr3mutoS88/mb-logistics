#!/usr/bin/env bash
# =============================================================================
#  MB Logistics – Installer, Version __VERSION__
#  © __YEAR__ Maximilian Baumbach. Alle Rechte vorbehalten.
#
#  Installiert oder aktualisiert auf diesem Linux-PC:
#    • den Heimserver (Web-App für iPhone/iPad und Abgleich aller Geräte)
#    • die Desktop-App „MB Logistics“
#  Die Lagerdaten (Ordner daten/ des Heimservers) werden dabei nie verändert.
#  Danach erscheinen neue Versionen in der Aktualisierungsverwaltung.
#
#  Starten:  Doppelklick (vorher „Als Programm ausführen“ erlauben)
#            oder im Terminal:  bash __DATEINAME__
#
#  Optionen:
#    --text              ohne Fenster, nur im Terminal
#    --ohne-desktop      Desktop-App nicht installieren
#    --heimserver=PFAD   anderer Ordner für die Lagerdaten des Heimservers
#                        (Standard: ~/Dokumente/MB-Logistics-Heimserver)
#    --deinstallieren    Desktop-App und Heimserver entfernen
#                        (die Lagerdaten bleiben erhalten)
#    --entpacken=ORDNER  nur den Inhalt auspacken
#    --hilfe             diese Hilfe
# =============================================================================
set -uo pipefail

VERSION="__VERSION__"
# komplett = Heimserver und Desktop-App, heimserver = nur Heimserver
VARIANTE="__VARIANTE__"
TITEL="MB Logistics $VERSION – Installation"
SELBST="$(readlink -f "$0")"
DIENST="mb-logistics-heimserver"
LOGDIR="$HOME/.local/state/mb-logistics"
LOG="$LOGDIR/installer-$VERSION.log"
HEIMSERVER=""
TEXT=0
DESKTOP_ERLAUBT=1
AKTION="installieren"
ENTPACKEN=""

for arg in "$@"; do
  case "$arg" in
    --text) TEXT=1 ;;
    --ohne-desktop) DESKTOP_ERLAUBT=0 ;;
    --heimserver=*) HEIMSERVER="${arg#--heimserver=}" ;;
    --deinstallieren) AKTION="deinstallieren" ;;
    --entpacken=*) ENTPACKEN="${arg#--entpacken=}" ;;
    -h|--hilfe|--help) sed -n '2,26p' "$SELBST" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "Unbekannte Option: $arg  (Hilfe: --hilfe)"; exit 1 ;;
  esac
done
[ "$VARIANTE" = "heimserver" ] && DESKTOP_ERLAUBT=0

# ---------------------------------------------------------------- Oberfläche --
GUI=0
if [ "$TEXT" = 0 ] && command -v zenity >/dev/null 2>&1 && [ -n "${DISPLAY:-}${WAYLAND_DISPLAY:-}" ]; then GUI=1; fi
TTY=0
[ -t 1 ] && TTY=1
# Doppelklick ohne Terminal und ohne zenity: in einem Terminalfenster neu starten
if [ "$GUI" = 0 ] && [ "$TTY" = 0 ] && [ -z "$ENTPACKEN" ]; then
  for t in x-terminal-emulator gnome-terminal xfce4-terminal konsole xterm; do
    if command -v "$t" >/dev/null 2>&1; then exec "$t" -e bash "$SELBST" "$@"; fi
  done
fi

mkdir -p "$LOGDIR"
: >"$LOG"
log() { printf '%s %s\n' "$(date '+%H:%M:%S')" "$*" >>"$LOG"; }

fortschritt_fd=""
fortschritt_start() {
  if [ "$GUI" = 1 ]; then
    FIFO="$(mktemp -u "${TMPDIR:-/tmp}/mb-installer.XXXXXX")"
    mkfifo "$FIFO"
    zenity --progress --title="$TITEL" --text="Vorbereitung …" --percentage=0 --auto-close --no-cancel \
      --width=520 <"$FIFO" 2>/dev/null &
    ZPID=$!
    exec 3>"$FIFO"
    fortschritt_fd=1
  fi
}
fortschritt_ende() {
  if [ -n "$fortschritt_fd" ]; then
    echo 100 >&3 2>/dev/null || true
    exec 3>&- 2>/dev/null || true
    wait "$ZPID" 2>/dev/null || true
    rm -f "$FIFO"
    fortschritt_fd=""
  fi
}
schritt() { # schritt PROZENT "Text"
  log "== $2"
  [ "$TTY" = 1 ] && printf '\n\033[1;32m▶ %s\033[0m\n' "$2"
  if [ -n "$fortschritt_fd" ]; then printf '%s\n# %s\n' "$1" "$2" >&3 2>/dev/null || true; fi
}
hinweis() {
  log "Hinweis: $1"
  [ "$TTY" = 1 ] && printf '  %s\n' "$1"
  return 0
}
info_fenster() { # Titel-Zusatz, Text
  if [ "$GUI" = 1 ]; then zenity --info --title="$TITEL" --width=560 --no-wrap --text="$1" 2>/dev/null || true
  else printf '\n%b\n' "$(printf '%s' "$1" | sed 's/<[^>]*>//g')"; fi
}
frage() { # frage "Text" → 0 = ja
  if [ "$GUI" = 1 ]; then zenity --question --title="$TITEL" --width=560 --text="$1" --ok-label="${2:-Ja}" --cancel-label="${3:-Abbrechen}" 2>/dev/null
  else
    printf '\n%b\n' "$(printf '%s' "$1" | sed 's/<[^>]*>//g')"
    read -r -p "Fortfahren? [j/N] " a
    [[ "$a" =~ ^[jJyY] ]]
  fi
}
fehler() {
  log "FEHLER: $1"
  fortschritt_ende
  local ende
  ende="$(tail -n 12 "$LOG" | sed 's/&/\&amp;/g; s/</\&lt;/g')"
  if [ "$GUI" = 1 ]; then
    zenity --error --title="$TITEL" --width=640 --text="<b>$1</b>\n\nDie Lagerdaten (Ordner daten/) sind unverändert. Den Installer kannst du einfach erneut starten.\n\nProtokoll: $LOG\n\n<small><tt>$ende</tt></small>" 2>/dev/null || true
  else
    printf '\n\033[1;31m✖ %s\033[0m\nProtokoll: %s\n' "$1" "$LOG"
  fi
  exit 1
}
# Befehl ausführen, Ausgabe ins Protokoll (im Terminal zusätzlich sichtbar)
ausfuehren() {
  log "\$ $*"
  if [ "$TTY" = 1 ]; then
    "$@" 2>&1 | tee -a "$LOG"
    return "${PIPESTATUS[0]}"
  fi
  "$@" >>"$LOG" 2>&1
}
als_root() { # Befehl mit Administratorrechten (grafische Passwortabfrage, wenn möglich)
  if [ "$(id -u)" = 0 ]; then ausfuehren "$@"
  elif [ "$GUI" = 1 ] && command -v pkexec >/dev/null 2>&1; then ausfuehren pkexec "$@"
  else ausfuehren sudo "$@"; fi
}

# ------------------------------------------------------------------- Auspacken --
auspacken() { # auspacken ZIEL
  local ziel="$1" zeile
  zeile="$(awk '/^__NUTZDATEN_BEGINNEN__$/ { print NR + 1; exit 0 }' "$SELBST")"
  [ -n "$zeile" ] || fehler "Die Installationsdatei ist unvollständig (bitte erneut herunterladen)."
  rm -rf "$ziel.neu"
  mkdir -p "$ziel.neu"
  tail -n +"$zeile" "$SELBST" | tar -x -C "$ziel.neu" || fehler "Die Installationsdatei ist beschädigt (bitte erneut herunterladen)."
  rm -rf "$ziel"
  mv "$ziel.neu" "$ziel"
}

if [ -n "$ENTPACKEN" ]; then
  auspacken "$(readlink -f "$ENTPACKEN")"
  echo "Ausgepackt nach: $(readlink -f "$ENTPACKEN")"
  exit 0
fi

# ------------------------------------------------------------- Bestandsaufnahme --
if [ -z "$HEIMSERVER" ]; then
  EINHEIT="$HOME/.config/systemd/user/$DIENST.service"
  if [ -f "$EINHEIT" ]; then HEIMSERVER="$(sed -n 's/^WorkingDirectory=//p' "$EINHEIT" | head -n1)"; fi
  [ -n "$HEIMSERVER" ] || HEIMSERVER="$HOME/Dokumente/MB-Logistics-Heimserver"
fi
HS_DA=0
[ -f "$HEIMSERVER/daten/einstellungen.json" ] && HS_DA=1
paketversion() { # installierte Version eines Pakets, leer wenn nicht installiert
  dpkg-query -W -f='${db:Status-Status} ${Version}\n' "$1" 2>/dev/null | sed -n 's/^installed //p'
}
DESKTOP_VERSION="$(paketversion mb-logistics)"
SERVER_VERSION="$(paketversion mb-logistics-heimserver)"
for installiert in "$DESKTOP_VERSION" "$SERVER_VERSION"; do
  if [ -n "$installiert" ] && [ "$AKTION" = "installieren" ] && dpkg --compare-versions "$installiert" gt "$VERSION"; then
    info_fenster "<b>Es ist schon eine neuere Version installiert ($installiert).</b>\n\nUpdates kommen über die Aktualisierungsverwaltung, dieser Installer ($VERSION) wird nicht gebraucht."
    exit 0
  fi
done
log "Installer $VERSION, Heimserver-Ordner $HEIMSERVER (vorhanden: $HS_DA), Desktop-App: ${DESKTOP_VERSION:-nicht installiert}"

# --------------------------------------------------------------- Deinstallieren --
if [ "$AKTION" = "deinstallieren" ]; then
  frage "<b>MB Logistics entfernen?</b>\n\n• Desktop-App und Heimserver werden deinstalliert\n\nDie Lagerdaten in <tt>$HEIMSERVER/daten</tt> bleiben erhalten." "Entfernen" || exit 0
  if command -v systemctl >/dev/null 2>&1; then
    systemctl --user disable --now "$DIENST.service" >>"$LOG" 2>&1 || true
    rm -f "$HOME/.config/systemd/user/$DIENST.service"
    systemctl --user daemon-reload >>"$LOG" 2>&1 || true
  fi
  weg=()
  [ -n "$DESKTOP_VERSION" ] && weg+=(mb-logistics)
  [ -n "$SERVER_VERSION" ] && weg+=(mb-logistics-heimserver)
  if [ ${#weg[@]} -gt 0 ]; then als_root apt-get purge -y "${weg[@]}" || fehler "Die Pakete konnten nicht entfernt werden."; fi
  info_fenster "<b>MB Logistics wurde entfernt.</b>\n\nDie Lagerdaten liegen weiterhin in:\n<tt>$HEIMSERVER/daten</tt>"
  exit 0
fi

# ------------------------------------------------------------------ Auswahl --
DESKTOP=$DESKTOP_ERLAUBT
if [ "$DESKTOP_VERSION" = "$VERSION" ]; then DESKTOP=0; fi
if [ "$HS_DA" = 1 ]; then HS_TEXT="Heimserver und Web-App aktualisieren (Lagerdaten bleiben unverändert)"
else HS_TEXT="Heimserver neu einrichten in $HEIMSERVER"; fi
if [ -n "$DESKTOP_VERSION" ]; then DT_TEXT="Desktop-App aktualisieren ($DESKTOP_VERSION → $VERSION)"
else DT_TEXT="Desktop-App installieren"; fi
[ "$DESKTOP_VERSION" = "$VERSION" ] && DT_TEXT="Desktop-App $VERSION ist schon installiert – erneut installieren"

if [ "$GUI" = 1 ]; then
  args=(--list --checklist --title="$TITEL" --width=640 --height=330
    --text="<b>Willkommen!</b> Diese Datei installiert <b>MB Logistics $VERSION</b>.\nWas soll gemacht werden?"
    --column="" --column="id" --column="Aufgabe" --hide-column=2 --separator=" "
    TRUE heimserver "$HS_TEXT")
  [ "$DESKTOP_ERLAUBT" = 1 ] && args+=("$([ "$DESKTOP" = 1 ] && echo TRUE || echo FALSE)" desktop "$DT_TEXT")
  AUSWAHL="$(zenity "${args[@]}" --ok-label="Installieren" --cancel-label="Abbrechen" 2>/dev/null)" || exit 0
else
  echo
  echo "MB Logistics $VERSION – Installation"
  echo "  • $HS_TEXT"
  [ "$DESKTOP" = 1 ] && echo "  • $DT_TEXT"
  read -r -p "Fortfahren? [j/N] " a
  [[ "$a" =~ ^[jJyY] ]] || exit 0
  AUSWAHL="heimserver"
  [ "$DESKTOP" = 1 ] && AUSWAHL="$AUSWAHL desktop"
fi
MIT_HS=0; MIT_DT=0
[[ " $AUSWAHL " == *" heimserver "* ]] && MIT_HS=1
[[ " $AUSWAHL " == *" desktop "* ]] && MIT_DT=1
[ "$MIT_HS$MIT_DT" = 00 ] && exit 0
log "Auswahl: Heimserver=$MIT_HS Desktop=$MIT_DT"

# ----------------------------------------------------------------- Installation --
fortschritt_start
QUELLE="$(mktemp -d "${TMPDIR:-/tmp}/mb-logistics.XXXXXX")"
trap 'rm -rf "$QUELLE"' EXIT
schritt 5 "Dateien auspacken …"
auspacken "$QUELLE/pakete"
chmod 0755 "$QUELLE" "$QUELLE/pakete"
pakete=()
[ "$MIT_HS" = 1 ] && pakete+=("$QUELLE/pakete/MB-Logistics-Heimserver.deb")
[ "$MIT_DT" = 1 ] && pakete+=("$QUELLE/pakete/MB-Logistics-Desktop.deb")
for paket in "${pakete[@]}"; do [ -f "$paket" ] || fehler "In der Installationsdatei fehlt $(basename "$paket")."; done

schritt 20 "Pakete installieren (Passwort eingeben) …"
# Fehlen Node.js oder openssl, holt apt sie mit. Beim zweiten Versuch vorher die Paketlisten auffrischen.
als_root sh -c 'apt-get install -y --reinstall "$@" || { apt-get update; apt-get install -y --reinstall "$@"; }' sh "${pakete[@]}" ||
  fehler "Die Pakete konnten nicht installiert werden."

HS_ERGEBNIS=""
if [ "$MIT_HS" = 1 ]; then
  if [ "$HS_DA" = 1 ]; then schritt 70 "Heimserver neu starten …"
  else schritt 70 "Zertifikate, Sync-Schlüssel und Autostart einrichten …"; fi
  ausfuehren mb-logistics-heimserver "--ordner=$HEIMSERVER" || fehler "Die Einrichtung des Heimservers ist fehlgeschlagen."
  HS_ERGEBNIS="Heimserver $VERSION ist eingerichtet."
  if command -v systemctl >/dev/null 2>&1; then
    sleep 2
    systemctl --user is-active --quiet "$DIENST" || {
      journalctl --user -u "$DIENST" -n 30 --no-pager >>"$LOG" 2>&1 || true
      fehler "Der Heimserver ist nach dem Neustart nicht gestartet."
    }
    HS_ERGEBNIS="Heimserver $VERSION läuft."
  fi
fi
DT_ERGEBNIS=""
[ "$MIT_DT" = 1 ] && DT_ERGEBNIS="Desktop-App $VERSION ist installiert (Startmenü → MB Logistics)."
fortschritt_ende
log "Fertig."

# ------------------------------------------------------------------- Ergebnis --
ZUSATZ=""
if [ "$MIT_HS" = 1 ] && [ "$HS_DA" = 0 ]; then
  INFO="$(mb-logistics-heimserver --info 2>/dev/null | sed 's/&/\&amp;/g; s/</\&lt;/g' | head -n 5)"
  ZUSATZ="\n\n<b>Für iPhone/iPad:</b>\n<tt>$INFO</tt>\n\nWeiter geht es im Handbuch, Kapitel 12.3 „Neues iPhone oder iPad einrichten“."
elif [ "$MIT_HS" = 1 ]; then
  ZUSATZ="\n\n<b>iPhone/iPad:</b> App im WLAN öffnen → „Neue Version verfügbar“ → „Jetzt aktualisieren“."
fi
TEXT_ENDE="<b>MB Logistics $VERSION ist installiert.</b>\n"
[ -n "$HS_ERGEBNIS" ] && TEXT_ENDE="$TEXT_ENDE\n• $HS_ERGEBNIS"
[ -n "$DT_ERGEBNIS" ] && TEXT_ENDE="$TEXT_ENDE\n• $DT_ERGEBNIS"
TEXT_ENDE="$TEXT_ENDE\n\nNeue Versionen erscheinen ab jetzt in der Aktualisierungsverwaltung.$ZUSATZ"
HANDBUCH="/usr/share/mb-logistics-heimserver/app/handbuch/MB-Logistics-Handbuch.pdf"
[ -f "$HANDBUCH" ] || HANDBUCH="https://pr3mutos88.github.io/mb-logistics/"
if [ "$GUI" = 1 ]; then
  if zenity --question --title="$TITEL" --width=600 --text="$TEXT_ENDE" --ok-label="Fertig" --cancel-label="Handbuch öffnen" 2>/dev/null; then :; else
    xdg-open "$HANDBUCH" >/dev/null 2>&1 &
  fi
else
  printf '\n\033[1;32m✔\033[0m %b\n' "$(printf '%s' "$TEXT_ENDE" | sed 's/<[^>]*>//g')"
  echo "Handbuch: $HANDBUCH"
fi
exit 0
