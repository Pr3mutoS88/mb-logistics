# Änderungen

## 2.13.3 „Abgesichert“ (28.12.2026)

- Sicherheitsupdate: Bausteine der Linux-App (Tauri und weitere Rust-Pakete) erneuert, bekannte Sicherheitslücken geschlossen.
- Datenbank-Baustein der Web-App (Dexie) aktualisiert.
- Bedienung und Daten bleiben unverändert.

## 2.13.2 „Ausgerichtet“ (28.12.2026)

- Kaufliste: Mengenfelder und Einheiten stehen genau untereinander, egal wie lang die Einheit ist. Die Felder sind abgerundet wie überall.
- Kästchen zum Abhaken sehen in der ganzen App gleich aus.
- Inventur: Das Suchfeld klebt nicht mehr an der Auswahl darüber, seine Knöpfe ragen nicht mehr über den Rahmen.
- Dunkle Ansicht: Symbole und Trennlinien in der Historie sind nicht mehr hell.
- Produktseite: gleiche Knöpfe für Linux, iPhone und iPad sowie Android.

## 2.13.1 „Feinschliff“ (28.12.2026)

- Die Autokorrektur des iPhones ändert Artikelnummern, Lagerplatz-Codes und Barcodes nicht mehr (aus „VB-0001“ wurde „Von-0001“).
- Dunkle Ansicht: Artikelsymbol und Trennlinien in den Stammdaten sind nicht mehr weiß.
- Handbuch, Produktseite und Anleitung erklären deutlicher: regelmäßig sichern und die App nicht löschen.
- Die Installationsseite weist darauf hin, dass ein neu hinzugefügtes Symbol mit einem leeren Lager beginnt.

## 2.13.0 „Direkt“ (28.12.2026)

- Neu in der eigenständigen Web-App: Zwei iPhones oder iPads gleichen ihr Lager direkt im WLAN ab, ohne Heimserver. Dazu scannen
  sich beide gegenseitig einen QR-Code. Solange beide Apps offen sind, gehen neue Änderungen sofort mit.
- Haben beide Geräte schon ein eigenes Lager, führt die App sie zusammen oder ersetzt das eine durch das andere.
- Heimserver und QR-Code schließen sich aus: Nutzt ein Gerät den Heimserver, ist der QR-Abgleich dort ausgeschaltet, auch wenn der
  Heimserver gerade aus ist. Eine offene QR-Verbindung endet beim Wechsel. Schon gemeinsam gebuchte Bestände zählen danach nur einmal.
- Die Daten gehen verschlüsselt von Gerät zu Gerät. Ein Server ist nicht beteiligt, auch nicht zum Vermitteln.
- Auf iPhone und iPad: kleinere Schrift in den Formularfeldern, lange Auswahlfelder über die ganze Breite, Kästchen in normaler
  Größe und eine aufgeräumte Fußzeile. Gilt auch für die App vom Heimserver.
- Dunkle Ansicht: Gesperrte Knöpfe sind jetzt dunkel statt fast weiß, auch in der Linux-App.
- Heimserver und Android-App bleiben, wie sie sind.

## 2.12.0 „Eigenständig“ (28.12.2026)

- Neu: eigenständige Web-App für iPhone und iPad unter https://pr3mutos88.github.io/mb-logistics/app/. Eigenes Lager auf dem
  Gerät, offline nutzbar, ohne PC und ohne App Store.
- Sie erinnert an die Sicherung als Datei, wenn die letzte 30 Tage her ist und seitdem gebucht wurde.
- Der Heimserver lässt sich dort auf Wunsch dazunehmen. Liegen auf beiden Seiten schon Daten, führt die App die Lager zusammen.
- Die App vom Heimserver, die Linux-App und die Android-App bleiben, wie sie sind.
- Behoben: Auf schmalen iPhones ragte der Knopf „Wareneingang“ über den Rand.
- Heimserver 1.8.0 lässt die eigenständige Web-App zu. Sync-Schlüssel und Beschränkung auf das Heimnetz gelten auch für sie.

