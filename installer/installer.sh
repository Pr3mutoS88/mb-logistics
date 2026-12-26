#!/usr/bin/env bash
# =============================================================================
#  MB Logistics – Installer, Version __VERSION__
#  © __YEAR__ Maximilian Baumbach. Alle Rechte vorbehalten.
#
#  Installiert oder aktualisiert auf diesem Linux-PC:
#    • den Heimserver (Web-App für iPhone/iPad und Abgleich aller Geräte)
#    • die Desktop-App „MB Logistics“
#  Die Lagerdaten (Ordner daten/ des Heimservers) werden dabei nie verändert.
#
#  Starten:  Doppelklick (vorher „Als Programm ausführen“ erlauben)
#            oder im Terminal:  bash __DATEINAME__
#
#  Optionen:
#    --text              ohne Fenster, nur im Terminal
#    --ohne-desktop      Desktop-App nicht installieren
#    --heimserver=PFAD   anderer Heimserver-Ordner
#                        (Standard: ~/Dokumente/MB-Logistics-Heimserver)
#    --deinstallieren    Desktop-App entfernen und Heimserver-Autostart beenden
#                        (die Lagerdaten bleiben erhalten)
#    --entpacken=ORDNER  nur den Inhalt auspacken
#    --hilfe             diese Hilfe
# =============================================================================
set -uo pipefail

VERSION="__VERSION__"
SERVER_VERSION="__SERVER_VERSION__"
# komplett = Heimserver und Desktop-App (fertiges .deb), heimserver = nur Heimserver
VARIANTE="__VARIANTE__"
TITEL="MB Logistics $VERSION – Installation"
SELBST="$(readlink -f "$0")"
DIENST="mb-logistics-heimserver"
BASIS="$HOME/.local/share/mb-logistics"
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
    -h|--hilfe|--help) sed -n '2,25p' "$SELBST" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "Unbekannte Option: $arg  (Hilfe: --hilfe)"; exit 1 ;;
  esac
done
[ "$VARIANTE" = "heimserver" ] && DESKTOP_ERLAUBT=0

# Beim Start per Doppelklick fehlen manchmal Pfade aus dem Terminal (z. B. Node über nvm, Rust über rustup)
if ! command -v node >/dev/null 2>&1 && [ -s "$HOME/.nvm/nvm.sh" ]; then
  # shellcheck disable=SC1091
  . "$HOME/.nvm/nvm.sh" >/dev/null 2>&1 || true
fi
[ -d "$HOME/.cargo/bin" ] && case ":$PATH:" in *":$HOME/.cargo/bin:"*) ;; *) PATH="$HOME/.cargo/bin:$PATH" ;; esac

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
  tail -n +"$zeile" "$SELBST" | tar -xz -C "$ziel.neu" || fehler "Die Installationsdatei ist beschädigt (bitte erneut herunterladen)."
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
DESKTOP_VERSION="$(dpkg-query -W -f='${Version}' mb-logistics 2>/dev/null || true)"
DESKTOP_STATUS="$(dpkg-query -W -f='${Status}' mb-logistics 2>/dev/null || true)"
[[ "$DESKTOP_STATUS" == *"install ok installed"* ]] || DESKTOP_VERSION=""
log "Installer $VERSION, Heimserver-Ordner $HEIMSERVER (vorhanden: $HS_DA), Desktop-App: ${DESKTOP_VERSION:-nicht installiert}"

# --------------------------------------------------------------- Deinstallieren --
if [ "$AKTION" = "deinstallieren" ]; then
  frage "<b>MB Logistics entfernen?</b>\n\n• Desktop-App wird deinstalliert\n• Heimserver startet nicht mehr automatisch\n\nDie Lagerdaten in <tt>$HEIMSERVER/daten</tt> bleiben erhalten." "Entfernen" || exit 0
  if command -v systemctl >/dev/null 2>&1; then
    systemctl --user disable --now "$DIENST.service" >>"$LOG" 2>&1 || true
    rm -f "$HOME/.config/systemd/user/$DIENST.service"
    systemctl --user daemon-reload >>"$LOG" 2>&1 || true
  fi
  if [ -n "$DESKTOP_VERSION" ]; then als_root apt-get remove -y mb-logistics || fehler "Die Desktop-App konnte nicht entfernt werden."; fi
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

