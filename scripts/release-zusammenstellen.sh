#!/usr/bin/env bash
# Stellt die Dateien für das GitHub-Release zusammen: Pakete, Handbuch, Lizenzhinweise und Prüfsummen.
#   scripts/release-zusammenstellen.sh PAKET-ORDNER RELEASE-ORDNER
# Die Tablet-App liegt schon im Release-Ordner (aus dem bisherigen Release): Sie wird getrennt gebaut und signiert
# (Job tablet-signieren).
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
VON="$1"; NACH="$2"
VERSION="$(node -p 'require("./package.json").version')"
[ "$(dpkg-deb -f "$VON/MB-Logistics-Desktop.deb" Version)" = "$VERSION" ] || { echo "Paketversion passt nicht zu $VERSION"; exit 1; }
for datei in MB-Lager-Tablet.apk MB-Lager-Tablet.json; do
  [ -f "$NACH/$datei" ] || { echo "$datei fehlt in $NACH"; exit 1; }
done

install -m 0644 "$VON/MB-Logistics-Desktop.deb" "$VON/MB-Logistics-Heimserver.deb" "$NACH/"
install -m 0755 "$VON/MB-Logistics-Heimserver.run" "$VON/MB-Logistics-Komplett.run" "$NACH/"
install -m 0644 "$VON/MB-Logistics-Web.tar.gz" "$NACH/"
install -m 0644 public/handbuch/MB-Logistics-Handbuch.pdf THIRD-PARTY-NOTICES.md "$NACH/"
(cd "$NACH" && sha256sum *.apk *.deb *.pdf *.run *.tar.gz THIRD-PARTY-NOTICES.md >SHA256SUMS.txt)
echo "✔ Release $VERSION in $NACH"
