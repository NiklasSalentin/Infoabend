// Nur für das alte Netlify-Projekt nach dem Umzug auf Coolify (siehe README „Umzug auf Coolify“):
// Wer die Seite noch über die alte Adresse erreicht (Gerät/Internetanbieter hat sich die alte Adresse
// gemerkt – das kann ein paar Stunden dauern), dessen Anmeldung wird an den neuen Server weitergereicht.
// Beispiel: Frau Müller meldet sich an → Netlify schickt ihre Angaben an den Coolify-Server → dort
// gespeichert, Bestätigungs-Mail kommt von dort. Auf dem Coolify-Server selbst ist „moved“ nie gesetzt.
import { movedTo } from './db.mjs';
import { selfHosted } from './store.mjs';

export async function forwardIfMoved(req, path, body) {
  if (selfHosted() || req.headers.get('x-umzug-weitergeleitet')) return null; // nie im Kreis weiterreichen
  const to = await movedTo().catch(() => null);
  if (!to || new URL(to).host === new URL(req.url).host) return null;
  const headers = { 'content-type': 'application/json', 'x-umzug-weitergeleitet': '1' };
  const ua = req.headers.get('user-agent');
  if (ua) headers['user-agent'] = ua;
  const res = await fetch(to + path, { method: req.method, headers, body: req.method === 'GET' ? undefined : body });
  const data = await res.json().catch(() => ({}));
  // Kalender-Link zeigt sonst auf das alte Projekt
  if (typeof data.calendarUrl === 'string' && data.calendarUrl.startsWith('/')) data.calendarUrl = to + data.calendarUrl;
  return new Response(JSON.stringify(data), {
    status: res.status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });
}

/** Zeitpläne (Erinnerungen, Update-Mail) auf Netlify nach dem Umzug aus – sonst kämen Mails doppelt */
export const jobsMoved = async () => !selfHosted() && Boolean(await movedTo().catch(() => null));
