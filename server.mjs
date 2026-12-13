// Webserver für den eigenen Server (Coolify). Ersetzt, was Netlify bisher erledigt hat:
//
//   1. Dateien aus public/ ausliefern (Seite, Bilder, /admin, /datenschutz)
//   2. Weiterleitungen und Kopfzeilen aus netlify.toml (z. B. /flyer → /?utm_source=flyer)
//   3. Server-Funktionen aus netlify/functions/ unter ihrer Adresse (z. B. /api/register)
//   4. Zeitpläne: Erinnerungs-Mails alle 10 Minuten, Update-Mail stündlich
//
// Die Funktionen selbst bleiben unverändert – neue Funktion = neue Datei in netlify/functions/ mit
// `export const config = { path: '/api/…' }` (oder `schedule: '…'`), hier ist nichts nachzutragen.
//
// Start: DATA_DIR=/data node server.mjs   (Port 3000, änderbar mit PORT)
import { createServer } from 'node:http';
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join, extname, normalize } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Readable } from 'node:stream';

const root = fileURLToPath(new URL('.', import.meta.url));
const publicDir = join(root, 'public');
const PORT = Number(process.env.PORT || 3000);

if (!process.env.DATA_DIR) {
  console.error('DATA_DIR fehlt (z. B. /data) – ohne würde der Server Netlify Blobs verwenden. Abbruch.');
  process.exit(1);
}

