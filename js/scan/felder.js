// Felder aus dem Ergebnis der Texterkennung herausziehen.
// Diese Datei kennt keine Oberfläche und kein Bild: Sie bekommt Wörter mit
// Positionen und liefert Werte. Dadurch lässt sie sich mit Node testen.

import { zerlegeIcdText } from '../icdPruefung.js';

// --- Wörter aus den Tesseract-Blöcken ------------------------------------------

// Flache Liste: { text, konfidenz, x0, y0, x1, y1, zeile }
export function worteAus(bloecke) {
  const worte = [];
  let zeilenNr = 0;
  for (const b of bloecke ?? []) {
    for (const p of b.paragraphs ?? []) {
      for (const z of p.lines ?? []) {
        for (const w of z.words ?? []) {
          worte.push({
            text: w.text ?? '',
            konfidenz: w.confidence ?? 0,
            x0: w.bbox.x0, y0: w.bbox.y0, x1: w.bbox.x1, y1: w.bbox.y1,
            zeile: zeilenNr,
          });
        }
        zeilenNr++;
      }
    }
  }
  return worte;
}

// --- Beschriftungen finden ---------------------------------------------------------

// Nur Buchstaben, klein, Umlaute vereinfacht
export function nurBuchstaben(text) {
  return text.toLowerCase()
    .replace(/ä/g, 'a').replace(/ö/g, 'o').replace(/ü/g, 'u').replace(/ß/g, 'ss')
    .replace(/[^a-z0-9]/g, '');
}

export function abstand(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
  }
  return d[a.length][b.length];
}

// Ist das Wort (ungefähr) eines der gesuchten? Toleranz wächst mit der Wortlänge.
export function passtZu(wort, varianten) {
  const w = nurBuchstaben(wort);
  if (w.length < 3) return false;
  return varianten.some((v) => {
    if (w === v) return true;
    const erlaubt = Math.floor(v.length / 5);
    return erlaubt > 0 && Math.abs(w.length - v.length) <= erlaubt && abstand(w, v) <= erlaubt;
  });
}

// Beschriftungen auf Muster 13 (Heilmittelverordnung)
export const BESCHRIFTUNGEN = {
  datum: ['datum'],
  geb: ['geb', 'gebam'],
  icd: ['icd', 'icd10', 'icd10code', 'icd10gm'],
  code: ['code'],
  diagnosegruppe: ['diagnosegruppe', 'diagnose', 'gruppe'],
  behandlungsrelevant: ['behandlungsrelevante', 'diagnosen'],
  leitsymptomatik: ['leitsymptomatik', 'patientenindividuelle'],
  heilmittel: ['heilmittel', 'heilmittelverordnung'],
  dringlich: ['dringlicher', 'behandlungsbedarf'],
};

export function findeBeschriftungen(worte) {
  const gefunden = {};
  for (const [name, varianten] of Object.entries(BESCHRIFTUNGEN)) {
    gefunden[name] = worte.filter((w) => passtZu(w.text, varianten));
  }
  return gefunden;
}