## 2.11.1 „Nachgeprüft“ (27.12.2026)

- Buchen: Ein eingetragenes MHD wird nicht mehr zum nächsten Artikel mitgenommen.
- Doppeltes Tippen auf „Buchen“ oder „Speichern“ legt nichts mehr doppelt an.
- Entnahme ohne MHD meldet nicht mehr „MHD: Invalid Date“. Liegt ein Artikel nur an einem Platz, ist sein ältestes MHD schon gewählt.
- „1.500“ in einem Mengenfeld bedeutet 1500, wie in der Anzeige (bisher 1,5).
- Artikel mit widersprüchlichem Bestand stehen in der kompletten Liste, damit sie gezählt werden können.
- Kaufliste als CSV mit Dezimalkomma, Ziel-Lagerplätze beim Umlagern sortiert.
- Heimserver 1.7.1: packt große Abgleiche im WLAN, schreibt ohne neue Daten nur noch selten auf die Festplatte und liefert nach einem Update immer das neue Handbuch.

## 2.11.0 „Aufgeräumt“ (27.12.2026)

- Bestand startet mit der Suche im Mittelpunkt. Die komplette Liste lässt sich ein- und ausblenden, die Filter ebenso.
- Die Suche findet auch Artikel, die gerade keinen Bestand haben.

## 2.10.0 „Alltag“ (27.12.2026)

- „1 entnehmen“ direkt nach dem Scan: bucht sofort eine Einheit mit dem ältesten MHD, mit Rückgängig.
- Mehrere Barcodes je Artikel. Anlernen ergänzt einen Barcode, statt den vorhandenen zu überschreiben.
- Kaufliste: Artikel oder freien Text von Hand hinzufügen. Diese Einträge bleiben beim Aktualisieren stehen.
- Kachel „Letzter Abgleich“ zeigt, wie viele Änderungen noch nicht beim Heimserver sind.
- Weitere PCs können dasselbe Lager benutzen: `sudo bash setup.sh verbinden=PC-NAME.local`.
- Behoben: Buchte ein Gerät offline auf einen Artikel, den ein anderes inzwischen gelöscht hatte, wurde die Buchung abgelehnt.
  Artikel und Lagerplatz werden jetzt wiederhergestellt.
- Behoben: Sicherungen enthalten jetzt auch Kaufliste und gelernte Belegzuordnungen. Ältere Sicherungen bleiben ladbar.
- Heimserver 1.7.0 erneuert sein Zertifikat 90 Tage vor Ablauf selbst. An den Geräten ist nichts zu tun.

## 2.9.0 „Aktualisierungsverwaltung“ (26.12.2026)

- Updates für Linux-App und Heimserver kommen über die Aktualisierungsverwaltung (signierte Paketquelle). Einrichtung mit einem
  Befehl pro PC, auch für vorhandene Installationen.
- Der Heimserver ist ein eigenes Paket `mb-logistics-heimserver` (1.6.0) und startet nach einem Update selbst neu. Lagerdaten,
  Zertifikate und Sync-Schlüssel bleiben im bisherigen Ordner.
- Neuer Befehl `mb-logistics-heimserver` (`--info`, `--neuer-schluessel`, …) und Eintrag im Startmenü statt `./einrichten.sh`.
- Alle Linux-Downloads tragen die Paketquelle ein. Die Installer enthalten nur noch die fertigen Pakete und sind kleiner.
- GitHub baut, prüft, signiert und veröffentlicht neue Versionen. `neue-version.sh` und `app-aktualisieren.sh` entfallen.

## 2.8.1 „Veröffentlichung“ (26.12.2026)

