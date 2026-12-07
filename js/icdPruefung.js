// ICD-Prüfung für Podologie-Verordnungen
// Ergebnis pro Verordnung: "gruen" | "gelb" | "rot" plus Gründe.
// Grundsatz: Die Tabelle ist KEINE abschließende Positivliste.
// Rot nur, wenn eindeutig etwas fehlt. Alles Unklare wird gelb (manuell prüfen).

// ---------------------------------------------------------------------------
// 1) ICD-Tabelle, nach Jahresversion gepflegt
// ---------------------------------------------------------------------------
// Die Tabelle steht in regeln.json unter "icdTabelle" und wird pruefeDiagnose()
// übergeben. Pro Jahr ein Block. Jedes Jahr die neue ICD-10-GM-Version prüfen
// und einen neuen Jahresblock anlegen, alte Jahre stehen lassen (alte Rezepte).
//
// Felder je Code:
//   gruppen:  Diagnosegruppen, für die der Code passt (DF, NF, QF, UI1, UI2)
//   typ:      "primaer" | "stern" | "zusatz"
//   endstellig: false, wenn der Code allein nicht gültig ist (z. B. G62.8)
//   unterteilung: die gültigen Untercodes, wenn endstellig: false
//   bedingt:  Hinweistext, wenn der Code nur unter Bedingungen passt -> gelb
//   pruefen:  Hinweistext, wenn der Eintrag selbst noch geklärt werden muss -> gelb
//             (z. B. Code laut ICD-10-GM nicht vorhanden), zählt nicht als passend

// Diagnosegruppen, bei denen eine therapierelevante Klartextdiagnose zulässig ist
const KLARTEXT_ERLAUBT = ["DF", "NF", "QF"];

// ---------------------------------------------------------------------------
// 2) Codes aus dem erkannten Text holen (mehrere Codes pro Verordnung)
// ---------------------------------------------------------------------------
// Erkennt z. B. "E11.74", "E11.40† G63.2*", "L60.0 R", "G64", "E11.74 GR".
// Kreuz (†) wird von der Texterkennung oft als "+" gelesen.
//
// Aufbau eines Codes:
//   Buchstabe, Ziffern, optional Punkt + Ziffern  (Stellen werden danach geprüft)
//   danach in beliebiger Folge: † + * !  sowie höchstens ein Kennzeichen der
//   Diagnosesicherheit (G V Z A) und eine Seite (L R B).
// Der Code muss danach enden: Textende, Trennzeichen oder der nächste Code.
const CODE_REGEX = new RegExp(
  "([A-Z]) ?(\\d+)( ?\\. ?(\\d*))?" +    // E11.74  (Ziffern zunächst beliebig lang)
  "((?: ?[†+*!])*)(?: ?([GVZA]))?" +     // † / *  und Diagnosesicherheit
  "((?: ?[†+*!])*)(?: ?([LRB]))?" +      // † / *  und Seite
  "((?: ?[†+*!])*)" +
  "(?=$|[^A-Z0-9]|[A-Z] ?\\d)",          // danach kein weiterer Buchstabe/keine Ziffer
  "g"
);
const TRENNER = /[\s,;/]+/g;
const STELLEN_OK = (zahl, punkt, nachkomma) =>
  zahl.length === 2 && (!punkt || (nachkomma.length >= 1 && nachkomma.length <= 2));

// Texterkennung liest 0 oft als O. Ersetzt wird ein O direkt neben einer
// Ziffer (auch mit Punkt dazwischen), so lange, bis sich nichts mehr ändert.
// (Ohne "Lookbehind", damit es auch auf iPhones vor iOS 16.4 läuft.)
function oZuNull(text) {
  let t = text, vorher;
  do {
    vorher = t;
    t = t.replace(/(\d\.?)O/g, (_, davor) => davor + "0")
         .replace(/O(\.?\d)/g, (_, danach) => "0" + danach);
  } while (t !== vorher);
  return t;
}

