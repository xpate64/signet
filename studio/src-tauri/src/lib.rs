// Signet Studio – Rust-Kern
//
// Verbindung zum Pad mit Protokoll 4:
//  - Ein Hintergrund-Thread sucht jede Sekunde das Pad, solange keins verbunden ist.
//    Pads mit älterem Protokoll (ab Version 4) verbindet er nur für das Firmware-Update, andere lehnt er ab.
//  - Ist es verbunden, liest er alle 50 ms eingehende Zeilen und sendet jede Sekunde
//    {"cmd":"moin"} (Lebenszeichen, Pad leuchtet blau).
//  - Schlägt das fehl (z. B. Pad abgezogen), gilt die Verbindung als getrennt.
//  - Statusänderungen meldet er der Oberfläche über das Ereignis "pad-status",
//    Meldungen des Pads ({"event":…}) über das Ereignis "pad-event".
//  - Befehle schickt die Oberfläche über "pad_request"; die benannten Funktionen
//    (getSettings, putProfile usw.) stehen in tauri.js.
//  - Dateien im App-Datenordner: "load_file" und "save_file" für profiles.json,
//    synced.json und studio.json.
//  - Tastaturlayouts: "keyboard_layouts" liefert die in Windows installierten Layouts.
//  - Diagnose: Debug-Zeilen der Firmware gehen als Ereignis "pad-debug" an die Oberfläche,
//    "pad_diag" liefert Port, USB-Kennung, Versionen und die Zeit seit dem letzten "moin".
//  - Backup: "backup_save" / "backup_open" öffnen den Windows-Dialog und schreiben bzw. lesen
//    die gewählte Datei. Nur Rust greift auf diese Datei zu, die Oberfläche bekommt keinen freien
//    Dateizugriff.
//  - PC-Aktionen: Die Meldung {"event":"pc","action":{…}} führt Studio selbst aus, in einem
//    eigenen Thread und ohne Umweg über die Oberfläche (geht auch bei geschlossenem Fenster).
//    App und Website über ShellExecuteExW (wie ein Doppelklick im Explorer); Systemkommandos
//    über die Windows-API bzw. shutdown.exe, eigener Befehl über cmd /C ohne Fenster.
//    Schlägt eine Aktion fehl: {"cmd":"error","code":2} ans Pad (LED-Fehleranzeige) und eine
//    Windows-Benachrichtigung mit dem Grund.
//    "pc_test" führt eine PC-Aktion für „Aktion testen“ aus, auch ohne Pad.
//  - Drag & Drop: "drop_action" macht aus einer abgelegten Datei eine App- oder Website-Aktion.
//  - Icons: "file_icon" liefert das Windows-Icon eines Pfads als Bildpunkte.
//  - Nur eine Instanz: Ein zweiter Start holt das vorhandene Fenster nach vorne und beendet
//    sich – sonst stritten zwei Studios um den COM-Port.
//  - Infobereich: Das Fenster zu schließen versteckt es nur, Studio läuft weiter. Beenden geht
//    über das Menü am Symbol oder Einstellungen › Studio ("quit"); Status und Profil im Menü
//    setzt die Oberfläche mit "tray_update".
//    Beim Verstecken geht das Ereignis "window-hidden" an die Oberfläche; beim ersten Mal zeigt sie
//    mit "tray_hint" einen Hinweis.
//  - Mit Windows starten: Eintrag in der Registry, startet Studio mit --hidden nur im
//    Infobereich. "autostart_get" / "autostart_set" für den Schalter in den Einstellungen.
//  - Firmware-Update: Die Firmware ist fest eingebaut (firmware/signet.bin). "fw_version" liefert
//    ihre Version, "fw_update" überträgt sie in den unbenutzten Programmbereich des Pads und meldet dabei
//    den Fortschritt in Prozent als Ereignis "fw-progress".
//  - Neue Studio-Version: Die Oberfläche fragt GitHub selbst ab (release.js) und meldet eine neue Version mit
//    "update_hint" als Windows-Benachrichtigung.
// Protokoll: Kurzfassung in docs/entwicklung.md, Einzelheiten in firmware/signet/signet.ino.

use serde::Serialize;
use serde_json::{json, Value};
use serialport::SerialPort;
use std::fs;
use std::io::{ErrorKind, Read, Write};
use std::path::PathBuf;
use std::sync::Mutex;
use std::thread;
use std::time::{Duration, Instant};
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem}; // Menü am Symbol im Infobereich
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, WindowEvent, Wry};
use tauri_plugin_autostart::ManagerExt; // app.autolaunch(): Mit Windows starten
use tauri_plugin_dialog::DialogExt; // app.dialog(): Dialoge „Speichern unter“ / „Öffnen“

/// USB-Hersteller-ID (VID) von Espressif. Unter dieser ID meldet sich der ESP32-S3 mit TinyUSB.
const ESPRESSIF_VID: u16 = 0x303A;
/// Protokollversion, die Studio erwartet.
const PROTO_VERSION: u64 = 4;
/// Ältestes Protokoll, von dem aus Studio die Firmware aktualisieren kann. "info", "moin", "fw_begin",
/// "fw_data" und "fw_end" bleiben seitdem in allen Versionen unverändert (fester Kern). Nicht erhöhen.
const PROTO_UPDATE_MIN: u64 = 4;
/// So lange wird höchstens auf eine Antwort des Pads gewartet.
/// 2 s, weil das Pad bei put_profile bis zu ca. 12 KB ins Flash schreibt.
const ANSWER_TIMEOUT: Duration = Duration::from_millis(2000);
/// Takt des Hintergrund-Threads: so oft werden Meldungen des Pads abgeholt.
const POLL_INTERVAL: Duration = Duration::from_millis(50);
/// Abstand zwischen zwei "moin".
const MOIN_INTERVAL: Duration = Duration::from_secs(1);
/// Abstand zwischen zwei Suchversuchen, solange kein Pad verbunden ist.
const SEARCH_INTERVAL: Duration = Duration::from_secs(1);

/// Antwort auf "info".
/// #[derive(...)]: Serialize = als JSON an die Oberfläche geben, Clone = kopierbar,
/// Default = leerer Anfangswert, PartialEq = vergleichbar.
#[derive(Serialize, Clone, Default, PartialEq)]
struct PadInfo {
    port: String, // z. B. "COM9"
    usb: String,  // USB-Kennung VID:PID, z. B. "303A:1001"
    fw: String,   // Firmware-Version
    proto: u64,   // Protokollversion
    keys: u64,    // Anzahl Tasten
    outdated: bool, // älteres Protokoll als Studio: nur Firmware-Update möglich
    pins: bool,   // gelernte Tastenzuordnung auf dem Pad gespeichert (/pins.json)?
}

/// Verbindungsstatus, wie ihn die Oberfläche bekommt.
#[derive(Serialize, Clone, PartialEq)]
struct PadStatus {
    connected: bool,
    info: Option<PadInfo>, // bei connected = true; bei false nur für ein Pad mit veralteter Firmware
    message: String,       // Klartext für die Statuszeile
}

/// Fehler, wie ihn die Oberfläche bei pad_request bekommt: {code, message}.
/// code = Fehlercode des Pads (z. B. "invalid_profile"), bei Verbindungsfehlern null.
/// Den deutschen Text zum Code bildet tauri.js.
#[derive(Serialize)]
struct PadError {
    code: Option<String>,
    message: String,
}

/// Erlaubt "?" bei Funktionen, die einen Fehlertext (String) liefern:
/// daraus wird ein PadError ohne Code.
impl From<String> for PadError {
    fn from(message: String) -> Self {
        PadError { code: None, message }
    }
}

/// Eine offene Verbindung zum Pad.
struct Pad {
    port: Box<dyn SerialPort>, // der geöffnete COM-Port
    pending: Vec<u8>,          // empfangene Bytes, die noch keine vollständige Zeile sind
    info: PadInfo,
    last_moin: Option<Instant>, // Zeitpunkt der letzten beantworteten "moin" (Diagnose)
}

/// Gemeinsamer Zustand der App. Mutex = immer nur ein Zugriff gleichzeitig
/// (Hintergrund-Thread und Oberfläche teilen sich die Verbindung).
struct AppState {
    pad: Mutex<Option<Pad>>,  // None = nicht verbunden
    status: Mutex<PadStatus>, // zuletzt gemeldeter Status
}

/// Was eine empfangene Zeile ist.
enum Incoming {
    Answer(Value),   // Antwort auf einen Befehl (enthält "ok")
    Invalid(String), // beginnt mit '{', ist aber kein gültiges JSON
    Ignored,         // Debug-Zeile oder Meldung (Meldungen sind dann schon weitergegeben)
}

// ---------------------------------------------------------------------------

/// Nimmt eine vollständige Zeile (bis '\n') aus dem Empfangspuffer, falls vorhanden.
fn take_line(pad: &mut Pad) -> Option<Vec<u8>> {
    let pos = pad.pending.iter().position(|&b| b == b'\n')?; // "?": keine Zeile → None
    Some(pad.pending.drain(..=pos).collect())
}

