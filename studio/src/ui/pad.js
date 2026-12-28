// Signet Studio – Pad-Ansicht (mittlere Spalte)
// Maßstäbliche Draufsicht nach hardware/macropad.scad, 4 px pro mm.
// Vorerst gezeichnete Flächen; das Render-Bild (PNG) kommt später an die Stelle von Gehäuse und Platte.
// Die Elemente werden einmal beim Start gebaut (initPad), danach nur aktualisiert (renderPad).
import { actionLabel } from "../keymap.js";
import { editedProfile, encAction, ENC_PARTS, encPending, keyAction, keyDisplayName, pendingKeys } from "../state.js";

const $ = (sel) => document.querySelector(sel);

// ---------------------------------------------------------------------------
// Maße aus macropad.scad (mm)

const PX = 4;                 // px pro mm
const BREITE = 72;            // Außenmaß Gehäuse
const TIEFE = 88;
const WAND = 5;               // Wandstärke Rahmen
const RAND = WAND + 1.2;      // sichtbarer Rand bis zur Platte: Wand + Lippe
const RASTER = 19.05;         // Tastenabstand (MX)
const NEIGUNG = (33.2 - 24.85) / 121.6;          // Steigung der Oberseite (~3,9°)
const COS_W = 1 / Math.sqrt(1 + NEIGUNG ** 2);   // cos(atan(NEIGUNG)): Raster in Y wirkt von oben kürzer
const KAPPE = 17.5;           // Keycap von oben (Annahme)
const KNOPF = 15;             // Drehknopf EC11 (Annahme)
const SCHLITZ = 54;           // Lichtschlitz der Statusleiste (Breite)

// Mittelpunkt einer Stelle wie pos(c, r) in macropad.scad: Spalte c (0 = links), Reihe r (0 = vorne)
function pos(c, r) {
  return {
    x: WAND + (BREITE - 2 * WAND - 3 * RASTER) / 2 + RASTER * (c + 0.5),
    y: WAND + (TIEFE - 2 * WAND - 4 * RASTER * COS_W) / 2 + RASTER * COS_W * (r + 0.5),
  };
}

// Stelle → Spalte/Reihe: Platz 0 ist hinten links (EC11), dann T1, T2, T3 … zeilenweise nach vorne
function slot(i) {
  return { c: i % 3, r: 3 - Math.floor(i / 3) };
}

// Setzt Lage und Größe eines Elements; mm-Koordinaten mit Y nach hinten → Pixel von oben links
function place(el, xMm, yMm, wMm, hMm) {
  el.style.left = `${xMm * PX}px`;
  el.style.top = `${(TIEFE - yMm - hMm) * PX}px`;
  el.style.width = `${wMm * PX}px`;
  el.style.height = `${hMm * PX}px`;
}

// Kleines Hilfsmittel: Element mit Klasse erzeugen
function make(tag, className) {
  const el = document.createElement(tag);
  el.className = className;
  return el;
}

// Gehäuse und Platte (sichtbare Fläche innerhalb des Rands) in ein Element mit Klasse "pad" zeichnen.
// extra: zusätzlicher Platz vor dem Gehäuse in mm. Nutzt auch der Einrichtungsassistent (ui/setup.js).
export function drawCase(pad, extra = 0) {
  pad.style.width = `${BREITE * PX}px`;
  pad.style.height = `${(TIEFE + extra) * PX}px`;
  const box = make("div", "pad-case");
  place(box, 0, 0, BREITE, TIEFE);
  const plate = make("div", "pad-plate");
  place(plate, RAND, RAND, BREITE - 2 * RAND, TIEFE - 2 * RAND);
  pad.append(box, plate);
}

// Setzt ein Element auf einen Platz des Pads: 0 = EC11, 1–11 = T1–T11
export function placeOnPad(el, i) {
  const p = pos(slot(i).c, slot(i).r);
  const size = i === 0 ? KNOPF : KAPPE;
  place(el, p.x - size / 2, p.y - size / 2, size, size);
}

// ---------------------------------------------------------------------------

// Einmal beim Start: Gehäuse, Platte, Tasten, EC11 und Statusleiste bauen.
// onSelect(ziel) wird beim Klick aufgerufen; ziel = 1–11, "enc" oder "led".
export function initPad({ onSelect }) {
  const pad = $("#pad");
  drawCase(pad, 7.5);                              // 7,5 mm Platz für die Statusleiste darunter

  // EC11 auf Platz 0
  const enc = make("button", "pad-enc");
  enc.type = "button";
  enc.dataset.target = "enc";
  enc.setAttribute("aria-label", "Drehregler EC11");
  enc.append(make("span", "label"), make("span", "id"), make("span", "dot"));
  enc.querySelector(".id").textContent = "EC11";
  enc.querySelector(".dot").title = "Nicht übertragen";
  placeOnPad(enc, 0);
  pad.append(enc);

  // Tasten T1–T11 auf Platz 1–11
  for (let k = 1; k <= 11; k++) {
    const key = make("button", "pad-key");
    key.type = "button";
    key.id = `key-${k}`;
    key.dataset.target = String(k);
    const icon = make("img", "icon");             // Icon der App, ohne Icon ausgeblendet
    icon.alt = "";
    icon.draggable = false;
    icon.hidden = true;
    key.append(icon, make("span", "label"), make("span", "id"), make("span", "dot"), make("span", "long"));
    key.querySelector(".long").textContent = "L";
    key.querySelector(".long").title = "Lange Aktion belegt";
    key.querySelector(".id").textContent = `T${k}`;
    key.querySelector(".dot").title = "Nicht übertragen";
    placeOnPad(key, k);
    pad.append(key);
  }

  // Statusleiste: Streifen vor dem Gehäuse (in Wirklichkeit an der Front), 8 LEDs
  const led = make("button", "pad-led");
  led.type = "button";
  led.dataset.target = "led";
  led.setAttribute("aria-label", "Statusleiste");
  for (let i = 0; i < 8; i++) led.append(make("span", "led"));
  place(led, (BREITE - SCHLITZ) / 2, -7, SCHLITZ, 4.5);
  pad.append(led);

  // Ein Klick-Handler für alles: data-target sagt, was angeklickt wurde
  pad.addEventListener("click", (e) => {
    const el = e.target.closest("[data-target]");
    if (!el) return;
    const t = el.dataset.target;
    onSelect(t === "enc" || t === "led" ? t : Number(t));
  });
}

