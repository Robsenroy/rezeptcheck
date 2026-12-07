import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EINGANG, holeArbeitskopie } from '../js/scan/scannereingang.js';

const png = new File([new Uint8Array([137,80,78,71,13,10,26,10])], 'test.png');
function eingang(datei = png) {
  const dateien = new Map();
  const handle = { name: datei.name, kind: 'file', getFile: async () => datei, isSameEntry: async h => h === handle };
  dateien.set(datei.name, handle);
  return {
    name: EINGANG, dateien, handle,
    values: () => dateien.values(),
    getFileHandle(name) {
      if (dateien.has(name)) return dateien.get(name);
      throw new DOMException('Fehlt', 'NotFoundError');
    },
    removeEntry: name => dateien.delete(name),
  };
}
test('Erst nach bestätigter Löschung sind die gelesenen Bytes verfügbar', async () => {
  const ordner = eingang();
  const kopie = await holeArbeitskopie(ordner);
  assert.equal(ordner.dateien.size, 0);
  assert.equal(kopie.type, 'image/png');
  assert.deepEqual(await kopie.arrayBuffer(), await png.arrayBuffer());
});
for (const [name, aendere] of Object.entries({
  'Falscher Ordner': o => { o.name = 'Patientenakte'; },
  'Weitere Datei': o => o.dateien.set('zweite.png', { kind: 'file' }),
  'Unterordner': o => o.dateien.set('archiv', { kind: 'directory' }),
  'Geänderte Datei': o => { o.getFileHandle = () => ({ getFile: () => png }); },
  'Schreibrecht fehlt': o => { o.removeEntry = () => { throw new DOMException('', 'NotAllowedError'); }; },
  'Datei nach Löschung wieder da': o => { o.removeEntry = () => {}; },
})) {
  test(name, async () => {
    const ordner = eingang();
    aendere(ordner);
    await assert.rejects(holeArbeitskopie(ordner));
    assert.ok(ordner.dateien.has(png.name));
  });
}
test('Unklare Nachkontrolle gibt keine Daten zurück', async () => {
  const ordner = eingang();
  ordner.removeEntry = () => { ordner.getFileHandle = () => { throw new DOMException('', 'NotAllowedError'); }; };
  await assert.rejects(holeArbeitskopie(ordner), /nicht bestätigt/);
});
test('Unterbrechung lässt die Quelle im Eingang', async () => {
  const ordner = eingang();
  await assert.rejects(holeArbeitskopie(ordner, () => false));
  assert.equal(ordner.dateien.size, 1);
});
test('Falscher Dateiinhalt bleibt im Eingang', async () => {
  const ordner = eingang(new File(['kein PDF'], 'test.pdf'));
  await assert.rejects(holeArbeitskopie(ordner), /Dateiinhalt/);
  assert.equal(ordner.dateien.size, 1);
});
