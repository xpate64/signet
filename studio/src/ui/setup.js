// Signet Studio – Einrichtungsassistent
// Eigene Ansicht über dem ganzen Fenster. Schritte (SETUP_STEPS in state.js):
//   Pad verbinden → Tasten lernen → Grundeinstellungen → Fertig
// Oben die Schrittanzeige, unten Zurück / Weiter, „Später einrichten“ schließt ihn bis zum nächsten Start.
// Er startet von selbst, wenn er gebraucht wird (setupNeeded in state.js), sonst über Einstellungen › Studio.
// Solange er offen ist, ist der Rest des Fensters gesperrt (inert).
// Tasten lernen: Das Pad meldet im Lernmodus, welcher Pin schaltet (main.js); state.js ordnet ihn der Stelle zu,
// die gerade dran ist. Hier wird nur gefragt und gezeigt.
import {
  closeSetup, getState, keyboardLayoutId, LEARN_COUNT, learnAgain, learnBack, learnSkip, setupGo, setupReady, SETUP_STEPS,
} from "../state.js";
import { LAYOUTS } from "../keymap.js";
import { drawCase, placeOnPad } from "./pad.js";

const $ = (sel) => document.querySelector(sel);

// Überschrift und Text je Schritt
const TEXTS = {
  connect: ["Verbinde dein Signet per USB", "Studio erkennt das Pad von selbst."],
  learn: ["", "Studio merkt sich, welcher Anschluss zu welcher Stelle gehört."],   // Überschrift: renderLearn
  basics: ["Grundeinstellungen", "Beides lässt sich später unter Einstellungen › Studio ändern."],
  done: ["Dein Signet ist eingerichtet", "Klick im Hauptfenster auf eine Taste, um sie zu belegen."],
};

// Aufforderung je Stelle beim Lernen, Reihenfolge wie in state.js (EC11 rechts, links, drücken, T1–T11)
const PROMPTS = [
  "Dreh den Drehregler eine Raste nach rechts", "Dreh den Drehregler eine Raste nach links", "Drück den Drehregler",
  "Drück die Taste oben in der Mitte", "Drück die Taste oben rechts",
  "Drück die Taste in der zweiten Reihe links", "Drück die Taste in der zweiten Reihe Mitte",
  "Drück die Taste in der zweiten Reihe rechts", "Drück die Taste in der dritten Reihe links",
  "Drück die Taste in der dritten Reihe Mitte", "Drück die Taste in der dritten Reihe rechts",
  "Drück die Taste unten links", "Drück die Taste unten in der Mitte", "Drück die Taste unten rechts",
];

let shown = null;             // zuletzt gezeichneter Schritt, für den Wechsel der Inhalte

// Einmal beim Start: Knöpfe verbinden, Schrittanzeige und Pad-Bild bauen.
// onSavePins() speichert die gelernte Zuordnung auf dem Pad, onDone() schließt die Einrichtung ab (main.js).
export function initSetup({ onSavePins, onDone }) {
  $("#setup-later").addEventListener("click", () => closeSetup(true));
  $("#setup-back").addEventListener("click", () => setupGo(-1));
  $("#setup-next").addEventListener("click", () => {
    const s = getState();
    if (!setupReady(s)) return;
    if (s.setup === "done") onDone();
    else if (s.learn?.stage === "run") onSavePins();   // danach geht es von selbst weiter
    else setupGo(1);
  });
  $("#setup-steps").replaceChildren(...SETUP_STEPS.map(([, name]) => {
    const li = document.createElement("li");
    const mark = document.createElement("span");
    mark.className = "setup-mark";
    li.append(mark, name);
    return li;
  }));

  $("#learn-again").addEventListener("click", learnAgain);
  $("#learn-back").addEventListener("click", learnBack);
  $("#learn-skip").addEventListener("click", learnSkip);
  drawCase($("#learn-pad"));
  for (let i = 0; i <= 11; i++) {            // 0 = EC11, 1–11 = T1–T11
    const spot = document.createElement("div");
    placeOnPad(spot, i);
    $("#learn-pad").append(spot);
  }
}

// Nach jeder Zustandsänderung aufgerufen.
export function renderSetup(s) {
  if (s.setup !== shown) showStep(s.setup);
  if (!s.setup) return;
  $("#setup-next").disabled = !setupReady(s);
  if (s.setup === "connect") renderConnect(s);
  const learning = s.setup === "learn" && s.learn.stage === "run";
  $("#learn-back").hidden = $("#learn-skip").hidden = !learning;
  if (s.setup === "learn") renderLearn(s);
  if (s.setup === "done") renderDone(s);
}