/// Wertet eine Zeile aus. Meldungen ({"event":…}) gehen sofort als Ereignis "pad-event"
/// an die Oberfläche, Debug-Zeilen der Firmware (ohne '{' am Anfang) als "pad-debug".
fn classify(app: &AppHandle, raw: &[u8]) -> Incoming {
    let text = String::from_utf8_lossy(raw);
    let text = text.trim();
    if !text.starts_with('{') {
        if !text.is_empty() {
            let _ = app.emit("pad-debug", text.to_string()); // Debug-Zeile an die Diagnose
        }
        return Incoming::Ignored;
    }
    let v: Value = match serde_json::from_str(text) {
        Ok(v) => v,
        Err(e) => return Incoming::Invalid(e.to_string()),
    };
    if v.get("event").is_some() {
        // PC-Aktion: gleich hier ausführen, nicht erst in der Oberfläche
        if v["event"] == "pc" {
            run_pc_action(app.clone(), v["action"].clone());
        }
        let _ = app.emit("pad-event", v); // Meldung an die Oberfläche
        return Incoming::Ignored;
    }
    if v.get("ok").is_some() {
        Incoming::Answer(v)
    } else {
        Incoming::Ignored // weder Antwort noch Meldung
    }
}

/// Holt alle schon angekommenen Bytes ab, ohne zu warten, und wertet vollständige Zeilen aus:
/// Meldungen weitergeben, alles andere verwerfen (hier ist keine Antwort erwartet –
/// z. B. eine verspätete Antwort nach einer Zeitüberschreitung).
fn poll(app: &AppHandle, pad: &mut Pad) -> Result<(), String> {
    // bytes_to_read: Anzahl Bytes, die schon im Eingang liegen (0 = nichts da, nicht warten)
    let available = pad
        .port
        .bytes_to_read()
        .map_err(|e| format!("Lesen fehlgeschlagen ({e})"))?;
    if available > 0 {
        let mut buf = [0u8; 4096]; // Rest kommt beim nächsten Durchlauf
        match pad.port.read(&mut buf) {
            Ok(n) => pad.pending.extend_from_slice(&buf[..n]),
            Err(e) if e.kind() == ErrorKind::TimedOut => {}
            Err(e) => return Err(format!("Lesen fehlgeschlagen ({e})")),
        }
    }
    while let Some(raw) = take_line(pad) {
        let _ = classify(app, &raw);
    }
    Ok(())
}

/// Sendet einen Befehl als JSON-Zeile und wartet auf die Antwort (höchstens ANSWER_TIMEOUT).
/// Meldungen, die vorher oder währenddessen eintreffen, gehen an die Oberfläche.
/// Antwortet das Pad mit {"ok":false,"error":"…"}, kommt der Fehlercode als PadError.code zurück.
fn request(app: &AppHandle, pad: &mut Pad, cmd: &Value) -> Result<Value, PadError> {
    request_within(app, pad, cmd, ANSWER_TIMEOUT)
}

/// Wie request(), aber mit eigener Zeitgrenze (Firmware-Update: Flash löschen dauert länger).
fn request_within(app: &AppHandle, pad: &mut Pad, cmd: &Value, timeout: Duration) -> Result<Value, PadError> {
    // Was schon im Puffer liegt, vorher auswerten, damit keine alte Antwort als neue gilt.
    // (Den Eingang einfach zu leeren ginge nicht: Dabei gingen Meldungen verloren.)
    poll(app, pad)?;

    let mut line = cmd.to_string();
    line.push('\n');
    pad.port
        .write_all(line.as_bytes())
        .map_err(|e| format!("Senden fehlgeschlagen ({e})"))?;

    let deadline = Instant::now() + timeout;
    loop {
        // Alle vollständigen Zeilen im Puffer prüfen
        while let Some(raw) = take_line(pad) {
            match classify(app, &raw) {
                Incoming::Answer(v) => {
                    if v["ok"] == true {
                        return Ok(v);
                    }
                    let code = v["error"].as_str().unwrap_or("?").to_string();
                    return Err(PadError {
                        message: format!("Pad meldet Fehler {code}"),
                        code: Some(code),
                    });
                }
                Incoming::Invalid(e) => return Err(format!("ungültige Antwort ({e})").into()),
                Incoming::Ignored => {}
            }
        }

        if Instant::now() > deadline {
            return Err("keine Antwort".to_string().into());
        }

        // Weitere Bytes lesen. Der Port hat einen kurzen Timeout, damit wir regelmäßig die Frist prüfen.
        let mut buf = [0u8; 4096];
        match pad.port.read(&mut buf) {
            Ok(n) => pad.pending.extend_from_slice(&buf[..n]),
            Err(e) if e.kind() == ErrorKind::TimedOut => {} // nichts angekommen, weiter warten
            Err(e) => return Err(format!("Lesen fehlgeschlagen ({e})").into()),
        }
    }
}

/// Öffnet einen Port und prüft mit "info", ob dort ein Signet mit der passenden Protokollversion antwortet.
/// Ein älteres Protokoll ab PROTO_UPDATE_MIN geht auch, das Pad ist dann als "outdated" markiert.
/// usb: USB-Kennung VID:PID, nur für die Diagnose.
fn open_pad(app: &AppHandle, port_name: &str, usb: String) -> Result<Pad, String> {
    let mut port = serialport::new(port_name, 115_200) // Baudrate bei USB-CDC ohne Bedeutung
        .timeout(Duration::from_millis(100))
        .open()
        .map_err(|e| format!("{port_name}: lässt sich nicht öffnen ({e})"))?;

    // RTS aus, DTR an: DTR heißt "Gegenstelle bereit". RTS bleibt aus, damit keine
    // Signalfolge entsteht, die den ESP32 in den Flash-Modus versetzt.
    port.write_request_to_send(false)
        .map_err(|e| format!("{port_name}: RTS ({e})"))?;
    port.write_data_terminal_ready(true)
        .map_err(|e| format!("{port_name}: DTR ({e})"))?;

    let mut pad = Pad { port, pending: Vec::new(), info: PadInfo::default(), last_moin: None };
    let v = request(app, &mut pad, &json!({"cmd": "info"}))
        .map_err(|e| format!("{port_name}: {}", e.message))?;
    let proto = v["proto"].as_u64().unwrap_or(0);
    pad.info = PadInfo {
        port: port_name.to_string(),
        usb,
        fw: v["fw"].as_str().unwrap_or("?").to_string(),
        proto,
        keys: v["keys"].as_u64().unwrap_or(0),
        outdated: proto < PROTO_VERSION,
        pins: v["pins"].as_bool().unwrap_or(false),
    };

    // Neuer als Studio oder zu alt für ein Update aus Studio: nicht verbinden
    if proto > PROTO_VERSION || proto < PROTO_UPDATE_MIN {
        let todo = if proto > PROTO_VERSION {
            "Studio aktualisieren"
        } else {
            "Firmware über die Arduino IDE aktualisieren"
        };
        return Err(format!(
            "Signet an {port_name} hat Protokoll {proto}, Studio braucht {PROTO_VERSION} – {todo}"
        ));
    }
    Ok(pad)
}

/// Sucht das Pad an allen USB-Ports mit Espressif-VID.
fn connect(app: &AppHandle) -> Result<Pad, String> {
    let ports = serialport::available_ports()
        .map_err(|e| format!("Ports konnten nicht gelesen werden ({e})"))?;

    let mut errors: Vec<String> = Vec::new();
    for p in ports {
        if let serialport::SerialPortType::UsbPort(usb) = &p.port_type {
            if usb.vid == ESPRESSIF_VID {
                // {:04X}: Hexzahl mit 4 Stellen, Großbuchstaben
                let usb_id = format!("{:04X}:{:04X}", usb.vid, usb.pid);
                match open_pad(app, &p.port_name, usb_id) {
                    Ok(pad) => return Ok(pad),
                    Err(e) => errors.push(e),
                }
            }
        }
    }
    if errors.is_empty() {
        Err("Kein Signet gefunden – Pad angeschlossen?".to_string())
    } else {
        Err(errors.join("; "))
    }
}

/// Speichert einen neuen Status und meldet ihn der Oberfläche – aber nur, wenn er sich geändert hat.
fn set_status(app: &AppHandle, new: PadStatus) {
    let state = app.state::<AppState>();
    let mut current = state.status.lock().unwrap();
    if *current != new {
        *current = new.clone();
        let _ = app.emit("pad-status", new); // Ereignis an die Oberfläche
    }
}

