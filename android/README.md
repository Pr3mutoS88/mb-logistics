# MB Lager Tablet (Android) – Version 1.0.1

Eigenständige Lager-App für Android-Tablets ab Android 7. **Unabhängig** von Desktop-App und Heimserver: eigene App-ID
(`de.mblogistics.tablet`), eigenes Datenformat, kein Abgleich mit dem PC. Die App hat keine Internet-Berechtigung.

## Funktionen

- Artikel mit Kategorie, Einheit, Mindestbestand, Standard-Lagerplatz, MHD-Pflicht und mehreren Barcodes
- Zugang, Entnahme (ältestes MHD zuerst), Umlagern, Inventur, Storno, „Rückgängig“
- Übersicht: niedrige Bestände, bald ablaufend, abgelaufen, zuletzt gebucht
- Barcode-Scan mit der Kamera, offline (EAN/UPC, Code 128/39, ITF, QR, Data Matrix)
- Einkaufsliste mit Nachkaufbedarf, Teilen als Text, „Abgehakte einbuchen“
- Tägliche automatische Sicherungen (14 Tage), Sicherung als Datei speichern und einlesen

## Installation

1. [`MB-Lager-Tablet.apk`](https://github.com/Pr3mutoS88/mb-logistics/releases/latest/download/MB-Lager-Tablet.apk) auf dem Tablet laden.
2. Datei antippen. Android fragt einmalig, ob der Browser bzw. die Dateien-App unbekannte Apps installieren darf → erlauben → **Installieren**.
3. **MB Lager Tablet** öffnen, beim ersten Scannen die Kamera erlauben.

**Update:** neue APK genauso installieren, die Daten bleiben erhalten. Vorher sicherheitshalber **Verwaltung → Sicherung speichern**.

## Selbst bauen (Linux Mint / Ubuntu, ohne Android Studio)

```bash
sudo apt install openjdk-17-jdk android-sdk-platform-23 aapt apksigner zipalign dalvik-exchange nodejs npm
npm ci
npm test
KEYSTORE_DIR=/pfad/zum/schluessel bash scripts/build-apk.sh
```

Der Signaturschlüssel ist nicht Teil des Repositorys. Mit einem anderen Schlüssel gebaute Versionen lassen sich nicht über
die veröffentlichte App installieren.

---

© 2026 Maximilian Baumbach · Alle Rechte vorbehalten.

Eigentümer und Ersteller von Programm, Skripten, Handbuch und Produktseite ist Maximilian Baumbach. Der Quellcode ist zur Ansicht veröffentlicht; es wird keine Lizenz erteilt. Vervielfältigung, Weitergabe oder Veränderung – auch auszugsweise – nur mit schriftlicher Zustimmung des Eigentümers. Für enthaltene Bausteine Dritter gelten deren eigene Lizenzen, siehe [THIRD-PARTY-NOTICES.md](../THIRD-PARTY-NOTICES.md).
