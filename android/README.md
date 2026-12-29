# MB Logistics für Android – Version 1.3.2

Eigenständige Lager-App für Smartphones und Tablets ab Android 7. Sie braucht weder PC noch Server. Auf Wunsch teilen sich
mehrere Android-Geräte im WLAN ein Lager, entweder mit einem von ihnen als Hauptgerät oder über den eigenen
[Heimserver](../heimserver/ANLEITUNG.md) (ab 1.7.0), dann auch mit PC, iPhone und iPad. Ins Internet geht die App nur, um nach Updates zu suchen; Lagerdaten sendet sie nie dorthin.

## Funktionen

- Artikel mit Kategorie, Einheit, Mindestbestand, Standard-Lagerplatz, MHD-Pflicht und mehreren Barcodes
- Bestand mit Suche im Mittelpunkt, komplette Liste und Filter auf Wunsch
- Zugang, Entnahme (ältestes MHD zuerst), Umlagern, Inventur, Storno, „Rückgängig“
- Übersicht: niedrige Bestände, bald ablaufend, abgelaufen, zuletzt gebucht
- Barcode-Scan mit der Kamera, offline (EAN/UPC, Code 128/39, ITF, QR, Data Matrix)
- Einkaufsliste mit Nachkaufbedarf, Teilen als Text, „Abgehakte einbuchen“
- Gemeinsames Lager auf mehreren Geräten, mit oder ohne PC, offline nutzbar, mit Anzeige offener und nicht übernommener Änderungen
- Tägliche automatische Sicherungen (14 Tage) und vor jedem Update, Sicherung als Datei speichern und einlesen, Erinnerung nach 30 Tagen ohne Sicherung außerhalb der App

## Installation

1. [`MB-Lager-Tablet.apk`](https://github.com/Pr3mutoS88/mb-logistics/releases/latest/download/MB-Lager-Tablet.apk) auf dem Gerät laden.
2. Datei antippen. Android fragt einmalig, ob der Browser bzw. die Dateien-App unbekannte Apps installieren darf → erlauben → **Installieren**.
3. **MB Logistics** öffnen, beim ersten Scannen die Kamera erlauben.

Blockiert Android die Installation, zum Beispiel mit „Unbekannte App gesperrt“ oder „Aktion nicht zulässig“, hilft die
[Übersicht der Meldungen](https://pr3mutos88.github.io/mb-logistics/#android-hilfe).

**Update:** Ab 1.1.0 meldet die App neue Versionen selbst: **Verwaltung → Installieren**. Vorher legt sie eine Sicherung an, die Daten
bleiben erhalten. Von 1.0.x auf 1.1.0 einmal die neue APK wie oben installieren, ohne die alte App zu deinstallieren.

## Ein Lager auf mehreren Geräten

Alles steht in der App unter **Verwaltung → Gemeinsames Lager**.

**Ohne PC:** Ein Gerät wird Hauptgerät (**Dieses Gerät als Hauptgerät**) und zeigt einen QR-Code, die anderen wählen **QR-Code scannen**.
Der Abgleich klappt, solange MB Logistics am Hauptgerät geöffnet ist, auf Wunsch auch im Hintergrund. Ist das Hauptgerät defekt,
übernimmt ein anderes, denn jedes Gerät hat das ganze Lager. PC und iPhone machen nur über den Heimserver mit.

**Mit Heimserver:**

1. Am PC `mb-logistics-heimserver --info` ausführen. Die Ausgabe enthält App-Adresse, Sync-Schlüssel und Zertifikat.
2. In der App **Mit Heimserver am PC** wählen, Adresse und Schlüssel eintragen, **Verbinden**.
3. Den Fingerabdruck mit der Anzeige am PC vergleichen. Danach vertraut die App nur diesem Server.

Gibt es auf beiden Seiten schon ein Lager, lassen sie sich zusammenführen, oder das Gerät übernimmt den gemeinsamen Stand. Vorher
legt die App eine Sicherung an.

Technik: Das Hauptgerät spricht dieselbe Schnittstelle wie der Heimserver (`Hauptgeraet.java`, `web/src/hauptgeraet.js`), verschlüsselt
und nur für Adressen im Heimnetz. Zusammengeführt wird auf beiden Wegen mit `../heimserver/syncCore.mjs`, zwischen den Datenmodellen
übersetzt `web/src/syncmap.js`.

## Selbst bauen (Linux Mint / Ubuntu, ohne Android Studio)

```bash
sudo apt install openjdk-17-jdk android-sdk-platform-23 aapt apksigner zipalign dalvik-exchange nodejs npm zip unzip
npm ci
npm test
KEYSTORE_DIR=/pfad/zum/schluessel bash scripts/build-apk.sh
```

Veröffentlicht wird über GitHub, siehe [VEROEFFENTLICHEN.md](../VEROEFFENTLICHEN.md). Neuigkeiten stehen in [CHANGELOG.md](CHANGELOG.md).

Der Signaturschlüssel ist nicht Teil des Repositorys. Mit einem anderen Schlüssel gebaute Versionen lassen sich nicht über
die veröffentlichte App installieren.

---

© 2026 Maximilian Baumbach · Alle Rechte vorbehalten.

Eigentümer und Ersteller von Programm, Skripten, Handbuch und Produktseite ist Maximilian Baumbach. Das veröffentlichte Programm darf zum privaten Gebrauch genutzt werden. Der Quellcode ist zur Ansicht veröffentlicht; eine weitergehende Lizenz wird nicht erteilt. Vervielfältigung, Weitergabe oder Veränderung – auch auszugsweise – nur mit schriftlicher Zustimmung des Eigentümers. Für enthaltene Bausteine Dritter gelten deren eigene Lizenzen, siehe [THIRD-PARTY-NOTICES.md](../THIRD-PARTY-NOTICES.md).
