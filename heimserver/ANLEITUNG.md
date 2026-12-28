# MB Logistics – Heimserver

Der Heimserver läuft auf deinem Linux-PC. Er hat zwei Aufgaben:

1. Er liefert die App im eigenen WLAN an iPhone und iPad aus. Internet wird dafür nicht gebraucht.
2. Er führt beim Synchronisieren die Buchungen aller Geräte zusammen.

**Der PC muss nur laufen, wenn ein Gerät eingerichtet wird oder synchronisiert.** Im Alltag arbeiten alle Geräte offline.

---

## 1. Einmalig auf dem PC einrichten

```bash
wget -qO /tmp/mb-setup.sh https://pr3mutos88.github.io/mb-logistics/apt/setup.sh && sudo bash /tmp/mb-setup.sh heimserver
```

Mit Desktop-App: am Ende `komplett` statt `heimserver`. Das Skript installiert das Paket und richtet den Heimserver für dein
Benutzerkonto ein. Hast du das Paket anders installiert, richtest du ihn so ein (ohne sudo):

```bash
mb-logistics-heimserver
```

Dabei wird Folgendes erledigt – das Skript
- erzeugt ein eigenes Sicherheitszertifikat für dein Heimnetz,
- legt einen **Sync-Schlüssel** an (z. B. `K7Q4-M2XP`) und zeigt ihn an,
- startet den Heimserver und richtet ihn so ein, dass er **automatisch startet, sobald du am PC angemeldet bist**.

Am Ende stehen drei Angaben im Terminal: die Einrichtungsadresse, die App-Adresse und der Sync-Schlüssel. Den Schlüssel findest du jederzeit wieder in `daten/einstellungen.json`.

> Falls am Ende ein Hinweis zur Firewall erscheint: `sudo ufw allow 8443,8080/tcp`

## 2. Neue Version installieren

Neue Versionen erscheinen in der Aktualisierungsverwaltung. Nach dem Update startet der Heimserver von selbst neu. Im
Terminal: `sudo apt update && sudo apt upgrade`.

Das Programm liegt in `/usr/share/mb-logistics-heimserver`. Der Ordner `daten/` (normalerweise in
`~/Dokumente/MB-Logistics-Heimserver`) wird von Updates nie angefasst.

**Umstieg von Version 2.8 und älter:** denselben Befehl wie bei 1. ausführen. Der vorhandene Ordner wird erkannt und weiter
benutzt, mit denselben Zertifikaten und demselben Sync-Schlüssel. iPhone und iPad müssen nicht neu eingerichtet werden. Die alten
Programmdateien liegen danach im Unterordner `altes-programm` und können gelöscht werden.

## 3. iPhone / iPad einrichten (einmalig pro Gerät)

Gerät im selben WLAN wie der PC.

1. In **Safari** die Einrichtungsadresse öffnen: `http://<PC-Name>.local:8080/`. Den PC-Namen zeigt `mb-logistics-heimserver` an.
2. **Zertifikat herunterladen** → „Erlauben“.
3. **Einstellungen → Profil geladen → Installieren.**
4. **Einstellungen → Allgemein → Info → Zertifikatsvertrauenseinstellungen** → „MB Logistics Heimnetz“ einschalten.
5. Zurück auf der Einrichtungsseite **MB Logistics öffnen** → **Teilen → Zum Home-Bildschirm**.
6. Die neue App vom Home-Bildschirm starten → **Synchronisieren** → Sync-Schlüssel eingeben → **Jetzt synchronisieren**.
   Danach ist der ganze Lagerbestand auf dem Gerät.

**Eigenständige App ohne PC schon vorhanden?** Dann nur die Schritte 1 bis 4 ausführen und in dieser App unter
**Sicherung → Mit Heimserver verbinden** `https://<PC-Name>.local:8443` und den Sync-Schlüssel eintragen (ab Heimserver 1.8.0).

## Weitere PCs mit demselben Lager

Auf dem weiteren PC, während der PC mit dem Heimserver läuft (`linux-pc` durch dessen Namen ersetzen):

```bash
wget -qO /tmp/mb-setup.sh https://pr3mutos88.github.io/mb-logistics/apt/setup.sh && sudo bash /tmp/mb-setup.sh verbinden=linux-pc.local
```

