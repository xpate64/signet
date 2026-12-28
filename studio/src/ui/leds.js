// Signet Studio – Editor der Statusleiste (rechte Spalte, wenn die Statusleiste gewählt ist)
// Helligkeit (Zahlenfeld und Regler, gekoppelt; Mausrad ±1) und eine Farbe pro Zustand
// (Farbwähler von Windows und Hex-Wert). Jede Änderung geht sofort in die Studio-Kopie (setLed) und
// ist damit in Studio zu sehen; aufs Pad geht sie erst, wenn sie abgeschlossen ist (onCommit):
// Farbwähler geschlossen, Regler losgelassen, Zahl mit Enter/Verlassen, Mausrad 0,3 s nach dem letzten
// Schritt. So wird nicht bei jedem Zwischenwert ins Flash des Pads geschrieben.
// „Standard wiederherstellen“: 16 % und die Standardfarben.
import { getState, LED_BRIGHTNESS_MAX, LED_BRIGHTNESS_MIN, LED_DEFAULT, LED_NAMES, setLed } from "../state.js";

const $ = (sel) => document.querySelector(sel);

const WHEEL_COMMIT_MS = 300;   // so lange nach dem letzten Mausrad-Schritt wird übertragen
let wheelTimer = null;

// Aktuelle LED-Einstellungen der Studio-Kopie (oder null)
function currentLed() {
  return getState().draft?.settings.led ?? null;
}

// Helligkeit begrenzen und auf ganze Prozent runden
function clampBrightness(value) {
  return Math.min(LED_BRIGHTNESS_MAX, Math.max(LED_BRIGHTNESS_MIN, Math.round(value)));
}

// Helligkeit in der Studio-Kopie setzen
function setBrightness(value) {
  const led = currentLed();
  if (led) setLed({ ...led, brightness: clampBrightness(value) });
}

// Farbe eines Zustands in der Studio-Kopie setzen
function setColor(key, hex) {
  const led = currentLed();
  if (led) setLed({ ...led, colors: { ...led.colors, [key]: hex } });
}

// ---------------------------------------------------------------------------

// Einmal beim Start: Zeilen bauen und Bedienelemente verbinden.
export function initLeds({ onCommit }) {
  // Eine Zeile pro Zustand: Name, Farbwähler, Hex-Wert
  const box = $("#led-colors");
  for (const [key, name] of Object.entries(LED_NAMES)) {
    const row = document.createElement("label");
    row.className = "led-color-row";
    const text = document.createElement("span");
    text.textContent = name;
    const input = document.createElement("input");
    input.type = "color";
    input.dataset.led = key;
    const hex = document.createElement("span");
    hex.className = "led-hex";
    hex.dataset.hex = key;
    row.append(text, input, hex);
    box.append(row);
  }
  // Farbwähler: "input" bei jeder Bewegung (nur Studio), "change" beim Schließen (dann aufs Pad)
  box.addEventListener("input", (e) => {
    if (e.target.dataset.led) setColor(e.target.dataset.led, e.target.value);
  });
  box.addEventListener("change", (e) => {
    if (e.target.dataset.led) onCommit();
  });

  // Regler: beim Ziehen nur Studio, beim Loslassen aufs Pad
  const range = $("#led-brightness-range");
  range.addEventListener("input", () => setBrightness(Number(range.value)));
  range.addEventListener("change", onCommit);

  // Zahlenfeld: übernommen mit Enter, beim Verlassen oder mit den Pfeilen ("change")
  const number = $("#led-brightness");
  number.addEventListener("change", () => {
    const raw = Number(number.value);
    if (number.value === "" || Number.isNaN(raw)) {   // leer oder keine Zahl: alten Wert wieder zeigen
      number.value = currentLed()?.brightness ?? "";
      return;
    }
    setBrightness(raw);
    number.value = currentLed()?.brightness ?? "";    // korrigierten Wert zeigen
    onCommit();
  });

  // Mausrad über Regler oder Zahl: ±1, übertragen 0,3 s nach dem letzten Schritt.
  // passive: false, damit preventDefault das Blättern der Seite verhindern darf.
  const onWheel = (e) => {
    const led = currentLed();
    if (!led) return;
    e.preventDefault();
    setBrightness(led.brightness + (e.deltaY < 0 ? 1 : -1));
    clearTimeout(wheelTimer);
    wheelTimer = setTimeout(onCommit, WHEEL_COMMIT_MS);
  };
  range.addEventListener("wheel", onWheel, { passive: false });
  number.addEventListener("wheel", onWheel, { passive: false });

  // Standard wiederherstellen
  $("#led-default").addEventListener("click", () => {
    if (!currentLed()) return;
    setLed(structuredClone(LED_DEFAULT));
    onCommit();
  });
}

// Nach jeder Zustandsänderung aufgerufen. Felder, die gerade bearbeitet werden, bleiben unberührt.
export function renderLeds(s) {
  const led = s.draft?.settings.led;
  const number = $("#led-brightness");
  const range = $("#led-brightness-range");
  for (const el of [number, range, $("#led-default")]) el.disabled = !led;
  if (!led) return;
  if (document.activeElement !== number) number.value = led.brightness;
  range.value = led.brightness;
  document.querySelectorAll("#led-colors input[data-led]").forEach((input) => {
    const hex = led.colors?.[input.dataset.led] ?? "#000000";
    if (document.activeElement !== input) input.value = hex.toLowerCase();   // Farbwähler will Kleinbuchstaben
    document.querySelector(`#led-colors [data-hex="${input.dataset.led}"]`).textContent = hex.toUpperCase();
  });
}