# ------------------------------------------------------------ Voraussetzungen --
fehlt=()
pakete=()
if ! command -v node >/dev/null 2>&1 || ! node -e 'process.exit(+process.versions.node.split(".")[0] >= 18 ? 0 : 1)'; then
  fehlt+=("Node.js 18 oder neuer"); pakete+=(nodejs)
fi
command -v openssl >/dev/null 2>&1 || { fehlt+=("openssl"); pakete+=(openssl); }
if [ ${#pakete[@]} -gt 0 ]; then
  if frage "<b>Es fehlen noch Programme:</b>\n• $(IFS=$'\n'; echo "${fehlt[*]}" | sed ':a;N;$!ba;s/\n/\\n• /g')\n\nSollen sie jetzt installiert werden? (Dafür wird dein Passwort abgefragt.)\n\n<small><tt>apt install ${pakete[*]}</tt></small>" "Installieren"; then
    als_root apt-get install -y "${pakete[@]}" || fehler "Die fehlenden Programme konnten nicht installiert werden."
  else
    exit 0
  fi
fi
# ----------------------------------------------------------------- Installation --
fortschritt_start
QUELLE="$BASIS/versionen/$VERSION"
schritt 5 "Dateien auspacken …"
auspacken "$QUELLE"
[ -f "$QUELLE/dist/index.html" ] || fehler "In der Installationsdatei fehlt die Web-App."

dienst_neu_starten() {
  if command -v systemctl >/dev/null 2>&1 && systemctl --user cat "$DIENST" >/dev/null 2>&1; then
    systemctl --user restart "$DIENST" >>"$LOG" 2>&1 || true
    local i
    for i in 1 2 3 4 5 6 7 8 9 10; do
      sleep 1
      systemctl --user is-active --quiet "$DIENST" && journalctl --user -u "$DIENST" --since "-20s" --no-pager -o cat 2>/dev/null | grep -q "läuft" && return 0
    done
    systemctl --user is-active --quiet "$DIENST" && return 0
    journalctl --user -u "$DIENST" -n 30 --no-pager >>"$LOG" 2>&1 || true
    return 1
  fi
  return 2
}

HS_ERGEBNIS=""
if [ "$MIT_HS" = 1 ]; then
  if [ "$HS_DA" = 1 ]; then
    schritt 15 "Heimserver aktualisieren …"
  else
    schritt 15 "Heimserver einrichten in $HEIMSERVER …"
    mkdir -p "$HEIMSERVER" || fehler "Der Ordner $HEIMSERVER konnte nicht angelegt werden."
  fi
  # Programmdateien einzeln und ohne Zwischenzustand ersetzen; daten/ wird nie angefasst.
  for datei in heimserver.mjs syncCore.mjs sicherheit.mjs einrichten.sh app-aktualisieren.sh ANLEITUNG.md; do
    if [ -f "$QUELLE/heimserver/$datei" ]; then
      cp "$QUELLE/heimserver/$datei" "$HEIMSERVER/$datei.neu" && mv "$HEIMSERVER/$datei.neu" "$HEIMSERVER/$datei" ||
        fehler "Die Datei $datei konnte nicht in den Heimserver kopiert werden."
    fi
  done
  chmod +x "$HEIMSERVER/einrichten.sh" "$HEIMSERVER/app-aktualisieren.sh"
  schritt 25 "Web-App für iPhone und iPad übernehmen …"
  ausfuehren "$HEIMSERVER/app-aktualisieren.sh" "$QUELLE/dist" || fehler "Die Web-App konnte nicht in den Heimserver übernommen werden."
  if [ "$HS_DA" = 0 ]; then
    schritt 30 "Zertifikate, Sync-Schlüssel und Autostart einrichten …"
    (cd "$HEIMSERVER" && ausfuehren ./einrichten.sh) || fehler "Die Einrichtung des Heimservers ist fehlgeschlagen."
  fi
  schritt 35 "Heimserver neu starten …"
  dienst_neu_starten
  case $? in
    0) HS_ERGEBNIS="Heimserver $SERVER_VERSION läuft." ;;
    2) HS_ERGEBNIS="Heimserver aktualisiert – kein Autostart eingerichtet, bitte selbst starten: <tt>node $HEIMSERVER/heimserver.mjs</tt>" ;;
    *) fehler "Der Heimserver ist nach dem Neustart nicht gestartet." ;;
  esac
