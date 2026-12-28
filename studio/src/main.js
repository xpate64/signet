// Signet Studio – Start
// Verbindet die Module und enthält die Abläufe, die Pad und Speicherdateien ansprechen (über tauri.js).
import * as tauri from "./tauri.js";
import { actionLabel, setLayout } from "./keymap.js";
import {
  addDebugLine, addDiagEvent, autoSettingsPatch, backupError, clearLive, makeBackup, resetAll, restoreBackup,
  setDataAsk, setDataInfo, resetDiagLive, setDebugSwitch, setDiagInfo,
  setLedTest, editedProfile, keyboardLayoutId, setKeyboardLayouts, endLedChange, endSync, getState, isPcAction, keyAction, ledChangeOpen, openSync, pcActionError, pendingProfiles,
  redo, removedProfiles, select, setActiveProfile, setAutostart, setConnection, setLive,
  setDraft, setDroppedAction, setIcon, setKeyPart, setLongMs, setPadData, setPadSettings, setSaved, setStatusError, setStudioSettings, setSynced, setTest,
  setTransfer, closeSetup, setupNeeded, startSetup, learnedPins, learnFailed, learnPin, learnSaved, learnSaving, learnSilent, fwFailed, fwProgress, fwRunning, fwSent, fwSilent, fwStart, fwUpdateAvailable, setFwBuiltIn,
  setStudioVersion, studioCheckDone, studioCheckStart, studioUpdateAvailable, studioUpdateFailed,
  settingsPending, subscribe, syncResult, syncRows, takeSyncResult, undo,
} from "./state.js";
import { latestVersion, RELEASE_PAGE } from "./release.js";
import { initHeader, renderHeader } from "./ui/header.js";
import { initPad, keyAt, markDropKey, renderPad } from "./ui/pad.js";
import { applyCatalogAction, initBinding, renderBinding } from "./ui/binding.js";
import { initCatalog, renderCatalog } from "./ui/catalog.js";
import { initOverlay, renderOverlay } from "./ui/overlay.js";
import { initSync, renderSync } from "./ui/sync.js";
import { initProfiles, renderProfiles } from "./ui/profiles.js";
import { initSettings, renderSettings } from "./ui/settings.js";
import { initLeds, renderLeds } from "./ui/leds.js";
import { initDiag, renderDiag } from "./ui/diag.js";
import { initSetup, renderSetup } from "./ui/setup.js";

const PROFILE_MAX = 8;               // höchstens 8 Profile auf dem Pad (Firmware)

// ---------------------------------------------------------------------------

// Zeichnet alle Bereiche aus dem Zustand.
// Wird nach jeder Zustandsänderung aufgerufen (subscribe).
function render(s) {
  // Zuerst das Tastaturlayout für keymap.js setzen: Tastennamen und Texte zeichnen alle Bereiche
  setLayout(keyboardLayoutId(s));
  renderHeader(s);
  renderProfiles(s);
  renderPad(s);
  renderBinding(s);
  renderCatalog(s);
  renderOverlay(s);
  renderSettings(s);
  renderLeds(s);
  renderSync(s);
  renderDiag(s);
  renderSetup(s);
}

// Klick auf ein Element des Pads. Geht auch ohne Pad, sobald es eine Studio-Kopie gibt.
function onPadSelect(target) {
  if (!editedProfile(getState())) return;
  select(target);
}

// ---------------------------------------------------------------------------
// Übertragen

// Bringt das Pad auf den Stand der Studio-Kopie: geänderte Profile schreiben, neue anlegen,
// fehlende löschen, danach bei Bedarf die Einstellungen. Neue anlegen und löschen wechseln sich so ab,
// dass das Pad immer 1–8 Profile hat (sonst too_many_profiles bzw. last_profile).
// Am Ende den Pad-Stand neu lesen – auch nach einem Fehler, damit „nicht auf dem Pad“ stimmt.
// Ging alles gut, ist das der neue Stand für den Abgleich (synced.json).
// Vorher: Passt ein zu sendendes Profil nicht in eine Zeile des Protokolls, wird gar nichts
// übertragen (sonst bliebe das Pad halb aktualisiert) und der Grund steht links in der Kopfleiste.
async function pushDraft() {
  const s = getState();
  const draft = s.draft;                 // Stand beim Start festhalten (falls währenddessen bearbeitet wird)
  const padIds = new Set(s.padData.settings.order);
  const changed = pendingProfiles(s);
  const updates = changed.filter((id) => padIds.has(id));
  const toAdd = changed.filter((id) => !padIds.has(id));
  const toDelete = removedProfiles(s);
  // Bei neuen oder gelöschten Profilen ändert sich auf dem Pad auch order – dann immer mitschicken
  const withSettings = settingsPending(s) || toAdd.length > 0 || toDelete.length > 0;

  const tooBig = changed.filter((id) => !tauri.profileFits(draft.profiles[id])).map((id) => draft.profiles[id].name);
  if (tooBig.length > 0) {
    setTransfer(false, `Profil zu groß: ${tooBig.join(", ")} – Pfade, Argumente oder Befehle kürzen`);
    return;
  }

  setTransfer(true, "Überträgt …");
  let info = null;
  try {
    for (const id of updates) await tauri.putProfile(draft.profiles[id]);
    let count = padIds.size;
    while (toAdd.length > 0 || toDelete.length > 0) {
      if (toAdd.length > 0 && count < PROFILE_MAX) {
        await tauri.putProfile(draft.profiles[toAdd.shift()]);
        count++;
      } else if (toDelete.length > 0 && count > 1) {
        await tauri.deleteProfile(toDelete.shift());
        count--;
      } else {
        throw new Error("Auf dem Pad müssen 1 bis 8 Profile sein");
      }
    }
    if (withSettings) await tauri.putSettings(draft.settings);
  } catch (err) {
    info = `Übertragen fehlgeschlagen: ${err.message}`;   // err.message: deutscher Text aus tauri.js
  }
  const loaded = await loadPad();
  if (!info && loaded) await saveSynced(getState().padData);
  setTransfer(false, info);
}

