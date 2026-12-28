// Signet Studio – „Aus Katalog“
// Ersetzt in der rechten Spalte vorübergehend den Editor: Suchfeld, Liste mit Gruppen, „Übernehmen“
// und „Zurück“. Der Inhalt steht in catalog.js.
import { catalogGroups } from "../catalog.js";
import { layoutName, shortcutLabel } from "../keymap.js";
import { ENC_PARTS, setCatalogOpen } from "../state.js";

const $ = (sel) => document.querySelector(sel);

let shownLayout = null;       // Layout, für das die Liste gebaut ist; null = Katalog geschlossen
let chosen = null;            // gewählter Eintrag (Bezeichnung) oder null

// Einmal beim Start. onApply(action, name) übernimmt den gewählten Eintrag (ui/binding.js).
export function initCatalog({ onApply }) {
  $("#catalog-btn").addEventListener("click", () => setCatalogOpen(true));
  $("#catalog-back").addEventListener("click", () => setCatalogOpen(false));
  $("#catalog-search").addEventListener("input", buildList);
  $("#catalog-list").addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-label]");
    if (btn) choose(btn.dataset.label);
  });
  $("#catalog-apply").addEventListener("click", () => {
    const item = catalogGroups().flatMap((g) => g.items).find((i) => i.label === chosen);
    if (!item) return;
    onApply(item.action, item.name);
    setCatalogOpen(false);
  });
}

// Nach jeder Zustandsänderung aufgerufen. Die Liste wird nur beim Öffnen und bei einem anderen
// Tastaturlayout neu gebaut.
export function renderCatalog(s) {
  $("#catalog").hidden = !s.catalogOpen;
  if (!s.catalogOpen) { shownLayout = null; return; }
  const part = s.selected === "enc"
    ? `Drehregler · ${ENC_PARTS.find(([p]) => p === s.encPart)[1]}`
    : `Taste T${s.selected} · ${s.keyPart === "long" ? "Lang" : "Kurz"}`;
  $("#catalog-title").textContent = `Katalog für ${part}`;
  if (shownLayout === layoutName()) return;
  const opened = shownLayout === null;
  shownLayout = layoutName();
  if (opened) $("#catalog-search").value = "";
  buildList();
  if (opened) $("#catalog-search").focus();
}

// Liste passend zum Suchfeld bauen; gesucht wird in Bezeichnung und Tastenkürzel. Die Wahl beginnt neu.
function buildList() {
  const search = $("#catalog-search").value.trim().toLowerCase();
  const list = $("#catalog-list");
  list.replaceChildren();
  for (const { title, items } of catalogGroups()) {
    const rows = [];
    for (const { label, action } of items) {
      const keys = action.type === "shortcut" ? shortcutLabel(action.mods, action.code) : "";
      if (!`${label} ${keys}`.toLowerCase().includes(search)) continue;
      const btn = document.createElement("button");
      btn.type = "button";
      btn.dataset.label = label;
      const keysEl = document.createElement("span");
      keysEl.className = "keys";
      keysEl.textContent = keys;
      btn.append(label, keysEl);
      rows.push(btn);
    }
    if (rows.length === 0) continue;                 // Gruppe ohne Treffer weglassen
    const head = document.createElement("div");
    head.className = "catalog-group";
    head.textContent = title;
    list.append(head, ...rows);
  }
  if (!list.firstChild) list.textContent = "Nichts gefunden.";
  choose(null);
}

// Eintrag wählen (null = keiner): markieren und „Übernehmen“ freigeben
function choose(label) {
  chosen = label;
  $("#catalog-list").querySelectorAll("button").forEach((btn) =>
    btn.setAttribute("aria-pressed", String(btn.dataset.label === label)));
  $("#catalog-apply").disabled = label === null;
}
