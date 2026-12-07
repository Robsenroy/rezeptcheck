// Scan-Knopf in der App: Foto lesen und die erkannten Werte an die App geben.
// Das Foto bleibt nur im Arbeitsspeicher und wird nach dem Lesen verworfen
// (scanneRezept gibt alle Bilder frei und beendet den Worker).

import { heuteLokal } from '../datum.js';
import { icdEditorEinrichten } from './ausschnitt-editor.js';
import { EINGANG, EingangFehler, holeArbeitskopie } from './scannereingang.js';

const $ = (id) => document.getElementById(id);
let editor;
let auftrag = 0;
window.addEventListener('pagehide', () => { auftrag++; });

export function richteScanEin({ nachScan, neuerScan, sperreFormular, neuesDetail, nachDetail, scannerBetrieb }) {
  const eingaben = [$('foto'), $('scan-datei'), $('detailfoto')];
  let ordner;
  const unterstuetzt = typeof window.showDirectoryPicker === 'function' && !!navigator.locks;
  function sperren(aktiv) {
    for (const el of eingaben) el.disabled = aktiv;
    $('scanner-ordner').disabled = aktiv || !unterstuetzt;
    $('scanner-start').disabled = aktiv || !ordner;
    sperreFormular(aktiv);
  }
  if (scannerBetrieb) {
    const status = $('scanner-status');
    $('scanner-ordner').disabled = !unterstuetzt;
    if (!unterstuetzt) status.textContent = 'Dieser Browser kann keine lokalen Scans löschen. Bitte den Scanner-Link in Chrome oder Edge am Praxis-PC öffnen.';
    $('scanner-ordner').addEventListener('click', async () => {
      ordner = undefined;
      sperren(true);
      try {
        const auswahl = await window.showDirectoryPicker({ mode: 'readwrite', id: 'rezeptcheck-eingang' });
        if (auswahl.name !== EINGANG) throw new EingangFehler('Bitte genau den Ordner RezeptCheck-Eingang auswählen.');
        ordner = auswahl;
        status.textContent = 'Eingang bereit. Genau eine abgeschlossene Arbeitskopie einlegen.';
      } catch (fehler) {
        status.textContent = fehler instanceof EingangFehler ? fehler.message : 'Kein Scanordner freigegeben.';
      } finally { sperren(false); }
    });
    $('scanner-start').addEventListener('click', async () => {
      const nummer = ++auftrag;
      editor.leeren();
      neuerScan();
      sperren(true);
      $('scan-status').hidden = true;
      let geloescht = false;
      try {
        status.textContent = 'Arbeitskopie wird eingelesen. Bitte keinen weiteren Scan starten.';
        const datei = await navigator.locks.request('rezeptcheck-scanner', { ifAvailable: true }, lock => {
          if (!lock) throw new EingangFehler('Ein anderes Fenster liest gerade einen Scan ein.');
          return holeArbeitskopie(ordner, () => nummer === auftrag);
        });
        geloescht = true;
        if (nummer !== auftrag) return;
        status.textContent = 'Arbeitskopie aus dem Scanordner gelöscht. Löschung kontrolliert.';
        const bild = datei.type === 'application/pdf' ? await (await import('./pdf-bild.js')).pdfAlsBild(datei) : datei;
        if (nummer === auftrag) await scanne(bild, nachScan, nummer);
      } catch (fehler) {
        if (nummer !== auftrag) return;
        if (geloescht) zeigeStatus('Der Scan konnte nicht ausgewertet werden. Bitte eine einzelne Vorderseite ohne Passwort erneut scannen oder die Felder von Hand ausfüllen.');
        else status.textContent = fehler instanceof EingangFehler ? fehler.message : 'Import abgebrochen. Löschung nicht bestätigt. Bitte den Scanordner prüfen.';
      } finally { sperren(false); }
    });
  }
  editor = icdEditorEinrichten(async (auswahl) => {
    if ($('foto').disabled) return 'Eine Lesung läuft bereits.';
    const nummer = ++auftrag;
    sperren(true);
    try {
      neuesDetail();
      const { liesIcdBild } = await import('./ablauf.js');
      const icd = await liesIcdBild(auswahl);
      if (nummer !== auftrag) return '';
      nachDetail(icd, 'Ausschnitt');
      return icd.sicher ? 'Vorschlag eingetragen. Bitte auch die Zusatzzeichen vergleichen.'
        : 'Keine eindeutige Lesung. Bitte das ICD-Feld anhand der Vergrößerung ausfüllen.';
    } finally {
      sperren(false);
    }
  });
  for (const eingabe of eingaben) {
    eingabe.addEventListener('change', async () => {
      const datei = eingabe.files?.[0];
      eingabe.value = '';
      if (!datei || eingabe.disabled) return;
      const nummer = ++auftrag;
      const detail = eingabe.id === 'detailfoto';
      if (detail) neuesDetail();
      else { editor.leeren(); neuerScan(); }
      sperren(true);
      try {
        if (detail) {
          zeigeStatus('ICD-Nahaufnahme wird gelesen …');
          const { liesIcdNahaufnahme } = await import('./ablauf.js');
          const icd = await liesIcdNahaufnahme(datei);
          if (nummer !== auftrag) return;
          nachDetail(icd);
          zeigeStatus('Nahaufnahme gelesen. Bitte das ICD-Feld mit dem Papier vergleichen.');
        } else {
          await scanne(datei, nachScan, nummer);
        }
      } catch {
        if (nummer !== auftrag) return;
        if (detail) {
          nachDetail({ sicher: false });
          zeigeStatus('Die Nahaufnahme konnte nicht gelesen werden. Bitte ICD-Code vom Rezept eintragen.');
        } else {
          editor.leeren();
          neuerScan();
          zeigeStatus('Das Bild konnte nicht gelesen werden. Bitte erneut fotografieren, ein PNG oder JPEG öffnen oder die Werte von Hand eintragen.');
        }
      } finally {
        sperren(false);
      }
    });
  }
}

