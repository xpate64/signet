/*
 * Signet – Firmware
 *
 * Funktionen (Protokoll 4), Version siehe FW_MARK:
 *  - USB-Zustände auf der LED-Leiste (8 × WS2812B an GPIO 43)
 *  - Aktionstypen: none, shortcut, text, media (HID Consumer Control), profile_next
 *    (nächstes Profil in order; geht auch ohne PC, speichert active sofort, 1 s Profilanzeige)
 *  - PC-Aktionen app, web, system: Das Pad prüft und speichert sie nur, ausführen muss sie Studio.
 *    Auslösen = Meldung "pc" an Studio; ist Studio nicht verbunden, Fehleranzeige 1
 *  - Einstellungen in /settings.json, Profile in /p/<id>.json (LittleFS); im Arbeitsspeicher
 *    nur das aktive Profil. Beim ersten Start wird /config.json aus Version 0.1.0 als Profile1
 *    übernommen, ohne Dateien die Testbelegung.
 *  - Tasten T1–T11 und EC11-Taster mit kurz/lang nach long_ms: "lang" beim Erreichen der Zeit,
 *    "kurz" beim Loslassen davor; ist "lang" leer, "kurz" sofort beim Drücken. EC11 drehen: links/rechts.
 *  - LED-Farben und Helligkeit aus /settings.json, gammakorrigiert, 100 % = halber Wert (USB-Budget)
 *  - Protokoll 4 (JSON-Zeilen über USB-Seriell, Zeilen bis 16384 Zeichen): Befehle "info", "moin",
 *    "get_settings", "put_settings", "get_profile", "put_profile", "delete_profile",
 *    "run" (Aktion testen – shortcut, text oder media sofort ausführen),
 *    "debug" (Debug-Ausgaben an/aus, nach jedem Start an),
 *    "led_test" (Lauflicht weiß, dann alle Rot/Grün/Blau, zusammen ca. 2,1 s),
 *    "error" (Fehleranzeige 1–2; Studio meldet damit eine fehlgeschlagene PC-Aktion),
 *    "fw_begin", "fw_data", "fw_end" (Firmware-Update aus Studio in den zweiten Programmbereich; die neue
 *    Firmware läuft auf Probe, bis das erste "moin" kommt, sonst startet beim nächsten Mal wieder die alte),
 *    "learn" (Lernmodus: das Pad löst nichts aus und meldet Pegeländerungen als "pin"),
 *    "put_pins" (gelernte Zuordnung GPIO → Taste/EC11 in /pins.json speichern, danach Neustart);
 *    Meldungen (nur solange Studio verbunden): "down"/"up" (Taste 1–11 oder "enc"), "turn",
 *    "profile" (Profilwechsel am Pad), "pc" (PC-Aktion ausgelöst), "pin" (nur im Lernmodus)
 *
 * LED-Zustände (alle 8 LEDs gleich, Dauerleuchten), Standardfarben:
 *  Start              weiß, kurz (zugleich LED-Test)
 *  Nur Strom          orange
 *  Vom PC erkannt     grün
 *  Studio verbunden   blau   (Studio sendet jede Sekunde "moin", Zeitgrenze 3 s)
 *  PC im Ruhezustand  aus
 *  Profilwechsel      1 s nur die LED an der Position des Profils, gold
 *  LED-Test           LED 1–8 nacheinander weiß, dann alle rot, grün, blau (Befehl "led_test")
 *  Fehler n           die ersten n LEDs blinken 3× rot (1 = Studio läuft nicht, 2 = PC-Aktion fehlgeschlagen)
 *
 * Benötigt die Libraries "Adafruit NeoPixel", "ESP32Encoder" und "ArduinoJson" (Version 7).
 * Board-Einstellungen siehe docs/entwicklung.md.
 *
 * build_opt.h (im selben Ordner) enthält Optionen für den Compiler, auch für den ESP32-Core; Kommentare sind dort
 * nicht erlaubt:
 *  - USB_MANUFACTURER, USB_PRODUCT: Namen, mit denen sich das Pad per USB meldet
 *  - __FILE__=__FILE_NAME__: in Fehlermeldungen des Cores steht nur der Dateiname, sonst landet der Pfad auf dem
 *    PC samt Benutzername in der .bin-Datei (-Wno-… schaltet nur die Warnung dazu ab)
 * Nach einer Änderung daran den Zwischenspeicher der Arduino IDE löschen, siehe docs/entwicklung.md.
 */

#include "USB.h"                    // USB-Stack (TinyUSB) des ESP32-Cores
#include "USBHIDKeyboard.h"         // USB-HID-Tastatur aus dem ESP32-Core
#include "USBHIDConsumerControl.h"  // USB-HID-Medienbefehle (Lautstärke, Stumm) aus dem ESP32-Core
#include "tusb.h"                   // TinyUSB direkt: tud_mounted(), tud_suspended()
#include <Adafruit_NeoPixel.h>      // Ansteuerung der WS2812B-LED-Leiste
#include <ESP32Encoder.h>           // Drehgeber über den Hardware-Zähler (PCNT) des ESP32
#include <ArduinoJson.h>            // JSON lesen und schreiben (Protokoll)
#include <LittleFS.h>               // Dateisystem im Flash (Einstellungen und Profile)
#include <Update.h>                 // schreibt eine neue Firmware in den unbenutzten Programmbereich (im Core enthalten)
#include "esp_ota_ops.h"            // Programmbereiche des ESP32: welcher läuft, auf Probe oder bestätigt
#include "mbedtls/base64.h"         // Base64 → Bytes (Firmware-Blöcke kommen als Text im JSON)

// ---------- Versionen ----------
// Die Firmware-Version steht nur hier, hinter der Kennung "SIGNET-FW:". Diese Zeichen landen unverändert in
// der .bin-Datei; Studio liest daran die Version der eingebauten Firmware ab (lib.rs, FW_MARK).
// Nur Ziffern und Punkte. FW_VERSION zeigt auf die Stelle hinter der Kennung, also auf die Version selbst.
const char  FW_MARK[]     = "SIGNET-FW:0.4.1";
const char* FW_VERSION    = FW_MARK + 10;  // 10 = Länge von "SIGNET-FW:"
const int   PROTO_VERSION = 4;             // Protokollversion, erhöhen bei geändertem Nachrichtenaufbau

// ---------- Pins ----------
const uint8_t PIN_LED_DIN = 43;  // Datenleitung der LED-Leiste (TX)
const uint8_t LED_COUNT   = 8;

// ---------- Tastenzuordnung: welcher Pin gehört zu welcher Taste (/pins.json) ----------
// Gelernt wird sie über Studio ("learn", "put_pins"). Sie gehört zur Verdrahtung, nicht zu den Einstellungen.
// Solange nichts gelernt ist, haben Tasten und EC11 keine Funktion.
const uint8_t KEY_COUNT = 11;       // T1–T11
const uint8_t PIN_NONE  = 255;      // Stelle ohne Pin (beim Lernen übersprungen): ohne Funktion
// Nur an diesen Pins können Tasten und EC11 hängen; nur sie werden beim Lernen beobachtet.
const uint8_t INPUT_PINS[]    = {1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 44};
const uint8_t INPUT_PIN_COUNT = sizeof(INPUT_PINS);

struct Pins {
  uint8_t keys[KEY_COUNT];  // Index 0 = T1
  uint8_t encA;             // EC11 Kanal A (schaltet bei Rechtsdrehung zuerst)
  uint8_t encB;             // EC11 Kanal B
  uint8_t encSw;            // EC11 Knopf
};
Pins pins;                  // gültige Zuordnung, gesetzt in setup() mit loadPins()
bool pinsLearned = false;   // true, wenn /pins.json vorhanden und in Ordnung ist

// Lernmodus: Solange er läuft, löst das Pad nichts aus und meldet nur, welcher Pin sich ändert.
// Kürzer entprellt als die Tasten, damit beim Drehen des EC11 kein Wechsel verloren geht.
struct LearnPin {
  bool     stable;     // entprellter Pegel (HIGH = offen, wegen Pull-up)
  bool     lastRead;   // letzter roher Messwert
  uint32_t changedAt;  // Zeitpunkt der letzten Pegeländerung
};
const uint32_t LEARN_DEBOUNCE_MS = 2;
bool     learning = false;
LearnPin learnPins[INPUT_PIN_COUNT];   // Reihenfolge wie INPUT_PINS

// ---------- LED-Leiste ----------
// NEO_GRB: Farbreihenfolge der Leiste, im Hardware-Test bestätigt.
Adafruit_NeoPixel strip(LED_COUNT, PIN_LED_DIN, NEO_GRB + NEO_KHZ800);

// ---------- Farben (R, G, B) ----------
// Die Farben der Zustände kommen aus /settings.json (led.colors, led.brightness), siehe
// updateLedColors(). Fest ist nur "aus".
struct Color { uint8_t r, g, b; };
const Color COLOR_OFF        = { 0,  0,  0};  // aus

// Höchster Wert pro Farbkanal bei 100 % Helligkeit. Halber Wert, damit 8 LEDs in Weiß höchstens
// etwa 240 mA ziehen (USB 2.0 liefert 500 mA, dazu kommt der ESP32); hinter dem Diffusor reicht das.
const uint8_t LED_MAX_VALUE  = 128;

// Profilanzeige nach einem Profilwechsel: 1 s nur die LED an der Position des Profils.
// LED 1 = von vorne gesehen links. LED_REVERSED = true, falls die Kette von vorne gesehen
// rechts beginnt.
const bool     LED_REVERSED     = false;
const uint32_t PROFILE_SHOW_MS  = 1000;
bool     profileShowing = false;  // läuft gerade eine Profilanzeige?
uint32_t profileShownAt = 0;      // Beginn der Profilanzeige

// LED-Test (Befehl "led_test"): erst LED 1–8 nacheinander je LED_TEST_STEP_MS in Weiß (jede LED
// einzeln, Reihenfolge), dann alle je LED_TEST_COLOR_MS in Rot, Grün, Blau (alle Farbkanäle).
// In der eingestellten Helligkeit. Ablauf in updateLedTest() aus loop(), ohne delay().
const uint32_t LED_TEST_STEP_MS  = 150;
const uint32_t LED_TEST_COLOR_MS = 300;
bool     ledTestRunning   = false;  // läuft gerade der LED-Test?
uint32_t ledTestStartedAt = 0;      // Beginn des LED-Tests
int8_t   ledTestShownStep = -1;     // zuletzt gezeichneter Schritt (0–7 Lauflicht, 8–10 Farben)

// Fehleranzeige: Bei Fehler n blinken die
// ersten n LEDs ERROR_BLINKS-mal rot, je ERROR_STEP_MS an und aus (zusammen 1,2 s), in der eingestellten
// Helligkeit. Rot ist fest. Ablauf in updateErrorLeds() aus loop(), ohne delay().
// Fehleranzeige, Profilanzeige und LED-Test ersetzen sich gegenseitig; es gilt das zuletzt ausgelöste.
const uint8_t  ERROR_STUDIO_MISSING = 1;     // Fehler 1: PC-Aktion ausgelöst, aber Studio nicht verbunden
const uint8_t  ERROR_CODE_MAX       = 2;     // höchster Fehlercode (2: PC-Aktion fehlgeschlagen, von Studio)
const uint8_t  ERROR_BLINKS         = 3;
const uint32_t ERROR_STEP_MS        = 200;
bool     errorShowing   = false;  // läuft gerade eine Fehleranzeige?
uint8_t  errorCode      = 0;      // angezeigter Fehler = Anzahl der blinkenden LEDs
uint32_t errorStartedAt = 0;      // Beginn der Fehleranzeige
int8_t   errorShownStep = -1;     // zuletzt gezeichneter Schritt (gerade = an, ungerade = aus)

const uint32_t START_FLASH_MS = 500;  // Dauer der weißen Startanzeige

// ---------- USB-Zustände ----------
// USB_STUDIO ist kein eigener USB-Zustand, sondern "eingebunden und Studio verbunden".
// Er wird nur für die Anzeige gebildet (siehe loop()).
enum UsbState { USB_POWER_ONLY, USB_MOUNTED, USB_SUSPENDED, USB_STUDIO };