// --- Formularmodell (Muster 13) ------------------------------------------------------
// Lage der Beschriftungen (linke obere Ecke) und der Wertefelder in Prozent der
// Bildbreite/-höhe, gemessen am 28.11.2026 an einem Beispielfoto (test6).
// Auf anderen Fotos ist das Blatt verschoben und anders groß; das wird über
// die gefundenen Beschriftungen ausgeglichen (Maßstab + Verschiebung je Achse).
export const MODELL = {
  anker: {
    titel: { varianten: ['heilmittelverordnung'], x: 66.7, y: 5.6 },
    geb: { varianten: ['geb', 'gebam'], x: 52.3, y: 14.5 },
    datum: { varianten: ['datum'], x: 47.0, y: 27.3 },
    behandlungsrelevante: { varianten: ['behandlungsrelevante'], x: 5.9, y: 32.2 },
    diagnosen: { varianten: ['diagnosen'], x: 28.3, y: 32.3 },
    icd: { varianten: ['icd10', 'icd'], x: 6.1, y: 33.8 },
    code: { varianten: ['code'], x: 12.7, y: 33.8 },
    diagnoseStrich: { varianten: ['diagnose'], x: 6.6, y: 42.2 },
    leit1: { varianten: ['leitsymptomatik'], x: 26.6, y: 42.2 },
    leit2: { varianten: ['leitsymptomatik'], x: 6.7, y: 45.7 },
    patInd: { varianten: ['patientenindividuelle'], x: 79.5, y: 42.2 },
    heilmittel: { varianten: ['heilmittel'], x: 7.5, y: 55.4 },
    behandlungsbedarf: { varianten: ['behandlungsbedarf'], x: 23.9, y: 78.8 },
  },
  // Anker, die auf dem Formular nur einmal vorkommen: damit wird zuerst grob ausgerichtet
  eindeutig: ['titel', 'datum', 'behandlungsrelevante', 'icd', 'code', 'behandlungsbedarf'],
  felder: {
    datum: { x0: 45.5, y0: 28.6, x1: 63.5, y1: 31.8 },     // Ausstellungsdatum unter „Datum“
    icd: { x0: 4.5, y0: 34.9, x1: 24.0, y1: 42.0 },        // bis zu zwei Codes unter „ICD-10 - Code“
    klartext: { x0: 24.5, y0: 34.9, x1: 98.0, y1: 42.0 },  // Diagnosetext rechts neben den Codes
    gruppe: { x0: 16.8, y0: 41.3, x1: 26.0, y1: 45.6 },    // rechts neben „Diagnose-gruppe“
  },
};

// Gewichtete Ausgleichsgerade je Achse: bild = s * modell + d
function passeAn(paare, gewicht = () => 1) {
  const achse = (m, b) => {
    let sw = 0, sm = 0, sb = 0, smm = 0, smb = 0;
    for (const p of paare) {
      const w = gewicht(p);
      sw += w; sm += w * p[m]; sb += w * p[b]; smm += w * p[m] * p[m]; smb += w * p[m] * p[b];
    }
    const nenner = sw * smm - sm * sm;
    if (paare.length < 2 || Math.abs(nenner) < 1e-6) {
      return { s: 1, d: sw ? (sb - sm) / sw : 0 }; // nur verschieben
    }
    const s = (sw * smb - sm * sb) / nenner;
    return { s, d: (sb - s * sm) / sw };
  };
  return { x: achse('mx', 'bx'), y: achse('my', 'by') };
}

const abbilden = (t, x, y) => ({ x: t.x.s * x + t.x.d, y: t.y.s * y + t.y.d });

// Findet die Beschriftungen, richtet das Modell aus und liefert die Feldbereiche
// in Prozent des Bildes. Ergebnis:
//   { anker: { name: {x, y, rest} }, bereiche: { feld: {x0,y0,x1,y1} }, lageSicher, hinweis }
export function bestimmeLage(worte, breite, hoehe) {
  const pct = (w) => ({ x: (w.x0 / breite) * 100, y: (w.y0 / hoehe) * 100, w });
  const kandidaten = {};
  for (const [name, a] of Object.entries(MODELL.anker)) {
    kandidaten[name] = worte.filter((w) => passtZu(w.text, a.varianten)).map(pct);
  }

  // 1. Grob: eindeutige Anker (bei mehreren Treffern den mit der besten Erkennung)
  let paare = [];
  for (const name of MODELL.eindeutig) {
    const k = kandidaten[name];
    if (!k.length) continue;
    const bester = k.reduce((a, b) => (b.w.konfidenz > a.w.konfidenz ? b : a));
    paare.push({ name, mx: MODELL.anker[name].x, my: MODELL.anker[name].y, bx: bester.x, by: bester.y });
  }
  let t = passeAn(paare);

  // 2. Alle Anker: jeweils den Treffer nehmen, der der Vorhersage am nächsten liegt
  paare = [];
  for (const [name, a] of Object.entries(MODELL.anker)) {
    const soll = abbilden(t, a.x, a.y);
    let bester = null, bestAbstand = Infinity;
    for (const k of kandidaten[name]) {
      const d = Math.hypot(k.x - soll.x, k.y - soll.y);
      if (d < bestAbstand) { bestAbstand = d; bester = k; }
    }
    if (bester && bestAbstand < 8) paare.push({ name, mx: a.x, my: a.y, bx: bester.x, by: bester.y });
  }
  // 3. Ausreißer (mehr als 3 % daneben) entfernen und neu anpassen
  t = passeAn(paare);
  paare = paare.filter((p) => {
    const v = abbilden(t, p.mx, p.my);
    return Math.hypot(v.x - p.bx, v.y - p.by) < 3;
  });
  t = passeAn(paare);

  // 4. Je Feld: Anker in der Nähe zählen stärker (Handyfotos sind nie ganz plan)
  const bereiche = {};
  for (const [feld, f] of Object.entries(MODELL.felder)) {
    const mx = (f.x0 + f.x1) / 2, my = (f.y0 + f.y1) / 2;
    const lokal = paare.length >= 2
      ? passeAn(paare, (p) => 1 / (1 + (Math.hypot(p.mx - mx, p.my - my) / 12) ** 2))
      : t;
    const a = abbilden(lokal, f.x0, f.y0), b = abbilden(lokal, f.x1, f.y1);
    bereiche[feld] = { x0: a.x, y0: a.y, x1: b.x, y1: b.y };
  }

  const anker = {};
  for (const p of paare) {
    const v = abbilden(t, p.mx, p.my);
    anker[p.name] = { x: p.bx, y: p.by, rest: Math.hypot(v.x - p.bx, v.y - p.by) };
  }
  const lageSicher = paare.length >= 3;
  return {
    anker,
    bereiche,
    lageSicher,
    hinweis: lageSicher ? '' : `Nur ${paare.length} Formularbeschriftung(en) erkannt – Lage der Felder unsicher.`,
  };
}

