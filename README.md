# Signet

Selbstgebautes Macropad (Stream-Deck-artig) mit ESP32-S3 SuperMini, 11 Tasten, EC11-Drehregler und 8er-WS2812B-Statusleiste, angeschlossen per USB-C.
**Signet Studio** ist die zugehörige Konfigurations-Software (Desktop-App mit Tauri, bisher nur für Windows).

> **English summary:** Signet is a DIY macro pad with an ESP32-S3, 11 keys, a rotary encoder and an 8-LED status bar, connected via USB-C. Signet Studio is the Windows app that configures its keys and profiles, launches programs and updates the firmware. Documentation, app and installer are in German for now; more languages are planned.

Stand: **Version 0.4.1**. Firmware und Studio sprechen Protokoll 4; die passende Firmware ist in Studio eingebaut.

## Ordner

```
signet/
├── hardware/            Gehäuse (OpenSCAD) und STLs
│   └── stl/
├── firmware/
│   ├── signet/          Firmware für das Pad
│   └── tools/           Hilfssketche (pinfinder, hwtest)
└── studio/              Signet Studio (Tauri)
    ├── src/             Oberfläche (HTML, CSS, JavaScript)
    └── src-tauri/       Rust-Kern (serielle Verbindung zum Pad, Dateien, Windows-Funktionen)
        └── firmware/    signet.bin: Firmware, die in Studio eingebaut wird
```

Firmware und Studio teilen Protokoll und Konfigurationsformat und werden gemeinsam versioniert.

## Hardware

### Bauteile

| Bauteil | Details |
|---|---|
| Controller | ESP32-S3 SuperMini (ESP32-S3FH4R2: 4 MB Flash, 2 MB PSRAM) |
| Tasten | 11 × Gateron G Pro 2.0, direkt verdrahtet (keine Matrix) |
| Drehregler | EC11 mit Taster, 20 Rastungen |
| Status-LEDs | WS2812B-Platine mit 8 LEDs |

### Layout und Pinbelegung

```
( EC11 ) [ T1 ] [ T2 ]
[ T3 ]   [ T4 ] [ T5 ]
[ T6 ]   [ T7 ] [ T8 ]
[ T9 ]   [ T10] [ T11]
     ═══ LED-Leiste ═══
```

Verdrahtung des ersten Pads (GPIO je Taste). Die Firmware kennt sie nicht: Welche Taste an welchem Pin hängt, lernt das Pad über den Assistenten in Studio. Erlaubt sind für Tasten und EC11 die GPIO 1–13 und 44.

| T1 | T2 | T3 | T4 | T5 | T6 | T7 | T8 | T9 | T10 | T11 |
|---|---|---|---|---|---|---|---|---|---|---|
| 10 | 3 | 4 | 9 | 13 | 2 | 8 | 12 | 1 | 44 | 11 |

| Funktion | GPIO |
|---|---|
| EC11 A / B / Taster | 7 / 6 / 5 |
| LED-Daten (DIN) | 43 (TX) |

Alle Eingänge mit internem Pull-up, aktiv low, Gegenseite auf GND.

### Gehäuse

`hardware/macropad.scad` enthält alle Teile. Die Variable `teil` wählt aus, was angezeigt wird. Für den STL-Export gibt es pro Teil eine eigene Datei (`macropad_ring.scad`, `macropad_wanne.scad`, `macropad_platte.scad`, `macropad_niederhalter.scad`, `macropad_diffusor.scad`).

## Firmware

### Arduino IDE einrichten

1. Im Boardverwalter **„esp32 by Espressif Systems“** installieren, Version 3.x (getestet mit 3.3.12).
2. Board **„ESP32S3 Dev Module“** wählen und unter *Werkzeuge* einstellen:

| Einstellung | Wert |
|---|---|
| USB CDC On Boot | Enabled |
| USB Mode | USB-OTG (TinyUSB) |
| Upload Mode | USB-OTG CDC (TinyUSB) |
| Flash Size | 4MB (32Mb) |
| Partition Scheme | Default 4MB with spiffs (1.2MB APP/1.5MB SPIFFS) |
| PSRAM | QSPI PSRAM |

3. Bibliotheken (Bibliotheksverwalter):
   - **Adafruit NeoPixel** (Firmware und `hwtest`)
   - **ESP32Encoder** von Kevin Harrington (Firmware)
   - **ArduinoJson** von Benoit Blanchon, Version 7 (Firmware)

