// Signet Studio – Overlay „Einstellungen“ (Inhalt)
// Kasten „Pad“: Zeit für langes Drücken. Eine Eingabe wird auf den nächsten 50er-Schritt gerundet
// und auf 200–2000 ms begrenzt; das Feld zeigt dann den korrigierten Wert. Übernommen wird bei Enter,
// beim Verlassen des Felds oder mit den Pfeilen des Zahlenfelds (Ereignis "change").
// onLongMs(value) übernimmt den Wert (Ablauf in main.js: Studio-Kopie, bei Pad sofort übertragen).
// Schalter „Automatisch aufs Pad übertragen“: onAutoTransfer(on) speichert ihn in studio.json
// und schaltet das automatische Übertragen (Ablauf in main.js).
// Kasten „Studio“: Tastaturlayout am PC; onKeyboardLayout(id) speichert die Wahl in studio.json.
// „Mit Windows starten“: onAutostart(on) schaltet den Eintrag in der Registry.
// Beides gibt es auch im Assistenten (Schritt „Grundeinstellungen“): data-setting kennzeichnet die Elemente,
// hier werden immer alle mit derselben Kennzeichnung verbunden und gezeichnet.
// „Einrichtungsassistent“: startet ihn erneut (ui/setup.js).
// „Beenden“: onQuit() beendet Studio ganz.
// Kasten „Daten“: Backup erstellen, Wiederherstellen, Alles zurücksetzen. Die Abläufe liegen in
// main.js (onBackup, onRestore, onRestoreConfirm, onResetConfirm), die Rückfrage im Zustand (dataAsk).
// Kasten „Updates“: Firmware des Pads; onFwUpdate() überträgt die in Studio eingebaute (main.js).
// Darunter Studio selbst: onStudioCheck() fragt GitHub nach der neuesten Version, onStudioDownload() öffnet
// die Seite zum Herunterladen im Browser. Schalter „Automatisch nach Updates suchen“: onUpdateCheck(on)
// speichert ihn in studio.json.
import { isSupportedLayout, LAYOUTS } from "../keymap.js";
import {
  activeKeyboardLayout, fwRunning, fwUpdateAvailable, getState, keyboardLayoutId, LONG_MS_MAX, LONG_MS_MIN, LONG_MS_STEP, setDataAsk,
  setDataInfo, startSetup, studioUpdateAvailable,
} from "../state.js";

const $ = (sel) => document.querySelector(sel);
const settingEls = (name) => document.querySelectorAll(`[data-setting="${name}"]`);

// Rundet auf den nächsten Schritt und begrenzt auf den erlaubten Bereich.
function normalizeLongMs(raw) {
  const rounded = Math.round(raw / LONG_MS_STEP) * LONG_MS_STEP;
  return Math.min(LONG_MS_MAX, Math.max(LONG_MS_MIN, rounded));
}

// Einmal beim Start: Feld verbinden.
export function initSettings({ onLongMs, onAutoTransfer, onKeyboardLayout, onBackup, onRestore,
  onRestoreConfirm, onResetConfirm, onAutostart, onQuit, onFwUpdate, onStudioCheck, onStudioDownload,
  onUpdateCheck }) {
  $("#fw-update").addEventListener("click", onFwUpdate);
  $("#studio-check").addEventListener("click", onStudioCheck);
  $("#studio-download").addEventListener("click", onStudioDownload);
  $("#update-check").addEventListener("click", () => onUpdateCheck(!getState().studio.update_check));
  settingEls("autostart").forEach((el) => el.addEventListener("click", () => onAutostart(!getState().autostart)));
  $("#setup-start").addEventListener("click", startSetup);
  $("#quit-btn").addEventListener("click", onQuit);

  // Daten: erster Klick fragt nach (Wiederherstellen erst nach der Wahl der Datei), zweiter führt aus
  $("#backup-save").addEventListener("click", onBackup);
  $("#backup-restore").addEventListener("click", async () => {
    if (getState().dataAsk === "restore") { onRestoreConfirm(); return; }
    await onRestore();
    $("#backup-restore").focus();           // nach dem Dialog: Verlassen des Knopfs bricht die Rückfrage ab
  });
  $("#reset-all").addEventListener("click", () => {
    if (getState().dataAsk === "reset") { onResetConfirm(); return; }
    setDataAsk("reset");
    setDataInfo("Ersetzt alle Profile durch ein leeres „Profile1“ und setzt die Pad-Einstellungen zurück. " +
      "Die Studio-Einstellungen bleiben. Noch einmal klicken zum Ausführen.");
  });
  // Verlassen des Knopfs (Fokus woanders, z. B. Klick daneben) bricht eine offene Rückfrage ab
  const cancelAsk = (ask) => () => {
    if (getState().dataAsk === ask) { setDataAsk(null); setDataInfo(""); }
  };
  $("#backup-restore").addEventListener("blur", cancelAsk("restore"));
  $("#reset-all").addEventListener("blur", cancelAsk("reset"));

  // Tastaturlayout: nur unterstützte Einträge sind wählbar (die anderen sind gesperrt)
  settingEls("keyboard-layout").forEach((el) =>
    el.addEventListener("change", (e) => onKeyboardLayout(e.target.value)));

  // Schalter: jeder Klick (auch Leertaste/Enter, da ein echter Knopf) kehrt den Zustand um
  $("#auto-transfer").addEventListener("click", () => onAutoTransfer(!getState().studio.auto_transfer));

  const input = $("#long-ms");
  input.addEventListener("change", () => {
    const current = getState().draft?.settings.long_ms;
    const raw = Number(input.value);
    if (input.value === "" || Number.isNaN(raw)) {   // leer oder keine Zahl: alten Wert wieder zeigen
      input.value = current ?? "";
      return;
    }
    const value = normalizeLongMs(raw);
    input.value = value;                              // korrigierten Wert zeigen
    if (value !== current) onLongMs(value);
  });
}

