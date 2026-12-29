# MB Logistics

Lagerverwaltung für zu Hause: Was liegt wo, was läuft bald ab, was muss auf den Einkaufszettel? Für Linux, iPhone, iPad und
Android. Ohne Cloud, ohne Konto, offline nutzbar.

**[Produktseite mit allen Downloads](https://pr3mutos88.github.io/mb-logistics/)** · Version 2.13.3 · © 2026 Maximilian Baumbach

![Desktop-App mit Kennzahlen, Reitern und Artikelsuche](docs/img/desktop-dunkel.webp)

Alle Bildschirmfotos zeigen erfundene Beispieldaten.

## Installieren

Einmal pro PC, auch wenn MB Logistics schon installiert ist. Danach erscheinen neue Versionen in der Aktualisierungsverwaltung:

```bash
wget -qO /tmp/mb-setup.sh https://pr3mutos88.github.io/mb-logistics/apt/setup.sh
sudo bash /tmp/mb-setup.sh               # Linux-App, ein vorhandener Heimserver wird mit umgestellt
sudo bash /tmp/mb-setup.sh komplett      # Linux-App mit Heimserver
sudo bash /tmp/mb-setup.sh heimserver    # nur der Heimserver
sudo bash /tmp/mb-setup.sh verbinden=PC-NAME.local   # weiterer PC, der dasselbe Lager benutzt
```

## Einzelne Downloads

| Paket | Datei | Für wen |
|---|---|---|
| Linux-App | [MB-Logistics-Desktop.deb](https://github.com/Pr3mutoS88/mb-logistics/releases/latest/download/MB-Logistics-Desktop.deb) | nur dieser PC |
| Heimserver | [MB-Logistics-Heimserver.run](https://github.com/Pr3mutoS88/mb-logistics/releases/latest/download/MB-Logistics-Heimserver.run) | iPhone und iPad, ohne Desktop-App |
| Linux-App mit Heimserver | [MB-Logistics-Komplett.run](https://github.com/Pr3mutoS88/mb-logistics/releases/latest/download/MB-Logistics-Komplett.run) | PC, iPhone und iPad zusammen |
| Android-Smartphone und -Tablet | [MB-Lager-Tablet.apk](https://github.com/Pr3mutoS88/mb-logistics/releases/latest/download/MB-Lager-Tablet.apk) | eigenständiges Lager, auf Wunsch gemeinsam auf mehreren Geräten, mit oder ohne PC |

Die Linux-Pakete laufen ab Linux Mint 22, Ubuntu 24.04 und Debian 13 (64 Bit), die Android-App ab Android 7.

```bash
sudo apt install ~/Downloads/MB-Logistics-Desktop.deb     # nur die Linux-App
bash ~/Downloads/MB-Logistics-Heimserver.run              # nur der Heimserver
bash ~/Downloads/MB-Logistics-Komplett.run                # beides
```

Auch diese Pakete tragen die signierte Paketquelle ein. Lagerdaten bleiben bei jedem Update erhalten. Die Android-App
meldet neue Versionen ab 1.1.0 selbst.

## iPhone und iPad

- **Ohne PC:** [eigenständige Web-App](https://pr3mutos88.github.io/mb-logistics/app/) mit eigenem Lager auf dem Gerät. In Safari öffnen, dann **Teilen → Zum
  Home-Bildschirm**. Zwei Geräte gleichen sich per QR-Code direkt im WLAN ab, der Heimserver lässt sich später dazunehmen.
  Wichtig: regelmäßig unter **Sicherung** eine Datei speichern und die App nicht löschen, sonst ist ihr Lager weg.
- **Mit Heimserver:** ein gemeinsames Lager für PC, iPhone und iPad.

**[Schritt-für-Schritt-Anleitung](docs/iOS-Einrichtung.md)** für beide Wege

## Funktionen

- Bestand je Artikel, Lagerplatz und Mindesthaltbarkeitsdatum, berechnet aus nachvollziehbaren Buchungen
- Einlagern, Entnehmen (ältestes MHD zuerst), Umlagern, Inventur, Storno
- Barcode-Scan mit der Kamera und Lagerplatz-Etiketten zum Ausdrucken, alles offline
- Wareneingang mit mehreren Artikeln, auch aus dem Text eines Kassenzettels oder Lieferscheins
- Gemeinsame Kaufliste und automatischer Nachkaufbedarf
- Verbrauchsanalyse mit Vorschlägen für den Mindestbestand
- Abgleich mehrerer Geräte und Personen im eigenen WLAN

Ausführlich im [Handbuch (PDF)](https://github.com/Pr3mutoS88/mb-logistics/releases/latest/download/MB-Logistics-Handbuch.pdf),
Neuerungen in [CHANGELOG.md](CHANGELOG.md).

## Aufbau

| Ordner | Inhalt |
|---|---|
| `src/`, `public/` | Web-App (React, TypeScript, Dexie), Handbuch |
| `src-tauri/` | Linux-App (Tauri 2) |
| `heimserver/` | Heimserver (Node.js, ohne Zusatzpakete) mit [Anleitung](heimserver/ANLEITUNG.md) |
| `android/` | MB Logistics, eigenständige Android-App ([README](android/README.md)) |
| `installer/`, `pakete/`, `scripts/` | Installer, Debian-Pakete, Paketquelle, Handbuch-PDF, Bildschirmfotos |
| `docs/` | Produktseite und iOS-Anleitung |
| `tests/` | Tests mit erfundenen Beispieldaten |

## Entwicklung

```bash
npm ci
npm run dev                          # Web-App unter http://localhost:5173
npm run check                        # Typprüfung und Tests
npm run build && npm run test:e2e    # Browser-Test mit Test-Heimserver
npm run build:app && npm run test:app   # eigenständige Web-App (dist-app/) bauen und prüfen
```

Pakete und Paketquelle baut GitHub Actions, siehe [VEROEFFENTLICHEN.md](VEROEFFENTLICHEN.md).

---

© 2026 Maximilian Baumbach · Alle Rechte vorbehalten.

Eigentümer und Ersteller von Programm, Skripten, Handbuch und Produktseite ist Maximilian Baumbach. Das veröffentlichte Programm darf zum privaten Gebrauch genutzt werden. Der Quellcode ist zur Ansicht veröffentlicht; eine weitergehende Lizenz wird nicht erteilt. Vervielfältigung, Weitergabe oder Veränderung – auch auszugsweise – nur mit schriftlicher Zustimmung des Eigentümers. Für enthaltene Bausteine Dritter gelten deren eigene Lizenzen, siehe [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).
