// Signet Studio – Profilliste (linke Spalte)
// Pro Profil: Nummer (Reihenfolge beim Profilwechsel am Pad), Name, blauer Punkt beim am Pad aktiven
// Profil. Ein Klick wählt das Profil nur zum Bearbeiten (am Pad wird nicht umgeschaltet).
// Menü ⋯: Umbenennen (Eingabefeld in der Zeile: Enter übernimmt, Esc bricht ab), Duplizieren,
// Löschen (mit Rückfrage im Menü), Zurücksetzen. Darunter „+ Neues Profil“.
// Griff ⠿: Ziehen verschiebt das Profil (Linie zeigt, wo es landet; Esc bricht ab), mit Fokus auf
// dem Griff verschieben ↑/↓ um eine Stelle. Gezogen wird mit Pointer-Ereignissen, weil Tauri unter
// Windows das eingebaute Ziehen und Ablegen des Browsers abfängt (für Dateien aus dem Explorer).
// Alle Änderungen gehen in die Studio-Kopie (state.js); aufs Pad mit „Übertragen“.
import {
  addProfile, askDeleteProfile, deleteProfile, duplicateProfile, getState, moveProfile, openProfileMenu,
  PROFILE_MAX, profileNameError, renameProfile, resetProfile, selectProfile, startRename,
} from "../state.js";

const $ = (sel) => document.querySelector(sel);

let shownKey = null;          // Reihenfolge der zuletzt gebauten Zeilen; neu bauen nur bei Änderung
let shownRename = null;       // Profil, dessen Eingabefeld zuletzt vorbereitet wurde
let drag = null;              // laufendes Ziehen: { id, pointerId, insert } oder null
let focusGrip = null;         // nach dem Verschieben per Tastatur: Griff dieses Profils wieder fokussieren

// Kleines Hilfsmittel: Element mit Klasse (und Text) erzeugen
function make(tag, className, text) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text !== undefined) el.textContent = text;
  return el;
}

// Knopf erzeugen; data-act sagt dem Klick-Handler, was zu tun ist
function button(className, text, act) {
  const btn = make("button", className, text);
  btn.type = "button";
  if (act) btn.dataset.act = act;
  return btn;
}

// ---------------------------------------------------------------------------

// Einmal beim Start: Knöpfe und Tastatur verbinden.
export function initProfiles() {
  $("#profile-add").addEventListener("click", addProfile);

  // Ein Klick-Handler für alle Zeilen: data-act am Knopf, data-id an der Zeile
  $("#profile-list").addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-act]");
    if (!btn) return;
    const id = btn.closest("[data-id]").dataset.id;
    const s = getState();
    switch (btn.dataset.act) {
      case "pick": selectProfile(id); break;
      case "menu": openProfileMenu(s.profileMenu === id ? null : id); break;
      case "rename": startRename(id); break;
      case "duplicate": duplicateProfile(id); break;
      case "reset": resetProfile(id); break;
      case "delete":
        if (s.profileDeleteAsk) deleteProfile(id);   // zweiter Klick: wirklich löschen
        else askDeleteProfile();                     // erster Klick: Rückfrage
        break;
    }
  });

  // Umbenennen: Enter übernimmt (wenn der Name passt), Esc bricht ab
  $("#profile-list").addEventListener("keydown", (e) => {
    const input = e.target.closest(".profile-rename");
    if (!input) return;
    const id = input.closest("[data-id]").dataset.id;
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();      // Esc nicht zusätzlich an Overlay/Dialog weitergeben
      startRename(null);
    } else if (e.key === "Enter") {
      e.preventDefault();
      const name = input.value.trim();
      const error = profileNameError(id, name);
      input.closest("[data-id]").querySelector(".profile-error").textContent = error;
      if (!error) renameProfile(id, name);
    }
  });
  // Eingabefeld verlassen = abbrechen (übernommen wird nur mit Enter)
  $("#profile-list").addEventListener("focusout", (e) => {
    if (e.target.closest(".profile-rename") && getState().profileRename) startRename(null);
  });

  // Griff: ↑/↓ verschiebt um eine Stelle
  $("#profile-list").addEventListener("keydown", (e) => {
    if (!e.target.closest(".profile-grip") || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
    e.preventDefault();
    const id = e.target.closest("[data-id]").dataset.id;
    const from = getState().draft.settings.order.indexOf(id);
    focusGrip = id;
    moveProfile(id, from + (e.key === "ArrowUp" ? -1 : 1));
  });

  // Griff: Ziehen mit der Maus. setPointerCapture leitet alle weiteren Bewegungen an den Griff,
  // auch wenn der Zeiger die Zeile verlässt.
  $("#profile-list").addEventListener("pointerdown", (e) => {
    const grip = e.target.closest(".profile-grip");
    if (!grip || e.button !== 0) return;
    e.preventDefault();                       // keine Textauswahl beim Ziehen
    grip.setPointerCapture(e.pointerId);
    const row = grip.closest("[data-id]");
    drag = { id: row.dataset.id, pointerId: e.pointerId, insert: null };
    row.classList.add("dragging");
  });
  $("#profile-list").addEventListener("pointermove", (e) => {
    if (!drag || e.pointerId !== drag.pointerId) return;
    drag.insert = insertIndex(e.clientY);
    showDropLine(drag.insert);
  });
  $("#profile-list").addEventListener("pointerup", (e) => {
    if (!drag || e.pointerId !== drag.pointerId) return;
    const { id, insert } = drag;
    endDrag();
    if (insert === null) return;              // nicht bewegt
    // insert zählt die Lücken in der bisherigen Liste; hinter der eigenen Stelle ist sie eins weiter
    const from = getState().draft.settings.order.indexOf(id);
    moveProfile(id, insert > from ? insert - 1 : insert);
  });
  $("#profile-list").addEventListener("pointercancel", endDrag);

  // Esc: laufendes Ziehen abbrechen, sonst ein offenes Menü schließen
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    if (drag) {
      e.preventDefault();
      endDrag();
    } else if (getState().profileMenu) {
      e.preventDefault();
      openProfileMenu(null);
    }
  });
  document.addEventListener("click", (e) => {
    if (!getState().profileMenu) return;
    if (e.target.closest(".profile-menu, [data-act='menu']")) return;
    openProfileMenu(null);
  });
}

