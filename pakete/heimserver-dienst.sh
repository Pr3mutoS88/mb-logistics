# Der Heimserver läuft als Dienst des angemeldeten Benutzers. Root erreicht ihn über dessen Sitzung.
dienst() { # dienst AKTION
  for sitzung in /run/user/*; do
    [ -S "$sitzung/bus" ] || continue
    nutzer="$(id -nu "${sitzung##*/}" 2>/dev/null)" || continue
    runuser -u "$nutzer" -- env XDG_RUNTIME_DIR="$sitzung" DBUS_SESSION_BUS_ADDRESS="unix:path=$sitzung/bus" \
      systemctl --user "$1" mb-logistics-heimserver.service >/dev/null 2>&1 || true
  done
}
