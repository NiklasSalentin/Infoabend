import nodemailer from 'nodemailer';
import { EVENT, siteUrl } from './event.mjs';
import { calendarUrl } from './links.mjs';

// Standard: Strato-Postfach info@baufinanz-dueren.de – in Netlify muss nur SMTP_PASS stehen
function smtpOptions() {
  const port = Number(process.env.SMTP_PORT || 465);
  if (!process.env.SMTP_PASS) throw new Error('SMTP_PASS fehlt in Netlify – Mails können nicht verschickt werden');
  return {
    host: process.env.SMTP_HOST || 'smtp.strato.de',
    port,
    secure: port === 465,
    auth: { user: process.env.SMTP_USER || EVENT.notifyEmail, pass: process.env.SMTP_PASS },
  };
}

let transport;
let testTransport;
/** Nur für Tests: Mails nicht verschicken, sondern an diesen Transport geben (z. B. nodemailer jsonTransport) */
export const useTestTransport = (t) => { testTransport = t; };
function smtp() {
  if (testTransport) return testTransport;
  if (!transport) transport = nodemailer.createTransport(smtpOptions());
  return transport;
}

/**
 * Eine Verbindung für viele Mails nacheinander (Erinnerungen) – schneller als je Mail neu anzumelden.
 * Nach dem Versand `close()` aufrufen.
 */
export function smtpPool() {
  if (testTransport) return { sendMail: (m) => testTransport.sendMail(m), close() {} };
  return nodemailer.createTransport({ ...smtpOptions(), pool: true, maxConnections: 1 });
}

const from = () => process.env.MAIL_FROM || `Baufinanz Düren <${EVENT.notifyEmail}>`;
export const esc = (s = '') =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

// Farben wie Plakat und Anmeldeseite
const C = { blue: '#323D8D', navy: '#1C2350', gold: '#D9B56C', orange: '#f0a63a', text: '#191919', muted: '#5a6585', light: '#F0F2F9' };
const FONT = "Raleway, 'Segoe UI', Arial, Helvetica, sans-serif";

// Termin als Kurzform wie auf dem Plakat: „Mittwoch“ + „09.12.2026“
const [, y, m, d] = EVENT.startUtc.match(/^(\d{4})(\d{2})(\d{2})/);
const weekday = EVENT.dateLabel.split(',')[0];
// Anrede für die Überschrift: Vorname („Maria Muster“ → „Maria“); bei Anrede/Titel/Initiale
// den ganzen Namen („Herr Müller“, „Dr. Weber“, „S. Salentin“ bleiben vollständig)
const firstName = (name) => {
  const full = String(name || '').trim().replace(/\s+/g, ' ');
  const first = full.split(' ')[0];
  const keepFull = /^(herr|frau|familie|fam\.?|dr\.?|prof\.?)$/i.test(first) || first.length <= 2 || first.endsWith('.');
  return esc(keepFull || !full.includes(' ') ? full : first);
};
const seatsText = (n) => `${n} ${n === 1 ? 'Platz' : 'Plätze'}`;

/**
 * Rahmen im Design von Plakat und Seite (Logo-Blau, Navy, Gold, Raleway) – Inhalt ist eine Bestätigung,
 * keine Kopie der Seite. Tabellen + Inline-Styles, damit es auch in Outlook/Gmail hält.
 */
function layout({ preheader, hero, body }) {
  const site = siteUrl();
  return `<!doctype html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light">
<style>
@font-face{font-family:Raleway;font-weight:400;src:url(${site}/assets/fonts/raleway-400.woff2) format('woff2')}
@font-face{font-family:Raleway;font-weight:600;src:url(${site}/assets/fonts/raleway-600.woff2) format('woff2')}
@font-face{font-family:Raleway;font-weight:700;src:url(${site}/assets/fonts/raleway-700.woff2) format('woff2')}
@media (max-width:620px){.px{padding-left:22px!important;padding-right:22px!important}.h1{font-size:30px!important}.date{font-size:38px!important}.btn{display:block!important;margin:0 0 10px!important;text-align:center!important}}
</style></head>
<body style="margin:0;padding:0;background:${C.light};font-family:${FONT};color:${C.text}">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">${preheader}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${C.light}"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px;border-radius:18px;overflow:hidden;background:#ffffff">
<tr><td class="px" style="background:${C.blue};padding:30px 40px 36px">
  <img src="${site}/assets/logo-weiss.png" width="170" alt="Baufinanz Düren" style="display:block;border:0;width:170px;height:auto">
  ${hero}
</td></tr>
<tr><td class="px" style="padding:32px 40px 10px;font-family:${FONT};font-size:16px;line-height:1.6;color:${C.text}">${body}</td></tr>
<tr><td class="px" style="background:${C.navy};padding:24px 40px;font-family:${FONT};font-size:13px;line-height:1.6;color:#b8c0e6">
  <strong style="color:#ffffff">${EVENT.organizer}</strong><br>
  ${EVENT.officeAddress} · <a href="tel:+491726075100" style="color:#b8c0e6">${EVENT.phone}</a> · <a href="mailto:${EVENT.notifyEmail}" style="color:#b8c0e6">${EVENT.notifyEmail}</a><br>
  <a href="${EVENT.imprintUrl}" style="color:#ffffff">Impressum</a> &nbsp;·&nbsp; <a href="${EVENT.privacyUrl}" style="color:#ffffff">Datenschutz</a>
</td></tr>
</table></td></tr></table></body></html>`;
}