UsbState usbState   = USB_POWER_ONLY;  // aktueller Zustand, wird in loop() abgefragt
UsbState shownState = USB_POWER_ONLY;  // zuletzt angezeigter Zustand (inkl. USB_STUDIO)

// ---------- Studio-Verbindung ("moin") ----------
// Studio sendet regelmäßig {"cmd":"moin"}. Kommt länger als STUDIO_TIMEOUT_MS keins, gilt Studio als getrennt.
const uint32_t STUDIO_TIMEOUT_MS = 3000;
bool     moinReceived = false;  // true, sobald seit dem Start mindestens ein "moin" kam
uint32_t lastMoinAt   = 0;      // Zeitpunkt des letzten "moin"

// ---------- Firmware-Update ----------
// Das Flash hat zwei gleich große Programmbereiche (app0, app1). Studio schickt die neue Firmware in
// Blöcken ("fw_begin", "fw_data", "fw_end"). Sie landet im gerade unbenutzten Bereich; umgeschaltet wird
// erst, wenn alles angekommen und gültig ist. Die laufende Firmware bleibt bis dahin unangetastet.
const size_t FW_BLOCK_MAX = 8192;   // höchstens so viele Bytes pro "fw_data" (vor der Base64-Kodierung)
bool     fwUpdating = false;        // läuft gerade ein Update? Dann sind Tasten und EC11 gesperrt
uint32_t fwReceived = 0;            // bisher empfangene Bytes, zugleich der nächste erwartete "offset"
bool     fwOnTrial  = false;        // läuft diese Firmware nach einem Update noch auf Probe?

// ---------- Debug-Ausgaben ----------
// Zeilen wie "[Taste] T3 kurz" für den seriellen Monitor. Nach jedem Start an; Studio schaltet sie mit
// {"cmd":"debug","on":false} ab (nicht gespeichert). Antworten und Meldungen sind nicht betroffen.
bool debugOn = true;

// debugLog() steht bei den Funktionen weiter unten (vor setShortcut), nicht hier: Die Arduino IDE
// setzt alle Funktionsprototypen vor die erste Funktion – die Strukturen müssen davor stehen.

// HID-Geräte: müssen global angelegt werden, damit sie beim USB-Start bekannt sind
USBHIDKeyboard        Keyboard;
USBHIDConsumerControl ConsumerControl;

// Hinweis: Alle Strukturen stehen vor der ersten Funktion. Die Arduino IDE setzt
// automatisch Funktionsprototypen vor die erste Funktion – Typen, die erst danach
// definiert sind, kennt der Compiler an dieser Stelle noch nicht.

// ---------- Entprellung von Tastern ----------
// Ein Taster mit eigenem Entprell-Zustand. Wird für T1–T11 und den EC11-Knopf genutzt.
struct Button {
  uint8_t  pin;
  bool     stable;     // entprellter Zustand (HIGH = losgelassen, wegen Pull-up)
  bool     lastRead;   // letzter roher Messwert
  uint32_t changedAt;  // Zeitpunkt der letzten Pegeländerung
  uint32_t pressedAt;  // Zeitpunkt des (entprellten) Drückens – für "lang"
  bool     hasLong;    // war "lang" beim Drücken belegt?
  bool     longDone;   // "lang" für diesen Druck schon ausgelöst?
};
// Ergebnis von readButton(): nichts, gerade gedrückt, gerade losgelassen
enum ButtonEvent : uint8_t { BTN_NONE, BTN_PRESSED, BTN_RELEASED };
const uint32_t DEBOUNCE_MS = 20;  // so lange muss der Pegel stabil sein

Button keys[KEY_COUNT];                       // Pins werden in setup() aus "pins" eingetragen
Button encButton;

// ---------- Aktionen ----------
// mods: Modifier-Bitmaske – 1 Strg, 2 Umschalt, 4 Alt, 8 Win (links), 16/32/64/128 rechts
// code: HID-Keycode (Position auf der Tastatur, nicht das Zeichen)
struct KeyStroke { uint8_t mods; uint8_t code; };

// ACTION_APP, ACTION_WEB, ACTION_SYSTEM sind PC-Aktionen (ab Protokoll 3): Das Pad führt sie nicht
// selbst aus, sondern meldet sie an Studio (Meldung "pc").
enum ActionType : uint8_t { ACTION_NONE, ACTION_SHORTCUT, ACTION_TEXT, ACTION_MEDIA, ACTION_PROFILE_NEXT,
                            ACTION_APP, ACTION_WEB, ACTION_SYSTEM };

const uint8_t TEXT_MAX = 64;  // höchstens so viele Tastendrücke pro Text-Aktion

// PC-Aktionen: Textfelder (Pfad, Argumente, URL, Befehl) höchstens so viele Zeichen
const uint16_t PC_TEXT_MAX = 255;
// Erlaubte Werte für "op" bei ACTION_SYSTEM
const char* SYSTEM_OPS[] = {"lock", "logoff", "sleep", "restart", "shutdown", "custom"};

// Erlaubte Medientasten (HID Consumer Control, Usage Page 0x0C)
const uint16_t MEDIA_VOL_UP   = 233;  // Lauter
const uint16_t MEDIA_VOL_DOWN = 234;  // Leiser
const uint16_t MEDIA_MUTE     = 226;  // Stumm
const uint16_t MEDIA_CODES[]  = {MEDIA_VOL_UP, MEDIA_VOL_DOWN, MEDIA_MUTE,
                                 205,   // Play/Pause
                                 181,   // nächster Titel
                                 182};  // vorheriger Titel

struct Action {
  ActionType type;
  KeyStroke  shortcut;        // bei ACTION_SHORTCUT
  KeyStroke  text[TEXT_MAX];  // bei ACTION_TEXT: Folge von Tastendrücken
  uint8_t    textLen;         // Anzahl der belegten Einträge in text[]
  uint16_t   media;           // bei ACTION_MEDIA: Consumer-Control-Code (16 Bit)
  // PC-Aktionen: Texte unterschiedlicher Länge, daher String (liegt im Heap, nicht in der Struktur)
  String     pcValue;         // ACTION_APP: path · ACTION_WEB: url · ACTION_SYSTEM: op
  String     pcExtra;         // ACTION_APP: args (darf leer sein) · ACTION_SYSTEM mit op "custom": line
};

// ---------- Profile und Einstellungen ----------
const uint8_t PROFILE_MAX      = 8;   // höchstens 8 Profile
const uint8_t ID_LEN           = 8;   // Kennung: 8 Hex-Zeichen
const uint8_t PROFILE_NAME_MAX = 8;   // Profilname: höchstens 8 Zeichen
const uint8_t KEY_NAME_MAX     = 16;  // Anzeigename einer Taste: höchstens 16 Zeichen
// Puffer für Namen: UTF-8 braucht bis zu 4 Byte pro Zeichen, +1 für das Endzeichen.
// Geprüft wird die Länge erst mit put_profile.

// Eine Taste: Anzeigename und je eine Aktion für kurzes und langes Drücken.
// ("short"/"long" sind in C++ reservierte Wörter, daher shortAct/longAct.)
struct KeyBinding {
  char   name[KEY_NAME_MAX * 4 + 1];
  Action shortAct;
  Action longAct;   // nach settings.longMs beim Halten
};

// EC11: links/rechts drehen, kurz/lang drücken
struct EncBinding {
  Action left, right, shortAct, longAct;
};

struct Profile {
  char       id[ID_LEN + 1];
  char       name[PROFILE_NAME_MAX * 4 + 1];
  KeyBinding keys[KEY_COUNT];   // Index 0 = T1
  EncBinding enc;
};

// LED-Einstellungen: Farbe pro Zustand und eine Helligkeit für alle (5–100 %).
const uint8_t LED_COLOR_COUNT        = 5;
const char*   LED_COLOR_NAMES[]      = {"boot", "power", "usb", "studio", "profile"};
enum LedColorIndex : uint8_t { LED_BOOT, LED_POWER, LED_USB, LED_STUDIO, LED_PROFILE };  // wie LED_COLOR_NAMES
const Color   LED_COLOR_DEFAULTS[]   = {{255, 255, 255}, {255, 128, 0}, {0, 255, 0},
                                        {0, 0, 255}, {0xE2, 0xB8, 0x4A}};
const uint8_t LED_BRIGHTNESS_DEFAULT = 16;   // % – mit LED_MAX_VALUE 128 etwa der bisherige Wert 20 von 255
const uint16_t LONG_MS_DEFAULT       = 500;  // Zeit für langes Drücken in ms

struct Settings {
  uint16_t longMs;
  char     active[ID_LEN + 1];                 // Kennung des aktiven Profils
  char     order[PROFILE_MAX][ID_LEN + 1];     // Reihenfolge der Profile
  uint8_t  orderCount;                         // Anzahl der Einträge in order
  uint8_t  ledBrightness;                      // 5–100 %
  Color    ledColors[LED_COLOR_COUNT];         // Reihenfolge wie LED_COLOR_NAMES
};

// Im Arbeitsspeicher liegen nur die Einstellungen und das aktive Profil.
Settings settings;
Profile  profile;

// Fertig berechnete Farben der Zustände (gammakorrigiert und gedimmt), Reihenfolge wie LED_COLOR_NAMES.
// Berechnet von updateLedColors() beim Start und nach put_settings.
Color ledStateColors[LED_COLOR_COUNT];

// Debug-Ausgabe: wie printf, aber nur bei eingeschalteten Debug-Ausgaben; schließt die Zeile selbst ab.
// "...": beliebig viele Werte hinter format; va_list/va_start/va_end greifen darauf zu,
// vsnprintf setzt sie wie printf in den Text ein (längere Zeilen werden gekürzt).
void debugLog(const char* format, ...) {
  if (!debugOn) return;
  char buf[160];
  va_list args;
  va_start(args, format);
  vsnprintf(buf, sizeof(buf), format, args);
  va_end(args);
  Serial.println(buf);
}

// Hilfsfunktionen zum Befüllen von Aktionen
void setShortcut(Action& a, uint8_t mods, uint8_t code) {
  a = {};                    // alles zurücksetzen
  a.type     = ACTION_SHORTCUT;
  a.shortcut = {mods, code};
}
void setText(Action& a, const KeyStroke* strokes, uint8_t len) {
  a = {};
  a.type    = ACTION_TEXT;
  a.textLen = len;
  for (uint8_t j = 0; j < len; j++) a.text[j] = strokes[j];
}
void setMedia(Action& a, uint16_t code) {
  a = {};
  a.type  = ACTION_MEDIA;
  a.media = code;
}

// Erzeugt eine zufällige Kennung aus 8 Hex-Zeichen (z. B. "a1b2c3d4").
// esp_random() liefert eine Zufallszahl aus dem Hardware-Zufallsgenerator des ESP32.
void newId(char* out) {
  snprintf(out, ID_LEN + 1, "%08lx", (unsigned long)esp_random());
}

// EC11 ab Werk: links leiser, rechts lauter, drücken stumm, lang ohne Funktion.
void setDefaultEnc(EncBinding& e) {
  e = {};
  setMedia(e.left,     MEDIA_VOL_DOWN);
  setMedia(e.right,    MEDIA_VOL_UP);
  setMedia(e.shortAct, MEDIA_MUTE);
}

// Füllt p mit der Testbelegung als "Profile1" mit neuer Kennung.
void loadTestProfile(Profile& p) {
  p = {};                    // alle Tasten ohne Funktion, Namen leer
  newId(p.id);
  strlcpy(p.name, "Profile1", sizeof(p.name));
  setShortcut(p.keys[0].shortAct, 10, 22);  // T1  Win+Umschalt+S (Snipping)
  setShortcut(p.keys[1].shortAct,  8,  8);  // T2  Win+E (Explorer)
  setShortcut(p.keys[2].shortAct,  1,  6);  // T3  Strg+C
  setShortcut(p.keys[3].shortAct,  1, 25);  // T4  Strg+V
  setShortcut(p.keys[4].shortAct,  1, 29);  // T5  Strg+Z (US-Layout: Z = 29)
  // T6 „Grüße“ als Tastendrücke für das Windows-Layout „US-International“
  // (diese Übersetzung macht später Studio, abhängig vom eingestellten Layout)
  const KeyStroke gruesse[] = {
    { 2, 10},  // Umschalt + G
    { 0, 21},  // r
    {64, 28},  // ü  = AltGr (Alt rechts, 64) + Y
    {64, 22},  // ß  = AltGr + S
    { 0,  8},  // e
  };
  setText(p.keys[5].shortAct, gruesse, sizeof(gruesse) / sizeof(gruesse[0]));
  // T7–T11 bleiben ohne Funktion
  setDefaultEnc(p.enc);
}

