// Nur eine ausdrücklich zum Löschen bereitgestellte Arbeitskopie verarbeiten.
export const EINGANG = 'RezeptCheck-Eingang';
const MAX_BYTES = 32 * 1024 * 1024;
const TYPEN = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', pdf: 'application/pdf' };

export class EingangFehler extends Error {}

function passtZumTyp(bytes, typ) {
  const signatur = typ === 'application/pdf' ? [37, 80, 68, 70, 45]
    : typ === 'image/png' ? [137, 80, 78, 71, 13, 10, 26, 10] : [255, 216, 255];
  return signatur.every((wert, index) => bytes[index] === wert);
}

export async function holeArbeitskopie(ordner, aktiv = () => true) {
  if (ordner.name !== EINGANG) throw new EingangFehler('Bitte den Ordner RezeptCheck-Eingang wählen.');
  let eintrag;
  for await (const handle of ordner.values()) {
    if (eintrag || handle.kind !== 'file') {
      throw new EingangFehler('Der Eingang muss genau eine Datei und keine Unterordner enthalten. Bitte den Ordner prüfen.');
    }
    eintrag = handle;
  }
  if (!eintrag) throw new EingangFehler('Der Eingang ist leer. Bitte den Scan vollständig speichern und erneut einlesen.');
  const typ = TYPEN[eintrag.name.toLowerCase().match(/\.(png|jpe?g|pdf)$/)?.[1]];
  if (!typ) throw new EingangFehler('Bitte eine PNG-, JPEG- oder PDF-Arbeitskopie bereitstellen. Die Datei liegt weiter im Eingang.');
  const datei = await eintrag.getFile();
  if (!datei.size || datei.size > MAX_BYTES) throw new EingangFehler('Der Scan ist leer oder größer als 32 MiB. Bitte den Eingang prüfen.');
  const bytes = new Uint8Array(await datei.arrayBuffer());
  if (!passtZumTyp(bytes, typ)) throw new EingangFehler('Dateiinhalt und Format passen nicht zusammen. Die Datei liegt weiter im Eingang.');
  const aktuell = await ordner.getFileHandle(eintrag.name);
  const stand = await aktuell.getFile();
  if (!await eintrag.isSameEntry(aktuell) || stand.size !== datei.size || stand.lastModified !== datei.lastModified || !aktiv()) {
    throw new EingangFehler('Der Vorgang wurde unterbrochen oder die Datei wurde geändert. Bitte den Eingang prüfen.');
  }
  // Blob aus den gelesenen Bytes, unabhängig vom Dateihandle auf dem Gerät.
  const kopie = new Blob([bytes], { type: typ });
  try {
    await ordner.removeEntry(eintrag.name);
    try {
      await ordner.getFileHandle(eintrag.name);
    } catch (fehler) {
      if (fehler.name === 'NotFoundError') return kopie;
      throw fehler;
    }
  } catch {
    // Auch nach einem erfolgreichen removeEntry kann die Nachkontrolle scheitern.
  }
  throw new EingangFehler('Löschung nicht bestätigt. Bitte den Scanordner prüfen und die Arbeitskopie gegebenenfalls selbst löschen.');
}
