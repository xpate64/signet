// Signet Studio – Abgleich Pad ↔ PC (Dialog)
// Öffnet sich beim Verbinden, wenn PC- und Pad-Stand unterschiedlich sind (Ablauf in main.js).
// Pro Zeile (Profil oder Pad-Einstellungen) wählt man PC oder Pad; vorgewählt ist die Seite, die sich
// seit dem letzten Abgleich geändert hat (state.js → syncRows). Ein Klick auf Name/Kurzinfo klappt
// den Vergleich auf (Unterschiede PC | Pad, die verworfene Seite abgedunkelt; immer nur eine Zeile).
// „Später“ schließt den Dialog, der Abgleich bleibt offen („Abgleich offen“ in der Kopfleiste).
// „Übernehmen“ ruft onApply auf.
import {
  hideSyncDialog, setSyncChoice, syncChoice, syncDiffs, syncResult, syncRows, toggleSyncRow,
} from "../state.js";

const $ = (sel) => document.querySelector(sel);

const PROFILE_MAX = 8;        // höchstens 8 Profile (Firmware)

let shownKey = null;          // Kennungen der zuletzt gebauten Zeilen; neu bauen nur, wenn sie sich ändern
let dialogOpen = false;       // für Esc

// Kleines Hilfsmittel: Element mit Klasse (und Text) erzeugen
function make(tag, className, text) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text !== undefined) el.textContent = text;
  return el;
}

// ---------------------------------------------------------------------------

// Einmal beim Start: Knöpfe verbinden. onApply = „Übernehmen“ (Ablauf in main.js).
export function initSync({ onApply }) {
  $("#sync-later").addEventListener("click", hideSyncDialog);
  $("#sync-apply").addEventListener("click", onApply);
  $("#sync-all-pc").addEventListener("click", () => chooseAll("pc"));
  $("#sync-all-pad").addEventListener("click", () => chooseAll("pad"));

  // Ein Klick-Handler für alle Zeilen: data-side = PC/Pad wählen, data-toggle = auf-/zuklappen
  $("#sync-rows").addEventListener("click", (e) => {
    const item = e.target.closest("[data-id]");
    if (!item) return;
    const sideBtn = e.target.closest("button[data-side]");
    if (sideBtn) setSyncChoice([item.dataset.id], sideBtn.dataset.side);
    else if (e.target.closest("button[data-toggle]")) toggleSyncRow(item.dataset.id);
  });

  // Esc wirkt wie „Später“
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && dialogOpen) {
      e.preventDefault();
      hideSyncDialog();
    }
  });
}

// „alle PC“ / „alle Pad“: alle Zeilen, die gerade angezeigt werden
function chooseAll(side) {
  const ids = [...document.querySelectorAll("#sync-rows [data-id]")].map((el) => el.dataset.id);
  setSyncChoice(ids, side);
}

// Baut die Zeilen neu (nur wenn sich die Menge der Zeilen geändert hat, damit der Fokus beim
// Wählen auf dem Knopf bleibt). Danach setzt renderSync nur noch Werte und die Vergleichsansicht.
function buildRows(rows) {
  const box = $("#sync-rows");
  box.replaceChildren();
  for (const r of rows) {
    const item = make("div", "sync-item");
    item.dataset.id = r.id;

    const row = make("div", "sync-row");
    // Name und Kurzinfo als Knopf: klappt den Vergleich auf (aria-expanded für Screenreader)
    const toggle = make("button", "sync-label");
    toggle.type = "button";
    toggle.dataset.toggle = "";
    toggle.setAttribute("aria-controls", `sync-diff-${r.id}`);
    const text = make("span", "sync-text");
    text.append(make("span", "sync-name"), make("span", "sync-summary"));
    toggle.append(make("span", "sync-arrow"), text);

    // Umschalter PC / Pad als Gruppe von Optionsknöpfen (role="radio" für Screenreader)
    const choice = make("div", "sync-choice");
    choice.setAttribute("role", "radiogroup");
    for (const [side, label] of [["pc", "PC"], ["pad", "Pad"]]) {
      const btn = make("button", null, label);
      btn.type = "button";
      btn.setAttribute("role", "radio");
      btn.dataset.side = side;
      choice.append(btn);
    }
    row.append(toggle, choice);

    // Vergleichsansicht, Inhalt setzt renderDiff
    const diff = make("div", "sync-diff");
    diff.id = `sync-diff-${r.id}`;
    item.append(row, diff);
    box.append(item);
  }
}

// Vergleichsansicht einer Zeile: Kopf (– | PC | Pad), dann je Unterschied eine Zeile.
// Die verworfene Seite ist abgedunkelt; ohne Wahl keine.
function renderDiff(box, diffs, side) {
  box.replaceChildren();
  const head = make("div", "sync-diff-row sync-diff-head");
  head.append(make("span"), make("span", null, "PC"), make("span", null, "Pad"));
  box.append(head);
  for (const d of diffs) {
    const line = make("div", "sync-diff-row");
    line.append(
      make("span", "sync-what", d.what),
      make("span", side === "pad" ? "dim" : null, d.pc),
      make("span", side === "pc" ? "dim" : null, d.pad),
    );
    box.append(line);
  }
}

// Nach jeder Zustandsänderung aufgerufen.
export function renderSync(s) {
  dialogOpen = s.syncDialog;
  $("#sync-backdrop").hidden = !s.syncDialog;
  if (!s.syncDialog) return;

  const { rows, equal } = syncRows(s);
  const key = rows.map((r) => r.id).join(",");
  if (key !== shownKey) {
    shownKey = key;
    buildRows(rows);
  }

  // Werte der Zeilen: Name, Kurzinfo, gewählte Seite, Vergleichsansicht
  for (const r of rows) {
    const item = $(`#sync-rows [data-id="${r.id}"]`);
    const open = s.syncExpanded === r.id;
    const side = syncChoice(s, r);
    item.querySelector(".sync-arrow").textContent = open ? "▾" : "▸";
    item.querySelector("[data-toggle]").setAttribute("aria-expanded", String(open));
    item.querySelector(".sync-name").textContent = r.name;
    item.querySelector(".sync-summary").textContent = r.summary;
    item.querySelector(".sync-choice").setAttribute("aria-label", `Stand behalten für ${r.name}`);
    item.querySelectorAll("button[data-side]").forEach((btn) =>
      btn.setAttribute("aria-checked", String(btn.dataset.side === side)));
    const diff = item.querySelector(".sync-diff");
    diff.hidden = !open;
    if (open) renderDiff(diff, syncDiffs(s, r.id), side);
  }

  $("#sync-equal").textContent = equal === 0 ? ""
    : equal === 1 ? "1 weiteres Profil ist auf beiden Seiten gleich."
    : `${equal} weitere Profile sind auf beiden Seiten gleich.`;

  // „Übernehmen“ erst, wenn jede Zeile gewählt ist und das Ergebnis 1–8 Profile hat
  const result = syncResult(s);
  let hint = "";
  if (!result) hint = "Bitte in jeder Zeile PC oder Pad wählen.";
  else {
    const count = Object.keys(result.profiles).length;
    if (count < 1) hint = "Mindestens ein Profil muss bleiben.";
    else if (count > PROFILE_MAX) hint = `Das wären ${count} Profile – höchstens ${PROFILE_MAX} sind möglich.`;
  }
  if (!hint && !s.connected) hint = "Pad nicht verbunden.";
  $("#sync-hint").textContent = hint;
  $("#sync-apply").disabled = hint !== "" || s.transferring;
}