export function scanZuruecksetzen() {
  auftrag++;
  editor?.leeren();
  $('scan-status').hidden = true;
  $('scan-status').textContent = '';
}

async function scanne(datei, nachScan, nummer) {
  zeigeStatus('Bild wird vorbereitet …');
  const { scanneRezept } = await import('./ablauf.js');
  const r = await scanneRezept(datei, {
    heute: heuteLokal(),
    fortschritt: (text, anteil) => {
      if (nummer === auftrag) zeigeStatus(`${text} … ${Math.round(anteil * 100)} %`);
    },
  });
  if (nummer !== auftrag) return;
  const aufloesung = `${r.bild.breite} × ${r.bild.hoehe} Pixel`;
  if (r.zuKlein) {
    zeigeStatus(`Bild zu klein (${aufloesung}). Bitte das ganze Blatt in Originalauflösung aufnehmen oder scannen (lange Seite mindestens 2000 Pixel).`);
    return;
  }
  nachScan(r.felder);
  editor.zeigen(datei, r);
  const unklar = !r.felder.datum.sicher || !r.felder.icd.sicher || !r.felder.gruppe.sicher;
  const meldung = unklar
    ? 'Bitte die markierten Felder mit dem Papier vergleichen. Eine weitere Aufnahme ist optional.'
    : 'Datum, ICD-Angaben und Diagnosegruppe wurden übereinstimmend gelesen.';
  zeigeStatus(`${meldung} (Bild ${aufloesung}, gelesen in ${sek(r.zeiten.gesamtMs)})`);
}

function zeigeStatus(text) {
  const el = $('scan-status');
  el.textContent = text;
  el.hidden = false;
}

const sek = (ms) => `${(ms / 1000).toFixed(1).replace('.', ',')} s`;
