// Scan-Knopf in der App: Foto lesen und die erkannten Werte an die App geben.
// Das Foto bleibt nur im Arbeitsspeicher und wird nach dem Lesen verworfen
// (scanneRezept gibt alle Bilder frei und beendet den Worker).

import { heuteLokal } from '../datum.js';

const $ = (id) => document.getElementById(id);

// nachScan(felder) trägt die Werte in das Formular ein, leeren() leert es (siehe app.js)
export function richteScanEin(nachScan, leeren = () => {}) {
  const eingabe = $('foto');
  eingabe.addEventListener('change', async () => {
    const datei = eingabe.files?.[0];
    eingabe.value = ''; // Verweis auf die Datei sofort lösen
    if (datei) await scanne(datei, nachScan, leeren);
  });
}

export function scanZuruecksetzen() {
  $('scan-status').hidden = true;
  $('scan-status').textContent = '';
}

async function scanne(datei, nachScan, leeren) {
  const knopf = $('foto-knopf');
  knopf.classList.add('beschaeftigt');
  knopf.setAttribute('aria-disabled', 'true');
  $('foto').disabled = true;
  zeigeStatus('Foto wird vorbereitet …');

  try {
    const { scanneRezept } = await import('./ablauf.js');
    const r = await scanneRezept(datei, {
      heute: heuteLokal(),
      fortschritt: (text, anteil) => zeigeStatus(`${text} … ${Math.round(anteil * 100)} %`),
    });
    const aufloesung = `${r.bild.breite} × ${r.bild.hoehe} Pixel`;
    if (r.zuKlein) {
      // Kein Ergebnis: Werte aus einem zu kleinen Foto wären zu unzuverlässig
      leeren();
      zeigeStatus(`Foto zu klein (${aufloesung}) – bitte neu aufnehmen.`);
      return;
    }
    nachScan(r.felder);
    const z = r.zeiten;
    zeigeStatus(
      'Werte eingetragen. Bitte jedes Feld mit dem Rezept vergleichen, gelb markierte besonders. '
      + `(Foto ${aufloesung}; gelesen in ${sek(z.gesamtMs)}: Laden ${sek(z.ladenMs)}, Blatt ${sek(z.durchgang1Ms)}, Felder ${sek(z.felderMs)})`,
    );
  } catch (fehler) {
    zeigeStatus(`Das Foto konnte nicht gelesen werden: ${fehler.message ?? fehler}. Bitte die Werte von Hand eintragen.`);
  } finally {
    knopf.classList.remove('beschaeftigt');
    knopf.removeAttribute('aria-disabled');
    $('foto').disabled = false;
  }
}

function zeigeStatus(text) {
  const el = $('scan-status');
  el.textContent = text;
  el.hidden = false;
}

const sek = (ms) => `${(ms / 1000).toFixed(1).replace('.', ',')} s`;
