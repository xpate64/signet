// Signet Studio – Overlay „Diagnose“
// Links „Eingänge live“ (Raster wie auf dem Pad, Drehregler, Statusleiste, LED-Test, Ereignisprotokoll)
// und „Verbindung“ (Angaben aus pad_diag), rechts „Test und Konflikte“ (Hinweise zur Belegung, bindingHints()
// in state.js) und „Debug-Ausgaben“ (Schalter und Fenster).
// Die Abläufe (Befehle ans Pad, Abfrage alle 0,5 s) liegen in main.js; hier wird nur gezeichnet.
import { bindingHints, keyboardLayoutId } from "../state.js";

const $ = (sel) => document.querySelector(sel);

// Felder des Rasters in der Anordnung des Pads: EC11, T1, T2 / T3–T5 / T6–T8 / T9–T11
const CELLS = ["enc", 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];

let shownEvents = null;       // zuletzt gezeichnetes Ereignisprotokoll (Vergleich per ===)
let shownLines = null;        // zuletzt gezeichnete Debug-Zeilen
let shownDraft = null;        // Studio-Kopie und Tastaturlayout der zuletzt gezeichneten Hinweise
let shownLayout = null;

// Einmal beim Start: Raster bauen, Knöpfe verbinden.
// onDebug(on) legt den Debug-Schalter um, onLedTest() startet den LED-Test (beides in main.js).
export function initDiag({ onDebug, onLedTest }) {
  const grid = $("#diag-grid");
  for (const key of CELLS) {
    const cell = document.createElement("span");
    cell.className = key === "enc" ? "diag-cell enc" : "diag-cell";
    cell.dataset.key = String(key);
    cell.textContent = key === "enc" ? "EC11" : `T${key}`;
    grid.append(cell);
  }
  $("#diag-debug").addEventListener("click", () =>
    onDebug($("#diag-debug").getAttribute("aria-checked") !== "true"));
  $("#diag-led-test").addEventListener("click", onLedTest);
}

// Zahl mit Vorzeichen, z. B. +3, 0, −2 (echtes Minuszeichen)
function signed(n) {
  if (n > 0) return `+${n}`;
  if (n < 0) return `−${-n}`;
  return "0";
}

// Zeit seit dem letzten "moin", z. B. „vor 0,4 s“
function moinText(ms) {
  if (ms === null || ms === undefined) return "–";
  return `vor ${(ms / 1000).toFixed(1).replace(".", ",")} s`;
}

// Test und Konflikte: Neu geprüft wird nur, wenn sich die Belegung oder das Layout (Tastennamen) geändert hat.
function renderHints(s) {
  const layout = keyboardLayoutId(s);
  if (s.draft === shownDraft && layout === shownLayout) return;
  shownDraft = s.draft;
  shownLayout = layout;
  const hints = s.draft ? bindingHints(s) : [];
  $("#diag-hints").replaceChildren(...hints.map(({ text, reason, warn }) => {
    const item = document.createElement("li");
    item.classList.toggle("warn", warn);
    const title = document.createElement("span");
    title.textContent = text;
    const why = document.createElement("span");
    why.className = "hint";
    why.textContent = reason;
    item.append(title, why);
    return item;
  }));
  const profiles = s.draft?.settings.order.length ?? 0;
  const checked = profiles === 1 ? "1 Profil geprüft" : `Alle ${profiles} Profile geprüft`;
  const found = hints.length === 0 ? "keine Hinweise" : hints.length === 1 ? "1 Hinweis" : `${hints.length} Hinweise`;
  $("#diag-hints-sum").textContent = s.draft ? `${checked} · ${found}` : "Noch keine Profile – bitte das Pad anschließen.";
}

// Nach jeder Zustandsänderung aufgerufen.
export function renderDiag(s) {
  const d = s.diag;
  const connected = s.connected;

  // Raster: gedrückte bzw. gerade gedrehte Elemente leuchten (Live-Anzeige)
  document.querySelectorAll("#diag-grid .diag-cell").forEach((cell) => {
    cell.classList.toggle("on", !!s.live[cell.dataset.key]);
  });

  // Drehregler und Statusleiste
  $("#diag-enc-pos").textContent = connected ? signed(d.encPos) : "–";
  $("#diag-enc-sw").textContent = connected ? (d.encPressed ? "gedrückt" : "offen") : "–";
  let ledText = "–";
  let ledColor = "transparent";
  if (connected && d.ledTest) {
    ledText = "LED-Test läuft";
    ledColor = "var(--accent)";
  } else if (connected) {
    ledText = "Studio verbunden";
    ledColor = s.draft?.settings.led?.colors?.studio ?? "var(--led-blue)";
  }
  $("#diag-led-text").textContent = ledText;
  $("#diag-led-dot").style.background = ledColor;
  const ledBtn = $("#diag-led-test");
  ledBtn.disabled = !connected || d.ledTest;
  ledBtn.title = !connected ? "Pad nicht verbunden"
    : "LED 1–8 nacheinander weiß, dann alle Rot, Grün, Blau (ca. 2 s)";

  // Ereignisprotokoll: nur neu bauen, wenn es sich geändert hat
  if (d.events !== shownEvents) {
    shownEvents = d.events;
    const box = $("#diag-events");
    if (d.events.length === 0) {
      const empty = document.createElement("span");
      empty.textContent = "Noch keine Meldungen – Taste drücken oder Drehregler drehen.";
      box.replaceChildren(empty);
    } else {
      box.replaceChildren(...d.events.map((text) => {
        const line = document.createElement("span");
        line.textContent = text;
        return line;
      }));
    }
  }

  // Verbindung: Angaben aus pad_diag (alle 0,5 s, solange die Diagnose offen ist)
  const info = d.info;
  const rows = [
    ["Port", info?.port],
    ["USB-Kennung", info?.usb],
    ["Firmware", info?.fw],
    ["Protokoll", info?.proto],
    ["Letztes moin", info ? moinText(info.last_moin_ms) : undefined],
  ];
  const conn = $("#diag-conn");
  if (conn.children.length !== rows.length) {
    conn.replaceChildren(...rows.map(() => {
      const row = document.createElement("div");
      row.className = "diag-row";
      const label = document.createElement("span");
      label.className = "hint";
      const value = document.createElement("span");
      value.className = "mono";
      row.append(label, value);
      return row;
    }));
  }
  rows.forEach(([label, value], i) => {
    const [l, v] = conn.children[i].children;
    l.textContent = label;
    v.textContent = value ?? "–";
  });

  renderHints(s);

  // Debug-Ausgaben: Schalter, Fenster (neueste unten), Hinweis
  $("#diag-debug").setAttribute("aria-checked", String(d.debugOn));
  const log = $("#diag-debug-log");
  log.hidden = !d.debugOn;
  if (d.debugLines !== shownLines) {
    shownLines = d.debugLines;
    // Stand der Bildlaufleiste: unten (oder fast) → nach dem Neuzeichnen wieder ganz nach unten
    const atBottom = log.scrollHeight - log.scrollTop - log.clientHeight < 20;
    log.textContent = d.debugLines.join("\n");
    if (atBottom) log.scrollTop = log.scrollHeight;
  }
  let hint = "";
  if (d.debugError) hint = d.debugError;
  else if (!d.debugOn) hint = "Aus. Die Firmware sendet keine Debug-Zeilen.";
  else if (d.debugLines.length === 0) hint = "Noch keine Zeilen. Gilt bis zum nächsten Start des Pads.";
  $("#diag-debug-hint").textContent = hint;
}
