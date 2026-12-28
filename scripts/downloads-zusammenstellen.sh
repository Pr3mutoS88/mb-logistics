#!/usr/bin/env bash
# Legt fertige Pakete, Handbuch und Prüfsummen in den Zweig „downloads“.
#   scripts/downloads-zusammenstellen.sh PAKET-ORDNER DOWNLOADS-ORDNER
# Die Tablet-App bleibt, wie sie ist: Sie wird getrennt gebaut und signiert (Job tablet-signieren).
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
VON="$1"; NACH="$2"
VERSION="$(node -p 'require("./package.json").version')"
[ "$(dpkg-deb -f "$VON/MB-Logistics-Desktop.deb" Version)" = "$VERSION" ] || { echo "Paketversion passt nicht zu $VERSION"; exit 1; }
[ -f "$NACH/MB-Lager-Tablet.apk" ] || { echo "Tablet-App fehlt in $NACH"; exit 1; }

install -m 0644 "$VON/MB-Logistics-Desktop.deb" "$VON/MB-Logistics-Heimserver.deb" "$NACH/"
install -m 0755 "$VON/MB-Logistics-Heimserver.run" "$VON/MB-Logistics-Komplett.run" "$NACH/"
install -m 0644 "$VON/MB-Logistics-Web.tar.gz" "$NACH/"
install -m 0644 public/handbuch/MB-Logistics-Handbuch.pdf THIRD-PARTY-NOTICES.md "$NACH/"
echo "$VERSION" >"$NACH/VERSION"
{
  echo "# Downloads zu MB Logistics"
  echo
  echo "Fertige Pakete der Version $VERSION und die Tablet-App. Beschreibung und Anleitung: https://pr3mutos88.github.io/mb-logistics/"
  echo
  echo "Prüfsummen: \`SHA256SUMS.txt\`"
  echo
  sed -n '/^---$/,$p' README.md
} >"$NACH/README.md"
(cd "$NACH" && sha256sum *.apk *.deb *.pdf *.run *.tar.gz THIRD-PARTY-NOTICES.md >SHA256SUMS.txt)
echo "✔ Downloads $VERSION in $NACH"
