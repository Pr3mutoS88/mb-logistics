#!/usr/bin/env bash
# Neue App-Version in den Heimserver übernehmen.
#   ./app-aktualisieren.sh ../dist
# iPhone/iPad laden die neue Version beim nächsten Öffnen im WLAN automatisch.
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
QUELLE="${1:-$HERE/../dist}"
if [ ! -f "$QUELLE/index.html" ]; then
  echo "Im Ordner $QUELLE wurde keine gebaute App gefunden (index.html fehlt). Vorher: npm run build"
  exit 1
fi
rm -rf "$HERE/app.neu"
cp -r "$QUELLE" "$HERE/app.neu"
rm -rf "$HERE/app.alt"
[ -d "$HERE/app" ] && mv "$HERE/app" "$HERE/app.alt"
mv "$HERE/app.neu" "$HERE/app"
rm -rf "$HERE/app.alt"
echo "App aktualisiert. iPhone/iPad laden die neue Version beim nächsten Öffnen im WLAN."
