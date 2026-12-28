// Signet Studio – Kopfleiste
// Zeichnet Rückgängig/Wiederholen, Speicherstand, Übertragungsstand bzw. „Abgleich offen“ und
// Statusleuchte aus dem Zustand. Die Knöpfe Diagnose und Einstellungen öffnen das jeweilige
// Overlay (ui/overlay.js).
import {
  canRedo, canUndo, fwUpdateAvailable, getState, pendingProfiles, removedProfiles, setOverlay, settingsPending, showSyncDialog,
  studioUpdateAvailable,
} from "../state.js";

const $ = (sel) => document.querySelector(sel);

// Textfelder behalten bei Strg+Z/Strg+Y ihr eigenes Rückgängig. Dazu zählt auch das Aufnahmefeld
// für Tastenkürzel (readonly): dort wird Strg+Z als Kürzel aufgenommen.
const TEXT_TYPES = ["text", "number", "search", "email", "url", "password"];
function isTextField(el) {
  return el?.tagName === "TEXTAREA" || (el?.tagName === "INPUT" && TEXT_TYPES.includes(el.type));
}

// Einmal beim Start: Knöpfe und Tastenkürzel verbinden.
// onTransfer, onUndo, onRedo werden bei „Übertragen“, Rückgängig bzw. Wiederholen aufgerufen
// (die Abläufe liegen in main.js).
export function initHeader({ onTransfer, onUndo, onRedo }) {
  $("#undo-btn").addEventListener("click", onUndo);
  $("#redo-btn").addEventListener("click", onRedo);
  // Strg+Z / Strg+Y im ganzen Fenster, außer in Textfeldern. Alt ausgeschlossen, weil AltGr unter
  // Windows als Strg+Alt ankommt. e.code = Lage der Taste (KeyZ, KeyY), unabhängig vom Layout.
  document.addEventListener("keydown", (e) => {
    if (!e.ctrlKey || e.altKey || e.shiftKey || e.metaKey || isTextField(e.target)) return;
    if (e.code === "KeyZ") { e.preventDefault(); onUndo(); }
    else if (e.code === "KeyY") { e.preventDefault(); onRedo(); }
  });
  $("#transfer-btn").addEventListener("click", onTransfer);
  $("#sync-open-btn").addEventListener("click", showSyncDialog);   // Abgleich-Dialog wieder öffnen
  // Overlay-Knöpfe: öffnen ihr Overlay; ist es schon offen, schließt ein zweiter Klick es wieder
  document.querySelectorAll(".topbar [data-open]").forEach((btn) =>
    btn.addEventListener("click", () => {
      const name = btn.dataset.open;
      setOverlay(getState().overlay === name ? null : name);
    }));
}

// Text für das, was nicht auf dem Pad ist:
// „1 Profil“, „2 Profile“, „Einstellungen“, „1 Profil und Einstellungen“
function pendingText(n, withSettings) {
  const parts = [];
  if (n > 0) parts.push(n === 1 ? "1 Profil" : `${n} Profile`);
  if (withSettings) parts.push("Einstellungen");
  return parts.join(" und ");
}

// Nach jeder Zustandsänderung aufgerufen.
export function renderHeader(s) {
  // Rückgängig / Wiederholen nur, wenn es einen Schritt gibt (nicht bei offenem Abgleich-Dialog)
  $("#undo-btn").disabled = !canUndo(s);
  $("#redo-btn").disabled = !canRedo(s);

  // Speicherstand auf dem PC (profiles.json): „✓ Gespeichert“ bzw. „Nicht gespeichert“, Meldung als Tooltip
  const save = $("#save-info");
  save.textContent = s.saved === null ? "" : s.saved ? "✓ Gespeichert" : "Nicht gespeichert";
  save.title = s.saved === false ? s.saveError : "";
  save.classList.toggle("error", s.saved === false);

  // Übertragungsstand: was nicht auf dem Pad ist (geänderte, neue und gelöschte Profile), und
  // Knopf „Übertragen“. Bei offenem Abgleich stattdessen nur der Knopf „Abgleich offen“:
  // Übertragen würde dann Änderungen auf dem Pad ohne Rückfrage überschreiben.
  // Automatisch übertragen: Knopf nur nach einem Fehler (Hinweis steht da, Übertragen läuft nicht).
  const n = pendingProfiles(s).length + removedProfiles(s).length;
  const withSettings = settingsPending(s);
  const pending = n > 0 || withSettings;
  const auto = s.studio.auto_transfer;
  const failed = !!s.transferInfo && !s.transferring;
  let info = "";
  if (s.transferInfo) info = s.transferInfo;                 // „Überträgt …“ oder Fehlertext
  else if (s.syncOpen) info = "";
  else if (pending) info = `${pendingText(n, withSettings)} nicht auf dem Pad`;
  else if (s.draft && s.padData) {                           // ohne bekannten Pad-Stand kein Hinweis
    info = auto ? "✓ Pad aktuell · überträgt automatisch" : "✓ Pad aktuell";
  }
  $("#sync-info").textContent = info;
  $("#sync-info").title = info;                                // voller Text, falls gekürzt
  $("#sync-open-btn").hidden = !s.syncOpen;
  $("#transfer-btn").hidden = !pending || s.syncOpen || (auto && !failed);
  $("#transfer-btn").disabled = !s.connected || s.transferring;

  // Knopf des offenen Overlays als aktiv markieren (aria-pressed: auch für Screenreader)
  document.querySelectorAll(".topbar [data-open]").forEach((btn) =>
    btn.setAttribute("aria-pressed", String(btn.dataset.open === s.overlay)));

  // Punkt am Knopf „Einstellungen“ (CSS), solange es dort unter „Updates“ etwas zu aktualisieren gibt
  const update = fwUpdateAvailable(s) || studioUpdateAvailable(s);
  $("#settings-btn").classList.toggle("has-update", update);
  $("#settings-btn").title = update ? "Update verfügbar" : "";

  // Statusleuchte: Farbe wie die LED-Leiste (blau = Studio verbunden), sonst orange.
  // Kurzer Text in der Leiste, die ausführliche Meldung als Tooltip.
  $("#status-box").className = `status ${s.statusOk ? "connected" : "disconnected"}`;
  // Verbunden: Farbe „Studio verbunden“ aus der Studio-Kopie (wie die LED-Leiste); sonst bleibt
  // es Studios eigenes Orange für „nicht verbunden“ / „Fehler“ (CSS)
  const studioColor = s.draft?.settings.led?.colors?.studio;
  if (studioColor) $("#status-box").style.setProperty("--status-color", studioColor);
  else $("#status-box").style.removeProperty("--status-color");
  $("#status").textContent = s.statusText;
  $("#status-box").title = s.statusDetail || s.statusText;
}