// Worte, deren Mitte in einem Bereich (Prozent) liegt, als Text (zeilenweise)
export function textImBereich(worte, bereich, breite, hoehe) {
  const drin = worte.filter((w) => {
    const cx = (((w.x0 + w.x1) / 2) / breite) * 100, cy = (((w.y0 + w.y1) / 2) / hoehe) * 100;
    return cx >= bereich.x0 && cx <= bereich.x1 && cy >= bereich.y0 && cy <= bereich.y1;
  });
  const zeilen = new Map();
  for (const w of drin) zeilen.set(w.zeile, [...(zeilen.get(w.zeile) ?? []), w]);
  return [...zeilen.values()].map((z) => z.sort((a, b) => a.x0 - b.x0).map((w) => w.text).join(' ')).join('\n');
}

// --- Werte deuten -----------------------------------------------------------------------

// Datum aus gelesenem Text. Ergebnis: { wert: 'TT.MM.JJJJ' | '', sicher, grund }
export function deuteDatum(text, heute) {
  const t = String(text ?? '').replace(/\s+/g, '').replace(/,/g, '.');
  let m = t.match(/(\d{1,2})\.(\d{1,2})\.(\d{4}|\d{2})(?!\d)/);
  let ohnePunkte = false;
  if (!m) {
    const z = t.replace(/\D/g, '');
    m = z.match(/^(\d{2})(\d{2})(\d{4}|\d{2})$/);
    ohnePunkte = Boolean(m);
  }
  if (!m) return { wert: '', sicher: false, grund: 'kein Datum gefunden' };
  const tag = Number(m[1]), monat = Number(m[2]);
  const jahr = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
  const probe = new Date(Date.UTC(jahr, monat - 1, tag));
  if (probe.getUTCMonth() !== monat - 1 || probe.getUTCDate() !== tag) {
    return { wert: '', sicher: false, grund: 'Datum ungültig gelesen' };
  }
  const wert = `${String(tag).padStart(2, '0')}.${String(monat).padStart(2, '0')}.${jahr}`;
  if (heute) {
    const tage = (Date.UTC(heute.j, heute.m - 1, heute.t) - probe.getTime()) / 864e5;
    if (tage < 0) return { wert, sicher: false, grund: 'Datum liegt in der Zukunft' };
    if (tage > 730) return { wert, sicher: false, grund: 'Datum ist über zwei Jahre alt' };
  }
  if (ohnePunkte) return { wert, sicher: false, grund: 'Punkte im Datum nicht erkannt' };
  return { wert, sicher: true, grund: '' };
}

// --- Mehrere Lesungen zusammenführen --------------------------------------------------