// Füllt s mit den Standardeinstellungen und genau einem Profil (id).
void defaultSettings(Settings& s, const char* id) {
  s = {};
  s.longMs = LONG_MS_DEFAULT;
  strlcpy(s.active,   id, sizeof(s.active));
  strlcpy(s.order[0], id, sizeof(s.order[0]));
  s.orderCount    = 1;
  s.ledBrightness = LED_BRIGHTNESS_DEFAULT;
  for (uint8_t i = 0; i < LED_COLOR_COUNT; i++) s.ledColors[i] = LED_COLOR_DEFAULTS[i];
}

// ---------- EC11 ----------
ESP32Encoder encoder;
const int64_t COUNTS_PER_DETENT = 4;  // 4 Zählschritte pro Raste (laut Hardware-Test)
int64_t encLastCount = 0;             // Zählerstand der zuletzt ausgewerteten Raste
bool    encAttached  = false;         // true, wenn der EC11 Pins hat und der Zähler läuft

// Setzt den Zähler zurück: Drehungen, die während einer Sperre kamen, sollen nichts auslösen.
void resetEncoder() {
  if (encAttached) encoder.clearCount();
  encLastCount = 0;
}

// Liest einen Taster, entprellt ihn und meldet je einmal BTN_PRESSED bzw. BTN_RELEASED.
ButtonEvent readButton(Button& b) {
  bool reading = digitalRead(b.pin);
  if (reading != b.lastRead) {              // Pegel hat sich geändert → Zeit neu starten
    b.lastRead  = reading;
    b.changedAt = millis();
  }
  if (millis() - b.changedAt >= DEBOUNCE_MS && reading != b.stable) {
    b.stable = reading;                     // Pegel lange genug stabil → übernehmen
    return b.stable == LOW ? BTN_PRESSED : BTN_RELEASED;   // LOW = gedrückt
  }
  return BTN_NONE;
}

// ---------------------------------------------------------------------------

// Setzt alle LEDs der Leiste auf dieselbe Farbe.
void setLeds(const Color& c) {
  strip.fill(strip.Color(c.r, c.g, c.b));  // alle 8 LEDs mit derselben Farbe füllen
  strip.show();                            // Daten an die Leiste senden
}

// Ein Farbkanal: erst Gammakorrektur, dann Helligkeit. Die LEDs setzen Werte linear um, Hex-Farben
// sind aber für Bildschirme mit Gammakurve gedacht; ohne Korrektur wirken Mischfarben bei wenig
// Helligkeit weißlich (z. B. Gold). gamma8() ist die Tabelle der Adafruit-Library (Exponent ≈ 2,6).
// Ergebnis: 0 … LED_MAX_VALUE bei 100 %, gerundet.
uint8_t ledChannel(uint8_t value, uint8_t brightness) {
  uint32_t v = (uint32_t)Adafruit_NeoPixel::gamma8(value) * LED_MAX_VALUE * brightness;
  return (v + 255UL * 100 / 2) / (255UL * 100);   // durch 255 (Kanal) und 100 (%), gerundet
}

// Berechnet die Farben der Zustände aus settings.ledColors und settings.ledBrightness.
void updateLedColors() {
  for (uint8_t i = 0; i < LED_COLOR_COUNT; i++) {
    const Color& c = settings.ledColors[i];
    ledStateColors[i] = { ledChannel(c.r, settings.ledBrightness),
                          ledChannel(c.g, settings.ledBrightness),
                          ledChannel(c.b, settings.ledBrightness) };
  }
}

// Setzt die LED-Leiste auf die Farbe eines USB-Zustands (ohne Meldung).
void setStateLeds(UsbState s) {
  switch (s) {
    case USB_POWER_ONLY: setLeds(ledStateColors[LED_POWER]);  break;
    case USB_MOUNTED:    setLeds(ledStateColors[LED_USB]);    break;
    case USB_SUSPENDED:  setLeds(COLOR_OFF);                  break;
    case USB_STUDIO:     setLeds(ledStateColors[LED_STUDIO]); break;
  }
}

// Zeigt einen USB-Zustand auf der LED-Leiste an und meldet ihn im seriellen Monitor.
void showState(UsbState s) {
  setStateLeds(s);
  switch (s) {
    case USB_POWER_ONLY: debugLog("[USB] nur Strom");         break;
    case USB_MOUNTED:    debugLog("[USB] vom PC erkannt");    break;
    case USB_SUSPENDED:  debugLog("[USB] PC im Ruhezustand"); break;
    case USB_STUDIO:     debugLog("[Studio] verbunden");      break;
  }
}

// Profilanzeige: nur die LED an der Position des Profils (0 = erstes in order) leuchtet in der Farbe
// "profile" (Standard Gold).
// Das Ende nach PROFILE_SHOW_MS erledigt loop(), ohne delay() – Tasten bleiben bedienbar.
void showProfileLed(uint8_t index) {
  ledTestRunning = false;                     // ein laufender LED-Test endet hier
  errorShowing   = false;                     // ebenso eine laufende Fehleranzeige
  uint8_t pixel = LED_REVERSED ? LED_COUNT - 1 - index : index;
  strip.clear();                              // alle LEDs aus
  const Color& c = ledStateColors[LED_PROFILE];
  strip.setPixelColor(pixel, strip.Color(c.r, c.g, c.b));
  strip.show();
  profileShowing = true;
  profileShownAt = millis();
}

// LED-Test starten (bzw. von vorn beginnen); eine laufende Profil- oder Fehleranzeige endet damit.
void startLedTest() {
  profileShowing   = false;
  errorShowing     = false;
  ledTestRunning   = true;
  ledTestStartedAt = millis();
  ledTestShownStep = -1;
}

// Zeichnet den aktuellen Schritt des LED-Tests (nur bei einem Wechsel, damit die Leiste nicht in
// jedem Durchlauf von loop() neu beschrieben wird). Liefert false, sobald der Test zu Ende ist.
bool updateLedTest() {
  uint32_t t = millis() - ledTestStartedAt;
  int8_t step;
  if (t < LED_TEST_STEP_MS * LED_COUNT) {
    step = t / LED_TEST_STEP_MS;                                      // 0–7: Lauflicht
  } else if (t < LED_TEST_STEP_MS * LED_COUNT + LED_TEST_COLOR_MS * 3) {
    step = LED_COUNT + (t - LED_TEST_STEP_MS * LED_COUNT) / LED_TEST_COLOR_MS;  // 8–10: Farben
  } else {
    ledTestRunning = false;
    return false;
  }
  if (step == ledTestShownStep) return true;
  ledTestShownStep = step;
  uint8_t full = ledChannel(255, settings.ledBrightness);           // voller Kanal bei der Helligkeit
  if (step < LED_COUNT) {
    uint8_t pixel = LED_REVERSED ? LED_COUNT - 1 - step : step;
    strip.clear();
    strip.setPixelColor(pixel, strip.Color(full, full, full));
    strip.show();
  } else {
    Color c = COLOR_OFF;
    if (step == LED_COUNT)          c.r = full;                       // Rot
    else if (step == LED_COUNT + 1) c.g = full;                       // Grün
    else                            c.b = full;                       // Blau
    setLeds(c);
  }
  return true;
}

// Fehleranzeige starten (bzw. von vorn beginnen); eine laufende Profilanzeige oder ein LED-Test endet damit.
void startErrorLeds(uint8_t code) {
  profileShowing = false;
  ledTestRunning = false;
  errorShowing   = true;
  errorCode      = code;
  errorStartedAt = millis();
  errorShownStep = -1;
}

// Zeichnet den aktuellen Schritt der Fehleranzeige (nur bei einem Wechsel). Schritte 0, 2, 4: die ersten
// errorCode LEDs rot; 1, 3, 5: alle aus. Liefert false, sobald die Anzeige zu Ende ist.
bool updateErrorLeds() {
  uint32_t step = (millis() - errorStartedAt) / ERROR_STEP_MS;
  if (step >= ERROR_BLINKS * 2) {
    errorShowing = false;
    return false;
  }
  if ((int8_t)step == errorShownStep) return true;
  errorShownStep = step;
  strip.clear();
  if (step % 2 == 0) {
    uint8_t red = ledChannel(255, settings.ledBrightness);         // voller Rotkanal bei der Helligkeit
    for (uint8_t i = 0; i < errorCode && i < LED_COUNT; i++) {
      uint8_t pixel = LED_REVERSED ? LED_COUNT - 1 - i : i;          // LED 1 = von vorne gesehen links
      strip.setPixelColor(pixel, strip.Color(red, 0, 0));
    }
  }
  strip.show();
  return true;
}

// Fragt den aktuellen USB-Zustand direkt bei TinyUSB ab.
// Bewusst abfragen statt auf Ereignisse warten: Mit "USB CDC On Boot" startet
// der Core USB schon vor setup(), das erste Ereignis ("eingebunden") ginge sonst verloren.
//  tud_mounted():   PC hat das Gerät eingebunden (bleibt auch im Ruhezustand true)
//  tud_suspended(): PC hat den USB-Bus schlafen gelegt
UsbState readUsbState() {
  if (!tud_mounted())  return USB_POWER_ONLY;
  if (tud_suspended()) return USB_SUSPENDED;
  return USB_MOUNTED;
}

// Sendet einen Medienbefehl (z. B. lauter) als kurzen Tastendruck.
// press() schickt den Code an den PC, release() lässt ihn wieder los.
void sendConsumer(uint16_t usage) {
  ConsumerControl.press(usage);
  ConsumerControl.release();
}

// Sendet einen Tastendruck direkt als HID-Report: Modifier + eine Taste drücken, dann loslassen.
// KeyReport ist die Datenstruktur, die USB-Tastaturen an den PC schicken.
void sendKeyStroke(const KeyStroke& k, uint16_t holdMs) {
  KeyReport report = {};       // alles auf 0 = keine Taste gedrückt
  report.modifiers = k.mods;
  report.keys[0]   = k.code;
  Keyboard.sendReport(&report);
  delay(holdMs);               // kurz halten, damit der PC den Druck sicher erkennt
  KeyReport empty = {};
  Keyboard.sendReport(&empty); // alles loslassen
}

// Führt die Aktion einer Taste aus.
void runAction(const Action& a) {
  switch (a.type) {
    case ACTION_NONE:
      break;
    case ACTION_SHORTCUT:
      sendKeyStroke(a.shortcut, 30);
      break;
    case ACTION_TEXT:
      for (uint8_t i = 0; i < a.textLen; i++) {
        sendKeyStroke(a.text[i], 10);
        delay(10);             // Pause zwischen den Zeichen
      }
      break;
    case ACTION_MEDIA:
      sendConsumer(a.media);
      break;
    case ACTION_PROFILE_NEXT:
      break;                   // kein HID; läuft über triggerAction()
    case ACTION_APP:
    case ACTION_WEB:
    case ACTION_SYSTEM:
      break;                   // PC-Aktionen führt Studio aus; läuft über triggerAction()
  }
}

// Ist die Aktion eine PC-Aktion (führt Studio aus)?
bool isPcAction(const Action& a) {
  return a.type == ACTION_APP || a.type == ACTION_WEB || a.type == ACTION_SYSTEM;
}