Den USB-Namen („Signet“ von „xpate64“) setzt `firmware/signet/build_opt.h`, eine Datei mit Optionen für den Compiler. Sie wirkt auf den ESP32-Core, den die IDE aber zwischenspeichert: Nach einer Änderung daran die IDE schließen und die Ordner `cores` und `sketches` unter `%LOCALAPPDATA%\arduino` löschen (nicht `Arduino15`). Die IDE legt sie beim nächsten Kompilieren neu an.

### Erstes Flashen

Nur beim ersten Mal und bei Firmware vor 0.4.0 nötig, danach aktualisiert Signet Studio die Firmware (siehe unten).

Sketch öffnen, Port wählen, hochladen. Den seriellen Monitor und Signet Studio vorher schließen, der Port kann nur von einem Programm gleichzeitig genutzt werden.
Wird das Board nicht erkannt: abziehen, mit gedrückter **BOOT**-Taste wieder einstecken und erneut hochladen (bei geschlossenem Gehäuse ist BOOT nicht erreichbar). Nach dem Flashen meldet es sich unter einem anderen COM-Port, das ist normal.

Ein neues Pad hat noch keine Tastenfunktion. Sobald es mit Studio verbunden ist, öffnet sich der Einrichtungsassistent und lernt die Tasten an.

Eine Belegung aus Version 0.1.0 (`/config.json`) übernimmt die Firmware beim ersten Start einmalig als Profil `Profile1`.

### Firmware aktualisieren

In Signet Studio unter Einstellungen › Updates › **Aktualisieren**. Der Knopf erscheint, wenn die eingebaute Firmware neuer ist als die auf dem Pad. Profile, Einstellungen und Tastenzuordnung bleiben erhalten.

Die neue Firmware landet in einem zweiten Programmbereich und gilt erst als bestätigt, wenn sie sich mit Studio verbunden hat. Klappt das nicht, startet nach dem Ab- und Anstecken wieder die alte. Diese Absicherung gilt nicht beim Hochladen über die Arduino IDE.

### Status-LEDs

Farben und Helligkeit sind in Signet Studio einstellbar (Statusleiste auf dem Pad-Bild anklicken). Standard:

| Anzeige | Bedeutung |
|---|---|
| weiß, kurz | Start |
| orange | nur Strom, kein PC (z. B. Ladegerät) |
| grün | vom PC erkannt, Tasten funktionieren |
| blau | Signet Studio verbunden |
| aus | PC im Ruhezustand |
| eine LED gold, 1 s | Profilwechsel: die Position zeigt das aktive Profil (LED 1 = vorne links) |
| Lauflicht weiß, dann rot, grün, blau | LED-Test aus der Diagnose |
| LED 1 blinkt 3× rot | PC-Aktion ausgelöst, aber Studio läuft nicht |
| LED 1 und 2 blinken 3× rot | PC-Aktion fehlgeschlagen (Grund in der Windows-Benachrichtigung) |

### Sketche

| Sketch | Zweck |
|---|---|
| `firmware/signet` | Firmware: bis zu 8 Profile (LittleFS), je Taste eine Aktion für kurzes und langes Drücken, Drehregler frei belegbar (links, rechts, kurz, lang), Aktionen Tastenkürzel, Text, Medientaste und Profilwechsel, PC-Aktionen als Meldung an Studio, Statusleiste mit einstellbaren Farben und Fehlercodes, gelernte Tastenzuordnung (`/pins.json`), Update aus Studio mit Rückfall, Protokoll 4 |
| `firmware/tools/pinfinder` | zeigt Pegeländerungen an GPIO 1–13 und 44, um die Verdrahtung zu ermitteln |
| `firmware/tools/hwtest` | Test von Tasten, EC11 und LED-Leiste |

## Protokoll (Pad ↔ Studio), Kurzfassung

Seriell über USB, ein JSON-Objekt pro Zeile (höchstens 16384 Zeichen). Antworten: `{"ok":true,…}` oder `{"ok":false,"error":"…"}`. Zeilen ohne `{` am Anfang sind Debug-Ausgaben der Firmware. Prüfungen und Fehlercodes stehen in `firmware/signet/signet.ino`, die Fehlertexte dazu in `studio/src/tauri.js` (`PAD_ERRORS`).