// ---------------------------------------------------------------------------
// netlify.toml lesen (nur die Teile, die wir nutzen: [[redirects]] und [[headers]])
// ---------------------------------------------------------------------------
function readToml() {
  const text = readFileSync(join(root, 'netlify.toml'), 'utf8');
  const redirects = [];
  const headers = [];
  let cur = null;
  for (const raw of text.split('\n')) {
    const line = raw.replace(/#.*$/, '').trim();
    if (!line) continue;
    if (line === '[[redirects]]') { cur = { type: 'redirect' }; redirects.push(cur); continue; }
    if (line === '[[headers]]') { cur = { type: 'header', values: {} }; headers.push(cur); continue; }
    if (line.startsWith('[')) { cur = line === '[headers.values]' && cur?.type === 'header' ? cur : null; continue; }
    const m = line.match(/^([\w-]+)\s*=\s*(?:"(.*)"|(\d+))$/);
    if (!m || !cur) continue;
    const value = m[2] ?? Number(m[3]);
    if (cur.type === 'header' && !['for'].includes(m[1])) cur.values[m[1]] = value;
    else cur[m[1]] = value;
  }
  return { redirects, headers };
}
const toml = readToml();

const globMatch = (pattern, path) =>
  new RegExp('^' + pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*') + '$').test(path);

function headersFor(path) {
  const out = {};
  // klein geschrieben, damit z. B. Cache-Control aus netlify.toml die Voreinstellung ersetzt statt doppelt gesendet zu werden
  for (const h of toml.headers) if (globMatch(h.for, path)) for (const [k, v] of Object.entries(h.values)) out[k.toLowerCase()] = v;
  return out;
}

// ---------------------------------------------------------------------------
// Server-Funktionen laden
// ---------------------------------------------------------------------------
const routes = new Map(); // '/api/register' → handler
const jobs = []; // { name, schedule, handler }
const fnDir = join(root, 'netlify/functions');
for (const file of readdirSync(fnDir).filter((f) => f.endsWith('.mjs')).sort()) {
  const mod = await import(pathToFileURL(join(fnDir, file)).href);
  const name = file.replace(/\.mjs$/, '');
  const cfg = mod.config || {};
  if (cfg.schedule) { jobs.push({ name, schedule: cfg.schedule, handler: mod.default }); continue; }
  const paths = cfg.path ? [].concat(cfg.path) : [`/.netlify/functions/${name}`];
  for (const p of paths) routes.set(p, mod.default);
}

// ---------------------------------------------------------------------------
// Anfragen beantworten
// ---------------------------------------------------------------------------
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.ico': 'image/x-icon', '.woff2': 'font/woff2',
  '.woff': 'font/woff', '.ttf': 'font/ttf', '.pdf': 'application/pdf', '.txt': 'text/plain; charset=utf-8',
  '.ics': 'text/calendar; charset=utf-8', '.xml': 'application/xml', '.webmanifest': 'application/manifest+json',
};

/** Datei in public/ finden – wie Netlify: /seite → seite.html, /ordner/ → ordner/index.html */
function findFile(pathname) {
  let rel;
  try { rel = decodeURIComponent(pathname); } catch { return null; }
  const base = normalize(join(publicDir, rel));
  if (!base.startsWith(publicDir)) return null; // kein Zugriff außerhalb von public/
  for (const p of [base, base + '.html', join(base, 'index.html')]) {
    if (existsSync(p) && statSync(p).isFile()) return p;
  }
  return null;
}

/** Besucher-IP: Coolify/Traefik reicht sie als X-Forwarded-For durch (erste Adresse = Besucher) */
const clientIp = (req) =>
  (req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.headers['x-real-ip'] || req.socket.remoteAddress || '';

function send(res, status, headers, body) {
  res.writeHead(status, headers);
  res.end(body);
}

async function callFunction(handler, req, res, url) {
  const headers = new Headers();
  for (const [k, v] of Object.entries(req.headers)) if (v !== undefined) headers.set(k, [].concat(v).join(', '));
  const hasBody = !['GET', 'HEAD'].includes(req.method);
  const request = new Request(url, {
    method: req.method,
    headers,
    body: hasBody ? Readable.toWeb(req) : undefined,
    duplex: hasBody ? 'half' : undefined,
  });
  const context = { ip: clientIp(req), site: { url: process.env.SITE_URL }, geo: {}, params: {} };
  const response = (await handler(request, context)) || new Response(null, { status: 204 });
  const out = { ...headersFor(url.pathname) };
  response.headers.forEach((v, k) => { out[k] = v; });
  send(res, response.status, out, req.method === 'HEAD' ? undefined : Buffer.from(await response.arrayBuffer()));
}

async function handle(req, res) {
  const proto = (req.headers['x-forwarded-proto'] || 'http').split(',')[0];
  const url = new URL(req.url, `${proto}://${req.headers.host || 'localhost'}`);
  const path = url.pathname;

  // 1. Weiterleitungen aus netlify.toml (z. B. /flyer → /?utm_source=flyer, /admin → admin.html)
  const rule = toml.redirects.find((r) => r.from === path || r.from === path.replace(/\/$/, ''));
  if (rule) {
    const status = rule.status || 301;
    if (status === 200) {
      url.pathname = rule.to;
      return serveStatic(req, res, url, path);
    }
    const target = new URL(rule.to, url);
    // Werbekanal-Parameter des Aufrufs mitnehmen (z. B. /flyer?x=1)
    url.searchParams.forEach((v, k) => { if (!target.searchParams.has(k)) target.searchParams.set(k, v); });
    return send(res, status, { location: rule.to.startsWith('http') ? target.href : target.pathname + target.search, ...headersFor(path) });
  }

  // 2. Server-Funktionen
  const fn = routes.get(path) || routes.get(path.replace(/\/$/, ''));
  if (fn) return callFunction(fn, req, res, url);

  // 3. Dateien
  return serveStatic(req, res, url, path);
}

function serveStatic(req, res, url, originalPath) {
  if (!['GET', 'HEAD'].includes(req.method)) return send(res, 405, { 'content-type': 'text/plain; charset=utf-8' }, 'Methode nicht erlaubt');
  const file = findFile(url.pathname);
  const headers = headersFor(originalPath);
  if (!file) {
    const page404 = findFile('/404.html');
    return send(res, 404, { ...headers, 'content-type': 'text/html; charset=utf-8' },
      page404 ? readFileSync(page404) : '<!doctype html><meta charset="utf-8"><title>Nicht gefunden</title><p>Seite nicht gefunden. <a href="/">Zur Anmeldung</a></p>');
  }
  const body = readFileSync(file);
  const type = TYPES[extname(file).toLowerCase()] || 'application/octet-stream';
  const cache = file.endsWith('.html') ? 'public, max-age=0, must-revalidate' : 'public, max-age=300';
  send(res, 200, { 'content-type': type, 'cache-control': cache, ...headers, 'content-length': body.length }, req.method === 'HEAD' ? undefined : body);
}

const server = createServer((req, res) => {
  handle(req, res).catch((e) => {
    console.error('Fehler bei', req.method, req.url, e);
    if (!res.headersSent) send(res, 500, { 'content-type': 'text/plain; charset=utf-8' }, 'Interner Fehler');
    else res.end();
  });
});

// ---------------------------------------------------------------------------
// Zeitpläne (Cron-Schreibweise wie bei Netlify, Uhrzeit UTC): '*/10 * * * *', '@hourly', '0 7 * * *'
// ---------------------------------------------------------------------------
function cronMatches(expr, d) {
  const alias = { '@hourly': '0 * * * *', '@daily': '0 0 * * *' };
  const fields = (alias[expr] || expr).trim().split(/\s+/);
  const now = [d.getUTCMinutes(), d.getUTCHours(), d.getUTCDate(), d.getUTCMonth() + 1, d.getUTCDay()];
  return fields.every((f, i) => f.split(',').some((part) => {
    if (part === '*') return true;
    const step = part.match(/^\*\/(\d+)$/);
    if (step) return now[i] % Number(step[1]) === 0;
    const range = part.match(/^(\d+)-(\d+)$/);
    if (range) return now[i] >= Number(range[1]) && now[i] <= Number(range[2]);
    return Number(part) === now[i];
  }));
}

const running = new Set();
async function runJob(job) {
  if (running.has(job.name)) return; // vorheriger Lauf noch nicht fertig
  running.add(job.name);
  try {
    const res = await job.handler(new Request(`http://localhost/.netlify/functions/${job.name}`, { method: 'POST' }),
      { site: { url: process.env.SITE_URL }, params: {} });
    if (res && !res.ok) console.error(`Zeitplan ${job.name}: Status ${res.status}`);
  } catch (e) {
    console.error(`Zeitplan ${job.name} fehlgeschlagen`, e);
  } finally {
    running.delete(job.name);
  }
}

function startJobs() {
  if (process.env.JOBS === 'off') { console.log('Zeitpläne aus (JOBS=off) – keine Erinnerungs-/Update-Mails'); return; }
  const tick = () => {
    const now = new Date();
    for (const job of jobs) if (cronMatches(job.schedule, now)) runJob(job);
  };
  // jeweils zur vollen Minute prüfen
  setTimeout(() => { tick(); setInterval(tick, 60_000); }, 60_000 - (Date.now() % 60_000) + 500);
  console.log('Zeitpläne:', jobs.map((j) => `${j.name} (${j.schedule})`).join(', '));
}

server.listen(PORT, () => {
  console.log(`Anmeldeseite läuft auf Port ${PORT} – Daten in ${process.env.DATA_DIR}`);
  console.log('Adressen:', [...routes.keys()].join(', '));
  startJobs();
});

const stop = () => server.close(() => process.exit(0));
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