// Gibt es etwas, das nicht auf dem Pad ist?
function hasPending(s) {
  return pendingProfiles(s).length > 0 || removedProfiles(s).length > 0 || settingsPending(s);
}

// Knopf „Übertragen“. Bei offenem Abgleich nicht: das würde Änderungen auf dem Pad überschreiben.
async function transfer() {
  const s = getState();
  if (!s.connected || s.transferring || s.syncOpen || !s.padData) return;
  if (!hasPending(s)) return;
  await pushDraft();
}

// ---------------------------------------------------------------------------
// Automatisch übertragen (Schalter in Einstellungen › Pad, studio.json auto_transfer)
//
// Nach jeder Konfigurationsänderung wird AUTO_DELAY_MS gewartet; kommt in der Zeit eine weitere,
// beginnt die Wartezeit neu (mehrere schnelle Änderungen, z. B. wiederholtes Strg+Z, gehen gesammelt
// aufs Pad). Nur bei verbundenem Pad ohne offenen Abgleich. Nach einem Fehler kein neuer Versuch von
// selbst, erst bei der nächsten Änderung oder über den Knopf „Übertragen“.

const AUTO_DELAY_MS = 500;
let autoTimer = null;
let autoSeen = null;                 // zuletzt gesehene Teile der Konfiguration (siehe watchAutoTransfer)

function scheduleAuto() {
  clearTimeout(autoTimer);
  autoTimer = setTimeout(runAuto, AUTO_DELAY_MS);
}

// Wartezeit abgelaufen (oder Schalter eingeschaltet): übertragen, falls möglich und nötig.
// Läuft gerade ein Übertragen oder eine Statusleisten-Änderung (Zwischenwerte), später erneut prüfen –
// so kommen Änderungen, die währenddessen gemacht wurden, danach auch noch aufs Pad.
async function runAuto() {
  const s = getState();
  if (!s.studio.auto_transfer || !s.connected || s.syncOpen || !s.padData || !hasPending(s)) return;
  if (s.transferring || ledChangeOpen()) { scheduleAuto(); return; }
  await pushDraft();
}

// Nach jeder Zustandsänderung aufgerufen. Reagiert nur, wenn sich die Konfiguration geändert hat.
// Verglichen werden die Objekte selbst (===): Jede Änderung legt sie neu an (state.js), ein
// Profilwechsel am Pad (active) dagegen nicht – der soll nach einem Fehler keinen neuen Versuch auslösen.
function watchAutoTransfer(s) {
  if (!s.draft) return;
  const { profiles, settings } = s.draft;
  const seen = [profiles, settings.order, settings.led, settings.long_ms];
  if (autoSeen && seen.every((x, i) => x === autoSeen[i])) return;
  autoSeen = seen;
  if (s.studio.auto_transfer) scheduleAuto();
}

// Schalter umgelegt: speichern; beim Einschalten sofort übertragen, was noch nicht auf dem Pad ist.
function changeAutoTransfer(on) {
  changeStudioSettings({ auto_transfer: on });
  clearTimeout(autoTimer);
  if (on) runAuto();
}

// Einstellungen und alle Profile (in der Reihenfolge von order) vom Pad holen
// und in den Zustand übernehmen. Liefert true bei Erfolg.
async function loadPad() {
  try {
    const settings = await tauri.getSettings();
    const profiles = {};
    for (const id of settings.order) profiles[id] = await tauri.getProfile(id);
    setPadData(settings, profiles);
    return true;
  } catch (err) {
    setStatusError(`Profile konnten nicht gelesen werden: ${err.message}`);
    return false;
  }
}

// Pad-Einstellungen, die Studio sofort überträgt (Zeit für langes Drücken, Statusleiste):
// patch = die geänderten Felder, z. B. { long_ms: 700 } oder { led: {…} }. Nur bei verbundenem Pad
// ohne offenen Abgleich. Alles andere (Reihenfolge usw.) kommt vom Pad-Stand, damit noch nicht
// übertragene Profiländerungen den Befehl nicht stören (sonst invalid_order). Danach Einstellungen
// neu lesen und synced.json für diese Felder auffrischen. Sonst bleibt der Wert in Studio
// („Einstellungen nicht auf dem Pad“).
async function autoSendSettings(patch) {
  const s = getState();
  if (!s.connected || s.syncOpen || !s.padData) return;
  try {
    await tauri.putSettings({ ...s.padData.settings, ...patch });
    setPadSettings(await tauri.getSettings());
    if (s.synced) await saveSynced({ ...s.synced, settings: { ...s.synced.settings, ...patch } });
  } catch (err) {
    setTransfer(false, `Einstellungen nicht übertragen: ${err.message}`);
  }
}

// Zeit für langes Drücken (Einstellungen → Pad): in die Studio-Kopie und sofort aufs Pad.
async function changeLongMs(value) {
  setLongMs(value);
  await autoSendSettings({ long_ms: value });
}

