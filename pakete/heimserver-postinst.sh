# Nur ein laufender Heimserver wird neu gestartet; die Lagerdaten bleiben unberührt.
if [ "$1" = "configure" ] && [ -n "$2" ]; then dienst try-restart; fi
if [ "$1" = "configure" ] && [ -z "$2" ]; then
  echo "MB Logistics Heimserver einrichten (ohne sudo):  mb-logistics-heimserver"
fi