// Drag & Drop: Nummer der Taste an einer Stelle im Fenster (CSS-Pixel) oder null. Der EC11 ist
// kein Ziel. elementFromPoint liefert das oberste Element – unter einem Overlay oder Dialog also keins.
export function keyAt(x, y) {
  const key = document.elementFromPoint(x, y)?.closest(".pad-key");
  return key ? Number(key.dataset.target) : null;
}

// Taste als Ziel beim Ziehen hervorheben; null = keine
export function markDropKey(key) {
  document.querySelectorAll(".pad-key").forEach((el) =>
    el.classList.toggle("drop", el.dataset.target === String(key)));
}

// Beschriftung des Drehknopfs (Platz für etwa 7 Zeichen):
//  links/rechts = Leiser/Lauter → „Lautst.“; sonst die Aktion fürs Drehen (rechts, sonst links),
//  ist das Drehen leer, die für „kurz drücken“; sonst „–“. Zu lang → gekürzt mit „…“.
function encLabel(profile) {
  const left = encAction(profile, "left");
  const right = encAction(profile, "right");
  if (left.type === "media" && left.code === 234 && right.type === "media" && right.code === 233) return "Lautst.";
  let action = right.type !== "none" ? right : left;
  if (action.type === "none") action = encAction(profile, "short");
  const label = actionLabel(action);
  return label.length > 8 ? `${label.slice(0, 7)}…` : label;
}

// Nach jeder Zustandsänderung aufgerufen.
export function renderPad(s) {
  const pad = $("#pad");
  const profile = editedProfile(s);                             // bearbeitetes Profil der Studio-Kopie
  pad.classList.toggle("offline", !profile);                    // ausgegraut, solange es kein Profil gibt

  // Über dem Pad: Name des bearbeiteten Profils
  $("#pad-title").hidden = !profile;
  $("#pad-profile").textContent = profile ? profile.name : "";

  // Beschriftung der Tasten aus dem bearbeiteten Profil: Anzeigename, sonst die Aktion „kurz“.
  // Nach jedem „+“ ein unsichtbares Leerzeichen (\u200b), damit „Strg+Umschalt+5“ an den
  // Pluszeichen umbricht statt mitten im Wort. Tooltip: beide Aktionen.
  // Punkt oben links: Taste weicht vom Pad ab (nicht übertragen); „L“ oben rechts: lang belegt.
  const pending = pendingKeys(s);
  let anyLong = false;
  for (let k = 1; k <= 11; k++) {
    const el = $(`#key-${k}`);
    const short = keyAction(profile, k, "short");
    const long = keyAction(profile, k, "long");
    const hasLong = !!profile && long.type !== "none";
    anyLong ||= hasLong;
    const label = profile ? keyDisplayName(profile, k) || actionLabel(short) : "–";
    el.querySelector(".label").textContent = label.replace(/\+/g, "+\u200b");
    // Icon über dem Namen, nur wenn „kurz“ eine App ist und Windows ein Icon dafür hat
    const url = short.type === "app" ? s.icons[short.path] : undefined;
    const icon = el.querySelector(".icon");
    icon.hidden = !url;
    if (url && icon.src !== url) icon.src = url;
    el.classList.toggle("has-icon", !!url);
    el.title = profile ? `kurz: ${actionLabel(short)}\nlang: ${actionLabel(long)}` : "";
    el.classList.toggle("pending", pending.includes(k));
    el.classList.toggle("has-long", hasLong);
  }
  // Drehknopf: Beschriftung, alle vier Aktionen als Tooltip, Punkt bei Abweichung vom Pad
  const enc = pad.querySelector(".pad-enc");
  const encDirty = encPending(s);
  enc.querySelector(".label").textContent = profile ? encLabel(profile) : "–";
  enc.title = profile
    ? ENC_PARTS.map(([part, text]) => `${text}: ${actionLabel(encAction(profile, part))}`).join("\n")
    : "";
  enc.classList.toggle("pending", encDirty);

  // Legende: jeder Eintrag nur, wenn es etwas zu erklären gibt
  const anyPending = pending.length > 0 || encDirty;
  $("#legend-pending").hidden = !anyPending;
  $("#legend-long").hidden = !anyLong;
  $("#pad-legend").hidden = !anyPending && !anyLong;

  // Auswahlrahmen und Live-Anzeige (gedrückte Taste bzw. Drehknopf leuchtet auf)
  pad.querySelectorAll("[data-target]").forEach((el) => {
    el.classList.toggle("selected", el.dataset.target === String(s.selected));
    el.classList.toggle("live", !!s.live[el.dataset.target]);
  });

  // Statusleiste spiegelt, was Studio weiß: blau = Studio verbunden, sonst aus
  const ledBar = pad.querySelector(".pad-led");
  ledBar.classList.toggle("connected", s.connected);
  const studioColor = s.draft?.settings.led?.colors?.studio;      // eingestellte Farbe (Vorschau sofort)
  if (studioColor) ledBar.style.setProperty("--pad-led-on", studioColor);
  else ledBar.style.removeProperty("--pad-led-on");
}