fi

DT_ERGEBNIS=""
if [ "$MIT_DT" = 1 ]; then
  DEB="$(ls "$QUELLE"/pakete/*.deb 2>/dev/null | head -n1)"
  [ -n "$DEB" ] || fehler "In der Installationsdatei fehlt das Paket der Desktop-App."
  schritt 60 "Desktop-App installieren (Passwort eingeben) …"
  als_root apt-get install -y --reinstall "$DEB" || fehler "Die Desktop-App konnte nicht installiert werden."
  DT_ERGEBNIS="Desktop-App $VERSION ist installiert (Startmenü → MB Logistics)."
fi

schritt 97 "Aufräumen …"
# Nur die letzten zwei Versionen aufheben
if [ -d "$BASIS/versionen" ]; then
  ls -1t "$BASIS/versionen" | tail -n +3 | while read -r alt; do rm -rf "${BASIS:?}/versionen/$alt"; done
fi
fortschritt_ende
log "Fertig."

# ------------------------------------------------------------------- Ergebnis --
ZUSATZ=""
if [ "$MIT_HS" = 1 ] && [ "$HS_DA" = 0 ]; then
  INFO="$(cd "$HEIMSERVER" && ./einrichten.sh --info 2>/dev/null | sed 's/&/\&amp;/g; s/</\&lt;/g' | head -n 5)"
  ZUSATZ="\n\n<b>Für iPhone/iPad:</b>\n<tt>$INFO</tt>\n\nWeiter geht es im Handbuch, Kapitel 12.3 „Neues iPhone oder iPad einrichten“."
elif [ "$MIT_HS" = 1 ]; then
  ZUSATZ="\n\n<b>iPhone/iPad:</b> App im WLAN öffnen → „Neue Version verfügbar“ → „Jetzt aktualisieren“."
fi
TEXT_ENDE="<b>MB Logistics $VERSION ist installiert.</b>\n"
[ -n "$HS_ERGEBNIS" ] && TEXT_ENDE="$TEXT_ENDE\n• $HS_ERGEBNIS"
[ -n "$DT_ERGEBNIS" ] && TEXT_ENDE="$TEXT_ENDE\n• $DT_ERGEBNIS"
TEXT_ENDE="$TEXT_ENDE$ZUSATZ"
HANDBUCH="$QUELLE/dist/handbuch/MB-Logistics-Handbuch.pdf"
if [ "$GUI" = 1 ]; then
  if zenity --question --title="$TITEL" --width=600 --text="$TEXT_ENDE" --ok-label="Fertig" --cancel-label="Handbuch öffnen" 2>/dev/null; then :; else
    xdg-open "$HANDBUCH" >/dev/null 2>&1 &
  fi
else
  printf '\n\033[1;32m✔\033[0m %b\n' "$(printf '%s' "$TEXT_ENDE" | sed 's/<[^>]*>//g')"
  echo "Handbuch: $HANDBUCH"
fi
exit 0
