// Umzug der Anmeldungen von Netlify auf den eigenen Server (Coolify).
// Läuft IM Coolify-Container (Coolify → Anwendung → Terminal):
//
//   node scripts/umzug.mjs                                    nur kopieren (zum Ausprobieren, beliebig oft mit --ueberschreiben)
//   node scripts/umzug.mjs --fertig https://neu.example.de    kopieren UND altes Projekt abschalten (Mails aus, Anmeldungen weiterreichen)
//
// Beispiel: node scripts/umzug.mjs --fertig https://anmeldung-neu.baufinanz-dueren.de
//
// Weitere Schalter:
//   --von https://…      alte Adresse (Standard: https://baufiabend.netlify.app – funktioniert auch nach dem DNS-Wechsel)
//   --ueberschreiben     auch wenn auf dem neuen Server schon Daten liegen (z. B. zweiter Probelauf)
//
// Das Passwort ist ADMIN_PASSWORD – auf Netlify und Coolify muss es gleich sein.
import { listKeys, exportEntries, importEntries } from '../netlify/lib/db.mjs';

const args = process.argv.slice(2);
const opt = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
const from = (opt('--von') || 'https://baufiabend.netlify.app').replace(/\/$/, '');
const movedTo = opt('--fertig')?.replace(/\/$/, '');
const overwrite = args.includes('--ueberschreiben');
const password = process.env.ADMIN_PASSWORD;

const stop = (msg) => { console.error(`\n✗ ${msg}\n`); process.exit(1); };
if (!process.env.DATA_DIR) stop('DATA_DIR fehlt – das Skript muss im Coolify-Container laufen.');
if (!password) stop('ADMIN_PASSWORD fehlt.');
if (args.includes('--fertig') && !/^https:\/\/[^/\s]+$/.test(movedTo || '')) stop('Nach --fertig die neue Adresse angeben, z. B. --fertig https://anmeldung-neu.baufinanz-dueren.de');

async function admin(body) {
  const res = await fetch(`${from}/api/admin`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${password}` },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401) stop(`Passwort falsch – ADMIN_PASSWORD muss auf Netlify und Coolify gleich sein.`);
  if (!res.ok) stop(`${from} antwortet mit ${res.status}: ${data.error || 'unbekannter Fehler'} (läuft dort schon die neue Version mit „backup“?)`);
  return data;
}

async function copyKeys(keys) {
  let n = 0;
  for (let i = 0; i < keys.length; i += 200) {
    const { entries } = await admin({ action: 'backup', keys: keys.slice(i, i + 200) });
    n += await importEntries(entries);
    process.stdout.write(`\r  ${Math.min(i + 200, keys.length)} von ${keys.length} Einträgen kopiert`);
  }
  process.stdout.write('\n');
  return n;
}

const summary = (ev) => {
  const regs = ev?.registrations || [];
  const seats = (st) => regs.filter((r) => r.status === st).reduce((s, r) => s + (r.seats || 0), 0);
  return `${seats('confirmed')} Plätze gebucht, ${seats('waitlist')} Plätze auf der Warteliste, ${seats('cancelled')} Plätze storniert`;
};

console.log(`\nUmzug von ${from} → diesen Server (${process.env.DATA_DIR})\n`);

const already = await listKeys();
if (already.length && !overwrite) {
  stop(`Hier liegen schon ${already.length} Einträge. Nochmal kopieren? Dann mit --ueberschreiben starten (gleichnamige Einträge werden ersetzt).`);
}

const { keys } = await admin({ action: 'backup' });
console.log(`  Netlify hat ${keys.length} Einträge (Anmeldungen + Einstellungen in „event“, Rest: Besucherzähler, Merkzettel)`);
await copyKeys(keys);

if (movedTo) {
  await admin({ action: 'moved', to: movedTo });
  // Was in den Sekunden dazwischen auf Netlify noch angekommen ist, nachziehen
  const { entries } = await admin({ action: 'backup', keys: ['event'] });
  const [mine] = Object.values(await exportEntries(['event']));
  if (JSON.stringify(entries.event) !== JSON.stringify(mine)) await importEntries({ event: entries.event });
  console.log(`  Altes Projekt abgeschaltet: keine Mails mehr von Netlify, Anmeldungen dort gehen an ${movedTo}`);
}

const [ev] = Object.values(await exportEntries(['event']));
console.log(`\n✓ Fertig. Auf diesem Server jetzt: ${summary(ev)}.`);
console.log('  Zum Vergleich in /admin der alten Seite nachsehen – die Zahlen müssen gleich sein.');
console.log('  Danach in Coolify einmal „Restart“ drücken (Besucherzähler übernimmt dann den alten Geheimwert).\n');
