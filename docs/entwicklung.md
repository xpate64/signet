# Entwicklung

Für alle, die Firmware oder Studio ändern oder selbst bauen wollen.

```
signet/
├── docs/                Anleitungen
├── hardware/            Gehäuse (OpenSCAD) und STLs
├── firmware/
│   ├── signet/          Firmware für das Pad (Arduino)
│   └── tools/           Hilfssketche für den Hardware-Test
└── studio/              Signet Studio (Tauri 2)
    ├── src/             Oberfläche: HTML, CSS, JavaScript ohne Framework und ohne Node.js
    └── src-tauri/       Kern in Rust: Verbindung zum Pad, Dateien, Windows-Funktionen
        └── firmware/    signet.bin, die in Studio eingebaute Firmware
```

Firmware und Studio teilen Protokoll und Konfigurationsformat und werden gemeinsam versioniert. Was eine Datei macht, steht jeweils an ihrem Anfang.

## Firmware

### Arduino IDE einrichten

1. Im Boardverwalter **esp32 by Espressif Systems** installieren, Version 3.x (getestet mit 3.3.12).
2. Board **ESP32S3 Dev Module** wählen und unter *Werkzeuge* einstellen:

   | Einstellung | Wert |
   |---|---|
   | USB CDC On Boot | Enabled |
   | USB Mode | USB-OTG (TinyUSB) |
   | Upload Mode | USB-OTG CDC (TinyUSB) |
   | Flash Size | 4MB (32Mb) |
   | Partition Scheme | Default 4MB with spiffs (1.2MB APP/1.5MB SPIFFS) |
   | PSRAM | QSPI PSRAM |

3. Im Bibliotheksverwalter installieren: **Adafruit NeoPixel**, **ESP32Encoder** (Kevin Harrington), **ArduinoJson** (Benoit Blanchon, Version 7).

`firmware/signet/build_opt.h` enthält Optionen für den Compiler, zum Beispiel den USB-Namen. Sie wirken auch auf den ESP32-Core, den die IDE zwischenspeichert.
**Core-Zwischenspeicher löschen:** nach einer Änderung an `build_opt.h` die IDE schließen und unter `%LOCALAPPDATA%\arduino` die Ordner `cores` und `sketches` löschen (nicht `Arduino15`).

### Hochladen

- Direkt aus der IDE. Studio und den seriellen Monitor vorher schließen, den Anschluss kann nur ein Programm nutzen.
- Wird das Board nicht erkannt: mit gedrückter BOOT-Taste anstecken. Bei geschlossenem Gehäuse ist sie nicht erreichbar.
- Der Rückfall auf die alte Firmware greift nur bei Updates über Studio, nicht beim Hochladen aus der IDE.

### Hilfssketche

| Sketch | Zweck |
|---|---|
| `firmware/tools/pinfinder` | zeigt, welcher Pin beim Drücken einer Taste reagiert |
| `firmware/tools/hwtest` | testet Tasten, EC11 und LED-Leiste mit der Verdrahtung des ersten Pads |

## Studio

### Einrichten (Windows)

1. **Microsoft C++ Build Tools** mit der Option „Desktopentwicklung mit C++“ installieren.
2. **Rust** ab 1.101: `winget install --id Rustlang.Rustup`, vorhandene Installation mit `rustup update` aktualisieren.
3. **Tauri-Kommandozeile:** `cargo install tauri-cli --version "^2" --locked`

### Starten und bauen

```
cd studio
cargo tauri dev      # Entwicklungsstart
cargo tauri build    # Installationsprogramm bauen
```

Es läuft immer nur ein Studio, ein installiertes also vorher beenden (Symbol im Infobereich).

## Neue Version herausgeben

