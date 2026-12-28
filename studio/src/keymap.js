// Signet Studio – Tastaturlayout und HID-Codes
//
// Das Pad speichert Tastendrücke als [mods, code]:
//  mods = Modifier-Bitmaske (1 Strg, 2 Umschalt, 4 Alt, 8 Win, 16/32/64/128 dieselben rechts)
//  code = HID-Keycode, also die Position der Taste – nicht das Zeichen
// Welches Zeichen am PC ankommt, hängt vom Windows-Layout ab. Studio kennt drei Layouts:
// US-International, US (einfach) und Deutsch (QWERTZ). Das gewählte setzt main.js mit setLayout();
// danach gelten Tastennamen, Text → Tastendrücke und Tastendrücke → Text für dieses Layout.

// ---------- Modifier ----------
export const MOD = {
  CTRL: 1, SHIFT: 2, ALT: 4, WIN: 8,
  RCTRL: 16, RSHIFT: 32, ALTGR: 64, RWIN: 128,
};

// ---------- Tastennamen nach Position (für Tastenkürzel) ----------
// Tasten ohne Zeichen; die Namen der Zeichentasten kommen aus dem gewählten Layout (siehe unten).
const FIXED_KEY_NAMES = {
  40: "Enter", 41: "Esc", 42: "Rücktaste", 43: "Tab", 44: "Leertaste", 57: "Feststell",
  70: "Druck", 71: "Rollen", 72: "Pause", 73: "Einfg", 74: "Pos1", 75: "Bild↑",
  76: "Entf", 77: "Ende", 78: "Bild↓", 79: "→", 80: "←", 81: "↓", 82: "↑",
};
for (let i = 0; i < 12; i++) FIXED_KEY_NAMES[58 + i] = `F${i + 1}`;          // 58–69: F1–F12
for (let i = 0; i < 12; i++) FIXED_KEY_NAMES[104 + i] = `F${i + 13}`;        // 104–115: F13–F24

// Browser-Tastencode (KeyboardEvent.code) → HID-Code.
// event.code beschreibt wie HID die Position der Taste, unabhängig vom Layout.
const EVENT_CODE_TO_HID = {
  Enter: 40, Escape: 41, Backspace: 42, Tab: 43, Space: 44,
  Minus: 45, Equal: 46, BracketLeft: 47, BracketRight: 48, Backslash: 49,
  Semicolon: 51, Quote: 52, Backquote: 53, Comma: 54, Period: 55, Slash: 56,
  CapsLock: 57, PrintScreen: 70, ScrollLock: 71, Pause: 72, Insert: 73,
  Home: 74, PageUp: 75, Delete: 76, End: 77, PageDown: 78,
  ArrowRight: 79, ArrowLeft: 80, ArrowDown: 81, ArrowUp: 82,
  IntlBackslash: 100,   // zusätzliche Taste links neben Y/Z auf ISO-Tastaturen (Deutsch: < > |)
};
for (let i = 0; i < 26; i++) EVENT_CODE_TO_HID[`Key${String.fromCharCode(65 + i)}`] = 4 + i;
for (let i = 1; i <= 9; i++) EVENT_CODE_TO_HID[`Digit${i}`] = 29 + i;
EVENT_CODE_TO_HID.Digit0 = 39;
for (let i = 1; i <= 12; i++) EVENT_CODE_TO_HID[`F${i}`] = 57 + i;
for (let i = 13; i <= 24; i++) EVENT_CODE_TO_HID[`F${i}`] = 91 + i;

// Liefert den HID-Code zu event.code oder null (z. B. für reine Modifier-Tasten)
export function hidFromEventCode(eventCode) {
  return EVENT_CODE_TO_HID[eventCode] ?? null;
}

// ---------- Zeichentabellen der Layouts ----------
// Pro Layout:
//  base:    Taste (HID-Code) → [ohne Umschalt, mit Umschalt]
//  altgr:   dasselbe mit AltGr (Alt rechts); fehlt bei Layouts ohne AltGr
//  dead:    Tottasten – erzeugen erst zusammen mit dem nächsten Zeichen eine Ausgabe,
//           mit Leertaste dahinter kommt das Zeichen selbst
//  compose: Tottaste + Buchstabe → zusammengesetztes Zeichen