// Statusleiste (ui/leds.js): Die Werte stehen schon in der Studio-Kopie (setLed beim Ändern);
// hier sofort aufs Pad, wenn eine Änderung abgeschlossen ist (Farbwähler zu, Regler losgelassen …).
// Zugleich ist die Änderung damit ein abgeschlossener Schritt für Rückgängig.
async function commitLed() {
  endLedChange();
  const led = getState().draft?.settings.led;
  if (led) await autoSendSettings({ led });
}

// ---------------------------------------------------------------------------
// Rückgängig / Wiederholen. Die Logik liegt in state.js; hier nur: Haben sich dabei Zeit für
// langes Drücken oder Statusleiste geändert, gehen sie sofort aufs Pad – wie beim Ändern selbst.

async function stepHistory(fn) {
  const before = getState().draft?.settings;
  fn();
  const after = getState().draft?.settings;
  if (!before || !after || before === after) return;
  const patch = autoSettingsPatch(before, after);
  if (patch) await autoSendSettings(patch);
}

// ---------------------------------------------------------------------------
// Abgleich Pad ↔ PC (ui/sync.js zeigt den Dialog)

// Nach dem Laden vom Pad: Stände vergleichen. Gleich → synced.json auffrischen (legt sie auch an);
// unterschiedlich → Abgleich-Dialog öffnen.
async function checkSync() {
  const s = getState();
  if (s.syncOpen) return;              // schon offen (z. B. Status zweimal gemeldet)
  if (syncRows(s).rows.length === 0) await saveSynced(s.padData);
  else openSync();
}

// „Übernehmen“: Wahl als neue Studio-Kopie übernehmen (wird sofort gespeichert, ist ein Schritt für
// Rückgängig), Abgleich beenden und alles übertragen, was auf dem Pad noch fehlt.
async function applySync() {
  const s = getState();
  const result = syncResult(s);
  if (!s.connected || s.transferring || !result) return;
  takeSyncResult(result);
  endSync();
  await pushDraft();
}

// ---------------------------------------------------------------------------
// Speicherdateien profiles.json (Studio-Kopie), synced.json (Stand beim letzten Abgleich) und
// studio.json (Studio-Einstellungen)

const PROFILES_FILE = "profiles.json";
const SYNCED_FILE = "synced.json";
const STUDIO_FILE = "studio.json";
let savedDraft = null;               // zuletzt gespeicherte bzw. aus der Datei geladene Studio-Kopie
let saving = Promise.resolve();      // Kette der Schreibvorgänge: immer einer nach dem anderen

// Nach jeder Zustandsänderung aufgerufen: Hat sich die Studio-Kopie geändert, profiles.json schreiben.
// draft ist nach jeder Änderung ein neues Objekt (state.js), daher reicht der Vergleich mit ===.
function saveIfChanged(s) {
  if (!s.draft || s.draft === savedDraft) return;
  savedDraft = s.draft;
  const data = s.draft;
  // .then hängt den Schreibvorgang hinten an die Kette an
  saving = saving.then(async () => {
    try {
      await tauri.saveFile(PROFILES_FILE, data);
      setSaved(true);
    } catch (err) {
      setSaved(false, err.message);
    }
  });
}

// Stand für den Abgleich merken: in den Zustand und nach synced.json (in derselben Kette).
function saveSynced(data) {
  setSynced(data);
  saving = saving.then(async () => {
    try {
      await tauri.saveFile(SYNCED_FILE, data);
    } catch (err) {
      setSaved(false, err.message);
    }
  });
  return saving;
}

// Studio-Einstellungen ändern (z. B. { auto_transfer: true }): in den Zustand und nach studio.json
// (in derselben Kette wie die anderen Dateien).
function changeStudioSettings(patch) {
  setStudioSettings(patch);
  const data = getState().studio;
  saving = saving.then(async () => {
    try {
      await tauri.saveFile(STUDIO_FILE, data);
    } catch (err) {
      setSaved(false, err.message);
    }
  });
}

// Beim Start: Studio-Einstellungen laden. Eigener Versuch, damit eine defekte studio.json das Laden
// der Profile nicht verhindert (und umgekehrt). Fehlt die Datei, gelten die Standardwerte.
async function loadStudioSettings() {
  try {
    const data = await tauri.loadFile(STUDIO_FILE);
    if (data) setStudioSettings(data);
  } catch (err) {
    setTransfer(false, err.message);
  }
}

// In Windows installierte Tastaturlayouts holen: beim Start und bei jedem Öffnen der
// Einstellungen. Gelingt das nicht, bleibt die Liste leer – dann gilt ohne Wahl US (einfach).
async function loadKeyboardLayouts() {
  try {
    setKeyboardLayouts(await tauri.keyboardLayouts());
  } catch {
    setKeyboardLayouts([]);
  }
}

// „Mit Windows starten“. Der Stand steht nur in der Registry, nicht in studio.json: Er wird beim
// Öffnen der Einstellungen gelesen, weil man ihn auch in Windows selbst ändern kann.
async function loadAutostart() {
  try {
    setAutostart(await tauri.autostartGet());
  } catch (err) {
    setAutostart(null, err.message);
  }
}

// Schalter umgelegt: eintragen bzw. entfernen; bei einem Fehler bleibt der alte Stand
async function changeAutostart(on) {
  try {
    setAutostart(await tauri.autostartSet(on));
  } catch (err) {
    setAutostart(getState().autostart, err.message);
  }
}