/// Hintergrund-Thread: verbinden, Meldungen abholen, "moin" senden, Trennung erkennen.
/// Läuft alle 50 ms; "moin" und die Suche nur im Abstand von 1 s.
/// Ein Pad mit veralteter Firmware bekommt statt "moin" nur "info" (merkt Studio die Trennung an): Ohne "moin"
/// gilt Studio für das Pad als nicht verbunden, es schickt also keine Meldungen in einem alten Format.
fn connection_loop(app: AppHandle) {
    let mut next_moin = Instant::now();   // Zeitpunkt für das nächste "moin"
    let mut next_search = Instant::now(); // Zeitpunkt für den nächsten Suchversuch

    loop {
        let state = app.state::<AppState>();
        let new_status = {
            let mut guard = state.pad.lock().unwrap(); // Verbindung für diesen Durchlauf sperren
            match guard.as_mut() {
                // Verbunden: jede Sekunde Lebenszeichen, dazwischen nur Meldungen abholen
                Some(pad) => {
                    let result = if Instant::now() >= next_moin {
                        next_moin = Instant::now() + MOIN_INTERVAL;
                        let cmd = if pad.info.outdated { "info" } else { "moin" };
                        let r = request(&app, pad, &json!({"cmd": cmd})).map(|_| ());
                        if r.is_ok() && !pad.info.outdated {
                            pad.last_moin = Some(Instant::now()); // für die Diagnose
                        }
                        r
                    } else {
                        poll(&app, pad).map_err(PadError::from)
                    };
                    match result {
                        Ok(()) => None, // alles gut, Status unverändert
                        Err(e) => {
                            let port = pad.info.port.clone();
                            *guard = None; // Verbindung verwerfen – der Port wird dabei geschlossen
                            Some(PadStatus {
                                connected: false,
                                info: None,
                                message: format!("Verbindung zu {port} getrennt ({})", e.message),
                            })
                        }
                    }
                }
                // Nicht verbunden: jede Sekunde suchen
                None if Instant::now() >= next_search => {
                    next_search = Instant::now() + SEARCH_INTERVAL;
                    match connect(&app) {
                        Ok(pad) => {
                            let info = pad.info.clone();
                            *guard = Some(pad);
                            next_moin = Instant::now(); // erstes "moin" sofort
                            // Veraltet: für die Oberfläche nicht verbunden, aber mit Angaben zum Pad
                            let message = if info.outdated {
                                format!(
                                    "Signet an {} hat Firmware {} mit Protokoll {}, Studio braucht {PROTO_VERSION} – \
                                     bitte unter Einstellungen › Updates aktualisieren",
                                    info.port, info.fw, info.proto
                                )
                            } else {
                                format!(
                                    "Verbunden mit Signet an {} – Firmware {}, Protokoll {}, {} Tasten",
                                    info.port, info.fw, info.proto, info.keys
                                )
                            };
                            Some(PadStatus { connected: !info.outdated, message, info: Some(info) })
                        }
                        Err(e) => Some(PadStatus { connected: false, info: None, message: e }),
                    }
                }
                None => None, // nächste Suche noch nicht fällig
            }
        }; // Sperre endet hier

        if let Some(s) = new_status {
            set_status(&app, s);
        }
        thread::sleep(POLL_INTERVAL);
    }
}

// ---------------------------------------------------------------------------

/// Schickt einen Befehl ans Pad und gibt die ganze Antwort zurück, z. B. {"ok":true,"settings":{…}}.
/// "cmd" kommt von der Oberfläche schon im Protokollformat, z. B. {"cmd":"get_settings"}.
/// Fehler: PadError {code, message} – code ist der Fehlercode des Pads oder null.
/// async: läuft nicht im Haupt-Thread, das Fenster bleibt bedienbar.
#[tauri::command]
async fn pad_request(
    app: AppHandle,
    state: tauri::State<'_, AppState>,
    cmd: Value,
) -> Result<Value, PadError> {
    let mut guard = state.pad.lock().unwrap();
    // ok_or_else: aus "None" (nicht verbunden) wird ein Fehler
    let pad = guard
        .as_mut()
        .ok_or_else(|| PadError::from("Kein Signet verbunden".to_string()))?;
    request(&app, pad, &cmd)
}

/// Angaben für die Diagnose: wie PadInfo, dazu die Zeit seit dem letzten beantworteten "moin"
/// in Millisekunden (null, wenn noch keins beantwortet wurde).
#[derive(Serialize)]
struct PadDiag {
    #[serde(flatten)] // Felder von PadInfo direkt einfügen statt als eigenes Objekt
    info: PadInfo,
    last_moin_ms: Option<u64>,
}

/// Liefert die Angaben für die Diagnose oder null, wenn kein Pad verbunden ist.
/// async: wartet sonst im Haupt-Thread, falls der Hintergrund-Thread gerade einen Befehl schickt.
#[tauri::command]
async fn pad_diag(state: tauri::State<'_, AppState>) -> Result<Option<PadDiag>, String> {
    let guard = state.pad.lock().unwrap();
    Ok(guard.as_ref().map(|pad| PadDiag {
        info: pad.info.clone(),
        last_moin_ms: pad.last_moin.map(|t| t.elapsed().as_millis() as u64),
    }))
}

// ---------------------------------------------------------------------------
// Firmware-Update

/// Die in Studio eingebaute Firmware: exportiert aus der Arduino IDE und von Hand hierher kopiert.
/// include_bytes! nimmt die Datei beim Bauen in die studio.exe auf (fehlt sie, bricht das Bauen ab).
const FIRMWARE: &[u8] = include_bytes!("../firmware/signet.bin");
/// Größe eines Programmbereichs auf dem Pad (Partitionsschema „Default 4MB with spiffs“).
const FW_SIZE_MAX: usize = 0x14_0000;
// Schon beim Bauen prüfen: Die Arduino IDE exportiert auch signet.ino.merged.bin (ganzer Flash, 4 MB).
const _: () = assert!(FIRMWARE.len() <= FW_SIZE_MAX, "firmware/signet.bin ist zu groß – signet.ino.bin kopieren, nicht merged");

/// Kennung in der Firmware; direkt dahinter steht die Version bis zum Nullbyte (signet.ino, FW_MARK).
const FW_MARK: &[u8] = b"SIGNET-FW:";
/// Bytes pro Block (Befehl "fw_data"); mehr nimmt das Pad nicht an.
const FW_BLOCK: usize = 8192;
/// Zeitgrenze für eine Antwort beim Update: Flash löschen und Prüfen dauern länger als normale Befehle.
const FW_TIMEOUT: Duration = Duration::from_secs(10);
/// Pause nach dem Update, bevor wieder nach dem Pad gesucht wird: Es startet gerade neu.
const FW_RESTART_PAUSE: Duration = Duration::from_millis(1500);
/// Pause nach einem Fehler: Kommt 3 s kein "moin", bricht das Pad das Update ab und gibt die Tasten frei.
const FW_ABORT_PAUSE: Duration = Duration::from_millis(3500);

/// Liest die Version aus einer Firmware-Datei. None, wenn die Kennung fehlt oder dahinter keine Version
/// aus Ziffern und Punkten steht (z. B. eine andere .bin-Datei).
fn firmware_version(bin: &[u8]) -> Option<String> {
    let start = bin.windows(FW_MARK.len()).position(|w| w == FW_MARK)? + FW_MARK.len();
    let rest = &bin[start..];
    let end = rest.iter().position(|&b| b == 0)?;
    let version = std::str::from_utf8(&rest[..end]).ok()?;
    let valid = version.split('.').all(|part| !part.is_empty() && part.bytes().all(|b| b.is_ascii_digit()));
    valid.then(|| version.to_string())
}

/// Wandelt Bytes in Base64 um: je 3 Bytes werden 4 Zeichen, damit sie als Text ins JSON passen.
fn base64(data: &[u8]) -> String {
    const CHARS: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(data.len().div_ceil(3) * 4);
    for chunk in data.chunks(3) {
        // die (bis zu) 3 Bytes zu einer 24-Bit-Zahl zusammensetzen und in 4 Gruppen zu 6 Bit teilen
        let n = (chunk[0] as u32) << 16
            | (*chunk.get(1).unwrap_or(&0) as u32) << 8
            | *chunk.get(2).unwrap_or(&0) as u32;
        for i in 0..4 {
            if i <= chunk.len() {
                out.push(CHARS[(n >> (18 - 6 * i)) as usize & 63] as char);
            } else {
                out.push('='); // Auffüllen, wenn der letzte Block weniger als 3 Bytes hat
            }
        }
    }
    out
}

/// Version der eingebauten Firmware, z. B. "0.4.0", oder null (keine gültige Datei eingebaut).
#[tauri::command]
fn fw_version() -> Option<String> {
    firmware_version(FIRMWARE)
}

/// Überträgt die eingebaute Firmware ans Pad. Dauert einige Sekunden, daher in einem eigenen Thread.
/// Erfolg heißt: vollständig übertragen, vom Pad geprüft, das Pad startet neu.
#[tauri::command]
async fn fw_update(app: AppHandle) -> Result<(), PadError> {
    tauri::async_runtime::spawn_blocking(move || update_firmware(&app))
        .await
        .map_err(|e| PadError::from(e.to_string()))? // Thread abgebrochen; sonst das Ergebnis
}

/// Ablauf des Updates. Die Verbindung bleibt dabei die ganze Zeit gesperrt: Der Hintergrund-Thread wartet,
/// kein anderer Befehl kommt dazwischen. Für die Oberfläche gilt das Pad solange als getrennt.
/// Danach wird die Verbindung in jedem Fall verworfen; der Hintergrund-Thread sucht das Pad neu.
fn update_firmware(app: &AppHandle) -> Result<(), PadError> {
    let state = app.state::<AppState>();
    let mut guard = state.pad.lock().unwrap();
    // take(): Verbindung herausnehmen, zurück bleibt None (nicht verbunden)
    let mut pad = guard
        .take()
        .ok_or_else(|| PadError::from("Kein Signet verbunden".to_string()))?;
    set_status(app, PadStatus {
        connected: false,
        info: None,
        message: "Firmware wird übertragen …".to_string(),
    });

    let result = send_firmware(app, &mut pad);
    drop(pad); // Port schließen
    thread::sleep(if result.is_ok() { FW_RESTART_PAUSE } else { FW_ABORT_PAUSE });
    result
}

