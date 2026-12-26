# Neue Version veröffentlichen

1. `npm run version-setzen 2.9.1` setzt die Version in allen Dateien.
2. `CHANGELOG.md` und das Handbuch (`public/handbuch/index.html`) ergänzen, dann `npm run handbuch`.
3. `npm run check`, committen und nach `main` pushen.

Den Rest erledigt GitHub (`.github/workflows/veroeffentlichen.yml`): Tests, Bau der Pakete, Probe-Installation mit
Umstieg und Update, Zweig `downloads`, signierte Paketquelle und Produktseite. Das dauert etwa 15 Minuten. Danach erscheint
die Version auf allen eingerichteten PCs in der Aktualisierungsverwaltung. iPhone und iPad bekommen sie beim nächsten
Öffnen im WLAN vom Heimserver. Schlägt ein Schritt fehl, bleibt die bisherige Version online.

Änderungen ohne neue Versionsnummer erneuern nur die Produktseite. Zweige mit dem Namen `updates-…` werden gebaut und
geprüft, aber nicht veröffentlicht. Die Android-App wird weiter von Hand gebaut (`android/README.md`).

## Einmalige Einrichtung

**Signierschlüssel** (am eigenen PC, nie weitergeben):

```bash
export GNUPGHOME="$(mktemp -d)"
gpg --batch --passphrase '' --quick-gen-key "MB Logistics Paketquelle" ed25519 sign never
gpg --armor --export-secret-keys > ~/mb-logistics-signierschluessel-PRIVAT.asc
chmod 600 ~/mb-logistics-signierschluessel-PRIVAT.asc
unset GNUPGHOME
```

Den Inhalt der Datei als Secret `APT_SIGNING_KEY` speichern: Settings → Secrets and variables → Actions → New repository
secret. Die Datei danach an einem sicheren Ort aufbewahren, zum Beispiel auf einem USB-Stick. Geht der Schlüssel verloren,
muss jeder PC einmal neu eingerichtet werden. Kommt er in fremde Hände, sofort einen neuen erzeugen.

**GitHub Pages:** Settings → Pages → Source „GitHub Actions“.