// Nach jeder Zustandsänderung aufgerufen: Wurden die Einstellungen oder im Assistenten die Grundeinstellungen
// gerade geöffnet, Layouts und Autostart neu holen (beides kann sich seit dem Start in Windows geändert haben).
let settingsShown = false;
function watchSettingsOpen(s) {
  const shown = s.overlay === "settings" || s.setup === "basics";
  const opened = shown && !settingsShown;
  settingsShown = shown;             // zuerst merken: Die Aufrufe unten ändern wieder den Zustand
  if (opened) {
    loadKeyboardLayouts();
    loadAutostart();
  }
}

// Beim Start: gespeicherte Studio-Kopie und den Stand beim letzten Abgleich laden.
// Fehlt profiles.json, kommt der Stand beim ersten Verbinden vom Pad.
// Eine unlesbare Datei hat lib.rs schon umbenannt; der Hinweis erscheint links in der Kopfleiste,
// weil die Statuszeile beim Verbinden gleich wieder überschrieben würde.
async function loadSavedFiles() {
  try {
    const data = await tauri.loadFile(PROFILES_FILE);
    if (data) {
      savedDraft = data;             // gerade geladen – nicht gleich wieder schreiben
      setDraft(data);
      setSaved(true);
    }
    const synced = await tauri.loadFile(SYNCED_FILE);
    if (synced) setSynced(synced);
  } catch (err) {
    setTransfer(false, err.message);
  }
}

// ---------------------------------------------------------------------------
// Aktion testen: Countdown von 3 s, dann führt das Pad die Aktion aus (Befehl run), PC-Aktionen
// führt Studio selbst aus – die lassen sich deshalb auch ohne Pad testen.
// Die Zeit wird vom Startzeitpunkt aus gerechnet, nicht durch Mitzählen: Verdeckt das Zielfenster
// Studio, kann WebView2 Zeitgeber verzögern – der Test kommt dann höchstens etwas später.

const TEST_DELAY_S = 3;              // Countdown in Sekunden
const TEST_DONE_MS = 1500;           // so lange steht „✓ Ausgeführt“ auf dem Knopf
let testTimer = null;
let testStart = 0;
let testAction = null;               // Aktion, die beim Klick im Editor stand
let testTarget = null;               // Element, Reiter und Profil beim Klick (siehe watchTestTarget)

// Knopf „Aktion testen“ (ui/binding.js): action = Aktion aus dem Editor; null = Countdown abbrechen
// (zweiter Klick). Ein neuer Klick nach einem Test beginnt von vorn.
function onTest(action) {
  clearTimeout(testTimer);
  if (!action) { setTest(null); return; }
  testAction = action;
  testStart = performance.now();     // performance.now(): Millisekunden seit Seitenstart
  testTarget = targetKey(getState());
  setTest({ stage: "count", left: TEST_DELAY_S });
  tickTest();
}

// Countdown weiterschalten; nach Ablauf ausführen. Wartet jeweils bis zur nächsten vollen Sekunde.
function tickTest() {
  const elapsed = performance.now() - testStart;
  const left = TEST_DELAY_S - Math.floor(elapsed / 1000);
  if (left <= 0) { runTest(); return; }
  if (getState().test?.left !== left) setTest({ stage: "count", left });
  testTimer = setTimeout(tickTest, 1000 - (elapsed % 1000));
}

// Aktion ausführen (Pad oder Studio); danach kurz „✓ Ausgeführt“ bzw. den Fehler im Editor zeigen.
async function runTest() {
  const onPc = isPcAction(testAction.type);
  if (!onPc && !getState().connected) { setTest(null, "Test nicht möglich: Pad nicht verbunden."); return; }
  setTest({ stage: "run" });
  try {
    await (onPc ? tauri.testPcAction(testAction) : tauri.runAction(testAction));
    setTest({ stage: "done" });
    testTimer = setTimeout(() => setTest(null), TEST_DONE_MS);
  } catch (err) {
    setTest(null, `Test fehlgeschlagen: ${err.message}`);   // err.message: deutscher Text aus tauri.js
  }
}

// Gewähltes Element, Reiter und bearbeitetes Profil als Vergleichstext; auch das Öffnen des Katalogs
// zählt als Wechsel, weil der Knopf zum Abbrechen dann verdeckt ist
function targetKey(s) {
  return `${s.selected}|${s.keyPart}|${s.encPart}|${s.editId}|${s.catalogOpen}`;
}

// Nach jeder Zustandsänderung aufgerufen: Wechselt während des Countdowns die Auswahl (andere Taste,
// anderer Reiter, anderes Profil), wird der Test abgebrochen – der Knopf gehört dann zu einer anderen
// Aktion. Ebenso, wenn sich das Pad trennt, außer bei PC-Aktionen.
function watchTestTarget(s) {
  if (s.test?.stage !== "count") return;
  const padMissing = !s.connected && !isPcAction(testAction.type);
  if (padMissing || targetKey(s) !== testTarget) onTest(null);
}

// ---------------------------------------------------------------------------
// Drag & Drop: Datei aus dem Explorer auf eine Taste → App bzw. Website auf „Kurz“.
// Danach ist die Taste mit Reiter „Kurz“ gewählt, damit man das Ergebnis gleich im Editor sieht.
// Bei mehreren Dateien zählt die erste.
async function onFileDrop(paths, x, y) {
  markDropKey(null);
  const key = editedProfile(getState()) ? keyAt(x, y) : null;
  if (key === null || paths.length === 0) return;
  const profileId = getState().editId;
  const { action, name } = await tauri.dropAction(paths[0]);
  if (getState().editId !== profileId) return;   // Profil inzwischen gewechselt
  onTest(null);                                  // laufenden Test und alten Fehlertext beenden
  select(key);
  setKeyPart("short");
  const error = pcActionError(action);           // z. B. Pfad über 255 Zeichen
  if (error) { setTest(null, error); return; }   // Text erscheint im Editor
  setDroppedAction(key, action, name);
}

