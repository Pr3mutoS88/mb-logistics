#!/usr/bin/env bash
# Baut die signierte apt-Paketquelle samt Einrichtungsskript.
#
#   scripts/paketquelle-bauen.sh DEB-ORDNER ZIEL-ORDNER APT-URL FINGERABDRUCK
#
# Ergebnis im Ziel: pool/, dists/stable/ (InRelease signiert), mb-logistics.asc, setup.sh
# Benötigt dpkg-dev und gpg mit dem geheimen Schlüssel.
set -euo pipefail
[ "$#" = 4 ] || { sed -n '2,7p' "$0"; exit 2; }
DEBS="$1"; ZIEL="$2"; APT_URL="${3%/}"; FPR="$4"
HIER="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
[[ "$FPR" =~ ^[0-9A-F]{40}$ ]] || { echo "Ungültiger Fingerabdruck: $FPR"; exit 2; }
[ ! -e "$ZIEL" ] || { echo "$ZIEL gibt es schon"; exit 2; }

LISTE="dists/stable/main/binary-amd64"
mkdir -p "$ZIEL/pool/main" "$ZIEL/$LISTE"
for deb in "$DEBS"/*.deb; do
  name="$(dpkg-deb -f "$deb" Package)_$(dpkg-deb -f "$deb" Version)_$(dpkg-deb -f "$deb" Architecture).deb"
  install -m 0644 "$deb" "$ZIEL/pool/main/$name"
done
cd "$ZIEL"
dpkg-scanpackages --multiversion pool /dev/null >"$LISTE/Packages"
for paket in mb-logistics mb-logistics-heimserver; do
  grep -qx "Package: $paket" "$LISTE/Packages" || { echo "Paket $paket fehlt"; exit 1; }
done
gzip -9nk "$LISTE/Packages"
(
  cd dists/stable
  {
    printf 'Origin: MB Logistics\nLabel: MB Logistics\nSuite: stable\nCodename: stable\n'
    printf 'Date: %s\nArchitectures: amd64\nComponents: main\n' "$(LC_ALL=C date -Ru)"
    printf 'Description: Paketquelle für MB Logistics\nSHA256:\n'
    for f in main/binary-amd64/Packages main/binary-amd64/Packages.gz; do
      printf ' %s %s %s\n' "$(sha256sum "$f" | cut -d' ' -f1)" "$(stat -c%s "$f")" "$f"
    done
  } >Release
  gpg --batch --yes --local-user "$FPR" --digest-algo SHA512 --clearsign -o InRelease Release
  gpg --batch --yes --local-user "$FPR" --digest-algo SHA512 -abs -o Release.gpg Release
)
gpg --batch --armor --export "$FPR" >mb-logistics.asc
[ "$(gpg --batch --show-keys --with-colons mb-logistics.asc | awk -F: '/^fpr:/ && !n++ {print $10}')" = "$FPR" ] ||
  { echo "Der exportierte Schlüssel passt nicht zum Fingerabdruck"; exit 1; }
sed -e "s#@APT_URL@#$APT_URL#g" -e "s#@FINGERABDRUCK@#$FPR#g" "$HIER/paketquelle-einrichten.sh" >setup.sh
bash -n setup.sh
echo "✔ Paketquelle: $(grep -c ^Package: "$LISTE/Packages") Pakete, Version $(sed -n 's/^Version: //p' "$LISTE/Packages" | sort -Vu | tail -n1)"