// Zerlegt das ICD-Feld. Ergebnis:
//   funde:     gültig geschriebene Codes
//   ungueltig: Codes mit falscher Stellenzahl, z. B. "E11.745" oder "E117.4"
//   unerkannt: Reste, die gar nicht als Code lesbar sind, z. B. "11.74"
export function zerlegeIcdText(text) {
  let t = String(text ?? "").toUpperCase().replace(/\s+/g, " ");
  t = t.replace(/(\d),(\d)/g, "$1.$2");   // Komma zwischen Ziffern = Punkt
  t = oZuNull(t);

  const funde = [], ungueltig = [], unerkannt = [];
  let letztesEnde = 0;
  const rest = (stueck) => {
    const r = stueck.replace(TRENNER, " ").trim();
    if (r) unerkannt.push(r);
  };

  for (const m of t.matchAll(CODE_REGEX)) {
    const [ganz, buchstabe, zahl, punkt, nachkomma = "", z1, sicherheit, z2, seite, z3] = m;
    rest(t.slice(letztesEnde, m.index));
    letztesEnde = m.index + ganz.length;

    const roh = ganz.trim();
    if (!STELLEN_OK(zahl, punkt, nachkomma)) { ungueltig.push(roh); continue; }

    const zeichen = (z1 || "") + (z2 || "") + (z3 || "");
    funde.push({
      code: punkt ? `${buchstabe}${zahl}.${nachkomma}` : `${buchstabe}${zahl}`,
      kreuz: zeichen.includes("†") || zeichen.includes("+"),
      stern: zeichen.includes("*"),
      ausrufezeichen: zeichen.includes("!"),
      kennzeichen: sicherheit ?? null, // G/V/Z/A = Diagnosesicherheit
      seite: seite ?? null,            // L/R/B
      roh,
    });
  }
  rest(t.slice(letztesEnde));
  return { funde, ungueltig, unerkannt };
}

export function formatiereIcd(c) {
  const zusatz = (c.kreuz ? '†' : '') + (c.stern ? '*' : '') + (c.ausrufezeichen ? '!' : '');
  return [c.code + zusatz, c.kennzeichen, c.seite].filter(Boolean).join(' ');
}

export function icdSchluessel(text) {
  const { funde, ungueltig, unerkannt } = zerlegeIcdText(text);
  if (!funde.length || ungueltig.length || unerkannt.length) return null;
  return [...new Set(funde.map(formatiereIcd))].sort().join(' | ');
}

export function codesAusText(text) {
  return zerlegeIcdText(text).funde;
}

// Welcher Jahresblock gilt? Das Jahr der Ausstellung, sonst der neueste vorhandene.
function waehleVersion(tabelle, jahr) {
  if (tabelle[jahr]) return { jahr, version: tabelle[jahr], ersatz: false };
  const jahre = Object.keys(tabelle).map(Number).filter(Number.isFinite).sort((a, b) => a - b);
  if (jahre.length === 0) return null;
  const neuestes = jahre[jahre.length - 1];
  return { jahr: neuestes, version: tabelle[neuestes], ersatz: true };
}