// Mehrheitsentscheid (Datum): sicher nur, wenn mindestens zwei Lesungen denselben
// Wert ergeben und keine andere Lesung einen anderen gültigen Wert liefert
export function waehleKonsens(kandidaten) {
  const mitWert = kandidaten.filter((k) => k.wert);
  if (!mitWert.length) return kandidaten[0] ?? { wert: '', sicher: false, grund: 'nichts gelesen' };
  const zaehl = new Map();
  for (const k of mitWert) zaehl.set(k.wert, (zaehl.get(k.wert) ?? 0) + 1);
  const [wert, anzahl] = [...zaehl.entries()].sort((a, b) => b[1] - a[1])[0];
  if (zaehl.size > 1) {
    return { wert, sicher: false, grund: `unterschiedlich gelesen (${zaehl.size} Varianten) – bitte prüfen` };
  }
  if (anzahl < 2) return { wert, sicher: false, grund: 'nur einmal gelesen – bitte prüfen' };
  const einzeln = mitWert.find((k) => !k.sicher);
  return { wert, sicher: !einzeln, grund: einzeln ? einzeln.grund : '' };
}

// Diagnosegruppe: sicher nur, wenn alle exakten Treffer übereinstimmen
export function waehleEindeutig(kandidaten) {
  const exakt = [...new Set(kandidaten.filter((k) => k.sicher).map((k) => k.wert))];
  if (exakt.length === 1) return kandidaten.find((k) => k.sicher);
  if (exakt.length > 1) return { wert: '', sicher: false, grund: `widersprüchlich gelesen: ${exakt.join(' / ')}` };
  return kandidaten[0] ?? { wert: '', sicher: false, grund: 'nichts gelesen' };
}

// Der Scan erkennt nur die Gruppen, die die App prüft. UI1/UI2 wählt die
// Rezeption von Hand (die App prüft sie nicht, siehe regeln.json "geprueft").
export const GRUPPEN = ['DF', 'NF', 'QF'];

// ICD-Codes aus gelesenem Text (bis zu zwei Codefelder, ggf. mit †, *, Kennzeichen).
// Sicher nur, wenn alles Gelesene als Code verstanden wurde.
export function deuteIcd(text) {
  const z = zerlegeIcdText(text);
  const codes = [...z.funde];
  const gruende = [];
  // "E1474" (Punkt nicht erkannt) -> "E14.74", aber unsicher
  for (const roh of z.ungueltig) {
    const m = roh.replace(/\s/g, '').match(/^([A-Z])(\d{2})(\d{1,2})([†+*!]*)$/);
    if (m) {
      codes.push({ code: `${m[1]}${m[2]}.${m[3]}`, kreuz: /[†+]/.test(m[4]), stern: m[4].includes('*'), kennzeichen: null, seite: null });
      gruende.push(`Punkt in „${roh}“ ergänzt`);
    } else {
      gruende.push(`„${roh}“ ist kein gültiger Code`);
    }
  }
  for (const r of z.unerkannt) gruende.push(`„${r}“ nicht erkannt`);
  if (!codes.length) return { wert: '', codes: [], sicher: false, grund: gruende.join('; ') || 'kein ICD-Code erkannt' };
  const wert = codes.map((c) => `${c.code}${c.kreuz ? '†' : ''}${c.stern ? '*' : ''}${c.kennzeichen ? ` ${c.kennzeichen}` : ''}${c.seite ? ` ${c.seite}` : ''}`).join(' ');
  return { wert, codes: codes.map((c) => c.code), sicher: gruende.length === 0, grund: gruende.join('; ') };
}

// Klartext: Zeilen zusammenfügen, sicher ab ausreichender Erkennungsgüte
export function deuteKlartext(text, konfidenz) {
  const wert = String(text ?? '').split(/\n+/).map((z) => z.trim()).filter(Boolean).join('; ');
  if (!wert) return { wert: '', sicher: false, grund: 'kein Text gelesen' };
  const sicher = (konfidenz ?? 0) >= 75;
  return { wert, sicher, grund: sicher ? '' : `Erkennung unsicher (${Math.round(konfidenz ?? 0)} %)` };
}

// Diagnosegruppe: nur ein exakter Treffer ist sicher.
export function deuteGruppe(text) {
  const t = String(text ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (GRUPPEN.includes(t)) return { wert: t, sicher: true, grund: '' };
  return { wert: '', sicher: false, grund: t ? `gelesen: „${t}“ – keine gültige Diagnosegruppe` : 'nichts gelesen' };
}