1. **Version** an drei Stellen gleich setzen: `FW_MARK` in `firmware/signet/signet.ino`, `studio/src-tauri/Cargo.toml` und `studio/src-tauri/tauri.conf.json`.
2. **Firmware bauen:** Core-Zwischenspeicher löschen (siehe oben), dann in der IDE *Sketch › Kompilierte Binärdatei exportieren*. Im Hauptordner übernehmen und prüfen:
   ```
   copy firmware\signet\build\esp32.esp32.esp32s3\signet.ino.bin studio\src-tauri\firmware\signet.bin
   findstr /m /c:"Users" studio\src-tauri\firmware\signet.bin
   ```
   `findstr` darf nichts ausgeben, sonst steckt ein lokaler Pfad mit dem Benutzernamen in der Datei.
3. **Lizenzhinweise** erneuern, wenn sich Rust-Pakete geändert haben. In `studio\src-tauri`:
   ```
   cargo install --locked --features cli cargo-about      # einmalig
   cargo about generate -o THIRD_PARTY_LICENSES.html about.hbs
   ```
   Bibliotheken der Firmware stehen von Hand in `about.hbs`.
4. **Studio bauen** und prüfen. In `studio`:
   ```
   cargo tauri build
   findstr /m /c:"Users" src-tauri\target\release\studio.exe
   ```
   Auch hier darf nichts ausgegeben werden. Die `setup.exe` liegt danach in `src-tauri\target\release\bundle\nsis`.
5. **Testen:** installieren und das Pad über Studio aktualisieren.
6. **Veröffentlichen:** committen (auch `signet.bin` und `Cargo.lock`), Tag `v<Version>` setzen und auf GitHub ein Release mit drei Dateien anlegen:
   - die `setup.exe`
   - `signet.ino.merged.bin` aus dem Export-Ordner, umbenannt in `signet-<Version>-erstinstallation.bin` (für neue Pads)
   - `studio\src-tauri\THIRD_PARTY_LICENSES.html`, die Lizenzhinweise müssen auch der einzelnen Firmware-Datei beiliegen

## Protokoll

Seriell über USB, ein JSON-Objekt pro Zeile (höchstens 16384 Zeichen). Antworten: `{"ok":true,…}` oder `{"ok":false,"error":"…"}`. Zeilen ohne `{` am Anfang sind Debug-Ausgaben. Prüfungen und Fehlercodes stehen in `signet.ino`, die Fehlertexte in `studio/src/tauri.js`.

| Befehl | Zweck |
|---|---|
| `info` | Firmware- und Protokollversion, Anzahl Tasten, Zuordnung gelernt? |
| `moin` | Lebenszeichen von Studio, jede Sekunde |
| `get_settings`, `put_settings` | Einstellungen lesen, schreiben |
| `get_profile`, `put_profile`, `delete_profile` | Profil lesen, schreiben, löschen |
| `run` | Aktion sofort ausführen |
| `debug`, `led_test`, `error` | Debug-Ausgaben, LED-Test, Fehlercode anzeigen |
| `learn`, `put_pins` | Lernmodus, Tastenzuordnung speichern |
| `fw_begin`, `fw_data`, `fw_end` | Firmware-Update |

Beispiel: `{"cmd":"run","action":{"type":"media","code":233}}`

Solange Studio verbunden ist, meldet das Pad Ereignisse: `down`, `up`, `turn`, `profile`, `pc` und im Lernmodus `pin`. Beispiel: `{"event":"down","key":3}`

| Aktion | Felder |
|---|---|
| `none`, `profile_next` | keine |
| `shortcut` | `mods` (Bitmaske), `code` (HID-Keycode) |
| `text` | `codes`: höchstens 64 Tastendrücke als `[mods, code]` |
| `media` | `code` (HID Consumer Control) |
| `app` | `path`, `args` |
| `web` | `url` |
| `system` | `op`: `lock`, `logoff`, `sleep`, `restart`, `shutdown` oder `custom` mit `line` |

`app`, `web` und `system` führt Studio aus, das Pad schickt sie als Ereignis `pc`.
