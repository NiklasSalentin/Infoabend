import { bookSeats, json } from '../lib/db.mjs';
import { sendConfirmation, sendWaitlist } from '../lib/mail.mjs';
import { calendarUrl } from '../lib/links.mjs';
import { useSite } from '../lib/event.mjs';
import { forwardQuestion, ASKME_MAX } from '../lib/askme.mjs';
import { forwardIfMoved } from '../lib/moved.mjs';

const str = (v, max = 200) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// POST /api/register
export default async (req, context) => {
  useSite(context);
  if (req.method !== 'POST') return json({ error: 'Methode nicht erlaubt' }, 405);

  const text = await req.text();
  try {
    const forwarded = await forwardIfMoved(req, '/api/register', text);
    if (forwarded) return forwarded;
  } catch (e) {
    console.error('Weiterleiten an den neuen Server fehlgeschlagen', e);
    return json({ error: 'Die Anmeldung konnte nicht gespeichert werden. Bitte versuchen Sie es erneut.' }, 502);
  }

  let b;
  try { b = JSON.parse(text); } catch { return json({ error: 'Ungültige Anfrage' }, 400); }

  // Honeypot gegen Spam-Bots
  if (str(b.website)) return json({ status: 'confirmed' });

  const reg = {
    name: str(b.name, 120),
    email: str(b.email, 200).toLowerCase(),
    phone: str(b.phone, 40),
    seats: Number.parseInt(b.seats, 10) || 1,
    companions: Array.isArray(b.companions) ? b.companions.map((c) => str(c, 120)).filter(Boolean).slice(0, 10) : [],
    // Straße und Hausnummer werden zusammen gespeichert (Spalte street)
    street: [str(b.street, 150), str(b.houseNumber, 20)].filter(Boolean).join(' ') || null,
    zip: str(b.zip, 10) || null,
    city: str(b.city, 100) || null,
    address_consent: false,
    questions: str(b.questions, ASKME_MAX) || null,
    // Werbekanal aus dem QR-Code, z. B. 'zeitung' (leer = direkt aufgerufen)
    source: str(b.source, 40).toLowerCase().replace(/[^a-z0-9-]/g, '') || null,
  };

  const errors = {};
  if (!reg.name) errors.name = 'Bitte geben Sie Ihren Namen an.';
  if (!EMAIL_RE.test(reg.email)) errors.email = 'Bitte geben Sie eine gültige E-Mail-Adresse an.';
  if (reg.phone.replace(/\D/g, '').length < 6) errors.phone = 'Bitte geben Sie Ihre Telefonnummer an.';
  if (b.privacyConsent !== true) errors.privacyConsent = 'Bitte bestätigen Sie die Datenschutzerklärung.';
  if (Object.keys(errors).length) return json({ error: 'Bitte prüfen Sie Ihre Angaben.', errors }, 422);

  let r;
  try {
    r = await bookSeats(reg, b.waitlist === true);
  } catch (e) {
    console.error(e);
    return json({ error: 'Die Anmeldung konnte nicht gespeichert werden. Bitte versuchen Sie es erneut.' }, 500);
  }

  const messages = {
    duplicate: 'Mit dieser E-Mail-Adresse wurde bereits eine Anmeldung vorgenommen.',
    too_many: 'Die gewünschte Platzanzahl überschreitet das Maximum pro Person.',
    closed: 'Die Anmeldung ist derzeit geschlossen.',
    full: 'Leider sind nicht mehr genügend Plätze frei.',
  };
  if (messages[r.status]) return json({ status: r.status, free: r.free, error: messages[r.status] }, 409);

  const full = { ...reg, id: r.id, status: r.status, ticket_code: r.ticket_code };
  // persönlicher Kalender-Link für den Knopf nach der Anmeldung (so sieht /admin, wer den Termin eingetragen hat)
  const calendarLink = r.status === 'confirmed' ? await calendarUrl(r.id, 'seite', { absolute: false }) : null;
  // Frage vorab gleich an die AskMeSomething-App weitergeben (Fehler dort stoppen die Anmeldung nicht)
  const asked = reg.questions ? forwardQuestion({ text: reg.questions, name: reg.name, ticket: r.ticket_code }) : null;
  try {
    // Nur die Mail an den Gast – keine Info-Mail ans Team (neue Anmeldungen stehen in /admin)
    await (r.status === 'confirmed' ? sendConfirmation(full) : sendWaitlist(full));
  } catch (e) {
    // Buchung ist gespeichert – Mail-Fehler nur loggen, Nachversand über /admin möglich
    console.error('Mailversand fehlgeschlagen', e);
    await asked;
    return json({ status: r.status, free: r.free, mailError: true, calendarUrl: calendarLink });
  }
  await asked;
  return json({ status: r.status, free: r.free, calendarUrl: calendarLink });
};

export const config = { path: '/api/register' };
