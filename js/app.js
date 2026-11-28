// Oberfläche: liest die Felder, ruft pruefeRezept() auf und zeigt das Ergebnis.
// Die eigentlichen Regeln stehen in pruefung.js und icdPruefung.js, nicht hier.

import { ladeRegeln } from './regeln.js';
import { pruefeRezept } from './pruefung.js';
import { heuteLokal, isoDatum, formatDatum, formatDatumLang, parseDatum } from './datum.js';
import { richteScanEin, scanZuruecksetzen } from './scan/oberflaeche.js';

const $ = (id) => document.getElementById(id);
const formular = $('formular');
const ergebnisFeld = $('ergebnis');
const knopfPruefen = $('pruefen');

let regeln = null;

// --- Start ------------------------------------------------------------------

async function start() {
  $('behandlungsbeginn').value = isoDatum(heuteLokal());

  const geladen = await ladeRegeln('regeln.json');
  if (!geladen.ok) {
    zeigeRegelFehler(geladen.fehler);
    return;
  }
  regeln = geladen.regeln;
  baueGruppenKnoepfe(regeln.diagnosegruppen);
  $('dringlich-hinweis').textContent = `(Frist ${regeln.fristTageDringlich} statt ${regeln.fristTage} Tage)`;
  $('regelstand').textContent = `Regelstand: ${formatDatum(parseDatum(regeln.stand).datum)}`;
  knopfPruefen.disabled = false;
}

function zeigeRegelFehler(fehler) {
  const box = $('regel-fehler');
  box.replaceChildren();
  box.append(neu('h2', null, 'Prüfregeln nicht verfügbar'));
  box.append(neu('p', null,
    'Die App kann gerade keine Rezepte prüfen. Bitte nicht auf ihr Ergebnis verlassen und Bescheid geben.'));
  box.append(liste(fehler));
  box.hidden = false;
  knopfPruefen.disabled = true;
  $('regelstand').textContent = 'Prüfregeln: nicht geladen';
}

function baueGruppenKnoepfe(gruppen) {
  const ziel = $('gruppen');
  ziel.replaceChildren();
  for (const g of gruppen) {
    const label = neu('label');
    const radio = neu('input');
    radio.type = 'radio';
    radio.name = 'diagnosegruppe';
    radio.value = g.kuerzel;
    label.append(radio, neu('span', 'kuerzel', g.kuerzel), neu('span', 'bezeichnung', g.bezeichnung));
    ziel.append(label);
  }
}

// --- Prüfen -----------------------------------------------------------------

// Dieselbe Form liefert später auch der Scan (Version 2), nachdem die
// erkannten Werte in diesen Feldern bestätigt wurden.
function leseEingabe() {
  return {
    ausstellungsdatum: $('ausstellungsdatum').value,
    behandlungsbeginn: $('behandlungsbeginn').value,
    dringlich: $('dringlich').checked,
    diagnosegruppe: formular.elements.diagnosegruppe?.value ?? '',
    icdText: $('icd').value,
    klartext: $('klartext').value,
  };
}

formular.addEventListener('submit', (ereignis) => {
  ereignis.preventDefault();
  if (!regeln) return;
  const eingabe = leseEingabe();
  // "heute" bei jedem Klick neu bestimmen (die App kann über Nacht offen bleiben)
  zeigeErgebnis(pruefeRezept(eingabe, regeln, heuteLokal()), eingabe);
});

const TITEL = {
  gruen: ['✓', 'Kann behandelt werden'],
  gelb: ['!', 'Bitte prüfen, bevor behandelt wird'],
  rot: ['✗', 'Nicht behandeln – bitte prüfen'],
};
const BEWERTUNG = { gruen: 'in Ordnung', gelb: 'bitte prüfen', rot: 'Fehler' };

function zeigeErgebnis(r, eingabe) {
  markiereFelder(r, eingabe);
  ergebnisFeld.className = `ergebnis ${r.status}`;
  ergebnisFeld.replaceChildren();

  const [zeichen, titel] = TITEL[r.status];
  const h2 = neu('h2');
  h2.append(neu('span', 'zeichen', zeichen), neu('span', null, titel));
  ergebnisFeld.append(h2);

  if (r.regelfehler.length) ergebnisFeld.append(liste(r.regelfehler));

  if (r.frist) {
    const f = r.frist;
    const texte = f.meldungen.map((m) => m.text);
    if (texte.length === 0) texte.push('Frist eingehalten.');
    const teil = teilAbschnitt('Frist', f.status, texte, []);
    // Den letzten möglichen Behandlungstag immer anzeigen, sobald er bekannt ist.
    if (f.letzterBehandlungstag) {
      teil.append(neu('p', 'frist',
        `Letzter möglicher Behandlungsbeginn: ${formatDatumLang(f.letzterBehandlungstag)} ${restText(f.tageBisFristende)}`));
    }
    ergebnisFeld.append(teil);
  }

  if (r.diagnose) {
    ergebnisFeld.append(teilAbschnitt('Diagnose', r.diagnose.status, r.diagnose.gruende, r.diagnose.hinweise));
  }

  if (r.status !== 'rot') {
    ergebnisFeld.append(neu('p', 'nachsehen', 'Bitte noch Unterschrift und Stempel ansehen.'));
  }

  ergebnisFeld.hidden = false;
  ergebnisFeld.scrollIntoView({ behavior: 'smooth', block: 'start' });
  ergebnisFeld.focus({ preventScroll: true });
}