- Veröffentlichung auf GitHub mit Produktseite.
- Desktop-App als fertiges Paket; auf dem PC muss nichts mehr gebaut werden (kein Rust, kein npm).
- Drei Linux-Downloads: Desktop-App, Heimserver, Komplettpaket.
- Programmdatei der Desktop-App heißt jetzt `mb-logistics` statt `app` (App-ID und Lagerdaten unverändert).
- Lizenztexte der fremden Bausteine liegen allen Paketen bei.
- Handbuch und Tests verwenden ein erfundenes Beispiel-Lager.

## 2.8.0 „Installer“

- Installer: eine Datei für Erstinstallation und Update, mit Auswahlfenster, Fortschrittsanzeige, grafischer
  Passwortabfrage, Prüfung fehlender Programme, Protokoll und Deinstallieren. Die Desktop-App wird in einem
  gemeinsamen Build-Ordner gebaut, damit spätere Updates nur noch Geändertes übersetzen.
- Schnellerer Start: Reiter, Wareneingang, Scanner und Etiketten werden erst beim ersten Öffnen geladen
  (Startpaket 485 → 368 KB), Logos als WebP (750 → 77 KB).
- Flüssiger bei vielen Buchungen: Beim Zurückkehren in die App wird nur neu aufgebaut, was sich geändert hat;
  Zahlen- und Datumsformate werden nicht mehr bei jeder Anzeige neu angelegt; Chargen je Lagerplatz werden direkt
  nachgeschlagen; schnellere Sortierung; Suche im Bestand bleibt beim Tippen flüssig.
- Handbuch: Kapitel 13 „Installieren und aktualisieren“ neu.

## 2.7.1 „Handbuch“

- Benutzerhandbuch mit allen Funktionen: in der App über den Link **Handbuch** in der Fußzeile (offline lesbar) und als PDF mit Kopf- und Fußzeile, Inhaltsverzeichnis und Copyright (`public/handbuch/MB-Logistics-Handbuch.pdf`).
- Das Handbuch wird mit jeder Version fortgeführt: Quelle `public/handbuch/index.html`, PDF neu erzeugen mit `npm run handbuch`. Ein Test schlägt fehl, wenn Handbuch oder PDF nicht zur Version in `package.json` passen.

## 2.7.0 „Wareneingang“

- Neuer Dialog „Wareneingang erfassen“ (Bestand → Wareneingang, Kaufen → Einkauf einlagern): mehrere Artikel sammeln
  und in einem Schritt buchen. Quellen: Barcode-Scan (auf Wunsch fortlaufend), Artikelsuche, abgehakte Kaufliste und Beleg.
- Beleg einfügen: Kassenzettel-Text (iPhone/iPad: Live Text in der Fotos-App kopieren) oder kopierter Text aus
  Lieferschein/Rechnung (PDF). Positionen, Mengen („2 Stk x 0,99“) und Gewichte („0,512 kg x …“) werden erkannt;
  Summe, Pfand, Steuer, Zahlungsart usw. werden übersprungen.
- Unbekannte Belegzeilen einmal zuordnen (mit Vorschlag) oder ignorieren – mit „merken“ erkennt die App sie beim
  nächsten Beleg selbst. Die gelernten Zuordnungen werden über den Heimserver mit allen Geräten abgeglichen.
- Lagerplatz wird vorgeschlagen (Zulagerung dort, wo der Artikel schon liegt, sonst letzter Einlagerplatz); ohne
  Lagerplatz muss einer gewählt werden, volle Plätze sind gesperrt. Lagerplatz-Etikett scannen setzt den Platz für alle
  offenen Positionen.
- MHD ist Pflicht bei Artikeln mit MHD. Neues Merkmal in den Stammdaten „Artikel hat ein MHD“ (ohne Angabe: abgeleitet
  aus bisherigen Buchungen). Packungen mit verschiedenem MHD lassen sich abteilen.
- Der Entwurf bleibt auf dem Gerät erhalten, auch wenn der Dialog geschlossen wird. Heimserver 1.5.0.

## 2.6.3

