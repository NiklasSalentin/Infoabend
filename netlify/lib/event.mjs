// Zentrale Veranstaltungsdaten (Quelle: Inhalts-Checkliste Landingpage, final)
export const EVENT = {
  // Phase der Seite:
  //   'anmeldung'  = normaler Betrieb: Termin steht, Gäste reservieren Plätze (Bestätigung, Erinnerungen, Warteliste)
  //   'vormerken'  = nach dem Abend (seit 12.12.2026): „Der nächste Infoabend ist schon in Planung“ – Besucher tragen
  //                  nur Name + E-Mail ein und werden informiert, sobald der neue Termin feststeht. Keine Plätze, keine
  //                  Begleitung, keine Erinnerungen. Umschalten auf 'anmeldung' erst, wenn Datum/Ort unten aktualisiert
  //                  sind und public/index.html wieder das Datumsfeld zeigt (README „Phase Vormerken“).
  phase: 'vormerken',
  title: 'Wie können wir uns heute noch ein Eigenheim leisten?',
  subtitle: 'Vom ersten Kontakt mit dem Makler bis zum Notartermin – der große Infoabend rund um Ihre Finanzierung',
  dateLabel: 'Mittwoch, 9. Dezember 2026',
  admission: '18:00 Uhr',
  start: '18:30 Uhr',
  // Kalenderzeiten (Europe/Berlin, Winterzeit = UTC+1)
  startUtc: '20261209T170000Z',
  endUtc: '20261209T200000Z',
  // Erinnerungs-Mails an alle bestätigten Gäste (netlify/lib/reminders.mjs) – kein Newsletter, nie Werbung.
  // Versand ab sendUtc (UTC; im Winter deutsche Zeit minus 1 Stunde: 10:00 Uhr → 09:00Z).
  // extra: kleiner Kasten „Zusatzinfo“ in dieser Mail – leer lassen ('') = kein Kasten. Beispiel:
  //   extra: { title: 'Ihre Fragen', text: 'Sie haben eine Frage? Antworten Sie auf diese Mail – wir greifen sie am Abend auf.' }
  // Freigabe der Gäste-Mails, die noch abgestimmt werden: 'entwurf' = wird NICHT verschickt (nur Vorschau in /admin),
  // 'freigegeben' = geht raus. Erst umstellen, wenn Niklas/Alex den Text abgesegnet haben.
  // aenderung = Mail „Ihre Anmeldung wurde aktualisiert“ nach „Plätze ändern“ in /admin.
  // vormerkung = Mail „Sie sind vorgemerkt“ nach dem Eintragen in der Phase 'vormerken' (Vorschau in /admin).
  // nachfass = Danke-/Schade-Mail nach dem Abend (/admin → „Nach dem Abend“). Vorgabe Aufgabenliste 11.12. (D1/D2):
  //   erst Testmail an Alexander, verschickt wird nur nach Alexanders OK → dann hier auf 'freigegeben' stellen.
  mailStatus: { erinnerungen: 'freigegeben', kalender: 'entwurf', aenderung: 'freigegeben', vormerkung: 'freigegeben', nachfass: 'freigegeben' }, // aenderung freigegeben von Niklas am 30.10., erinnerungen (nur „soon“, 3.12. abends) am 3.12., vormerkung am 12.12., nachfass am 14.12. (Alexanders OK, gemeldet von Niklas)
  reminders: [
    // „zwei Wochen“ (25.11.) und „eine Woche“ (2.12.) sind entfallen (waren noch Entwurf) – stattdessen am 3.12. abends;
    // die Mail „am Vortag“ (Di, 8.12.) ist auf Wunsch von Niklas (3.12.) gestrichen:
    { key: 'soon', sendUtc: '2026-12-03T19:00:00Z', label: 'knapp eine Woche vorher (Do, 3.12., abends)', extra: '' },
  ],
  venue: 'Festhalle Birkesdorf',
  address: 'An der Festhalle 3, 52353 Düren-Birkesdorf',
  organizer: 'Baufinanz Düren GmbH & Co. KG',
  contactUrl: 'https://kontakt.baufinanz-dueren.de/',
  privacyUrl: 'https://anmeldung.baufinanz-dueren.de/datenschutz',
  imprintUrl: 'https://baufinanz-dueren.de/impressum/',
  notifyEmail: 'info@baufinanz-dueren.de',
  phone: '0172 60 75 100',
  officeAddress: 'Bahnhofstraße 100 · 52382 Niederzier',
  mapsGoogle: 'https://www.google.com/maps/dir/?api=1&destination=Festhalle+Birkesdorf%2C+An+der+Festhalle+3%2C+52353+D%C3%BCren',
  mapsApple: 'https://maps.apple.com/?daddr=An+der+Festhalle+3%2C+52353+D%C3%BCren&q=Festhalle+Birkesdorf',
};

// Basis-URL für Links in Mails: SITE_URL (falls gesetzt), sonst die primäre
// Adresse des Netlify-Projekts (eigene Domain, solange keine da ist: *.netlify.app)
let projectUrl = '';
export function useSite(context) {
  if (context?.site?.url) projectUrl = context.site.url;
}
export const siteUrl = () =>
  (process.env.SITE_URL || projectUrl || 'https://anmeldung.baufinanz-dueren.de').replace(/\/$/, '');
