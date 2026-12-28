// Signet Studio – Belegung (rechte Spalte)
// Zeigt je nach Auswahl auf dem Pad den Editor für eine Taste (Anzeigename, Reiter Kurz | Lang) oder
// den Drehregler (vier Reiter: links drehen, rechts drehen, kurz drücken, lang drücken), einen Hinweis
// für die Statusleiste bzw. keine Auswahl.
// Die Felder werden nur beim Wechsel der Auswahl neu gefüllt, damit beim Tippen nichts verloren geht.
// „Aktion testen“ testet die aktuelle Eingabe, auch wenn sie noch nicht übernommen ist.
// PC-Aktionen (App, Website, Systemkommando) führt Studio aus, auch beim Testen.
import {
  actionLabel, decodeText, encodeText, hidFromEventCode, keyName, layoutName, MEDIA, MEDIA_CODES, MOD, SYSTEM_OPS,
} from "../keymap.js";
import {
  editedProfile, encAction, getState, isPcAction, keyAction, keyDisplayName, keyNameError, pcActionError, select,
  setEncAction, setEncPart, setKeyBinding, setKeyPart,
} from "../state.js";

const TEXT_MAX = 64;          // höchstens so viele Tastendrücke pro Text (wie in der Firmware)
const TESTABLE_OPS = ["lock", "custom"];   // testbare Systemkommandos; die anderen beenden die Sitzung o. Ä.

const $ = (sel) => document.querySelector(sel);

let shown = null;             // Auswahl, für die die Felder zuletzt gefüllt wurden
let shownPart = null;         // Reiter, für den sie gefüllt wurden (Taste: kurz/lang, Drehregler: Teil)
let shownProfile = null;      // Profil (Objekt), aus dem sie gefüllt wurden
let capturedCode = null;      // HID-Code der aufgenommenen Taste (noch nicht übernommen, daher nicht im Zustand)
let shownTestError = "";      // zuletzt angezeigter Fehler eines Tests

// ---------------------------------------------------------------------------

// Einmal beim Start: Bedienelemente verbinden.
// onTest(action) startet den Test (Ablauf in main.js), onTest(null) bricht den Countdown ab.
export function initBinding({ onTest }) {
  // Auswahl der Medientasten in fester Reihenfolge
  for (const code of MEDIA_CODES) {
    const option = document.createElement("option");
    option.value = String(code);
    option.textContent = MEDIA[code];
    $("#media-code").append(option);
  }
  // Auswahl der Systemkommandos
  for (const [op, label] of SYSTEM_OPS) {
    const option = document.createElement("option");
    option.value = op;
    option.textContent = label;
    $("#system-op").append(option);
  }

  $("#action-type").addEventListener("change", () => setType($("#action-type").value));
  ["#mod-ctrl", "#mod-alt", "#mod-shift", "#mod-win"].forEach((id) =>
    $(id).addEventListener("change", updatePreview));
  $("#key-capture").addEventListener("keydown", onCaptureKeydown);
  $("#text-input").addEventListener("input", updatePreview);
  $("#media-code").addEventListener("change", updatePreview);
  ["#app-path", "#app-args", "#web-url", "#system-line"].forEach((id) =>
    $(id).addEventListener("input", updatePreview));
  $("#system-op").addEventListener("change", () => {
    updateSystemFields();
    updatePreview();
    updateTestButton(getState());        // nicht jedes Kommando ist testbar
  });
  $("#apply-btn").addEventListener("click", applyEdit);
  $("#cancel-btn").addEventListener("click", () => select(null));
  // Aktion testen: während des Countdowns bricht ein zweiter Klick ab; sonst die Eingabe prüfen
  // (gleiche Meldung wie bei „Übernehmen“) und den Test starten
  $("#test-btn").addEventListener("click", () => {
    if (getState().test?.stage === "count") { onTest(null); return; }
    const { action, error } = buildAction();
    if (error) { $("#editor-error").textContent = error; return; }
    $("#editor-error").textContent = "";
    onTest(action);
  });
  // Reiter: Kurz | Lang bei Tasten, vier Teile beim Drehregler
  $("#key-tabs").addEventListener("click", (e) => {
    const tab = e.target.closest("button[data-part]");
    if (tab) setKeyPart(tab.dataset.part);
  });
  $("#enc-tabs").addEventListener("click", (e) => {
    const tab = e.target.closest("button[data-part]");
    if (tab) setEncPart(tab.dataset.part);
  });
}