const btn = (href, label, { bg = C.blue, color = '#ffffff' } = {}) =>
  `<a class="btn" href="${href}" style="display:inline-block;margin:0 8px 10px 0;padding:13px 24px;border-radius:999px;background:${bg};color:${color};font-family:${FONT};font-size:15px;font-weight:700;text-decoration:none">${label}</a>`;
const pill = (t) => `<span style="display:inline-block;padding:7px 16px;border-radius:999px;background:${C.gold};color:${C.navy};font-family:${FONT};font-size:14px;font-weight:700">${t}</span>`;
const heroTitle = (title, sub, line = `Infoabend „${EVENT.title}“`) => `
  <p style="margin:30px 0 14px">${pill(sub)}</p>
  <h1 class="h1" style="margin:0;color:#ffffff;font-family:${FONT};font-size:36px;line-height:1.15;font-weight:600;letter-spacing:-.5px">${title}</h1>
  <p style="margin:10px 0 0;color:#dfe3f5;font-family:${FONT};font-size:16px;line-height:1.5">${line}</p>`;
const label = (t) => `<p style="margin:0 0 2px;color:#b8c0e6;font-family:${FONT};font-size:12px;letter-spacing:2px;text-transform:uppercase">${t}</p>`;
const tip = (title, text) => `<tr><td width="28" style="padding:0 0 12px;vertical-align:top;color:${C.gold};font-size:18px;line-height:1.4">&#9679;</td>
  <td style="padding:0 0 12px;font-family:${FONT};font-size:15px;line-height:1.55"><strong>${title}</strong> – ${text}</td></tr>`;

// Bestätigungskarte (Navy, Gold-Datum) – wie das Datumsfeld auf Plakat und Seite; auch in den Erinnerungen
function seatCard(reg) {
  const companions = (reg.companions || []).filter(Boolean);
  return `
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:26px;background:${C.navy};border-radius:16px"><tr><td style="padding:22px 24px 8px">
    ${label('Reserviert für')}
    <p style="margin:0 0 14px;color:#ffffff;font-family:${FONT};font-size:19px;font-weight:700;line-height:1.35">${esc(reg.name)}
      <span style="font-weight:400;color:#b8c0e6"> · ${seatsText(reg.seats)}</span>
      ${companions.length ? `<br><span style="font-size:15px;font-weight:400;color:#dfe3f5">mit ${esc(companions.join(', '))}</span>` : ''}</p>
  </td></tr>
  <tr><td style="padding:0 24px"><div style="border-top:2px dashed #3a4378;height:0;line-height:0;font-size:0">&nbsp;</div></td></tr>
  <tr><td style="padding:16px 24px 22px">
    ${label(weekday)}
    <p class="date" style="margin:0 0 10px;color:${C.gold};font-family:${FONT};font-size:44px;line-height:1.1;font-weight:700">${d}.${m}.${y}</p>
    <p style="margin:0;color:#ffffff;font-family:${FONT};font-size:16px;line-height:1.6"><strong>Einlass ${EVENT.admission}</strong> · Beginn ${EVENT.start}<br>
      <strong>${EVENT.venue}</strong><br><span style="color:#b8c0e6">${EVENT.address}</span></p>
    <p style="margin:12px 0 0;font-family:${FONT};font-size:14px">
      <a href="${EVENT.mapsGoogle}" style="color:${C.gold};font-weight:700;text-decoration:none">Route mit Google Maps&nbsp;›</a>&nbsp;&nbsp;
      <a href="${EVENT.mapsApple}" style="color:${C.gold};font-weight:700;text-decoration:none">Apple Karten&nbsp;›</a></p>
  </td></tr></table>`;
}

