// Signet Studio – Verbindung zur Rust-Seite (src-tauri/src/lib.rs)
// Einzige Stelle, die window.__TAURI__ benutzt und die Befehle des Pads kennt.
// Alle anderen Module rufen nur diese Funktionen auf.
// invoke("name", args) ruft eine Rust-Funktion auf, die in lib.rs mit #[tauri::command] markiert ist.
// Ergebnis ist ein Promise: bei Erfolg der Rückgabewert, bei Fehler das Fehlerobjekt aus Rust.
// listen("name", …) empfängt Ereignisse, die Rust mit app.emit("name", …) sendet.
const { invoke } = window.__TAURI__.core;
const { listen } = window.__TAURI__.event;
const { getVersion } = window.__TAURI__.app;

// Fehlercodes des Pads → deutscher Text
const PAD_ERRORS = {
  invalid_json: "Befehl ist kein gültiges JSON",
  missing_cmd: "Befehl ohne „cmd“",
  unknown_cmd: "Das Pad kennt den Befehl nicht",
  line_too_long: "Befehl ist zu lang",
  invalid_key: "Ungültige Tastennummer (erlaubt 1–11)",
  invalid_action: "Aktion ist fehlerhaft",
  unknown_type: "Unbekannter Aktionstyp",
  text_too_long: "Text hat mehr als 64 Tastendrücke",
  unknown_profile: "Profil gibt es auf dem Pad nicht",
  invalid_profile: "Profil ist fehlerhaft",
  too_many_profiles: "Es gibt schon 8 Profile",
  invalid_order: "Reihenfolge der Profile passt nicht zu den Profilen auf dem Pad",
  name_too_long: "Name ist zu lang (Profil höchstens 8, Taste höchstens 16 Zeichen)",
  last_profile: "Das letzte Profil kann nicht gelöscht werden",
  invalid_settings: "Einstellungen sind fehlerhaft",
  storage_failed: "Speicher des Pads konnte nicht gelesen oder geschrieben werden",
  invalid_value: "Ungültiger Wert im Befehl",
  invalid_pins: "Tastenzuordnung ist fehlerhaft",
  update_failed: "Das Pad konnte die Firmware nicht schreiben oder hat sie als ungültig abgelehnt",
};

// Macht aus dem Fehler eines Pad-Befehls ({ code, message } aus lib.rs, PadError) einen Error:
// message = deutscher Text, code = Fehlercode des Pads (z. B. "invalid_profile") oder null.
function padError(err) {
  const code = err?.code ?? null;
  const text = code
    ? PAD_ERRORS[code] ?? `Unbekannter Fehler des Pads (${code})`
    : err?.message ?? String(err);
  const error = new Error(text);
  error.code = code;
  return error;
}

// Schickt einen Befehl ans Pad und liefert die ganze Antwort ({"ok":true,…}).
// Bei Fehlern wird ein Error geworfen (siehe padError).
async function padRequest(cmd) {
  try {
    return await invoke("pad_request", { cmd });
  } catch (err) {
    throw padError(err);
  }
}

// Aktuellen Verbindungsstatus abfragen → { connected, info, message }
export const padStatus = () => invoke("pad_status");

// Einstellungen lesen → { v, long_ms, active, order, led }
export const getSettings = async () => (await padRequest({ cmd: "get_settings" })).settings;

// Einstellungen schreiben (long_ms, order, led; active ignoriert das Pad). Schreiben = Speichern.
export const putSettings = async (settings) => {
  await padRequest({ cmd: "put_settings", settings });
};

// Ein Profil lesen → { id, name, keys, enc }
export const getProfile = async (id) => (await padRequest({ cmd: "get_profile", id })).profile;

// Profil ersetzen bzw. bei neuer Kennung anlegen. Schreiben = Speichern; das aktive Profil gilt sofort.
export const putProfile = async (profile) => {
  await padRequest({ cmd: "put_profile", profile });
};

// Längste Zeile, die das Pad annimmt (PROTO_LINE_MAX in signet.ino), in Bytes ohne Zeilenende.
export const PROTO_LINE_MAX = 16384;

