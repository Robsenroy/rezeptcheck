// Zeigt die Testergebnisse als Tabelle an.
import { fuehreAlleTestsAus } from './testfaelle.js';

const zeilen = document.getElementById('zeilen');
const zusammenfassung = document.getElementById('zusammenfassung');

function element(tag, klasse, text) {
  const el = document.createElement(tag);
  if (klasse) el.className = klasse;
  if (text !== undefined) el.textContent = text;
  return el;
}

function statusMarke(status) {
  const bekannt = ['gruen', 'gelb', 'rot'].includes(status);
  const anzeige = { gruen: 'Grün', gelb: 'Gelb', rot: 'Rot' }[status] ?? status;
  return element('span', `status status-${bekannt ? status : 'andere'}`, anzeige);
}

function eingabeText(e) {
  if (!e.eingabe) return '(nur Regeldatei)';
  const x = e.eingabe;
  return [
    `heute:       ${e.heute}`,
    `Ausstellung: ${x.ausstellungsdatum === '' ? '(leer)' : x.ausstellungsdatum}`,
    `Beginn:      ${x.behandlungsbeginn === '' ? '(leer)' : x.behandlungsbeginn}`,
    x.dringlich ? 'dringlich:   ja' : null,
    `Gruppe:      ${x.diagnosegruppe === '' ? '(keine)' : x.diagnosegruppe}`,
    `ICD:         ${JSON.stringify(x.icdText)}`,
    x.klartext ? `Klartext:    ${JSON.stringify(x.klartext)}` : null,
  ].filter(Boolean).join('\n');
}

function details(ziel, frist, diagnose, letzterTag) {
  if (frist?.length) ziel.append(element('div', 'klein', `Frist: ${frist.join(', ')}`));
  if (diagnose && diagnose !== '–') ziel.append(element('div', 'klein', `Diagnose: ${diagnose}`));
  if (letzterTag && letzterTag !== '–') ziel.append(element('div', 'klein', `letzter Tag ${letzterTag}`));
}

async function start() {
  let regeln;
  try {
    regeln = await (await fetch('../regeln.json', { cache: 'no-cache' })).json();
  } catch (e) {
    zusammenfassung.textContent = `regeln.json konnte nicht geladen werden: ${e.message}`;
    zusammenfassung.className = 'nicht-ok';
    return;
  }

  const ergebnisse = fuehreAlleTestsAus(regeln);

  for (const e of ergebnisse) {
    const tr = element('tr', e.bestanden ? 'bestanden' : 'durchgefallen');
    tr.append(element('td', 'nr', e.nr));
    tr.append(element('td', '', e.name));
    tr.append(element('td', 'eingabe', eingabeText(e)));

    const erwartet = element('td');
    erwartet.append(statusMarke(e.erwartet.status));
    details(erwartet, e.erwartet.frist, e.erwartet.diagnose, e.erwartet.letzterTag);
    if (e.erwartet.text) erwartet.append(element('div', 'klein', `Text: „${e.erwartet.text}“`));
    tr.append(erwartet);

    const ist = element('td');
    ist.append(statusMarke(e.ist.status));
    details(ist, e.ist.frist, e.ist.diagnose, e.ist.letzterTag);
    if (e.texte.length) {
      const liste = element('ul', 'meldung');
      for (const t of e.texte) liste.append(element('li', '', t));
      ist.append(liste);
    }
    for (const a of e.abweichungen) ist.append(element('div', 'abweichung', a));
    tr.append(ist);

    tr.append(element('td', 'ok', e.bestanden ? '✔' : '✘'));
    zeilen.append(tr);
  }

  const durchgefallen = ergebnisse.filter((e) => !e.bestanden).length;
  zusammenfassung.textContent = durchgefallen === 0
    ? `Alle ${ergebnisse.length} Tests bestanden.`
    : `${durchgefallen} von ${ergebnisse.length} Tests fehlgeschlagen.`;
  zusammenfassung.className = durchgefallen === 0 ? 'alle-ok' : 'nicht-ok';
}

start();