// ---------------------------------------------------------------------------
// Icons der Apps auf dem Pad-Bild. Nach jeder Zustandsänderung aufgerufen: holt die Icons der
// Aktionen „kurz“ im bearbeiteten Profil. Jeder Pfad wird pro Sitzung nur einmal abgefragt.
const iconPaths = new Set();         // schon abgefragte Pfade

function watchIcons(s) {
  const profile = editedProfile(s);
  if (!profile) return;
  for (let k = 1; k <= 11; k++) {
    const action = keyAction(profile, k, "short");
    if (action.type !== "app" || iconPaths.has(action.path)) continue;
    iconPaths.add(action.path);
    loadIcon(action.path);
  }
}

// Bildpunkte aus lib.rs über ein Canvas in ein Bild (PNG als data:-URL) umwandeln
async function loadIcon(path) {
  const icon = await tauri.fileIcon(path);
  if (!icon) return;                 // Pfad gibt es hier nicht oder kein Icon
  const canvas = document.createElement("canvas");
  canvas.width = icon.width;
  canvas.height = icon.height;
  const image = new ImageData(new Uint8ClampedArray(icon.rgba), icon.width, icon.height);
  canvas.getContext("2d").putImageData(image, 0, 0);
  setIcon(path, canvas.toDataURL());
}

// ---------------------------------------------------------------------------
// Menü im Infobereich: Status wie in der Kopfleiste und das am Pad aktive Profil. Nach jeder
// Zustandsänderung aufgerufen, schickt aber nur, wenn sich einer der beiden Texte geändert hat.
let trayShown = "";                  // zuletzt geschickte Texte

function watchTray(s) {
  const pad = s.connected ? s.padData : null;
  const profile = pad?.profiles[pad.settings.active]?.name ?? "–";
  const key = `${s.statusText}|${profile}`;
  if (key === trayShown) return;
  trayShown = key;
  tauri.trayUpdate(s.statusText, profile);
}

// Fenster geschlossen: beim allerersten Mal darauf hinweisen, dass Studio weiterläuft.
// Ging der Hinweis nicht, bleibt der Merker aus und er kommt beim nächsten Schließen.
async function onWindowHidden() {
  if (getState().studio.tray_hint_shown) return;
  try {
    await tauri.trayHint();
    changeStudioSettings({ tray_hint_shown: true });
  } catch {
    // Grund steht schon im Terminal (notify() in lib.rs)
  }
}

// ---------------------------------------------------------------------------
// Meldungen des Pads → Live-Anzeige

const LIVE_MIN_MS = 150;             // so lange leuchtet ein Element mindestens (kurzer Tipp, eine Raste)
const pressedAt = {};                // Element → Zeitpunkt des Aufleuchtens
const offTimers = {};                // Element → Zeitgeber fürs Ausschalten

function liveOn(target) {
  clearTimeout(offTimers[target]);
  pressedAt[target] = performance.now();   // performance.now(): Millisekunden seit Seitenstart
  setLive(target, true);
}

// Ausschalten, aber erst nach LIVE_MIN_MS seit dem Aufleuchten
function liveOff(target) {
  const rest = LIVE_MIN_MS - (performance.now() - (pressedAt[target] ?? 0));
  clearTimeout(offTimers[target]);
  offTimers[target] = setTimeout(() => setLive(target, false), Math.max(0, rest));
}

// Alle Zeitgeber anhalten und die Live-Anzeige löschen
function liveReset() {
  Object.values(offTimers).forEach(clearTimeout);
  clearLive();
}

// ev = { event: "down"|"up", key } | { event: "turn", dir } | { event: "profile", active }
// Zugleich Einträge im Ereignisprotokoll der Diagnose.
function handlePadEvent(ev) {
  const t = clockTime();
  const name = ev.key === "enc" ? "EC11" : `T${ev.key}`;   // key: 1–11 oder "enc"
  switch (ev.event) {
    case "down":
      liveOn(String(ev.key));
      addDiagEvent(`${t}  ${name} gedrückt`, ev.key === "enc" ? { encPressed: true } : {});
      break;
    case "up":
      liveOff(String(ev.key));
      addDiagEvent(`${t}  ${name} losgelassen`, ev.key === "enc" ? { encPressed: false } : {});
      break;
    case "turn":
      liveOn("enc"); liveOff("enc");                   // Knopf blinkt kurz auf
      addDiagEvent(`${t}  EC11 ${ev.dir === "right" ? "rechts" : "links"}`, { encDelta: ev.dir === "right" ? 1 : -1 });
      break;
    case "profile": {
      setActiveProfile(ev.active);
      const profileName = getState().padData?.profiles[ev.active]?.name ?? ev.active;
      addDiagEvent(`${t}  Profil „${profileName}“ aktiv`);
      break;
    }
    case "pin":                                        // Lernmodus: Assistent, Schritt „Tasten lernen“
      learnPin(ev.pin, ev.down);
      break;
    case "pc":                                         // PC-Aktion: führt lib.rs schon aus
      addDiagEvent(`${t}  PC-Aktion: ${actionLabel(ev.action)}`);
      break;
  }
}