export function confirmationHtml(reg, { calendarUrl: calUrl } = {}) {
  // Von der Warteliste nachgerückt? Dann beginnt die Mail mit der guten Nachricht
  const promoted = Boolean(reg.promoted_at);
  const card = seatCard(reg);

  return layout({
    preheader: `Ihr Platz ist reserviert: ${EVENT.dateLabel}, Einlass ${EVENT.admission}, ${EVENT.venue}.`,
    hero: heroTitle(`Herzlich willkommen, ${firstName(reg.name)}!`, promoted ? '✓ Platz frei geworden' : '✓ Anmeldung bestätigt',
      `Wir freuen uns, Sie beim Infoabend „${EVENT.title}“ begrüßen zu dürfen.`) + card,
    body: `
      <p style="margin:0 0 14px">Hallo ${esc(reg.name)},</p>
      <p style="margin:0 0 22px">${promoted
    ? 'gute Nachricht: Für Sie ist ein Platz frei geworden! Sie sind von der Warteliste nachgerückt – wir haben'
    : 'vielen Dank für Ihre Anmeldung! Wir haben'} <strong>${seatsText(reg.seats)}</strong> für Sie reserviert.
      Sie stehen mit Ihrem Namen auf unserer Gästeliste – ein Ticket brauchen Sie nicht.</p>

      <p style="margin:0">${btn(calUrl || siteUrl() + '/kalender', 'Termin in den Kalender eintragen')}</p>
      <p style="margin:0 0 26px;font-size:13px;color:${C.muted}">Für iPhone, Android, Outlook und Google – mit Adresse und Erinnerung am Vortag.</p>

      <p style="margin:0 0 12px;color:${C.blue};font-size:18px;font-weight:700">Gut zu wissen</p>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
        ${tip('Freie Platzwahl', `Einlass ab ${EVENT.admission}, los geht es um ${EVENT.start}.`)}
        ${tip('Parken', 'kostenlose Parkplätze direkt an der Festhalle.')}
        ${tip('Kostenlos', 'die Teilnahme kostet nichts.')}
        ${tip('Verhindert?', 'antworten Sie kurz auf diese E-Mail, dann geben wir Ihren Platz frei.')}
        ${reminderWhen() ? tip('Erinnerung', `wir erinnern Sie ${reminderWhen()} kurz per E-Mail an den Abend.`) : ''}
      </table>

      <p style="margin:14px 0 8px;color:${C.blue};font-size:18px;font-weight:700">Fotos, Video &amp; Ton am Abend</p>
      <p style="margin:0 0 10px">Am Infoabend fotografieren und filmen wir und zeichnen Ton auf – zum Beispiel die Vorträge.
      Die Aufnahmen nutzen wir für unsere Öffentlichkeitsarbeit, etwa auf unserer Website, in sozialen Netzwerken und in Drucksachen.
      Dabei können auch ${reg.seats > 1 ? 'Sie und Ihre Begleitung' : 'Sie'} als Teil des Publikums zu sehen oder zu hören sein.</p>
      <p style="margin:0 0 4px"><strong>Sie möchten nicht erkennbar zu sehen sein?</strong> Sagen Sie es uns einfach beim Einlass –
      oder antworten Sie kurz auf diese E-Mail.</p>
      <p style="margin:0;font-size:14px"><a href="${EVENT.privacyUrl}#aufnahmen" style="color:${C.blue};font-weight:700;text-decoration:none">Mehr dazu in den Datenschutzhinweisen&nbsp;›</a></p>

      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:18px 0 22px;background:${C.light};border-radius:14px"><tr><td style="padding:20px 22px;font-family:${FONT}">
        <p style="margin:0 0 12px;font-size:16px;line-height:1.5"><strong>Sie möchten schon vorher sprechen?</strong><br>
        <span style="color:${C.muted}">Wir nehmen uns gern Zeit für Ihre Finanzierung.</span></p>
        ${btn(EVENT.contactUrl, 'Persönliche Beratung buchen', { bg: C.orange, color: C.navy })}
      </td></tr></table>

      <p style="margin:0 0 26px">Wir freuen uns auf Sie!<br><strong>Ihr Team der Baufinanz Düren</strong></p>`,
  });
}

export async function sendConfirmation(reg) {
  await smtp().sendMail({
    from: from(),
    to: reg.email,
    replyTo: EVENT.notifyEmail,
    subject: reg.promoted_at ? 'Gute Nachricht: Ihr Sitzplatz ist gesichert!' : 'Ihr Sitzplatz ist gesichert!',
    html: confirmationHtml(reg, { calendarUrl: reg.id ? await calendarUrl(reg.id, 'mail') : null }),
  });
}

// Kurze Mail nach „Plätze ändern“ in /admin – nur die Änderung, nichts wiederholen (Wunsch Niklas).
// Beispiel: 2 → 3 Plätze → „Ein weiterer Platz für Sie“. Freigabe: event.mjs → mailStatus.aenderung
const seatChangeTitle = (diff) => (diff === 1 ? 'Ein weiterer Platz für Sie' : diff > 1 ? `${diff} weitere Plätze für Sie` : 'Ihre Anmeldung ist aktualisiert');
export const seatChangeSubject = (diff = 1) => `${seatChangeTitle(diff)} – Infoabend Baufinanz Düren`;

/** changedFrom = bisherige Platzzahl */
export function seatChangeHtml(reg, { changedFrom = reg.seats } = {}) {
  const diff = reg.seats - changedFrom;
  const companions = (reg.companions || []).filter(Boolean);
  const names = companions.length ? ` – für Sie mit ${esc(companions.join(', ').replace(/, ([^,]*)$/, ' und $1'))}` : '';
  const what = diff === 1 ? 'Ihrer Anmeldung einen weiteren Platz hinzugefügt'
    : diff > 1 ? `Ihrer Anmeldung ${diff} weitere Plätze hinzugefügt`
      : 'Ihre Anmeldung angepasst';
  return layout({
    preheader: `${seatChangeTitle(diff)}: jetzt ${seatsText(reg.seats)} beim Infoabend am ${EVENT.dateLabel}.`,
    hero: heroTitle(`${seatChangeTitle(diff)}, ${firstName(reg.name)}!`, diff > 0 ? '✓ Platz hinzugefügt' : '✓ Anmeldung aktualisiert',
      `Infoabend am ${EVENT.dateLabel} · ${EVENT.venue}`),
    body: `
      <p style="margin:0 0 14px">Hallo ${esc(reg.name)},</p>
      <p style="margin:0 0 22px">wir haben ${what}. Reserviert sind jetzt <strong>${seatsText(reg.seats)}</strong>${names}.</p>
      <p style="margin:0 0 26px">Wir freuen uns auf Sie!<br><strong>Ihr Team der Baufinanz Düren</strong></p>`,
  });
}

export async function sendSeatChange(reg, changedFrom) {
  await smtp().sendMail({
    from: from(),
    to: reg.email,
    replyTo: EVENT.notifyEmail,
    subject: seatChangeSubject(reg.seats - changedFrom),
    html: seatChangeHtml(reg, { changedFrom }),
  });
}

// z. B. „knapp eine Woche vorher“ – aus den Terminen in event.mjs; nur Erinnerungen, die noch kommen
// (wer sich nach dem 3.12. abends anmeldet, bekommt keine mehr → '' → Hinweis in der Bestätigung entfällt)
const reminderWhen = (now = new Date()) => EVENT.reminders.filter((r) => new Date(r.sendUtc) > now).map((r) => r.label.replace(/\s*\(.*\)$/, ''))
  .reduce((a, t, i, all) => (i === 0 ? t : `${a}${i === all.length - 1 ? ' und ' : ', '}${t}`), '');

