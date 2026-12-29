# Neue Version veröffentlichen

1. `npm run version-setzen 2.9.1` setzt die Version in allen Dateien.
2. `CHANGELOG.md` und das Handbuch (`public/handbuch/index.html`) ergänzen, dann `npm run handbuch`.
3. `npm run check`, committen, als Pull Request vorlegen und nach `main` zusammenführen.

Den Rest erledigt GitHub (`.github/workflows/veroeffentlichen.yml`): Tests, Bau der Pakete, Probe-Installation mit
Umstieg und Update, GitHub-Release, signierte Paketquelle und Produktseite. Das dauert etwa 15 Minuten. Danach erscheint
die Version auf allen eingerichteten PCs in der Aktualisierungsverwaltung. iPhone und iPad bekommen sie beim nächsten
Öffnen im WLAN vom Heimserver. Die eigenständige Web-App (`npm run build:app`) liegt als `MB-Logistics-Web.tar.gz` im
Release und erscheint auf der Produktseite unter `app/`; ihre Nutzer bekommen die Version beim nächsten Öffnen mit Internet. Schlägt ein Schritt fehl, bleibt die bisherige Version online.

Änderungen ohne neue Versionsnummer erneuern nur die Produktseite. Zweige mit dem Namen `updates-…` werden gebaut und
geprüft, aber nicht veröffentlicht.

## Android-App

Sie hat eine eigene Version und erscheint unabhängig von den Linux-Paketen. Die APK liegt immer im neuesten GitHub-Release;
eine neue Linux-Version übernimmt sie von dort:

1. Version in `android/package.json` und zweimal oben in `android/package-lock.json` erhöhen.
2. Abschnitt in `android/CHANGELOG.md` ergänzen. Diese Punkte zeigt die App beim Update an.
3. Committen und nach `main` pushen.

GitHub baut die App, spielt auf Android-Emulatoren das Update von 1.0.1 und das Update aus der App heraus durch, vergleicht
dabei die Lagerdaten, signiert die APK und veröffentlicht sie. Die Geräte melden die neue Version spätestens am nächsten Tag.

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

**Signierschlüssel der Android-App:** Ordner `keystore/` aus dem Quellcode-Zip der Version 1.0.0 (nie neu erzeugen, sonst
nimmt kein Gerät mehr Updates an). Zwei Secrets anlegen:

- `ANDROID_KEYSTORE`: Ausgabe von `base64 -w0 keystore/mb-lager-tablet.jks`
- `ANDROID_KEYSTORE_PASSWORT`: Inhalt von `keystore/passwort.txt`

GitHub vergleicht das Zertifikat vor der Veröffentlichung mit dem der bisherigen App. Fehlen die Secrets, wird die Android-App
nicht veröffentlicht, alles andere schon.

**GitHub Pages:** Settings → Pages → Source „GitHub Actions“.
