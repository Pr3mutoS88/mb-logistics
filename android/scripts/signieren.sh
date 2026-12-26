#!/usr/bin/env bash
# Signiert eine gebaute APK:   bash scripts/signieren.sh build/apk/aligned.apk ausgabe/MB-Lager-Tablet-1.1.0.apk
# Schlüssel: mb-lager-tablet.jks und passwort.txt in KEYSTORE_DIR (Standard: keystore/).
# Mit VEROEFFENTLICHEN=ja wird geprüft, dass es der Schlüssel der veröffentlichten App ist und keine Testfassung.
set -euo pipefail
VON=$1; NACH=$2
KEYSTORE_DIR=${KEYSTORE_DIR:-keystore}
KEYSTORE=$KEYSTORE_DIR/mb-lager-tablet.jks
# Zertifikat der veröffentlichten App. Nur damit signierte Updates nimmt Android an.
ZERTIFIKAT=0106e5567bbeb6a2977a2626e70612cf8f8f3ce2b02c9e5d61e12d603b111470

command -v apksigner >/dev/null || { echo "FEHLT: apksigner → sudo apt install apksigner"; exit 1; }
[ -f "$KEYSTORE" ] || { echo "FEHLT: Signaturschlüssel $KEYSTORE → Ordner über KEYSTORE_DIR angeben (nie neu erzeugen, sonst sind keine Updates möglich)"; exit 1; }

apksigner sign --ks "$KEYSTORE" --ks-key-alias mb-lager-tablet --ks-pass "file:$KEYSTORE_DIR/passwort.txt" --out "$NACH" "$VON"
rm -f "$NACH.idsig"
FINGERABDRUCK=$(apksigner verify --print-certs "$NACH" | sed -n 's/^Signer #1 certificate SHA-256 digest: //p')
if [ "${VEROEFFENTLICHEN:-}" = ja ]; then
  [ "$FINGERABDRUCK" = "$ZERTIFIKAT" ] || { echo "ABBRUCH: falscher Signaturschlüssel ($FINGERABDRUCK)"; rm -f "$NACH"; exit 1; }
  ! aapt dump badging "$NACH" | grep -q application-debuggable || { echo "ABBRUCH: Testfassung"; rm -f "$NACH"; exit 1; }
elif [ "$FINGERABDRUCK" != "$ZERTIFIKAT" ]; then
  echo "HINWEIS: anderer Schlüssel als bei der veröffentlichten App – nur zum Testen geeignet."
fi
echo "== Fertig: $NACH ($(du -h "$NACH" | cut -f1))"