// Texte je Erinnerung (Schlüssel wie in event.mjs → reminders)
const REMINDER_TEXT = {
  twoweeks: { title: 'Noch zwei Wochen', subject: 'In zwei Wochen', when: 'in <strong>zwei Wochen</strong> ist es so weit' },
  soon: { title: 'Nächsten Mittwoch ist es so weit', subject: 'Nächsten Mittwoch', when: '<strong>nächsten Mittwoch, 9. Dezember,</strong> ist es so weit' },
  week: { title: 'Nur noch eine Woche', subject: 'In einer Woche', when: 'in <strong>einer Woche</strong> ist es so weit' },
  day: { title: 'Morgen ist es so weit', subject: 'Morgen ist es so weit', when: '<strong>morgen</strong> ist es so weit' },
};
const reminderText = (stage) => REMINDER_TEXT[stage] || REMINDER_TEXT.week;

// Kasten „Zusatzinfo“ aus event.mjs (extra: { title, text }) – leer = kein Kasten
function extraBox(stage) {
  const extra = EVENT.reminders.find((r) => r.key === stage)?.extra;
  if (!extra?.text) return '';
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:6px 0 24px;background:${C.navy};border-radius:14px"><tr><td style="padding:20px 22px;font-family:${FONT}">
    <p style="margin:0 0 10px">${pill(esc(extra.title || 'Zusatzinfo'))}</p>
    <p style="margin:0;color:#ffffff;font-size:15px;line-height:1.6">${esc(extra.text).replace(/\n/g, '<br>')}</p>
  </td></tr></table>`;
}

/**
 * Erinnerungs-Mail an alle bestätigten Gäste (gehört zur Anmeldung). stage: Schlüssel aus event.mjs → reminders (zurzeit nur 'soon').
 * Bewusst kein Newsletter und keine Werbung (kein „Beratung buchen“) – nur die Erinnerung an den Abend
 * (plus ggf. kleine Zusatzinfo zum Abend aus event.mjs). Unten der Link zum Abbestellen.
 */
export function reminderHtml(reg, stage, { cancelUrl, unsubscribeUrl, calendarUrl: calUrl }) {
  const day = stage === 'day';
  const t = reminderText(stage);
  return layout({
    preheader: day
      ? `Morgen ist es so weit: Einlass ${EVENT.admission}, Beginn ${EVENT.start}, ${EVENT.venue}.`
      : `${t.subject}: ${EVENT.dateLabel}, Einlass ${EVENT.admission}, ${EVENT.venue}.`,
    hero: heroTitle(`${t.title}, ${firstName(reg.name)}!`,
      'Erinnerung', `Wir freuen uns, Sie beim Infoabend „${EVENT.title}“ begrüßen zu dürfen.`) + seatCard(reg),
    body: `
      <p style="margin:0 0 14px">Hallo ${esc(reg.name)},</p>
      <p style="margin:0 0 22px">${t.when}:
      Für Sie sind <strong>${seatsText(reg.seats)}</strong> reserviert. Sie stehen mit Ihrem Namen auf unserer Gästeliste –
      ein Ticket brauchen Sie nicht.</p>
      ${day ? '' : `<p style="margin:0">${btn(calUrl || siteUrl() + '/kalender', 'Termin in den Kalender eintragen')}</p>
      <p style="margin:0 0 26px;font-size:13px;color:${C.muted}">Für iPhone, Android, Outlook und Google – mit Adresse und Erinnerung am Vortag.</p>`}
      ${extraBox(stage)}
      <p style="margin:0 0 12px;color:${C.blue};font-size:18px;font-weight:700">Gut zu wissen</p>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
        ${tip('Freie Platzwahl', `Einlass ab ${EVENT.admission}, los geht es um ${EVENT.start}.`)}
        ${tip('Parken', 'kostenlose Parkplätze direkt an der Festhalle.')}
        ${tip('Kostenlos', 'die Teilnahme kostet nichts.')}
      </table>

      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:18px 0 22px;background:${C.light};border-radius:14px"><tr><td style="padding:20px 22px;font-family:${FONT}">
        <p style="margin:0 0 12px;font-size:16px;line-height:1.5"><strong>Sie können doch nicht kommen?</strong><br>
        <span style="color:${C.muted}">Dann geben Sie Ihren Platz mit einem Klick frei – so kann jemand von der Warteliste nachrücken.</span></p>
        ${btn(cancelUrl, 'Termin absagen', { bg: '#ffffff', color: C.blue })}
      </td></tr></table>

      <p style="margin:0 0 26px">Wir freuen uns auf Sie!<br><strong>Ihr Team der Baufinanz Düren</strong></p>
      <p style="margin:0 0 22px;font-size:13px;line-height:1.5;color:${C.muted}">Sie erhalten diese Erinnerung, weil Sie sich zum Infoabend
      angemeldet haben – kein Newsletter. Keine Erinnerungen mehr? <a href="${unsubscribeUrl}" style="color:${C.muted}">Hier abbestellen</a> –
      Ihr Platz bleibt reserviert.</p>`,
  });
}

export const reminderSubject = (stage) => `${reminderText(stage).subject}: Infoabend „${EVENT.title}“`;

/** Erinnerung verschicken – links = { cancelUrl, unsubscribeUrl }; `via` = smtpPool() (viele Mails nacheinander) */
export async function sendReminder(reg, stage, links, via = smtp(), to = reg.email) {
  await via.sendMail({
    from: from(),
    to,
    replyTo: EVENT.notifyEmail,
    subject: reminderSubject(stage),
    html: reminderHtml(reg, stage, links),
    // Abbestellen direkt im Mailprogramm (Gmail/Apple Mail zeigen dafür einen Knopf)
    list: { unsubscribe: { url: links.unsubscribeUrl, comment: 'Keine Erinnerungen mehr' } },
    headers: { 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' },
  });
}

// ---------------------------------------------------------------------------
// Kalender-Erinnerung (ENTWURF – Text noch nicht abgestimmt): geht nur per Knopf in /admin an bestätigte Gäste,
// die den Kalender-Knopf noch nicht genutzt haben. Freigabe: event.mjs → mailStatus.kalender = 'freigegeben'.
// ---------------------------------------------------------------------------
export const calendarReminderSubject = () => `Schon im Kalender? Infoabend am ${EVENT.dateLabel}`;

export function calendarReminderHtml(reg, { cancelUrl, unsubscribeUrl, calendarUrl: calUrl }) {
  return layout({
    preheader: `Damit der Abend nicht untergeht: Termin mit einem Klick eintragen – ${EVENT.dateLabel}, Einlass ${EVENT.admission}.`,
    hero: heroTitle(`Schon im Kalender, ${firstName(reg.name)}?`, 'Erinnerung',
      `Ihr Platz beim Infoabend „${EVENT.title}“ ist reserviert.`) + seatCard(reg),
    body: `
      <p style="margin:0 0 14px">Hallo ${esc(reg.name)},</p>
      <p style="margin:0 0 22px">für Sie sind <strong>${seatsText(reg.seats)}</strong> beim Infoabend reserviert. Damit der Termin
      im Alltag nicht untergeht, tragen Sie ihn am besten gleich in Ihren Kalender ein – mit einem Klick, inklusive Adresse
      und Erinnerung am Vortag.</p>
      <p style="margin:0">${btn(calUrl || siteUrl() + '/kalender', 'Termin in den Kalender eintragen')}</p>
      <p style="margin:0 0 26px;font-size:13px;color:${C.muted}">Für iPhone, Android, Outlook und Google.</p>

      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:6px 0 22px;background:${C.light};border-radius:14px"><tr><td style="padding:20px 22px;font-family:${FONT}">
        <p style="margin:0 0 12px;font-size:16px;line-height:1.5"><strong>Sie können doch nicht kommen?</strong><br>
        <span style="color:${C.muted}">Dann geben Sie Ihren Platz mit einem Klick frei – so kann jemand von der Warteliste nachrücken.</span></p>
        ${btn(cancelUrl, 'Termin absagen', { bg: '#ffffff', color: C.blue })}
      </td></tr></table>

      <p style="margin:0 0 26px">Wir freuen uns auf Sie!<br><strong>Ihr Team der Baufinanz Düren</strong></p>
      <p style="margin:0 0 22px;font-size:13px;line-height:1.5;color:${C.muted}">Sie erhalten diese Erinnerung, weil Sie sich zum Infoabend
      angemeldet haben – kein Newsletter. Keine Erinnerungen mehr? <a href="${unsubscribeUrl}" style="color:${C.muted}">Hier abbestellen</a> –
      Ihr Platz bleibt reserviert.</p>`,
  });
}

export async function sendCalendarReminder(reg, links, via = smtp(), to = reg.email) {
  await via.sendMail({
    from: from(),
    to,
    replyTo: EVENT.notifyEmail,
    subject: calendarReminderSubject(),
    html: calendarReminderHtml(reg, links),
    list: { unsubscribe: { url: links.unsubscribeUrl, comment: 'Keine Erinnerungen mehr' } },
    headers: { 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' },
  });
}

export const waitlistHtml = (reg) => layout({
  preheader: 'Der Infoabend ist ausgebucht – wir melden uns, sobald ein Platz frei wird.',
  hero: heroTitle(`Sie stehen auf der Warteliste, ${firstName(reg.name)}`, 'Warteliste'),
  body: `
    <p style="margin:0 0 14px">Hallo ${esc(reg.name)},</p>
    <p style="margin:0 0 14px">der Infoabend am <strong>${EVENT.dateLabel}</strong> ist aktuell ausgebucht. Wir haben Sie mit
    <strong>${seatsText(reg.seats)}</strong> auf die Warteliste gesetzt. Frei werdende Plätze vergeben wir in der Reihenfolge
    der Anmeldungen – sobald Sie an der Reihe sind, erhalten Sie Ihre Bestätigung per E-Mail.</p>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:22px 0 22px;background:${C.light};border-radius:14px"><tr><td style="padding:20px 22px;font-family:${FONT}">
      <p style="margin:0 0 12px;font-size:16px;line-height:1.5"><strong>Gern beraten wir Sie auch persönlich.</strong></p>
      ${btn(EVENT.contactUrl, 'Persönliche Beratung buchen', { bg: C.orange, color: C.navy })}
    </td></tr></table>
    <p style="margin:0 0 26px">Ihr Team der Baufinanz Düren</p>`,
});

export async function sendWaitlist(reg) {
  await smtp().sendMail({
    from: from(),
    to: reg.email,
    replyTo: EVENT.notifyEmail,
    subject: 'Sie stehen auf der Warteliste – Infoabend Baufinanz Düren',
    html: waitlistHtml(reg),
  });
}

// ---------------------------------------------------------------------------
// Vormerkung (Phase „vormerken“ in event.mjs, nach dem Abend): kurze Mail nach dem Eintragen – kein Termin,
// keine Plätze, kein Kalender. Freigabe: event.mjs → mailStatus.vormerkung (Vorschau in /admin).
// Beispiel: Maria Muster trägt sich ein → „Vielen Dank, Maria!“ … „Sobald Termin und Ort feststehen, bekommen Sie eine E-Mail.“
// ---------------------------------------------------------------------------
export const interestSubject = () => 'Sie sind vorgemerkt – der nächste Infoabend ist in Planung';

/** unsubscribeUrl = Link „Hier austragen“ (Vormerkung löschen, Seite /absagen) */
export function interestHtml(reg, { unsubscribeUrl }) {
  return layout({
    preheader: 'Der nächste Infoabend ist schon in Planung – wir informieren Sie, sobald der Termin feststeht.',
    hero: heroTitle(`Vielen Dank, ${firstName(reg.name)}!`, '✓ Vorgemerkt', `Der nächste Infoabend „${EVENT.title}“ ist schon in Planung.`),
    body: `
      <p style="margin:0 0 14px">Hallo ${esc(reg.name)},</p>
      <p style="margin:0 0 22px">schön, dass Sie dabei sein möchten! Wir planen gerade den nächsten Infoabend rund um Ihre Finanzierung –
      vom ersten Kontakt mit dem Makler bis zum Notartermin. <strong>Sobald Termin und Ort feststehen, bekommen Sie von uns eine
      E-Mail</strong> und können sich direkt Ihren Platz sichern.</p>

      <p style="margin:0 0 12px;color:${C.blue};font-size:18px;font-weight:700">Gut zu wissen</p>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
        ${tip('Kostenlos', 'die Teilnahme am Infoabend kostet nichts.')}
        ${tip('Kein Newsletter', 'Sie bekommen von uns nur die Info zum nächsten Termin – sonst nichts.')}
        ${tip('Fragen vorab?', 'antworten Sie einfach auf diese E-Mail.')}
      </table>

      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:18px 0 22px;background:${C.light};border-radius:14px"><tr><td style="padding:20px 22px;font-family:${FONT}">
        <p style="margin:0 0 12px;font-size:16px;line-height:1.5"><strong>Sie möchten nicht so lange warten?</strong><br>
        <span style="color:${C.muted}">Wir nehmen uns gern schon jetzt Zeit für Ihre Finanzierung.</span></p>
        ${btn(EVENT.contactUrl, 'Persönliche Beratung buchen', { bg: C.orange, color: C.navy })}
      </td></tr></table>

      <p style="margin:0 0 26px">Bis bald!<br><strong>Ihr Team der Baufinanz Düren</strong></p>
      <p style="margin:0 0 22px;font-size:13px;line-height:1.5;color:${C.muted}">Sie erhalten diese E-Mail, weil Sie sich auf
      ${siteUrl().replace(/^https?:\/\//, '')} für den nächsten Infoabend vorgemerkt haben. Doch keine Info gewünscht?
      <a href="${unsubscribeUrl}" style="color:${C.muted}">Hier austragen</a>.</p>`,
  });
}

export async function sendInterest(reg, links) {
  await smtp().sendMail({
    from: from(),
    to: reg.email,
    replyTo: EVENT.notifyEmail,
    subject: interestSubject(),
    html: interestHtml(reg, links),
    // Austragen direkt im Mailprogramm (Gmail/Apple Mail zeigen dafür einen Knopf) – führt auf /absagen
    list: { unsubscribe: { url: links.unsubscribeUrl, comment: 'Vormerkung löschen' } },
    headers: { 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' },
  });
}

// Abend-Zusammenfassung an info@ (statt einer Mail pro Anmeldung)
// Update-Mail zählt immer in PLÄTZEN (Anmelder + Begleitung), nicht in Anmeldungen/Personen
const sumSeats = (list) => list.reduce((a, r) => a + (r.seats || 0), 0);
const plaetze = (n) => `${n} ${n === 1 ? 'Platz' : 'Plätze'}`;
function digestSeats({ fresh = [], cancelled = [], promoted = [], changed = [], waitlist = [] }) {
  const bookedNew = sumSeats(fresh.filter((r) => r.status === 'confirmed'));
  const waitNew = sumSeats(fresh.filter((r) => r.status === 'waitlist'));
  // nachträglich geändert (nur bestätigte zählen als gebucht): + = nachgebucht, − = zurückgegeben
  const diff = changed.filter((r) => r.status === 'confirmed').map((r) => r.seats - r.seats_before);
  const added = diff.filter((n) => n > 0).reduce((a, n) => a + n, 0);
  const returned = -diff.filter((n) => n < 0).reduce((a, n) => a + n, 0);
  const parts = [
    bookedNew && `${plaetze(bookedNew)} neu gebucht`,
    waitNew && `${plaetze(waitNew)} neu auf der Warteliste`,
    cancelled.length && `${plaetze(sumSeats(cancelled))} abgesagt`,
    promoted.length && `${plaetze(sumSeats(promoted))} nachgerückt`,
    added && `${plaetze(added)} nachgebucht`,
    returned && `${plaetze(returned)} zurückgegeben`,
  ].filter(Boolean);
  return { bookedNew, waitSeats: sumSeats(waitlist), parts };
}

export function digestHtml({ fresh = [], cancelled = [], promoted = [], changed = [], status, waitlist, since }) {
  const n = fresh.length;
  const changes = n + cancelled.length + promoted.length + changed.length;
  const sinceText = new Date(since).toLocaleString('de-DE', { timeZone: 'Europe/Berlin', weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  const th = (t) => `<th style="text-align:left;padding:8px 10px;background:${C.light};color:${C.blue};font-size:13px">${t}</th>`;
  const td = (t) => `<td style="padding:8px 10px;border-bottom:1px solid #e3e7f3;font-size:14px;vertical-align:top">${t}</td>`;
  const stat = (num, text) => `<td width="33%" style="padding:14px 12px;background:${C.light};border-radius:12px;font-family:${FONT};vertical-align:top">
    <div style="color:${C.blue};font-size:28px;font-weight:700;line-height:1.1">${num}</div><div style="color:${C.muted};font-size:13px">${text}</div></td>`;
  const section = (title, head, rows, note = '') => `<tr><td style="padding:16px 28px 6px;font-family:${FONT}">
    <div style="color:${C.blue};font-size:16px;font-weight:700;margin-bottom:6px">${title}</div>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;font-family:${FONT}">
    <tr>${head.map(th).join('')}</tr>${rows}</table>${note ? `<div style="color:${C.muted};font-size:13px;margin-top:6px">${note}</div>` : ''}</td></tr>`;
  const person = (r) => `<strong>${esc(r.name)}</strong>${(r.companions || []).length ? `<br><span style="color:${C.muted}">mit ${esc(r.companions.join(', '))}</span>` : ''}`;
  const contact = (r) => `${esc(r.email)}<br>${esc(r.phone)}`;
  const freshRows = fresh.map((r) => `<tr>
    ${td(person(r) + (r.status === 'waitlist' ? ' <span style="color:#b26b00">(Warteliste)</span>' : ''))}
    ${td(r.seats)}${td(contact(r))}
    ${td(esc([r.street, r.zip, r.city].filter(Boolean).join(', ') || '–'))}
    ${td(esc(r.source || 'direkt'))}
    ${td(esc(r.questions || '–'))}</tr>`).join('');
  const cancelRows = cancelled.map((r) => `<tr>${td(person(r))}${td(r.seats)}${td(contact(r))}${td(r.cancelled_via === 'link' ? 'selbst (Link in der Mail)' : 'in der Verwaltung')}</tr>`).join('');
  const promoRows = promoted.map((r) => `<tr>${td(person(r))}${td(r.seats)}${td(contact(r))}</tr>`).join('');
  const changeRows = changed.map((r) => `<tr>${td(person(r) + (r.status === 'waitlist' ? ' <span style="color:#b26b00">(Warteliste)</span>' : ''))}
    ${td(`${r.seats_before} → <strong>${r.seats}</strong>`)}${td(contact(r))}</tr>`).join('');
  const sum = digestSeats({ fresh, cancelled, promoted, changed, waitlist });
  const headline = changes ? (sum.parts.join(' · ') || 'Plätze auf der Warteliste geändert') : 'Keine Änderungen';

  return `<!doctype html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;background:${C.light};font-family:${FONT};color:${C.text}">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="760" cellpadding="0" cellspacing="0" style="width:100%;max-width:760px;background:#fff;border-radius:16px;overflow:hidden">
<tr><td style="background:${C.blue};padding:22px 28px;color:#fff;font-family:${FONT}">
  <div style="font-size:13px;color:${C.gold};font-weight:700;letter-spacing:1px;text-transform:uppercase">Update zu den Anmeldungen</div>
  <div style="font-size:24px;font-weight:700;margin-top:4px">${headline}</div>
  <div style="font-size:14px;color:#dfe3f5;margin-top:2px">seit ${sinceText} Uhr</div>
</td></tr>
<tr><td style="padding:22px 28px 6px"><table role="presentation" width="100%" cellpadding="0" cellspacing="8"><tr>
  ${stat(status.booked, 'gebuchte Plätze')}${stat(sum.bookedNew, 'neu gebuchte Plätze')}${stat(sum.waitSeats, 'Plätze auf der Warteliste')}
</tr></table></td></tr>
${n ? section('Neue Anmeldungen', ['Name', 'Plätze', 'Kontakt', 'Adresse', 'Quelle', 'Fragen vorab'], freshRows) : ''}
${cancelled.length ? section('Absagen', ['Name', 'Plätze', 'Kontakt', 'abgesagt'], cancelRows, 'Die Plätze sind wieder frei; wer von der Warteliste nachgerückt ist, steht unten.') : ''}
${promoted.length ? section('Von der Warteliste nachgerückt', ['Name', 'Plätze', 'Kontakt'], promoRows) : ''}
${changed.length ? section('Plätze nachgebucht / geändert', ['Name', 'Plätze vorher → jetzt', 'Kontakt'], changeRows) : ''}
<tr><td style="padding:18px 28px 26px;font-family:${FONT};font-size:14px">
  <a href="${siteUrl()}/admin" style="display:inline-block;padding:11px 22px;border-radius:999px;background:${C.blue};color:#fff;font-weight:700;text-decoration:none">Alle Anmeldungen in der Verwaltung</a>
  <div style="color:${C.muted};font-size:12px;margin-top:14px">Empfänger, Häufigkeit und Uhrzeit dieser Mail stellen Sie in der Verwaltung unter „Update-Mail“ ein.</div>
</td></tr></table></td></tr></table></body></html>`;
}

export async function sendDigest(data) {
  const { parts } = digestSeats(data);
  await smtp().sendMail({
    from: from(),
    to: (data.recipients?.length ? data.recipients : [EVENT.notifyEmail]).join(', '),
    subject: `Infoabend: ${parts.length ? parts.join(', ') : 'keine Änderungen'} – ${data.status.booked} von ${data.status.total_seats} Plätzen belegt`,
    html: digestHtml(data),
  });
}

// ---------------------------------------------------------------------------
// Nachfass-Mails nach dem Abend (netlify/lib/followup.mjs): „Danke“ (+ Informationspaket) und „Schade“.
// Betreff, Überschrift und Text stellt Niklas in /admin ein. Platzhalter: {vorname}, {name}.
// Text: Leerzeile = neuer Absatz, einfacher Zeilenumbruch bleibt (z. B. „Herzliche Grüße⏎Ihr Team …“).
// ---------------------------------------------------------------------------
const fillIn = (text, reg) => esc(text)
  .replaceAll('{vorname}', firstName(reg.name))
  .replaceAll('{name}', esc(String(reg.name || '').trim()));
const paragraphs = (text, reg) => fillIn(text, reg).split(/\n{2,}/).map((p) => p.trim()).filter(Boolean)
  .map((p) => `<p style="margin:0 0 16px">${p.replace(/\n/g, '<br>')}</p>`).join('');

export const followupSubject = (s, reg) => String(s.subject || '').replaceAll('{vorname}', firstName(reg.name)).replaceAll('{name}', String(reg.name || '').trim());

// Alle Links mit Kampagnen-Kennung (Vorgabe D1/D2), z. B. https://kontakt.baufinanz-dueren.de/?utm_source=email&utm_campaign=infoabend-nachfass&utm_content=danke
const utm = (href, kind) => {
  const u = new URL(href);
  u.searchParams.set('utm_source', 'email');
  u.searchParams.set('utm_campaign', 'infoabend-nachfass');
  u.searchParams.set('utm_content', kind);
  return u.href;
};

/**
 * kind: 'danke' | 'schade'; s: { subject, title, text, pdf }; pdf: { name, size } oder null
 * Beispiel: followupHtml('danke', settings.danke, { name: 'Maria Muster' }, { pdf: { name: 'Infopaket.pdf' }, unsubscribeUrl: '#' })
 * Danke (D1): PDF-Download + „Jetzt Termin vereinbaren“; Schade (D2): PDF-Download + „Für den nächsten Infoabend 2027 vormerken“
 */
export function followupHtml(kind, s, reg, { pdf = null, unsubscribeUrl = '#' } = {}) {
  const site = siteUrl();
  let box = '';
  if (pdf) {
    const asLink = s.pdf !== 'anhang';
    box = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:6px 0 22px;background:${C.light};border-radius:14px"><tr><td style="padding:20px 22px;font-family:${FONT}">
      <p style="margin:0 0 ${asLink ? 12 : 0}px;font-size:16px;line-height:1.5"><strong>&#128206; ${kind === 'danke' ? 'Ihr Informationspaket' : 'Das Wichtigste vom Abend'}</strong><br>
      <span style="color:${C.muted}">${asLink ? 'Als PDF zum Ansehen und Speichern:' : `hängt als PDF an dieser E-Mail (${esc(pdf.name)})`}</span></p>
      ${asLink ? btn(utm(`${site}/infopaket`, kind), 'Informationspaket herunterladen') : ''}
    </td></tr></table>`;
  }
  const button = kind === 'schade'
    ? btn(utm(site + '/', kind), 'Für den nächsten Infoabend 2027 vormerken', { bg: C.orange, color: C.navy })
    : btn(utm(EVENT.contactUrl, kind), 'Jetzt Termin vereinbaren', { bg: C.orange, color: C.navy });
  return layout({
    preheader: esc(followupSubject(s, reg)),
    hero: heroTitle(fillIn(s.title, reg), kind === 'danke' ? '✓ Danke für Ihren Besuch' : 'Beim nächsten Mal?'),
    body: `${paragraphs(s.text, reg)}
      ${box}
      <p style="margin:0 0 22px">${button}</p>
      <p style="margin:0 0 22px;font-size:13px;line-height:1.5;color:${C.muted}">Sie erhalten diese einmalige E-Mail von der
      ${esc(EVENT.organizer)}, weil Sie sich für den Infoabend „${esc(EVENT.title)}“ angemeldet haben. Kein Newsletter.
      Keine E-Mails mehr von uns gewünscht? <a href="${unsubscribeUrl}" style="color:${C.muted}">Hier abmelden</a>.</p>`,
  });
}

/** Eine Nachfass-Mail verschicken. pdfFile = Pfad zur PDF (nur bei Einstellung „Anhang“ angehängt) */
export async function sendFollowup(kind, s, reg, { pdf = null, pdfFile = null, unsubscribeUrl = '', test = false } = {}, via = smtp()) {
  const attach = pdf && pdfFile && s.pdf === 'anhang';
  await via.sendMail({
    from: from(),
    to: reg.email,
    replyTo: EVENT.notifyEmail,
    subject: (test ? '[Test] ' : '') + followupSubject(s, reg),
    html: followupHtml(kind, s, reg, { pdf, unsubscribeUrl }),
    attachments: attach ? [{ filename: pdf.name, path: pdfFile, contentType: 'application/pdf' }] : [],
    // Abmelden direkt im Mailprogramm (Gmail/Apple Mail zeigen dafür einen Knopf)
    ...(unsubscribeUrl ? { list: { unsubscribe: { url: unsubscribeUrl, comment: 'Keine E-Mails mehr' } } } : {}),
    ...(unsubscribeUrl.startsWith('https:') ? { headers: { 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' } } : {}),
  });
}
