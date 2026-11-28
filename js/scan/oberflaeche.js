// Scan-Knopf in der App. Stufe 1: Foto lesen und den Rohtext anzeigen.
// Das Foto bleibt nur im Arbeitsspeicher und wird nach dem Lesen verworfen.

import { bereiteFotoVor, verwerfe } from './bild.js';

const $ = (id) => document.getElementById(id);

export function richteScanEin() {
  const eingabe = $('foto');
  eingabe.addEventListener('change', async () => {
    const datei = eingabe.files?.[0];
    eingabe.value = ''; // Verweis auf die Datei sofort lösen
    if (datei) await scanne(datei);
  });
}

// Rohtext und Status ausblenden (z. B. bei "Neues Rezept")
export function scanZuruecksetzen() {
  $('scan-status').hidden = true;
  $('scan-rohtext').hidden = true;
  $('scan-rohtext').querySelector('pre').textContent = '';
  $('scan-dauer').textContent = '';
}

async function scanne(datei) {
  const knopf = $('foto-knopf');
  knopf.classList.add('beschaeftigt');
  knopf.setAttribute('aria-disabled', 'true');
  $('foto').disabled = true;
  scanZuruecksetzen();
  zeigeStatus('Foto wird vorbereitet …');

  let vorbereitet = null;
  try {
    vorbereitet = await bereiteFotoVor(datei);
    const { erkenneText } = await import('./ocr.js');
    const ergebnis = await erkenneText(vorbereitet.canvas, (text, anteil) => {
      zeigeStatus(`${text} … ${Math.round(anteil * 100)} %`);
    });

    $('scan-rohtext').querySelector('pre').textContent = ergebnis.text || '(kein Text erkannt)';
    $('scan-dauer').textContent =
      `Vorbereiten ${sek(vorbereitet.dauerMs)} · Texterkennung laden ${sek(ergebnis.dauer.workerLadenMs)}`
      + ` · Erkennen ${sek(ergebnis.dauer.erkennungMs)}`
      + ` · gesamt ${sek(vorbereitet.dauerMs + ergebnis.dauer.workerLadenMs + ergebnis.dauer.erkennungMs)}`;
    $('scan-rohtext').hidden = false;
    $('scan-rohtext').open = true;
    zeigeStatus('Fertig. Bitte den erkannten Text mit dem Rezept vergleichen.');
  } catch (fehler) {
    zeigeStatus(`Das Foto konnte nicht gelesen werden: ${fehler.message ?? fehler}`);
  } finally {
    verwerfe(vorbereitet?.canvas);
    vorbereitet = null;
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