// Uhrzeit mit Millisekunden, z. B. "16:21:07.412"
function clockTime() {
  const d = new Date();
  const two = (n) => String(n).padStart(2, "0");
  return `${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}.${String(d.getMilliseconds()).padStart(3, "0")}`;
}

// ---------------------------------------------------------------------------
// Daten: Backup erstellen, Wiederherstellen, Alles zurücksetzen (Einstellungen › Daten).
// Wiederherstellen und Zurücksetzen laufen über stepHistory(): Zeit für langes Drücken und
// Statusleiste gehen dann sofort aufs Pad (wie beim Ändern), die Profile per „Übertragen“ bzw. automatisch.

// Vorschlag für den Dateinamen, z. B. „Signet-Backup 2026-12-21.json“
function backupFileName() {
  const d = new Date();
  const two = (n) => String(n).padStart(2, "0");
  return `Signet-Backup ${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}.json`;
}

// Zeitpunkt eines Backups lesbar, z. B. „21.12.2026, 16:30“
function backupDate(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "unbekanntem Datum";
  return d.toLocaleString("de-DE", { dateStyle: "medium", timeStyle: "short" });
}

// „1 Profil“ / „3 Profilen“ (Dativ für „mit …“)
function profileCount(n) {
  return n === 1 ? "1 Profil" : `${n} Profilen`;
}

// „Backup erstellen …“: Dialog „Speichern unter“, dann schreiben.
async function createBackup() {
  const s = getState();
  if (!s.draft) return;
  setDataAsk(null);
  try {
    const path = await tauri.backupSave(backupFileName(), makeBackup(s));
    setDataInfo(path ? `Backup gespeichert: ${path}` : "");
  } catch (err) {
    setDataInfo(`Backup fehlgeschlagen: ${err.message}`, true);
  }
}

// „Wiederherstellen …“: Datei wählen und prüfen; bei Erfolg Rückfrage mit Datum und Anzahl der Profile.
async function chooseRestore() {
  setDataAsk(null);
  setDataInfo("");
  let backup;
  try {
    backup = await tauri.backupOpen();
  } catch (err) {
    setDataInfo(`Wiederherstellen fehlgeschlagen: ${err.message}`, true);
    return;
  }
  if (!backup) return;                          // Dialog abgebrochen
  const error = backupError(backup);
  if (error) { setDataInfo(error, true); return; }
  setDataAsk("restore", backup);
  setDataInfo(`Backup vom ${backupDate(backup.created)} mit ${profileCount(backup.settings.order.length)}` +
    " – ersetzt alle Profile und die Studio-Einstellungen. Noch einmal klicken zum Übernehmen.");
}

// Zweiter Klick auf „Wiederherstellen“: Studio-Kopie ersetzen, dann die Studio-Einstellungen
// (automatisches Übertragen zuletzt, damit es den neuen Stand gleich überträgt).
async function confirmRestore() {
  const backup = getState().restoreCandidate;
  if (!backup) return;
  await stepHistory(() => restoreBackup(backup));
  changeStudioSettings({
    keyboard_layout: backup.studio?.keyboard_layout ?? null,
    update_check: backup.studio?.update_check ?? true,       // fehlt in älteren Backups
  });
  changeAutoTransfer(!!backup.studio?.auto_transfer);
  setDataInfo(`Backup vom ${backupDate(backup.created)} wiederhergestellt.`);
}

// Zweiter Klick auf „Alles zurücksetzen“
async function confirmReset() {
  await stepHistory(resetAll);
  setDataInfo("Alles zurückgesetzt – ein Profil „Profile1“, Pad-Einstellungen auf Standard.");
}

// ---------------------------------------------------------------------------
// Diagnose: Debug-Ausgaben, LED-Test, Angaben zur Verbindung

// Debug-Zeilen der Firmware: nur bei eingeschaltetem Schalter ins Fenster
function handlePadDebug(line) {
  if (getState().diag.debugOn) addDebugLine(line);
}

// Debug-Schalter umgelegt: merken (nicht gespeichert) und bei verbundenem Pad sofort schicken.
async function changeDebug(on) {
  setDebugSwitch(on);
  if (!getState().connected) return;
  try {
    await tauri.setDebug(on);
  } catch (err) {
    setDebugSwitch(on, `Nicht übertragen: ${err.message}`);
  }
}

// Beim Verbinden: Debug-Ausgaben nach dem Schalter setzen (Standard aus). Fehler nur anzeigen –
// die Verbindung funktioniert auch ohne.
async function applyDebug() {
  const on = getState().diag.debugOn;
  try {
    await tauri.setDebug(on);
    setDebugSwitch(on);
  } catch (err) {
    setDebugSwitch(on, `Nicht übertragen: ${err.message}`);
  }
}

const LED_TEST_MS = 2100;            // so lange läuft der LED-Test am Pad (8 × 150 ms + 3 × 300 ms)

// Knopf „LED-Test“: Befehl schicken, Knopf für die Dauer des Tests sperren.
async function startLedTest() {
  if (!getState().connected || getState().diag.ledTest) return;
  setLedTest(true);
  try {
    await tauri.ledTest();
    setTimeout(() => setLedTest(false), LED_TEST_MS);
  } catch (err) {
    setLedTest(false);
    addDiagEvent(`${clockTime()}  LED-Test fehlgeschlagen: ${err.message}`);
  }
}

// Angaben zur Verbindung: alle DIAG_POLL_MS neu holen, solange die Diagnose offen ist.
const DIAG_POLL_MS = 500;
let diagTimer = null;