// Nach jeder Zustandsänderung aufgerufen. Das Feld wird nur gesetzt, wenn es nicht gerade
// bearbeitet wird (sonst ginge beim Tippen etwas verloren).
export function renderSettings(s) {
  const input = $("#long-ms");
  input.disabled = !s.draft;
  if (document.activeElement !== input) input.value = s.draft?.settings.long_ms ?? "";
  // aria-checked: Stellung des Schalters (CSS zeichnet danach, auch für Screenreader)
  $("#auto-transfer").setAttribute("aria-checked", String(s.studio.auto_transfer));
  settingEls("autostart").forEach((el) => {
    el.setAttribute("aria-checked", String(!!s.autostart));
    el.disabled = s.autostart === null;           // Stand (noch) unbekannt
  });
  settingEls("autostart-error").forEach((el) => {
    el.textContent = s.autostartError && `Ging nicht: ${s.autostartError}`;
  });
  renderFirmware(s);
  renderStudioUpdate(s);
  renderKeyboardLayout(s);
  renderData(s);
}

// Kasten „Updates“, Zeile Firmware: Version auf dem Pad, darunter Fortschritt bzw. ob die eingebaute neuer ist.
// Der Knopf erscheint nur, wenn es etwas zu aktualisieren gibt, und bleibt während eines Updates gesperrt stehen.
function renderFirmware(s) {
  const { stage, target, percent, info, error } = s.fwUpdate;
  const running = fwRunning(s.fwUpdate);
  const available = fwUpdateAvailable(s);
  let hint = "Aktuell";
  if (running) hint = stage === "send" ? `Version ${target} wird übertragen … ${percent} %` : `Version ${target} startet …`;
  else if (!s.fwBuiltIn) hint = "In diesem Studio ist keine gültige Firmware enthalten";
  else if (!s.padInfo) hint = `Kein Pad verbunden · in Studio enthalten: ${s.fwBuiltIn}`;
  else if (available) hint = `Version ${s.fwBuiltIn} verfügbar`;
  else if (s.padInfo.outdated) hint = `Zu alt für dieses Studio, enthalten ist nur ${s.fwBuiltIn}`;
  else if (s.padInfo.fw !== s.fwBuiltIn) hint = `Neuer als die in Studio enthaltene (${s.fwBuiltIn})`;
  $("#fw-version").textContent = s.padInfo ? `Firmware ${s.padInfo.fw}` : "Firmware";
  $("#fw-hint").textContent = hint;
  $("#fw-hint").classList.toggle("available", running || available);
  $("#fw-update").hidden = !running && !available;
  $("#fw-update").disabled = running;
  // Hinweis darunter: zum laufenden bzw. letzten Update, sonst bei veralteter Firmware, was bis dahin nicht geht
  const line = $("#fw-info");
  line.textContent = info || (s.padInfo?.outdated
    ? "Die Firmware ist zu alt für dieses Studio. Bis zum Update gehen Übertragen und PC-Aktionen nicht."
    : "");
  line.classList.toggle("error", error);
}

