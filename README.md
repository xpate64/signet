# Signet

Selbstgebautes Macropad mit 11 Tasten, Drehregler und LED-Statusleiste, angeschlossen per USB-C. Dazu gehört **Signet Studio**, die Windows-App zum Einrichten.

<p align="center">
  <img src="docs/bilder/pad.jpg" alt="Macropad Signet mit leuchtender Statusleiste, noch ohne Keycaps" height="300">
  <img src="docs/bilder/studio.png" alt="Signet Studio: links die Profile, in der Mitte das Pad mit seiner Belegung, rechts der Bereich zum Bearbeiten" height="300">
</p>

> **English summary:** Signet is a DIY macro pad with 11 keys, a rotary encoder and an LED status bar, based on an ESP32-S3 and connected via USB-C. Signet Studio is the Windows app that configures it. Documentation and app are in German for now; more languages are planned.

## Funktionen

- **Profile:** bis zu 8, gespeichert auf dem Pad und dort per Taste umschaltbar
- **Belegung:** je Taste eine Aktion für kurzes und langes Drücken, der Drehregler für links, rechts, kurz und lang drücken
- **Aktionen:** Tastenkürzel, Text, Medientasten, Programme starten, Websites öffnen, Systemkommandos
- **Einfach belegen:** aus dem Aktions-Katalog wählen oder Programme und Verknüpfungen auf eine Taste ziehen
- **Statusleiste:** Farben und Helligkeit einstellbar
- **Backup**, Rückgängig und eine Diagnose mit Live-Anzeige der Tasten
- **Firmware-Update** direkt aus Studio, bei Problemen startet wieder die alte Version

Tastenkürzel, Text und Medientasten funktionieren auch ohne Studio. Programme, Websites und Systemkommandos führt Studio aus, dafür läuft es im Infobereich von Windows weiter.

## Installation

1. Die `setup.exe` der neuesten Version unter [Releases](https://github.com/xpate64/signet/releases) herunterladen und starten. Sie ist nicht signiert, Windows kann deshalb warnen: *Weitere Informationen › Trotzdem ausführen*.
2. Pad anstecken. Beim ersten Start führt ein Assistent durch die Einrichtung.
3. Tasten belegen und mit **Übertragen** aufs Pad schicken.

**Aktualisieren:** Studio meldet neue Versionen von selbst. Dafür fragt es beim Start und einmal am Tag bei GitHub nach, abschalten lässt sich das unter *Einstellungen › Updates*. Die neue `setup.exe` genauso installieren und auf Nachfrage *Nicht deinstallieren* wählen. Danach unter *Einstellungen › Updates* die Firmware des Pads aktualisieren. Profile und Einstellungen bleiben erhalten.

## Status-LEDs

| Anzeige (Standardfarben) | Bedeutung |
|---|---|
| blau | mit Studio verbunden |
| grün | vom PC erkannt, nicht mit Studio verbunden |
| orange | nur Strom, kein PC |
| aus | PC im Ruhezustand |
| eine LED gold | Profil gewechselt, die Position zeigt welches |
| LED 1 blinkt rot | Aktion braucht Studio, es läuft aber nicht |
| LED 1 und 2 blinken rot | Aktion fehlgeschlagen, der Grund steht in der Windows-Benachrichtigung |

## Mehr

- [Signet nachbauen](docs/nachbau.md): Bauteile, Gehäuse, Verdrahtung, erste Firmware
- [Entwicklung](docs/entwicklung.md): Firmware und Studio selbst bauen, Protokoll

## Lizenz

- Firmware und Studio: [MIT](LICENSE)
- Gehäuse (`hardware/`): [CC BY-NC-SA 4.0](hardware/LICENSE.md), also nachdrucken und ändern erlaubt, verkaufen nicht
- [Hinweise zu fremden Bibliotheken](studio/src-tauri/THIRD_PARTY_LICENSES.html)