// Löst die Aktion einer Taste bzw. des EC11 aus:
//  - Profilwechsel: braucht keinen PC, geht deshalb immer
//  - PC-Aktion: Meldung "pc" an Studio; ist Studio nicht verbunden, nichts ausführen, Fehleranzeige 1
//  - alles andere: nur, wenn der PC das Pad eingebunden hat
void triggerAction(const Action& a) {
  if (a.type == ACTION_PROFILE_NEXT) {
    switchToNextProfile();
  } else if (isPcAction(a)) {
    if (studioConnected()) {
      sendPcEvent(a);
      debugLog("[PC] an Studio gemeldet");
    } else {
      startErrorLeds(ERROR_STUDIO_MISSING);
      debugLog("[PC] Studio nicht verbunden – Fehler %d", ERROR_STUDIO_MISSING);
    }
  } else if (usbState == USB_MOUNTED) {
    runAction(a);
  }
}

// Wertet einen Taster nach den Regeln für kurz/lang aus:
//  - "lang" leer:   "kurz" sofort beim Drücken (ohne Verzögerung)
//  - "lang" belegt: "lang", sobald die Taste long_ms gehalten ist (nicht erst beim Loslassen);
//                   "kurz" beim Loslassen, wenn das vorher geschieht
// Ob "lang" belegt ist, wird beim Drücken festgehalten: Wechselt "lang" das Profil, während die
// Taste noch gehalten wird, löst das Loslassen im neuen Profil nichts aus.
// name: Anfang der Debug-Zeile, z. B. "[Taste] T3" oder "[EC11]".
// keyNo: 1–11 für die Tasten, 0 für den EC11-Taster (für die Meldungen down/up an Studio).
// Die Meldungen kommen beim Drücken bzw. Loslassen, unabhängig von kurz/lang, und vor der Aktion.
// Ein Taster ohne Pin (beim Lernen übersprungen) hat keine Funktion.
void handleButton(Button& b, const Action& shortAct, const Action& longAct, const char* name, uint8_t keyNo) {
  if (b.pin == PIN_NONE) return;
  ButtonEvent ev = readButton(b);
  if (ev == BTN_PRESSED) {
    sendKeyEvent("down", keyNo);
    b.pressedAt = millis();
    b.hasLong   = longAct.type != ACTION_NONE;
    b.longDone  = false;
    if (!b.hasLong) {
      debugLog("%s kurz", name);
      triggerAction(shortAct);
    }
  } else if (ev == BTN_RELEASED) {
    sendKeyEvent("up", keyNo);
    if (b.hasLong && !b.longDone) {       // vor Ablauf der Zeit losgelassen
      debugLog("%s kurz", name);
      triggerAction(shortAct);
    }
  } else if (b.stable == LOW && b.hasLong && !b.longDone && millis() - b.pressedAt >= settings.longMs) {
    b.longDone = true;                    // gehalten bis long_ms: einmal "lang"
    debugLog("%s lang", name);
    triggerAction(longAct);
  }
}

// Wertet den EC11 aus: je volle Raste einmal die Aktion für rechts bzw. links.
// Zwischenstände (weniger als 4 Zählschritte) lösen nichts aus.
void handleEncoder() {
  if (!encAttached) return;                 // EC11 ohne Pins
  int64_t count = encoder.getCount();
  while (count - encLastCount >= COUNTS_PER_DETENT) {
    encLastCount += COUNTS_PER_DETENT;
    debugLog("[EC11] rechts");
    sendTurnEvent("right");
    triggerAction(profile.enc.right);
  }
  while (count - encLastCount <= -COUNTS_PER_DETENT) {
    encLastCount -= COUNTS_PER_DETENT;
    debugLog("[EC11] links");
    sendTurnEvent("left");
    triggerAction(profile.enc.left);
  }
}

// ---------- Protokoll: Zeilen von der seriellen Schnittstelle ----------
// Jeder Befehl ist ein JSON-Objekt in einer Zeile, abgeschlossen mit '\n'.
// Längste erlaubte Zeile (Name LINE_MAX ist im System schon belegt). 16384 reicht für ein
// voll belegtes Profil mit Texten (alle 26 Aktionen als Text mit je 64 Tastendrücken, ca. 12 KB).
// Mit vielen langen PC-Aktionen kann ein Profil größer werden; das prüft Studio vor dem Senden.
const size_t PROTO_LINE_MAX = 16384;
char   lineBuf[PROTO_LINE_MAX + 1];  // sammelt die Zeichen der aktuellen Zeile (+1 für das Endzeichen); 16 KB RAM
size_t lineLen      = 0;       // Anzahl Zeichen im Puffer
bool   lineOverflow = false;   // true, wenn die aktuelle Zeile zu lang ist

// Schickt eine Antwort als eine JSON-Zeile.
void sendResponse(JsonDocument& resp) {
  serializeJson(resp, Serial);  // JSON ohne Zeilenumbrüche schreiben
  Serial.println();             // Zeile abschließen
}

// ---------- Meldungen an Studio ----------
// Meldungen schickt das Pad von sich aus, aber nur, solange Studio verbunden ist (letztes "moin"
// höchstens STUDIO_TIMEOUT_MS her). Im seriellen Monitor erscheinen sie deshalb nicht.
void sendEvent(JsonDocument& ev) {
  if (!studioConnected()) return;
  serializeJson(ev, Serial);    // eine Zeile wie bei den Antworten
  Serial.println();
}

// {"event":"down"|"up","key":…} – key 1–11 bzw. "enc" für den EC11-Taster (keyNo 0)
void sendKeyEvent(const char* type, uint8_t keyNo) {
  JsonDocument ev;
  ev["event"] = type;
  if (keyNo == 0) ev["key"] = "enc";
  else ev["key"] = keyNo;
  sendEvent(ev);
}

// {"event":"pc","action":{…}} – PC-Aktion an Studio (ab Protokoll 3), action wie im Profil gespeichert
void sendPcEvent(const Action& a) {
  JsonDocument ev;
  ev["event"] = "pc";
  actionToJson(a, ev["action"].to<JsonObject>());
  sendEvent(ev);
}

// {"event":"turn","dir":"left"|"right"} – je Raste des EC11
void sendTurnEvent(const char* dir) {
  JsonDocument ev;
  ev["event"] = "turn";
  ev["dir"]   = dir;
  sendEvent(ev);
}

// {"event":"pin","pin":10,"down":true} – Pegeländerung im Lernmodus, down = nach GND geschaltet
void sendPinEvent(uint8_t pin, bool down) {
  JsonDocument ev;
  ev["event"] = "pin";
  ev["pin"]   = pin;
  ev["down"]  = down;
  sendEvent(ev);
}

// Schickt eine Fehlerantwort {"ok":false,"error":"..."}.
void sendError(const char* code) {
  JsonDocument resp;
  resp["ok"]    = false;
  resp["error"] = code;
  sendResponse(resp);
}

// Befehl "info": Pad erkennen, Versionen prüfen. pins = ist eine gelernte Tastenzuordnung gespeichert?
void cmdInfo() {
  JsonDocument resp;
  resp["ok"]    = true;
  resp["fw"]    = FW_VERSION;
  resp["proto"] = PROTO_VERSION;
  resp["keys"]  = KEY_COUNT;
  resp["pins"]  = pinsLearned;
  sendResponse(resp);
}

// Schreibt eine Aktion im Format des Protokolls in ein JSON-Objekt.
//  keine:        {"type":"none"}
//  Tastenkürzel: {"type":"shortcut","mods":10,"code":22}
//  Text:         {"type":"text","codes":[[2,10],[0,21]]}
//  Medientaste:  {"type":"media","code":233}
//  Profilwechsel: {"type":"profile_next"}
//  App:          {"type":"app","path":"C:\\…\\calc.exe","args":""}  (args immer, ggf. leer)
//  Website:      {"type":"web","url":"https://…"}
//  System:       {"type":"system","op":"lock"} bzw. {"type":"system","op":"custom","line":"…"}
void actionToJson(const Action& a, JsonObject out) {
  switch (a.type) {
    case ACTION_NONE:
      out["type"] = "none";
      break;
    case ACTION_SHORTCUT:
      out["type"] = "shortcut";
      out["mods"] = a.shortcut.mods;
      out["code"] = a.shortcut.code;
      break;
    case ACTION_TEXT: {
      out["type"] = "text";
      JsonArray codes = out["codes"].to<JsonArray>();   // Liste der Tastendrücke
      for (uint8_t i = 0; i < a.textLen; i++) {
        JsonArray pair = codes.add<JsonArray>();        // ein Eintrag [mods, code]
        pair.add(a.text[i].mods);
        pair.add(a.text[i].code);
      }
      break;
    }
    case ACTION_MEDIA:
      out["type"] = "media";
      out["code"] = a.media;
      break;
    case ACTION_PROFILE_NEXT:
      out["type"] = "profile_next";
      break;
    case ACTION_APP:
      out["type"] = "app";
      out["path"] = a.pcValue;                // String: ArduinoJson legt eine Kopie an
      out["args"] = a.pcExtra;
      break;
    case ACTION_WEB:
      out["type"] = "web";
      out["url"]  = a.pcValue;
      break;
    case ACTION_SYSTEM:
      out["type"] = "system";
      out["op"]   = a.pcValue;
      if (a.pcValue == "custom") out["line"] = a.pcExtra;
      break;
  }
}

// Prüft, ob ein JSON-Wert eine ganze Zahl von 0 bis 255 ist (ein Byte).
bool isByte(JsonVariantConst v) {
  return v.is<int>() && v.as<int>() >= 0 && v.as<int>() <= 255;
}

// Liest ein Textfeld einer PC-Aktion nach "out". Es muss Text sein und darf höchstens PC_TEXT_MAX
// Zeichen haben (in Zeichen gezählt, nicht in Bytes). required: Pflicht und nicht leer;
// sonst darf es fehlen (dann leer). Liefert false bei einem Fehler.
bool readPcText(JsonVariantConst v, String& out, bool required) {
  out = "";
  if (v.isNull()) return !required;
  if (!v.is<const char*>()) return false;
  const char* s = v.as<const char*>();
  if (utf8Length(s) > PC_TEXT_MAX) return false;
  if (required && s[0] == '\0') return false;
  out = s;
  return true;
}

// Liest eine Aktion aus JSON (Format des Protokolls) in "out".
// Liefert nullptr bei Erfolg, sonst den Fehlercode.
const char* actionFromJson(JsonObjectConst in, Action& out) {
  out = {};
  const char* type = in["type"].as<const char*>();
  if (type == nullptr) return "invalid_action";

  if (strcmp(type, "none") == 0) {
    out.type = ACTION_NONE;
    return nullptr;
  }
  if (strcmp(type, "shortcut") == 0) {
    if (!isByte(in["mods"]) || !isByte(in["code"])) return "invalid_action";
    out.type     = ACTION_SHORTCUT;
    out.shortcut = {in["mods"].as<uint8_t>(), in["code"].as<uint8_t>()};
    return nullptr;
  }
  if (strcmp(type, "text") == 0) {
    JsonArrayConst codes = in["codes"].as<JsonArrayConst>();
    if (codes.isNull() || codes.size() == 0) return "invalid_action";
    if (codes.size() > TEXT_MAX)             return "text_too_long";
    out.type = ACTION_TEXT;
    for (JsonVariantConst entry : codes) {     // jeder Eintrag muss [mods, code] sein
      JsonArrayConst pair = entry.as<JsonArrayConst>();
      if (pair.size() != 2 || !isByte(pair[0]) || !isByte(pair[1])) return "invalid_action";
      out.text[out.textLen++] = {pair[0].as<uint8_t>(), pair[1].as<uint8_t>()};
    }
    return nullptr;
  }
  if (strcmp(type, "media") == 0) {
    if (!in["code"].is<int>()) return "invalid_action";
    int code = in["code"];
    for (uint16_t allowed : MEDIA_CODES) {     // nur die erlaubten Codes
      if (code == allowed) {
        out.type  = ACTION_MEDIA;
        out.media = (uint16_t)code;
        return nullptr;
      }
    }
    return "invalid_action";
  }
  if (strcmp(type, "profile_next") == 0) {
    out.type = ACTION_PROFILE_NEXT;
    return nullptr;
  }
  // PC-Aktionen (ab Protokoll 3): nur prüfen und speichern, ausgewertet werden sie in Studio
  if (strcmp(type, "app") == 0) {
    if (!readPcText(in["path"], out.pcValue, true) ||
        !readPcText(in["args"], out.pcExtra, false)) return "invalid_action";
    out.type = ACTION_APP;
    return nullptr;
  }
  if (strcmp(type, "web") == 0) {
    if (!readPcText(in["url"], out.pcValue, true)) return "invalid_action";
    // nur http:// oder https://; strncasecmp vergleicht die ersten n Zeichen ohne Groß/klein
    const char* url = out.pcValue.c_str();
    if (strncasecmp(url, "http://", 7) != 0 && strncasecmp(url, "https://", 8) != 0) return "invalid_action";
    out.type = ACTION_WEB;
    return nullptr;
  }
  if (strcmp(type, "system") == 0) {
    const char* op = in["op"].as<const char*>();
    if (op == nullptr) return "invalid_action";
    bool known = false;
    for (const char* allowed : SYSTEM_OPS) {
      if (strcmp(op, allowed) == 0) known = true;
    }
    if (!known) return "invalid_action";
    out.pcValue = op;
    // "line" nur bei "custom" (Pflicht); bei den anderen wird ein vorhandenes "line" ignoriert
    if (strcmp(op, "custom") == 0 && !readPcText(in["line"], out.pcExtra, true)) return "invalid_action";
    out.type = ACTION_SYSTEM;
    return nullptr;
  }
  return "unknown_type";
}

