// Signet Studio – Tastenkürzel, die in Windows schon eine Funktion haben (Diagnose › Test und Konflikte).
// Quelle: Microsoft-Support, „Tastenkombinationen in Windows“ (Stand Dezember 2026). Neue Einträge einfach ergänzen.
// Enthalten sind nur Kürzel, die unabhängig vom offenen Programm wirken. Es fehlen also Strg+C, F5 usw. und
// solche, die nur in bestimmten Lagen gelten (z. B. Anmeldebildschirm, Eingabeaufforderung, Windows Sandbox).
import { shortcutLabel } from "./keymap.js";

// Kürzel → Funktion. Geschrieben wie von shortcutLabel(): Reihenfolge Win, Strg, Alt, Umschalt, dann die Taste.
// Verglichen wird dieser Text; damit passt die Liste zu jedem Tastaturlayout und zu linken und rechten Modifiern.
const WINDOWS_SHORTCUTS = {
  // Windows allgemein
  "Win+A": "Schnelleinstellungen",
  "Win+C": "Copilot oder Suche",
  "Win+E": "Explorer öffnen",
  "Win+F": "Feedback-Hub",
  "Win+G": "Game Bar",
  "Win+H": "Spracheingabe",
  "Win+I": "Einstellungen öffnen",
  "Win+J": "Recall (nur auf manchen PCs)",
  "Win+K": "Bildschirm drahtlos verbinden",
  "Win+L": "PC sperren",
  "Win+N": "Benachrichtigungen und Kalender",
  "Win+O": "Bildschirmausrichtung sperren",
  "Win+P": "Anzeigemodus wählen",
  "Win+Q": "Suche",
  "Win+R": "Ausführen",
  "Win+S": "Suche",
  "Win+U": "Barrierefreiheit",
  "Win+V": "Zwischenablageverlauf",
  "Win+W": "Widgets",
  "Win+X": "Menü mit Systemwerkzeugen",
  "Win+.": "Emoji-Auswahl",
  "Win+;": "Emoji-Auswahl",
  "Win+Pause": "Systeminfo",
  "Win+Leertaste": "Tastaturlayout wechseln",
  "Win+Umschalt+Leertaste": "Tastaturlayout rückwärts wechseln",
  "Win+Strg+Leertaste": "vorherige Eingabemethode",
  "Win+Umschalt+V": "durch Benachrichtigungen blättern",
  "Win+Strg+F": "PCs im Netzwerk suchen",
  "Win+Strg+Q": "Remotehilfe",
  "Win+Strg+V": "Tonausgabe",
  "Win+Strg+Umschalt+B": "schwarzen Bildschirm aufwecken",
  "Win+Alt+B": "HDR an/aus",
  "Win+Alt+D": "Datum und Uhrzeit ein-/ausblenden",
  "Win+Alt+K": "Mikrofon stumm schalten",
  "Strg+Esc": "Startmenü",
  "Strg+Umschalt+Esc": "Task-Manager",
  "Strg+Alt+Entf": "Sicherheitsbildschirm",

  // Fenster und Desktops
  "Win+D": "Desktop anzeigen",
  "Win+M": "alle Fenster minimieren",
  "Win+Umschalt+M": "minimierte Fenster wiederherstellen",
  "Win+Pos1": "alle anderen Fenster minimieren",
  "Win+Z": "Fensterlayouts",
  "Win+,": "kurz auf den Desktop schauen",
  "Win+←": "Fenster links andocken",
  "Win+→": "Fenster rechts andocken",
  "Win+↑": "Fenster maximieren",
  "Win+↓": "Fenster minimieren",
  "Win+Umschalt+←": "Fenster auf den linken Monitor",
  "Win+Umschalt+→": "Fenster auf den rechten Monitor",
  "Win+Umschalt+↑": "Fenster auf volle Höhe",
  "Win+Umschalt+↓": "Fenster wiederherstellen",
  "Win+Alt+↑": "Fenster oben andocken",
  "Win+Alt+↓": "Fenster unten andocken",
  "Win+Tab": "Taskansicht",
  "Win+Strg+D": "neuer virtueller Desktop",
  "Win+Strg+F4": "virtuellen Desktop schließen",
  "Win+Strg+←": "virtueller Desktop links",
  "Win+Strg+→": "virtueller Desktop rechts",
  "Alt+Tab": "Fenster wechseln",
  "Strg+Alt+Tab": "offene Fenster anzeigen",
  "Alt+Esc": "nächstes Fenster",
  "Alt+F4": "Fenster schließen",
  "Alt+Leertaste": "Fenstermenü",

  // Taskleiste (Win+Ziffer siehe unten)
  "Win+B": "Infobereich auswählen",
  "Win+T": "durch die Taskleiste blättern",

  // Bildschirmfotos
  "Druck": "Bildschirmfoto",
  "Alt+Druck": "Bildschirmfoto des Fensters",
  "Win+Druck": "Bildschirmfoto speichern",
  "Win+Umschalt+S": "Bildausschnitt (Snipping Tool)",
  "Win+Umschalt+R": "Bildschirmbereich aufnehmen",
  "Win+Umschalt+T": "Text aus Bildausschnitt",

  // Bildschirmlupe, Sprachausgabe, Farbfilter. Vergrößern: Taste „+“ (Deutsch) bzw. „=“ (US)
  "Win++": "Bildschirmlupe vergrößern",
  "Win+=": "Bildschirmlupe vergrößern",
  "Win+-": "Bildschirmlupe verkleinern",
  "Win+Esc": "Bildschirmlupe beenden",
  "Win+Strg+Enter": "Sprachausgabe",
  "Win+Strg+C": "Farbfilter an/aus",
};
for (const n of "1234567890") {
  WINDOWS_SHORTCUTS[`Win+${n}`] = `${n === "0" ? 10 : n}. App in der Taskleiste`;
  WINDOWS_SHORTCUTS[`Win+Umschalt+${n}`] = "App in der Taskleiste neu starten";
  WINDOWS_SHORTCUTS[`Win+Strg+${n}`] = "letztes Fenster einer App in der Taskleiste";
  WINDOWS_SHORTCUTS[`Win+Alt+${n}`] = "Sprungliste einer App in der Taskleiste";
  WINDOWS_SHORTCUTS[`Win+Strg+Umschalt+${n}`] = "App in der Taskleiste als Administrator starten";
}

// Funktion eines Tastenkürzels in Windows oder undefined, wenn es dort frei ist.
export function windowsShortcut(mods, code) {
  return WINDOWS_SHORTCUTS[shortcutLabel(mods, code)];
}
