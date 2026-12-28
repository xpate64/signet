/*
 * Signet – Pin-Finder (Hilfssketch, kein Teil der Firmware)
 *
 * Zeigt im seriellen Monitor jede Pegeländerung an GPIO 1–13 und 44.
 * Damit lässt sich herausfinden, welche Taste bzw. welcher EC11-Pin
 * an welchem GPIO hängt.
 *
 * GPIO 43 (LED-Daten) wird bewusst nicht abgefragt.
 * Board-Einstellungen wie bei signet.ino.
 */

// Alle GPIOs, an denen Tasten oder der EC11 hängen können
const uint8_t PINS[] = {1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 44};
const uint8_t PIN_COUNT = sizeof(PINS) / sizeof(PINS[0]);  // Anzahl der Einträge

const uint32_t DEBOUNCE_MS = 5;  // kurz, damit auch EC11-Schritte sichtbar bleiben

bool     stableState[PIN_COUNT];  // entprellter Pegel je Pin (HIGH = offen, LOW = gegen GND)
bool     lastRead[PIN_COUNT];     // letzter roher Messwert je Pin
uint32_t changedAt[PIN_COUNT];    // Zeitpunkt der letzten Änderung je Pin

bool monitorWasOpen = false;      // um zu erkennen, wann der serielle Monitor geöffnet wird

// Listet alle Pins, die gerade LOW sind (Taste gedrückt oder Kurzschluss gegen GND).
void printLowPins() {
  Serial.print("Aktuell LOW: ");
  bool any = false;
  for (uint8_t i = 0; i < PIN_COUNT; i++) {
    if (stableState[i] == LOW) {
      Serial.printf("GPIO %d  ", PINS[i]);
      any = true;
    }
  }
  Serial.println(any ? "" : "keine");
}

void setup() {
  for (uint8_t i = 0; i < PIN_COUNT; i++) {
    pinMode(PINS[i], INPUT_PULLUP);   // interner Pull-up, Taste zieht auf GND
  }
  delay(10);                          // Pull-ups kurz einschwingen lassen
  for (uint8_t i = 0; i < PIN_COUNT; i++) {
    stableState[i] = digitalRead(PINS[i]);
    lastRead[i]    = stableState[i];
    changedAt[i]   = 0;
  }
  Serial.begin(115200);               // Baudrate ist bei USB-CDC ohne Bedeutung
}

void loop() {
  // Sobald der serielle Monitor geöffnet wird: Überschrift und Ausgangslage ausgeben.
  // "(bool)Serial" ist true, wenn ein Programm die serielle Verbindung geöffnet hat.
  bool monitorOpen = (bool)Serial;
  if (monitorOpen && !monitorWasOpen) {
    delay(100);
    Serial.println();
    Serial.println("=== Signet Pin-Finder – überwacht GPIO 1–13 und 44 ===");
    printLowPins();
  }
  monitorWasOpen = monitorOpen;

  // Alle Pins lesen, entprellen und Änderungen melden
  for (uint8_t i = 0; i < PIN_COUNT; i++) {
    bool reading = digitalRead(PINS[i]);
    if (reading != lastRead[i]) {      // Pegel hat sich geändert → Zeit neu starten
      lastRead[i]  = reading;
      changedAt[i] = millis();
    }
    if (millis() - changedAt[i] >= DEBOUNCE_MS && reading != stableState[i]) {
      stableState[i] = reading;        // lange genug stabil → übernehmen und melden
      Serial.printf("GPIO %2d: %s\n", PINS[i], reading == LOW ? "LOW  (geschlossen)" : "HIGH (offen)");
    }
  }

  delay(1);  // CPU kurz freigeben
}