// Nach jeder Zustandsänderung aufgerufen.
export function renderBinding(s) {
  const sel = s.selected;
  const isKey = typeof sel === "number";
  const isEnc = sel === "enc";
  $("#editor").hidden = (!isKey && !isEnc) || s.catalogOpen;   // Katalog: ui/catalog.js
  $("#key-name-field").hidden = !isKey;
  $("#key-tabs").hidden = !isKey;
  $("#enc-tabs").hidden = !isEnc;
  $("#led-editor").hidden = sel !== "led";
  $("#binding-hint").hidden = sel !== null;
  // Bearbeiten geht auch ohne Pad; nur ganz ohne Profile (erster Start) gibt es nichts zu wählen
  $("#binding-hint").textContent = editedProfile(s)
    ? "Taste, Drehregler oder Statusleiste auf dem Pad anklicken."
    : "Noch keine Profile – bitte das Pad anschließen.";
  // Hinweis unter „Übernehmen“: wie die Änderung aufs Pad kommt (G2b)
  $("#apply-hint").textContent = s.studio.auto_transfer
    ? "„Übernehmen“ merkt die Änderung in Studio vor. Aufs Pad geht sie automatisch."
    : "„Übernehmen“ merkt die Änderung in Studio vor. Aufs Pad kommt sie mit „Übertragen“ oben links.";
  document.querySelectorAll("#key-tabs button[data-part]").forEach((tab) =>
    tab.setAttribute("aria-selected", String(tab.dataset.part === s.keyPart)));
  document.querySelectorAll("#enc-tabs button[data-part]").forEach((tab) =>
    tab.setAttribute("aria-selected", String(tab.dataset.part === s.encPart)));

  // Felder nur füllen, wenn eine andere Taste, ein anderer Reiter oder ein anderes Profil gewählt wurde
  // oder sich das Profil geändert hat (z. B. zurückgesetzt). Beim Tippen ändert sich keins davon.
  // Der Anzeigename wird nur bei anderer Taste bzw. anderem Profil neu gefüllt, nicht beim Reiterwechsel.
  const profile = editedProfile(s);
  const part = isKey ? s.keyPart : isEnc ? s.encPart : null;
  const newTarget = sel !== shown || profile !== shownProfile;
  if (newTarget || part !== shownPart) {
    if (isKey && newTarget) $("#key-name").value = keyDisplayName(profile, sel);
    shown = sel;
    shownPart = part;
    shownProfile = profile;
    if (isKey) fillEditor(`Taste T${sel}`, keyAction(profile, sel, part));
    else if (isEnc) fillEditor("Drehregler", encAction(profile, part));
  }

  // Fehler eines Tests einmal im Editor anzeigen (wie die Meldungen von „Übernehmen“)
  if (s.testError !== shownTestError) {
    shownTestError = s.testError;
    if (s.testError) $("#editor-error").textContent = s.testError;
  }
  updateTestButton(s);
}

// Knopf „Aktion testen“: Beschriftung nach dem Stand des Tests, gesperrt ohne Pad (außer bei
// PC-Aktionen) und bei Aktionen, die sich nicht testen lassen (Grund als Tooltip). Während des Countdowns bleibt er bedienbar
// (zum Abbrechen). Auch aus setType() aufgerufen, weil der Typ nur in der Auswahlliste steht.
function updateTestButton(s) {
  const btn = $("#test-btn");
  const type = $("#action-type").value;
  const test = s.test;
  let reason = "";
  if (type === "none") reason = "Keine Aktion – nichts zu testen";
  else if (type === "profile_next") reason = "Profilwechsel lässt sich nicht testen";
  else if (type === "system" && !TESTABLE_OPS.includes($("#system-op").value)) reason = "Dieses Kommando ist nicht testbar";
  else if (!isPcAction(type) && !s.connected) reason = "Pad nicht verbunden";
  let label = "Aktion testen";
  if (test?.stage === "count") label = `Abbrechen (${test.left})`;
  else if (test?.stage === "run") label = "Läuft …";
  else if (test?.stage === "done") label = "✓ Ausgeführt";
  $("#test-label").textContent = label;
  $("#test-icon").hidden = !!test;                      // Play-Symbol nur im Ruhezustand
  btn.disabled = test?.stage === "run" || (test?.stage !== "count" && reason !== "");
  btn.title = test?.stage === "count"
    ? "Klicken zum Abbrechen"
    : reason || "Nach 3 s ausführen – Zeit, um ins Zielfenster zu wechseln";
}

