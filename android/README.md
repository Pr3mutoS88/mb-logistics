# MB Lager für Android – Version 1.1.0

Eigenständige Lager-App für Smartphones und Tablets ab Android 7. **Unabhängig** von Desktop-App und Heimserver: eigene App-ID
(`de.mblogistics.tablet`), eigenes Datenformat, kein Abgleich mit dem PC. Ins Internet geht die App
nur, um nach Updates zu suchen; Lagerdaten sendet sie nicht.

## Funktionen

- Artikel mit Kategorie, Einheit, Mindestbestand, Standard-Lagerplatz, MHD-Pflicht und mehreren Barcodes
- Bestand mit Suche im Mittelpunkt, komplette Liste und Filter auf Wunsch
- Zugang, Entnahme (ältestes MHD zuerst), Umlagern, Inventur, Storno, „Rückgängig“
- Übersicht: niedrige Bestände, bald ablaufend, abgelaufen, zuletzt gebucht
- Barcode-Scan mit der Kamera, offline (EAN/UPC, Code 128/39, ITF, QR, Data Matrix)
- Einkaufsliste mit Nachkaufbedarf, Teilen als Text, „Abgehakte einbuchen“
- Tägliche automatische Sicherungen (14 Tage) und vor jedem Update, Sicherung als Datei speichern und einlesen, Erinnerung nach 30 Tagen ohne Sicherung außerhalb der App

## Installation

1. [`MB-Lager-Tablet.apk`](https://github.com/Pr3mutoS88/mb-logistics/raw/downloads/MB-Lager-Tablet.apk) auf dem Gerät laden.
2. Datei antippen. Android fragt einmalig, ob der Browser bzw. die Dateien-App unbekannte Apps installieren darf → erlauben → **Installieren**.
3. **MB Lager** öffnen, beim ersten Scannen die Kamera erlauben.

**Update:** Ab 1.1.0 meldet die App neue Versionen selbst: **Verwaltung → Installieren**. Vorher legt sie eine Sicherung an, die Daten
bleiben erhalten. Von 1.0.x auf 1.1.0 einmal die neue APK wie oben installieren, ohne die alte App zu deinstallieren.

## Selbst bauen (Linux Mint / Ubuntu, ohne Android Studio)

```bash
sudo apt install openjdk-17-jdk android-sdk-platform-23 aapt apksigner zipalign dalvik-exchange nodejs npm
npm ci
npm test
KEYSTORE_DIR=/pfad/zum/schluessel bash scripts/build-apk.sh
```

Veröffentlicht wird über GitHub, siehe [VEROEFFENTLICHEN.md](../VEROEFFENTLICHEN.md). Neuigkeiten stehen in [CHANGELOG.md](CHANGELOG.md).

Der Signaturschlüssel ist nicht Teil des Repositorys. Mit einem anderen Schlüssel gebaute Versionen lassen sich nicht über
die veröffentlichte App installieren.

---

© 2026 Maximilian Baumbach · Alle Rechte vorbehalten.

Eigentümer und Ersteller von Programm, Skripten, Handbuch und Produktseite ist Maximilian Baumbach. Der Quellcode ist zur Ansicht veröffentlicht; es wird keine Lizenz erteilt. Vervielfältigung, Weitergabe oder Veränderung – auch auszugsweise – nur mit schriftlicher Zustimmung des Eigentümers. Für enthaltene Bausteine Dritter gelten deren eigene Lizenzen, siehe [THIRD-PARTY-NOTICES.md](../THIRD-PARTY-NOTICES.md).