/// Schickt die Firmware in Blöcken (fw_begin, fw_data, fw_end). Vor jedem Befehl geht ein
/// "moin" ans Pad, sonst bräche es das Update nach 3 s ab. Nach jedem Block geht der Fortschritt (0–100) an die
/// Oberfläche.
fn send_firmware(app: &AppHandle, pad: &mut Pad) -> Result<(), PadError> {
    // Lange Zeilen (ca. 11 KB): dem Port beim Schreiben mehr Zeit geben als die üblichen 100 ms
    pad.port
        .set_timeout(Duration::from_secs(1))
        .map_err(|e| format!("Port-Einstellung fehlgeschlagen ({e})"))?;

    let mut send = |cmd: Value| -> Result<(), PadError> {
        request(app, pad, &json!({"cmd": "moin"}))?;
        request_within(app, pad, &cmd, FW_TIMEOUT).map(|_| ())
    };
    send(json!({"cmd": "fw_begin", "size": FIRMWARE.len()}))?;
    for (i, block) in FIRMWARE.chunks(FW_BLOCK).enumerate() {
        send(json!({"cmd": "fw_data", "offset": i * FW_BLOCK, "data": base64(block)}))?;
        let _ = app.emit("fw-progress", (i * FW_BLOCK + block.len()) * 100 / FIRMWARE.len());
    }
    send(json!({"cmd": "fw_end"}))
}

// ---------------------------------------------------------------------------
// Dateien im App-Datenordner (unter Windows %APPDATA%\de.xpate64.signetstudio\)

/// Dateien, die die Oberfläche lesen und schreiben darf. Andere Namen werden abgelehnt.
const DATA_FILES: [&str; 3] = ["profiles.json", "synced.json", "studio.json"];

/// Pfad einer erlaubten Datei im App-Datenordner.
fn data_path(app: &AppHandle, name: &str) -> Result<PathBuf, String> {
    if !DATA_FILES.contains(&name) {
        return Err(format!("Datei {name} ist nicht erlaubt"));
    }
    // app.path() kommt vom Trait Manager; app_data_dir() nutzt den Identifier aus tauri.conf.json
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("Datenordner nicht gefunden ({e})"))?;
    Ok(dir.join(name))
}

/// Liest eine JSON-Datei aus dem App-Datenordner. Fehlt sie, kommt null zurück.
/// Ist sie unlesbar, wird sie in <name>.defekt.json umbenannt (z. B. profiles.defekt.json) –
/// sie bleibt zum Nachsehen erhalten – und es kommt ein Fehler. Danach gilt sie als nicht vorhanden.
#[tauri::command]
fn load_file(app: AppHandle, name: String) -> Result<Option<Value>, String> {
    let path = data_path(&app, &name)?;
    let text = match fs::read_to_string(&path) {
        Ok(t) => t,
        Err(e) if e.kind() == ErrorKind::NotFound => return Ok(None), // noch nicht angelegt
        Err(e) => return Err(format!("{name} lässt sich nicht lesen ({e})")),
    };
    match serde_json::from_str(&text) {
        Ok(v) => Ok(Some(v)),
        Err(e) => {
            let bad_name = name.replace(".json", ".defekt.json");
            let bad = path.with_file_name(&bad_name);
            let _ = fs::remove_file(&bad); // eine ältere defekte Kopie ersetzen
            fs::rename(&path, &bad)
                .map_err(|e2| format!("{name} ist unlesbar ({e}) und ließ sich nicht umbenennen ({e2})"))?;
            Err(format!("{name} war unlesbar ({e}) und wurde in {bad_name} umbenannt"))
        }
    }
}

/// Schreibt eine JSON-Datei (einzeilig) in den App-Datenordner; legt den Ordner bei Bedarf an.
/// Erst in <name>.tmp schreiben, dann umbenennen: Bricht das Schreiben ab, bleibt die alte Datei
/// unversehrt. rename ersetzt unter Windows eine vorhandene Datei.
#[tauri::command]
fn save_file(app: AppHandle, name: String, data: Value) -> Result<(), String> {
    let path = data_path(&app, &name)?;
    if let Some(dir) = path.parent() {
        fs::create_dir_all(dir).map_err(|e| format!("Datenordner lässt sich nicht anlegen ({e})"))?;
    }
    let tmp = path.with_extension("json.tmp"); // z. B. profiles.json.tmp
    fs::write(&tmp, data.to_string()).map_err(|e| format!("{name} lässt sich nicht schreiben ({e})"))?;
    fs::rename(&tmp, &path).map_err(|e| format!("{name} lässt sich nicht ersetzen ({e})"))?;
    Ok(())
}

// ---------------------------------------------------------------------------
// Backup: Datei über den Windows-Dialog wählen (Startordner „Dokumente“), dann schreiben bzw. lesen.
// async: läuft nicht im Haupt-Thread – die blocking_-Dialoge dürfen dort nicht aufgerufen werden.

/// Dialog „Speichern unter“ mit Vorschlag name (z. B. "Signet-Backup 2026-12-21.json"), dann data als
/// eingerücktes JSON schreiben (gut lesbar). Rückgabe: gewählter Pfad oder null (abgebrochen).
#[tauri::command]
async fn backup_save(app: AppHandle, name: String, data: Value) -> Result<Option<String>, String> {
    let mut dialog = app
        .dialog()
        .file()
        .set_title("Backup speichern")
        .add_filter("Signet-Backup", &["json"])
        .set_file_name(name);
    if let Ok(dir) = app.path().document_dir() {
        dialog = dialog.set_directory(dir);
    }
    let Some(file) = dialog.blocking_save_file() else { return Ok(None) };
    let path = file.into_path().map_err(|e| format!("Pfad ungültig ({e})"))?;
    let text = serde_json::to_string_pretty(&data).map_err(|e| e.to_string())?;
    fs::write(&path, text).map_err(|e| format!("Backup lässt sich nicht schreiben ({e})"))?;
    Ok(Some(path.display().to_string()))
}

/// Dialog „Öffnen“, dann die gewählte Datei als JSON lesen. Rückgabe: Inhalt oder null (abgebrochen).
/// Ob es wirklich ein Signet-Backup ist, prüft die Oberfläche (state.js → backupError).
#[tauri::command]
async fn backup_open(app: AppHandle) -> Result<Option<Value>, String> {
    let mut dialog = app
        .dialog()
        .file()
        .set_title("Backup wiederherstellen")
        .add_filter("Signet-Backup", &["json"]);
    if let Ok(dir) = app.path().document_dir() {
        dialog = dialog.set_directory(dir);
    }
    let Some(file) = dialog.blocking_pick_file() else { return Ok(None) };
    let path = file.into_path().map_err(|e| format!("Pfad ungültig ({e})"))?;
    let text = fs::read_to_string(&path).map_err(|e| format!("Datei lässt sich nicht lesen ({e})"))?;
    let v = serde_json::from_str(&text).map_err(|e| format!("Datei ist kein gültiges JSON ({e})"))?;
    Ok(Some(v))
}

// ---------------------------------------------------------------------------
// Tastaturlayouts: in Windows installierte Layouts für die Auswahl in den Einstellungen

/// Ein installiertes Layout: Windows-Kennung (KLID, z. B. "00000407" = Deutsch), Anzeigename
/// (wie in Windows, z. B. „Deutsch“) und ob es gerade in Studio aktiv ist.
#[derive(Serialize)]
struct KeyboardLayout {
    id: String,
    name: String,
    active: bool,
}

/// Liefert die installierten Tastaturlayouts (jedes nur einmal, auch wenn es zu mehreren Sprachen
/// gehört). Ohne async: läuft im Haupt-Thread, dem Thread des Fensters – GetKeyboardLayout(0) liefert
/// dann das Layout, mit dem gerade in Studio getippt wird. Unter anderen Systemen: leere Liste.
#[tauri::command]
fn keyboard_layouts() -> Vec<KeyboardLayout> {
    layouts::installed()
}

/// Umsetzung für Windows. #[cfg(windows)]: wird nur unter Windows übersetzt.
#[cfg(windows)]
mod layouts {
    use super::KeyboardLayout;
    use std::collections::HashMap;
    use windows::Win32::UI::Input::KeyboardAndMouse::{GetKeyboardLayout, GetKeyboardLayoutList, HKL};

    /// Ort der Layouts in der Registrierung (unter HKEY_LOCAL_MACHINE), ein Unterschlüssel je KLID.
    const LAYOUTS_KEY: &str = "SYSTEM\\CurrentControlSet\\Control\\Keyboard Layouts";

    // SHLoadIndirectString (shlwapi.dll) direkt eingebunden: löst Namen wie
    // "@%SystemRoot%\system32\input.dll,-5000" in den Text in der Sprache von Windows auf.
    // Rückgabe: HRESULT, 0 oder größer = Erfolg.
    #[link(name = "shlwapi")]
    unsafe extern "system" {
        fn SHLoadIndirectString(
            source: *const u16,
            out: *mut u16,
            out_len: u32,
            reserved: *mut *mut std::ffi::c_void,
        ) -> i32;
    }

