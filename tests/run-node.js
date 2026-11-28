// Tests auf der Kommandozeile ausführen (optional, braucht Node):
//   node tests/run-node.js
// Im Browser geht es auch ohne Node: tests/tests.html öffnen.

import { readFileSync } from 'node:fs';
import { fuehreAlleTestsAus } from './testfaelle.js';

const regeln = JSON.parse(readFileSync(new URL('../regeln.json', import.meta.url), 'utf8'));
const ergebnisse = fuehreAlleTestsAus(regeln);

for (const e of ergebnisse) {
  const zeichen = e.bestanden ? 'OK  ' : 'FEHL';
  console.log(`${zeichen} ${e.nr.padEnd(4)} ${e.name.padEnd(62)} gesamt ${e.ist.status.padEnd(10)} diagnose ${e.ist.diagnose.padEnd(5)} ${e.ist.letzterTag}`);
  for (const a of e.abweichungen) console.log(`        -> ${a}`);
}

const fehlgeschlagen = ergebnisse.filter((e) => !e.bestanden).length;
console.log(`\n${ergebnisse.length - fehlgeschlagen} von ${ergebnisse.length} Tests bestanden.`);
process.exitCode = fehlgeschlagen === 0 ? 0 : 1;
