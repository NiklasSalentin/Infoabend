// Wo die Daten liegen – zwei Möglichkeiten, gleiche Bedienung für den Rest des Codes:
//
//   • Coolify (eigener Server): Umgebungsvariable DATA_DIR gesetzt, z. B. DATA_DIR=/data
//     → jeder Eintrag ist eine kleine JSON-Datei in diesem Ordner, z. B.
//       /data/event.json, /data/stats.json, /data/notes%2Fdigest.json, /data/visitors%2F3f9a….json
//     Der Ordner muss in Coolify als „Persistent Storage“ eingebunden sein – sonst sind die
//     Anmeldungen nach jedem Neustart weg.
//   • Netlify: DATA_DIR nicht gesetzt → Netlify Blobs (Speicher „infoabend“) wie bisher.
//
// Schutz vor Überbuchung bleibt gleich: geschrieben wird nur, wenn der Eintrag seit dem Lesen
// unverändert ist („ETag“). Auf dem eigenen Server läuft genau ein Programm; Prüfen und Schreiben
// passieren dort ohne Unterbrechung hintereinander, deshalb kann sich niemand dazwischendrängen.
import { getStore } from '@netlify/blobs';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync, renameSync, readdirSync, unlinkSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const fileName = (key) => encodeURIComponent(key) + '.json';
const keyOf = (file) => decodeURIComponent(file.slice(0, -'.json'.length));
const etagOf = (text) => createHash('sha1').update(text).digest('hex');

export class FileStore {
  constructor(dir) {
    this.dir = dir;
    mkdirSync(dir, { recursive: true });
  }

  #read(key) {
    const path = join(this.dir, fileName(key));
    if (!existsSync(path)) return null;
    const text = readFileSync(path, 'utf8');
    return { text, etag: etagOf(text) };
  }

  async get(key, { type } = {}) {
    const cur = this.#read(key);
    if (!cur) return null;
    return type === 'json' ? JSON.parse(cur.text) : cur.text;
  }

  async getWithMetadata(key, { type } = {}) {
    const cur = this.#read(key);
    if (!cur) return null;
    return { data: type === 'json' ? JSON.parse(cur.text) : cur.text, etag: cur.etag, metadata: {} };
  }

  // Bewusst ohne „await“ zwischen Prüfen und Schreiben (siehe oben)
  async setJSON(key, value, { onlyIfMatch, onlyIfNew } = {}) {
    const cur = this.#read(key);
    if (onlyIfNew && cur) return { modified: false };
    if (onlyIfMatch && (!cur || cur.etag !== onlyIfMatch)) return { modified: false };
    const text = JSON.stringify(value);
    const path = join(this.dir, fileName(key));
    const tmp = `${path}.${process.pid}.tmp`;
    writeFileSync(tmp, text);
    renameSync(tmp, path); // erst komplett schreiben, dann austauschen: nie eine halbe Datei
    return { modified: true, etag: etagOf(text) };
  }

  async list({ prefix = '' } = {}) {
    const blobs = readdirSync(this.dir)
      .filter((f) => f.endsWith('.json'))
      .map(keyOf)
      .filter((key) => key.startsWith(prefix))
      .map((key) => ({ key }));
    return { blobs, directories: [] };
  }

  async delete(key) {
    const path = join(this.dir, fileName(key));
    if (existsSync(path)) unlinkSync(path);
  }
}

let fileStore;
let blobOptions = {};
/** Nur für Tests: anderen Netlify-Speicher verwenden (z. B. lokalen BlobsServer). */
export const useStoreOptions = (opts) => { blobOptions = opts; };

/** Der Speicher „infoabend“ – Ordner auf dem eigenen Server oder Netlify Blobs */
export function openStore() {
  const dir = process.env.DATA_DIR;
  if (dir) return (fileStore ||= new FileStore(dir));
  return getStore({ name: 'infoabend', consistency: 'strong', ...blobOptions });
}

/** Läuft die Seite auf dem eigenen Server (Coolify)? */
export const selfHosted = () => Boolean(process.env.DATA_DIR);