// Liest eine Aktion, die fehlen darf: fehlt sie, ist sie ohne Funktion.
// Liefert nullptr bei Erfolg, sonst den Fehlercode.
const char* readAction(JsonVariantConst v, Action& out) {
  if (v.isNull()) { out = {}; return nullptr; }
  return actionFromJson(v.as<JsonObjectConst>(), out);
}

// Prüft, ob ein Text eine gültige Kennung ist: genau 8 Hex-Zeichen.
// Schützt zugleich die Dateipfade (/p/<id>.json) vor fremden Zeichen wie "/" oder "..".
bool isValidId(const char* s) {
  if (s == nullptr || strlen(s) != ID_LEN) return false;
  for (uint8_t i = 0; i < ID_LEN; i++) {
    if (!isxdigit((unsigned char)s[i])) return false;
  }
  return true;
}

// Farbe als Hex-Text "#RRGGBB" lesen bzw. schreiben.
bool colorFromHex(const char* s, Color& c) {
  if (s == nullptr || strlen(s) != 7 || s[0] != '#') return false;
  for (uint8_t i = 1; i < 7; i++) {
    if (!isxdigit((unsigned char)s[i])) return false;
  }
  uint32_t v = strtoul(s + 1, nullptr, 16);   // Hex-Text → Zahl, z. B. "FF8000" → 0xFF8000
  c = {(uint8_t)(v >> 16), (uint8_t)(v >> 8), (uint8_t)v};
  return true;
}
void colorToHex(const Color& c, char* out) {   // out: mindestens 8 Zeichen
  snprintf(out, 8, "#%02X%02X%02X", c.r, c.g, c.b);
}

// Schreibt ein Profil im Format von /p/<id>.json in ein JSON-Objekt.
// Alle Tasten und Aktionen werden vollständig geschrieben.
void profileToJson(const Profile& p, JsonObject out) {
  out["id"]   = p.id;
  out["name"] = p.name;
  JsonObject keysObj = out["keys"].to<JsonObject>();
  for (uint8_t i = 0; i < KEY_COUNT; i++) {
    // Tastennummer 1–11 als Text-Schlüssel ("1", "2", …)
    JsonObject k = keysObj[String(i + 1)].to<JsonObject>();
    k["name"] = p.keys[i].name;
    actionToJson(p.keys[i].shortAct, k["short"].to<JsonObject>());
    actionToJson(p.keys[i].longAct,  k["long"].to<JsonObject>());
  }
  JsonObject enc = out["enc"].to<JsonObject>();
  actionToJson(p.enc.left,     enc["left"].to<JsonObject>());
  actionToJson(p.enc.right,    enc["right"].to<JsonObject>());
  actionToJson(p.enc.shortAct, enc["short"].to<JsonObject>());
  actionToJson(p.enc.longAct,  enc["long"].to<JsonObject>());
}

// Zählt die Zeichen eines UTF-8-Textes, nicht die Bytes. In UTF-8 belegt z. B. "ü" zwei Bytes;
// Folgebytes haben immer die Bitform 10xxxxxx und werden deshalb nicht mitgezählt.
size_t utf8Length(const char* s) {
  size_t n = 0;
  for (; *s != '\0'; s++) {
    if (((unsigned char)*s & 0xC0) != 0x80) n++;
  }
  return n;
}

// Liest einen Namen nach "out". Fehlt er, ist er leer; sonst muss er Text sein
// (invalid_profile) und darf höchstens maxChars Zeichen haben (name_too_long).
const char* readName(JsonVariantConst v, char* out, size_t outSize, uint8_t maxChars) {
  out[0] = '\0';
  if (v.isNull()) return nullptr;
  if (!v.is<const char*>()) return "invalid_profile";
  const char* s = v.as<const char*>();
  // zweite Bedingung: schützt den Puffer auch bei fehlerhaftem UTF-8
  if (utf8Length(s) > maxChars || strlen(s) >= outSize) return "name_too_long";
  strlcpy(out, s, outSize);
  return nullptr;
}

// Tastennummer als Text ("1"–"11") → Index 0–10, sonst -1.
int keyIndex(const char* s) {
  for (uint8_t i = 0; i < KEY_COUNT; i++) {
    char num[4];
    snprintf(num, sizeof(num), "%u", i + 1);
    if (strcmp(s, num) == 0) return i;
  }
  return -1;
}

// Liest und prüft ein Profil aus JSON in "out" (für put_profile und beim Laden).
// Fehlende Tasten, Anzeigenamen und Aktionen sind leer; der Profilname ist Pflicht.
// Unbekannte zusätzliche Felder werden ignoriert.
// Liefert nullptr bei Erfolg, sonst den Fehlercode.
const char* profileFromJson(JsonObjectConst in, Profile& out) {
  out = {};
  if (in.isNull()) return "invalid_profile";
  const char* id = in["id"];
  if (!isValidId(id)) return "invalid_profile";
  strlcpy(out.id, id, sizeof(out.id));
  const char* err = readName(in["name"], out.name, sizeof(out.name), PROFILE_NAME_MAX);
  if (err != nullptr) return err;
  if (out.name[0] == '\0') return "invalid_profile";   // leerer oder fehlender Profilname

  JsonVariantConst keysVar = in["keys"];
  if (!keysVar.isNull() && !keysVar.is<JsonObjectConst>()) return "invalid_profile";
  // Alle Einträge in "keys" durchgehen; JsonPairConst = Schlüssel + Wert
  for (JsonPairConst kv : keysVar.as<JsonObjectConst>()) {
    int i = keyIndex(kv.key().c_str());
    if (i < 0) return "invalid_key";         // z. B. "0" oder "12"
    JsonVariantConst k = kv.value();
    if (!k.is<JsonObjectConst>()) return "invalid_profile";
    err = readName(k["name"], out.keys[i].name, sizeof(out.keys[i].name), KEY_NAME_MAX);
    if (err == nullptr) err = readAction(k["short"], out.keys[i].shortAct);
    if (err == nullptr) err = readAction(k["long"], out.keys[i].longAct);
    if (err != nullptr) return err;
  }

  JsonVariantConst encVar = in["enc"];
  if (!encVar.isNull() && !encVar.is<JsonObjectConst>()) return "invalid_profile";
  JsonObjectConst enc = encVar.as<JsonObjectConst>();
  err = readAction(enc["left"], out.enc.left);
  if (err == nullptr) err = readAction(enc["right"], out.enc.right);
  if (err == nullptr) err = readAction(enc["short"], out.enc.shortAct);
  if (err == nullptr) err = readAction(enc["long"],  out.enc.longAct);
  return err;
}

// Schreibt die Einstellungen im Format von /settings.json in ein JSON-Objekt.
void settingsToJson(const Settings& s, JsonObject out) {
  out["v"]       = 2;
  out["long_ms"] = s.longMs;
  out["active"]  = s.active;
  JsonArray order = out["order"].to<JsonArray>();
  for (uint8_t i = 0; i < s.orderCount; i++) order.add(s.order[i]);
  JsonObject led = out["led"].to<JsonObject>();
  led["brightness"] = s.ledBrightness;
  JsonObject colors = led["colors"].to<JsonObject>();
  for (uint8_t i = 0; i < LED_COLOR_COUNT; i++) {
    char hex[8];
    colorToHex(s.ledColors[i], hex);
    colors[LED_COLOR_NAMES[i]] = hex;        // char-Puffer: ArduinoJson legt eine Kopie an
  }
}

// Liest und prüft die Einstellungen aus JSON in "out" (für put_settings und beim Laden).
// Alle Werte sind Pflicht: v (2), long_ms, order, led.brightness und alle fünf Farben.
// active nur mit withActive (beim Laden); put_settings ignoriert active.
// Liefert nullptr bei Erfolg, sonst den Fehlercode; "out" wird nur bei Erfolg geändert.
// Ob order genau die vorhandenen Profile enthält, prüft erst cmdPutSettings().
const char* settingsFromJson(JsonObjectConst in, Settings& out, bool withActive) {
  Settings s = {};
  if (in.isNull() || in["v"].as<int>() != 2) return "invalid_settings";

  if (!in["long_ms"].is<int>()) return "invalid_settings";
  int longMs = in["long_ms"];
  if (longMs < 200 || longMs > 2000 || longMs % 50 != 0) return "invalid_settings";
  s.longMs = longMs;

  if (withActive) {
    const char* active = in["active"];
    if (!isValidId(active)) return "invalid_settings";
    strlcpy(s.active, active, sizeof(s.active));
  }

  JsonArrayConst order = in["order"].as<JsonArrayConst>();
  if (order.isNull() || order.size() == 0 || order.size() > PROFILE_MAX) return "invalid_order";
  for (JsonVariantConst v : order) {
    const char* id = v.as<const char*>();
    if (!isValidId(id)) return "invalid_order";
    for (uint8_t j = 0; j < s.orderCount; j++) {          // keine doppelten Einträge
      if (strcmp(s.order[j], id) == 0) return "invalid_order";
    }
    strlcpy(s.order[s.orderCount++], id, ID_LEN + 1);
  }

  JsonObjectConst led = in["led"].as<JsonObjectConst>();
  if (!led["brightness"].is<int>()) return "invalid_settings";
  int brightness = led["brightness"];
  if (brightness < 5 || brightness > 100) return "invalid_settings";
  s.ledBrightness = brightness;
  for (uint8_t i = 0; i < LED_COLOR_COUNT; i++) {
    const char* hex = led["colors"][LED_COLOR_NAMES[i]].as<const char*>();
    if (!colorFromHex(hex, s.ledColors[i])) return "invalid_settings";   // fehlt oder falsch
  }

  out = s;
  return nullptr;
}

// ---------- Tastenzuordnung als JSON (/pins.json und Befehl "put_pins") ----------
// {"v":1,"keys":[10,3,…],"enc":{"a":7,"b":6,"sw":5}} – null = Stelle ohne Pin

// Ein Pin ins JSON: Nummer oder null
void pinToJson(uint8_t pin, JsonVariant out) {
  if (pin == PIN_NONE) out.set(nullptr);
  else out.set(pin);
}

void pinsToJson(const Pins& p, JsonObject out) {
  out["v"] = 1;
  JsonArray keysArr = out["keys"].to<JsonArray>();
  for (uint8_t i = 0; i < KEY_COUNT; i++) pinToJson(p.keys[i], keysArr.add<JsonVariant>());
  JsonObject e = out["enc"].to<JsonObject>();
  pinToJson(p.encA,  e["a"].to<JsonVariant>());
  pinToJson(p.encB,  e["b"].to<JsonVariant>());
  pinToJson(p.encSw, e["sw"].to<JsonVariant>());
}

