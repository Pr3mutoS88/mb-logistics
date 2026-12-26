# Paketquelle eintragen, damit neue Versionen in der Aktualisierungsverwaltung erscheinen.
# Nur bei der ersten Installation: Wer die Quelle später entfernt, bekommt sie durch ein Update nicht zurück.
QUELLE=/etc/apt/sources.list.d/mb-logistics.sources
SCHLUESSEL=/etc/apt/keyrings/mb-logistics.asc
if [ "$1" = "configure" ]; then
  if [ -z "$2" ] || dpkg --compare-versions "$2" lt 2.9.0~; then
    cat >"$QUELLE.neu" <<'EOF'
Types: deb
URIs: @APT_URL@
Suites: stable
Components: main
Architectures: amd64
Signed-By: /etc/apt/keyrings/mb-logistics.asc
EOF
    chmod 0644 "$QUELLE.neu"
    mv "$QUELLE.neu" "$QUELLE"
  fi
  if [ -e "$QUELLE" ]; then
    install -d -m 0755 /etc/apt/keyrings
    cat >"$SCHLUESSEL.neu" <<'EOF'
@SCHLUESSEL@
EOF
    chmod 0644 "$SCHLUESSEL.neu"
    mv "$SCHLUESSEL.neu" "$SCHLUESSEL"
  fi
fi