// Zeitpunkt der letzten Prüfung: „heute, 16:40“, an anderen Tagen „28.12., 16:40“
function checkedText(date) {
  if (!date) return "Noch nicht geprüft";
  const day = date.toDateString() === new Date().toDateString()
    ? "heute"
    : date.toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit" });
  return `Zuletzt geprüft: ${day}, ${date.toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" })}`;
}

// Kasten „Updates“, Zeilen zu Studio: eigene Version, darunter ob es auf GitHub eine neuere gibt; dann die letzte
// Prüfung mit dem Knopf „Nach Updates suchen“
function renderStudioUpdate(s) {
  const { latest, checkedAt, checking, error } = s.studioUpdate;
  const available = studioUpdateAvailable(s);
  let hint = "Aktuell";
  if (!latest || !s.studioVersion) hint = "Neueste Version unbekannt";
  else if (available) hint = `Version ${latest} verfügbar`;
  else if (latest !== s.studioVersion) hint = `Neuer als die veröffentlichte (${latest})`;
  $("#studio-version").textContent = s.studioVersion ? `Studio ${s.studioVersion}` : "Studio";
  $("#studio-hint").textContent = hint;
  $("#studio-hint").classList.toggle("available", available);
  $("#studio-download").hidden = !available;
  $("#studio-checked").textContent = checking ? "Prüfung läuft …" : checkedText(checkedAt);
  $("#studio-error").textContent = error;
  $("#studio-check").disabled = checking;
  $("#update-check").setAttribute("aria-checked", String(s.studio.update_check));
}

// Kasten „Daten“: Beschriftung der Knöpfe je nach Rückfrage, Hinweis darunter
function renderData(s) {
  const none = !s.draft;                     // ohne Profile gibt es nichts zu sichern oder zurückzusetzen
  $("#backup-save").disabled = none;
  $("#reset-all").disabled = none;
  $("#backup-restore").textContent = s.dataAsk === "restore" ? "Wirklich wiederherstellen?" : "Wiederherstellen …";
  $("#reset-all").textContent = s.dataAsk === "reset" ? "Wirklich alles zurücksetzen?" : "Alles zurücksetzen …";
  const info = $("#data-info");
  info.textContent = s.dataInfo;
  info.classList.toggle("error", s.dataError);
}

// ---------------------------------------------------------------------------
// Tastaturlayout

let shownLayouts = "";        // zuletzt gezeichnete Optionen (Vergleich, damit die offene Liste bleibt)

// Optionen der Auswahl: { id, text, disabled }
//  - installierte Layouts in der Reihenfolge von Windows; ohne Zeichentabelle gesperrt
//  - das verwendete Layout, wenn es nicht installiert ist, mit „(nicht installiert)“
//  - kommt aus Windows keine Liste (Fehler, anderes System): die drei unterstützten
function layoutOptions(s, useId) {
  const installed = s.keyboardLayouts;
  if (installed.length === 0) {
    return Object.entries(LAYOUTS).map(([id, name]) => ({ id, text: name, disabled: false }));
  }
  const options = installed.map((l) => {
    const supported = isSupportedLayout(l.id);
    return { id: l.id, text: supported ? l.name : `${l.name} – noch nicht unterstützt`, disabled: !supported };
  });
  if (!installed.some((l) => l.id === useId)) {
    options.push({ id: useId, text: `${LAYOUTS[useId]} (nicht installiert)`, disabled: false });
  }
  return options;
}

function renderKeyboardLayout(s) {
  const selects = settingEls("keyboard-layout");
  const useId = keyboardLayoutId(s);
  const options = layoutOptions(s, useId);
  const key = JSON.stringify(options);
  if (key !== shownLayouts) {
    shownLayouts = key;
    selects.forEach((select) => select.replaceChildren(...options.map((o) => {
      const option = document.createElement("option");
      option.value = o.id;
      option.textContent = o.text;
      option.disabled = o.disabled;
      return option;
    })));
  }
  selects.forEach((select) => { select.value = useId; });

  // Hinweise: aktives Windows-Layout ohne Zeichentabelle (nur solange nichts gewählt ist),
  // und dass ein Wechsel gespeicherte Texte nicht umrechnet
  const active = activeKeyboardLayout(s);
  const lines = [];
  if (!s.studio.keyboard_layout && active && !isSupportedLayout(active.id)) {
    lines.push(`Aktives Windows-Layout „${active.name}“ wird noch nicht unterstützt.`);
  }
  lines.push("Vorhandene Texte werden nicht umgerechnet.");
  settingEls("keyboard-layout-hint").forEach((el) => { el.textContent = lines.join(" "); });
}
