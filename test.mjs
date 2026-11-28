import { readFileSync } from "node:fs";
import { pruefeDiagnose, codesAusText } from "./js/icdPruefung.js";
const tabelle = JSON.parse(readFileSync(new URL("./regeln.json", import.meta.url), "utf8")).icdTabelle;
const d = new Date("2026-11-20");
const faelle = [
  ["DF mit E13.74", { diagnosegruppe:"DF", icdText:"E13.74", ausstellungsdatum:d }],
  ["NF mit G64", { diagnosegruppe:"NF", icdText:"G64", ausstellungsdatum:d }],
  ["NF mit G62.8", { diagnosegruppe:"NF", icdText:"G62.8", ausstellungsdatum:d }],
  ["NF mit G61.0", { diagnosegruppe:"NF", icdText:"G61.0", ausstellungsdatum:d }],
  ["NF nur Sterncode", { diagnosegruppe:"NF", icdText:"G63.2*", ausstellungsdatum:d }],
  ["NF Kreuz+Stern, Kreuz unbekannt", { diagnosegruppe:"NF", icdText:"E11.40+ G63.2*", ausstellungsdatum:d }],
  ["UI1 mit L60.0 R", { diagnosegruppe:"UI1", icdText:"L60.0 R", ausstellungsdatum:d }],
  ["QF nur Klartext", { diagnosegruppe:"QF", klartext:"Querschnittlähmung Th10", ausstellungsdatum:d }],
  ["DF leer", { diagnosegruppe:"DF", ausstellungsdatum:d }],
  ["OCR O statt 0", { diagnosegruppe:"UI2", icdText:"L6O.O", ausstellungsdatum:d }],
  ["Jahr 2027", { diagnosegruppe:"DF", icdText:"E13.74", ausstellungsdatum:new Date("2027-01-05") }],
];
for (const [n,v] of faelle) {
  const r=pruefeDiagnose(v, tabelle);
  const hinweise = r.hinweise.length ? ` [Hinweis: ${r.hinweise.join(" | ")}]` : "";
  console.log(n.padEnd(34), r.status.padEnd(5), r.gruende.join(" | ") + hinweise);
}
