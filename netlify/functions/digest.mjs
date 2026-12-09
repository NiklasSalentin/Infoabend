import { runDigest } from '../lib/digest.mjs';
import { useSite } from '../lib/event.mjs';
import { jobsMoved } from '../lib/moved.mjs';

// Läuft stündlich (Netlify-Zeitplan bzw. auf Coolify server.mjs) und verschickt die Update-Mail zu den Anmeldungen, wenn sie laut
// Einstellung in /admin fällig ist (Empfänger, Häufigkeit, Uhrzeit in deutscher Zeit, nur bei Änderungen).
export default async (req, context) => {
  useSite(context);
  try {
    if (await jobsMoved()) return new Response('moved'); // Seite ist auf Coolify umgezogen – Mails kommen von dort
    const result = await runDigest();
    if (result !== 'not-due') console.log('Update-Mail:', result);
    return new Response(result);
  } catch (e) {
    console.error('Update-Mail fehlgeschlagen', e);
    return new Response('Fehler', { status: 500 });
  }
};

export const config = { schedule: '@hourly' };
