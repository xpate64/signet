// Signet Studio – Overlays (Diagnose, Einstellungen)
// Ein Overlay liegt unter der Kopfleiste über den drei Spalten. Geöffnet wird es über die
// Knöpfe in der Kopfleiste (ui/header.js), geschlossen über „Schließen“ oder Esc.
// Inhalte: Einstellungen (ui/settings.js), Diagnose (ui/diag.js).
import { setOverlay } from "../state.js";

const $ = (sel) => document.querySelector(sel);

// Titel je Overlay
const TITLES = {
  diag: "Diagnose",
  settings: "Einstellungen",
};

let open = null;              // zuletzt gezeichnetes Overlay, für den Wechsel der Inhalte

// Einmal beim Start: „Schließen“ und Esc verbinden.
export function initOverlay() {
  $("#overlay-close").addEventListener("click", () => setOverlay(null));
  // Esc schließt ein offenes Overlay; sonst bleibt die Taste unberührt
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && open) {
      e.preventDefault();
      setOverlay(null);
    }
  });
}

// Nach jeder Zustandsänderung aufgerufen.
export function renderOverlay(s) {
  $("#overlay").hidden = !s.overlay;
  if (s.overlay === open) return;          // nichts gewechselt
  open = s.overlay;
  if (!open) return;
  $("#overlay-title").textContent = TITLES[open];
  // Nur den Inhalt des gewählten Overlays zeigen
  document.querySelectorAll("#overlay [data-overlay]").forEach((el) => {
    el.hidden = el.dataset.overlay !== open;
  });
}