// Grundbelegung einer US-Tastatur (gilt für US und US-International)
const US_BASE = {
  44: [" ", " "], 45: ["-", "_"], 46: ["=", "+"], 47: ["[", "{"], 48: ["]", "}"],
  49: ["\\", "|"], 51: [";", ":"], 52: ["'", '"'], 53: ["`", "~"],
  54: [",", "<"], 55: [".", ">"], 56: ["/", "?"], 100: ["\\", "|"],
  30: ["1", "!"], 31: ["2", "@"], 32: ["3", "#"], 33: ["4", "$"], 34: ["5", "%"],
  35: ["6", "^"], 36: ["7", "&"], 37: ["8", "*"], 38: ["9", "("], 39: ["0", ")"],
};
for (let i = 0; i < 26; i++) {
  const c = String.fromCharCode(97 + i);
  US_BASE[4 + i] = [c, c.toUpperCase()];
}

// Deutsch (QWERTZ): wie US, aber Y/Z getauscht und eigene Sonderzeichen
const DE_BASE = {
  ...US_BASE,
  28: ["z", "Z"], 29: ["y", "Y"],
  30: ["1", "!"], 31: ["2", '"'], 32: ["3", "§"], 33: ["4", "$"], 34: ["5", "%"],
  35: ["6", "&"], 36: ["7", "/"], 37: ["8", "("], 38: ["9", ")"], 39: ["0", "="],
  45: ["ß", "?"], 46: ["´", "`"], 47: ["ü", "Ü"], 48: ["+", "*"], 49: ["#", "'"],
  51: ["ö", "Ö"], 52: ["ä", "Ä"], 53: ["^", "°"],
  54: [",", ";"], 55: [".", ":"], 56: ["-", "_"], 100: ["<", ">"],
};

const LAYOUT_DEFS = {
  "00020409": {
    name: "US-International",
    base: US_BASE,
    altgr: {
      20: ["ä", "Ä"], 26: ["å", "Å"], 8: ["é", "É"], 28: ["ü", "Ü"], 24: ["ú", "Ú"],
      12: ["í", "Í"], 18: ["ó", "Ó"], 19: ["ö", "Ö"], 4: ["á", "Á"], 22: ["ß", "§"],
      15: ["ø", "Ø"], 29: ["æ", "Æ"], 6: ["©", "¢"], 17: ["ñ", "Ñ"], 16: ["µ", null],
      54: ["ç", "Ç"], 34: ["€", null], 30: ["¡", "¹"], 31: ["²", null], 32: ["³", null],
      51: ["¶", "°"], 56: ["¿", null],
    },
    dead: ["'", '"', "`", "~", "^"],
    compose: {
      '"': { a: "ä", o: "ö", u: "ü", e: "ë", i: "ï", y: "ÿ", A: "Ä", O: "Ö", U: "Ü", E: "Ë", I: "Ï" },
      "'": { a: "á", e: "é", i: "í", o: "ó", u: "ú", c: "ç", A: "Á", E: "É", I: "Í", O: "Ó", U: "Ú", C: "Ç" },
      "`": { a: "à", e: "è", i: "ì", o: "ò", u: "ù", A: "À", E: "È", I: "Ì", O: "Ò", U: "Ù" },
      "~": { a: "ã", o: "õ", n: "ñ", A: "Ã", O: "Õ", N: "Ñ" },
      "^": { a: "â", e: "ê", i: "î", o: "ô", u: "û", A: "Â", E: "Ê", I: "Î", O: "Ô", U: "Û" },
    },
  },
  "00000409": {
    name: "US",
    base: US_BASE,          // ohne AltGr (Alt rechts ist dort ein normales Alt) und ohne Tottasten
    altgr: {},
    dead: [],
    compose: {},
  },
  "00000407": {
    name: "Deutsch (QWERTZ)",
    base: DE_BASE,
    altgr: {
      20: ["@", null], 8: ["€", null], 16: ["µ", null], 31: ["²", null], 32: ["³", null],
      36: ["{", null], 37: ["[", null], 38: ["]", null], 39: ["}", null],
      45: ["\\", null], 48: ["~", null], 100: ["|", null],
    },
    dead: ["^", "´", "`"],
    compose: {
      "^": { a: "â", e: "ê", i: "î", o: "ô", u: "û", A: "Â", E: "Ê", I: "Î", O: "Ô", U: "Û" },
      "´": { a: "á", e: "é", i: "í", o: "ó", u: "ú", y: "ý", A: "Á", E: "É", I: "Í", O: "Ó", U: "Ú", Y: "Ý" },
      "`": { a: "à", e: "è", i: "ì", o: "ò", u: "ù", A: "À", E: "È", I: "Ì", O: "Ò", U: "Ù" },
    },
  },
};

// Unterstützte Layouts: Windows-Kennung (KLID) → Name, z. B. für die Fehlermeldung im Editor
export const LAYOUTS = Object.fromEntries(Object.entries(LAYOUT_DEFS).map(([id, d]) => [id, d.name]));
export const LAYOUT_US = "00000409";   // gilt, wenn das aktive Windows-Layout nicht unterstützt wird

