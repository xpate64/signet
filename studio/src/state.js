// Signet Studio – zentraler Zustand
// Alle Daten, die die Oberfläche anzeigt, liegen hier in einem Objekt.
// Geändert wird der Zustand nur über die exportierten Funktionen unten.
// Andere Module melden sich mit subscribe() an und werden nach jeder Änderung aufgerufen,
// um ihren Bereich neu zu zeichnen.
//
// Profile und Einstellungen: Studio arbeitet auf einer eigenen Kopie (draft). padData ist der zuletzt
// vom Pad gelesene Stand. Beide haben den Aufbau { settings, profiles: { <id>: Profil } }.
// Was sich zwischen beiden unterscheidet, ist „nicht auf dem Pad“
// und wird mit „Übertragen“ geschickt. draft wird bei jeder Änderung als profiles.json auf dem PC
// gespeichert (main.js) und beim Start von dort geladen – bearbeiten geht deshalb auch ohne Pad.
//
// Rückgängig/Wiederholen: Jede Konfigurationsänderung legt den vorherigen draft als Schritt ab.
// Weil draft bei jeder Änderung ein neues Objekt ist und unveränderte Teile geteilt werden, kostet ein
// Schritt kaum Speicher. Der Verlauf gilt nur für die laufende Sitzung.

import { actionLabel, isSupportedLayout, LAYOUT_US } from "./keymap.js";   // Vergleichsansicht, Layout
import { windowsShortcut } from "./winkeys.js";                            // Test und Konflikte

// Firmware-Update, wenn keins läuft (Bedeutung der Felder siehe state.fwUpdate)
const FW_IDLE = { stage: null, target: null, percent: 0, info: "", error: false };

const state = {
  connected: false,           // Pad verbunden?
  statusText: "Suche Signet …", // kurzer Text in der Kopfleiste
  statusDetail: "",           // ausführliche Meldung (aus lib.rs oder Fehlertext), als Tooltip
  statusOk: false,            // false = Status als Fehler/getrennt darstellen
  // Angaben zum Pad aus lib.rs: { port, usb, fw, proto, keys, outdated, pins } oder null. outdated: Firmware zu alt
  // für Studio, nur ein Update ist möglich; connected ist dann false (bearbeiten geht wie ohne Pad).
  // pins: Auf dem Pad ist eine gelernte Tastenzuordnung gespeichert.
  padInfo: null,
  padData: null,              // zuletzt vom Pad gelesen: { settings, profiles }
  draft: null,                // Studio-Kopie (wird bearbeitet), gleicher Aufbau
  editId: null,               // Kennung des Profils, das bearbeitet wird (Wahl in der Profilliste)
  profileMenu: null,          // Profil, dessen Menü ⋯ offen ist, oder null
  profileDeleteAsk: false,    // im offenen Menü wurde „Löschen“ einmal geklickt („Wirklich löschen?“)
  profileRename: null,        // Profil, das gerade umbenannt wird, oder null
  saved: null,                // profiles.json: true = gespeichert, false = Fehler, null = noch nichts
  saveError: "",              // Fehlermeldung beim Speichern (Tooltip)
  synced: null,               // synced.json: Stand beim letzten Abgleich { settings, profiles } oder null
  syncOpen: false,            // Abgleich offen (Stände unterschiedlich, noch nicht übernommen)
  syncDialog: false,          // Abgleich-Dialog sichtbar
  syncChoices: {},            // Wahl im Dialog je Zeile: { <id> | "settings": "pc" | "pad" }
  syncExpanded: null,         // aufgeklappte Zeile im Dialog (Vergleichsansicht) oder null
  transferring: false,        // true, solange „Übertragen“ läuft
  transferInfo: null,         // Hinweis zum Übertragen (z. B. Fehlertext); null = Standardtext
  selected: null,             // Auswahl auf dem Pad: Taste 1–11, "enc" (EC11), "led" (Statusleiste) oder null
  keyPart: "short",           // gewählter Reiter im Editor einer Taste: "short" (kurz) oder "long" (lang)
  encPart: "left",            // gewählter Reiter im Editor des Drehreglers: "left", "right", "short", "long"
  catalogOpen: false,         // Aktions-Katalog statt des Editors in der rechten Spalte
  icons: {},                  // Icons der Apps, nur im Speicher: { <Pfad>: Bild als data:-URL }
  live: {},                   // Live-Anzeige: leuchtende Elemente, { "1"…"11" | "enc": true }
  // Diagnose: events = Ereignisprotokoll (neueste zuerst, höchstens DIAG_EVENTS_MAX),
  // encPos = Drehregler-Zähler seit dem Verbinden, encPressed = Taster gedrückt, info = Angaben aus
  // pad_diag, debugOn = Schalter (nicht gespeichert), debugLines = letzte Debug-Zeilen (älteste
  // zuerst), debugError = Fehlertext beim Umschalten, ledTest = LED-Test läuft
  diag: {
    events: [], encPos: 0, encPressed: false, info: null,
    debugOn: false, debugLines: [], debugError: "", ledTest: false,
  },
  overlay: null,              // offenes Overlay: "diag", "settings" oder null
  setup: null,                // Schritt des Einrichtungsassistenten (Kennung aus SETUP_STEPS) oder null = zu
  setupLater: false,          // „Später einrichten“ geklickt: bis zum nächsten Start nicht von selbst öffnen
  learn: null,                // Schritt „Tasten lernen“ (Aufbau siehe newLearn) oder null
  // Studio-Einstellungen (studio.json); nicht im Verlauf für Rückgängig.
  // keyboard_layout: gewähltes Tastaturlayout (KLID) oder null = noch nicht gewählt
  // tray_hint_shown: Hinweis „läuft im Infobereich weiter“ wurde schon gezeigt
  // setup_done: Einrichtungsassistent wurde auf diesem PC schon einmal abgeschlossen
  // update_check: automatisch nach neuen Studio-Versionen suchen
  // update_reported: neue Version, auf die schon hingewiesen wurde (jede nur einmal), oder null
  studio: {
    auto_transfer: false, keyboard_layout: null, tray_hint_shown: false, setup_done: false,
    update_check: true, update_reported: null,
  },
  keyboardLayouts: [],        // in Windows installierte Layouts aus lib.rs: [{ id, name, active }]
  // Mit Windows starten: Stand aus der Registry, null = unbekannt; autostartError: Fehlertext oder ""
  autostart: null,
  autostartError: "",
  // Firmware-Update (Einstellungen › Updates): fwBuiltIn = Version der in Studio eingebauten Firmware
  // (null = keine gültige eingebaut). fwUpdate:
  //   stage = null (nichts offen) | "send" (überträgt) | "restart" (übertragen, wartet auf das Pad) |
  //           "failed" (Übertragung fehlgeschlagen, wartet auf das Pad)
  //   target = Version, die aufs Pad soll; percent = Fortschritt; info/error = Hinweis unter der Zeile
  fwBuiltIn: null,
  fwUpdate: FW_IDLE,
  // Neue Studio-Version (Einstellungen › Updates): studioVersion = Version dieses Studios (null = unbekannt),
  // latest = neueste Version auf GitHub und checkedAt = Zeitpunkt der letzten gelungenen Prüfung (null = noch
  // keine), checking = Prüfung läuft, error = Fehlertext oder ""
  studioVersion: null,
  studioUpdate: { latest: null, checkedAt: null, checking: false, error: "" },
  // Aktion testen: null | { stage: "count", left: 3…1 } (Countdown) | { stage: "run" } (läuft)
  // | { stage: "done" } (kurz „✓ Ausgeführt“). testError: Fehlertext des letzten Tests
  // bzw. einer abgelegten Datei oder "".
  test: null,
  testError: "",
  // Daten (Einstellungen › Daten): dataAsk = laufende Rückfrage ("restore" | "reset" | null),
  // restoreCandidate = gelesenes, geprüftes Backup bis zur Bestätigung, dataInfo/dataError = Hinweis
  dataAsk: null,
  restoreCandidate: null,
  dataInfo: "",
  dataError: false,
  undoSteps: [],              // Verlauf für Rückgängig: [{ draft, before, after }], neuester zuletzt
  redoSteps: [],              // Verlauf für Wiederholen, gleicher Aufbau
};

const NONE = { type: "none" }; // Aktion „ohne Funktion“

const listeners = [];         // angemeldete Funktionen, bekommen den Zustand übergeben

// Zustand lesen. Das Objekt nur lesen, nie direkt ändern.
export function getState() {
  return state;
}

// Funktion anmelden, die nach jeder Änderung aufgerufen wird.
export function subscribe(fn) {
  listeners.push(fn);
}

// Änderungen übernehmen und alle Angemeldeten benachrichtigen.
// Object.assign kopiert die Felder aus changes in state.
function update(changes) {
  Object.assign(state, changes);
  listeners.forEach((fn) => fn(state));
}