// ---------------------------------------------------------------------------
// 3) Prüfung einer Verordnung
// ---------------------------------------------------------------------------
// vo = { ausstellungsdatum: Date, diagnosegruppe: "DF", icdText: "...", klartext: "..." }
// tabelle = regeln.icdTabelle
// Ergebnis: { status, gruende, hinweise, codes }
//   gruende:  warum das Ergebnis so ist (bei Grün: "Diagnose passt ...")
//   hinweise: zur Information, ändern die Farbe nicht
export function pruefeDiagnose(vo, tabelle) {
  const gruende = [];
  const hinweise = [];
  let status = "gruen";
  const hoch = s => { if (s === "rot" || (s === "gelb" && status === "gruen")) status = s; };

  const gruppe = (vo.diagnosegruppe || "").toUpperCase().trim();
  if (!gruppe) { hoch("rot"); gruende.push("Keine Diagnosegruppe angegeben."); }

  const { funde: codes, ungueltig, unerkannt } = zerlegeIcdText(vo.icdText || "");
  const klartext = (vo.klartext || "").trim();
  const nichtLesbar = [...ungueltig, ...unerkannt];

  // Kennzeichen A (ausgeschlossen): Der Code zählt nicht als Diagnose.
  const ausgeschlossen = codes.filter(c => c.kennzeichen === "A");
  const zaehlen = codes.filter(c => c.kennzeichen !== "A");

  // "Diagnose fehlt" kommt vor der Jahresprüfung.
  // Rot nur, wenn wirklich nichts da ist: kein Code (außer mit A), nichts
  // Unlesbares und kein Klartext. Ein falsch geschriebener Code ist Gelb.
  if (zaehlen.length === 0 && nichtLesbar.length === 0 && !klartext) {
    hoch("rot");
    if (ausgeschlossen.length > 0) {
      gruende.push(`${ausgeschlossen.map(c => c.roh).join(", ")}: als ausgeschlossen (A) gekennzeichnet – zählt nicht als Diagnose. Eine andere Diagnose ist nicht angegeben.`);
    } else {
      gruende.push("Weder ICD-Code noch Diagnose im Klartext gefunden.");
    }
    return { status, gruende, hinweise, codes };
  }

  for (const c of ausgeschlossen) {
    hinweise.push(`${c.roh}: als ausgeschlossen (A) gekennzeichnet – zählt nicht als Diagnose.`);
  }
  // Falsches Format (E11.745, E117.4) und unlesbare Reste (11.74): immer Gelb
  for (const r of nichtLesbar) {
    hoch("gelb"); gruende.push(`nicht erkannt: „${r}“ – Code prüfen.`);
  }

  const jahr = vo.ausstellungsdatum?.getFullYear?.();
  const wahl = waehleVersion(tabelle || {}, jahr);
  if (!wahl) {
    hoch("gelb"); gruende.push("Keine ICD-Tabelle hinterlegt – Diagnose manuell prüfen.");
    return { status, gruende, hinweise, codes };
  }
  const version = wahl.version;
  if (wahl.ersatz) {
    hinweise.push(Number.isFinite(jahr)
      ? `Tabelle ${wahl.jahr} verwendet, ${jahr} noch nicht geprüft.`
      : `Tabelle ${wahl.jahr} verwendet (Ausstellungsjahr unbekannt).`);
  }

  let passenderPrimaercode = false;
  const falscheGruppe = []; // bekannte Primärcodes, die zu einer anderen Gruppe gehören
  const hatKreuzOderPrimaer = zaehlen.some(c => c.kreuz || version.codes[c.code]?.typ === "primaer");

  for (const c of zaehlen) {
    const eintrag = version.codes[c.code];

    if (c.kennzeichen === "V") {
      hoch("gelb"); gruende.push(`${c.roh}: als Verdachtsdiagnose (V) gekennzeichnet – bitte mit Praxis klären.`);
    }
    if (c.kennzeichen === "Z") {
      hoch("gelb"); gruende.push(`${c.roh}: als „Zustand nach“ (Z) gekennzeichnet – bitte mit Praxis klären.`);
    }
    if (!eintrag) {
      hoch("gelb"); gruende.push(`${c.code}: nicht in der Tabelle – manuell prüfen (Liste ist nicht abschließend).`);
      continue;
    }
    if (eintrag.pruefen) {
      hoch("gelb"); gruende.push(`${c.code}: ${eintrag.pruefen}.`);
      continue;
    }
    if (eintrag.endstellig === false) {
      hoch("gelb"); gruende.push(`${c.code}: nicht endstellig (gültig: ${(eintrag.unterteilung || []).join(", ")}) – manuell prüfen.`);
      continue;
    }
    if (eintrag.typ === "zusatz") continue; // Zusatzcodes allein entscheiden nichts
    if (eintrag.typ === "stern") {
      if (!hatKreuzOderPrimaer) { hoch("gelb"); gruende.push(`${c.code}: Sterncode ohne zugehörigen Primärcode (†).`); }
      continue;
    }
    if (eintrag.gruppen.includes(gruppe)) {
      if (eintrag.bedingt) { hoch("gelb"); gruende.push(`${c.code}: passt ${eintrag.bedingt}.`); }
      else passenderPrimaercode = true;
    } else {
      falscheGruppe.push(c.code);
    }
  }

  if (!passenderPrimaercode && gruppe) {
    const bisherGruen = status === "gruen";
    // Konkret sagen, wohin ein bekannter Code gehört ("L60.0 gehört zu UI1, UI2, nicht zu DF")
    for (const code of falscheGruppe) {
      hoch("gelb"); gruende.push(`${code} gehört zu ${version.codes[code].gruppen.join(", ")}, nicht zu ${gruppe} – manuell prüfen.`);
    }
    if (bisherGruen) {
      if (klartext && KLARTEXT_ERLAUBT.includes(gruppe)) {
        hoch("gelb"); gruende.push("Kein passender Code, aber Klartextdiagnose vorhanden – auf Therapierelevanz prüfen.");
      } else if (falscheGruppe.length === 0) {
        hoch("gelb"); gruende.push(`Kein Code gefunden, der sicher zu ${gruppe} passt – manuell prüfen.`);
      }
    }
  }

  if (status === "gruen") gruende.push("Diagnose passt zur Diagnosegruppe.");
  return { status, gruende, hinweise, codes };
}
