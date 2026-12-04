// Das erste Foto bleibt für dieses Rezept als lokale Datei im Arbeitsspeicher.
// Die ausgerichteten Bildpixel werden nur bei geöffneter Ansicht gehalten.
import { ladeFoto, drehe, verwerfe } from './bild.js';

const begrenze = (wert, min, max) => Math.min(max, Math.max(min, wert));

// Alle Koordinaten beziehen sich auf das Original nach der OCR-Drehung.
export function begrenzeRahmen(cx, cy, breite, hoehe, bildBreite, bildHoehe) {
  const w = Math.round(begrenze(breite, 1, bildBreite));
  const h = Math.round(begrenze(hoehe, 1, bildHoehe));
  return { x: Math.round(begrenze(cx - w / 2, 0, bildBreite - w)),
    y: Math.round(begrenze(cy - h / 2, 0, bildHoehe - h)), w, h };
}

export function icdEditorEinrichten(erneutLesen) {
  const el = (id) => document.getElementById(id);
  const editor = el('icd-original'), anpassen = el('rahmen-anpassen');
  const lupe = el('icd-lupe'), uebersicht = el('icd-uebersicht');
  const breite = el('rahmen-breite'), hoehe = el('rahmen-hoehe');
  const werkzeuge = el('ausschnitt-werkzeuge'), status = el('ausschnitt-status');
  let foto = null, bild = null, winkel = 0, rahmen = null, generation = 0, drag = null;

  function leereBilder() {
    generation++;
    if (bild) verwerfe(bild);
    bild = null;
    drag = null;
    verwerfe(lupe);
    verwerfe(uebersicht);
    werkzeuge.hidden = true;
    status.textContent = '';
  }

  function leeren() {
    leereBilder();
    foto = null;
    rahmen = null;
    anpassen.open = false;
    editor.open = false;
    editor.hidden = true;
  }

  function zeichne() {
    if (!bild || !rahmen) return;
    const { x, y, w, h } = rahmen;
    const skala = Math.min(1, 1200 / Math.max(w, h));
    lupe.width = Math.max(1, Math.round(w * skala));
    lupe.height = Math.max(1, Math.round(h * skala));
    lupe.getContext('2d').drawImage(bild, x, y, w, h, 0, 0, lupe.width, lupe.height);
    breite.value = 100 * w / bild.width;
    hoehe.value = 100 * h / bild.height;
    if (!anpassen.open) return;
    const f = Math.min(1, 900 / Math.max(bild.width, bild.height));
    uebersicht.width = Math.max(1, Math.round(bild.width * f));
    uebersicht.height = Math.max(1, Math.round(bild.height * f));
    const ctx = uebersicht.getContext('2d');
    ctx.drawImage(bild, 0, 0, uebersicht.width, uebersicht.height);
    const sx = uebersicht.width / bild.width, sy = uebersicht.height / bild.height;
    ctx.fillStyle = 'rgba(0,0,0,.4)';
    ctx.beginPath();
    ctx.rect(0, 0, uebersicht.width, uebersicht.height);
    ctx.rect(x * sx, y * sy, w * sx, h * sy);
    ctx.fill('evenodd');
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 6;
    ctx.strokeRect(x * sx, y * sy, w * sx, h * sy);
    ctx.strokeStyle = '#1d4f91';
    ctx.lineWidth = 3;
    ctx.strokeRect(x * sx, y * sy, w * sx, h * sy);
  }

  editor.addEventListener('toggle', async () => {
    if (!editor.open || !foto) { leereBilder(); return; }
    const token = ++generation;
    status.textContent = 'Originalausschnitt wird geladen …';
    let original;
    try {
      original = await ladeFoto(foto);
      if (token !== generation || !editor.open) return;
      bild = drehe(original, winkel);
      if (bild === original) original = null;
      werkzeuge.hidden = false;
      status.textContent = '';
      zeichne();
    } catch {
      if (token === generation) {
        leereBilder();
        status.textContent = 'Ausschnitt konnte nicht angezeigt werden. Bitte den Code vom Rezept eintragen.';
      }
    } finally {
      if (original) verwerfe(original);
    }
  });
  anpassen.addEventListener('toggle', zeichne);

  function setzen(cx, cy, w = rahmen.w, h = rahmen.h) {
    rahmen = begrenzeRahmen(cx, cy, w, h, bild.width, bild.height);
    zeichne();
  }
  for (const regler of [breite, hoehe]) {
    regler.addEventListener('input', (e) => {
      e.stopPropagation();
      if (bild) setzen(rahmen.x + rahmen.w / 2, rahmen.y + rahmen.h / 2,
        bild.width * Number(breite.value) / 100, bild.height * Number(hoehe.value) / 100);
    });
    regler.addEventListener('change', (e) => e.stopPropagation());
  }
  function position(e) {
    const box = uebersicht.getBoundingClientRect();
    return { x: (e.clientX - box.left) * bild.width / box.width, y: (e.clientY - box.top) * bild.height / box.height };
  }
  uebersicht.addEventListener('pointerdown', (e) => {
    if (!bild || drag || e.button !== 0) return;
    const p = position(e);
    const imRahmen = p.x >= rahmen.x && p.x <= rahmen.x + rahmen.w && p.y >= rahmen.y && p.y <= rahmen.y + rahmen.h;
    drag = { id: e.pointerId, dx: imRahmen ? rahmen.x + rahmen.w / 2 - p.x : 0,
      dy: imRahmen ? rahmen.y + rahmen.h / 2 - p.y : 0 };
    uebersicht.setPointerCapture(e.pointerId);
    setzen(p.x + drag.dx, p.y + drag.dy);
  });
  uebersicht.addEventListener('pointermove', (e) => {
    if (!bild || drag?.id !== e.pointerId) return;
    const p = position(e);
    setzen(p.x + drag.dx, p.y + drag.dy);
  });
  uebersicht.addEventListener('lostpointercapture', () => { drag = null; });
  uebersicht.addEventListener('keydown', (e) => {
    if (!bild) return;
    const richtung = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (!richtung) return;
    e.preventDefault();
    setzen(rahmen.x + rahmen.w / 2 + richtung[0] * bild.width / 100,
      rahmen.y + rahmen.h / 2 + richtung[1] * bild.height / 100);
  });
  el('ausschnitt-lesen').addEventListener('click', async () => {
    if (!bild || !rahmen) return;
    const { x, y, w, h } = rahmen;
    const auswahl = document.createElement('canvas');
    const f = Math.min(1, 2400 / Math.max(w, h));
    auswahl.width = Math.max(1, Math.round(w * f));
    auswahl.height = Math.max(1, Math.round(h * f));
    const token = generation;
    try {
      auswahl.getContext('2d').drawImage(bild, x, y, w, h, 0, 0, auswahl.width, auswahl.height);
      status.textContent = 'Der gewählte Ausschnitt wird gelesen …';
      const meldung = await erneutLesen(auswahl);
      if (token === generation) status.textContent = meldung;
    } catch {
      if (token === generation) status.textContent = 'Ausschnitt konnte nicht gelesen werden. Bitte den Code abgleichen.';
    } finally {
      verwerfe(auswahl);
    }
  });
  window.addEventListener('pagehide', leeren);
  return {
    leeren,
    zeigen(datei, ergebnis) {
      leeren();
      foto = datei;
      winkel = ergebnis.winkel;
      const b = ergebnis.icdRahmen;
      const { breite, hoehe } = ergebnis.bild;
      const x0 = begrenze(Math.floor(b.x0), 0, breite - 1), y0 = begrenze(Math.floor(b.y0), 0, hoehe - 1);
      const x1 = begrenze(Math.ceil(b.x1), x0 + 1, breite), y1 = begrenze(Math.ceil(b.y1), y0 + 1, hoehe);
      rahmen = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
      editor.hidden = false;
      editor.open = !ergebnis.felder.icd.sicher;
    },
  };
}
