// Signet Studio – Aktions-Katalog: vordefinierte Aktionen, fest in Studio.
// Neue Einträge einfach ergänzen.
// Tastenkürzel stehen hier mit dem Namen der Taste; der HID-Code dazu kommt aus dem gewählten
// Tastaturlayout (z. B. liegt Z auf einer deutschen Tastatur auf einer anderen Position).
import { keyCode, MEDIA, MEDIA_CODES, MOD, SYSTEM_OPS } from "./keymap.js";

const { CTRL, SHIFT, WIN } = MOD;

// Einträge: [Bezeichnung in der Liste, Modifier, Taste, Anzeigename]
// Anzeigename nur, wenn die Bezeichnung länger als 16 Zeichen ist.
const WINDOWS = [
  ["Snipping (Bildausschnitt)", WIN | SHIFT, "S", "Snipping"],
  ["Explorer", WIN, "E"],
  ["Desktop anzeigen", WIN, "D"],
  ["Task-Manager", CTRL | SHIFT, "Esc"],
  ["Einstellungen", WIN, "I"],
  ["Ausführen", WIN, "R"],
  ["Zwischenablageverlauf", WIN, "V", "Zwischenablage"],
  ["Emoji", WIN, "."],
  ["Virtueller Desktop links", WIN | CTRL, "←", "Desktop links"],
  ["Virtueller Desktop rechts", WIN | CTRL, "→", "Desktop rechts"],
];
const EDIT = [
  ["Kopieren", CTRL, "C"],
  ["Ausschneiden", CTRL, "X"],
  ["Einfügen", CTRL, "V"],
  ["Rückgängig", CTRL, "Z"],
  ["Wiederholen", CTRL, "Y"],
  ["Alles markieren", CTRL, "A"],
  ["Speichern", CTRL, "S"],
  ["Suchen", CTRL, "F"],
];
// [Bezeichnung, Pfad]; wt.exe findet Windows selbst, der Ordner hängt vom Benutzer ab
const APPS = [
  ["Rechner", "C:\\Windows\\System32\\calc.exe"],
  ["Editor", "C:\\Windows\\System32\\notepad.exe"],
  ["Terminal", "wt.exe"],
];

const shortcut = ([label, mods, key, name = label]) =>
  ({ label, name, action: { type: "shortcut", mods, code: keyCode(key) } });

// Katalog im gewählten Tastaturlayout: [{ title, items: [{ label, name, action }] }]
export function catalogGroups() {
  return [
    { title: "Windows", items: WINDOWS.map(shortcut) },
    { title: "Bearbeiten", items: EDIT.map(shortcut) },
    { title: "Medien", items: MEDIA_CODES.map((code) =>
      ({ label: MEDIA[code], name: MEDIA[code], action: { type: "media", code } })) },
    { title: "System", items: SYSTEM_OPS.filter(([op]) => op !== "custom").map(([op, label]) =>
      ({ label, name: label, action: { type: "system", op } })) },
    { title: "Apps", items: APPS.map(([label, path]) =>
      ({ label, name: label, action: { type: "app", path, args: "" } })) },
  ];
}
