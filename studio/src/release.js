// Signet Studio – neueste Version auf GitHub
// Fragt nur ab, welche Version zuletzt veröffentlicht wurde. Heruntergeladen und installiert wird von Hand.

// Abfrage ohne Anmeldung (GitHub erlaubt 60 pro Stunde und Internetanschluss). „latest“ ist das neueste
// veröffentlichte Release; Entwürfe und Vorabversionen zählen nicht.
const LATEST_URL = "https://api.github.com/repos/xpate64/signet/releases/latest";
const TIMEOUT_MS = 10000;

// Seite, die „Herunterladen“ im Browser öffnet; GitHub leitet auf das neueste Release weiter
export const RELEASE_PAGE = "https://github.com/xpate64/signet/releases/latest";

// Neueste Version, z. B. "0.4.1" (aus dem Tag "v0.4.1"). Bei Fehlern ein Error mit deutschem Text.
// fetch holt eine Adresse aus dem Netz, AbortSignal.timeout bricht nach der angegebenen Zeit ab.
export async function latestVersion() {
  let status, release;
  try {
    const response = await fetch(LATEST_URL, { cache: "no-store", signal: AbortSignal.timeout(TIMEOUT_MS) });
    status = response.status;
    release = await response.json();
  } catch {
    throw new Error("GitHub ist nicht erreichbar");
  }
  if (status === 403 || status === 429) throw new Error("Zu viele Anfragen, bitte später noch einmal versuchen");
  if (status !== 200) throw new Error(`GitHub meldet Fehler ${status}`);
  const version = /^v(\d+(?:\.\d+)*)$/.exec(release.tag_name)?.[1];
  if (!version) throw new Error("Versionsnummer nicht erkannt");
  return version;
}
