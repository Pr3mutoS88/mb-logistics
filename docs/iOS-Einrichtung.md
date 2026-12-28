# MB Logistics auf iPhone und iPad einrichten

MB Logistics gibt es nicht im App Store. Die App kommt über Safari auf den Home-Bildschirm und läuft danach auch offline.
Es gibt zwei Wege:

- **Ohne PC:** eigenes Lager auf dem Gerät, in einer Minute eingerichtet
- **Mit Heimserver:** ein gemeinsames Lager für PC, iPhone und iPad

# Ohne PC

1. In **Safari** <https://pr3mutos88.github.io/mb-logistics/app/> öffnen.
2. **Teilen → Zum Home-Bildschirm → Hinzufügen**. Den Schalter **Als Web-App öffnen** eingeschaltet lassen.
3. MB Logistics über das neue Symbol starten und erst dort Artikel anlegen. Eingaben im Browser kommen nicht mit.

**Zwei Dinge sind wichtig, denn das Lager liegt nur auf diesem Gerät:**

- **Regelmäßig sichern:** Speichere unter **Sicherung → Sicherung speichern** eine Datei. Damit holst du das Lager auf einem neuen
  Gerät zurück.
- **Die App nicht löschen:** Sonst ist auch ihr Lager weg. Für Updates ist das nie nötig: App mit Internet öffnen und **Jetzt
  aktualisieren** antippen.

**Zwei Geräte ohne Heimserver abgleichen (ab 2.13.0):** Beide Geräte ins selbe WLAN bringen und die App öffnen. Unter
**Sicherung** auf dem einen Gerät **Code anzeigen**, auf dem anderen **Code scannen** wählen. Das zweite zeigt dann ebenfalls einen
Code, den das erste scannt. Solange beide Apps offen sind, gehen neue Änderungen sofort mit. Für jeden weiteren Abgleich neu
scannen. Finden sich die Geräte nicht: VPN ausschalten, kein Gäste-WLAN benutzen und unter **Einstellungen → Datenschutz &
Sicherheit → Lokales Netzwerk** den Zugriff erlauben.

**Später mit dem Heimserver verbinden** (der Abgleich per QR-Code wird auf dem Gerät dann ausgeschaltet)**:** Heimserver ab Version 1.8.0 einrichten (Schritt 1 unten), Zertifikat laden und
vertrauen (Schritte 2 bis 4), dann in der App unter **Sicherung → Mit Heimserver verbinden** die Adresse
`https://<PC-Name>.local:8443` und den Sync-Schlüssel eintragen. Vorhandene Daten lassen sich zusammenführen.

# Mit Heimserver

Die App kommt direkt vom Heimserver auf deinem Linux-PC. Du richtest sie einmal pro Gerät ein.

**Du brauchst:** einen Linux-PC mit dem Heimserver, iPhone oder iPad im selben WLAN (kein Gastnetz) und Safari.

## 1. Heimserver auf dem PC installieren

Im Terminal, mit Desktop-App:

```bash
wget -qO /tmp/mb-setup.sh https://pr3mutos88.github.io/mb-logistics/apt/setup.sh && sudo bash /tmp/mb-setup.sh komplett
```

Nur der Heimserver: am Ende `heimserver` statt `komplett` schreiben. Zum Schluss zeigt das Terminal die **Einrichtungsadresse** und den **Sync-Schlüssel**. Beides lässt sich später wieder anzeigen:

```bash
mb-logistics-heimserver --info
```

## 2. Einrichtungsseite in Safari öffnen

Auf dem iPhone oder iPad in **Safari** `http://<PC-Name>.local:8080` öffnen, mit dem Namen deines PCs.

## 3. Zertifikat laden und installieren

1. **Zertifikat herunterladen** antippen und **Erlauben** wählen.
2. Die **Einstellungen** öffnen und oben **Profil geladen** antippen.
3. **Installieren**, Gerätecode eingeben und bestätigen.

Das Zertifikat sorgt für eine verschlüsselte Verbindung. Es gilt nur für deinen PC und dein Heimnetz. Wer sichergehen will,
vergleicht den SHA-256-Fingerabdruck in den Profildetails mit der Ausgabe von `mb-logistics-heimserver --info`.

## 4. Zertifikat vertrauen

**Einstellungen → Allgemein → Info → Zertifikatsvertrauenseinstellungen** öffnen und den Schalter bei
**MB Logistics Heimnetz** einschalten.

## 5. App auf den Home-Bildschirm legen

Zurück auf der Einrichtungsseite **MB Logistics öffnen** antippen. Dann in Safari **Teilen → Zum Home-Bildschirm →
Hinzufügen**. Gibt es den Schalter **Als Web-App öffnen**, lass ihn eingeschaltet.

## 6. Zum ersten Mal abgleichen

Die App vom Home-Bildschirm starten, **Synchronisieren** öffnen, den Sync-Schlüssel eingeben und **Jetzt synchronisieren**
antippen. Danach ist dein Lager auf dem Gerät. Beim ersten Scannen fragt iOS nach der Kamera-Erlaubnis.

## Wenn etwas nicht klappt

| Problem | Lösung |
|---|---|
| „Profil geladen“ fehlt | Unter **Allgemein → VPN und Geräteverwaltung** nachsehen. Ein nicht installiertes Profil verschwindet nach etwa acht Minuten, dann erneut herunterladen. |
| Adresse mit `.local` lädt nicht | PC an und angemeldet? Selbes WLAN? Sonst die IP-Adresse des PCs verwenden (`hostname -I`): `http://192.168.x.x:8080` |
| „Verbindung ist nicht privat“ | Schritt 4 fehlt: Schalter bei den Zertifikatsvertrauenseinstellungen einschalten. |
| „Sync-Schlüssel ist falsch“ | Schlüssel mit `mb-logistics-heimserver --info` anzeigen. Nach 10 Fehlversuchen ist das Gerät 15 Minuten gesperrt. |
| Neue Version erscheint nicht | Update auf dem PC in der Aktualisierungsverwaltung installieren, App im WLAN öffnen und **Jetzt aktualisieren** antippen. |