Den angezeigten Fingerabdruck mit `mb-logistics-heimserver --info` vergleichen und bestätigen. Dann in der App unter
**Synchronisieren** die Adresse `https://linux-pc.local:8443` und den Sync-Schlüssel eintragen. Das Zertifikat liegt danach in
`/usr/local/share/ca-certificates/mb-logistics-heimserver.crt`. Zum Entfernen die Datei löschen und
`sudo update-ca-certificates --fresh` ausführen.

## Im Alltag

- Buchen geht wie gewohnt, auch ganz ohne Netz.
- Zum Abgleichen: PC einschalten und anmelden (der Heimserver startet von selbst). Am Gerät **Synchronisieren → Jetzt synchronisieren** tippen.
- Mehrere Personen können gleichzeitig buchen. Beim Abgleich werden alle Buchungen zusammengeführt.
- Die Kaufliste ist gemeinsam: Abhaken im Laden ist nach dem nächsten Abgleich auf allen Geräten sichtbar.
- Falsch gebucht? In **Historie & Analyse** bei der Buchung auf ↶ tippen – das erzeugt eine Gegenbuchung.
- Wurde eine Änderung nicht übernommen (zwei Geräte haben denselben Artikel geändert), steht das unter
  **Synchronisieren → Nicht übernommene Änderungen**.
- Wer hat wann zuletzt synchronisiert? Am PC: `mb-logistics-heimserver --info`

### Wareneingang nach dem Einkauf

**Bestand → Wareneingang** (oder in **Kaufen** nach dem Abhaken: **Einkauf einlagern**). Artikel sammeln, dann
einmal **Wareneingang buchen**:
- **Scannen**: Barcodes der Reihe nach scannen (der Scanner öffnet sich nach jedem Treffer wieder).
- **Beleg einfügen**: Kassenzettel fotografieren → Foto in der Fotos-App öffnen → Text gedrückt halten →
  „Alles auswählen“ → „Kopieren“ → in der App einfügen → **Beleg auswerten**. Bei Lieferscheinen oder Rechnungen als
  PDF den Text markieren und kopieren. Unbekannte Zeilen einmal zuordnen oder ignorieren („merken“ angehakt lassen).
- Lagerplatz prüfen (vorgeschlagen ist der Platz, an dem der Artikel schon liegt) und bei MHD-Artikeln das MHD eintragen.

### Scannen

- **Bestand → Scannen**: Barcode quer ins Bild halten (etwa eine Handbreit Abstand). Beim ersten Mal fragt die App
  „Welcher Artikel ist das?“ – Artikel antippen, **zuordnen**. Danach genügt ein Scan für Einlagern/Entnehmen.
  Beim ersten Scannen fragt das iPhone/iPad einmal nach der Kamera-Erlaubnis.
- **Lagerplatz-Etiketten**: Stammdaten → Lagerplätze → **Etiketten** → drucken und aufkleben. Ein Scan des
  Etiketts zeigt im Bestand den Inhalt des Platzes und wählt in der Inventur den Platz.
- Ein USB-Handscanner funktioniert weiterhin überall dort, wo man tippen kann.
- **Zahl am App-Symbol**: Im Reiter MHD auf **Einschalten** tippen und Mitteilungen erlauben – am Symbol steht dann,
  wie viele Chargen in 30 Tagen oder früher ablaufen. Es wird nichts ins Internet gesendet.
  Ändern zwei Personen denselben Artikel, gilt die zuletzt gemachte Änderung.
- Entnehmen zwei Personen offline mehr aus einer Charge, als da war, zeigt die App nach dem Abgleich einen „Datenfehler“ bei diesem Artikel. Eine Inventur des Lagerplatzes behebt das.

## Neue App-Version auf die Geräte bringen

Nach dem Update (siehe 2.) liegt die neue Version auf dem Heimserver. Öffnest du die App auf iPhone
oder iPad im WLAN, erscheint oben **„Neue Version verfügbar“** – tippe auf **Jetzt aktualisieren**, sobald du
gerade nichts eingibst. Mit **Später** arbeitest du ungestört weiter.

> Einmalig beim Wechsel auf 2.3.0: Ältere Versionen kennen den Hinweis noch nicht. Die App dafür einmal im WLAN
> öffnen, dann ganz schließen (vom unteren Rand nach oben wischen und die App wegschieben) und neu öffnen.

## Sicherungen