// Lücke, über der der Zeiger steht: 0 = vor dem ersten Profil … Anzahl = nach dem letzten.
// Grenze ist jeweils die Mitte einer Zeile.
function insertIndex(y) {
  const rows = [...document.querySelectorAll("#profile-list .profile-row")];
  const i = rows.findIndex((row) => {
    const r = row.getBoundingClientRect();
    return y < r.top + r.height / 2;
  });
  return i === -1 ? rows.length : i;
}

// Linie an der Lücke zeigen (offsetTop zählt ab der Liste, die position: relative hat)
function showDropLine(insert) {
  const rows = document.querySelectorAll("#profile-list .profile-row");
  const line = $("#profile-list .profile-drop-line");
  const last = rows[rows.length - 1];
  const top = insert < rows.length ? rows[insert].offsetTop - 1 : last.offsetTop + last.offsetHeight + 1;
  line.style.top = `${top - 1}px`;
  line.hidden = false;
}

// Ziehen beenden: Markierung und Linie entfernen
function endDrag() {
  if (!drag) return;
  document.querySelector(`#profile-list [data-id="${drag.id}"]`)?.classList.remove("dragging");
  $("#profile-list .profile-drop-line").hidden = true;
  drag = null;
}

// Baut die Zeilen neu (nur wenn sich die Reihenfolge der Profile geändert hat; sonst setzt
// renderProfiles nur Werte, damit der Fokus beim Klicken erhalten bleibt).
function buildRows(order) {
  const list = $("#profile-list");
  list.replaceChildren();
  for (const id of order) {
    const row = make("div", "profile-row");
    row.dataset.id = id;

    // Griff zum Verschieben (Ziehen oder ↑/↓)
    const grip = button("profile-grip", "⠿", "grip");
    grip.title = "Ziehen zum Verschieben (oder ↑/↓)";

    // Name als Knopf: wählt das Profil zum Bearbeiten
    const pick = button("profile-pick", undefined, "pick");
    const active = make("span", "profile-active");
    active.title = "Am Pad aktiv";
    pick.append(make("span", "profile-nr"), make("span", "profile-name"), active);

    // Eingabefeld zum Umbenennen (statt des Namens, nur während des Umbenennens sichtbar)
    const rename = make("input", "profile-rename");
    rename.maxLength = 8;
    rename.setAttribute("aria-label", "Neuer Profilname");

    const menuBtn = button("profile-menu-btn", "⋯", "menu");
    menuBtn.setAttribute("aria-haspopup", "menu");

    // Menü ⋯
    const menu = make("div", "profile-menu");
    menu.setAttribute("role", "menu");
    menu.append(
      button(null, "Umbenennen", "rename"),
      button(null, "Duplizieren", "duplicate"),
      button("danger", "Löschen", "delete"),
      button(null, "Zurücksetzen", "reset"),
    );
    menu.querySelectorAll("button").forEach((b) => b.setAttribute("role", "menuitem"));

    row.append(grip, pick, rename, menuBtn, menu, make("p", "profile-error error"));
    list.append(row);
  }
  // Linie, die beim Ziehen die neue Stelle zeigt
  const line = make("div", "profile-drop-line");
  line.hidden = true;
  list.append(line);
}

