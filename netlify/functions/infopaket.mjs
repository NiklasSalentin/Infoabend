import { readFileSync } from 'node:fs';
import { pdfInfo, pdfPath } from '../lib/followup.mjs';

// GET /infopaket – das in /admin hochgeladene Informationspaket (PDF) zum Ansehen/Speichern.
// Wird nur gebraucht, wenn in /admin bei der Danke-Mail „als Link“ eingestellt ist (sonst hängt das PDF an der Mail).
export default async () => {
  const info = await pdfInfo().catch(() => null);
  if (!info) {
    return new Response('<!doctype html><meta charset="utf-8"><title>Informationspaket</title><p>Das Informationspaket ist gerade nicht verfügbar. <a href="/">Zur Startseite</a></p>',
      { status: 404, headers: { 'content-type': 'text/html; charset=utf-8' } });
  }
  return new Response(readFileSync(pdfPath()), {
    headers: {
      'content-type': 'application/pdf',
      'content-disposition': `inline; filename*=UTF-8''${encodeURIComponent(info.name)}`,
      'cache-control': 'public, max-age=300',
      'x-robots-tag': 'noindex',
    },
  });
};

export const config = { path: '/infopaket' };