// ---------------------------------------------------------------------------
// Abgeleitete Werte (rechnen nur, ändern nichts)

// Profil, das gerade bearbeitet wird (aus der Studio-Kopie), oder null.
export function editedProfile(s) {
  return s.draft?.profiles?.[s.editId] ?? null;
}

// Aktion einer Taste (1–11) für "short" (kurz) oder "long" (lang); fehlt sie, ist sie ohne Funktion
// (wie in der Firmware).
export function keyAction(profile, key, part) {
  return profile?.keys?.[String(key)]?.[part] ?? NONE;
}

// Anzeigename einer Taste ("" = keiner)
export function keyDisplayName(profile, key) {
  return profile?.keys?.[String(key)]?.name ?? "";
}

const KEY_NAME_MAX = 16;          // Anzeigename höchstens 16 Zeichen (Firmware)

// Prüft einen Anzeigenamen; liefert den Fehlertext oder "" (in Ordnung). Leer ist erlaubt.
// Gezählt werden Zeichen, nicht Bytes (Array.from teilt in Zeichen, wie die Firmware).
export function keyNameError(name) {
  return Array.from(name).length > KEY_NAME_MAX ? `Anzeigename: höchstens ${KEY_NAME_MAX} Zeichen.` : "";
}

// Textfelder von PC-Aktionen (Pfad, Argumente, URL, Befehl): höchstens so viele Zeichen (wie in der Firmware)
export const PC_TEXT_MAX = 255;

// PC-Aktionen führt Studio aus, alle anderen das Pad
export const isPcAction = (type) => type === "app" || type === "web" || type === "system";

