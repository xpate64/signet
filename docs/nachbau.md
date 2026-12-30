# Signet nachbauen

## Bauteile

| Bauteil | Details |
|---|---|
| Controller | ESP32-S3 SuperMini (ESP32-S3FH4R2: 4 MB Flash, 2 MB PSRAM) |
| Tasten | 11 × Gateron G Pro 2.0 |
| Keycaps | 11 Stück für MX-Switches (nicht im Repo enthalten) |
| Drehregler | EC11 mit Taster, 20 Rastungen |
| Status-LEDs | WS2812B-Platine mit 8 LEDs, 57,5 × 10,5 mm |

## Gehäuse drucken

Die STL-Dateien liegen in [`hardware/stl`](../hardware/stl).

| Teil | Hinweis |
|---|---|
| `macropad_ring` | Rahmen, im Slicer umdrehen (Oberseite aufs Druckbett), mit Support für den Lichtschlitz |
| `macropad_wanne` | Unterteil, Boden aufs Druckbett, mit Support für Lichtschlitz und USB-Öffnung |
| `macropad_platte` | trägt die Tasten, flach drucken |
| `macropad_niederhalter` | hält den Controller, flach drucken |
| `macropad_diffusor` | Lichtleiste vorne, transparentes Material |

Erprobte Support-Einstellung in Bambu Studio: Baum (automatisch), nur vom Druckbett aus, Schwellenwinkel 45°. Der Support lässt sich leicht entfernen.

Zum Ändern: `hardware/macropad.scad` in OpenSCAD öffnen. Die Variable `teil` wählt das angezeigte Teil, für den Export gibt es je Teil eine eigene Datei.

## Firmware aufspielen

**Vor dem Zusammenbau erledigen:** Bei geschlossenem Gehäuse ist die BOOT-Taste des Controllers nicht mehr erreichbar. Nötig ist das nur einmal, spätere Versionen spielt Signet Studio auf.

> **Achtung:** Dieser Weg überschreibt den ganzen Speicher, auch Profile und Tastenzuordnung. Ein eingerichtetes Pad immer über Studio aktualisieren.

1. Unter [Releases](https://github.com/xpate64/signet/releases) die Datei `signet-<Version>-erstinstallation.bin` herunterladen.
2. Falls Signet Studio schon läuft: beenden (Symbol im Infobereich), es belegt sonst den Anschluss.
3. Controller anstecken und in Chrome oder Edge das [Web-Werkzeug von Espressif](https://espressif.github.io/esptool-js/) öffnen.
4. **Connect** klicken und den Anschluss des Controllers wählen. Fehlt er in der Liste: abziehen und mit gedrückter **BOOT**-Taste wieder anstecken.
5. **Flash Address** auf `0x0` ändern, die Datei auswählen und **Program** klicken. Alles andere bleibt, wie es ist.
6. Nach dem Ende der Übertragung den Controller ab- und wieder anstecken.

## Verdrahten

```
( EC11 ) [ T1 ] [ T2 ]
[ T3 ]   [ T4 ] [ T5 ]
[ T6 ]   [ T7 ] [ T8 ]
[ T9 ]   [ T10] [ T11]
     ═══ LED-Leiste ═══
```

Jede Taste hat einen eigenen Pin, es gibt keine Matrix und keine Dioden. Welche Taste an welchem Pin hängt, ist egal: Das lernt das Pad später über Studio. Erlaubt sind GPIO 1–13 und 44.

| Anschluss | Pin am Controller |
|---|---|
| Tasten T1–T11 | je ein GPIO |
| EC11: A, B und Taster | je ein GPIO |
| zweiter Kontakt aller Tasten, EC11 C und Taster | GND |
| LED-Platine DIN | GPIO 43 (TX), fest vorgegeben |
| LED-Platine Versorgung | 5V und GND |

Als Beispiel die Verdrahtung des ersten Pads:

| T1 | T2 | T3 | T4 | T5 | T6 | T7 | T8 | T9 | T10 | T11 | EC11 A | EC11 B | EC11 Taster |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 10 | 3 | 4 | 9 | 13 | 2 | 8 | 12 | 1 | 44 | 11 | 7 | 6 | 5 |

## Zusammenbauen

1. Tasten und Drehregler in die Platte setzen und alles verlöten, solange der Controller noch frei liegt.
2. LED-Platine hochkant vorne in die Wanne stellen, direkt hinter den Lichtschlitz.
3. Controller hinten in die Wanne legen, die USB-C-Buchse zeigt durch die Rückwand. Mit dem Niederhalter festklemmen.
4. Diffusor von innen in den Schlitz des Rings setzen.
5. Platte auf die Wanne legen und den Ring aufdrücken, bis er einrastet.

Danach Studio [installieren](../README.md#installation) und das Pad anstecken. Der Assistent fragt jede Taste einmal ab und merkt sich die Zuordnung.
