if [ "$1" = "purge" ]; then
  # Paketquelle nur entfernen, wenn das andere MB-Logistics-Paket nicht mehr installiert ist
  if ! dpkg-query -W -f='${db:Status-Status}\n' @ANDERES@ 2>/dev/null | grep -qx installed; then
    rm -f /etc/apt/sources.list.d/mb-logistics.sources /etc/apt/keyrings/mb-logistics.asc
  fi
fi