- Dunkle App-Symbole für Desktop-App, iPhone/iPad und Browser (helle Schrift auf dunkelgrünem Grund).
- Startbildschirm der Handy-App dunkel statt hell; im Dunkelmodus zeigt die Kopfzeile das helle Logo.

## 2.6.2

- Reiter „Kaufen“: Die Kaufliste steht oben (mit „Kaufliste erstellen / aktualisieren“). Darunter der
  Nachkaufbedarf als auf- und zuklappbarer Bereich (Zustand bleibt je Gerät gespeichert); Artikel, die ihren
  Mindestbestand erreicht haben, sind markiert.

## 2.6.1

- Kopfzeile: neue Kachel „Bestand gesamt“ – Summe aller eingelagerten Mengen und Zahl der Artikel mit Bestand;
  die Aufteilung je Einheit erscheint, wenn man mit der Maus darüberfährt.
- Kachel „Niedrige Bestände“ antippen öffnet direkt den Reiter „Kaufen“.

## 2.6.0

- Verbrauchsanalyse (Historie & Analyse → Analyse → „Verbrauch je Woche/Monat“): Entnahmen je Woche oder Monat
  (letzte 8/12/26 Wochen bzw. 3/6/12 Monate, nach Kategorie filterbar), Rangliste der meistverbrauchten Artikel
  mit Menge, Ø-Verbrauch und Trend; Antippen zeigt den Verlauf eines Artikels.
- Vorschlag für den Mindestbestand = Ø-Verbrauch für eine wählbare Reichweite (1–8 Wochen), aufgerundet; einzeln
  oder gesammelt übernehmen (anheben/senken). Liegt der Zielbestand darunter, wird er mit angehoben.
  Vorschläge erst ab 3 Entnahmen über mindestens 2 Wochen. Stornierte Entnahmen, Umlagerungen und
  Inventurkorrekturen zählen nicht als Verbrauch.
- Artikel mit Mindestbestand, aber ohne Entnahme im Zeitraum werden gesondert gelistet (nicht automatisch gesenkt).

## 2.5.0 „Schneller“

- Barcode mit der Kamera scannen (Bestand und Inventur). Erkennung läuft offline auf dem Gerät, ohne Anbieter.
  Unbekannte Barcodes werden einmal „angelernt“ (Artikel auswählen) – ab dann öffnet der Scan direkt
  Einlagern/Entnehmen.
- Lagerplatz-Etiketten (Stammdaten → Lagerplätze → Etiketten) zum Ausdrucken; ein Scan wählt den Lagerplatz
  (Bestand: Filter, Inventur: zu zählender Platz).
- „Zuletzt gebucht“: die fünf zuletzt gebuchten Artikel oben im Bestand mit Einlagern/Entnehmen.
- Zahl der bald ablaufenden Chargen am App-Symbol (iPhone/iPad ab iOS 16.4, im Reiter MHD einschalten).
- Strengere automatische Code-Prüfung (`npm run check`).

## 2.4.0 „Gemeinsam“

- Gemeinsame Kaufliste: wird über den Heimserver mit allen Geräten abgeglichen; Abhaken im Laden ist nach dem nächsten
  Abgleich überall sichtbar (auch im Lesemodus bedienbar). Die bisherige Liste des Geräts wird übernommen.
- Fehlbuchung stornieren (Historie): erzeugt eine Gegenbuchung mit Verweis; die ursprüngliche Buchung bleibt sichtbar
  und wird als „storniert“ markiert. Umlagerungen werden als Ganzes zurückgebucht.
- Heimserver 1.4.0 prüft jeden eingehenden Datensatz (gleiche Regeln wie beim Laden einer Sicherung) und weist
  fehlerhafte ab.
- „Nicht übernommene Änderungen“ unter Synchronisieren: welcher Eintrag, warum, was jetzt gilt.
- `./einrichten.sh --info` zeigt alle Geräte mit letztem Abgleich.
- Browser-Test im Projekt (`npm run test:e2e`).