| Befehl | Zweck |
|---|---|
| `{"cmd":"info"}` | Firmware-/Protokollversion, Anzahl Tasten, Tastenzuordnung gelernt? |
| `{"cmd":"moin"}` | Lebenszeichen von Studio, jede Sekunde |
| `{"cmd":"get_settings"}` / `put_settings` | Pad-Einstellungen lesen / schreiben (Zeit für langes Drücken, Reihenfolge der Profile, Statusleiste) |
| `{"cmd":"get_profile","id":"…"}` / `put_profile` / `delete_profile` | ein Profil lesen / schreiben bzw. anlegen / löschen |
| `{"cmd":"run","action":{…}}` | Aktion testen (wird sofort ausgeführt) |
| `{"cmd":"debug","on":false}` | Debug-Ausgaben an/aus (bis zum nächsten Start) |
| `{"cmd":"led_test"}` | LED-Test (ca. 2 s) |
| `{"cmd":"error","code":2}` | Fehlercode 1–2 auf der LED-Leiste anzeigen |
| `{"cmd":"learn","on":true}` / `put_pins` | Lernmodus an/aus / gelernte Tastenzuordnung speichern (danach Neustart) |
| `{"cmd":"fw_begin","size":…}` / `fw_data` / `fw_end` | Firmware-Update: beginnen / ein Block / abschließen und neu starten |

Meldungen des Pads (nur solange Studio verbunden ist): `{"event":"down"|"up","key":…}` (Taste 1–11 oder `"enc"`), `{"event":"turn","dir":"left"|"right"}`, `{"event":"profile","active":"…"}`, `{"event":"pc","action":{…}}` (PC-Aktion ausgelöst, Studio führt sie aus), im Lernmodus `{"event":"pin","pin":10,"down":true}`.

Aktionen: `{"type":"none"}`, `{"type":"shortcut","mods":10,"code":22}`, `{"type":"text","codes":[[2,10],[0,21]]}` (höchstens 64 Tastendrücke), `{"type":"media","code":233}`, `{"type":"profile_next"}`; PC-Aktionen `{"type":"app","path":"…","args":"…"}`, `{"type":"web","url":"https://…"}`, `{"type":"system","op":"lock"}` (auch `logoff`, `sleep`, `restart`, `shutdown`, `custom` mit `"line":"…"`), Textfelder höchstens 255 Zeichen. `mods` = Modifier-Bitmaske, `code` = HID-Keycode.

## Signet Studio

### Installieren und aktualisieren

