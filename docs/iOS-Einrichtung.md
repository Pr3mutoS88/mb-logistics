# MB Logistics auf iPhone und iPad einrichten

MB Logistics gibt es nicht im App Store. Die App kommt direkt vom Heimserver auf deinem Linux-PC auf den Home-Bildschirm.
Du richtest sie einmal pro Gerät ein, danach läuft sie auch offline.

**Du brauchst:** einen Linux-PC mit dem Heimserver, iPhone oder iPad im selben WLAN (kein Gastnetz) und Safari.

## 1. Heimserver auf dem PC installieren

Lade das Komplettpaket (mit Desktop-App) oder nur den Heimserver und starte den Installer im Terminal:

```bash
bash ~/Downloads/MB-Logistics-Komplett.run
# oder
bash ~/Downloads/MB-Logistics-Heimserver.run
```

Am Ende zeigt der Installer die **Einrichtungsadresse** und den **Sync-Schlüssel**. Beides lässt sich später wieder anzeigen:

```bash
cd ~/Dokumente/MB-Logistics-Heimserver && ./einrichten.sh --info
```

## 2. Einrichtungsseite in Safari öffnen

Auf dem iPhone oder iPad in **Safari** `http://<PC-Name>.local:8080` öffnen, mit dem Namen deines PCs.

## 3. Zertifikat laden und installieren

1. **Zertifikat herunterladen** antippen und **Erlauben** wählen.
2. Die **Einstellungen** öffnen und oben **Profil geladen** antippen.
3. **Installieren**, Gerätecode eingeben und bestätigen.

Das Zertifikat sorgt für eine verschlüsselte Verbindung. Es gilt nur für deinen PC und dein Heimnetz. Wer sichergehen will,
vergleicht den SHA-256-Fingerabdruck in den Profildetails mit der Ausgabe von `./einrichten.sh --info`.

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
| „Sync-Schlüssel ist falsch“ | Schlüssel mit `./einrichten.sh --info` anzeigen. Nach 10 Fehlversuchen ist das Gerät 15 Minuten gesperrt. |
| Neue Version erscheint nicht | Installer auf dem PC ausführen, App im WLAN öffnen und **Jetzt aktualisieren** antippen. |
