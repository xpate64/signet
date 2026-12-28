/*
 * Signet – Hardware-Test (Hilfssketch, kein Teil der Firmware)
 *
 * Prüft die gelötete Hardware:
 *  - Tasten T1–T11: Meldung bei Drücken und Loslassen
 *  - EC11: Drehung mit Richtung und Zähler, Knopf
 *  - LED-Leiste (GPIO 43): beim Öffnen des seriellen Monitors läuft jede LED
 *    einzeln in Rot, Grün und Blau durch, danach leuchten alle schwach weiß
 *
 * Benötigt die Library "Adafruit NeoPixel" (Bibliotheksverwalter).
 * Board-Einstellungen wie bei signet.ino.
 */

#include <Adafruit_NeoPixel.h>  // Ansteuerung von WS2812B-LEDs

// ---------- Pinbelegung (Verdrahtung des ersten Pads, siehe docs/nachbau.md) ----------
// Index 0 = T1 … Index 10 = T11
const uint8_t KEY_PINS[] = {10, 3, 4, 9, 13, 2, 8, 12, 1, 44, 11};
const uint8_t KEY_COUNT  = sizeof(KEY_PINS) / sizeof(KEY_PINS[0]);

const uint8_t PIN_ENC_A   = 7;   // schaltet bei Rechtsdrehung zuerst
const uint8_t PIN_ENC_B   = 6;
const uint8_t PIN_ENC_SW  = 5;   // Knopf des EC11
const uint8_t PIN_LED_DIN = 43;  // Datenleitung der LED-Leiste (TX)
const uint8_t LED_COUNT   = 8;

// ---------- LED-Leiste ----------
// NEO_GRB: übliche Farbreihenfolge der WS2812B. Stimmen die Farben im Test nicht,
// liegt es an dieser Angabe.
Adafruit_NeoPixel strip(LED_COUNT, PIN_LED_DIN, NEO_GRB + NEO_KHZ800);
const uint8_t LED_LEVEL = 20;      // Helligkeit je Farbkanal (0–255), bewusst niedrig
const uint16_t LED_STEP_MS = 150;  // Anzeigedauer je LED und Farbe im Lauftest

// ---------- Entprellung (Tasten und EC11-Knopf) ----------
const uint32_t DEBOUNCE_MS = 5;
const uint8_t  BTN_COUNT = KEY_COUNT + 1;   // 11 Tasten + EC11-Knopf (letzter Eintrag)
bool     btnStable[BTN_COUNT];              // entprellter Pegel (HIGH = losgelassen)
bool     btnLastRead[BTN_COUNT];            // letzter roher Messwert
uint32_t btnChangedAt[BTN_COUNT];           // Zeitpunkt der letzten Änderung

// Liefert den GPIO zu einem Eintrag (0–10 = T1–T11, 11 = EC11-Knopf)
uint8_t btnPin(uint8_t i) { return i < KEY_COUNT ? KEY_PINS[i] : PIN_ENC_SW; }

// ---------- EC11-Auswertung ----------
// Quadratur-Tabelle: Index = (alter Zustand << 2) | neuer Zustand, Zustand = (A << 1) | B.
// Gültige Schritte liefern +1 oder -1, ungültige (Prellen, Sprünge) 0.
const int8_t QDEC[16] = {0, -1, 1, 0, 1, 0, 0, -1, -1, 0, 0, 1, 0, 1, -1, 0};
uint8_t encState = 3;      // Ruhelage: A und B offen (HIGH) – laut Pin-Finder
int8_t  encAcc   = 0;      // Teilschritte seit der letzten Raste
long    encCount = 0;      // Zähler über alle Rasten (rechts +, links -)
const int8_t STEPS_PER_DETENT = 4;  // laut Pin-Finder: voller Zyklus pro Raste

bool monitorWasOpen = false;

// ---------------------------------------------------------------------------