    pub fn installed() -> Vec<KeyboardLayout> {
        // Erst die Anzahl abfragen (None), dann die Liste in einen passenden Puffer holen.
        // unsafe: Aufrufe der Windows-API, die Rust nicht selbst prüfen kann.
        let count = unsafe { GetKeyboardLayoutList(None) };
        if count <= 0 {
            return Vec::new();
        }
        let mut list = vec![HKL(std::ptr::null_mut()); count as usize];
        let n = unsafe { GetKeyboardLayoutList(Some(&mut list)) }.max(0) as usize;
        list.truncate(n);
        let active = unsafe { GetKeyboardLayout(0) };

        let ids = layout_ids();
        let mut result: Vec<KeyboardLayout> = Vec::new();
        for hkl in list {
            let Some(id) = klid(hkl, &ids) else { continue };
            let is_active = hkl.0 == active.0;
            // Gleiches Layout für mehrere Sprachen (z. B. Deutsch für de-DE und de-AT): nur einmal
            if let Some(known) = result.iter_mut().find(|l| l.id == id) {
                known.active |= is_active;
                continue;
            }
            result.push(KeyboardLayout { name: layout_name(&id), id, active: is_active });
        }
        result
    }

    /// KLID zu einem HKL (Windows-Kennung eines geladenen Layouts). Das HKL ist eine Zahl in Form
    /// eines Zeigers; es zählen die unteren 32 Bit: unten die Sprache, oben das Layout.
    ///  - oben 0xF0xx: Variante (z. B. US-International = F0010409) – xx ist die „Layout Id“ aus
    ///    der Registrierung, die zugehörige KLID steht in ids
    ///  - oben 0xE0xx: Eingabemethode (IME), die KLID ist das HKL selbst
    ///  - sonst: die Sprache des Layouts, z. B. 0407 → KLID 00000407
    fn klid(hkl: HKL, ids: &HashMap<u16, String>) -> Option<String> {
        let value = hkl.0 as usize as u32;
        let device = (value >> 16) as u16;
        match device & 0xF000 {
            0xF000 => ids.get(&(device & 0x0FFF)).cloned(),
            0xE000 => Some(format!("{value:08X}")),
            _ => Some(format!("{:08X}", device as u32)),
        }
    }

    /// „Layout Id“ → KLID für alle Layouts in der Registrierung (nur Varianten haben eine Layout Id).
    fn layout_ids() -> HashMap<u16, String> {
        let mut ids = HashMap::new();
        let Ok(root) = windows_registry::LOCAL_MACHINE.open(LAYOUTS_KEY) else { return ids };
        let Ok(keys) = root.keys() else { return ids };
        for name in keys {
            let Ok(sub) = root.open(&name) else { continue };
            if let Ok(text) = sub.get_string("Layout Id") {
                // from_str_radix: Text als Hexzahl lesen, z. B. "0001" → 1
                if let Ok(id) = u16::from_str_radix(text.trim(), 16) {
                    ids.insert(id, name.to_uppercase());
                }
            }
        }
        ids
    }

    /// Anzeigename eines Layouts: „Layout Display Name“ (in der Sprache von Windows), sonst
    /// „Layout Text“ (englisch), sonst die KLID selbst.
    fn layout_name(klid: &str) -> String {
        let Ok(key) = windows_registry::LOCAL_MACHINE.open(format!("{LAYOUTS_KEY}\\{klid}")) else {
            return klid.to_string();
        };
        if let Ok(display) = key.get_string("Layout Display Name") {
            if let Some(name) = load_indirect(&display) {
                return name;
            }
        }
        key.get_string("Layout Text").unwrap_or_else(|_| klid.to_string())
    }

    /// Indirekten Text (beginnt mit "@") auflösen; None bei Fehler oder leerem Ergebnis.
    fn load_indirect(source: &str) -> Option<String> {
        // Windows erwartet UTF-16 mit abschließender 0
        let wide: Vec<u16> = source.encode_utf16().chain(std::iter::once(0)).collect();
        let mut buf = [0u16; 256];
        let hr = unsafe {
            SHLoadIndirectString(wide.as_ptr(), buf.as_mut_ptr(), buf.len() as u32, std::ptr::null_mut())
        };
        if hr < 0 {
            return None;
        }
        let len = buf.iter().position(|&c| c == 0).unwrap_or(buf.len());
        let name = String::from_utf16_lossy(&buf[..len]);
        (!name.is_empty()).then_some(name)
    }
}

/// Andere Systeme (später macOS/Linux): noch keine Layouts.
#[cfg(not(windows))]
mod layouts {
    use super::KeyboardLayout;
    pub fn installed() -> Vec<KeyboardLayout> {
        Vec::new()
    }
}

// ---------------------------------------------------------------------------
// PC-Aktionen

/// Führt eine PC-Aktion in einem eigenen Thread aus, damit der Hintergrund-Thread der Verbindung
/// nicht warten muss (eine App zu starten kann dauern). Fehler meldet report_pc_error().
fn run_pc_action(app: AppHandle, action: Value) {
    thread::spawn(move || {
        if let Err(e) = pc_action(&action) {
            report_pc_error(&app, &e);
        }
    });
}

/// Fehlgeschlagene PC-Aktion melden:
///  - ans Pad {"cmd":"error","code":2}: die ersten zwei LEDs blinken rot
///  - Windows-Benachrichtigung mit dem Grund (sieht man auch bei geschlossenem Fenster)
/// Schlägt eins davon fehl (z. B. Pad gerade abgezogen), bleibt es dabei; der Fehler ist dann nur
/// im Terminal von `cargo tauri dev` zu sehen.
fn report_pc_error(app: &AppHandle, reason: &str) {
    eprintln!("[PC] fehlgeschlagen: {reason}");
    {
        // Verbindung sperren wie bei pad_request; der Block gibt die Sperre gleich wieder frei
        let state = app.state::<AppState>();
        let mut guard = state.pad.lock().unwrap();
        if let Some(pad) = guard.as_mut() {
            if let Err(e) = request(app, pad, &json!({ "cmd": "error", "code": 2 })) {
                eprintln!("[PC] Fehleranzeige am Pad nicht möglich: {}", e.message);
            }
        }
    }
    let _ = notify(app, "PC-Aktion fehlgeschlagen", reason); // Fehler schreibt notify() ins Terminal
}

/// Windows-Benachrichtigung zeigen, als Absender „Signet Studio“. Klappt das nicht, steht der Grund
/// im Terminal und kommt als Fehler zurück.
fn notify(app: &AppHandle, title: &str, body: &str) -> Result<(), String> {
    toast::show(&app.config().identifier, title, body).map_err(|e| {
        eprintln!("[Benachrichtigung] nicht möglich: {e}");
        e.to_string()
    })
}

/// Windows-Benachrichtigungen. #[cfg(windows)]: wird nur unter Windows übersetzt.
/// Direkt über die Windows-API statt über tauri-plugin-notification: Das Plugin verwirft Fehler und
/// meldet Studio nicht bei Windows an.
#[cfg(windows)]
mod toast {
    use std::error::Error;
    use windows::Data::Xml::Dom::XmlDocument;
    use windows::Foundation::TypedEventHandler;
    use windows::UI::Notifications::{NotificationSetting, ToastNotification, ToastNotificationManager};
    use windows::core::HSTRING; // Text im Format der Windows-API

    /// Zeigt eine Benachrichtigung. id = Kennung von Studio (Identifier aus tauri.conf.json).
    /// Box<dyn Error>: nimmt jede Art von Fehler auf, damit „?“ überall funktioniert.
    pub fn show(id: &str, title: &str, body: &str) -> Result<(), Box<dyn Error>> {
        // Kennung mit Namen anmelden (nur für den aktuellen Benutzer). Ohne Anmeldung verwirft Windows
        // Benachrichtigungen ohne Fehlermeldung. Jedes Mal: schadet nicht und ist dann sicher da.
        windows_registry::CURRENT_USER
            .create(format!("Software\\Classes\\AppUserModelId\\{id}"))?
            .set_string("DisplayName", "Signet Studio")?;

        let doc = XmlDocument::new()?;
        doc.LoadXml(&HSTRING::from(format!(
            "<toast><visual><binding template=\"ToastGeneric\"><text>{}</text><text>{}</text></binding></visual></toast>",
            escape(title),
            escape(body)
        )))?;
        let toast = ToastNotification::CreateToastNotification(&doc)?;
        // Windows zeigt die Benachrichtigung erst später an; scheitert das, kommt es hier an
        toast.Failed(&TypedEventHandler::new(
            |_, args: windows::core::Ref<windows::UI::Notifications::ToastFailedEventArgs>| {
                let code = args.ok()?.ErrorCode()?;
                eprintln!("[Benachrichtigung] von Windows abgelehnt: {code:?} {}", code.message());
                Ok(())
            },
        ))?;

        let notifier = ToastNotificationManager::CreateToastNotifierWithId(&HSTRING::from(id))?;
        // In Windows abgeschaltet? Kennt Windows Studio noch nicht, gibt es keine Auskunft: dann versuchen
        if let Ok(setting) = notifier.Setting() {
            let reason = match setting {
                NotificationSetting::DisabledForApplication => "in Windows für Signet Studio abgeschaltet",
                NotificationSetting::DisabledForUser => "in Windows ganz abgeschaltet",
                NotificationSetting::DisabledByGroupPolicy => "durch eine Richtlinie abgeschaltet",
                _ => "",
            };
            if !reason.is_empty() {
                return Err(reason.into());
            }
        }
        notifier.Show(&toast)?;
        Ok(())
    }

    /// Zeichen ersetzen, die in XML eine Bedeutung haben („&“ zuerst, sonst würde es doppelt ersetzt)
    fn escape(text: &str) -> String {
        text.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;")
    }
}