## 2.3.0 „Stabil“

- Inventur: neue Zeile „Neue Charge mit MHD“ – gefundene Ware mit noch nicht geführtem MHD direkt richtig erfassen.
- „Niedrige Bestände“ zählt nur Artikel mit einem Mindestbestand über 0.
- Kaufliste: Mengenfeld versteht Komma (z. B. „1,5“).
- Fehlerseite statt weißer Seite bei unerwarteten Programmfehlern (mit „Neu laden“ und „Sicherung speichern“).
- Neue Versionen werden nicht mehr still geladen: Hinweis „Neue Version verfügbar – Jetzt aktualisieren“.
- Heimserver 1.3.0: Selbstheilung bei beschädigter `lager.json`; Geräte senden danach automatisch alles Fehlende.
- Stammdaten zeigen „Zuletzt geändert am … von …“ für Artikel und Lagerplätze.
- Gestaltungsdatei aufgeräumt (Aussehen unverändert, geprüft in 72 Ansichten); Altlasten im Code entfernt.
- `neue-version.sh`: eine neue Version mit einem Befehl installieren.

## 2.2.3

- Inventur korrigiert jetzt auch rechnerisch negative Bestände (z. B. nach gleichzeitigen Entnahmen auf zwei Geräten); vorher war der Artikel an diesem Lagerplatz blockiert. Der Bestand zeigt in diesem Fall einen Hinweis.
- Mengenfelder akzeptieren Komma und Punkt zuverlässig (auch auf iPhone/iPad); Mindest-/Zielbestand „0,5“ wurde vorher zu 0.
- Mengen werden überall mit deutschem Dezimalkomma angezeigt.
- Heimserver 1.2.1: Dateiauslieferung strikt auf den App-Ordner begrenzt; Tagessicherung nach lokalem Datum.

## 2.2.2

- Sicherung vereinfacht: nur noch „Sicherung speichern“ und „Sicherung laden“ (Bereich Synchronisieren).
- „Sicherung laden“ spielt standardmäßig ein (ergänzt Fehlendes, nichts geht verloren); „Gerät ersetzen“ als bewusste Ausnahme.
- Versionsnummern/Veröffentlichung der JSON-Dateien entfallen; Statusleiste zeigt „Letzter Abgleich“.
- Doppelter Sicherungsknopf im Bestand entfernt.

## 2.2.1

- Schreibmodus vereinfacht: nur noch Bearbeitungssperre je Gerät, ohne Übergabe-Regeln, Warnhinweis und Rückfrage.
- Heimserver 1.2.0: nur Heimnetz, nur eigene App, Sperre bei Rateversuchen, neuer Sync-Schlüssel per `--neuer-schluessel`.

## 2.2.0

- Heimserver für das eigene WLAN: App auf iPhone/iPad ohne Netlify, keine Daten bei Anbietern.
- WLAN-Synchronisation für mehrere Geräte und Personen: Buchungen werden zusammengeführt statt Dateien ersetzt.
- Desktop-App synchronisiert mit dem Heimserver auf demselben PC (auf Wunsch automatisch).
- JSON-Austausch bleibt als Notlösung erhalten.

## 2.1.0

- Quellcode in übersichtliche Bereiche aufgeteilt (Funktion und Aussehen unverändert).
- Schreibmodus bleibt nach dem Schließen der App erhalten.
- Automatische Kategorie verwendet nur vorhandene Kategorien; neue Auswahl „Ohne Kategorie“.
- Analyse zeigt Mengen je Einheit statt alles als „Stück“.
- Historie zeigt „Wareneingang“, „Entnahme“ usw. statt interner Bezeichnungen.
- Kaufen: Hinweis „nichts zu kaufen“ passt jetzt zur angezeigten Liste.
- Begründung, warum ein Lagerplatz nicht gelöscht werden kann, wird angezeigt.
- Die App bittet den Browser, die Lagerdaten dauerhaft zu speichern.