// ---------------------------------------------------------------------------
// Editor

// Füllt die Aktionsfelder mit der Aktion des gewählten Reiters.
function fillEditor(title, action) {
  $("#editor-title").textContent = title;
  $("#editor-error").textContent = "";

  // Tastenkürzel-Felder vorbelegen
  const mods = action.type === "shortcut" ? action.mods : 0;
  $("#mod-ctrl").checked = (mods & (MOD.CTRL | MOD.RCTRL)) !== 0;
  $("#mod-alt").checked = (mods & MOD.ALT) !== 0;
  $("#mod-shift").checked = (mods & (MOD.SHIFT | MOD.RSHIFT)) !== 0;
  $("#mod-win").checked = (mods & (MOD.WIN | MOD.RWIN)) !== 0;
  capturedCode = action.type === "shortcut" ? action.code : null;
  $("#key-capture").value = capturedCode !== null ? keyName(capturedCode) : "";

  // Text-Feld vorbelegen ("⏎" und "⇥" aus der Anzeige zurück in echte Zeichen)
  $("#text-input").value = action.type === "text"
    ? decodeText(action.codes).replace(/⏎/g, "\n").replace(/⇥/g, "\t")
    : "";

  // Medientaste vorbelegen (sonst die erste der Liste)
  $("#media-code").value = String(action.type === "media" ? action.code : MEDIA_CODES[0]);

  // PC-Aktionen vorbelegen (Systemkommando sonst „Sperren“)
  $("#app-path").value = action.type === "app" ? action.path ?? "" : "";
  $("#app-args").value = action.type === "app" ? action.args ?? "" : "";
  $("#web-url").value = action.type === "web" ? action.url ?? "" : "";
  $("#system-op").value = action.type === "system" ? action.op : SYSTEM_OPS[0][0];
  $("#system-line").value = action.type === "system" && action.op === "custom" ? action.line ?? "" : "";
  updateSystemFields();

  setType(action.type);
}

// Typ umschalten: passende Eingabefelder zeigen
function setType(type) {
  $("#action-type").value = type;
  $("#shortcut-box").hidden = type !== "shortcut";
  $("#text-box").hidden = type !== "text";
  $("#media-box").hidden = type !== "media";
  $("#profile-box").hidden = type !== "profile_next";
  $("#app-box").hidden = type !== "app";
  $("#web-box").hidden = type !== "web";
  $("#system-box").hidden = type !== "system";
  updatePreview();
  updateTestButton(getState());
}

// Systemkommando: Befehlszeile nur bei „Eigener Befehl“, Hinweis passend zum Kommando
function updateSystemFields() {
  const custom = $("#system-op").value === "custom";
  $("#system-line-field").hidden = !custom;
  $("#system-hint").textContent = custom
    ? "Läuft unsichtbar über cmd /C, ohne Konsolenfenster. Nur, wenn Studio läuft."
    : "Wird ohne Rückfrage ausgeführt. Nur, wenn Studio läuft.";
}

// Modifier-Bitmaske aus den Häkchen bilden
function selectedMods() {
  let m = 0;
  if ($("#mod-ctrl").checked) m |= MOD.CTRL;
  if ($("#mod-alt").checked) m |= MOD.ALT;
  if ($("#mod-shift").checked) m |= MOD.SHIFT;
  if ($("#mod-win").checked) m |= MOD.WIN;
  return m;
}