Die `setup.exe` der neuesten Version unter [Releases](https://github.com/xpate64/signet/releases) herunterladen und ausführen. Installiert wird für den angemeldeten Benutzer, ohne Adminrechte, nach `%LOCALAPPDATA%\Signet Studio\`. Eine neue Version wird genauso installiert. Fragt das Installationsprogramm nach der vorhandenen Version, **Nicht deinstallieren** wählen, sonst wird „Mit Windows starten“ dabei ausgeschaltet. Danach unter Einstellungen › Updates die Firmware des Pads aktualisieren.

Das Installationsprogramm ist nicht signiert, Windows kann deshalb beim Start warnen (SmartScreen).

Profile und Einstellungen bleiben beim Aktualisieren und Deinstallieren erhalten, außer man hakt „Lösche die Anwendungsdaten“ an.

### Einrichtungsassistent

Öffnet sich von selbst, solange er noch nie abgeschlossen wurde oder das Pad keine Tastenzuordnung hat. Erneut starten: Einstellungen › Studio.

1. **Pad verbinden**
2. **Tasten lernen:** Drehregler nach rechts und links drehen, drücken, dann T1–T11 nacheinander drücken. Übersprungene Stellen bleiben ohne Funktion. Hat das Pad schon eine Zuordnung, bleibt sie mit „Weiter“ erhalten.
3. **Grundeinstellungen:** Tastaturlayout am PC, Mit Windows starten
4. **Fertig**

„Später einrichten“ schließt ihn bis zum nächsten Start von Studio.

### Entwicklungsumgebung einrichten (Windows, einmalig)

1. **Microsoft C++ Build Tools** installieren, Option „Desktopentwicklung mit C++“.
2. **WebView2** ist unter Windows 10/11 bereits vorhanden.
3. **Rust** ab Version 1.101: `winget install --id Rustlang.Rustup`, danach neues Terminal öffnen. Eine ältere Version bringt `rustup update` auf den neuesten Stand.
4. **Tauri-Kommandozeile:** `cargo install tauri-cli --version "^2" --locked`
5. **cargo-about** (schreibt die Lizenzhinweise der Rust-Pakete, nur für neue Versionen nötig): `cargo install --locked --features cli cargo-about`

Node.js wird nicht benötigt: Die Oberfläche ist reines HTML/JavaScript ohne Framework.

### Starten und bauen

```
cd studio
cargo tauri dev      # Entwicklungsstart (der erste Start dauert einige Minuten)
cargo tauri build    # Installationsprogramm bauen (nur die studio.exe: cargo tauri build --no-bundle)
```

Es läuft immer nur ein Studio: Ein installiertes vor `cargo tauri dev` beenden.

Das X am Fenster schließt Studio nur in den Infobereich. Beenden über das Symbol dort oder unter Einstellungen › Studio, bei `cargo tauri dev` auch mit Strg+C im Terminal.
„Mit Windows starten“ trägt den Pfad der gerade laufenden `studio.exe` ein, deshalb nur in einer gebauten Version einschalten.

### Neue Version herausgeben

1. Version an drei Stellen gleich setzen: `firmware/signet/signet.ino` (`FW_MARK`), `studio/src-tauri/Cargo.toml` und `studio/src-tauri/tauri.conf.json`.
2. Arduino IDE schließen und den zwischengespeicherten Core löschen (siehe „Arduino IDE einrichten“), sonst kann einer ohne die Optionen aus `build_opt.h` in der Firmware landen, etwa nach dem Kompilieren eines Hilfssketches. Dann in der IDE mit *Sketch › Kompilierte Binärdatei exportieren* bauen, in Studio übernehmen (nicht die Datei mit `merged` im Namen) und prüfen:
   ```
   copy firmware\signet\build\esp32.esp32.esp32s3\signet.ino.bin studio\src-tauri\firmware\signet.bin
   findstr /m /c:"Users" studio\src-tauri\firmware\signet.bin
   ```
   `findstr` darf nichts ausgeben, sonst steckt der Pfad mit dem Benutzernamen in der Datei.
3. Lizenzhinweise erneuern, wenn sich Rust-Pakete geändert haben (`Cargo.lock`). In `studio\src-tauri`:
   ```
   cargo about generate -o THIRD_PARTY_LICENSES.html about.hbs
   ```
   Kommt eine Bibliothek der Firmware dazu oder fällt eine weg, vorher den Abschnitt „Firmware“ in `about.hbs` anpassen.
4. In `studio` mit `cargo tauri build` bauen und prüfen:
   ```
   findstr /m /c:"Users" src-tauri\target\release\studio.exe
   ```
   Auch hier darf `findstr` nichts ausgeben. Ergebnis: `studio\src-tauri\target\release\bundle\nsis\Signet Studio_<Version>_x64-setup.exe`
5. Installieren, Pad über Studio aktualisieren, kurz prüfen.
6. Committen (auch `signet.bin` und `Cargo.lock`), Tag `v<Version>` setzen und auf GitHub ein Release mit der `setup.exe` anlegen.

### Dateien auf dem PC

Im Ordner `%APPDATA%\de.xpate64.signetstudio\`:

| Datei | Inhalt |
|---|---|
| `profiles.json` | Profile und Pad-Einstellungen in Studio (wird bei jeder Änderung gespeichert) |
| `synced.json` | Stand beim letzten Abgleich mit dem Pad |
| `studio.json` | Studio-Einstellungen (automatisch übertragen, Tastaturlayout, Merker für den Hinweis beim ersten Schließen und den abgeschlossenen Assistenten) |

Ist eine Datei unlesbar, benennt Studio sie in `<name>.defekt.json` um und startet ohne sie. Backups speichert Studio dort, wo man sie im Dialog ablegt (Vorschlag: „Dokumente“).

In der Registry (nur für den angemeldeten Benutzer): die Kennung für Benachrichtigungen unter `HKCU\Software\Classes\AppUserModelId\de.xpate64.signetstudio` und, wenn eingeschaltet, „Mit Windows starten“ unter `HKCU\Software\Microsoft\Windows\CurrentVersion\Run`.

### Aufbau der Oberfläche

Reines HTML/JavaScript mit ES-Modulen, ohne Framework und ohne Build-Schritt.

| Datei | Aufgabe |
|---|---|
| `src/index.html`, `src/styles.css` | Grundgerüst (Kopfleiste, drei Spalten, Overlays, Abgleich-Dialog, Assistent) und Aussehen; alle Farben als CSS-Variablen, hell/dunkel folgt Windows |
| `src/main.js` | Start: verbindet die Module; Abläufe mit dem Pad und den Dateien (Laden, Übertragen, Abgleich, Speichern, automatisch übertragen, Aktion testen, Drag & Drop, Icons, Diagnose, Backup, Infobereich, Firmware-Update, Tastenlernen) |
| `src/tauri.js` | einzige Stelle mit Aufrufen an den Rust-Kern und mit den Pad-Befehlen |
| `src/state.js` | zentraler Zustand; nur hier wird er geändert, die Bereiche zeichnen sich daraus neu (auch Rückgängig/Wiederholen) |
| `src/keymap.js` | HID-Codes ↔ lesbar, Zeichentabellen US-International, US und Deutsch (QWERTZ) |
| `src/catalog.js` | Inhalt des Aktions-Katalogs |
| `src/winkeys.js` | Tastenkürzel, die Windows selbst benutzt (Hinweise in der Diagnose) |
| `src/ui/header.js` | Kopfleiste: Rückgängig/Wiederholen, Speicher- und Übertragungsstand, Overlay-Knöpfe, Statusleuchte |
| `src/ui/profiles.js` | Profilliste: wählen, neu, umbenennen, duplizieren, löschen, zurücksetzen, verschieben |
| `src/ui/pad.js` | Pad als maßstäbliche Draufsicht mit Live-Anzeige und App-Icons |
| `src/ui/binding.js` | Editor für Tasten (kurz/lang, Anzeigename) und Drehregler, „Aktion testen“ |
| `src/ui/catalog.js` | „Aus Katalog“: Liste mit Gruppen und Suche statt des Editors |
| `src/ui/leds.js` | Editor der Statusleiste (Helligkeit, Farben) |
| `src/ui/overlay.js`, `src/ui/settings.js`, `src/ui/diag.js` | Overlays: Einstellungen (Pad, Updates, Studio, Daten) und Diagnose |
| `src/ui/sync.js` | Abgleich-Dialog Pad ↔ PC |
| `src/ui/setup.js` | Einrichtungsassistent mit Tastenlernen |

### Funktionen

- verbindet sich automatisch mit dem Pad und hält die Verbindung (`moin` jede Sekunde), erkennt Abziehen und Wiederanstecken
- Einrichtungsassistent beim ersten Start: Pad verbinden, Tasten anlernen, Grundeinstellungen
- Firmware-Update aus Studio mit Rückfall auf die alte Firmware; Pads mit älterem Protokoll (ab 4) verbindet Studio nur dafür
- bis zu 8 Profile; ein Klick wählt ein Profil zum Bearbeiten, der blaue Punkt zeigt das am Pad aktive
- Tasten: Anzeigename, je eine Aktion für kurzes und langes Drücken; Drehregler: links, rechts, kurz, lang drücken; Aktionen Tastenkürzel, Text, Medientaste, Profilwechsel, App, Website, Systemkommando
- PC-Aktionen (App, Website, Systemkommando) führt Studio aus, auch bei geschlossenem Fenster; bei Fehlern blinkt die LED-Leiste und eine Windows-Benachrichtigung nennt den Grund
- Aktions-Katalog mit vordefinierten Aktionen; Dateien, Ordner und Verknüpfungen lassen sich aus dem Explorer auf eine Taste ziehen; Apps mit Icon auf dem Pad-Bild
- „Aktion testen“: führt die Eingabe nach 3 s Countdown aus (abmelden, Energiesparen, neu starten und herunterfahren sind gesperrt)
- läuft im Infobereich weiter, wenn das Fenster geschlossen wird; nur eine Instanz; auf Wunsch Start mit Windows
- Statusleiste: Helligkeit und Farben, gehen sofort aufs Pad; Zeit für langes Drücken in den Einstellungen
- jede Änderung wird sofort auf dem PC gespeichert, Bearbeiten geht auch ohne Pad; aufs Pad per **Übertragen** oder automatisch (Schalter in den Einstellungen)
- beim Verbinden Abgleich Pad ↔ PC per Dialog, Wahl pro Profil
- Rückgängig/Wiederholen (Strg+Z / Strg+Y) für alle Konfigurationsänderungen der Sitzung
- Tastaturlayout am PC wählbar (installierte Windows-Layouts; unterstützt US-International, US, Deutsch)
- Diagnose: Eingänge live mit Ereignisprotokoll, Angaben zur Verbindung, Debug-Ausgaben der Firmware, LED-Test, Hinweise auf doppelte Belegungen und Windows-Kürzel
- Backup erstellen und wiederherstellen, alles zurücksetzen
- hell/dunkel folgt Windows

## Lizenz

- **Firmware und Studio:** [MIT](LICENSE)
- **Gehäuse** (Ordner `hardware/`): [CC BY-NC-SA 4.0](hardware/LICENSE.md) – nachdrucken und ändern erlaubt, verkaufen nicht
- **Fremde Bibliotheken** in Firmware und Studio: [THIRD_PARTY_LICENSES.html](studio/src-tauri/THIRD_PARTY_LICENSES.html), liegt auch im Installationsordner