/// Andere Systeme (später macOS/Linux): noch keine Benachrichtigungen.
#[cfg(not(windows))]
mod toast {
    pub fn show(_id: &str, _title: &str, _body: &str) -> Result<(), Box<dyn std::error::Error>> {
        Err("gibt es vorerst nur unter Windows".into())
    }
}

/// „Aktion testen“: führt die PC-Aktion aus dem Editor aus, auch ohne Pad. Den Countdown macht
/// die Oberfläche vorher. Ein Fehler geht nur an sie zurück (steht dann im Editor), nicht ans Pad.
/// spawn_blocking: läuft in einem eigenen Thread, damit andere Befehle nicht warten müssen.
#[tauri::command]
async fn pc_test(action: Value) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || pc_action(&action))
        .await
        .map_err(|e| e.to_string())? // Thread abgebrochen; sonst das Ergebnis von pc_action()
}

/// Prüft die Aktion und führt sie aus. Studio prüft selbst noch einmal (wie die Firmware), weil es
/// ausführt, was über die serielle Verbindung kommt.
fn pc_action(action: &Value) -> Result<(), String> {
    // Textfeld der Aktion oder "" (fehlt bzw. kein Text)
    let text = |name: &str| action[name].as_str().unwrap_or("").to_string();
    match action["type"].as_str() {
        Some("app") => {
            let path = text("path");
            if path.is_empty() {
                return Err("App ohne Pfad".to_string());
            }
            shell::open(&path, &text("args"))
        }
        Some("web") => {
            let url = text("url");
            if !is_http(&url) {
                return Err(format!("keine http/https-Adresse: {url}"));
            }
            shell::open(&url, "")
        }
        Some("system") => system::run(&text("op"), &text("line")),
        other => Err(format!("unbekannte PC-Aktion: {}", other.unwrap_or("?"))),
    }
}

/// Beginnt die Adresse mit http:// oder https:// (Groß/klein egal)?
fn is_http(url: &str) -> bool {
    let lower = url.to_ascii_lowercase();
    lower.starts_with("http://") || lower.starts_with("https://")
}

/// Drag & Drop: was aus einer abgelegten Datei wird.
#[derive(Serialize)]
struct DropAction {
    action: Value, // Aktion im Protokollformat (app oder web)
    name: String,  // Vorschlag für den Anzeigenamen (ungekürzt)
}

/// Macht aus einem abgelegten Pfad eine Aktion: .url mit http/https-Adresse → Website, alles andere
/// (Programme, Verknüpfungen, Dokumente, Ordner, sonstige .url wie steam://) → App.
/// async: läuft nicht im Haupt-Thread (Dateien auf Netzlaufwerken können dauern).
#[tauri::command]
async fn drop_action(path: String) -> DropAction {
    let p = PathBuf::from(&path);
    // Name ohne Endung, bei Ordnern vollständig (ein Punkt gehört dort zum Namen);
    // ein Laufwerk wie "C:\" hat keinen Dateinamen, dort der Pfad selbst
    let part = if p.is_dir() { p.file_name() } else { p.file_stem() };
    let name = part.map_or(path.clone(), |s| s.to_string_lossy().into_owned());
    let is_url = p.extension().is_some_and(|e| e.eq_ignore_ascii_case("url"));
    let url = if is_url { read_url_file(&p) } else { None };
    let action = match url {
        Some(url) => json!({ "type": "web", "url": url }),
        None => json!({ "type": "app", "path": path, "args": "" }),
    };
    DropAction { action, name }
}

/// Liest die Adresse aus einer Internetverknüpfung (.url, Textdatei mit einer Zeile "URL=…").
/// None, wenn sie sich nicht lesen lässt oder keine http/https-Adresse enthält.
fn read_url_file(path: &std::path::Path) -> Option<String> {
    let bytes = fs::read(path).ok()?;
    let text = String::from_utf8_lossy(&bytes);
    text.lines()
        .filter_map(|line| line.trim().split_once('=')) // "URL=https://…" → ("URL", "https://…")
        .find(|(key, _)| key.eq_ignore_ascii_case("URL"))
        .map(|(_, url)| url.trim().to_string())
        .filter(|url| is_http(url))
}

/// Icon einer Datei, eines Ordners oder einer Verknüpfung für die Pad-Ansicht.
#[derive(Serialize)]
struct FileIcon {
    width: u32,
    height: u32,
    rgba: Vec<u8>, // 4 Bytes je Bildpunkt (Rot, Grün, Blau, Deckkraft), zeilenweise von oben links
}

/// Liefert das Icon, das der Explorer für path zeigt (32 × 32), oder null (Pfad fehlt, kein Icon).
/// spawn_blocking: eigener Thread, weil Netzlaufwerke dauern können.
#[tauri::command]
async fn file_icon(path: String) -> Option<FileIcon> {
    tauri::async_runtime::spawn_blocking(move || icon::load(&path)).await.ok().flatten()
}

/// Icons über die Windows-Shell. #[cfg(windows)]: wird nur unter Windows übersetzt.
#[cfg(windows)]
mod icon {
    use super::shell::{with_com, wide};
    use super::FileIcon;
    use std::ffi::c_void;
    use std::ptr::null_mut;

    // Strukturen aus shellapi.h, winuser.h und wingdi.h, gleiches Speicherlayout wie in C
    #[repr(C)]
    struct ShFileInfo {
        icon: *mut c_void,
        index: i32,
        attributes: u32,
        display_name: [u16; 260],
        type_name: [u16; 80],
    }
    /// Ein Icon besteht aus zwei Bitmaps: Farbe und Maske (Maske: schwarz = sichtbar)
    #[repr(C)]
    struct IconInfo {
        is_icon: i32,
        hotspot_x: u32,
        hotspot_y: u32,
        mask: *mut c_void,
        color: *mut c_void,
    }
    #[repr(C)]
    struct Bitmap {
        kind: i32,
        width: i32,
        height: i32,
        width_bytes: i32,
        planes: u16,
        bits_per_pixel: u16,
        bits: *mut c_void,
    }
    /// BITMAPINFO: gewünschtes Format der Bildpunkte
    #[repr(C)]
    struct BitmapInfo {
        size: u32, // nur der Kopf ohne colors: 40 Bytes
        width: i32,
        height: i32, // negativ = oberste Zeile zuerst
        planes: u16,
        bit_count: u16,
        compression: u32, // 0 = BI_RGB, unkomprimiert
        size_image: u32,
        x_per_meter: i32,
        y_per_meter: i32,
        colors_used: u32,
        colors_important: u32,
        colors: [u32; 1],
    }

    const SHGFI_ICON: u32 = 0x100; // Icon liefern, ohne weitere Angabe in 32 × 32

    #[link(name = "shell32")]
    unsafe extern "system" {
        fn SHGetFileInfoW(path: *const u16, attr: u32, info: *mut ShFileInfo, size: u32, flags: u32) -> usize;
    }
    #[link(name = "user32")]
    unsafe extern "system" {
        fn GetIconInfo(icon: *mut c_void, info: *mut IconInfo) -> i32;
        fn DestroyIcon(icon: *mut c_void) -> i32;
        fn GetDC(hwnd: *mut c_void) -> *mut c_void;
        fn ReleaseDC(hwnd: *mut c_void, dc: *mut c_void) -> i32;
    }
    #[link(name = "gdi32")]
    unsafe extern "system" {
        fn GetObjectW(object: *mut c_void, size: i32, out: *mut c_void) -> i32;
        fn GetDIBits(
            dc: *mut c_void, bitmap: *mut c_void, start: u32, lines: u32,
            bits: *mut c_void, info: *mut BitmapInfo, usage: u32,
        ) -> i32;
        fn DeleteObject(object: *mut c_void) -> i32;
    }

    pub fn load(path: &str) -> Option<FileIcon> {
        if !std::path::Path::new(path).exists() {
            return None;
        }
        let file = wide(path);
        // SAFETY (gilt für alle unsafe-Blöcke hier): Zeiger und Größen passen zu den Strukturen oben,
        // alle Handles kommen von Windows und werden genau einmal freigegeben.
        let mut info: ShFileInfo = unsafe { std::mem::zeroed() };
        let found = with_com(|| unsafe {
            SHGetFileInfoW(file.as_ptr(), 0, &mut info, size_of::<ShFileInfo>() as u32, SHGFI_ICON)
        });
        if found == 0 || info.icon.is_null() {
            return None;
        }
        let icon = read(info.icon);
        unsafe { DestroyIcon(info.icon) };
        icon
    }

    /// Bildpunkte eines Icons auslesen
    fn read(handle: *mut c_void) -> Option<FileIcon> {
        let mut parts: IconInfo = unsafe { std::mem::zeroed() };
        if unsafe { GetIconInfo(handle, &mut parts) } == 0 {
            return None;
        }
        let result = pixels(parts.color).map(|(width, height, color)| {
            let mask = pixels(parts.mask).map(|(_, _, m)| m);
            FileIcon { width, height, rgba: to_rgba(color, mask) }
        });
        // GetIconInfo legt Kopien der Bitmaps an, die wir freigeben müssen (null wird ignoriert)
        unsafe {
            DeleteObject(parts.color);
            DeleteObject(parts.mask);
        }
        result
    }