// Nach jeder Zustandsänderung aufgerufen.
export function renderProfiles(s) {
  const draft = s.draft;
  const order = draft ? draft.settings.order : [];
  $("#profile-empty").hidden = !!draft;
  $("#profile-add").hidden = !draft;
  $("#profile-add").disabled = order.length >= PROFILE_MAX;
  $("#profile-add").title = order.length >= PROFILE_MAX ? `Höchstens ${PROFILE_MAX} Profile` : "";

  const key = order.join(",");
  if (key !== shownKey) {
    shownKey = key;
    buildRows(order);
  }
  // Nach ↑/↓ den Griff des verschobenen Profils wieder fokussieren (die Zeilen sind neu gebaut)
  if (focusGrip) {
    $(`#profile-list [data-id="${focusGrip}"] .profile-grip`)?.focus();
    focusGrip = null;
  }

  // Am Pad aktiv: Stand vom Pad, ohne Pad der zuletzt bekannte
  const activeId = s.padData?.settings.active ?? draft?.settings.active;

  order.forEach((id, i) => {
    const row = $(`#profile-list [data-id="${id}"]`);
    const profile = draft.profiles[id];
    const renaming = s.profileRename === id;
    const menuOpen = s.profileMenu === id;

    row.classList.toggle("editing", s.editId === id);
    row.querySelector(".profile-nr").textContent = String(i + 1);
    row.querySelector(".profile-name").textContent = profile.name;
    row.querySelector(".profile-active").hidden = activeId !== id;
    row.querySelector(".profile-pick").setAttribute("aria-current", String(s.editId === id));
    row.querySelector(".profile-grip").setAttribute("aria-label", `${profile.name} verschieben`);

    // Umbenennen: Eingabefeld statt Name; beim Start Namen eintragen, markieren und fokussieren
    row.querySelector(".profile-pick").hidden = renaming;
    const input = row.querySelector(".profile-rename");
    input.hidden = !renaming;
    if (!renaming) row.querySelector(".profile-error").textContent = "";

    // Menü
    const menuBtn = row.querySelector(".profile-menu-btn");
    menuBtn.setAttribute("aria-label", `Menü für ${profile.name}`);
    menuBtn.setAttribute("aria-expanded", String(menuOpen));
    row.querySelector(".profile-menu").hidden = !menuOpen;
    const del = row.querySelector("[data-act='delete']");
    del.textContent = menuOpen && s.profileDeleteAsk ? "Wirklich löschen?" : "Löschen";
    del.disabled = order.length <= 1;
    del.title = order.length <= 1 ? "Das letzte Profil kann nicht gelöscht werden" : "";
    const dup = row.querySelector("[data-act='duplicate']");
    dup.disabled = order.length >= PROFILE_MAX;
    dup.title = order.length >= PROFILE_MAX ? `Höchstens ${PROFILE_MAX} Profile` : "";
  });

  // Eingabefeld beim Start des Umbenennens vorbereiten (nur einmal, damit beim Tippen nichts verloren geht)
  if (s.profileRename !== shownRename) {
    shownRename = s.profileRename;
    if (shownRename && draft?.profiles[shownRename]) {
      const input = $(`#profile-list [data-id="${shownRename}"] .profile-rename`);
      input.value = draft.profiles[shownRename].name;
      input.focus();
      input.select();
    }
  }
}