// Ein Abschnitt "Frist" oder "Diagnose" mit Farbpunkt, allen Gründen und Hinweisen.
function teilAbschnitt(name, status, gruende, hinweise) {
  const teil = neu('section', 'teil');
  const h3 = neu('h3');
  h3.append(neu('span', `punkt ${status}`), neu('span', null, name), neu('span', 'bewertung', `– ${BEWERTUNG[status]}`));
  teil.append(h3);
  if (gruende.length) teil.append(liste(gruende));
  if (hinweise.length) teil.append(liste(hinweise, 'hinweise'));
  return teil;
}

function restText(tage) {
  if (tage === 0) return '(heute)';
  if (tage === 1) return '(morgen)';
  if (tage > 1) return `(noch ${tage} Tage)`;
  if (tage === -1) return '(seit gestern vorbei)';
  return `(seit ${-tage} Tagen vorbei)`;
}

function markiereFelder(r, eingabe) {
  entferneMarkierungen();
  for (const m of r.frist?.meldungen ?? []) feldElement(m.feld)?.classList.add('fehlerhaft');

  const d = r.diagnose;
  if (!d || d.status === 'gruen') return;
  const klasse = d.status === 'rot' ? 'fehlerhaft' : 'warnung';
  if (!eingabe.diagnosegruppe) feldElement('diagnosegruppe')?.classList.add('fehlerhaft');
  feldElement('icd')?.classList.add(klasse);
  if (eingabe.klartext.trim() || d.status === 'rot') feldElement('klartext')?.classList.add(klasse);
}

function feldElement(name) {
  return document.querySelector(`.feld[data-feld="${name}"]`);
}

function entferneMarkierungen() {
  document.querySelectorAll('.feld.fehlerhaft, .feld.warnung')
    .forEach((el) => el.classList.remove('fehlerhaft', 'warnung'));
}

// Sobald sich eine Eingabe ändert, ist das alte Ergebnis nicht mehr gültig.
function ergebnisVerbergen() {
  ergebnisFeld.hidden = true;
  ergebnisFeld.replaceChildren();
  entferneMarkierungen();
}
formular.addEventListener('input', ergebnisVerbergen);
formular.addEventListener('change', ergebnisVerbergen);

// --- Neues Rezept -------------------------------------------------------------

$('neu').addEventListener('click', () => {
  formular.reset();
  $('behandlungsbeginn').value = isoDatum(heuteLokal());
  ergebnisVerbergen();
  scanZuruecksetzen();
  window.scrollTo({ top: 0, behavior: 'smooth' });
  $('ausstellungsdatum').focus();
});

// Wird die App am nächsten Tag wieder hervorgeholt und ist noch nichts
// eingetragen, den Behandlungsbeginn auf das neue "heute" setzen.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return;
  if ($('ausstellungsdatum').value === '' && $('icd').value.trim() === '' && $('klartext').value.trim() === '') {
    $('behandlungsbeginn').value = isoDatum(heuteLokal());
  }
});

// --- Hilfsfunktionen ------------------------------------------------------------

function neu(tag, klasse, text) {
  const el = document.createElement(tag);
  if (klasse) el.className = klasse;
  if (text !== undefined) el.textContent = text;
  return el;
}

function liste(texte, klasse) {
  const ul = neu('ul', klasse);
  for (const t of texte) ul.append(neu('li', null, t));
  return ul;
}

// --- Offline-Betrieb ------------------------------------------------------------

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').catch(() => {
    // ohne Service Worker läuft die App trotzdem, nur nicht offline
  });
}

// Scan (Version 2) ist noch in Arbeit und nur mit ?scan=1 in der Adresse sichtbar.
if (new URLSearchParams(location.search).get('scan') === '1') {
  $('scan-bereich').hidden = false;
  richteScanEin();
}
start();