async function loadDiagInfo() {
  try {
    setDiagInfo(await tauri.padDiag());
  } catch {
    setDiagInfo(null);
  }
}

// Nach jeder Zustandsänderung aufgerufen: Abfrage starten bzw. beenden, wenn die Diagnose
// geöffnet bzw. geschlossen wird.
function watchDiagOpen(s) {
  const open = s.overlay === "diag";
  if (open && !diagTimer) {
    loadDiagInfo();
    diagTimer = setInterval(loadDiagInfo, DIAG_POLL_MS);
  } else if (!open && diagTimer) {
    clearInterval(diagTimer);
    diagTimer = null;
  }
}

// ---------------------------------------------------------------------------
// Firmware-Update (Einstellungen › Updates)

// Version der eingebauten Firmware holen, einmal beim Start. Geht das nicht, wird kein Update angeboten.
async function loadFwVersion() {
  try {
    setFwBuiltIn(await tauri.fwVersion());
  } catch {
    setFwBuiltIn(null);
  }
}

// Version dieses Studios holen, einmal beim Start. Geht das nicht, wird keine neue Version gemeldet.
async function loadStudioVersion() {
  try {
    setStudioVersion(await tauri.studioVersion());
  } catch {
    setStudioVersion(null);
  }
}

// Neueste Version bei GitHub abfragen: über den Knopf „Nach Updates suchen“ oder automatisch (auto = true).
// Automatisch bleibt ein Fehler still (z. B. kein Internet), dafür meldet eine Benachrichtigung eine neue Version,
// jede nur einmal. Beim Knopf steht das Ergebnis im Fenster, die Version gilt damit auch als gemeldet.
async function checkStudioUpdate(auto) {
  if (getState().studioUpdate.checking) return;
  studioCheckStart();
  try {
    studioCheckDone(await latestVersion());
  } catch (err) {
    studioUpdateFailed(auto ? "" : `Prüfung fehlgeschlagen: ${err.message}.`);
    return;
  }
  const s = getState();
  const { latest } = s.studioUpdate;
  if (!studioUpdateAvailable(s) || latest === s.studio.update_reported) return;
  try {
    if (auto) await tauri.updateHint(latest);
    changeStudioSettings({ update_reported: latest });
  } catch {
    // Grund steht schon im Terminal (notify() in lib.rs); neuer Versuch bei der nächsten Prüfung
  }
}

// Automatisch suchen (Schalter in Einstellungen › Updates, studio.json update_check): beim Start und 24 h nach
// der letzten gelungenen Prüfung. Ob sie fällig ist, wird stündlich nachgesehen. So klappt es auch, wenn beim
// Start noch kein Internet da war oder der PC zwischendurch geschlafen hat.
const UPDATE_EVERY_MS = 24 * 60 * 60 * 1000;
const UPDATE_LOOK_MS = 60 * 60 * 1000;

function autoCheckStudio() {
  const { studio, studioUpdate } = getState();
  if (!studio.update_check) return;
  if (studioUpdate.checkedAt && Date.now() - studioUpdate.checkedAt < UPDATE_EVERY_MS) return;
  checkStudioUpdate(true);
}

// Schalter umgelegt; beim Einschalten gleich suchen, wenn es fällig ist
function changeUpdateCheck(on) {
  changeStudioSettings({ update_check: on });
  if (on) autoCheckStudio();
}

// Knopf „Herunterladen“: Seite mit dem neuesten Release im Browser öffnen
async function downloadStudio() {
  try {
    await tauri.openUrl(RELEASE_PAGE);
  } catch (err) {
    studioUpdateFailed(`Seite lässt sich nicht öffnen: ${err.message}`);
  }
}

const FW_SILENT_MS = 20000;          // so lange darf das Pad nach dem Update für den Neustart brauchen
let fwTimer = null;

// Knopf „Aktualisieren“: eingebaute Firmware übertragen. Danach startet das Pad neu und verbindet sich von
// selbst wieder; an seiner Version erkennt state.js das Ergebnis (setConnection → fwAfterConnect).
async function updateFirmware() {
  const s = getState();
  if (fwRunning(s.fwUpdate) || !fwUpdateAvailable(s)) return;
  clearTimeout(fwTimer);               // Wartezeit eines früheren Updates
  fwStart();
  try {
    await tauri.fwUpdate();
  } catch (err) {
    fwFailed(err.message);
    return;
  }
  fwSent();
  fwTimer = setTimeout(fwSilent, FW_SILENT_MS);   // tut nichts, wenn sich das Pad bis dahin gemeldet hat
}

// ---------------------------------------------------------------------------
// Einrichtungsassistent

// Beim Start und bei jedem Verbinden: Assistent von selbst öffnen, wenn er gebraucht wird. Läuft Studio nur im
// Infobereich, ist er damit schon da, wenn das Fenster geöffnet wird.
function autoStartSetup() {
  if (setupNeeded(getState())) startSetup();
}

// „Fertig“: merken, dass die Einrichtung auf diesem PC abgeschlossen ist
function finishSetup() {
  changeStudioSettings({ setup_done: true });
  closeSetup(false);
}

// ---------------------------------------------------------------------------
// Assistent, Schritt „Tasten lernen“. Welche Stelle dran ist und was gelernt wurde, steht in state.js.

let learnOn = false;                 // Lernmodus am Pad: zuletzt geschickter Stand