// Liest einen Pin: null (oder fehlend) = PIN_NONE, sonst eine Nummer aus INPUT_PINS, die noch nicht vergeben ist.
// used: Bitmaske der schon vergebenen Pins (Bit n = GPIO n). Liefert false bei einem Fehler.
bool readPin(JsonVariantConst v, uint8_t& out, uint64_t& used) {
  out = PIN_NONE;
  if (v.isNull()) return true;
  if (!v.is<uint8_t>()) return false;
  uint8_t pin = v.as<uint8_t>();
  bool allowed = false;
  for (uint8_t i = 0; i < INPUT_PIN_COUNT; i++) {
    if (INPUT_PINS[i] == pin) allowed = true;
  }
  if (!allowed || (used & (1ULL << pin))) return false;
  used |= 1ULL << pin;
  out = pin;
  return true;
}

// Prüft eine Zuordnung und liest sie nach "out". Liefert nullptr oder "invalid_pins"; "out" wird nur bei
// Erfolg geändert. a und b gehören zusammen: beide gesetzt oder beide null.
const char* pinsFromJson(JsonObjectConst in, Pins& out) {
  Pins p;
  uint64_t used = 0;
  JsonArrayConst  keysArr = in["keys"].as<JsonArrayConst>();
  JsonObjectConst e       = in["enc"].as<JsonObjectConst>();
  if (in["v"] != 1 || keysArr.size() != KEY_COUNT || e.isNull()) return "invalid_pins";
  for (uint8_t i = 0; i < KEY_COUNT; i++) {
    if (!readPin(keysArr[i], p.keys[i], used)) return "invalid_pins";
  }
  if (!readPin(e["a"], p.encA, used) || !readPin(e["b"], p.encB, used) || !readPin(e["sw"], p.encSw, used)) {
    return "invalid_pins";
  }
  if ((p.encA == PIN_NONE) != (p.encB == PIN_NONE)) return "invalid_pins";
  out = p;
  return nullptr;
}

// ---------- Speichern und Laden (LittleFS) ----------
const char* SETTINGS_PATH   = "/settings.json";
const char* PROFILE_DIR     = "/p";
const char* PINS_PATH       = "/pins.json";     // gelernte Tastenzuordnung
const char* OLD_CONFIG_PATH = "/config.json";   // aus Version 0.1.0, wird beim Start einmalig übernommen
bool fsReady = false;                           // true, wenn LittleFS eingebunden werden konnte

// Pfad der Datei eines Profils, z. B. "/p/a1b2c3d4.json"
String profilePath(const char* id) {
  return String(PROFILE_DIR) + "/" + id + ".json";
}

// Schreibt ein JSON-Dokument in eine Datei. Liefert true bei Erfolg.
// Erst in eine Zwischendatei (<Pfad>.tmp) schreiben, dann umbenennen: Fällt beim
// Schreiben der Strom aus, bleibt die alte Datei unversehrt.
bool writeJsonFile(const String& path, JsonDocument& doc) {
  if (!fsReady) return false;
  String tmp = path + ".tmp";
  File f = LittleFS.open(tmp, "w");          // "w" = neu anlegen bzw. überschreiben
  if (!f) return false;
  size_t written = serializeJson(doc, f);    // JSON direkt in die Datei schreiben
  f.close();
  if (written == 0) return false;
  LittleFS.remove(path);                     // alte Datei entfernen (falls vorhanden)
  return LittleFS.rename(tmp, path);
}

// Liest eine JSON-Datei in "doc". Liefert false, wenn sie fehlt oder unlesbar ist.
bool readJsonFile(const String& path, JsonDocument& doc) {
  if (!fsReady || !LittleFS.exists(path)) return false;
  File f = LittleFS.open(path, "r");
  if (!f) return false;
  DeserializationError err = deserializeJson(doc, f);   // direkt aus der Datei lesen
  f.close();
  return !err;
}

bool saveSettings(const Settings& s) {
  JsonDocument doc;
  settingsToJson(s, doc.to<JsonObject>());
  return writeJsonFile(SETTINGS_PATH, doc);
}

bool saveProfile(const Profile& p) {
  if (fsReady && !LittleFS.exists(PROFILE_DIR)) LittleFS.mkdir(PROFILE_DIR);   // Ordner /p anlegen
  JsonDocument doc;
  profileToJson(p, doc.to<JsonObject>());
  return writeJsonFile(profilePath(p.id), doc);
}

// Lädt das Profil mit Kennung id aus /p/<id>.json nach "out". Liefert true bei Erfolg;
// "out" wird nur dann geändert.
bool loadProfile(const char* id, Profile& out) {
  JsonDocument doc;
  if (!readJsonFile(profilePath(id), doc)) return false;
  static Profile loaded;                     // static: zu groß für den Stack
  if (profileFromJson(doc.as<JsonObjectConst>(), loaded) != nullptr) return false;
  if (strcmp(loaded.id, id) != 0) return false;   // Kennung muss zum Dateinamen passen
  out = loaded;
  return true;
}

// Lädt die gelernte Tastenzuordnung. Fehlt die Datei oder ist sie fehlerhaft, bleiben alle Stellen ohne Pin.
void loadPins() {
  memset(&pins, PIN_NONE, sizeof(pins));   // jedes Byte = PIN_NONE (Pins besteht nur aus uint8_t)
  JsonDocument doc;
  if (!readJsonFile(PINS_PATH, doc)) return;
  if (pinsFromJson(doc.as<JsonObjectConst>(), pins) == nullptr) pinsLearned = true;
}

// Übernimmt die Belegung einer /config.json aus Version 0.1.0 in p: alte Belegung auf "short",
// "long" und Anzeigenamen leer. Kennung, Name und EC11 von p bleiben. Liefert true bei Erfolg.
bool migrateOldConfig(Profile& p) {
  JsonDocument doc;
  if (!readJsonFile(OLD_CONFIG_PATH, doc)) return false;
  JsonObjectConst keysObj = doc["keys"].as<JsonObjectConst>();
  if (keysObj.isNull()) return false;

  // Erst alles prüfen und in eine Kopie laden, dann übernehmen
  static Action loaded[KEY_COUNT];
  for (uint8_t i = 0; i < KEY_COUNT; i++) {
    if (readAction(keysObj[String(i + 1)], loaded[i]) != nullptr) return false;
  }
  for (uint8_t i = 0; i < KEY_COUNT; i++) {
    p.keys[i] = {};
    p.keys[i].shortAct = loaded[i];
  }
  return true;
}

// Notlösung: Testbelegung nur im Arbeitsspeicher, es wird nichts überschrieben.
void useFallback(const char* reason) {
  loadTestProfile(profile);
  defaultSettings(settings, profile.id);
  debugLog("[Config] %s – Testbelegung nur im RAM", reason);
}

// Lädt beim Start Einstellungen und aktives Profil:
//  1. /settings.json vorhanden → laden, dann das aktive Profil (ist es unlesbar,
//     das nächste lesbare aus order; nur im RAM, /settings.json bleibt unverändert)
//  2. sonst /config.json aus Version 0.1.0 als Profile1 übernehmen und danach löschen
//  3. sonst die Testbelegung als Profile1 anlegen
// In 2. und 3. werden /p/<id>.json und /settings.json sofort geschrieben.
void loadAll() {
  if (!fsReady) { useFallback("Dateisystem nicht verfügbar"); return; }

  if (LittleFS.exists(SETTINGS_PATH)) {
    JsonDocument doc;
    if (!readJsonFile(SETTINGS_PATH, doc) ||
        settingsFromJson(doc.as<JsonObjectConst>(), settings, true) != nullptr) {
      useFallback("/settings.json unlesbar");
      return;
    }
    // Suche beim aktiven Profil beginnen (steht es nicht in order, beim ersten)
    uint8_t start = 0;
    for (uint8_t i = 0; i < settings.orderCount; i++) {
      if (strcmp(settings.order[i], settings.active) == 0) start = i;
    }
    for (uint8_t k = 0; k < settings.orderCount; k++) {
      const char* id = settings.order[(start + k) % settings.orderCount];
      if (loadProfile(id, profile)) {
        if (strcmp(settings.active, id) != 0) {
          debugLog("[Config] Profil %s unlesbar – %s aktiv", settings.active, id);
          strlcpy(settings.active, id, sizeof(settings.active));
        }
        debugLog("[Config] Profil %s (%s) geladen", profile.name, profile.id);
        return;
      }
    }
    useFallback("kein Profil lesbar");
    return;
  }

  // Keine /settings.json: Profile1 aus /config.json oder aus der Testbelegung
  loadTestProfile(profile);
  bool hadOld = LittleFS.exists(OLD_CONFIG_PATH);
  if (!hadOld) {
    debugLog("[Config] keine Dateien – Testbelegung als Profile1");
  } else if (migrateOldConfig(profile)) {
    debugLog("[Config] /config.json als Profile1 übernommen");
  } else {
    debugLog("[Config] /config.json unlesbar – Testbelegung als Profile1");
  }
  defaultSettings(settings, profile.id);
  if (saveProfile(profile) && saveSettings(settings)) {
    if (hadOld) LittleFS.remove(OLD_CONFIG_PATH);   // erst nach erfolgreichem Schreiben löschen
    debugLog("[Config] Profil %s gespeichert", profile.id);
  } else {
    debugLog("[Config] Speichern fehlgeschlagen – Belegung nur im RAM");
  }
}

// Aktion profile_next: zum nächsten Profil in order, nach dem letzten wieder zum ersten.
// Unlesbare Profile werden übersprungen; ist kein anderes lesbar (oder gibt es nur eins), bleibt
// das bisherige. Das neue aktive Profil wird sofort in /settings.json gespeichert, damit es auch
// nach einem Neustart gilt. Danach 1 s Profilanzeige an der Position des (neuen) Profils.
void switchToNextProfile() {
  uint8_t current = 0;
  for (uint8_t i = 0; i < settings.orderCount; i++) {
    if (strcmp(settings.order[i], settings.active) == 0) current = i;
  }
  for (uint8_t k = 1; k < settings.orderCount; k++) {
    uint8_t idx = (current + k) % settings.orderCount;
    if (loadProfile(settings.order[idx], profile)) {   // ändert profile nur bei Erfolg
      strlcpy(settings.active, settings.order[idx], sizeof(settings.active));
      if (!saveSettings(settings)) debugLog("[Profil] aktives Profil nicht gespeichert");
      debugLog("[Profil] %s (%s) aktiv", profile.name, profile.id);
      JsonDocument ev;
      ev["event"]  = "profile";
      ev["active"] = settings.active;
      sendEvent(ev);
      showProfileLed(idx);
      return;
    }
    debugLog("[Profil] %s unlesbar – übersprungen", settings.order[idx]);
  }
  debugLog("[Profil] kein anderes Profil – bleibt");
  showProfileLed(current);
}

// Ist Studio verbunden? Ja, wenn das letzte "moin" weniger als STUDIO_TIMEOUT_MS her ist.
bool studioConnected() {
  return moinReceived && (millis() - lastMoinAt < STUDIO_TIMEOUT_MS);
}

// Der Core bestätigt eine neue Firmware sonst von sich aus, noch vor setup() – dann gäbe es keinen
// Rückfall auf die alte. "true" schaltet das ab, bestätigt wird erst in confirmFirmware().
// extern "C" ist nötig, weil der Core die Funktion in einer C-Datei vorgibt: Ohne den Zusatz hätte sie
// für den Linker einen anderen Namen und bliebe wirkungslos.
extern "C" bool verifyRollbackLater() { return true; }

// Stellt beim Start fest, ob diese Firmware nach einem Update noch auf Probe läuft. Dann nimmt der
// Bootloader beim nächsten Start wieder die alte, falls sie bis dahin nicht bestätigt ist.
// Nach dem Flashen über die Arduino IDE gibt es keine Probe.
void checkFirmwareTrial() {
  esp_ota_img_states_t state;
  fwOnTrial = esp_ota_get_state_partition(esp_ota_get_running_partition(), &state) == ESP_OK
              && state == ESP_OTA_IMG_PENDING_VERIFY;
}