// Gibt es für diese KLID eine Zeichentabelle?
export function isSupportedLayout(id) {
  return Object.hasOwn(LAYOUT_DEFS, id ?? "");
}

// ---------- Aus einer Tabelle abgeleitet ----------

// Tastennamen: feste Namen plus das Zeichen jeder Zeichentaste ohne Umschalt, als Großbuchstabe
// (wie auf der Tastatur beschriftet; „ß“ bleibt „ß“, weil es großgeschrieben „SS“ wäre).
function buildKeyNames(base) {
  const names = { ...FIXED_KEY_NAMES };
  for (const [code, [normal]] of Object.entries(base)) {
    if (Number(code) === 44) continue;                     // Leertaste behält ihren Namen
    const upper = normal.toUpperCase();
    names[code] = upper.length === 1 ? upper : normal;
  }
  return names;
}

// Zeichen → Folge von [mods, code], einmal pro Layout aufgebaut.
function buildCharToStrokes(def) {
  const dead = new Set(def.dead);
  const map = new Map();
  for (const [code, [normal, shifted]] of Object.entries(def.base)) {
    for (const [ch, mods] of [[normal, 0], [shifted, MOD.SHIFT]]) {
      if (ch === null || map.has(ch)) continue;
      const strokes = [[mods, Number(code)]];
      if (dead.has(ch)) strokes.push([0, 44]);             // Tottaste: Leertaste dahinter = Zeichen selbst
      map.set(ch, strokes);
    }
  }
  for (const [code, [normal, shifted]] of Object.entries(def.altgr)) {
    for (const [ch, mods] of [[normal, MOD.ALTGR], [shifted, MOD.ALTGR | MOD.SHIFT]]) {
      if (ch === null || map.has(ch)) continue;
      map.set(ch, [[mods, Number(code)]]);
    }
  }
  // Zeichen, die es nur über Tottaste + Buchstabe gibt (z. B. à, ê)
  for (const [deadCh, table] of Object.entries(def.compose)) {
    for (const [letter, composed] of Object.entries(table)) {
      if (map.has(composed)) continue;                     // einfacher Weg existiert schon (z. B. ä)
      const deadStroke = map.get(deadCh)[0];               // nur die Tottaste, ohne Leertaste
      map.set(composed, [deadStroke, ...map.get(letter)]);
    }
  }
  map.set("\n", [[0, 40]]); // Zeilenumbruch = Enter
  map.set("\t", [[0, 43]]); // Tabulator
  return map;
}

// Gewähltes Layout mit seinen abgeleiteten Tabellen; setLayout() wechselt es.
let current = null;

// Layout wählen (KLID). Unbekannte Kennungen: US. Ändert sich nichts, wird nichts neu berechnet.
export function setLayout(id) {
  const useId = isSupportedLayout(id) ? id : LAYOUT_US;
  if (current?.id === useId) return;
  const def = LAYOUT_DEFS[useId];
  current = {
    id: useId,
    def,
    dead: new Set(def.dead),
    keyNames: buildKeyNames(def.base),
    charToStrokes: buildCharToStrokes(def),
  };
}
setLayout(LAYOUT_US);   // bis main.js das gewählte setzt

// Name des gewählten Layouts, z. B. „Deutsch (QWERTZ)“
export function layoutName() {
  return current.def.name;
}

// Name einer Taste nach HID-Code, z. B. 22 → "S"
export function keyName(code) {
  return current.keyNames[code] ?? `Code ${code}`;
}

// HID-Code zu einem Tastennamen im gewählten Layout, z. B. "Z" → 29 (US) bzw. 28 (Deutsch).
// Gegenstück zu keyName(), für den Aktions-Katalog.
export function keyCode(name) {
  const entry = Object.entries(current.keyNames).find(([, n]) => n === name);
  return Number(entry[0]);
}

// Tastenkürzel lesbar machen, z. B. mods 10, code 22 → "Win+Umschalt+S"
export function shortcutLabel(mods, code) {
  const parts = [];
  if (mods & (MOD.WIN | MOD.RWIN)) parts.push("Win");
  if (mods & (MOD.CTRL | MOD.RCTRL)) parts.push("Strg");
  if (mods & MOD.ALT) parts.push("Alt");
  if (mods & MOD.ALTGR) parts.push("AltGr");
  if (mods & (MOD.SHIFT | MOD.RSHIFT)) parts.push("Umschalt");
  parts.push(keyName(code));
  return parts.join("+");
}

// ---------- Tastendrücke → Text ----------