- Der Heimserver legt bei jedem Abgleich eine Tagessicherung in `daten/sicherungen/` ab und behält die letzten 30 Tage.
- Jede Sicherung ist eine normale JSON-Datei, die du in der App unter **Synchronisieren → Sicherung laden** einspielen kannst.
- **Selbstheilung:** Ist `daten/lager.json` beschädigt (z. B. Stromausfall genau beim Speichern), lädt der Heimserver
  beim Start automatisch den vorherigen Stand bzw. die neueste Tagessicherung. Die beschädigte Datei bleibt als
  `lager-beschaedigt-….json` liegen. Beim nächsten Abgleich senden die Geräte automatisch alles, was dem Server
  dadurch fehlt – es geht nichts verloren. Im Protokoll steht dann „Selbstheilung“
  (`journalctl --user -u mb-logistics-heimserver -n 30 --no-pager`).

## Sicherheit des Zertifikats

Die eigene Zertifizierungsstelle ist fest auf deinen PC (`<PC-Name>.local`) und dein Heimnetz beschränkt („Name Constraints“).
iPhone und iPad akzeptieren damit **keine** Zertifikate für andere Webseiten – selbst wenn jemand den Schlüssel
`daten/zertifikate/mb-logistics-ca.key` stehlen würde. Trotzdem: den Ordner `daten/` nicht weitergeben und nicht in eine Cloud laden.

Ältere Einrichtungen (vor Heimserver 1.1.0) auf die beschränkte Zertifizierungsstelle umstellen:

```bash
mb-logistics-heimserver --neue-zertifizierungsstelle
```

Danach auf jedem iPhone/iPad: altes Profil unter **Einstellungen → Allgemein → VPN und Geräteverwaltung** entfernen
und das neue Zertifikat über die Einrichtungsseite installieren und vertrauen. Lagerdaten und Sync-Schlüssel bleiben erhalten.

Das Serverzertifikat gilt 825 Tage. Der Heimserver erneuert es 90 Tage vor Ablauf selbst, an den Geräten ist nichts zu tun.

## Schutzmaßnahmen des Heimservers

- **Nur Heimnetz:** Der Server antwortet nur Geräten aus deinem Heimnetz (und dem PC selbst). Ist der PC in einem fremden WLAN, werden Verbindungen sofort getrennt.
- **Nur die eigene App:** Webseiten im Browser deines PCs können die Schnittstelle nicht benutzen – nur MB Logistics selbst. Dazu gehört die eigenständige
  Web-App von `https://pr3mutos88.github.io`, auch sie braucht den Sync-Schlüssel und muss im Heimnetz sein.
- **Sperre bei Rateversuchen:** Nach 10 falschen Sync-Schlüsseln wird das betreffende Gerät 15 Minuten gesperrt.
- **Neuer Sync-Schlüssel**, z. B. wenn jemand keinen Zugriff mehr haben soll:
  ```bash
  mb-logistics-heimserver --neuer-schluessel
  ```
  Danach den neuen Schlüssel auf allen Geräten unter **Synchronisieren** eintragen.
- **Angaben anzeigen** (Adressen, Sync-Schlüssel, Zertifikat-Fingerabdruck): `mb-logistics-heimserver --info`
- **Fingerabdruck prüfen:** Der SHA-256-Fingerabdruck aus `--info` muss mit dem auf dem iPhone übereinstimmen
  (Einstellungen → Allgemein → VPN und Geräteverwaltung → Profil → Mehr Details → SHA-256).
- **Zusätzlich die Firewall** auf das Heimnetz beschränken (optional, Befehle zeigt `mb-logistics-heimserver` an).

## Hilfe

| Problem | Lösung |
|---|---|
| „Heimserver nicht erreichbar“ | PC an und angemeldet? Gerät im selben WLAN? Status prüfen: `systemctl --user status mb-logistics-heimserver` |
| `<PC-Name>.local` geht nicht | Stattdessen die IP-Adresse des PCs verwenden (`hostname -I`), dann `mb-logistics-heimserver --neues-zertifikat` |
| Safari meldet „Verbindung nicht privat“ | Schritt 4 (Zertifikatsvertrauen) prüfen |
| Heimserver von Hand starten/stoppen | `systemctl --user start mb-logistics-heimserver` bzw. `stop` |
| Protokoll ansehen | `journalctl --user -u mb-logistics-heimserver -n 50` |
| „Falscher Sync-Schlüssel“ | Aktuellen Schlüssel anzeigen: `mb-logistics-heimserver --info` |
| „Zu viele falsche Sync-Schlüssel“ | 15 Minuten warten oder Heimserver neu starten: `systemctl --user restart mb-logistics-heimserver` |
