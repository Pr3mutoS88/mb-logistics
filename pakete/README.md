# Paketskripte

Vorlagen für die beiden Debian-Pakete. `scripts/pakete-bauen.sh` setzt sie ein.

| Datei | Zweck |
|---|---|
| `paketquelle.sh` | trägt beim Installieren die signierte Paketquelle ein (beide Pakete) |
| `heimserver-postinst.sh`, `heimserver-prerm.sh` | laufenden Heimserver nach einem Update neu starten bzw. beenden |
| `postrm.sh` | entfernt die Paketquelle beim vollständigen Löschen (purge) |
| `mb-logistics-heimserver.desktop` | Eintrag im Anwendungsmenü |