// Passt ein Profil in einen Befehl put_profile? Gezählt werden die Bytes der Zeile in UTF-8,
// so wie die Firmware sie in ihren Puffer liest. lib.rs schickt dasselbe kompakte JSON wie
// JSON.stringify (nur die Reihenfolge der Felder kann abweichen, die Länge nicht). Backslashes in
// Pfaden zählen dabei doppelt (\\), Umlaute zwei Bytes.
// TextEncoder wandelt einen Text in UTF-8-Bytes um.
export function profileFits(profile) {
  const line = JSON.stringify({ cmd: "put_profile", profile });
  return new TextEncoder().encode(line).length <= PROTO_LINE_MAX;
}

// Aktion testen: Das Pad führt die Aktion sofort aus (Befehl run).
// Nur shortcut, text und media; den Countdown macht main.js vorher.
export const runAction = async (action) => {
  await padRequest({ cmd: "run", action });
};

// PC-Aktion testen: app, web, system führt Studio selbst aus (lib.rs), auch ohne Pad.
export async function testPcAction(action) {
  try {
    await invoke("pc_test", { action });
  } catch (err) {
    throw new Error(String(err));
  }
}

// Adresse im Browser öffnen: derselbe Weg wie die Aktion „Website“
export const openUrl = (url) => testPcAction({ type: "web", url });

// Debug-Ausgaben der Firmware an/aus, gilt bis zum nächsten Start des Pads.
export const setDebug = async (on) => {
  await padRequest({ cmd: "debug", on });
};

// LED-Test: Das Pad antwortet sofort, der Test läuft dort ca. 2,1 s.
export const ledTest = async () => {
  await padRequest({ cmd: "led_test" });
};

// Angaben für die Diagnose oder null ohne Pad:
// { port, usb, fw, proto, keys, last_moin_ms }
export const padDiag = () => invoke("pad_diag");

// Lernmodus an/aus (Assistent): Das Pad löst dann nichts aus und meldet { event: "pin", pin, down }.
export const setLearn = async (on) => {
  await padRequest({ cmd: "learn", on });
};

// Gelernte Tastenzuordnung speichern: { v, keys: [11 × Pin oder null], enc: { a, b, sw } }. Danach startet das
// Pad neu.
export const putPins = async (pins) => {
  await padRequest({ cmd: "put_pins", pins });
};

// Firmware-Update: Version der in Studio eingebauten Firmware, z. B. "0.4.0", oder null
export const fwVersion = () => invoke("fw_version");

// Eingebaute Firmware aufs Pad übertragen. Fertig = vollständig übertragen und vom Pad geprüft; es startet
// danach neu. Währenddessen meldet lib.rs das Pad als getrennt.
export async function fwUpdate() {
  try {
    await invoke("fw_update");
  } catch (err) {
    throw padError(err);
  }
}

// Version dieses Studios (steht in tauri.conf.json), z. B. "0.4.1"
export const studioVersion = () => getVersion();

// Fortschritt der Übertragung; handler bekommt Prozent (0–100).
export const onFwProgress = (handler) => listen("fw-progress", (event) => handler(event.payload));

// Profil löschen (war es aktiv, wird das erste in order aktiv)
export const deleteProfile = async (id) => {
  await padRequest({ cmd: "delete_profile", id });
};

// Drag & Drop: abgelegter Pfad → { action, name }; action = App oder Website (.url),
// name = Dateiname ohne Endung
export const dropAction = (path) => invoke("drop_action", { path });

// Windows-Icon eines Pfads → { width, height, rgba } oder null (Pfad fehlt, kein Icon)
export const fileIcon = (path) => invoke("file_icon", { path });

// ---------------------------------------------------------------------------
// Dateien im App-Datenordner: name = "profiles.json", "synced.json" oder "studio.json".
// Fehler aus lib.rs kommen als Text; hier als Error, damit überall err.message gilt.

// Datei lesen → Inhalt oder null, wenn es sie noch nicht gibt.
// Ist sie unlesbar, benennt lib.rs sie in *.defekt.json um und es kommt ein Fehler.
export async function loadFile(name) {
  try {
    return await invoke("load_file", { name });
  } catch (err) {
    throw new Error(String(err));
  }
}