// Bestätigt die Firmware, falls sie auf Probe läuft. Aufgerufen beim ersten "moin" nach dem Start:
// Dann ist bewiesen, dass sie startet und mit Studio sprechen kann.
void confirmFirmware() {
  const char* slot = esp_ota_get_running_partition()->label;   // Programmbereich: "app0" oder "app1"
  if (!fwOnTrial) {
    debugLog("[Firmware] %s in %s, bestätigt", FW_VERSION, slot);
  } else if (esp_ota_mark_app_valid_cancel_rollback() == ESP_OK) {
    fwOnTrial = false;
    debugLog("[Firmware] %s in %s, war auf Probe – jetzt bestätigt", FW_VERSION, slot);
  } else {
    debugLog("[Firmware] Bestätigen fehlgeschlagen – weiter auf Probe");
  }
}

// Befehl "moin": Lebenszeichen von Studio. Antwort {"ok":true,"reply":"moin"}.
// Das erste nach dem Start bestätigt eine neue Firmware (klappt das nicht, versucht es jedes weitere).
void cmdMoin() {
  if (!moinReceived || fwOnTrial) confirmFirmware();
  moinReceived = true;
  lastMoinAt   = millis();
  JsonDocument resp;
  resp["ok"]    = true;
  resp["reply"] = "moin";
  sendResponse(resp);
}

// Befehl "get_settings": Einstellungen zurückgeben.
// Aufbau: {"ok":true,"settings":{"v":2,"long_ms":500,"active":"…","order":[…],"led":{…}}}
void cmdGetSettings() {
  JsonDocument resp;
  resp["ok"] = true;
  settingsToJson(settings, resp["settings"].to<JsonObject>());
  sendResponse(resp);
}

// Befehl "get_profile": ein Profil zurückgeben. Aufbau: {"ok":true,"profile":{…}}
//  - aktives Profil: aus dem Arbeitsspeicher (gilt auch für die Notlösung ohne Dateien)
//  - andere Profile: Datei /p/<id>.json wird unverändert durchgereicht, ohne sie in den
//    Speicher zu laden (ein Profil mit vielen Texten kann groß werden). Die Datei ist
//    einzeilig, weil serializeJson keine Zeilenumbrüche schreibt.
void cmdGetProfile(JsonDocument& req) {
  const char* id = req["id"];
  if (!isValidId(id)) { sendError("unknown_profile"); return; }

  if (strcmp(id, profile.id) == 0) {
    JsonDocument resp;
    resp["ok"] = true;
    profileToJson(profile, resp["profile"].to<JsonObject>());
    sendResponse(resp);
    return;
  }

  String path = profilePath(id);
  if (!fsReady || !LittleFS.exists(path)) { sendError("unknown_profile"); return; }
  File f = LittleFS.open(path, "r");
  if (!f) { sendError("unknown_profile"); return; }
  Serial.print("{\"ok\":true,\"profile\":");
  uint8_t buf[256];
  size_t n;
  while ((n = f.read(buf, sizeof(buf))) > 0) Serial.write(buf, n);   // in Stücken kopieren
  f.close();
  Serial.println("}");
}

// Schickt die Erfolgsantwort {"ok":true}.
void sendOk() {
  JsonDocument resp;
  resp["ok"] = true;
  sendResponse(resp);
}

// Position einer Kennung in settings.order, -1 wenn nicht vorhanden.
int orderIndex(const char* id) {
  for (uint8_t i = 0; i < settings.orderCount; i++) {
    if (strcmp(settings.order[i], id) == 0) return i;
  }
  return -1;
}

// Befehl "put_profile": Profil ersetzen bzw. bei neuer Kennung anlegen und hinten an order hängen.
// Schreiben ist zugleich Speichern. Ist es das aktive Profil, gilt es sofort.
void cmdPutProfile(JsonDocument& req) {
  JsonVariantConst pv = req["profile"];
  if (!pv.is<JsonObjectConst>()) { sendError("invalid_profile"); return; }
  static Profile parsed;                     // static: zu groß für den Stack
  const char* err = profileFromJson(pv.as<JsonObjectConst>(), parsed);
  if (err != nullptr) { sendError(err); return; }

  bool isNew = orderIndex(parsed.id) < 0;
  if (isNew && settings.orderCount >= PROFILE_MAX) { sendError("too_many_profiles"); return; }

  if (!saveProfile(parsed)) { sendError("storage_failed"); return; }
  if (isNew) {
    Settings s = settings;                   // erst die Kopie ändern und speichern, dann übernehmen
    strlcpy(s.order[s.orderCount++], parsed.id, ID_LEN + 1);
    if (!saveSettings(s)) { sendError("storage_failed"); return; }
    settings = s;
  }
  if (strcmp(parsed.id, settings.active) == 0) profile = parsed;   // aktives Profil neu laden

  debugLog("[Config] Profil %s %s", parsed.id, isNew ? "angelegt" : "gespeichert");
  sendOk();
}

// Befehl "put_settings": long_ms, order und led schreiben; active wird ignoriert.
void cmdPutSettings(JsonDocument& req) {
  Settings s;
  const char* err = settingsFromJson(req["settings"].as<JsonObjectConst>(), s, false);
  if (err != nullptr) { sendError(err); return; }

  // order muss genau die vorhandenen Profile enthalten (doppelte prüft schon settingsFromJson)
  if (s.orderCount != settings.orderCount) { sendError("invalid_order"); return; }
  for (uint8_t i = 0; i < s.orderCount; i++) {
    if (orderIndex(s.order[i]) < 0) { sendError("invalid_order"); return; }
  }

  strlcpy(s.active, settings.active, sizeof(s.active));   // aktives Profil wechselt nur am Pad
  if (!saveSettings(s)) { sendError("storage_failed"); return; }
  settings = s;
  // LED-Farben sofort neu berechnen und den aktuellen Zustand neu zeichnen
  // (eine laufende Profilanzeige endet ohnehin gleich und zeichnet dann neu)
  updateLedColors();
  if (!profileShowing && !ledTestRunning && !errorShowing) setStateLeds(shownState);

  debugLog("[Config] Einstellungen gespeichert");
  sendOk();
}

// Befehl "delete_profile": Profil löschen und aus order entfernen.
// War es aktiv, wird das erste Profil in order aktiv.
// Reihenfolge: erst /settings.json schreiben, dann die Profildatei löschen. Bricht dazwischen
// der Strom ab, bleibt höchstens eine überflüssige Datei liegen; order zeigt nie auf eine fehlende.
void cmdDeleteProfile(JsonDocument& req) {
  const char* id = req["id"];
  int idx = isValidId(id) ? orderIndex(id) : -1;
  if (idx < 0) { sendError("unknown_profile"); return; }
  if (settings.orderCount == 1) { sendError("last_profile"); return; }

  Settings s = settings;
  for (uint8_t i = idx; i + 1 < s.orderCount; i++) {   // nachfolgende Einträge eins nach vorne
    strlcpy(s.order[i], s.order[i + 1], ID_LEN + 1);
  }
  s.orderCount--;

  bool wasActive = strcmp(id, s.active) == 0;
  static Profile next;                       // neues aktives Profil, falls nötig
  if (wasActive) {
    strlcpy(s.active, s.order[0], sizeof(s.active));
    if (!loadProfile(s.active, next)) { sendError("storage_failed"); return; }
  }

  if (!saveSettings(s)) { sendError("storage_failed"); return; }
  settings = s;
  if (wasActive) profile = next;
  LittleFS.remove(profilePath(id));

  debugLog("[Config] Profil %s gelöscht", id);
  if (wasActive) debugLog("[Config] Profil %s (%s) aktiv", profile.name, profile.id);
  sendOk();
}

// Befehl "run": Aktion testen. Das Pad führt sie aus wie bei einem Tastendruck.
// Aufbau: {"cmd":"run","action":{…}} – erlaubt sind shortcut, text und media.
//  - Fehler im Aufbau wie bei put_profile: invalid_action, unknown_type, text_too_long
//  - none und profile_next: invalid_action (nichts zu testen bzw. Profilwechsel nicht testbar)
//  - app, web, system: invalid_action (PC-Aktionen testet Studio selbst)
// Erst antworten, dann ausführen: Ein langer Text dauert über eine Sekunde, Studio wartet so nicht
// darauf. Den Countdown vor dem Test macht Studio. Geht auch ohne verbundenes Studio
// (serieller Monitor).
void cmdRun(JsonDocument& req) {
  JsonVariantConst v = req["action"];
  if (!v.is<JsonObjectConst>()) { sendError("invalid_action"); return; }
  Action a;
  const char* err = actionFromJson(v.as<JsonObjectConst>(), a);
  if (err) { sendError(err); return; }
  if (a.type != ACTION_SHORTCUT && a.type != ACTION_TEXT && a.type != ACTION_MEDIA) {
    sendError("invalid_action");
    return;
  }
  sendOk();
  runAction(a);
  debugLog("[Test] %s ausgeführt", v["type"].as<const char*>());
}

// Befehl "debug": Debug-Ausgaben an ("on":true) oder aus ("on":false), gilt bis zum nächsten
// Start. Fehlt "on" oder ist es kein true/false: invalid_value.
void cmdDebug(JsonDocument& req) {
  if (!req["on"].is<bool>()) { sendError("invalid_value"); return; }
  debugOn = req["on"].as<bool>();
  sendOk();
}

// Befehl "led_test": LED-Test starten; ein erneuter Befehl beginnt von vorn.
// Antwortet sofort, der Test läuft danach ca. 2,1 s in loop().
void cmdLedTest() {
  startLedTest();
  sendOk();
  debugLog("[LED] Test gestartet");
}

// Befehl "error": Fehleranzeige für code 1–ERROR_CODE_MAX starten; ein erneuter Befehl beginnt von
// vorn. Studio schickt {"cmd":"error","code":2}, wenn eine PC-Aktion fehlschlägt. Antwortet sofort,
// die Anzeige läuft danach ca. 1,2 s in loop(). code fehlt, ist keine Zahl oder außerhalb: invalid_value.
void cmdError(JsonDocument& req) {
  if (!req["code"].is<int>()) { sendError("invalid_value"); return; }
  int code = req["code"];
  if (code < 1 || code > ERROR_CODE_MAX) { sendError("invalid_value"); return; }
  startErrorLeds(code);
  sendOk();
  debugLog("[LED] Fehler %d angezeigt", code);
}

// Startet das Pad neu. Vorher die Antwort noch vollständig senden und dem PC Zeit geben, sie abzuholen.
void restartPad() {
  Serial.flush();
  delay(200);
  ESP.restart();
}

// Beendet ein laufendes Update, ohne umzuschalten, und gibt Tasten und EC11 wieder frei.
// Der halb beschriebene Bereich schadet nicht: Gestartet wird weiter die laufende Firmware.
void stopFwUpdate(const char* reason) {
  if (Update.isRunning()) Update.abort();
  fwUpdating = false;
  resetEncoder();                            // Drehungen während der Sperre verwerfen
  debugLog("[Firmware] Update abgebrochen – %s", reason);
}

// Befehl "fw_begin": Update beginnen. Aufbau: {"cmd":"fw_begin","size":612345} – Größe der Datei in Bytes.
//  - size fehlt, ist 0 oder größer als der Programmbereich: invalid_value
//  - Studio nicht verbunden (kein "moin") oder kein Speicher: update_failed
// Ein schon laufendes Update beginnt von vorn.
void cmdFwBegin(JsonDocument& req) {
  const esp_partition_t* target = esp_ota_get_next_update_partition(NULL);   // der unbenutzte Bereich
  if (target == nullptr) { sendError("update_failed"); return; }
  if (!req["size"].is<uint32_t>()) { sendError("invalid_value"); return; }
  uint32_t size = req["size"];
  if (size == 0 || size > target->size) { sendError("invalid_value"); return; }
  if (!studioConnected()) { sendError("update_failed"); return; }

  if (Update.isRunning()) Update.abort();
  learning   = false;                        // ein Update beendet den Lernmodus
  fwUpdating = Update.begin(size, U_FLASH);  // U_FLASH: Programm (nicht Dateisystem)
  fwReceived = 0;
  if (!fwUpdating) { sendError("update_failed"); return; }
  debugLog("[Firmware] Update beginnt: %lu Bytes nach %s", (unsigned long)size, target->label);
  sendOk();
}