// Ein einzelner Tastendruck → Zeichen (oder null, wenn unbekannt)
function strokeToChar(mods, code) {
  const shift = (mods & (MOD.SHIFT | MOD.RSHIFT)) !== 0;
  const altgr = (mods & MOD.ALTGR) !== 0;
  const other = mods & ~(MOD.SHIFT | MOD.RSHIFT | MOD.ALTGR); // Strg, Alt, Win gehören nicht in Text
  if (other) return null;
  if (!altgr && !shift && code === 40) return "⏎"; // Enter (Zeilenumbruch) sichtbar machen
  if (!altgr && !shift && code === 43) return "⇥"; // Tabulator
  const table = altgr ? current.def.altgr : current.def.base;
  const entry = table[code];
  if (!entry) return null;
  return entry[shift ? 1 : 0];
}

// Folge von [mods, code] → Text im gewählten Layout. Unbekanntes wird als "?" angezeigt.
export function decodeText(codes) {
  let out = "";
  for (let i = 0; i < codes.length; i++) {
    const [mods, code] = codes[i];
    const ch = strokeToChar(mods, code);
    if (ch === null) { out += "?"; continue; }

    const altgr = (mods & MOD.ALTGR) !== 0;
    if (!altgr && current.dead.has(ch) && i + 1 < codes.length) {
      // Tottaste: nächsten Tastendruck mit auswerten
      const next = strokeToChar(codes[i + 1][0], codes[i + 1][1]);
      i++; // nächsten Tastendruck verbrauchen
      if (next === " ") out += ch;                                         // Tottaste + Leertaste = Zeichen selbst
      else if (next && current.def.compose[ch]?.[next]) out += current.def.compose[ch][next];
      else out += ch + (next ?? "?");                                     // keine Kombination: beides ausgeben
      continue;
    }
    out += ch;
  }
  return out;
}

// ---------- Text → Tastendrücke ----------

// Text → { codes: [[mods, code], …], unsupported: [Zeichen, die das Layout nicht kennt] }
export function encodeText(text) {
  const codes = [];
  const unsupported = new Set();
  for (const ch of text.replace(/\r/g, "")) {                     // Windows-Zeilenende vereinheitlichen
    const strokes = current.charToStrokes.get(ch);
    if (strokes) codes.push(...strokes);
    else unsupported.add(ch);
  }
  return { codes, unsupported: [...unsupported] };
}

// Medientasten (HID Consumer Control), Codes wie in der Firmware (MEDIA_CODES)
export const MEDIA = {
  233: "Lauter",
  234: "Leiser",
  226: "Stumm",
  205: "Play/Pause",
  181: "Nächster Titel",
  182: "Vorheriger Titel",
};

// Reihenfolge der Medientasten in Auswahllisten (Objektschlüssel aus Zahlen wären sonst aufsteigend sortiert)
export const MEDIA_CODES = [233, 234, 226, 205, 181, 182];

// Systemkommandos (Aktion "system", Feld "op") mit Bezeichnung, in der Reihenfolge der Auswahlliste.
// Werte wie in der Firmware (SYSTEM_OPS).
export const SYSTEM_OPS = [
  ["lock", "Sperren"],
  ["logoff", "Abmelden"],
  ["sleep", "Energiesparen"],
  ["restart", "Neu starten"],
  ["shutdown", "Herunterfahren"],
  ["custom", "Eigener Befehl"],
];

// Letzter Teil eines Pfads, z. B. "calc.exe" aus "C:\Windows\System32\calc.exe".
function fileName(path) {
  return path.split(/[\\/]/).filter((part) => part !== "").pop() ?? path;
}

// Rechnername einer URL, z. B. "example.com" aus "https://example.com/seite"; unlesbar → ganze URL.
function urlHost(url) {
  try {
    return new URL(url).host || url;
  } catch {
    return url;
  }
}

// Aktion aus der Konfiguration lesbar machen (für die Tastenübersicht)
export function actionLabel(action) {
  if (!action || action.type === "none") return "–";
  if (action.type === "shortcut") return shortcutLabel(action.mods, action.code);
  if (action.type === "text") return `Text: „${decodeText(action.codes)}“`;
  if (action.type === "media") return MEDIA[action.code] ?? `Medientaste ${action.code}`;
  if (action.type === "profile_next") return "Profilwechsel";
  if (action.type === "app") return `App: ${fileName(action.path ?? "")}`;
  if (action.type === "web") return `Website: ${urlHost(action.url ?? "")}`;
  if (action.type === "system") {
    if (action.op === "custom") return `Befehl: ${action.line ?? ""}`;
    return SYSTEM_OPS.find(([op]) => op === action.op)?.[1] ?? `Systemkommando ${action.op}`;
  }
  return `unbekannt (${action.type})`;
}