    /// Bitmap als 32-Bit-Bildpunkte (Blau, Grün, Rot, Deckkraft) lesen
    fn pixels(bitmap: *mut c_void) -> Option<(u32, u32, Vec<u8>)> {
        if bitmap.is_null() {
            return None; // z. B. reine Schwarz-Weiß-Icons ohne Farb-Bitmap
        }
        let mut bm: Bitmap = unsafe { std::mem::zeroed() };
        let size = size_of::<Bitmap>() as i32;
        if unsafe { GetObjectW(bitmap, size, (&raw mut bm).cast()) } == 0 || bm.width <= 0 || bm.height <= 0 {
            return None;
        }
        let mut format = BitmapInfo {
            size: 40, width: bm.width, height: -bm.height, planes: 1, bit_count: 32, compression: 0,
            size_image: 0, x_per_meter: 0, y_per_meter: 0, colors_used: 0, colors_important: 0, colors: [0],
        };
        let mut data = vec![0u8; bm.width as usize * bm.height as usize * 4];
        let lines = unsafe {
            let dc = GetDC(null_mut());
            let n = GetDIBits(dc, bitmap, 0, bm.height as u32, data.as_mut_ptr().cast(), &mut format, 0);
            ReleaseDC(null_mut(), dc);
            n
        };
        (lines == bm.height).then_some((bm.width as u32, bm.height as u32, data))
    }

    /// BGRA → RGBA. Alte Icons haben keine Deckkraft (überall 0): dann aus der Maske, schwarz = sichtbar.
    fn to_rgba(mut data: Vec<u8>, mask: Option<Vec<u8>>) -> Vec<u8> {
        let has_alpha = data.chunks_exact(4).any(|p| p[3] != 0);
        for (i, p) in data.chunks_exact_mut(4).enumerate() {
            p.swap(0, 2);
            if !has_alpha {
                let hidden = mask.as_ref().and_then(|m| m.get(i * 4)).is_some_and(|&v| v != 0);
                p[3] = if hidden { 0 } else { 255 };
            }
        }
        data
    }
}

/// Andere Systeme (später macOS/Linux): noch keine Icons.
#[cfg(not(windows))]
mod icon {
    pub fn load(_path: &str) -> Option<super::FileIcon> {
        None
    }
}

/// Öffnen über die Windows-Shell. #[cfg(windows)]: wird nur unter Windows übersetzt.
#[cfg(windows)]
mod shell {
    use std::ffi::c_void;
    use std::path::Path;
    use std::ptr::{null, null_mut};

    /// SHELLEXECUTEINFOW aus shellapi.h. #[repr(C)]: Felder in derselben Reihenfolge und mit
    /// demselben Speicherlayout wie in C (64 Bit: 112 Bytes). Nicht gebrauchte Felder bleiben 0.
    #[repr(C)]
    struct ShellExecuteInfo {
        cb_size: u32,              // Größe der Struktur
        f_mask: u32,               // SEE_MASK_…
        hwnd: *mut c_void,         // Fenster für Rückfragen (keins)
        verb: *const u16,          // null = Standard-Aktion, wie ein Doppelklick
        file: *const u16,          // Datei, Ordner, Verknüpfung oder URL
        parameters: *const u16,    // Argumente (null = keine)
        directory: *const u16,     // Arbeitsordner (null = der von Studio)
        show: i32,                 // SW_…
        inst_app: *mut c_void,
        id_list: *mut c_void,
        class: *const u16,
        hkey_class: *mut c_void,
        hot_key: u32,
        icon_or_monitor: *mut c_void,
        process: *mut c_void,
    }

    /// Erst zurückkehren, wenn der Start erledigt ist (der Thread endet danach)
    const SEE_MASK_NOASYNC: u32 = 0x0000_0100;
    /// Keine Fehlerfenster von Windows; Fehler meldet Studio selbst
    const SEE_MASK_FLAG_NO_UI: u32 = 0x0000_0400;
    const SW_SHOWNORMAL: i32 = 1;
    const COINIT_APARTMENTTHREADED: u32 = 0x2;
    const COINIT_DISABLE_OLE1DDE: u32 = 0x4;

    // Windows-Funktionen direkt eingebunden (wie SHLoadIndirectString bei den Tastaturlayouts)
    #[link(name = "shell32")]
    unsafe extern "system" {
        fn ShellExecuteExW(info: *mut ShellExecuteInfo) -> i32; // 0 = Fehler
    }
    #[link(name = "ole32")]
    unsafe extern "system" {
        fn CoInitializeEx(reserved: *mut c_void, coinit: u32) -> i32; // HRESULT, ≥ 0 = Erfolg
        fn CoUninitialize();
    }

    /// Text als UTF-16 mit abschließender 0, wie Windows ihn erwartet
    pub fn wide(s: &str) -> Vec<u16> {
        s.encode_utf16().chain(std::iter::once(0)).collect()
    }

    /// Führt f aus und richtet dafür COM in diesem Thread ein. Empfiehlt Microsoft vor
    /// ShellExecuteEx und SHGetFileInfo, weil manche Dateitypen über Shell-Erweiterungen laufen.
    pub fn with_com<T>(f: impl FnOnce() -> T) -> T {
        // unsafe: Aufrufe der Windows-API, die Rust nicht selbst prüfen kann.
        let hr = unsafe { CoInitializeEx(null_mut(), COINIT_APARTMENTTHREADED | COINIT_DISABLE_OLE1DDE) };
        let result = f();
        if hr >= 0 {
            unsafe { CoUninitialize() };
        }
        result
    }

    /// Öffnet target wie ein Doppelklick im Explorer, mit args als Argumenten (leer = keine).
    /// Arbeitsordner ist der Ordner der Datei (wie beim Doppelklick); bei URLs keiner.
    /// Fehlertext von Windows in der Sprache des Systems, z. B. „Das System kann die angegebene
    /// Datei nicht finden.“
    pub fn open(target: &str, args: &str) -> Result<(), String> {
        let file = wide(target);
        let params = wide(args);
        let dir: Option<Vec<u16>> = Path::new(target)
            .parent()
            .filter(|p| p.is_dir())
            .map(|p| wide(&p.to_string_lossy()));
        let mut info = ShellExecuteInfo {
            cb_size: size_of::<ShellExecuteInfo>() as u32,
            f_mask: SEE_MASK_NOASYNC | SEE_MASK_FLAG_NO_UI,
            hwnd: null_mut(),
            verb: null(),
            file: file.as_ptr(),
            parameters: if args.is_empty() { null() } else { params.as_ptr() },
            directory: dir.as_ref().map_or(null(), |d| d.as_ptr()),
            show: SW_SHOWNORMAL,
            inst_app: null_mut(),
            id_list: null_mut(),
            class: null(),
            hkey_class: null_mut(),
            hot_key: 0,
            icon_or_monitor: null_mut(),
            process: null_mut(),
        };
        with_com(|| {
            let ok = unsafe { ShellExecuteExW(&mut info) } != 0;
            // Fehler sofort abholen, bevor ein weiterer Aufruf ihn überschreibt (GetLastError)
            let err = std::io::Error::last_os_error();
            if ok { Ok(()) } else { Err(format!("{target}: {err}")) }
        })
    }
}

/// Andere Systeme (später macOS/Linux): noch keine PC-Aktionen.
#[cfg(not(windows))]
mod shell {
    pub fn open(_target: &str, _args: &str) -> Result<(), String> {
        Err("PC-Aktionen gibt es vorerst nur unter Windows".to_string())
    }
}

/// Systemkommandos. Alle ohne Rückfrage.
#[cfg(windows)]
mod system {
    use std::io::Error;
    use std::os::windows::process::CommandExt; // creation_flags() und raw_arg() für Command
    use std::process::{Command, Stdio};

    /// Prozess ohne Konsolenfenster starten
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    /// ExitWindowsEx: abmelden
    const EWX_LOGOFF: u32 = 0;

    // Windows-Funktionen direkt eingebunden. Rückgabe 0 = Fehler (Grund über GetLastError).
    #[link(name = "user32")]
    unsafe extern "system" {
        fn LockWorkStation() -> i32;
        fn ExitWindowsEx(flags: u32, reason: u32) -> i32;
    }
    #[link(name = "powrprof")]
    unsafe extern "system" {
        // BOOLEAN-Werte (1 Byte): Ruhezustand statt Energiesparen?, erzwingen (ohne Wirkung),
        // Weckereignisse aus?
        fn SetSuspendState(hibernate: u8, force: u8, wakeup_events_disabled: u8) -> u8;
    }

    /// Führt das Kommando op aus; line nur bei "custom".
    pub fn run(op: &str, line: &str) -> Result<(), String> {
        // unsafe: Aufrufe der Windows-API, die Rust nicht selbst prüfen kann
        let ok = match op {
            "lock" => unsafe { LockWorkStation() != 0 },
            "logoff" => unsafe { ExitWindowsEx(EWX_LOGOFF, 0) != 0 },
            // Energiesparen. Hinweis: Ist in Windows der Ruhezustand (Hibernate) aktiv, geht der PC
            // damit unter Umständen in den Ruhezustand statt ins Energiesparen.
            "sleep" => unsafe { SetSuspendState(0, 0, 0) != 0 },
            // Neu starten / herunterfahren wie über das Startmenü: Programme mit ungespeicherten
            // Daten dürfen das noch aufhalten (bei /t 0 ist /f nicht automatisch an).
            "restart" => return shutdown("/r"),
            "shutdown" => return shutdown("/s"),
            "custom" => return custom(line),
            _ => return Err(format!("unbekanntes Systemkommando: {op}")),
        };
        // Fehler sofort abholen (GetLastError), Text in der Sprache von Windows
        if ok { Ok(()) } else { Err(format!("{op}: {}", Error::last_os_error())) }
    }