// Prüft eine PC-Aktion (app, web, system) wie die Firmware.
// Gezählt wird in Zeichen (Array.from zerlegt in Unicode-Zeichen), wie utf8Length() in der Firmware.
// Liefert "" oder einen Fehlertext für den Editor; andere Aktionstypen liefern immer "".
export function pcActionError(action) {
  const tooLong = (s) => Array.from(s ?? "").length > PC_TEXT_MAX;
  if (action.type === "app") {
    if (!action.path) return "Bitte einen Pfad eingeben.";
    if (tooLong(action.path) || tooLong(action.args)) return `Pfad und Argumente: je höchstens ${PC_TEXT_MAX} Zeichen.`;
  } else if (action.type === "web") {
    if (!action.url) return "Bitte eine URL eingeben.";
    if (!/^https?:\/\//i.test(action.url)) return "Die URL muss mit http:// oder https:// beginnen.";
    if (tooLong(action.url)) return `URL: höchstens ${PC_TEXT_MAX} Zeichen.`;
  } else if (action.type === "system" && action.op === "custom") {
    if (!action.line) return "Bitte eine Befehlszeile eingeben.";
    if (tooLong(action.line)) return `Befehlszeile: höchstens ${PC_TEXT_MAX} Zeichen.`;
  }
  return "";
}

// Teile des Drehreglers mit Bezeichnung (Editor-Reiter, Tooltip, Abgleich)
export const ENC_PARTS = [["left", "links drehen"], ["right", "rechts drehen"], ["short", "kurz drücken"], ["long", "lang drücken"]];

// Aktion eines Teils des Drehreglers ("left", "right", "short", "long"); fehlt sie: ohne Funktion.
export function encAction(profile, part) {
  return profile?.enc?.[part] ?? NONE;
}

// Vergleichbarer Text eines Werts: Felder in Objekten alphabetisch sortiert, auch verschachtelt.
// So spielt die Reihenfolge der Felder (z. B. aus der Firmware) beim Vergleich keine Rolle.
function stableKey(value) {
  if (Array.isArray(value)) return `[${value.map(stableKey).join(",")}]`;
  if (value && typeof value === "object") {
    const fields = Object.keys(value).sort().map((k) => `${JSON.stringify(k)}:${stableKey(value[k])}`);
    return `{${fields.join(",")}}`;
  }
  return JSON.stringify(value);
}

// Sind zwei Werte inhaltlich gleich?
function same(a, b) {
  return stableKey(a) === stableKey(b);
}

// Teil der Einstellungen, der verglichen wird. active wechselt nur am Pad, v ist die Formatversion –
// beides zählt nicht als Änderung. Bei order zählt nur die Reihenfolge der Profile, die es auf beiden
// Seiten gibt: neue oder gelöschte Profile werden schon als Profile gezählt (pushDraft schickt die
// Einstellungen dann ohnehin mit).
function comparableSettings(settings, common) {
  return { long_ms: settings?.long_ms, order: (settings?.order ?? []).filter((id) => common.has(id)), led: settings?.led };
}

// Tasten (1–11) des bearbeiteten Profils, die vom Stand auf dem Pad abweichen (Punkt auf dem Pad-Bild).
export function pendingKeys(s) {
  const profile = editedProfile(s);
  if (!profile || !s.padData) return [];
  const padProfile = s.padData.profiles[s.editId];   // fehlt bei neuen Profilen
  const keys = [];
  for (let k = 1; k <= 11; k++) {
    if (!same(profile.keys?.[String(k)], padProfile?.keys?.[String(k)])) keys.push(k);
  }
  return keys;
}

// Weicht der Drehregler des bearbeiteten Profils vom Stand auf dem Pad ab? (Punkt auf dem Pad-Bild)
export function encPending(s) {
  const profile = editedProfile(s);
  if (!profile || !s.padData) return false;
  return !same(profile.enc, s.padData.profiles[s.editId]?.enc);
}

// Kennungen der Profile, die in Studio anders sind als auf dem Pad (in der Reihenfolge von order).
export function pendingProfiles(s) {
  if (!s.draft || !s.padData) return [];
  return s.draft.settings.order.filter((id) => !same(s.draft.profiles[id], s.padData.profiles[id]));
}

// Kennungen der Profile, die auf dem Pad sind, aber nicht mehr in der Studio-Kopie (werden beim
// Übertragen gelöscht).
export function removedProfiles(s) {
  if (!s.draft || !s.padData) return [];
  return s.padData.settings.order.filter((id) => !s.draft.profiles[id]);
}

// Weichen die Einstellungen (long_ms, order, led) in Studio vom Pad ab?
export function settingsPending(s) {
  if (!s.draft || !s.padData) return false;
  const common = new Set(s.draft.settings.order.filter((id) => s.padData.profiles[id]));
  return !same(comparableSettings(s.draft.settings, common), comparableSettings(s.padData.settings, common));
}

// ---------------------------------------------------------------------------
// Rückgängig / Wiederholen
//
// Ein Schritt ist { draft, before, after }: draft = Studio-Kopie vor bzw. (im Verlauf für Wiederholen)
// nach der Änderung; before/after = bearbeitetes Profil vor bzw. nach der Änderung. Dorthin springt
// Rückgängig bzw. Wiederholen, damit man sieht, was sich ändert. Bei Änderungen nur an den
// Einstellungen (Zeit für langes Drücken, Statusleiste, Reihenfolge) sind beide null: das bearbeitete
// Profil bleibt.

const UNDO_MAX = 100;         // höchstens so viele Schritte im Verlauf; der älteste fällt dann weg

// Ist eine Statusleisten-Änderung noch offen? Zwischenwerte von Regler, Farbwähler und Mausrad
// gehören zu einem Schritt, bis endLedChange() die Änderung abschließt.
let ledStepOpen = false;

// Studio-Kopie ohne active: active wechselt nur am Pad und zählt nicht als Änderung.
function withoutActive(draft) {
  return { ...draft, settings: { ...draft.settings, active: null } };
}

// Sind zwei Studio-Kopien als Konfiguration gleich (active nicht mitgezählt)?
function sameConfig(a, b) {
  return same(withoutActive(a), withoutActive(b));
}

// Gibt es einen Schritt zum Rückgängigmachen bzw. Wiederholen? Bei offenem Abgleich-Dialog nicht.
export function canUndo(s) {
  return s.undoSteps.length > 0 && !!s.draft && !s.syncDialog && !s.setup;
}
export function canRedo(s) {
  return s.redoSteps.length > 0 && !!s.draft && !s.syncDialog && !s.setup;
}

// Neue Studio-Kopie übernehmen und, wenn sich die Konfiguration geändert hat, den bisherigen Stand
// als Schritt merken. Eine neue Änderung leert den Verlauf für Wiederholen.
// extra = weitere Felder des Zustands (z. B. editId). Liefert true, wenn ein Schritt angelegt wurde.
function changeDraft(draft, extra = {}) {
  ledStepOpen = false;               // eine andere Änderung schließt eine offene Statusleisten-Änderung ab
  const changes = { draft, transferInfo: null, ...extra };
  const stepped = !sameConfig(draft, state.draft);
  if (stepped) {
    // Profile berührt? Sonst nur Einstellungen: dann kein Sprung beim Rückgängigmachen
    const touches = draft.profiles !== state.draft.profiles;
    const step = {
      draft: state.draft,
      before: touches ? state.editId : null,
      after: touches ? (extra.editId ?? state.editId) : null,
    };
    // slice(-UNDO_MAX): nur die neuesten UNDO_MAX Schritte behalten
    changes.undoSteps = [...state.undoSteps, step].slice(-UNDO_MAX);
    changes.redoSteps = [];
  }
  update(changes);
  return stepped;
}

// Studio-Kopie aus dem Verlauf einsetzen. active bleibt (bestimmt nur das Pad), sofern es das Profil
// darin gibt. Bearbeitet wird jumpId, sonst wie nach einem Wechsel der Studio-Kopie (keepEditId).
// Offene Menüs und Umbenennen in der Profilliste werden geschlossen.
function restoreDraft(draft, jumpId, steps) {
  const active = state.draft.settings.active;
  const restored = draft.profiles[active] ? { ...draft, settings: { ...draft.settings, active } } : draft;
  const editId = restored.profiles[jumpId] ? jumpId : keepEditId(restored, active);
  update({
    draft: restored, editId, transferInfo: null,
    profileMenu: null, profileDeleteAsk: false, profileRename: null, ...steps,
  });
}

// Rückgängig: letzten Schritt zurücknehmen, den jetzigen Stand für Wiederholen merken.
export function undo() {
  if (!canUndo(state)) return;
  ledStepOpen = false;
  const step = state.undoSteps.at(-1);   // at(-1): letztes Element
  restoreDraft(step.draft, step.before, {
    undoSteps: state.undoSteps.slice(0, -1),
    redoSteps: [...state.redoSteps, { ...step, draft: state.draft }],
  });
}

// Wiederholen: zuletzt zurückgenommenen Schritt erneut ausführen.
export function redo() {
  if (!canRedo(state)) return;
  ledStepOpen = false;
  const step = state.redoSteps.at(-1);
  restoreDraft(step.draft, step.after, {
    undoSteps: [...state.undoSteps, { ...step, draft: state.draft }].slice(-UNDO_MAX),
    redoSteps: state.redoSteps.slice(0, -1),
  });
}

// Pad-Einstellungen, die Studio sofort überträgt, aus zwei Ständen vergleichen: liefert die
// geänderten Felder ({ long_ms } und/oder { led }) oder null. main.js schickt sie nach Rückgängig bzw.
// Wiederholen aufs Pad, wie beim Ändern selbst.
export function autoSettingsPatch(before, after) {
  const patch = {};
  if (!same(before.long_ms, after.long_ms)) patch.long_ms = after.long_ms;
  if (!same(before.led, after.led)) patch.led = after.led;
  return Object.keys(patch).length > 0 ? patch : null;
}

// ---------------------------------------------------------------------------
// Abgleich Pad ↔ PC. Verglichen werden PC-Stand (draft), Pad-Stand (padData) und der Stand
// beim letzten Abgleich (synced). Jede abweichende Zeile ist ein Profil oder die Pad-Einstellungen.

export const SETTINGS_ROW = "settings";   // Kennung der Zeile „Pad-Einstellungen“

// Einstellungen für den Abgleich: long_ms, led und die Reihenfolge nur der Profile, die es auf
// beiden Seiten gibt (hinzugekommene oder entfernte Profile haben eigene Zeilen).
function syncSettings(settings, common) {
  return {
    long_ms: settings?.long_ms,
    led: settings?.led,
    order: (settings?.order ?? []).filter((id) => common.has(id)),
  };
}

// Vorauswahl einer Zeile: die Seite, die sich seit dem letzten Abgleich geändert hat.
// Ohne synced.json oder wenn beide Seiten geändert wurden: keine (null).
function preset(pcValue, padValue, syncedValue, hasSynced) {
  if (!hasSynced) return null;
  const pcChanged = !same(pcValue, syncedValue);
  const padChanged = !same(padValue, syncedValue);
  if (pcChanged && !padChanged) return "pc";
  if (padChanged && !pcChanged) return "pad";
  return null;
}

// Wo seit dem letzten Abgleich geändert wurde, als Text zur Vorauswahl
function changedText(p, hasSynced) {
  if (!hasSynced) return "";
  if (p === "pc") return "auf dem PC geändert";
  if (p === "pad") return "auf dem Pad geändert";
  return "auf beiden Seiten geändert";
}

// Kurzinfo zu einem Profil, das sich unterscheidet (a = PC, b = Pad; eins davon kann fehlen)
function profileSummary(a, b) {
  if (!b) return "Nur auf dem PC vorhanden";
  if (!a) return "Nur auf dem Pad vorhanden";
  const parts = [];
  let keys = 0;
  for (let k = 1; k <= 11; k++) {
    if (!same(a.keys?.[String(k)], b.keys?.[String(k)])) keys++;
  }
  if (keys > 0) parts.push(keys === 1 ? "1 Taste" : `${keys} Tasten`);
  if (!same(a.enc, b.enc)) parts.push("Drehregler");
  if (a.name !== b.name) parts.push("Name");
  return `${parts.join(", ")} unterschiedlich`;
}

// Kurzinfo zu den Pad-Einstellungen
function settingsSummary(a, b) {
  const parts = [];
  if (!same(a.long_ms, b.long_ms)) parts.push("Zeit für langes Drücken");
  if (!same(a.order, b.order)) parts.push("Reihenfolge");
  if (!same(a.led, b.led)) parts.push("Statusleiste");
  return `${parts.join(", ")} unterschiedlich`;
}

// Zeilen des Abgleichs: { rows: [{ id, name, summary, preset }], equal: Anzahl gleicher Profile }.
// Reihenfolge: Profile wie auf dem PC, dann nur auf dem Pad vorhandene, zuletzt die Einstellungen.
export function syncRows(s) {
  const pc = s.draft;
  const pad = s.padData;
  if (!pc || !pad) return { rows: [], equal: 0 };
  const synced = s.synced;
  const hasSynced = !!synced;
  const ids = [...pc.settings.order, ...pad.settings.order.filter((id) => !pc.settings.order.includes(id))];

  const rows = [];
  let equal = 0;
  for (const id of ids) {
    const a = pc.profiles[id];
    const b = pad.profiles[id];
    if (same(a, b)) { equal++; continue; }
    const p = preset(a, b, synced?.profiles?.[id], hasSynced);
    const when = changedText(p, hasSynced);
    const summary = profileSummary(a, b) + (when ? ` · ${when}` : "");
    rows.push({ id, name: (a ?? b).name, summary, preset: p });
  }

  const common = new Set(ids.filter((id) => pc.profiles[id] && pad.profiles[id]));
  const sa = syncSettings(pc.settings, common);
  const sb = syncSettings(pad.settings, common);
  if (!same(sa, sb)) {
    const p = preset(sa, sb, hasSynced ? syncSettings(synced.settings, common) : null, hasSynced);
    const when = changedText(p, hasSynced);
    rows.push({ id: SETTINGS_ROW, name: "Pad-Einstellungen", summary: settingsSummary(sa, sb) + (when ? ` · ${when}` : ""), preset: p });
  }
  return { rows, equal };
}

// Namen und Texte für die Vergleichsansicht
export const LED_NAMES = { boot: "Start", power: "Nur Strom", usb: "Vom PC erkannt", studio: "Studio verbunden", profile: "Profilanzeige" };

// Anzahl Tasten mit einer Aktion (kurz oder lang) in einem Profil
function usedKeys(profile) {
  let n = 0;
  for (let k = 1; k <= 11; k++) {
    const key = profile.keys?.[String(k)];
    if ((key?.short?.type ?? "none") !== "none" || (key?.long?.type ?? "none") !== "none") n++;
  }
  return n;
}

// Unterschiede einer Zeile für die Vergleichsansicht: [{ what, pc, pad }] als lesbarer Text.
export function syncDiffs(s, rowId) {
  const pc = s.draft;
  const pad = s.padData;
  if (!pc || !pad) return [];
  const diffs = [];
  const add = (what, a, b) => { if (!same(a, b)) diffs.push({ what, pc: a, pad: b }); };

  if (rowId === SETTINGS_ROW) {
    const a = pc.settings;
    const b = pad.settings;
    add("Zeit für langes Drücken", `${a.long_ms} ms`, `${b.long_ms} ms`);
    add("Helligkeit", `${a.led?.brightness} %`, `${b.led?.brightness} %`);
    for (const [key, name] of Object.entries(LED_NAMES)) {
      add(`Farbe ${name}`, a.led?.colors?.[key] ?? "–", b.led?.colors?.[key] ?? "–");
    }
    // Reihenfolge nur der Profile, die es auf beiden Seiten gibt (wie in syncRows)
    const common = (order) => order.filter((id) => pc.profiles[id] && pad.profiles[id]);
    add("Reihenfolge",
      common(a.order).map((id) => pc.profiles[id].name).join(", "),
      common(b.order).map((id) => pad.profiles[id].name).join(", "));
    return diffs;
  }

  const a = pc.profiles[rowId];
  const b = pad.profiles[rowId];
  if (!a || !b) {
    // Profil nur auf einer Seite; fällt die Wahl auf die Seite ohne Profil, wird es gelöscht
    const row = syncRows(s).rows.find((r) => r.id === rowId);
    const side = row ? syncChoice(s, row) : null;
    const present = (p) => `vorhanden, ${usedKeys(p)} ${usedKeys(p) === 1 ? "Taste" : "Tasten"} belegt`;
    diffs.push({
      what: "Profil",
      pc: a ? present(a) + (side === "pad" ? " – wird gelöscht" : "") : "fehlt",
      pad: b ? present(b) + (side === "pc" ? " – wird gelöscht" : "") : "fehlt",
    });
    return diffs;
  }

  add("Profilname", a.name, b.name);
  for (let k = 1; k <= 11; k++) {
    const ka = a.keys?.[String(k)] ?? {};
    const kb = b.keys?.[String(k)] ?? {};
    add(`T${k} · Name`, ka.name || "–", kb.name || "–");
    add(`T${k} · Kurz`, actionLabel(ka.short), actionLabel(kb.short));
    add(`T${k} · Lang`, actionLabel(ka.long), actionLabel(kb.long));
  }
  for (const [part, text] of ENC_PARTS) {
    add(`Drehregler · ${text}`, actionLabel(a.enc?.[part]), actionLabel(b.enc?.[part]));
  }
  return diffs;
}

// Gewählte Seite einer Zeile: Wahl im Dialog, sonst Vorauswahl (kann null sein).
export function syncChoice(s, row) {
  return s.syncChoices[row.id] ?? row.preset;
}

// Neue Studio-Kopie nach der Wahl im Dialog, oder null, solange nicht jede Zeile gewählt ist.
//  - Profil „Pad“: Pad-Stand übernehmen bzw. entfernen, wenn es auf dem Pad fehlt
//  - Profil „PC“: bleibt; fehlt es auf dem PC, wird es beim Übertragen vom Pad gelöscht
//  - Einstellungen: von der gewählten Seite; Reihenfolge ohne entfernte Profile, fehlende hinten an
export function syncResult(s) {
  const { rows } = syncRows(s);
  if (rows.some((r) => !syncChoice(s, r))) return null;
  const profiles = { ...s.draft.profiles };
  let settingsSide = "pc";
  for (const r of rows) {
    const side = syncChoice(s, r);
    if (r.id === SETTINGS_ROW) { settingsSide = side; continue; }
    if (side !== "pad") continue;
    const padProfile = s.padData.profiles[r.id];
    if (padProfile) profiles[r.id] = structuredClone(padProfile);
    else delete profiles[r.id];
  }
  const base = settingsSide === "pad" ? s.padData.settings : s.draft.settings;
  const order = base.order.filter((id) => profiles[id]);
  for (const id of [...s.draft.settings.order, ...s.padData.settings.order]) {
    if (profiles[id] && !order.includes(id)) order.push(id);
  }
  const settings = { ...structuredClone(base), order, active: s.padData.settings.active };
  return { settings, profiles };
}

// ---------------------------------------------------------------------------
// Änderungsfunktionen

// Verbindungsstatus aus lib.rs übernehmen. message ist die ausführliche Meldung aus lib.rs.
// Bei Trennung bleiben Studio-Kopie, letzter Pad-Stand und Auswahl erhalten (bearbeiten geht weiter).
// info: Angaben zum Pad (bei connected oder veralteter Firmware). Während eines Firmware-Updates gilt das Pad als
// getrennt; meldet es sich zurück, steht an seiner Version das Ergebnis fest (fwAfterConnect).
export function setConnection(connected, message, info = null) {
  update({
    connected,
    padInfo: info,
    statusText: connected ? "Verbunden" : info ? "Firmware veraltet" : disconnectedText(state.fwUpdate),
    statusDetail: message,
    statusOk: connected,
    fwUpdate: info ? fwAfterConnect(state.fwUpdate, info.fw) : state.fwUpdate,
    ...learnAfterConnect(connected),
  });
}

// Kurzer Text ohne Verbindung: während eines Updates ist das Pad mit Absicht weg
function disconnectedText(fw) {
  return fwRunning(fw) ? "Firmware-Update" : "Nicht verbunden";
}

// ---------------------------------------------------------------------------
// Firmware-Update

// Vergleicht zwei Versionen aus Zahlen und Punkten: < 0 = a älter, 0 = gleich, > 0 = a neuer.
// Verglichen wird Zahl für Zahl, damit 0.10.0 neuer ist als 0.9.0.
export function compareVersions(a, b) {
  const x = a.split(".").map(Number);
  const y = b.split(".").map(Number);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const diff = (x[i] ?? 0) - (y[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

// Ist die eingebaute Firmware neuer als die auf dem angeschlossenen Pad?
export function fwUpdateAvailable(s) {
  return !!s.fwBuiltIn && !!s.padInfo && compareVersions(s.fwBuiltIn, s.padInfo.fw) > 0;
}

export function setFwBuiltIn(version) {
  update({ fwBuiltIn: version });
}

// Läuft ein Update (überträgt oder wartet auf den Neustart)? Nicht mehr, wenn das Pad ausbleibt (fwSilent).
export function fwRunning(fw) {
  return fw.stage === "send" || (fw.stage === "restart" && !fw.error);
}

// Ergebnis, sobald sich das Pad mit seiner Version zurückmeldet. Die Version entscheidet, nicht die letzte
// Antwort: Geht nur die Antwort auf den letzten Befehl verloren, läuft die neue Firmware trotzdem.
function fwAfterConnect(fw, version) {
  if (!fw.target) return fw.error ? fw : FW_IDLE;           // nichts offen; ein Fehler bleibt stehen
  if (version === fw.target) return { ...FW_IDLE, info: `Aktualisiert auf ${version}.` };
  if (fw.stage === "send") return fw;                        // Ergebnis der Übertragung kommt noch
  if (fw.stage === "failed") return { ...FW_IDLE, info: `${fw.info} Auf dem Pad läuft weiter ${version}.`, error: true };
  return { ...FW_IDLE, error: true,
    info: `Update auf ${fw.target} fehlgeschlagen: Die neue Firmware ist nicht gestartet. Auf dem Pad läuft wieder ${version}.` };
}

// Update beginnt: target = Version der eingebauten Firmware
export function fwStart() {
  update({ fwUpdate: { ...FW_IDLE, stage: "send", target: state.fwBuiltIn,
    info: "Tasten und Drehregler sind solange gesperrt." } });
}

export function fwProgress(percent) {
  if (state.fwUpdate.stage === "send") update({ fwUpdate: { ...state.fwUpdate, percent } });
}

// Vollständig übertragen und vom Pad geprüft; es startet jetzt neu.
export function fwSent() {
  if (state.fwUpdate.stage !== "send") return;               // Pad ist schon zurück, Ergebnis steht fest
  update({ fwUpdate: { ...state.fwUpdate, stage: "restart", info: "Das Pad startet neu." } });
}

// Übertragung fehlgeschlagen. Ist das Pad schon wieder verbunden, steht das Ergebnis gleich fest.
export function fwFailed(message) {
  if (state.fwUpdate.stage !== "send") return;
  const fw = { ...state.fwUpdate, stage: "failed", error: true,
    info: `Update fehlgeschlagen: ${message}.` };
  update({
    fwUpdate: state.padInfo ? fwAfterConnect(fw, state.padInfo.fw) : fw,
    statusText: state.padInfo ? state.statusText : disconnectedText(fw),
  });
}

// Das Pad hat sich nach dem Neustart nicht gemeldet. target bleibt: Kommt es doch noch, zählt seine Version.
export function fwSilent() {
  if (state.fwUpdate.stage !== "restart") return;
  const fw = { ...state.fwUpdate, error: true,
    info: "Das Pad meldet sich nicht zurück. Zieh es ab und steck es wieder an, dann startet die bisherige Firmware." };
  update({ fwUpdate: fw, statusText: disconnectedText(fw) });
}

// ---------------------------------------------------------------------------
// Neue Studio-Version

// Gibt es auf GitHub eine neuere Version als dieses Studio?
export function studioUpdateAvailable(s) {
  const { latest } = s.studioUpdate;
  return !!latest && !!s.studioVersion && compareVersions(latest, s.studioVersion) > 0;
}

export function setStudioVersion(version) {
  update({ studioVersion: version });
}

// Prüfung beginnt
export function studioCheckStart() {
  update({ studioUpdate: { ...state.studioUpdate, checking: true, error: "" } });
}

// Prüfung gelungen: latest = neueste Version auf GitHub
export function studioCheckDone(latest) {
  update({ studioUpdate: { latest, checkedAt: new Date(), checking: false, error: "" } });
}

// Prüfung fehlgeschlagen bzw. Seite ließ sich nicht öffnen; das letzte Ergebnis bleibt stehen
export function studioUpdateFailed(error) {
  update({ studioUpdate: { ...state.studioUpdate, checking: false, error } });
}

// ---------------------------------------------------------------------------

// Fehler anzeigen (Verbindung bleibt bestehen): kurz „Fehler“, Meldung als Tooltip.
export function setStatusError(message) {
  update({ statusText: "Fehler", statusDetail: message, statusOk: false });
}

// Profil, das nach einem Wechsel der Studio-Kopie bearbeitet wird: das bisherige, solange es
// noch existiert, sonst das am Pad aktive (activeId), sonst das erste.
function keepEditId(draft, activeId) {
  if (draft.profiles[state.editId]) return state.editId;
  if (draft.profiles[activeId]) return activeId;
  return draft.settings.order[0] ?? null;
}

// Studio-Kopie beim Start aus profiles.json übernehmen (kein Schritt für Rückgängig).
export function setDraft(draft) {
  update({ draft, editId: keepEditId(draft, draft.settings.active) });
}

// Ergebnis des Abgleichs („Übernehmen“) als neue Studio-Kopie – ein Schritt für Rückgängig.
export function takeSyncResult(draft) {
  changeDraft(draft, { editId: keepEditId(draft, draft.settings.active) });
}

// Stand vom Pad übernehmen (settings und alle Profile). Gibt es noch keine Studio-Kopie
// (erster Start), wird er zugleich die Studio-Kopie. Sonst gilt die Studio-Kopie.
// Das bearbeitete Profil bleibt; beim ersten Laden ist es das am Pad aktive.
export function setPadData(settings, profiles) {
  const padData = { settings, profiles };
  const changes = { padData };
  if (!state.draft) changes.draft = structuredClone(padData);   // tiefe Kopie
  changes.editId = keepEditId(changes.draft ?? state.draft, settings.active);
  update(changes);
}

// Nur die Einstellungen vom Pad neu übernehmen (z. B. nach dem automatischen Übertragen von long_ms).
export function setPadSettings(settings) {
  update({ padData: { ...state.padData, settings } });
}

// Zeit für langes Drücken: Grenzen und Schrittweite wie in der Firmware
export const LONG_MS_MIN = 200;
export const LONG_MS_MAX = 2000;
export const LONG_MS_STEP = 50;
const LONG_MS_DEFAULT = 500;      // Standard (Firmware), z. B. für „Alles zurücksetzen“

// Statusleiste: Grenzen der Helligkeit und Standardwerte (wie in der Firmware)
export const LED_BRIGHTNESS_MIN = 5;
export const LED_BRIGHTNESS_MAX = 100;
export const LED_DEFAULT = {
  brightness: 16,
  colors: { boot: "#FFFFFF", power: "#FF8000", usb: "#00FF00", studio: "#0000FF", profile: "#E2B84A" },
};

// LED-Einstellungen in der Studio-Kopie setzen. Farben werden großgeschrieben gespeichert, wie die
// Firmware sie zurückgibt (der Farbwähler liefert Kleinbuchstaben) – sonst gälte der Stand nach dem
// Übertragen weiter als „nicht auf dem Pad“.
// Rückgängig: Die erste wirksame Änderung legt einen Schritt an, weitere Zwischenwerte gehören dazu,
// bis endLedChange() die Änderung abschließt (Farbwähler zu, Regler losgelassen …).
export function setLed(led) {
  if (!state.draft) return;
  const colors = {};
  for (const [key, value] of Object.entries(led.colors)) colors[key] = value.toUpperCase();
  const draft = { ...state.draft, settings: { ...state.draft.settings, led: { brightness: led.brightness, colors } } };
  if (ledStepOpen) update({ draft, transferInfo: null });
  else ledStepOpen = changeDraft(draft);      // offen erst, wenn wirklich ein Schritt angelegt wurde
}

// Läuft gerade eine Statusleisten-Änderung (Regler gezogen, Farbwähler offen …)? Dann wartet das
// automatische Übertragen (main.js), damit keine Zwischenwerte ins Flash des Pads geschrieben werden.
export function ledChangeOpen() {
  return ledStepOpen;
}

// Statusleisten-Änderung abschließen. Ist am Ende alles wie vorher (z. B. Regler hin und zurück),
// fällt der Schritt wieder weg.
export function endLedChange() {
  if (!ledStepOpen) return;
  ledStepOpen = false;
  const last = state.undoSteps.at(-1);
  if (last && sameConfig(last.draft, state.draft)) update({ undoSteps: state.undoSteps.slice(0, -1) });
}

// Zeit für langes Drücken in der Studio-Kopie setzen (Wert schon gerundet und begrenzt).
export function setLongMs(value) {
  if (!state.draft) return;
  changeDraft({ ...state.draft, settings: { ...state.draft.settings, long_ms: value } });
}

// Live-Anzeige: Element ("1"–"11" oder "enc") leuchten lassen bzw. ausschalten.
export function setLive(target, on) {
  const live = { ...state.live };
  if (on) live[target] = true;
  else delete live[target];
  update({ live });
}

// Live-Anzeige ganz ausschalten (z. B. bei Trennung, damit keine Taste „hängen“ bleibt).
export function clearLive() {
  update({ live: {} });
}

// ---------------------------------------------------------------------------
// Diagnose

const DIAG_EVENTS_MAX = 8;      // Einträge im Ereignisprotokoll
const DEBUG_LINES_MAX = 200;    // Debug-Zeilen im Fenster

// Teile des Diagnose-Zustands ändern (neues Objekt, damit die Änderung erkannt wird)
function changeDiag(changes) {
  update({ diag: { ...state.diag, ...changes } });
}

// Eintrag ins Ereignisprotokoll (vorn = neuester); encDelta = ±1 beim Drehen,
// encPressed = neuer Zustand des Tasters (undefined = unverändert).
export function addDiagEvent(text, { encDelta = 0, encPressed } = {}) {
  const changes = { events: [text, ...state.diag.events].slice(0, DIAG_EVENTS_MAX) };
  if (encDelta) changes.encPos = state.diag.encPos + encDelta;
  if (encPressed !== undefined) changes.encPressed = encPressed;
  changeDiag(changes);
}

// Bei Trennung: Zähler und Taster zurücksetzen (Protokoll und Debug-Zeilen bleiben zum Nachsehen).
export function resetDiagLive() {
  changeDiag({ encPos: 0, encPressed: false, info: null, ledTest: false });
}

// Angaben aus pad_diag (oder null ohne Pad)
export function setDiagInfo(info) {
  changeDiag({ info });
}

// Debug-Schalter; error = Fehlertext, falls der Befehl ans Pad scheiterte
export function setDebugSwitch(on, error = "") {
  changeDiag({ debugOn: on, debugError: error });
}

// Debug-Zeile anhängen (es bleiben die letzten DEBUG_LINES_MAX)
export function addDebugLine(line) {
  changeDiag({ debugLines: [...state.diag.debugLines, line].slice(-DEBUG_LINES_MAX) });
}

// LED-Test läuft (Knopf gesperrt) bzw. ist vorbei
export function setLedTest(running) {
  changeDiag({ ledTest: running });
}

// Am Pad wurde das Profil gewechselt (Meldung "profile"): blauer Punkt folgt. In der Studio-Kopie
// als zuletzt bekanntes aktives Profil merken (wird mit profiles.json gespeichert, für den Start
// ohne Pad). Zählt nicht als Änderung, weil active nicht verglichen wird. editId bleibt.
export function setActiveProfile(id) {
  if (!state.padData?.profiles[id]) return;
  const changes = { padData: { ...state.padData, settings: { ...state.padData.settings, active: id } } };
  if (state.draft?.profiles[id]) {
    changes.draft = { ...state.draft, settings: { ...state.draft.settings, active: id } };
  }
  update(changes);
}

// Studio-Einstellungen (studio.json) übernehmen: beim Start aus der Datei, danach bei jeder Änderung.
// Felder, die in der Datei fehlen, behalten ihren Standard (z. B. auto_transfer: false).
export function setStudioSettings(studio) {
  update({ studio: { ...state.studio, ...studio } });
}

// Stand von „Mit Windows starten“ übernehmen
export function setAutostart(on, error = "") {
  update({ autostart: on, autostartError: error });
}

// Installierte Tastaturlayouts aus lib.rs übernehmen (beim Start und beim Öffnen der Einstellungen).
export function setKeyboardLayouts(list) {
  update({ keyboardLayouts: list });
}

// Aktives Windows-Layout aus der Liste (oder null)
export function activeKeyboardLayout(s) {
  return s.keyboardLayouts.find((l) => l.active) ?? null;
}

// Tastaturlayout, mit dem Studio arbeitet (KLID): das gewählte; ohne Wahl das aktive Windows-Layout,
// wenn Studio es kennt, sonst US (einfach).
export function keyboardLayoutId(s) {
  const chosen = s.studio.keyboard_layout;
  if (isSupportedLayout(chosen)) return chosen;
  const active = activeKeyboardLayout(s)?.id;
  return isSupportedLayout(active) ? active : LAYOUT_US;
}

// Ergebnis des Speicherns von profiles.json; message = Fehlertext bei ok = false.
export function setSaved(ok, message) {
  update({ saved: ok, saveError: message ?? "" });
}

// Stand beim letzten Abgleich (synced.json) übernehmen.
export function setSynced(synced) {
  update({ synced });
}

// Abgleich beginnen: Dialog öffnen, Wahl zurücksetzen (es gilt die Vorauswahl),
// erste Zeile aufgeklappt. Läuft gerade der Einrichtungsassistent, kommt der Dialog erst danach (closeSetup).
export function openSync() {
  const first = syncRows(state).rows[0]?.id ?? null;
  update({ syncOpen: true, syncDialog: !state.setup, syncChoices: {}, syncExpanded: first });
}

// Vergleichsansicht einer Zeile auf- bzw. zuklappen (immer nur eine offen).
export function toggleSyncRow(id) {
  update({ syncExpanded: state.syncExpanded === id ? null : id });
}

// Abgleich-Dialog wieder zeigen („Abgleich offen“), die bisherige Wahl bleibt.
export function showSyncDialog() {
  update({ syncDialog: true });
}

// „Später“: Dialog schließen, der Abgleich bleibt offen.
export function hideSyncDialog() {
  update({ syncDialog: false });
}

// Wahl einer Zeile ("pc" oder "pad"); ids = mehrere Zeilen auf einmal („alle PC“ / „alle Pad“).
export function setSyncChoice(ids, side) {
  const choices = { ...state.syncChoices };
  for (const id of ids) choices[id] = side;
  update({ syncChoices: choices });
}

// Abgleich beenden (übernommen oder Pad getrennt).
export function endSync() {
  update({ syncOpen: false, syncDialog: false, syncChoices: {}, syncExpanded: null });
}

// Anzeigename und Aktion für part ("short" oder "long") einer Taste im bearbeiteten Profil der
// Studio-Kopie setzen (noch nicht aufs Pad). Die Aktion des anderen Reiters bleibt erhalten.
// Ein alter Hinweis zum Übertragen verschwindet dabei.
export function setKeyBinding(key, part, action, name) {
  const profile = editedProfile(state);
  if (!profile) return;
  const k = String(key);
  const oldKey = profile.keys?.[k] ?? { name: "", short: NONE, long: NONE };
  // Neue Objekte statt Änderung an Ort und Stelle: der alte Stand bleibt unverändert (Rückgängig)
  const changed = { ...profile, keys: { ...profile.keys, [k]: { ...oldKey, name, [part]: action } } };
  changeDraft({ ...state.draft, profiles: { ...state.draft.profiles, [state.editId]: changed } });
}

// Abgelegte Datei auf „Kurz“ einer Taste setzen. name = Vorschlag für den Anzeigenamen; er gilt
// nur, wenn die Taste noch keinen hat, und wird auf KEY_NAME_MAX Zeichen gekürzt.
export function setDroppedAction(key, action, name) {
  const short = Array.from(name).slice(0, KEY_NAME_MAX).join("").trim();
  setKeyBinding(key, "short", action, keyDisplayName(editedProfile(state), key) || short);
}

// Reiter im Editor einer Taste wählen ("short" oder "long").
export function setKeyPart(part) {
  update({ keyPart: part });
}

// Aktion eines Teils des Drehreglers im bearbeiteten Profil der Studio-Kopie setzen (noch nicht aufs Pad).
export function setEncAction(part, action) {
  const profile = editedProfile(state);
  if (!profile) return;
  const changed = { ...profile, enc: { ...profile.enc, [part]: action } };
  changeDraft({ ...state.draft, profiles: { ...state.draft.profiles, [state.editId]: changed } });
}

// Reiter im Editor des Drehreglers wählen ("left", "right", "short", "long").
export function setEncPart(part) {
  update({ encPart: part });
}

// Stand des Übertragens setzen; info = Hinweis oder null.
export function setTransfer(transferring, info) {
  update({ transferring, transferInfo: info });
}

// Stand von „Aktion testen“ setzen (Ablauf mit den Zeitgebern in main.js); error = Fehlertext oder "".
export function setTest(test, error = "") {
  update({ test, testError: error });
}

// ---------------------------------------------------------------------------
// Einrichtungsassistent (ui/setup.js)

// Schritte in ihrer Reihenfolge: [Kennung, Name in der Schrittanzeige]
export const SETUP_STEPS = [
  ["connect", "Pad verbinden"], ["learn", "Tasten lernen"], ["basics", "Grundeinstellungen"], ["done", "Fertig"],
];

// Assistent öffnen, immer beim ersten Schritt. Er liegt über dem ganzen Fenster; ein offenes Overlay schließt.
export function startSetup() {
  update({ setup: SETUP_STEPS[0][0], learn: null, overlay: null, syncDialog: false });
}

// Assistent schließen. Nicht gespeicherte gelernte Stellen gehen verloren. Ein offener Abgleich zeigt sich jetzt.
// later = über „Später einrichten“ (sonst fertig)
export function closeSetup(later) {
  update({ setup: null, learn: null, syncDialog: state.syncOpen, setupLater: later });
}

// Soll der Assistent von selbst starten? Wenn er noch nie abgeschlossen wurde oder das Pad keine Zuordnung hat –
// außer er ist schon offen oder wurde in dieser Sitzung auf später verschoben.
export function setupNeeded(s) {
  if (s.setup || s.setupLater) return false;
  return !s.studio.setup_done || (s.connected && !s.padInfo.pins);
}

// Darf „Weiter“ im aktuellen Schritt gedrückt werden?
export function setupReady(s) {
  if (s.setup === "connect") return s.connected;
  if (s.setup === "learn") return s.learn.stage === "keep" || learnComplete(s);
  return true;
}

// Einen Schritt vor (1) oder zurück (-1)
export function setupGo(delta) {
  const i = SETUP_STEPS.findIndex(([id]) => id === state.setup) + delta;
  if (!SETUP_STEPS[i]) return;
  const step = SETUP_STEPS[i][0];
  // „Tasten lernen“ beginnt immer neu; hat das Pad schon eine Zuordnung, fragt der Schritt zuerst
  update({ setup: step, learn: step === "learn" ? newLearn(state.padInfo?.pins ? "keep" : "run") : null });
}

// ---------------------------------------------------------------------------
// Tasten lernen: Welcher Pin des Pads gehört zu welcher Stelle?
// Das Pad ist dabei im Lernmodus und meldet nur Pegeländerungen (main.js schaltet ihn passend zu learn.stage).

// Stellen in der Reihenfolge des Lernens: 0 = EC11 nach rechts, 1 = nach links, 2 = drücken, 3–13 = T1–T11
export const LEARN_COUNT = 14;
export const learnSpotName = (i) => (i < 3 ? "Drehregler" : `T${i - 2}`);

// Pins des Drehens { a, b } aus dem Gelernten: von der Drehung nach rechts, wurde sie übersprungen, nach links
const learnedTurn = (values) => values[0] ?? values[1] ?? null;

// stage: "keep" (Zuordnung vorhanden: behalten oder neu lernen) | "run" (lernt) | "save" (speichert) |
//        "restart" (gespeichert, wartet auf den Neustart des Pads)
// values: Ergebnis je gelernter Stelle: Pin, beim Drehen { a, b }, null = übersprungen. Ihre Anzahl ist zugleich
//         die Stelle, die als Nächstes dran ist.
// first: beim Drehen der Pin, der zuerst geschaltet hat · at: Zeitpunkt der letzten gelernten Stelle
// info/error: Hinweis unter dem Pad
function newLearn(stage) {
  return { stage, values: [], first: null, at: 0, info: "", error: false };
}

function setLearn(changes) {
  update({ learn: { ...state.learn, ...changes } });
}

// Alle Stellen durch und mindestens eine gelernt? (Verbunden muss das Pad zum Speichern auch sein.)
function learnComplete(s) {
  const { stage, values } = s.learn;
  return s.connected && stage === "run" && values.length === LEARN_COUNT && values.some((v) => v !== null);
}

// Knopf „Neu lernen“
export function learnAgain() {
  update({ learn: newLearn("run") });
}

// „Überspringen“: Stelle bleibt ohne Funktion
export function learnSkip() {
  if (state.learn?.stage === "run" && state.learn.values.length < LEARN_COUNT) addLearned(null);
}

// „Letzte wiederholen“: letzte Stelle (gelernt oder übersprungen) verwerfen und noch einmal abfragen
export function learnBack() {
  if (state.learn?.stage !== "run") return;
  setLearn({ values: state.learn.values.slice(0, -1), first: null, info: "", error: false });
}

function addLearned(value) {
  setLearn({ values: [...state.learn.values, value], first: null, at: Date.now(), info: "", error: false });
}

const LEARN_BOUNCE_MS = 500;      // so lange zählt derselbe Pin nach dem Lernen als Prellen
const LEARN_TURN_MS = 1000;       // so lange darf nach dem Drehen nach rechts noch weitergedreht werden

// Meldung "pin" des Pads: Pin hat nach GND geschaltet (down) oder wieder geöffnet.
//  - Drehen: Bei einer Raste schließt erst der eine Kanal, dann der andere, solange der erste noch geschlossen ist
//    (rechts: erst A, dann B; links umgekehrt). Öffnet der erste vorher wieder (z. B. eine Taste gedrückt),
//    beginnt es von vorn.
//  - Drücken: der erste neue Pin. Die beiden Pins des Drehens werden übergangen (der Knopf dreht leicht mit).
export function learnPin(pin, down) {
  const l = state.learn;
  if (l?.stage !== "run" || l.values.length >= LEARN_COUNT) return;
  if (l.values.length < 2) {
    if (!down) { if (pin === l.first) setLearn({ first: null }); }
    else if (l.first === null) setLearn({ first: pin });
    else if (pin !== l.first) learnTurn(l, l.first, pin);
    return;
  }
  const turn = learnedTurn(l.values);
  if (!down || pin === turn?.a || pin === turn?.b) return;
  const owner = l.values.indexOf(pin);
  if (owner < 0) { addLearned(pin); return; }
  if (owner === l.values.length - 1 && Date.now() - l.at < LEARN_BOUNCE_MS) return;
  setLearn({ info: `Dieser Anschluss gehört schon zu ${learnSpotName(owner)}.`, error: true });
}

// Eine Raste erkannt: first und second in der Reihenfolge, in der sie geschlossen haben.
// Nach links dient zur Kontrolle: Es müssen dieselben Pins sein, in umgekehrter Reihenfolge.
function learnTurn(l, first, second) {
  if (l.values.length === 0) { addLearned({ a: first, b: second }); return; }
  const right = l.values[0];                       // null = übersprungen: dann zählt die Drehung nach links allein
  if (!right || (first === right.b && second === right.a)) { addLearned({ a: second, b: first }); return; }
  const again = first === right.a && second === right.b;
  if (again && Date.now() - l.at < LEARN_TURN_MS) { setLearn({ first: null }); return; }   // dreht noch nach rechts
  setLearn({ first: null, error: true, info: again
    ? "Das war noch einmal dieselbe Richtung. Dreh in die andere."
    : "Das sind andere Anschlüsse als beim Drehen nach rechts." });
}

// Gelernte Zuordnung im Format von put_pins (/pins.json auf dem Pad)
export function learnedPins(s) {
  const [, , sw, ...keys] = s.learn.values;
  const turn = learnedTurn(s.learn.values);
  return { v: 1, keys, enc: { a: turn?.a ?? null, b: turn?.b ?? null, sw } };
}

// Speichern: beginnt, geklappt (das Pad startet neu), fehlgeschlagen (zurück zum Lernen, die Stellen bleiben)
export function learnSaving() {
  setLearn({ stage: "save", info: "", error: false });
}
export function learnSaved() {
  if (state.learn?.stage === "save") setLearn({ stage: "restart" });
}
export function learnFailed(message) {
  if (state.learn) setLearn({ stage: "run", info: message, error: true });
}
// Das Pad hat sich nach dem Speichern nicht zurückgemeldet. Kommt es doch noch, geht es normal weiter.
export function learnSilent() {
  if (state.learn?.stage !== "restart") return;
  setLearn({ info: "Das Pad meldet sich nicht zurück. Zieh es ab und steck es wieder an.", error: true });
}

// Änderungen am Zustand, wenn sich die Verbindung ändert: Nach dem Speichern ist das Pad mit seiner neuen Zuordnung
// zurück → nächster Schritt. Getrennt: ein halb erkanntes Drehen verwerfen.
function learnAfterConnect(connected) {
  if (!state.learn) return {};
  if (!connected) return { learn: { ...state.learn, first: null } };
  return state.learn.stage === "restart" ? { learn: null, setup: "basics" } : {};
}

// Overlay öffnen ("diag", "settings") oder mit null schließen.
export function setOverlay(name) {
  update({ overlay: name });
}

// Icon einer App merken; url = Bild als data:-URL
export function setIcon(path, url) {
  update({ icons: { ...state.icons, [path]: url } });
}

// Element auf dem Pad wählen (1–11, "enc", "led"); null hebt die Auswahl auf. Schließt den Katalog.
export function select(target) {
  update({ selected: target, catalogOpen: false });
}

// Aktions-Katalog öffnen bzw. schließen
export function setCatalogOpen(open) {
  update({ catalogOpen: open });
}

// ---------------------------------------------------------------------------
// Test und Konflikte: Hinweise zur Belegung für die Diagnose

// Belegte Stellen eines Profils: T1–T11 kurz und lang, dann der Drehregler. Liefert [{ place, action }].
function usedPlaces(profile) {
  const places = [];
  for (let k = 1; k <= 11; k++) {
    const key = profile.keys?.[String(k)];
    places.push({ place: `T${k} · Kurz`, action: key?.short }, { place: `T${k} · Lang`, action: key?.long });
  }
  for (const [part, text] of ENC_PARTS) {
    places.push({ place: `Drehregler · ${text}`, action: encAction(profile, part) });
  }
  return places.filter(({ action }) => action && action.type !== "none");
}

// Aufzählung auf Deutsch: „A“, „A und B“, „A, B und C“ (Intl.ListFormat ist im Browser eingebaut)
const listText = new Intl.ListFormat("de");

// Hinweise zu allen Profilen der Studio-Kopie (geht auch ohne Pad), jeweils in der Reihenfolge der Profile:
//  1. doppelte Belegung: dieselbe Aktion an mehreren Stellen eines Profils (warn = true, gelb)
//  2. Tastenkürzel, das in Windows schon eine Funktion hat (warn = false, neutral – oft ist das Absicht)
// Liefert [{ text, reason, warn }].
export function bindingHints(s) {
  const doubles = [];
  const windows = [];
  for (const id of s.draft.settings.order) {
    const profile = s.draft.profiles[id];
    const groups = new Map();                      // Aktion als vergleichbarer Text → Stellen damit
    for (const used of usedPlaces(profile)) {
      const key = stableKey(used.action);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(used);
    }
    for (const group of groups.values()) {
      const { action } = group[0];
      const text = `${listText.format(group.map((g) => g.place))}: ${actionLabel(action)}`;
      if (group.length > 1) doubles.push({ text, reason: `Doppelte Belegung im Profil „${profile.name}“`, warn: true });
      const use = action.type === "shortcut" && windowsShortcut(action.mods, action.code);
      if (use) windows.push({ text, reason: `Windows-Kürzel im Profil „${profile.name}“: ${use}`, warn: false });
    }
  }
  return [...doubles, ...windows];
}

// ---------------------------------------------------------------------------
// Daten: Backup, Wiederherstellen, Alles zurücksetzen. Wiederherstellen und Zurücksetzen ändern
// nur die Studio-Kopie (ein Schritt für Rückgängig); aufs Pad kommt das per „Übertragen“ bzw.
// automatisch. Die Studio-Einstellungen stellt main.js wieder her.

const BACKUP_TYPE = "signet-backup";
const BACKUP_VERSION = 1;

// Inhalt eines Backups: Kennung, Version, Zeitpunkt (UTC, ISO), Studio-Einstellungen und Studio-Kopie
export function makeBackup(s) {
  return {
    type: BACKUP_TYPE,
    v: BACKUP_VERSION,
    created: new Date().toISOString(),
    studio: s.studio,
    settings: s.draft.settings,
    profiles: s.draft.profiles,
  };
}

// Prüft ein gelesenes Backup; liefert den Fehlertext oder "" (in Ordnung).
// Verlangt: richtiger Typ und Version, 1–8 Profile, order passt genau zu profiles, jede Kennung
// 8 Hex-Zeichen, jedes Profil mit Namen (1–8 Zeichen). Die genaue Prüfung der Aktionen macht die
// Firmware beim Übertragen.
export function backupError(b) {
  if (!b || typeof b !== "object" || b.type !== BACKUP_TYPE) return "Die Datei ist kein Signet-Backup.";
  if (b.v !== BACKUP_VERSION) return `Backup-Version ${b.v} wird nicht unterstützt.`;
  const order = b.settings?.order;
  const profiles = b.profiles;
  if (!Array.isArray(order) || !profiles || typeof profiles !== "object") return "Das Backup ist unvollständig.";
  if (order.length < 1 || order.length > PROFILE_MAX) return `Das Backup muss 1 bis ${PROFILE_MAX} Profile enthalten.`;
  const ids = Object.keys(profiles);
  if (ids.length !== order.length || new Set(order).size !== order.length || !order.every((id) => profiles[id])) {
    return "Reihenfolge und Profile im Backup passen nicht zusammen.";
  }
  for (const id of order) {
    const p = profiles[id];
    if (!/^[0-9a-f]{8}$/.test(id) || p.id !== id) return "Ein Profil im Backup hat eine ungültige Kennung.";
    const len = Array.from(p.name ?? "").length;
    if (typeof p.name !== "string" || len < 1 || len > PROFILE_NAME_MAX) return "Ein Profil im Backup hat einen ungültigen Namen.";
  }
  if (typeof b.settings.long_ms !== "number" || !b.settings.led) return "Die Pad-Einstellungen im Backup sind unvollständig.";
  return "";
}

// Rückfrage setzen bzw. mit null beenden; candidate = geprüftes Backup (nur bei "restore")
export function setDataAsk(ask, candidate = null) {
  update({ dataAsk: ask, restoreCandidate: candidate });
}

// Hinweis im Kasten „Daten“ (error = als Fehler zeigen)
export function setDataInfo(text, error = false) {
  update({ dataInfo: text, dataError: error });
}

// Backup als neue Studio-Kopie übernehmen. active bleibt (bestimmt das Pad), wenn es das Profil im
// Backup gibt; sonst das erste. Ein Schritt für Rückgängig.
export function restoreBackup(b) {
  const active = b.profiles[state.draft.settings.active] ? state.draft.settings.active : b.settings.order[0];
  const draft = {
    settings: { ...structuredClone(b.settings), active },
    profiles: structuredClone(b.profiles),
  };
  changeDraft(draft, { editId: keepEditId(draft, active), dataAsk: null, restoreCandidate: null,
    profileMenu: null, profileDeleteAsk: false, profileRename: null });
}

// Alles zurücksetzen: ein Profil „Profile1“ (neue Kennung, Belegung wie ein neues Profil),
// Zeit für langes Drücken und Statusleiste auf Standard. Studio-Einstellungen bleiben.
export function resetAll() {
  const id = newProfileId();
  const draft = {
    settings: { ...state.draft.settings, long_ms: LONG_MS_DEFAULT, order: [id], active: id, led: structuredClone(LED_DEFAULT) },
    profiles: { [id]: { id, name: "Profile1", ...emptyBinding() } },
  };
  changeDraft(draft, { editId: id, dataAsk: null, restoreCandidate: null,
    profileMenu: null, profileDeleteAsk: false, profileRename: null });
}

// ---------------------------------------------------------------------------
// Profile. Alle Änderungen nur in der Studio-Kopie; aufs Pad kommen sie mit „Übertragen“.

export const PROFILE_MAX = 8;      // höchstens 8 Profile (Firmware)
const PROFILE_NAME_MAX = 8;        // Profilname höchstens 8 Zeichen (Firmware)

// Neue Kennung: 8 zufällige Hex-Zeichen, die es weder in Studio noch auf dem Pad gibt.
// crypto.getRandomValues liefert echte Zufallszahlen aus dem Betriebssystem.
function newProfileId() {
  for (;;) {
    const bytes = crypto.getRandomValues(new Uint8Array(4));
    const id = [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
    if (!state.draft?.profiles[id] && !state.padData?.profiles[id]) return id;
  }
}

// Kleinster freier Name „ProfileN“ (N = 1, 2, …), ohne Rücksicht auf Groß-/Kleinschreibung.
function freeProfileName() {
  const used = new Set(Object.values(state.draft.profiles).map((p) => p.name.toLowerCase()));
  for (let n = 1; ; n++) {
    if (!used.has(`profile${n}`)) return `Profile${n}`;
  }
}

// Belegung eines neuen bzw. zurückgesetzten Profils: alle Tasten ohne Funktion,
// EC11 wie bisher (links Leiser, rechts Lauter, kurz Stumm, lang ohne Funktion).
function emptyBinding() {
  const keys = {};
  for (let k = 1; k <= 11; k++) keys[String(k)] = { name: "", short: NONE, long: NONE };
  const media = (code) => ({ type: "media", code });
  return { keys, enc: { left: media(234), right: media(233), short: media(226), long: NONE } };
}

// Prüft einen neuen Profilnamen; liefert den Fehlertext oder "" (in Ordnung).
// Gezählt werden Zeichen, nicht Bytes (Array.from teilt in Zeichen, wie die Firmware).
export function profileNameError(id, name) {
  if (name.length === 0) return "Der Name darf nicht leer sein.";
  if (Array.from(name).length > PROFILE_NAME_MAX) return `Höchstens ${PROFILE_NAME_MAX} Zeichen.`;
  const taken = Object.values(state.draft.profiles)
    .some((p) => p.id !== id && p.name.toLowerCase() === name.toLowerCase());
  if (taken) return "Diesen Namen hat schon ein anderes Profil.";
  return "";
}

// Studio-Kopie mit geänderten Profilen und/oder geänderter Reihenfolge übernehmen;
// weitere Felder des Zustands (z. B. editId) in extra. Jede Änderung ist ein Schritt für Rückgängig.
function changeProfiles(profiles, order, extra = {}) {
  const draft = { ...state.draft, profiles, settings: { ...state.draft.settings, order } };
  changeDraft(draft, { profileMenu: null, profileDeleteAsk: false, ...extra });
}

// Profil zum Bearbeiten wählen (am Pad wird nicht umgeschaltet). Die gewählte Taste bleibt.
export function selectProfile(id) {
  update({ editId: id });
}

// „+ Neues Profil“: hinten anhängen und gleich bearbeiten.
export function addProfile() {
  const order = state.draft.settings.order;
  if (order.length >= PROFILE_MAX) return;
  const id = newProfileId();
  const profile = { id, name: freeProfileName(), ...emptyBinding() };
  changeProfiles({ ...state.draft.profiles, [id]: profile }, [...order, id], { editId: id });
}

// Duplizieren: Kopie mit neuer Kennung und nächstem freien Namen direkt unter dem Original.
export function duplicateProfile(id) {
  const order = state.draft.settings.order;
  if (order.length >= PROFILE_MAX) return;
  const newId = newProfileId();
  const copy = { ...structuredClone(state.draft.profiles[id]), id: newId, name: freeProfileName() };
  const newOrder = [...order];
  newOrder.splice(order.indexOf(id) + 1, 0, newId);   // splice: an dieser Stelle einfügen
  changeProfiles({ ...state.draft.profiles, [newId]: copy }, newOrder, { editId: newId });
}

// Umbenennen (Name vorher mit profileNameError prüfen).
export function renameProfile(id, name) {
  const profile = { ...state.draft.profiles[id], name };
  changeProfiles({ ...state.draft.profiles, [id]: profile }, state.draft.settings.order, { profileRename: null });
}

// Zurücksetzen: Belegung wie bei einem neuen Profil, Name und Kennung bleiben.
export function resetProfile(id) {
  const profile = { ...state.draft.profiles[id], ...emptyBinding() };
  changeProfiles({ ...state.draft.profiles, [id]: profile }, state.draft.settings.order);
}

// Löschen (nicht das letzte). War es das bearbeitete Profil, wird das erste der Liste bearbeitet.
export function deleteProfile(id) {
  const order = state.draft.settings.order;
  if (order.length <= 1) return;
  const profiles = { ...state.draft.profiles };
  delete profiles[id];
  const newOrder = order.filter((x) => x !== id);
  const extra = state.editId === id ? { editId: newOrder[0] } : {};
  changeProfiles(profiles, newOrder, extra);
}

// Profil in der Reihenfolge verschieben: to = neue Position 0 … Anzahl−1.
// Ändert nur order; aufs Pad kommt das mit „Übertragen“ (put_settings).
export function moveProfile(id, to) {
  const current = state.draft.settings.order;
  const order = current.filter((x) => x !== id);
  order.splice(Math.max(0, Math.min(to, order.length)), 0, id);   // an der neuen Stelle einfügen
  if (same(order, current)) return;
  changeProfiles(state.draft.profiles, order);
}

// Menü ⋯ eines Profils öffnen (id) oder schließen (null); „Wirklich löschen?“ wird zurückgesetzt.
export function openProfileMenu(id) {
  update({ profileMenu: id, profileDeleteAsk: false });
}

// Erster Klick auf „Löschen“: Rückfrage im Menü anzeigen.
export function askDeleteProfile() {
  update({ profileDeleteAsk: true });
}

// Umbenennen beginnen (id) bzw. abbrechen (null); schließt das Menü.
export function startRename(id) {
  update({ profileRename: id, profileMenu: null, profileDeleteAsk: false });
}