// Baut aus den Eingaben die Aktion im Protokollformat.
// Liefert { action } oder { error }.
function buildAction() {
  const type = $("#action-type").value;
  if (type === "none") return { action: { type: "none" } };
  if (type === "profile_next") return { action: { type: "profile_next" } };
  if (type === "media") return { action: { type: "media", code: Number($("#media-code").value) } };

  // PC-Aktionen: Felder ohne Leerzeichen am Anfang und Ende, Prüfung wie in der Firmware (state.js)
  if (isPcAction(type)) {
    let action;
    if (type === "app") {
      // args immer mitschreiben (ggf. leer), so wie die Firmware das Profil zurückgibt
      action = { type: "app", path: $("#app-path").value.trim(), args: $("#app-args").value.trim() };
    } else if (type === "web") {
      action = { type: "web", url: $("#web-url").value.trim() };
    } else {
      const op = $("#system-op").value;
      action = op === "custom" ? { type: "system", op, line: $("#system-line").value.trim() } : { type: "system", op };
    }
    const error = pcActionError(action);
    return error ? { error } : { action };
  }

  if (type === "shortcut") {
    if (capturedCode === null) return { error: "Bitte eine Taste aufnehmen." };
    return { action: { type: "shortcut", mods: selectedMods(), code: capturedCode } };
  }

  // Text
  const text = $("#text-input").value;
  if (text.length === 0) return { error: "Bitte einen Text eingeben." };
  const { codes, unsupported } = encodeText(text);
  if (unsupported.length > 0) {
    return { error: `Diese Zeichen gibt es im Layout ${layoutName()} nicht: ${unsupported.join(" ")}` };
  }
  if (codes.length > TEXT_MAX) {
    return { error: `Zu lang: ${codes.length} Tastendrücke, erlaubt sind ${TEXT_MAX}.` };
  }
  return { action: { type: "text", codes } };
}

// Vorschau und Zähler aktualisieren
function updatePreview() {
  const type = $("#action-type").value;
  if (type === "text") {
    const { codes } = encodeText($("#text-input").value);
    $("#text-info").textContent = `${codes.length} / ${TEXT_MAX} Tastendrücke`;
  }
  const { action, error } = buildAction();
  $("#preview").textContent = action ? `Ergebnis: ${actionLabel(action)}` : "";
  // Fehler live nur beim Text zeigen (z. B. unbekannte Zeichen); sonst erst beim Übernehmen
  const showError = type === "text" && $("#text-input").value.length > 0;
  $("#editor-error").textContent = showError && error ? error : "";
}

// Taste im Aufnahmefeld gedrückt: Position und Modifier übernehmen
function onCaptureKeydown(e) {
  e.preventDefault();            // Tab, Enter usw. nicht im Fenster wirken lassen
  const code = hidFromEventCode(e.code);
  if (code === null) return;     // reine Modifier-Taste (Strg, Umschalt …) oder unbekannt
  capturedCode = code;
  $("#key-capture").value = keyName(code);
  $("#mod-ctrl").checked = e.ctrlKey;
  $("#mod-alt").checked = e.altKey;
  $("#mod-shift").checked = e.shiftKey;
  // Win nicht automatisch: Windows fängt die meisten Win-Kombinationen vorher ab
  updatePreview();
}

// Eintrag aus dem Katalog auf den gewählten Reiter setzen. Der Name gilt nur, wenn das Feld
// Anzeigename leer ist (ein dort schon getippter Name bleibt).
export function applyCatalogAction(action, name) {
  if (shown === "enc") setEncAction(shownPart, action);
  else setKeyBinding(shown, shownPart, action, $("#key-name").value.trim() || name);
}

// "Übernehmen": in der Studio-Kopie setzen (aufs Pad erst mit „Übertragen“). Die Auswahl bleibt.
// Taste: Anzeigename und Aktion des gewählten Reiters (kurz/lang); Drehregler: Aktion des Reiters.
function applyEdit() {
  const { action, error } = buildAction();
  if (error) { $("#editor-error").textContent = error; return; }
  if (shown === "enc") {
    setEncAction(shownPart, action);
    return;
  }
  const name = $("#key-name").value.trim();
  const nameError = keyNameError(name);
  if (nameError) { $("#editor-error").textContent = nameError; return; }
  setKeyBinding(shown, shownPart, action, name);
}