// Befehl "fw_data": einen Block schreiben. Aufbau: {"cmd":"fw_data","offset":0,"data":"<Base64>"}
//  - offset passt nicht zu den bisher empfangenen Bytes, data fehlt, ist kein Base64 oder zu lang:
//    invalid_value (das Update läuft weiter, Studio kann den richtigen Block schicken)
//  - kein Update begonnen oder Schreiben fehlgeschlagen: update_failed (Update beendet)
void cmdFwData(JsonDocument& req) {
  if (!fwUpdating) { sendError("update_failed"); return; }
  const char* data = req["data"];
  if (data == nullptr || !req["offset"].is<uint32_t>() || req["offset"].as<uint32_t>() != fwReceived) {
    sendError("invalid_value");
    return;
  }
  static uint8_t block[FW_BLOCK_MAX];        // static: zu groß für den Stack
  size_t len = 0;                            // Anzahl der dekodierten Bytes
  if (mbedtls_base64_decode(block, sizeof(block), &len, (const unsigned char*)data, strlen(data)) != 0
      || len == 0) {
    sendError("invalid_value");
    return;
  }
  if (Update.write(block, len) != len) {     // auch: mehr Bytes als bei fw_begin angekündigt
    stopFwUpdate(Update.errorString());
    sendError("update_failed");
    return;
  }
  fwReceived += len;
  sendOk();
}

// Befehl "fw_end": Update abschließen. Update.end() prüft, ob alles angekommen und das Abbild gültig ist
// (Prüfsumme in der Firmware-Datei), und schaltet erst dann um. Danach Neustart in die neue Firmware, die
// bis zum ersten "moin" auf Probe läuft. Sonst update_failed, die laufende Firmware bleibt.
void cmdFwEnd() {
  if (!fwUpdating) { sendError("update_failed"); return; }
  if (!Update.end()) {
    stopFwUpdate(Update.errorString());
    sendError("update_failed");
    return;
  }
  debugLog("[Firmware] Update vollständig – Neustart");
  sendOk();
  restartPad();
}

// Beendet den Lernmodus; Tasten und EC11 lösen wieder aus.
void stopLearning() {
  learning = false;
  resetEncoder();                            // Drehungen im Lernmodus verwerfen
  debugLog("[Lernen] beendet");
}

// Lernmodus: beobachtet alle INPUT_PINS und meldet jede entprellte Pegeländerung an Studio.
void handleLearning() {
  for (uint8_t i = 0; i < INPUT_PIN_COUNT; i++) {
    LearnPin& p = learnPins[i];
    bool reading = digitalRead(INPUT_PINS[i]);
    if (reading != p.lastRead) {
      p.lastRead  = reading;
      p.changedAt = millis();
    }
    if (reading != p.stable && millis() - p.changedAt >= LEARN_DEBOUNCE_MS) {
      p.stable = reading;
      sendPinEvent(INPUT_PINS[i], reading == LOW);
    }
  }
}

// Befehl "learn": Lernmodus an ("on":true) oder aus ("on":false). Fehlt "on" oder ist es kein true/false:
// invalid_value; während eines Firmware-Updates ebenso. Endet auch, wenn 3 s kein "moin" kommt.
void cmdLearn(JsonDocument& req) {
  if (!req["on"].is<bool>() || fwUpdating) { sendError("invalid_value"); return; }
  bool on = req["on"].as<bool>();
  if (on) {
    // Ausgangslage merken: Gemeldet werden nur Änderungen, nicht was beim Start schon gedrückt ist
    for (uint8_t i = 0; i < INPUT_PIN_COUNT; i++) {
      bool level = digitalRead(INPUT_PINS[i]);
      learnPins[i] = {level, level, millis()};
    }
    learning = true;
    debugLog("[Lernen] gestartet");
  } else if (learning) {
    stopLearning();
  }
  sendOk();
}

// Befehl "put_pins": gelernte Tastenzuordnung prüfen und in /pins.json speichern. Danach startet das Pad neu,
// damit sie gilt (der Zähler des EC11 wird nur beim Start eingerichtet).
// Fehler: invalid_pins (Aufbau, Pin nicht erlaubt oder doppelt), storage_failed.
void cmdPutPins(JsonDocument& req) {
  Pins p;
  const char* err = pinsFromJson(req["pins"].as<JsonObjectConst>(), p);
  if (err != nullptr) { sendError(err); return; }
  JsonDocument doc;
  pinsToJson(p, doc.to<JsonObject>());
  if (!writeJsonFile(PINS_PATH, doc)) { sendError("storage_failed"); return; }
  debugLog("[Pins] Zuordnung gespeichert – Neustart");
  sendOk();
  restartPad();
}

// Wertet eine komplette Zeile aus und ruft den passenden Befehl auf.
void handleLine(const char* line) {
  JsonDocument req;
  DeserializationError err = deserializeJson(req, line);  // Text → JSON-Objekt
  if (err) {
    sendError("invalid_json");
    return;
  }
  const char* cmd = req["cmd"];  // nullptr, wenn "cmd" fehlt oder kein Text ist
  if (cmd == nullptr) {
    sendError("missing_cmd");
  } else if (strcmp(cmd, "info") == 0) {
    cmdInfo();
  } else if (strcmp(cmd, "get_settings") == 0) {
    cmdGetSettings();
  } else if (strcmp(cmd, "get_profile") == 0) {
    cmdGetProfile(req);
  } else if (strcmp(cmd, "put_settings") == 0) {
    cmdPutSettings(req);
  } else if (strcmp(cmd, "put_profile") == 0) {
    cmdPutProfile(req);
  } else if (strcmp(cmd, "delete_profile") == 0) {
    cmdDeleteProfile(req);
  } else if (strcmp(cmd, "moin") == 0) {
    cmdMoin();
  } else if (strcmp(cmd, "run") == 0) {
    cmdRun(req);
  } else if (strcmp(cmd, "debug") == 0) {
    cmdDebug(req);
  } else if (strcmp(cmd, "led_test") == 0) {
    cmdLedTest();
  } else if (strcmp(cmd, "error") == 0) {
    cmdError(req);
  } else if (strcmp(cmd, "fw_begin") == 0) {
    cmdFwBegin(req);
  } else if (strcmp(cmd, "fw_data") == 0) {
    cmdFwData(req);
  } else if (strcmp(cmd, "fw_end") == 0) {
    cmdFwEnd();
  } else if (strcmp(cmd, "learn") == 0) {
    cmdLearn(req);
  } else if (strcmp(cmd, "put_pins") == 0) {
    cmdPutPins(req);
  } else {
    sendError("unknown_cmd");
  }
}

// Liest alle anstehenden Zeichen und verarbeitet jede vollständige Zeile.
void handleSerial() {
  while (Serial.available() > 0) {
    char c = (char)Serial.read();
    if (c == '\r') continue;               // Windows-Zeilenende: '\r' ignorieren
    if (c == '\n') {                       // Zeile komplett
      if (lineOverflow) {
        sendError("line_too_long");
      } else if (lineLen > 0) {
        lineBuf[lineLen] = '\0';           // Text abschließen
        handleLine(lineBuf);
      }
      lineLen = 0;
      lineOverflow = false;
      continue;
    }
    if (lineLen < PROTO_LINE_MAX) {
      lineBuf[lineLen++] = c;
    } else {
      lineOverflow = true;                 // Rest der Zeile verwerfen, Fehler beim Zeilenende
    }
  }
}

// ---------------------------------------------------------------------------

void setup() {
  checkFirmwareTrial();   // neue Firmware nach einem Update? Bestätigt wird beim ersten "moin"

  // Alle Pins für Tasten und EC11: interner Pull-up, aktiv low. Auch die ohne Zuordnung, sonst hätten sie
  // beim Lernen keinen festen Pegel.
  for (uint8_t i = 0; i < INPUT_PIN_COUNT; i++) pinMode(INPUT_PINS[i], INPUT_PULLUP);

  // Dateisystem einbinden. "true": beim allerersten Start wird der Bereich formatiert.
  fsReady = LittleFS.begin(true);
  loadPins();        // Tastenzuordnung (/pins.json)
  loadAll();         // Einstellungen und aktives Profil laden (siehe loadAll())

  // Tasten T1–T11 und EC11-Knopf mit ihren Pins verbinden
  for (uint8_t i = 0; i < KEY_COUNT; i++) keys[i] = {pins.keys[i], HIGH, HIGH, 0};
  encButton = {pins.encSw, HIGH, HIGH, 0};

  // EC11 am Hardware-Zähler: interne Pull-ups, volle Quadratur-Auswertung (4 Schritte pro Raste)
  if (pins.encA != PIN_NONE) {   // A und B sind immer beide gesetzt oder beide leer
    ESP32Encoder::useInternalWeakPullResistors = puType::up;
    // Reihenfolge B, A: so zählt die Library bei Rechtsdrehung aufwärts (getestet)
    encoder.attachFullQuad(pins.encB, pins.encA);
    encoder.setFilter(1023);     // Hardware-Filter gegen Prellen (maximaler Wert)
    encAttached = true;
  }
  resetEncoder();

  // LED-Leiste starten; Startanzeige: kurz in der Farbe "boot" (Standard weiß, zugleich LED-Test)
  updateLedColors();
  strip.begin();
  setLeds(ledStateColors[LED_BOOT]);
  delay(START_FLASH_MS);

  // USB starten: HID (Tastatur + Medienbefehle) + serielle Schnittstelle (CDC)
  Keyboard.begin();
  ConsumerControl.begin();
  USB.begin();              // schadet nicht, falls der Core USB schon gestartet hat
  Serial.begin(115200);     // Baudrate ist bei USB-CDC ohne Bedeutung

  usbState = readUsbState();
  showState(usbState);      // Anfangszustand anzeigen
  shownState = usbState;
}

void loop() {
  // 1) USB-Zustand abfragen; "Studio verbunden" nur, wenn der PC das Pad eingebunden hat.
  //    LEDs nur bei Änderung neu setzen. Während Profilanzeige, LED-Test und Fehleranzeige bleiben die LEDs,
  //    wie sie sind; danach wird der aktuelle Zustand wieder angezeigt.
  usbState = readUsbState();
  UsbState displayState = usbState;
  if (usbState == USB_MOUNTED && studioConnected()) displayState = USB_STUDIO;
  if (ledTestRunning) {
    if (!updateLedTest()) {                                       // LED-Test zu Ende
      setStateLeds(displayState);
      if (displayState != shownState) showState(displayState);   // inzwischen geändert: melden
      shownState = displayState;
    }
  } else if (errorShowing) {
    if (!updateErrorLeds()) {                                     // Fehleranzeige zu Ende
      setStateLeds(displayState);
      if (displayState != shownState) showState(displayState);   // inzwischen geändert: melden
      shownState = displayState;
    }
  } else if (profileShowing) {
    if (millis() - profileShownAt >= PROFILE_SHOW_MS) {
      profileShowing = false;
      setStateLeds(displayState);
      if (displayState != shownState) showState(displayState);   // inzwischen geändert: melden
      shownState = displayState;
    }
  } else if (displayState != shownState) {
    showState(displayState);
    shownState = displayState;
  }

  // 2) Firmware-Update: kommt 3 s kein "moin", abbrechen und normal weiterarbeiten
  //    (ebenso der Lernmodus)
  if (fwUpdating && !studioConnected()) stopFwUpdate("Studio nicht verbunden");
  if (learning && !studioConnected()) stopLearning();

  // Im Lernmodus nur Pegel melden; während eines Updates sind Tasten und EC11 gesperrt
  if (learning) {
    handleLearning();
  } else if (!fwUpdating) {
    // 3) EC11 drehen → Aktion für links/rechts
    handleEncoder();

    // 4) EC11 drücken → kurz/lang
    handleButton(encButton, profile.enc.shortAct, profile.enc.longAct, "[EC11]", 0);

    // 5) Tasten T1–T11 → kurz/lang aus dem aktiven Profil
    for (uint8_t i = 0; i < KEY_COUNT; i++) {
      char name[12];
      snprintf(name, sizeof(name), "[Taste] T%d", i + 1);
      handleButton(keys[i], profile.keys[i].shortAct, profile.keys[i].longAct, name, i + 1);
    }
  }

  // 6) Befehle von Studio (bzw. vom seriellen Monitor)
  handleSerial();

  delay(1);  // CPU kurz freigeben
}
