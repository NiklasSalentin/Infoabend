// Nachfass-Mails nach dem Abend (/admin → Reiter „Nach dem Abend“):
//
//   • „Danke“  – an alle, die laut Anwesenheitsliste DA waren, mit dem Informationspaket (PDF)
//   • „Schade“ – an alle, die laut Anwesenheitsliste NICHT da waren („vielleicht beim nächsten Mal“)
//
// Wer da war, steht NICHT in der Anmeldeliste, sondern in der Liste, die vor Ort abgehakt und danach in /admin
// hochgeladen wird (CSV oder Excel). Beispiel:
//
//   Name;E-Mail;Anwesend
//   Maria Muster;maria@example.de;x        → bekommt „Danke“ + PDF
//   Jan Beispiel;jan@example.de;           → bekommt „Schade“
//   Familie Schmitz;;x                     → E-Mail fehlt → wird per Name in den Anmeldungen gesucht
//
// Texte (Betreff, Überschrift, Text) stellt Niklas in /admin ein – gespeichert als notes/followup-settings.
// Wer eine Mail schon bekommen hat, bekommt sie nicht noch einmal (notes/followup-sent).
// Vorgaben Aufgabenliste 11.12. (D1/D2): nur an Angemeldete (E-Mail muss in den Anmeldungen stehen), Abmeldelink in
// jeder Mail, Links mit utm_source=email&utm_campaign=infoabend-nachfass, keine Zinsversprechen, kein Zeitdruck,
// erst Testmail an Alexander – Versand gesperrt, bis event.mjs → mailStatus.nachfass 'freigegeben' ist.
// Wer die Erinnerungen abbestellt (oder sich über den Link in dieser Mail abgemeldet) hat, bekommt keine Nachfass-Mail.
// Das PDF liegt als Datei in DATA_DIR/files/infopaket.pdf (Coolify-Volume /data), Angaben dazu in notes/infopaket.
import { mkdirSync, writeFileSync, existsSync, unlinkSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import { listRegistrations, readNote, writeNote } from './db.mjs';
import { sendFollowup, smtpPool } from './mail.mjs';
import { EVENT } from './event.mjs';
import { reminderLinks } from './reminders.mjs';

export const released = () => EVENT.mailStatus?.nachfass === 'freigegeben';

export const KINDS = ['danke', 'schade'];
export const PDF_MAX_BYTES = 10 * 1024 * 1024; // größer kommt per Mail oft nicht an
const EMAIL_RE = /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/;

export const FOLLOWUP_DEFAULTS = {
  danke: {
    subject: 'Danke für Ihren Besuch – Ihr Informationspaket zum Infoabend',
    title: 'Schön, dass Sie da waren, {vorname}!',
    text: `Hallo {name},

vielen Dank, dass Sie beim Infoabend „${EVENT.title}“ dabei waren! Wir hoffen, Sie konnten viele Antworten und Anregungen mitnehmen.

Unten finden Sie unser Informationspaket zum Herunterladen – mit allen wichtigen Infos des Abends zum Nachlesen.

Sie haben noch Fragen oder möchten Ihre Finanzierung konkret durchrechnen? Antworten Sie einfach auf diese E-Mail oder vereinbaren Sie direkt einen Termin.

Herzliche Grüße
Ihr Team der Baufinanz Düren`,
    pdf: 'link', // 'link' = Knopf „Informationspaket herunterladen“ (Vorgabe D1) | 'anhang' = PDF hängt an der Mail
  },
  schade: {
    subject: 'Schade, dass es nicht geklappt hat – Infoabend Baufinanz Düren',
    title: 'Wir haben Sie vermisst, {vorname}!',
    text: `Hallo {name},

schade, dass Sie beim Infoabend am ${EVENT.dateLabel.replace(/^\w+, /, '')} nicht dabei sein konnten – wir hätten uns gefreut!

Damit Sie trotzdem informiert sind, finden Sie unten schon mal das Wichtigste vom Abend zum Herunterladen.

Der nächste Infoabend ist schon in Planung. Vielleicht klappt es ja beim nächsten Mal: Merken Sie sich jetzt vor – wir schreiben Sie an, sobald der Termin feststeht.

Herzliche Grüße
Ihr Team der Baufinanz Düren`,
    pdf: 'link',
  },
};

// ---------------------------------------------------------------------------
// Einstellungen (Texte)
// ---------------------------------------------------------------------------
export async function followupSettings() {
  const saved = await readNote('followup-settings');
  return Object.fromEntries(KINDS.map((k) => [k, { ...FOLLOWUP_DEFAULTS[k], ...(saved[k] || {}) }]));
}

const clean = (v, max) => String(v ?? '').replace(/\r\n/g, '\n').trim().slice(0, max);

/** Text einer Mail aus /admin prüfen und speichern. Leere Felder = Standardtext. */
export async function saveFollowupSettings(kind, input) {
  if (!KINDS.includes(kind)) throw new Error('Unbekannte Mail');
  const saved = await readNote('followup-settings');
  const next = {
    subject: clean(input.subject, 200) || FOLLOWUP_DEFAULTS[kind].subject,
    title: clean(input.title, 120) || FOLLOWUP_DEFAULTS[kind].title,
    text: clean(input.text, 5000) || FOLLOWUP_DEFAULTS[kind].text,
  };
  next.pdf = input.pdf === 'anhang' ? 'anhang' : 'link';
  await writeNote('followup-settings', { ...saved, [kind]: next });
  return (await followupSettings())[kind];
}

// ---------------------------------------------------------------------------
// Informationspaket (PDF)
// ---------------------------------------------------------------------------
function filesDir() {
  if (!process.env.DATA_DIR) throw new Error('PDF-Upload geht nur auf dem eigenen Server (DATA_DIR fehlt)');
  return join(process.env.DATA_DIR, 'files');
}
export const pdfPath = () => join(filesDir(), 'infopaket.pdf');

/** Angaben zum hochgeladenen PDF oder null: { name, size, uploadedAt } */
export async function pdfInfo() {
  const info = await readNote('infopaket');
  if (!info.name) return null;
  try { if (!existsSync(pdfPath())) return null; } catch { return null; }
  return info;
}

/** PDF aus /admin speichern (kommt als Base64). Ersetzt ein vorhandenes. */
export async function savePdf(name, base64) {
  const buf = Buffer.from(String(base64 || ''), 'base64');
  if (!buf.length) throw new Error('Die Datei ist leer');
  if (buf.subarray(0, 5).toString('latin1') !== '%PDF-') throw new Error('Das ist keine PDF-Datei');
  if (buf.length > PDF_MAX_BYTES) throw new Error(`Die PDF ist ${(buf.length / 1048576).toFixed(1)} MB groß – höchstens 10 MB, sonst kommt die Mail oft nicht an. Bitte verkleinern (z. B. „PDF komprimieren“).`);
  mkdirSync(filesDir(), { recursive: true });
  const tmp = pdfPath() + '.tmp';
  writeFileSync(tmp, buf);
  renameSync(tmp, pdfPath()); // erst komplett schreiben, dann austauschen
  const fileName = clean(name, 120).replace(/[^\wäöüÄÖÜß .()+-]/g, '_') || 'Informationspaket.pdf';
  const info = { name: fileName.toLowerCase().endsWith('.pdf') ? fileName : fileName + '.pdf', size: buf.length, uploadedAt: new Date().toISOString() };
  await writeNote('infopaket', info);
  return info;
}

export async function deletePdf() {
  if (existsSync(pdfPath())) unlinkSync(pdfPath());
  await writeNote('infopaket', {});
}

// ---------------------------------------------------------------------------
// Anwesenheitsliste
// ---------------------------------------------------------------------------
const norm = (s) => String(s || '').toLowerCase().replace(/ß/g, 'ss').normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
// Name unabhängig von der Reihenfolge: „Bolender Sergei“ = „Sergei Bolender“, „Groß, Michaela“ = „Michaela Gross“
const nameKey = (s) => norm(s).split(' ').filter((w) => w.length > 1 && !/^(herr|frau|dr|prof|familie|fam)$/.test(w)).sort().join(' ');

/**
 * Fehlende E-Mails per Name aus den Anmeldungen ergänzen – passiert beim Anzeigen/Verschicken, nicht beim Hochladen,
 * damit Verbesserungen hier auch für eine schon hochgeladene Liste gelten.
 * Nur eindeutige Treffer: Gibt es den Namen zweimal in den Anmeldungen, bleibt die E-Mail leer.
 */
function fillEmails(rows, regs) {
  const byName = new Map();
  for (const r of regs.filter((x) => x.status !== 'cancelled')) {
    const k = nameKey(r.name);
    if (k) byName.set(k, byName.has(k) ? null : r);
  }
  return rows.map((row) => {
    if (row.email) return { ...row, matched: false };
    const r = byName.get(nameKey(row.name));
    return r?.email ? { ...row, email: String(r.email).toLowerCase(), matched: true } : { ...row, matched: false };
  });
}

/**
 * Liste aus /admin (im Browser schon aus CSV/Excel gelesen) prüfen und speichern.
 * rows: [{ name, email, present }] – fehlt die E-Mail, wird sie später per Name in den Anmeldungen gesucht.
 */
export async function saveAttendance(fileName, rows) {
  if (!Array.isArray(rows) || !rows.length) throw new Error('Die Liste ist leer');
  if (rows.length > 2000) throw new Error('Höchstens 2000 Zeilen');
  const out = rows.map((row) => {
    const name = clean(row.name, 120);
    const email = clean(row.email, 200).toLowerCase();
    return { name, email: EMAIL_RE.test(email) ? email : '', present: row.present === true };
  }).filter((r) => r.name || r.email);
  const list = { fileName: clean(fileName, 120), uploadedAt: new Date().toISOString(), rows: out };
  await writeNote('attendance', list);
  return list;
}

export const readAttendance = async () => {
  const a = await readNote('attendance');
  return a.rows ? a : null;
};

/**
 * Wer bekommt welche Mail? Vergleicht jede Zeile der Liste mit den Anmeldungen:
 * wer dort Erinnerungen abbestellt hat, bekommt keine Nachfass-Mail.
 * Ergebnis: { list, people: [{ name, email, present, matched, state }], danke: { due, sent, … }, schade: { … } }
 * state: 'offen' | 'verschickt' | 'fehlgeschlagen' | 'abbestellt' | 'keine-email' | 'doppelt'
 * – steht jemand doppelt in der Liste (gleiche E-Mail), bekommt er nur eine Mail; „da“ gewinnt.
 */
export async function followupTargets() {
  const [list, sentLog, regs] = await Promise.all([readAttendance(), readNote('followup-sent'), listRegistrations()]);
  const optout = new Set(regs.filter((r) => r.reminder_optout_at).map((r) => String(r.email).toLowerCase()));
  // nur an Angemeldete (Vorgabe D1/D2): E-Mail → Anmeldung (nicht storniert), für den persönlichen Abmeldelink
  const regByEmail = new Map(regs.filter((r) => r.status !== 'cancelled').map((r) => [String(r.email).toLowerCase(), r]));
  const result = Object.fromEntries(KINDS.map((k) => [k, { due: [], sent: 0, failed: 0, noEmail: 0, optout: 0, notRegistered: 0 }]));
  if (!list) return { list: null, people: [], ...result };
  list.rows = fillEmails(list.rows, regs);
  const presentEmails = new Set(list.rows.filter((r) => r.present && r.email).map((r) => r.email));
  const seen = new Set();
  const people = list.rows.map((r) => {
    const kind = r.present ? 'danke' : 'schade';
    const t = result[kind];
    const row = { ...r, kind };
    if (!r.email) { t.noEmail++; return { ...row, state: 'keine-email' }; }
    if ((!r.present && presentEmails.has(r.email)) || seen.has(r.email)) return { ...row, state: 'doppelt' };
    seen.add(r.email);
    if (optout.has(r.email)) { t.optout++; return { ...row, state: 'abbestellt' }; }
    // Die hochgeladene Liste zählt (Niklas, 14.12.): auch wer nicht in den Anmeldungen auf diesem Server steht, bekommt die Mail
    const reg = regByEmail.get(r.email);
    const log = sentLog[kind]?.[r.email];
    if (log?.at) { t.sent++; return { ...row, state: 'verschickt', at: log.at }; }
    if (log?.error) { t.failed++; return { ...row, state: 'fehlgeschlagen', error: log.error }; }
    t.due.push({ ...r, id: reg?.id || null });
    return { ...row, state: 'offen' };
  });
  return { list, people, ...result };
}

/** Übersicht für /admin */
export async function followupOverview() {
  const [settings, pdf, t] = await Promise.all([followupSettings(), pdfInfo(), followupTargets()]);
  const counts = (k) => ({ open: t[k].due.length, sent: t[k].sent, failed: t[k].failed, noEmail: t[k].noEmail, optout: t[k].optout, notRegistered: t[k].notRegistered });
  return {
    settings, pdf, released: released(),
    list: t.list ? {
      fileName: t.list.fileName, uploadedAt: t.list.uploadedAt, rows: t.list.rows.length,
      present: t.list.rows.filter((r) => r.present).length, absent: t.list.rows.filter((r) => !r.present).length,
      matched: t.list.rows.filter((r) => r.matched).length,
    } : null,
    people: t.people,
    danke: counts('danke'), schade: counts('schade'),
  };
}

/**
 * Versand aus /admin – in Portionen (so viele wie in budgetMs passen), /admin ruft erneut auf, bis open = 0.
 * Ergebnis: { sent, failed, open }
 */
export async function runFollowup(kind, { budgetMs = 7000 } = {}) {
  if (!KINDS.includes(kind)) throw new Error('Unbekannte Mail');
  if (!released()) throw new Error('Noch Entwurf: Die Nachfass-Mails gehen erst raus, wenn Alexander die Testmail abgesegnet hat (Freigabe in event.mjs → mailStatus.nachfass).');
  const [settings, pdf, t] = await Promise.all([followupSettings(), pdfInfo(), followupTargets()]);
  if (!t.list) throw new Error('Bitte zuerst die Anwesenheitsliste hochladen');
  if (!pdf) throw new Error('Bitte zuerst das Informationspaket (PDF) hochladen');
  const started = Date.now();
  const pool = smtpPool();
  let sent = 0;
  let failed = 0;
  try {
    for (const r of t[kind].due) {
      if (Date.now() - started > budgetMs) break;
      try {
        // Abmeldelink: mit Anmeldung die Seite /erinnerung-abbestellen, ohne Anmeldung eine Mail an info@
        const unsubscribeUrl = r.id ? (await reminderLinks(r.id)).unsubscribeUrl + '&art=nachfass'
          : `mailto:${EVENT.notifyEmail}?subject=${encodeURIComponent('Keine E-Mails mehr')}`;
        await sendFollowup(kind, settings[kind], r, { pdf, pdfFile: pdfPath(), unsubscribeUrl }, pool);
        await logSent(kind, r.email);
        sent++;
      } catch (e) {
        console.error(`Nachfass-Mail ${kind} an ${r.email} fehlgeschlagen`, e);
        await logSent(kind, r.email, e.message || String(e));
        if (++failed >= 3) break;
      }
    }
  } finally {
    pool.close();
  }
  return { sent, failed, open: (await followupTargets())[kind].due.length };
}

async function logSent(kind, email, error = null) {
  const log = await readNote('followup-sent');
  log[kind] = { ...(log[kind] || {}), [email]: error ? { error, tried: new Date().toISOString() } : { at: new Date().toISOString() } };
  await writeNote('followup-sent', log);
}

/** Fehlgeschlagene noch einmal versuchen: Fehler-Vermerke löschen */
export async function retryFailed(kind) {
  const log = await readNote('followup-sent');
  log[kind] = Object.fromEntries(Object.entries(log[kind] || {}).filter(([, v]) => v.at));
  await writeNote('followup-sent', log);
}

/** Test aus /admin: Mail mit Beispiel-Gast an die eingegebene Adresse – mit den eingestellten Texten */
export async function sendFollowupTest(kind, to) {
  if (!KINDS.includes(kind)) throw new Error('Unbekannte Mail');
  const addr = String(to || '').trim().toLowerCase();
  if (!EMAIL_RE.test(addr)) throw new Error('Bitte eine gültige E-Mail-Adresse eingeben');
  const [settings, pdf] = await Promise.all([followupSettings(), pdfInfo()]);
  // Abmeldelink der Test-Mail zeigt die echte Seite, ändert aber nichts (id 'test')
  const { unsubscribeUrl } = await reminderLinks('test');
  await sendFollowup(kind, settings[kind], { name: 'Maria Muster', email: addr },
    { pdf, pdfFile: pdf ? pdfPath() : null, unsubscribeUrl: unsubscribeUrl + '&art=nachfass', test: true });
  return addr;
}

/** Zum Löschen nach der Speicherfrist (Knopf „Alle Anmeldungen löschen“): Liste + Versand-Vermerke */
export async function purgeFollowup() {
  await writeNote('attendance', {});
  await writeNote('followup-sent', {});
}