// Schritt gewechselt, geöffnet oder geschlossen: Texte, Schrittanzeige und Abschnitt umschalten.
function showStep(step) {
  shown = step;
  $("#setup").hidden = !step;
  // inert: Der Rest des Fensters ist weder anklickbar noch mit Tab erreichbar
  document.querySelectorAll("body > :not(#setup)").forEach((el) => { el.inert = !!step; });
  if (!step) return;

  [$("#setup-title").textContent, $("#setup-text").textContent] = TEXTS[step];
  document.querySelectorAll("#setup [data-setup]").forEach((el) => { el.hidden = el.dataset.setup !== step; });
  const current = SETUP_STEPS.findIndex(([id]) => id === step);
  [...$("#setup-steps").children].forEach((li, i) => {
    li.className = i < current ? "done" : i === current ? "current" : "";
    li.querySelector(".setup-mark").textContent = i < current ? "✓" : String(i + 1);
    if (i === current) li.setAttribute("aria-current", "step");
    else li.removeAttribute("aria-current");
  });
  $("#setup-back").disabled = current === 0;
  $("#setup-next").textContent = step === "done" ? "Fertig" : "Weiter";
  $("#setup-later").hidden = step === "done";
  $("#setup-title").focus();                 // Screenreader lesen den neuen Schritt vor
}

// Pad verbinden: Status wie in der Kopfleiste, darunter die ausführliche Meldung aus lib.rs
function renderConnect(s) {
  $("#setup-light").className = `status ${s.statusOk ? "connected" : "disconnected"}`;
  $("#setup-status-text").textContent = s.statusText;
  $("#setup-detail").textContent = s.statusDetail;
}

// Tasten lernen: Aufforderung, Pad-Bild mit Stand je Stelle, Fortschritt und Hinweis
function renderLearn(s) {
  const { stage, values, info, error } = s.learn;
  const spot = values.length;                // Stelle, die gerade dran ist
  const complete = spot === LEARN_COUNT;
  const busy = stage === "save" || stage === "restart";

  let title = PROMPTS[spot];
  if (stage === "keep") title = "Das Pad kennt seine Tasten schon";
  else if (busy) title = "Zuordnung wird gespeichert …";
  else if (complete) title = "Alle Stellen sind durch";
  // Nur bei Änderung setzen, sonst liest ein Screenreader den Text bei jedem Neuzeichnen vor
  if ($("#setup-title").textContent !== title) $("#setup-title").textContent = title;
  $("#setup-text").textContent = stage === "keep"
    ? "Mit „Weiter“ bleibt die Zuordnung, wie sie ist."
    : complete && !busy ? "Mit „Weiter“ wird die Zuordnung auf dem Pad gespeichert." : TEXTS.learn[1];

  $("#learn-again").hidden = stage !== "keep";
  $("#learn-view").hidden = stage === "keep";
  $("#setup-back").disabled = busy;
  $("#learn-back").disabled = spot === 0;
  $("#learn-skip").disabled = complete;

  // Stand je Platz auf dem Pad-Bild. Der EC11 (Platz 0) hat drei Stellen: rechts (0), links (1), drücken (2).
  [...document.querySelectorAll("#learn-pad > :not(.pad-case, .pad-plate)")].forEach((el, i) => {
    const spots = i === 0 ? [0, 1, 2] : [i + 2];
    let look = "open";
    if (!busy && spots.includes(spot)) look = "target";
    else if (spots.every((n) => n < spot)) look = spots.some((n) => values[n] === null) ? "skipped" : "learned";
    el.className = `learn-spot ${look}${i === 0 ? " round" : ""}`;
    el.textContent = { open: "", target: "?", learned: "✓", skipped: "–" }[look];
  });

  const skipped = values.filter((v) => v === null).length;
  $("#learn-count").textContent = `${spot - skipped} von ${LEARN_COUNT} gelernt${skipped ? `, ${skipped} übersprungen` : ""}`;
  $("#learn-bar").style.width = `${(100 * spot) / LEARN_COUNT}%`;

  // Hinweis: Fehler zuerst, sonst was gerade fehlt
  let line = info;
  if (!line && stage === "restart") line = "Das Pad startet neu.";
  else if (!line && stage === "run" && !s.connected) line = "Pad getrennt. Steck es wieder an, dann geht es hier weiter.";
  else if (!line && stage === "run" && complete && skipped === LEARN_COUNT) line = "Ohne eine gelernte Stelle gibt es nichts zu speichern.";
  $("#learn-info").textContent = line;
  $("#learn-info").classList.toggle("error", error);
}

// Fertig: Zusammenfassung
function renderDone(s) {
  $("#done-pad").textContent = s.padInfo ? `Firmware ${s.padInfo.fw}, Tasten zugeordnet` : "zurzeit nicht verbunden";
  const layout = keyboardLayoutId(s);
  $("#done-layout").textContent = s.keyboardLayouts.find((l) => l.id === layout)?.name ?? LAYOUTS[layout];
  $("#done-autostart").textContent = s.autostart ? "an" : "aus";
}