// LED-Lauftest: jede LED einzeln in Rot, Grün, Blau, danach alle schwach weiß.
void runLedTest() {
  Serial.println("[LED] Lauftest: jede LED einzeln Rot -> Grün -> Blau");
  const uint32_t colors[3] = {
    strip.Color(LED_LEVEL, 0, 0),   // Rot
    strip.Color(0, LED_LEVEL, 0),   // Grün
    strip.Color(0, 0, LED_LEVEL)    // Blau
  };
  for (uint8_t c = 0; c < 3; c++) {
    for (uint8_t i = 0; i < LED_COUNT; i++) {
      strip.clear();
      strip.setPixelColor(i, colors[c]);
      strip.show();
      delay(LED_STEP_MS);
    }
  }
  strip.fill(strip.Color(LED_LEVEL / 2, LED_LEVEL / 2, LED_LEVEL / 2));  // alle schwach weiß
  strip.show();
  Serial.println("[LED] fertig – jetzt sollten alle 8 schwach weiß leuchten");
}

// Wertet den EC11 aus. Wird in jedem loop()-Durchlauf aufgerufen.
void readEncoder() {
  uint8_t newState = (digitalRead(PIN_ENC_A) << 1) | digitalRead(PIN_ENC_B);
  if (newState == encState) return;

  encAcc += QDEC[(encState << 2) | newState];
  encState = newState;

  if (newState == 3) {                     // zurück in der Ruhelage → Raste auswerten
    if (encAcc >= STEPS_PER_DETENT) {
      encCount++;
      Serial.printf("[EC11] rechts  (Zähler %ld)\n", encCount);
    } else if (encAcc <= -STEPS_PER_DETENT) {
      encCount--;
      Serial.printf("[EC11] links   (Zähler %ld)\n", encCount);
    }
    encAcc = 0;                            // halbe Drehungen verwerfen
  }
}

// Liest Tasten und EC11-Knopf, entprellt und meldet Änderungen.
void readButtons() {
  for (uint8_t i = 0; i < BTN_COUNT; i++) {
    bool reading = digitalRead(btnPin(i));
    if (reading != btnLastRead[i]) {        // Pegel geändert → Zeit neu starten
      btnLastRead[i]  = reading;
      btnChangedAt[i] = millis();
    }
    if (millis() - btnChangedAt[i] >= DEBOUNCE_MS && reading != btnStable[i]) {
      btnStable[i] = reading;               // lange genug stabil → übernehmen
      const char* action = (reading == LOW) ? "gedrückt" : "losgelassen";
      if (i < KEY_COUNT) {
        Serial.printf("[Taste] T%d %s (GPIO %d)\n", i + 1, action, btnPin(i));
      } else {
        Serial.printf("[EC11] Knopf %s (GPIO %d)\n", action, btnPin(i));
      }
    }
  }
}

// ---------------------------------------------------------------------------

void setup() {
  // Alle Eingänge mit internem Pull-up (aktiv low)
  for (uint8_t i = 0; i < BTN_COUNT; i++) pinMode(btnPin(i), INPUT_PULLUP);
  pinMode(PIN_ENC_A, INPUT_PULLUP);
  pinMode(PIN_ENC_B, INPUT_PULLUP);
  delay(10);  // Pull-ups einschwingen lassen

  for (uint8_t i = 0; i < BTN_COUNT; i++) {
    btnStable[i]    = digitalRead(btnPin(i));
    btnLastRead[i]  = btnStable[i];
    btnChangedAt[i] = 0;
  }
  encState = (digitalRead(PIN_ENC_A) << 1) | digitalRead(PIN_ENC_B);

  strip.begin();   // LED-Leiste initialisieren
  strip.clear();
  strip.show();    // alle LEDs aus

  Serial.begin(115200);  // Baudrate ist bei USB-CDC ohne Bedeutung
}

void loop() {
  // Beim Öffnen des seriellen Monitors: Überschrift ausgeben und LED-Test starten
  bool monitorOpen = (bool)Serial;
  if (monitorOpen && !monitorWasOpen) {
    delay(100);
    Serial.println();
    Serial.println("=== Signet Hardware-Test ===");
    Serial.println("Tasten T1-T11 drücken, EC11 drehen und drücken.");
    runLedTest();
  }
  monitorWasOpen = monitorOpen;

  readEncoder();
  readButtons();
  delay(1);  // CPU kurz freigeben
}
