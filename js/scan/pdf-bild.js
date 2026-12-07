import { getDocument, GlobalWorkerOptions } from '../../vendor/pdfjs/build/pdf.min.mjs';

GlobalWorkerOptions.workerSrc = new URL('../../vendor/pdfjs/build/pdf.worker.min.mjs', import.meta.url).href;

export async function pdfAlsBild(datei) {
  const auftrag = getDocument({
    data: new Uint8Array(await datei.arrayBuffer()),
    useWasm: false, useSystemFonts: false, isEvalSupported: false, stopAtErrors: true,
    maxImageSize: 32_000_000, verbosity: 0,
    wasmUrl: new URL('../../vendor/pdfjs/wasm/', import.meta.url).href,
  });
  const canvas = document.createElement('canvas');
  try {
    const pdf = await auftrag.promise;
    if (pdf.numPages !== 1) throw new Error('Mehrseitige PDF');
    const seite = await pdf.getPage(1);
    const format = seite.getViewport({ scale: 1 });
    const faktor = Math.min(300 / 72, 3508 / Math.max(format.width, format.height));
    const viewport = seite.getViewport({ scale: faktor });
    canvas.width = Math.ceil(viewport.width);
    canvas.height = Math.ceil(viewport.height);
    await seite.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
    const bild = await new Promise((fertig) => canvas.toBlob(fertig, 'image/png'));
    if (!bild) throw new Error('PDF-Bild fehlt');
    return bild;
  } finally {
    canvas.width = canvas.height = 0;
    await auftrag.destroy();
  }
}