// Nach jeder Zustandsänderung aufgerufen: schaltet den Lernmodus passend zum Schritt ein und aus. Nach einer
// Trennung ist er am Pad aus und wird beim Wiederverbinden neu eingeschaltet; das Gelernte bleibt.
// Während Speichern und Neustart bleibt er an, das Pad beendet ihn dabei selbst.
async function watchLearn(s) {
  if (!s.connected) { learnOn = false; return; }
  const want = !!s.learn && s.learn.stage !== "keep";
  if (want === learnOn) return;
  learnOn = want;
  try {
    await tauri.setLearn(want);
  } catch (err) {
    if (want) learnFailed(`Lernen geht nicht: ${err.message}.`);
  }
}

const PINS_SILENT_MS = 15000;        // so lange darf das Pad nach dem Speichern für den Neustart brauchen
let pinsTimer = null;

// „Weiter“ nach der letzten Stelle: Zuordnung als Ganzes speichern. Das Pad startet neu; meldet es sich zurück,
// geht der Assistent von selbst weiter (state.js, learnAfterConnect).
async function savePins() {
  clearTimeout(pinsTimer);
  const pins = learnedPins(getState());
  learnSaving();
  try {
    await tauri.putPins(pins);
  } catch (err) {
    learnFailed(`Nicht gespeichert: ${err.message}.`);
    return;
  }
  learnSaved();
  pinsTimer = setTimeout(learnSilent, PINS_SILENT_MS);
}

// ---------------------------------------------------------------------------

// Verbindungsstatus übernehmen. Bei Verbindung Einstellungen und Profile laden und abgleichen;
// bei Trennung einen offenen Abgleich beenden (beim nächsten Verbinden wird neu verglichen).
// status = { connected, info, message } aus lib.rs
async function showStatus(status) {
  setConnection(status.connected, status.message, status.info);
  if (!status.connected) {
    liveReset();
    resetDiagLive();
    if (getState().syncOpen) endSync();
    return;
  }
  autoStartSetup();                  // vor dem Abgleich: Sein Dialog wartet dann auf den Assistenten
  await applyDebug();                // zuerst: dann kommen beim Laden keine Debug-Zeilen mehr
  if (await loadPad()) await checkSync();
}

window.addEventListener("DOMContentLoaded", async () => {
  initHeader({ onTransfer: transfer, onUndo: () => stepHistory(undo), onRedo: () => stepHistory(redo) });
  initProfiles();
  initPad({ onSelect: onPadSelect });
  initBinding({ onTest });
  initCatalog({ onApply: applyCatalogAction });
  initOverlay();
  initSettings({
    onLongMs: changeLongMs,
    onAutoTransfer: changeAutoTransfer,
    onKeyboardLayout: (id) => changeStudioSettings({ keyboard_layout: id }),
    onBackup: createBackup,
    onRestore: chooseRestore,
    onRestoreConfirm: confirmRestore,
    onResetConfirm: confirmReset,
    onAutostart: changeAutostart,
    onQuit: tauri.quit,
    onFwUpdate: updateFirmware,
    onStudioCheck: () => checkStudioUpdate(false),
    onStudioDownload: downloadStudio,
    onUpdateCheck: changeUpdateCheck,
  });
  initLeds({ onCommit: commitLed });
  initSync({ onApply: applySync });
  initDiag({ onDebug: changeDebug, onLedTest: startLedTest });
  initSetup({ onSavePins: savePins, onDone: finishSetup });

  // Bei jeder Zustandsänderung neu zeichnen und bei Bedarf speichern, einmal sofort für den Startzustand
  subscribe(render);
  subscribe(saveIfChanged);
  subscribe(watchAutoTransfer);
  subscribe(watchSettingsOpen);
  subscribe(watchTestTarget);
  subscribe(watchIcons);
  subscribe(watchTray);
  subscribe(watchDiagOpen);
  subscribe(watchLearn);
  render(getState());

  // Gespeicherte Dateien zuerst laden, damit sie beim Verbinden schon da sind (PC-Stand hat Vorrang)
  await loadStudioSettings();
  await loadKeyboardLayouts();       // vor den Profilen: Texte werden gleich im richtigen Layout angezeigt
  await loadSavedFiles();
  await loadFwVersion();
  await loadStudioVersion();
  autoStartSetup();                  // erst jetzt: studio.json sagt, ob er schon abgeschlossen wurde
  autoCheckStudio();                 // ohne await: Der Start wartet nicht auf GitHub
  setInterval(autoCheckStudio, UPDATE_LOOK_MS);

  // Auf Statusänderungen aus dem Hintergrund-Thread hören …
  await tauri.onPadStatus(showStatus);
  // … auf Meldungen des Pads hören (Live-Anzeige, aktives Profil) …
  await tauri.onPadEvent(handlePadEvent);
  // … auf Debug-Zeilen der Firmware hören (Diagnose) …
  await tauri.onPadDebug(handlePadDebug);
  // … auf den Fortschritt eines Firmware-Updates hören …
  await tauri.onFwProgress(fwProgress);
  // … auf das Schließen des Fensters hören (Hinweis beim ersten Mal) …
  await tauri.onWindowHidden(onWindowHidden);
  // … auf Dateien hören, die aus dem Explorer auf eine Taste gezogen werden …
  await tauri.onFileDrag({
    onOver: (x, y) => markDropKey(editedProfile(getState()) ? keyAt(x, y) : null),
    onLeave: () => markDropKey(null),
    onDrop: onFileDrop,
  });
  // … und einmal den aktuellen Stand abfragen, falls das erste Ereignis schon vorbei ist
  showStatus(await tauri.padStatus());
});