    /// shutdown.exe mit mode (/r oder /s) sofort (/t 0), ohne Konsolenfenster
    fn shutdown(mode: &str) -> Result<(), String> {
        let status = Command::new("shutdown")
            .args([mode, "/t", "0"])
            .creation_flags(CREATE_NO_WINDOW)
            .status()
            .map_err(|e| format!("shutdown {mode}: {e}"))?;
        if status.success() { Ok(()) } else { Err(format!("shutdown {mode}: Rückgabewert {status}")) }
    }

    /// Eigener Befehl über cmd /C, ohne Konsolenfenster, Ausgabe verworfen. Es wird nicht gewartet;
    /// ein Fehler ist nur, wenn er sich nicht starten lässt (Exit-Code wird nicht geprüft).
    /// raw_arg: die Zeile unverändert anhängen – Rust würde sie sonst in Anführungszeichen setzen,
    /// und cmd verstünde z. B. „&&“ oder Umleitungen nicht mehr.
    fn custom(line: &str) -> Result<(), String> {
        if line.is_empty() {
            return Err("eigener Befehl ohne Befehlszeile".to_string());
        }
        Command::new("cmd")
            .arg("/C")
            .raw_arg(line)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .creation_flags(CREATE_NO_WINDOW)
            .spawn()
            .map(|_| ())
            .map_err(|e| format!("cmd /C {line}: {e}"))
    }
}

/// Andere Systeme (später macOS/Linux): noch keine Systemkommandos.
#[cfg(not(windows))]
mod system {
    pub fn run(_op: &str, _line: &str) -> Result<(), String> {
        Err("PC-Aktionen gibt es vorerst nur unter Windows".to_string())
    }
}

// ---------------------------------------------------------------------------

/// Liefert den aktuellen Status (für den Start der Oberfläche, bevor das erste Ereignis kommt).
#[tauri::command]
fn pad_status(state: tauri::State<AppState>) -> PadStatus {
    state.status.lock().unwrap().clone()
}

/// Hauptfenster zeigen und nach vorne holen, auch wenn es minimiert ist.
/// Fehler werden übergangen: Schlimmstenfalls bleibt das Fenster, wo es ist.
fn show_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

/// Die beiden Menüzeilen im Infobereich, deren Text sich ändert.
/// Wry ist die Fenster-Umgebung von Tauri; der Typ muss hier ausgeschrieben werden.
struct TrayItems {
    status: MenuItem<Wry>,
    profile: MenuItem<Wry>,
}

/// Symbol im Infobereich mit Menü anlegen, einmal beim Start.
/// Linksklick öffnet das Fenster, Rechtsklick zeigt das Menü.
fn create_tray(app: &tauri::App) -> tauri::Result<()> {
    // with_id(app, Kennung, Text, anklickbar, Tastenkürzel); Status und Profil sind nur Anzeige
    let open = MenuItem::with_id(app, "open", "Studio öffnen", true, None::<&str>)?;
    let status = MenuItem::with_id(app, "status", "Nicht verbunden", false, None::<&str>)?;
    let profile = MenuItem::with_id(app, "profile", "Profil: –", false, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Beenden", true, None::<&str>)?;
    let line1 = PredefinedMenuItem::separator(app)?;
    let line2 = PredefinedMenuItem::separator(app)?;
    let menu = Menu::with_items(app, &[&open, &line1, &status, &profile, &line2, &quit])?;

    let mut tray = TrayIconBuilder::new()
        .tooltip("Signet Studio")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id.as_ref() {
            "open" => show_window(app),
            "quit" => app.exit(0),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            // Up: erst beim Loslassen, sonst käme das Ereignis pro Klick zweimal
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                show_window(tray.app_handle());
            }
        });
    if let Some(icon) = app.default_window_icon() {
        tray = tray.icon(icon.clone()); // dasselbe Symbol wie das Fenster
    }
    tray.build(app)?;
    app.manage(TrayItems { status, profile });
    Ok(())
}

/// Hinweis beim ersten Schließen des Fensters. Ob es das erste Mal ist, weiß die Oberfläche
/// (Merker in studio.json); sie setzt ihn nur, wenn hier kein Fehler zurückkommt.
#[tauri::command]
fn tray_hint(app: AppHandle) -> Result<(), String> {
    let body = "Beenden über das Symbol neben der Uhr oder unter Einstellungen › Studio.";
    notify(&app, "Studio läuft im Infobereich weiter", body)
}

/// Hinweis auf eine neue Studio-Version. Ob sie schon gemeldet wurde, weiß die Oberfläche (Merker in
/// studio.json); sie setzt ihn nur, wenn hier kein Fehler zurückkommt.
#[tauri::command]
fn update_hint(app: AppHandle, version: String) -> Result<(), String> {
    let title = format!("Signet Studio {version} ist verfügbar");
    notify(&app, &title, "Herunterladen in Studio unter Einstellungen › Updates.")
}

/// Startet Studio mit diesem Argument, bleibt das Fenster zu (nur Infobereich).
const HIDDEN_ARG: &str = "--hidden";

/// Startet Studio mit Windows? Maßgeblich ist die Registry; ein im Task-Manager abgeschalteter
/// Autostart zählt als aus.
#[tauri::command]
fn autostart_get(app: AppHandle) -> Result<bool, String> {
    app.autolaunch().is_enabled().map_err(|e| e.to_string())
}

/// „Mit Windows starten“ ein- oder ausschalten; Rückgabe ist der Stand danach.
/// Eingetragen wird der Pfad der gerade laufenden studio.exe.
#[tauri::command]
fn autostart_set(app: AppHandle, on: bool) -> Result<bool, String> {
    let autostart = app.autolaunch();
    let result = if on { autostart.enable() } else { autostart.disable() };
    result.map_err(|e| e.to_string())?;
    autostart.is_enabled().map_err(|e| e.to_string())
}

/// Studio ganz beenden, Knopf unter Einstellungen › Studio. Dasselbe wie „Beenden“ im Infobereich.
#[tauri::command]
fn quit(app: AppHandle) {
    app.exit(0);
}

/// Status und aktives Profil im Menü des Infobereichs setzen.
/// async: läuft nicht im Haupt-Thread; Tauri reicht das Ändern des Menüs selbst dorthin weiter.
#[tauri::command]
async fn tray_update(app: AppHandle, status: String, profile: String) -> Result<(), String> {
    let Some(items) = app.try_state::<TrayItems>() else { return Ok(()) };
    items.status.set_text(status).map_err(|e| e.to_string())?;
    // "&" kennzeichnet in Windows-Menüs die Taste zum Auswählen, "&&" ist das Zeichen selbst
    let text = format!("Profil: {}", profile.replace('&', "&&"));
    items.profile.set_text(text).map_err(|e| e.to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        // Nur eine Instanz. Muss das erste Plugin sein, damit ein zweiter Start endet, bevor er
        // etwas anderes tut. Der Aufruf hier läuft in der schon laufenden Instanz.
        // Mit --hidden (Autostart) bleibt auch hier das Fenster, wie es ist.
        .plugin(tauri_plugin_single_instance::init(|app, args, _cwd| {
            if !args.iter().any(|a| a == HIDDEN_ARG) {
                show_window(app);
            }
        }))
        .plugin(tauri_plugin_dialog::init()) // Dialoge für Backups
        // Mit Windows starten: Name des Eintrags in der Registry und Argument beim Start
        .plugin(tauri_plugin_autostart::Builder::new().app_name("Signet Studio").args([HIDDEN_ARG]).build())
        // Gemeinsamer Zustand, in Befehlen über tauri::State erreichbar
        .manage(AppState {
            pad: Mutex::new(None),
            status: Mutex::new(PadStatus {
                connected: false,
                info: None,
                message: "Suche Signet …".to_string(),
            }),
        })
        // Fenster schließen: nur verstecken, Studio läuft im Infobereich weiter
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                let _ = window.hide();
                let _ = window.emit("window-hidden", ()); // für den Hinweis beim ersten Mal
            }
        })
        // Beim Start der App: Symbol im Infobereich anlegen, Hintergrund-Thread anwerfen, Fenster zeigen.
        // Das Fenster ist in tauri.conf.json versteckt ("visible": false), sonst blitzte es bei --hidden auf.
        .setup(|app| {
            create_tray(app)?;
            if !std::env::args().any(|a| a == HIDDEN_ARG) {
                show_window(app.handle());
            }
            let handle = app.handle().clone();
            thread::spawn(move || connection_loop(handle));
            Ok(())
        })
        // Rust-Funktionen, die die Oberfläche mit invoke("…") aufrufen darf
        .invoke_handler(tauri::generate_handler![
            pad_status, pad_request, pad_diag, load_file, save_file, keyboard_layouts,
            backup_save, backup_open, pc_test, drop_action, file_icon, tray_update, tray_hint, quit,
            autostart_get, autostart_set, fw_version, fw_update, update_hint
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