// Datei schreiben (über temporäre Datei und Umbenennen).
export async function saveFile(name, data) {
  try {
    await invoke("save_file", { name, data });
  } catch (err) {
    throw new Error(String(err));
  }
}

// ---------------------------------------------------------------------------
// Backup: lib.rs öffnet den Windows-Dialog und schreibt bzw. liest die gewählte Datei.

// Speichern unter (Vorschlag name) → gewählter Pfad oder null (abgebrochen)
export async function backupSave(name, data) {
  try {
    return await invoke("backup_save", { name, data });
  } catch (err) {
    throw new Error(String(err));
  }
}

// Öffnen → Inhalt der Datei (JSON) oder null (abgebrochen)
export async function backupOpen() {
  try {
    return await invoke("backup_open");
  } catch (err) {
    throw new Error(String(err));
  }
}

// Status und Name des aktiven Profils im Menü des Infobereichs setzen
export const trayUpdate = (status, profile) => invoke("tray_update", { status, profile });

// Benachrichtigung „Studio läuft im Infobereich weiter“ zeigen; Fehler, wenn das nicht geht
export const trayHint = () => invoke("tray_hint");

// Benachrichtigung über eine neue Studio-Version zeigen; Fehler, wenn das nicht geht
export const updateHint = (version) => invoke("update_hint", { version });

// „Mit Windows starten“: Stand aus der Registry lesen bzw. schalten → true/false (Stand danach).
// Fehler kommen als Text, hier als Error.
async function autostart(name, args) {
  try {
    return await invoke(name, args);
  } catch (err) {
    throw new Error(String(err));
  }
}
export const autostartGet = () => autostart("autostart_get");
export const autostartSet = (on) => autostart("autostart_set", { on });

// Studio ganz beenden; das X am Fenster versteckt es nur
export const quit = () => invoke("quit");

// ---------------------------------------------------------------------------
// In Windows installierte Tastaturlayouts: [{ id: "00000407", name: "Deutsch", active }].
// Unter anderen Systemen eine leere Liste.
export async function keyboardLayouts() {
  try {
    return await invoke("keyboard_layouts");
  } catch (err) {
    throw new Error(String(err));
  }
}

// ---------------------------------------------------------------------------

// Auf Statusänderungen aus dem Hintergrund-Thread hören.
// handler bekommt { connected, info, message }. info = { port, usb, fw, proto, keys, outdated, pins } oder null; bei
// einem Pad mit veralteter Firmware ist connected false und info trotzdem gefüllt (nur Update möglich).
export const onPadStatus = (handler) => listen("pad-status", (event) => handler(event.payload));

// Auf Meldungen des Pads hören (Tasten, Drehregler, Profilwechsel am Pad).
// handler bekommt z. B. { event: "down", key: 3 } oder { event: "turn", dir: "right" }.
export const onPadEvent = (handler) => listen("pad-event", (event) => handler(event.payload));

// Debug-Zeilen der Firmware, z. B. "[Taste] T3 kurz"; handler bekommt den Text.
export const onPadDebug = (handler) => listen("pad-debug", (event) => handler(event.payload));

// Fenster wurde geschlossen, also in den Infobereich versteckt
export const onWindowHidden = (handler) => listen("window-hidden", () => handler());

// Dateien, die aus dem Explorer über das Fenster gezogen werden. Tauri liefert dafür eigene
// Ereignisse mit den vollen Pfaden; die Drag-Ereignisse des Browsers kommen nicht an.
// Die Position kommt in Bildschirmpixeln, geteilt durch devicePixelRatio (Skalierung) sind es CSS-Pixel.
// onOver(x, y) beim Ziehen, onLeave() beim Verlassen, onDrop(paths, x, y) beim Ablegen.
export async function onFileDrag({ onOver, onLeave, onDrop }) {
  const css = ({ x, y }) => [x / window.devicePixelRatio, y / window.devicePixelRatio];
  await listen("tauri://drag-over", ({ payload }) => onOver(...css(payload.position)));
  await listen("tauri://drag-leave", () => onLeave());
  await listen("tauri://drag-drop", ({ payload }) => onDrop(payload.paths, ...css(payload.position)));
}
