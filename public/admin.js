import { shownFree } from '/plaetze.js';

const $ = (s) => document.querySelector(s);
let pw = sessionStorage.getItem('adminPw') || '';
let data = null;

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const LABEL = { confirmed: 'Bestätigt', waitlist: 'Warteliste', cancelled: 'Storniert' };

async function api(method, body) {
  const res = await fetch('/api/admin', {
    method,
    headers: { authorization: 'Bearer ' + pw, 'content-type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json();
  if (res.status === 401) throw new Error('auth');
  if (!res.ok) throw new Error(json.error || 'Fehler');
  return json;
}

async function load() {
  try {
    data = await api('GET');
  } catch (e) {
    $('#login-err').textContent = e.message === 'auth' ? 'Falsches Passwort' : e.message;
    $('#login').hidden = false;
    $('#app').hidden = true;
    return;
  }
  sessionStorage.setItem('adminPw', pw);
  $('#login').hidden = true;
  $('#app').hidden = false;
  const s = data.status;
  $('#total').value = s.total_seats;
  $('#max').value = s.max_per_person;
  $('#open').checked = s.registration_open;
  $('#show-free').checked = s.show_free !== false;
  $('#display-batch').value = s.display_batch;
  $('#display-refill').value = s.display_refill;
  renderPreview();
  const wait = waitlist();
  $('#summary').textContent = `${s.booked} von ${s.total_seats} Plätzen belegt · ${s.free} frei (${s.show_free === false ? 'Seite zeigt keine Zahl' : `Seite zeigt: ${s.shown_free}${s.shown_released ? ', „weitere freigegeben“' : ''}`}) · ${s.attendees} Anmeldungen · ${wait.length} auf Warteliste (${wait.reduce((a, r) => a + r.seats, 0)} Plätze)`;

  const pending = data.registrations.filter((r) => r.invite_pending && r.status === 'confirmed');
  $('#pending').hidden = !pending.length;
  $('#pending-text').textContent = `${pending.length} nachgerückte ${pending.length === 1 ? 'Person hat' : 'Personen haben'} noch keine Einladungs-Mail bekommen.`;

  renderStats();
  renderAddresses();
  renderReminders();
  renderDigest();
  renderMails();
  renderFollowup();

  // Platz auf der Warteliste (1 = als Nächstes dran)
  renderRows();
}

// Erinnerungs-Mails: abbestellt? Was ist schon raus?
const day = (iso) => new Date(iso).toLocaleDateString('de-DE', { day: 'numeric', month: 'numeric' });
function reminderState(r) {
  if (r.reminder_optout_at) return `<span class="rem">✗ Erinnerung abbestellt (${day(r.reminder_optout_at)})</span>`;
  if (r.status !== 'confirmed' && !r.reminders_sent) return '';
  const sent = Object.values(r.reminders_sent || {}).map(day);
  return `<span class="rem on">✓ Erinnerung${sent.length ? ` · verschickt ${sent.join(', ')}` : ''}</span>`;
}

function renderReminders() {
  const rm = data.reminders;
  if (!rm) return;
  $('#rem-consent').textContent = rm.active;
  $('#rem-optout').textContent = rm.optout;
  $('#rem-self').textContent = rm.selfCancelled;
  $('#rem-stages').innerHTML = rm.stages.map((s) => `<tr><td>${esc(s.label)}${s.started ? '' : ' <span class="note">– geplant</span>'}</td>
    <td class="r">${s.sent}</td><td class="r">${s.open}${s.failed ? ` <span class="invite">(${s.failed} fehlgeschlagen)</span>` : ''}</td></tr>`).join('');
}

// Update-Mail zu den Anmeldungen: Empfänger, Häufigkeit, Uhrzeit, nur bei Änderungen
const WEEKDAYS = ['', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag'];
for (let h = 0; h < 24; h++) $('#digest-hour').add(new Option(`${String(h).padStart(2, '0')}:00 Uhr`, h));

function digestForm() {
  return {
    recipients: $('#digest-recipients').value, frequency: $('#digest-frequency').value,
    weekday: Number($('#digest-weekday').value), hour: Number($('#digest-hour').value), onlyChanges: $('#digest-only-changes').checked,
  };
}

function renderDigestNext() {
  const d = digestForm();
  $('#digest-weekday-wrap').hidden = d.frequency !== 'weekly';
  const time = `${String(d.hour).padStart(2, '0')}:00 Uhr`;
  const when = { daily: `jeden Tag um ${time}`, '2days': `alle 2 Tage um ${time}`, weekly: `jeden ${WEEKDAYS[d.weekday]} um ${time}` }[d.frequency];
  const last = data.digest?.lastAt ? ` · zuletzt geprüft: ${new Date(data.digest.lastAt).toLocaleString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })} Uhr` : '';
  $('#digest-next').textContent = d.frequency === 'off'
    ? 'Aus – es wird keine Update-Mail verschickt.'
    : `Kommt ${when}${d.onlyChanges ? ', aber nur wenn sich etwas geändert hat' : ''}${last}`;
}

function renderDigest() {
  const d = data.digest;
  if (!d) return;
  $('#digest-recipients').value = (d.recipients || []).join(', ');
  $('#digest-frequency').value = d.frequency;
  $('#digest-weekday').value = d.weekday;
  $('#digest-hour').value = d.hour;
  $('#digest-only-changes').checked = d.onlyChanges !== false;
  renderDigestNext();
}

for (const id of ['#digest-frequency', '#digest-weekday', '#digest-hour', '#digest-only-changes']) $(id).addEventListener('change', renderDigestNext);

$('#digest-save').onclick = async () => {
  try {
    const r = await api('POST', { action: 'digest-settings', ...digestForm() });
    data.digest = { ...data.digest, ...r.digest };
    renderDigest();
    alert('Gespeichert');
  } catch (e) { alert(e.message); }
};

$('#digest-test').onclick = async () => {
  const to = $('#digest-recipients').value.trim();
  if (!confirm(`Jetzt eine Update-Mail mit dem aktuellen Stand an die gespeicherten Empfänger schicken?\n\n(${to || 'keine Empfänger'})\n\nDer geplante Versand ändert sich dadurch nicht.`)) return;
  try { await api('POST', { action: 'digest' }); alert('Verschickt – bitte im Postfach nachsehen.'); } catch (e) { alert(e.message); }
};

// E-Mails ansehen (Vorschau aller Mails) + Kalender-Erinnerung
function renderMails() {
  const mails = data.mails || [];
  const isDraft = (key) => mails.find((m) => m.key === key)?.status === 'entwurf';
  $('#rem-draft').hidden = !mails.some((m) => m.key.startsWith('erinnerung-') && m.status === 'entwurf');
  $('#cal-draft').hidden = !isDraft('kalender');
  $('#cal-send').disabled = isDraft('kalender');
  const targets = data.registrations.filter((r) => r.status === 'confirmed' && !r.calendar_at && !r.reminder_optout_at && !r.calendar_reminder_at && !r.calendar_reminder_error);
  const got = data.registrations.filter((r) => r.calendar_reminder_at);
  const seatSum = (l) => l.reduce((a, r) => a + r.seats, 0);
  $('#cal-targets').textContent = `Würde jetzt gehen an: ${seatSum(targets)} Plätze (${targets.length} Anmeldungen)`
    + (got.length ? ` · schon bekommen: ${seatSum(got)} Plätze (${got.length} Anmeldungen)` : '');
  $('#mail-list').innerHTML = mails.map((m) => `<tr>
    <td><strong>${esc(m.name)}</strong></td><td>${esc(m.when)}</td>
    <td><span class="status-tag ${m.status}">${m.status === 'aktiv' ? 'aktiv' : 'Entwurf – wird nicht verschickt'}</span></td>
    <td><button data-preview="${esc(m.key)}">Ansehen</button></td></tr>`).join('');
}

$('#mail-list').onclick = async (e) => {
  const b = e.target.closest('button[data-preview]');
  if (!b) return;
  try {
    const p = await api('POST', { action: 'preview', key: b.dataset.preview });
    showMail(p);
  } catch (err) { alert(err.message); }
};

$('#cal-send').onclick = async () => {
  if (!confirm($('#cal-targets').textContent + '\n\nKalender-Erinnerung jetzt an diese Gäste verschicken?')) return;
  const btnEl = $('#cal-send');
  btnEl.disabled = true;
  let total = 0;
  let failed = 0;
  try {
    for (;;) {
      btnEl.textContent = `Wird verschickt … ${total}`;
      const r = await api('POST', { action: 'calendar-reminder' });
      total += r.sent; failed += r.failed;
      if (!r.open || (!r.sent && !r.failed)) break;
    }
    alert(`Verschickt: ${total}${failed ? ` · fehlgeschlagen: ${failed}` : ''}`);
  } catch (err) { alert(err.message); }
  btnEl.textContent = 'Jetzt verschicken';
  await load();
};

$('#reminder-test').onclick = async () => {
  const recipients = prompt('Alle Erinnerungen mit Beispiel-Gast „Maria Muster“ als Test schicken – an welche Adressen? (mehrere mit Komma trennen)', 'info@baufinanz-dueren.de');
  if (!recipients) return;
  try {
    const r = await api('POST', { action: 'reminder-test', recipients });
    alert(`Verschickt an ${(r.to || []).join(', ')} – bitte im Postfach nachsehen.`);
  } catch (e) { alert(e.message); }
};

// Warteliste in der Reihenfolge, in der nachgerückt wird (wer zuerst kam, ist zuerst dran)
const waitlist = (regs = data.registrations) => regs.filter((r) => r.status === 'waitlist')
  .sort((a, b) => a.created_at.localeCompare(b.created_at));

/**
 * Wer würde bei so vielen freien Plätzen nachrücken? (gleiche Regel wie netlify/lib/db.mjs fillFromWaitlist)
 * override = { id, seats }: so rechnen, als hätte dieser Eintrag schon die neue Platzzahl („Plätze ändern“)
 */
function wouldPromote(free, override = null) {
  const out = [];
  for (const r of waitlist()) {
    const seats = r.id === override?.id ? override.seats : r.seats;
    if (free <= 0) break;
    if (seats > free) continue;
    out.push(r);
    free -= seats;
  }
  return out;
}

// Beispiel-Zeile unter den Anzeige-Feldern – rechnet live mit, während man tippt
function renderPreview() {
  const total = Number($('#total').value) || 0;
  const batch = Number($('#display-batch').value) || 0;
  const refillAt = Number($('#display-refill').value) || 0;
  if (!batch || refillAt >= batch) {
    $('#display-preview').textContent = 'Aus – die Seite zeigt die echte Zahl der freien Plätze.'
      + (batch && refillAt >= batch ? ' („Nachschub“ muss kleiner sein als das Kontingent.)' : '');
    return;
  }
  const step = batch - refillAt;
  const points = [...new Set([0, 3, step - 1, step, 2 * step, total - 10, total - 3].filter((b) => b >= 0 && b < total))].sort((a, b) => a - b);
  $('#display-preview').textContent = 'Beispiel: ' + points.map((booked) => {
    const s = shownFree({ total, booked, batch, refillAt });
    return `${booked} belegt → Seite zeigt ${s.free}${s.released ? ' („weitere freigegeben“)' : ''}${s.free === total - booked ? ' (echte Zahl)' : ''}`;
  }).join(' · ');
}
for (const id of ['#total', '#display-batch', '#display-refill']) $(id).addEventListener('input', renderPreview);

/** Einladungs-Mails an Nachgerückte nacheinander verschicken (einzeln, damit nichts in eine Zeitüberschreitung läuft) */
async function sendInvites(ids) {
  let ok = 0;
  const failed = [];
  for (const [i, id] of ids.entries()) {
    $('#pending').hidden = false;
    $('#pending-text').textContent = `Einladungen werden verschickt … ${i + 1} von ${ids.length}`;
    try { await api('POST', { action: 'resend', id }); ok++; } catch (e) { failed.push(e.message); }
  }
  await load();
  alert(`${ok} Einladung${ok === 1 ? '' : 'en'} verschickt.` + (failed.length ? `\n\n${failed.length} fehlgeschlagen:\n${failed.join('\n')}` : ''));
}

$('#pending-send').onclick = () => {
  const ids = data.registrations.filter((r) => r.invite_pending && r.status === 'confirmed').map((r) => r.id);
  if (ids.length && confirm(`${ids.length} Einladung${ids.length === 1 ? '' : 'en'} jetzt per E-Mail verschicken?`)) sendInvites(ids);
};

// Besucherzähler: jede IP-Adresse einmal, gesamt und je Tag
function renderStats() {
  const st = data.stats;
  $('#st-registered').textContent = data.registrations.filter((r) => r.status !== 'cancelled').length;
  const empty = '<tr><td colspan="2" class="note">Noch keine Besucher</td></tr>';
  if (!st) {
    for (const id of ['#st-visitors', '#st-today']) $(id).textContent = '–';
    $('#st-days').innerHTML = empty;
    return;
  }
  const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' });
  const days = st.by_day || [];
  $('#st-visitors').textContent = st.visitors;
  $('#st-today').textContent = days.find((d) => d.day === today)?.visitors || 0;
  $('#st-days').innerHTML = days.length
    ? days.map((d) => `<tr><td>${new Date(d.day + 'T12:00:00').toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit' })}</td><td class="r">${d.visitors}</td></tr>`).join('')
    : empty;
}

// Adressliste: nur vollständige Adressen, ohne stornierte
const withAddress = () => data.registrations.filter((r) => r.status !== 'cancelled' && r.street && r.zip && r.city);

function renderAddresses() {
  const list = withAddress();
  $('#addr-rows').innerHTML = list.length
    ? list.map((r) => `<tr><td>${esc(r.name)}</td><td>${esc(r.street)}</td><td>${esc(r.zip)}</td><td>${esc(r.city)}</td><td>${esc(r.email)}</td><td>${esc(r.phone)}</td><td>${new Date(r.created_at).toLocaleDateString('de-DE')}</td></tr>`).join('')
    : '<tr><td colspan="7" class="note">Noch keine vollständigen Adressen</td></tr>';
}

function download(name, cols, rows) {
  const cell = (v) => '"' + String(Array.isArray(v) ? v.join(', ') : v ?? '').replace(/"/g, '""') + '"';
  const csv = '\ufeff' + [cols.map(([, h]) => h).join(';'), ...rows.map((r) => cols.map(([c]) => cell(r[c])).join(';'))].join('\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
  a.download = name;
  a.click();
}

$('#reset-stats').onclick = async () => {
  if (!confirm('Besucherzahl auf null setzen? Sinnvoll z. B. nach eigenen Tests vor dem Start. Anmeldungen bleiben erhalten.')) return;
  try { await api('POST', { action: 'reset-stats' }); await load(); } catch (e) { alert(e.message); }
};

$('#purge').onclick = async () => {
  const word = prompt('Wirklich ALLE Anmeldungen endgültig löschen? Das lässt sich nicht rückgängig machen.\n\nZur Bestätigung LÖSCHEN eingeben:');
  if (word === null) return;
  try { await api('POST', { action: 'purge', confirm: word.trim().toUpperCase() }); await load(); alert('Gelöscht'); } catch (e) { alert(e.message); }
};

$('#csv-addr').onclick = () => download('adressen-infoabend.csv',
  [['name', 'Name'], ['street', 'Straße und Nr.'], ['zip', 'PLZ'], ['city', 'Ort'], ['email', 'E-Mail'], ['phone', 'Telefon']],
  withAddress());

$('#login-btn').onclick = () => { pw = $('#pw').value; load(); };
$('#pw').onkeydown = (e) => { if (e.key === 'Enter') $('#login-btn').click(); };

$('#save').onclick = async () => {
  const total = Number($('#total').value);
  const next = wouldPromote(total - data.status.booked);
  if (next.length && !confirm(`Durch die neue Platzzahl ${next.length === 1 ? 'rückt 1 Person' : `rücken ${next.length} Personen`} von der Warteliste nach `
    + `(${next.map((r) => r.name).join(', ')}) und ${next.length === 1 ? 'bekommt' : 'bekommen'} eine Einladung per E-Mail.\n\nSpeichern?`)) return;
  try {
    const r = await api('POST', {
      action: 'settings', totalSeats: $('#total').value, maxPerPerson: $('#max').value, open: $('#open').checked,
      displayBatch: $('#display-batch').value, displayRefill: $('#display-refill').value, showFree: $('#show-free').checked,
    });
    if (r.promoted?.length) return sendInvites(r.promoted);
    await load();
    alert('Gespeichert');
  } catch (e) { alert(e.message); }
};

$('#rows').onclick = async (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  const reg = data.registrations.find((r) => r.id === b.dataset.id);
  if (b.dataset.a === 'seats') return openSeatDialog(reg);
  // Stornieren einer bestätigten Anmeldung: wer rückt dafür von der Warteliste nach?
  const next = b.dataset.a === 'cancel' && reg?.status === 'confirmed' ? wouldPromote(data.status.free + reg.seats) : [];
  const msg = {
    promote: 'Diese Person vor allen anderen auf der Warteliste nachrücken lassen und Einladung senden?',
    cancel: 'Anmeldung stornieren? Die Plätze werden wieder frei.'
      + (next.length ? `\n\nDafür ${next.length === 1 ? 'rückt' : 'rücken'} von der Warteliste nach: ${next.map((r) => r.name).join(', ')} (${next.length === 1 ? 'bekommt' : 'bekommen'} eine Einladung per E-Mail).` : ''),
    resend: 'Einladung erneut senden?',
    'reminder-off': 'Diese Person bekommt keine Erinnerungs-Mails mehr (z. B. weil sie es telefonisch gewünscht hat). Fortfahren?',
    delete: 'Stornierte Anmeldung endgültig löschen? Das lässt sich nicht rückgängig machen.',
  };
  if (!confirm(msg[b.dataset.a])) return;
  try {
    const r = await api('POST', { action: b.dataset.a, id: b.dataset.id });
    if (r.promoted?.length) return sendInvites(r.promoted);
    await load();
  } catch (err) { alert(err.message); }
};

// Anmeldeliste (mit Kalender-Spalte und Filter „ohne Kalendereintrag“)
function renderRows() {
  const rank = new Map(waitlist().map((r, i) => [r.id, i + 1]));
  // Kalender-Knopf: wer hat den Termin über den persönlichen Knopf eingetragen? (Zählung in Plätzen)
  const confirmedRegs = data.registrations.filter((r) => r.status === 'confirmed');
  const withCal = confirmedRegs.filter((r) => r.calendar_at);
  const noCal = confirmedRegs.filter((r) => !r.calendar_at);
  const seatSum = (l) => l.reduce((a, r) => a + r.seats, 0);
  $('#cal-summary').textContent = `Kalender-Knopf genutzt: ${seatSum(withCal)} Plätze (${withCal.length} Anmeldungen) · `
    + `ohne Kalendereintrag: ${seatSum(noCal)} Plätze (${noCal.length} Anmeldungen)`;
  const onlyNoCal = $('#cal-filter').checked;
  const VIA = { mail: 'Bestätigungs-Mail', seite: 'nach der Anmeldung', erinnerung: 'Erinnerungs-Mail' };
  const calCell = (r) => r.status !== 'confirmed' ? ''
    : r.calendar_at
      ? `<span title="über ${VIA[r.calendar_via] || 'Knopf'}${r.calendar_clicks > 1 ? `, ${r.calendar_clicks}× geklickt` : ''}">📅 ${new Date(r.calendar_at).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' })}</span>`
      : '<span class="invite">nicht eingetragen</span>';

  $('#rows').innerHTML = data.registrations.filter((r) => !onlyNoCal || (r.status === 'confirmed' && !r.calendar_at)).map((r) => `
    <tr>
      <td><span class="tag ${r.status}">${LABEL[r.status]}${rank.has(r.id) ? ` ${rank.get(r.id)}.` : ''}</span>
        ${r.promoted_at && r.status === 'confirmed' ? `<br><span class="invite">nachgerückt${r.invite_pending ? ' · Einladung offen' : ''}</span>` : ''}
        ${r.cancelled_via === 'link' ? '<br><span class="invite">selbst abgesagt</span>' : ''}</td>
      <td>${new Date(r.created_at).toLocaleString('de-DE')}</td>
      <td>${esc(r.name)}</td>
      <td>${esc(r.email)}<br>${esc(r.phone)}<br>${reminderState(r)}</td>
      <td>${r.seats}${seatChangeNote(r)}</td>
      <td>${esc(r.companions.join(', '))}</td>
      <td>${esc([r.street, r.zip, r.city].filter(Boolean).join(', '))}${r.address_consent ? '<br>✓ Post' : ''}</td>
      <td>${esc(r.questions)}</td>
      <td>${esc(r.source || 'direkt')}</td>
      <td>${calCell(r)}</td>
      <td>
        ${r.status !== 'cancelled' ? `<button data-a="seats" data-id="${r.id}">Plätze ändern</button>` : ''}
        ${r.status === 'waitlist' ? `<button data-a="promote" data-id="${r.id}">Nachrücken</button>` : ''}
        ${r.status === 'confirmed' ? `<button data-a="resend" data-id="${r.id}">Mail erneut</button>` : ''}
        ${!r.reminder_optout_at && r.status === 'confirmed' ? `<button data-a="reminder-off" data-id="${r.id}">Erinnerung aus</button>` : ''}
        ${r.status !== 'cancelled' ? `<button data-a="cancel" data-id="${r.id}">Stornieren</button>` : `<button data-a="delete" data-id="${r.id}">Löschen</button>`}
      </td>
    </tr>`).join('');
}

$('#cal-filter').addEventListener('change', () => renderRows());

// ---------------------------------------------------------------------------
// Plätze ändern / nachbuchen – z. B. Gast ruft an: „Mein Bruder kommt auch mit“ → 2 statt 1 Platz
// ---------------------------------------------------------------------------
const plaetze = (n) => `${n} ${n === 1 ? 'Platz' : 'Plätze'}`;

// kleiner Vermerk unter der Platzzahl: „geändert: 2 → 3 (30.10.)“
function seatChangeNote(r) {
  const ch = r.seat_changes || [];
  if (!ch.length) return '';
  const all = ch.map((c) => `${day(c.at)}: ${c.from} → ${c.to}`).join('\n');
  return `<br><span class="seat-change" title="${esc(all)}">geändert: ${ch[0].from} → ${r.seats} (${day(ch.at(-1).at)})</span>`;
}

let seatReg = null;
const seatCount = () => Math.min(20, Math.max(1, Number.parseInt($('#seat-count').value, 10) || 1));
const companionInputs = () => [...document.querySelectorAll('#seat-companions input')];

function openSeatDialog(reg) {
  if (!reg) return;
  seatReg = reg;
  $('#seat-who').textContent = `${reg.name} · ${LABEL[reg.status]} · bisher ${plaetze(reg.seats)}`;
  $('#seat-count').value = reg.seats;
  renderSeatFields(reg.companions || []);
  // Mail an den Gast nur bei bestätigten – und erst, wenn der Text freigegeben ist (event.mjs → mailStatus.aenderung)
  const released = (data.mails || []).find((m) => m.key === 'aenderung')?.status === 'aktiv';
  $('#seat-notify-wrap').hidden = reg.status !== 'confirmed';
  $('#seat-notify').checked = released;
  $('#seat-notify').disabled = !released;
  $('#seat-notify-note').textContent = released
    ? 'Kurze Mail „Ein weiterer Platz für Sie“ mit der neuen Platzzahl und den Namen.'
    : 'Die Mail „Platz hinzugefügt“ ist noch ein Entwurf (Ansehen: unten bei „E-Mails ansehen“). '
      + 'Bis zur Freigabe nach dem Speichern „Mail erneut“ drücken – das schickt die normale Bestätigung mit der neuen Platzzahl.';
  $('#seat-dialog').showModal();
}

// Namensfelder für die Begleitung (Plätze − 1) – Eingetipptes bleibt beim Ändern der Zahl erhalten
function renderSeatFields(names = companionInputs().map((i) => i.value)) {
  const n = seatCount();
  $('#seat-companions').innerHTML = Array.from({ length: n - 1 }, (_, i) => `<label>Begleitung ${i + 1} – Name (optional)
    <input type="text" maxlength="120" value="${esc(names[i] || '')}"></label>`).join('');
  renderSeatCheck();
}

// Was passiert beim Speichern? Rechnet live mit (in Plätzen)
function renderSeatCheck() {
  const n = seatCount();
  const diff = n - seatReg.seats;
  const free = data.status.free;
  const out = [];
  let cls = '';
  if (seatReg.status === 'confirmed') {
    if (diff > free) {
      cls = 'bad';
      out.push(`Nicht genug frei: ${plaetze(free)} frei, ${diff} gebraucht. Erst oben „Plätze gesamt“ erhöhen.`);
    } else if (diff > 0) {
      out.push(`${diff} ${diff === 1 ? 'Platz' : 'Plätze'} nachbuchen → ${plaetze(n)}. ${free - diff ? `Danach noch ${plaetze(free - diff)} frei.` : 'Danach ist alles belegt.'}`);
    } else if (diff < 0) {
      const next = wouldPromote(free - diff);
      out.push(`${plaetze(-diff)} werden frei → ${plaetze(n)}.`
        + (next.length ? ` Dafür ${next.length === 1 ? 'rückt' : 'rücken'} von der Warteliste nach: ${next.map((r) => r.name).join(', ')} (Einladung per E-Mail).` : ''));
    } else out.push(`Platzzahl bleibt bei ${n} – nur die Namen werden gespeichert.`);
  } else {
    const self = wouldPromote(free, { id: seatReg.id, seats: n }).some((r) => r.id === seatReg.id);
    out.push(self
      ? `Mit ${plaetze(n)} passt diese Anmeldung in die freien Plätze und rückt sofort nach (Einladung per E-Mail).`
      : `Bleibt auf der Warteliste an derselben Stelle – jetzt mit ${plaetze(n)}.`);
  }
  if (n > data.status.max_per_person && cls !== 'bad') {
    cls = 'warn';
    out.push(`Mehr als das Maximum pro Person (${data.status.max_per_person}) – hier in der Verwaltung erlaubt.`);
  }
  $('#seat-check').className = cls;
  $('#seat-check').textContent = out.join(' ');
  $('#seat-save').disabled = cls === 'bad';
}

$('#seat-count').addEventListener('input', () => renderSeatFields());
$('#seat-minus').onclick = () => { $('#seat-count').value = seatCount() - 1; renderSeatFields(); };
$('#seat-plus').onclick = () => { $('#seat-count').value = seatCount() + 1; renderSeatFields(); };
$('#seat-cancel').onclick = () => $('#seat-dialog').close();

$('#seat-save').onclick = async () => {
  const btnEl = $('#seat-save');
  btnEl.disabled = true;
  try {
    const r = await api('POST', {
      action: 'seats', id: seatReg.id, seats: seatCount(),
      companions: companionInputs().map((i) => i.value), notify: $('#seat-notify').checked && !$('#seat-notify-wrap').hidden,
    });
    $('#seat-dialog').close();
    if (r.mailError) alert(r.mailError);
    if (r.promoted?.length) return sendInvites(r.promoted);
    await load();
    alert(r.unchanged ? 'Nichts geändert.' : `Gespeichert.${r.mailed ? ' Die Mail an den Gast ist raus.' : ''}`);
  } catch (err) {
    alert(err.message);
  } finally {
    btnEl.disabled = false;
  }
};

$('#csv').onclick = () => {
  const cols = ['status', 'created_at', 'name', 'email', 'phone', 'seats', 'companions', 'street', 'zip', 'city', 'address_consent', 'questions', 'source',
    'reminder_optout_at', 'cancelled_via', 'calendar_at', 'calendar_via'];
  const cell = (v) => '"' + String(Array.isArray(v) ? v.join(', ') : v ?? '').replace(/"/g, '""') + '"';
  const csv = '﻿' + [cols.join(';'), ...data.registrations.map((r) => cols.map((c) => cell(r[c])).join(';'))].join('\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
  a.download = 'anmeldungen-infoabend.csv';
  a.click();
};

if (pw) load();

// ---------------------------------------------------------------------------
// Reiter oben: ein Bereich zur Zeit; die Adresse merkt sich den Reiter (z. B. /admin#nachher)
// ---------------------------------------------------------------------------
function showTab() {
  const tabs = [...document.querySelectorAll('section.tab')].map((t) => t.dataset.tab);
  const cur = tabs.includes(location.hash.slice(1)) ? location.hash.slice(1) : tabs[0];
  for (const t of document.querySelectorAll('section.tab')) t.hidden = t.dataset.tab !== cur;
  for (const a of document.querySelectorAll('#tabs a')) a.classList.toggle('on', a.getAttribute('href') === '#' + cur);
}
window.addEventListener('hashchange', showTab);
showTab();

// Vorschau einer Mail im Fenster (E-Mails ansehen + Nach dem Abend)
function showMail(p) {
  $('#mail-subject').textContent = p.subject;
  $('#mail-frame').srcdoc = p.html;
  $('#mail-dialog').showModal();
}
$('#mail-close').onclick = () => $('#mail-dialog').close();

// ---------------------------------------------------------------------------
// Nach dem Abend: Anwesenheitsliste, Informationspaket (PDF), Danke-/Schade-Mail (netlify/lib/followup.mjs)
// ---------------------------------------------------------------------------
const STATE = {
  offen: 'bekommt sie', verschickt: 'verschickt', abbestellt: 'keine Mail (Erinnerungen abbestellt)',
  'keine-email': 'keine Mail (E-Mail fehlt)', 'nicht-angemeldet': 'keine Mail (nicht angemeldet)', doppelt: 'doppelt in der Liste', fehlgeschlagen: 'fehlgeschlagen',
};
const MAIL_NAME = { danke: 'Danke-Mail', schade: 'Schade-Mail' };
const mb = (n) => `${(n / 1048576).toFixed(1).replace('.', ',')} MB`;
const dateTime = (iso) => new Date(iso).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });

function renderFollowup() {
  const f = data.followup;
  if (!f) return;
  // Liste
  const l = f.list;
  $('#fu-draft').hidden = f.released;
  $('#att-summary').textContent = l
    ? `Hochgeladen: ${l.fileName || 'Liste'} (${dateTime(l.uploadedAt)}) · ${l.rows} Personen: ${l.present} waren da, ${l.absent} nicht da`
      + (l.matched ? ` · ${l.matched} E-Mail${l.matched === 1 ? '' : 's'} per Name aus den Anmeldungen ergänzt` : '')
    : 'Noch keine Liste hochgeladen.';
  $('#att-details').hidden = !l;
  renderAttendanceRows();
  // PDF
  $('#pdf-state').textContent = f.pdf ? `✓ ${f.pdf.name} (${mb(f.pdf.size)}, hochgeladen ${dateTime(f.pdf.uploadedAt)})` : 'Noch kein PDF hochgeladen – ohne PDF können die Mails nicht verschickt werden.';
  $('#pdf-label').firstChild.textContent = f.pdf ? 'Anderes PDF hochladen …' : 'PDF hochladen …';
  $('#pdf-open').hidden = !f.pdf;
  $('#pdf-delete').hidden = !f.pdf;
  // Mails
  for (const box of document.querySelectorAll('.followup')) {
    const kind = box.dataset.kind;
    const s = f.settings[kind];
    const c = f[kind];
    for (const el of box.querySelectorAll('[data-f]')) if (document.activeElement !== el) el.value = s[el.dataset.f] || '';
    for (const r of box.querySelectorAll('[data-pdfmode]')) r.checked = r.value === (s.pdf || 'link');
    box.querySelector('[data-count="open"]').textContent = l ? c.open : '–';
    box.querySelector('[data-count="sent"]').textContent = c.sent;
    box.querySelector('[data-count="skip"]').textContent = l ? c.optout + c.noEmail + c.notRegistered : '–';
    const send = box.querySelector('[data-do="send"]');
    send.disabled = !f.released || !c.open || !f.pdf;
    send.title = !f.released ? 'Noch Entwurf – erst nach Alexanders OK' : !f.pdf ? 'Erst das PDF hochladen' : '';
    send.textContent = c.open ? `An ${c.open} verschicken …` : 'An alle verschicken …';
    let retry = box.querySelector('[data-do="retry"]');
    if (c.failed && !retry) {
      retry = Object.assign(document.createElement('button'), { className: 'btn btn-outline', type: 'button' });
      retry.dataset.do = 'retry';
      box.querySelector('.followup-buttons').append(retry);
    }
    if (retry) { retry.hidden = !c.failed; retry.textContent = `${c.failed} fehlgeschlagene erneut versuchen`; }
  }
}

function renderAttendanceRows() {
  const people = data.followup?.people || [];
  const onlySkipped = $('#att-filter').checked;
  $('#att-rows').innerHTML = people.filter((p) => !onlySkipped || !['offen', 'verschickt'].includes(p.state)).map((p) => `<tr>
    <td>${esc(p.name)}</td><td>${esc(p.email || '–')}${p.matched ? ' <span class="note">(aus Anmeldung)</span>' : ''}</td>
    <td>${p.present ? '✓ da' : '✗ nicht da'}</td>
    <td>${MAIL_NAME[p.kind]}: <span class="st ${p.state}" title="${esc(p.error || '')}">${STATE[p.state]}${p.at ? ` ${day(p.at)}` : ''}</span></td></tr>`).join('')
    || '<tr><td colspan="4" class="note">Niemand.</td></tr>';
}
$('#att-filter').onchange = renderAttendanceRows;

function followupForm(box) {
  const out = { kind: box.dataset.kind };
  for (const el of box.querySelectorAll('[data-f]')) out[el.dataset.f] = el.value;
  const mode = box.querySelector('[data-pdfmode]:checked');
  if (mode) out.pdf = mode.value;
  return out;
}

for (const box of document.querySelectorAll('.followup')) {
  box.querySelector('.followup-buttons').onclick = async (e) => {
    const b = e.target.closest('button[data-do]');
    if (!b) return;
    const kind = box.dataset.kind;
    const form = followupForm(box);
    try {
      if (b.dataset.do === 'save') {
        data.followup = (await api('POST', { action: 'followup-save', ...form })).followup;
        renderFollowup();
        alert('Gespeichert');
      } else if (b.dataset.do === 'preview') {
        showMail(await api('POST', { action: 'followup-preview', ...form }));
      } else if (b.dataset.do === 'test') {
        const to = prompt(`${MAIL_NAME[kind]} als Test mit Beispiel-Gast „Maria Muster“ schicken – an welche Adresse?\n(Es werden die GESPEICHERTEN Texte verwendet. Vor dem Versand: Testmail an Alexander.)`, 'info@baufinanz-dueren.de');
        if (!to) return;
        const r = await api('POST', { action: 'followup-test', kind, to });
        alert(`Verschickt an ${r.to} – bitte im Postfach nachsehen.`);
      } else if (b.dataset.do === 'retry') {
        data.followup = (await api('POST', { action: 'followup-retry', kind })).followup;
        renderFollowup();
      } else if (b.dataset.do === 'send') {
        await sendFollowupAll(box, b);
      }
    } catch (err) { alert(err.message); }
  };
}

async function sendFollowupAll(box, btnEl) {
  const kind = box.dataset.kind;
  const saved = data.followup.settings[kind];
  const form = followupForm(box);
  if (['subject', 'title', 'text', 'pdf'].some((k) => form[k] !== undefined && form[k] !== (saved[k] || ''))) {
    alert('Bitte erst „Speichern“ drücken – es gibt ungespeicherte Änderungen am Text.');
    return;
  }
  const c = data.followup[kind];
  if (!confirm(`${MAIL_NAME[kind]} jetzt an ${c.open} ${c.open === 1 ? 'Person' : 'Personen'} verschicken?\n\nBetreff: ${saved.subject}\n\nDas lässt sich nicht rückgängig machen. Tipp: vorher „Test an mich“.`)) return;
  btnEl.disabled = true;
  let total = 0;
  let failed = 0;
  try {
    for (;;) {
      btnEl.textContent = `Wird verschickt … ${total}`;
      const r = await api('POST', { action: 'followup-send', kind });
      total += r.sent; failed += r.failed;
      if (!r.open || (!r.sent && !r.failed) || r.failed >= 3) break;
    }
    alert(`Verschickt: ${total}${failed ? ` · fehlgeschlagen: ${failed}` : ''}`);
  } catch (err) { alert(err.message); }
  await load();
}

// PDF hochladen (als Base64 im JSON – höchstens 10 MB)
$('#pdf-file').onchange = async (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  if (file.size > 10 * 1048576) { alert(`Die PDF ist ${mb(file.size)} groß – höchstens 10 MB. Bitte verkleinern (z. B. „PDF komprimieren“).`); return; }
  const dataUrl = await new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = no; r.readAsDataURL(file); });
  $('#pdf-state').textContent = 'Wird hochgeladen …';
  try {
    data.followup = (await api('POST', { action: 'pdf-upload', name: file.name, data: String(dataUrl).split(',')[1] })).followup;
  } catch (err) { alert(err.message); }
  renderFollowup();
};
$('#pdf-delete').onclick = async () => {
  if (!confirm('Informationspaket löschen?')) return;
  try { data.followup = (await api('POST', { action: 'pdf-delete' })).followup; } catch (err) { alert(err.message); }
  renderFollowup();
};

// Liste zum Abhaken (CSV für Excel) – Spalte „Anwesend“ leer, vor Ort mit x füllen
$('#att-template').onclick = () => {
  const regs = data.registrations.filter((r) => r.status !== 'cancelled').sort((a, b) => a.name.localeCompare(b.name, 'de'));
  download('anwesenheit-infoabend.csv', [['name', 'Name'], ['email', 'E-Mail'], ['seats', 'Plätze'], ['companions', 'Begleitung'], ['anwesend', 'Anwesend']],
    regs.map((r) => ({ ...r, companions: (r.companions || []).join(', '), anwesend: '' })));
};

// Anwesenheitsliste hochladen: im Browser lesen (CSV oder Excel), Spalten erkennen, Vorschau bestätigen, Zeilen schicken
$('#att-file').onchange = async (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  try {
    const table = /\.xlsx$/i.test(file.name) ? await readXlsx(file) : parseCsv(await readText(file));
    const rows = attendanceRows(table);
    const present = rows.filter((r) => r.present).length;
    const noMail = rows.filter((r) => !r.email).length;
    if (!confirm(`${file.name}: ${rows.length} Personen erkannt – ${present} waren da, ${rows.length - present} nicht da`
      + `${noMail ? `\n${noMail} ohne E-Mail (suche ich per Name in den Anmeldungen)` : ''}.\n\nBeispiel: ${rows.slice(0, 3).map((r) => `${r.name || r.email} – ${r.present ? 'da' : 'nicht da'}`).join(' · ')}`
      + `\n\nListe so übernehmen? (Eine vorher hochgeladene Liste wird ersetzt. Es wird noch nichts verschickt.)`)) return;
    data.followup = (await api('POST', { action: 'attendance', fileName: file.name, rows })).followup;
    renderFollowup();
  } catch (err) { alert(err.message); }
};

async function readText(file) {
  const buf = new Uint8Array(await file.arrayBuffer());
  try { return new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch { return new TextDecoder('windows-1252').decode(buf); } // ältere Excel-CSV
}

/** CSV mit ; , oder Tab, Anführungszeichen wie Excel → [[zelle, …], …] */
function parseCsv(text) {
  text = text.replace(/^﻿/, '');
  // Trennzeichen aus den ersten Zeilen bestimmen (eine Titelzeile ohne Trennzeichen darf nicht entscheiden)
  const head = text.split('\n').slice(0, 10);
  const score = (sep) => Math.max(...head.map((l) => l.split(sep).length));
  const sep = [';', '\t', ','].sort((a, b) => score(b) - score(a))[0];
  const rows = [];
  let row = [''];
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"' && text[i + 1] === '"') { row[row.length - 1] += '"'; i++; } else if (ch === '"') q = false; else row[row.length - 1] += ch;
    } else if (ch === '"') q = true;
    else if (ch === sep) row.push('');
    else if (ch === '\n') { rows.push(row); row = ['']; } else if (ch !== '\r') row[row.length - 1] += ch;
  }
  rows.push(row);
  return rows.filter((r) => r.some((c) => c.trim()));
}

/** Erstes Blatt einer Excel-Datei (.xlsx = ZIP mit XML) → [[zelle, …], …] – ohne Zusatz-Bibliothek */
async function readXlsx(file) {
  const buf = new Uint8Array(await file.arrayBuffer());
  const dv = new DataView(buf.buffer);
  let eocd = buf.length - 22;
  while (eocd >= 0 && dv.getUint32(eocd, true) !== 0x06054b50) eocd--;
  if (eocd < 0) throw new Error('Die Excel-Datei lässt sich nicht lesen – bitte in Excel „Speichern unter → CSV“ wählen.');
  const files = {};
  let p = dv.getUint32(eocd + 16, true);
  for (let n = dv.getUint16(eocd + 10, true); n > 0; n--) {
    const method = dv.getUint16(p + 10, true);
    const size = dv.getUint32(p + 20, true);
    const nameLen = dv.getUint16(p + 28, true);
    const extra = dv.getUint16(p + 30, true);
    const comment = dv.getUint16(p + 32, true);
    const local = dv.getUint32(p + 42, true);
    const name = new TextDecoder().decode(buf.subarray(p + 46, p + 46 + nameLen));
    files[name] = { method, size, local };
    p += 46 + nameLen + extra + comment;
  }
  const read = async (name) => {
    const f = files[name];
    if (!f) return null;
    const start = f.local + 30 + dv.getUint16(f.local + 26, true) + dv.getUint16(f.local + 28, true);
    const raw = buf.subarray(start, start + f.size);
    const bytes = f.method === 0 ? raw : new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
    return new DOMParser().parseFromString(new TextDecoder().decode(bytes), 'application/xml');
  };
  const shared = [...((await read('xl/sharedStrings.xml'))?.getElementsByTagName('si') || [])]
    .map((si) => [...si.getElementsByTagName('t')].map((t) => t.textContent).join(''));
  const sheetName = Object.keys(files).filter((n) => /^xl\/worksheets\/sheet\d+\.xml$/.test(n)).sort()[0];
  const sheet = await read(sheetName);
  if (!sheet) throw new Error('In der Excel-Datei wurde kein Tabellenblatt gefunden.');
  const col = (ref) => [...ref.replace(/\d+/g, '')].reduce((a, ch) => a * 26 + ch.charCodeAt(0) - 64, 0) - 1;
  return [...sheet.getElementsByTagName('row')].map((r) => {
    const out = [];
    for (const c of r.getElementsByTagName('c')) {
      const v = c.getElementsByTagName('v')[0]?.textContent ?? '';
      const t = c.getAttribute('t');
      out[col(c.getAttribute('r') || 'A')] = t === 's' ? shared[Number(v)] ?? '' : t === 'inlineStr' ? c.textContent : t === 'b' ? (v === '1' ? 'x' : '') : v;
    }
    return Array.from(out, (x) => x ?? '');
  }).filter((r) => r.some((c) => String(c).trim()));
}

/**
 * Spalten erkennen: Name (oder Vorname + Nachname), E-Mail, Anwesend.
 * Anwesend = x, ja, 1, ✓, wahr …; leer/nein/0 = nicht da.
 */
function attendanceRows(table) {
  const norm = (s) => String(s || '').toLowerCase().replace(/[^a-zäöüß]/g, '');
  // Überschriften-Zeile = erste Zeile mit einer Spalte „Anwesend“ (o. Ä.) – eine Titelzeile darüber („… Mailversand“) wird übersprungen
  const HERE = /^(anwesen|da$|warda|erschienen|teilgenommen|teilnahme|abgehakt|check|eingecheckt)/;
  let h = table.findIndex((r) => r.some((c) => HERE.test(norm(c))));
  if (h < 0) h = table.findIndex((r) => r.some((c) => /mail|name/.test(norm(c))));
  if (h < 0) throw new Error('Keine Überschriften gefunden. Die erste Zeile braucht z. B. „Name“, „E-Mail“ und „Anwesend“.');
  const head = table[h].map(norm);
  const find = (re) => head.findIndex((c) => re.test(c));
  const iMail = find(/mail/);
  const iFirst = find(/^vorname/);
  const iLast = find(/^(nach|familien|zu)name/);
  const iName = find(/^(name|namen|gast|gaeste|gäste|teilnehmer|person|anmelder)/);
  const iHere = find(HERE);
  if (iHere < 0) throw new Error('Spalte „Anwesend“ nicht gefunden. Bitte eine Spalte „Anwesend“ ergänzen: x = war da, leer = nicht da.');
  if (iName < 0 && iFirst < 0 && iLast < 0 && iMail < 0) throw new Error('Spalte „Name“ oder „E-Mail“ nicht gefunden.');
  const YES = /^(x|ja|j|yes|y|1|wahr|true|da|anwesend|ok|✓|✔|☑|✅)$/i;
  // Anwesend: „x“/„ja“/✓, eine Zahl > 0 (Anzahl Personen, z. B. „2“ = mit Begleitung da) oder „Da gewesen“; „0“/leer/„Nicht da“ = nicht da
  const isPresent = (v) => {
    const t = String(v ?? '').trim();
    if (!t || /nicht|nein|^no$|^n$|gefehlt|abgesagt|fehlt/i.test(t)) return false;
    if (/^\d+([.,]\d+)?$/.test(t)) return Number(t.replace(',', '.')) > 0;
    return YES.test(t) || /gewesen|anwesend|^da\b/i.test(t);
  };
  // Spalte „Mail-Gruppe“ o. Ä. („Da gewesen“ / „Nicht da“) hat Vorrang vor „Anwesend“
  const iGroup = find(/gruppe/);
  const EMAIL = /[^\s@,;<>"']+@[^\s@,;<>"']+\.[a-z]{2,}/i;
  return table.slice(h + 1).map((r) => {
    const cell = (i) => (i >= 0 ? String(r[i] ?? '').trim() : '');
    const name = iName >= 0 ? cell(iName) : [cell(iFirst), cell(iLast)].filter(Boolean).join(' ');
    // E-Mail aus der Spalte – oder, falls die anders heißt, aus irgendeiner Zelle der Zeile, die wie eine E-Mail aussieht
    const email = (cell(iMail).match(EMAIL) || r.map((c) => String(c ?? '').match(EMAIL)).find(Boolean) || [''])[0].replace(/^mailto:/i, '');
    return { name, email, present: isPresent(iGroup >= 0 && cell(iGroup) ? cell(iGroup) : cell(iHere)) };
  }).filter((r) => r.name || r.email);
}
