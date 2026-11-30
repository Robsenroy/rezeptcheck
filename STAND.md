# Stand Scan (Version 2) – Messungen

Stand: 30.11.2026. Diese Datei hält fest, was gemessen wurde und welche Regeln daraus
folgen. Sie enthält nur Zähler, keine Codes, Daten oder Texte aus Rezeptfotos.

Entwicklungsfotos: Runde 1 (8 Fotos, 2160 px, davon 5 UI) und R2G (22 Fotos, 3024 × 4032).
Alle sind Kopien ohne roten Formulardruck. Die Abnahme folgt mit Runde 3 (Originalrezepte).

## Grundregeln

- **Falsch, aber sicher muss 0 bleiben.** Ein falsches Grün ist teurer als ein falsches Rot.
- Ein Feld ist nur sicher, wenn mindestens zwei saubere Lesungen dasselbe ergeben und keine
  Lesung etwas anderes.
- Jede Änderung an der Erkennung wird zuerst gemessen (Schattenleser in der Auswertung),
  bewertet nach **neuen Grüns UND Beinahe-Unfällen**, nicht nur nach falsch-aber-sicher.
  - Beinahe-Unfall: Leser sind sich über einen falschen Wert so einig, dass es für sich
    allein Grün gäbe; nur der Widerspruch eines weiteren Lesers hat Grün verhindert.
  - Ein zusätzlicher Leser kann Widersprüche erzeugen, aber auch einer bisher einzelnen
    Lesung zustimmen und so neues Grün erzeugen.
- **Ein neuer Leser zählt nur als eigene Stimme, wenn er ein anderes Bild oder eine andere
  Vorverarbeitung liest.** Zwei Leser auf demselben Ausschnitt machen dieselben Fehler
  (gemessen: B1 und 48 px lasen 2× denselben falschen Code). B1 + 48 px = eine Quelle.
- Leser, die nur Ziffern erlauben, liefern immer etwas Gültiges; ihre Fehler sehen sauber aus.
- Die 20-%-Konfidenzschwelle beim Datum ist nicht endgültig festgelegt; entschieden wird mit
  Originalfotos.

## Werkzeuge

- `tests/scan-auswertung.html` (nur lokal, liest `beispielrezepte/`):
  - ohne Parameter Runde 1, `?ordner=R2G` für R2G
  - Abschnitt „Messung je Leser“: Fälle, Widerspruchsmuster, Beinahe-Unfälle, Ergebnis ohne
    einen Leser, Obergrenzen (`window.__messung`, `window.__obergrenze`)
  - `?schatten=1`: zusätzlich Schattenleser (`window.__schatten`), etwa doppelte Laufzeit
- `tests/scan-messung.js`: rechnet die Lesungen der App mit denselben Funktionen nach
  (Nachrechnung stimmte bei allen 30 Fotos).
- `tests/schattenleser.js`: baut Durchgang 1, Formularlage und Drehung nach und liest
  zusätzliche Varianten. Kontrolle: Der Nachbau liest den 48-px-ICD-Ausschnitt genau wie die
  App (30/30 gleich).

## Schritt A: Messung je Leser (Stand nach Schritt B)

Leser – ICD: 32 px, 48 px, Durchgang 1 (D1). Datum: 64 px, 48 px, D1.

| | R2G (22) | Runde 1 (8) |
|---|---|---|
| ICD richtig / sicher | 18 / 5 | 7 / 4 |
| Datum richtig / sicher | 21 / 16 | 8 / 6 |
| Gruppe sicher + richtig | 21 | 3 (UI wird nicht gescannt) |
| Komplett sicher + richtig | 5/22 (23 %) | 2/8 (25 %) |
| Falsch, aber sicher | 0 | 0 |
| Beinahe-Unfälle ICD / Datum | 0 / 0 | 0 / 0 |

ICD, warum nicht grün (R2G): 8× Widerspruch, 5× einig aber unsauber (alle richtig; Gründe:
erstes Zeichen korrigiert, Rest nicht erkannt), 3× nur eine Lesung (alle richtig), 1× nichts.

Leserqualität ICD (R2G, richtig / davon sauber; falsch / davon sauber):
32 px 16/10; 3/2 · 48 px 12/5; 5/0 · D1 9/3; 6/0. Der 32-px-Leser ist der beste, lag aber 2×
falsch **und** sauber.

Durchgang 1 bleibt: Ohne D1 wären es ICD R2G 4 (statt 5), R1 6 (statt 4), Datum R2G 13
(statt 16), R1 3 (statt 6). D1 ist bei 15 von 16 (R2G) und 6 von 6 (R1) Datums-Grüns einer
der übereinstimmenden Leser.

## Schattenleser (verworfen)

| | R2G | Runde 1 | Beinahe / falsch-sicher |
|---|---|---|---|
| B1 (48-px-Ausschnitt zeilenweise, PSM 7) statt 48 px | 5 (+1/−1) | 3 (−1) | 0 / 0 |
| B1 als vierter Leser | 7 (+2) | 4 (±0) | 0 / 0 |
| Datum zeilenweise statt 64 px | 16 | 5 (−1) | 0 / 0 |
| Datum zeilenweise als vierter Leser | 16 | 6 | 0 / 0 |

B1 verworfen: Eines der zwei neuen Grüns kam nur aus 48 px + B1 (dieselbe Quelle). B1 und
32 px lasen nie denselben falschen Code. Datum zeilenweise findet fast immer nur eine Zeile
und liest dann dasselbe wie der 64-px-Leser.

## Obergrenzen ohne neue Erkennung (nur gemessen, nicht umgesetzt)

| | R2G | Runde 1 |
|---|---|---|
| ICD: „erstes Zeichen korrigiert“ zählt als sauber (B2) | 7 (+2), Beinahe 0 | 4 (±0), **Beinahe 1** |
| Datum: Lesungen unter 20 % zählen mit | 16 (±0), Beinahe 0 | 6 (±0), Beinahe 0 |
| Komplett sicher + richtig, beides zusammen | 6/22 (27 %) | 2/8 (25 %) |

Falsch, aber sicher blieb in allen Fällen 0. Verworfene 64-px-Datumslesungen wären
R2G 3× richtig / 2× leer, R1 1× richtig / 2× leer gewesen, nie falsch – sie bringen aber kein
neues Grün.

## Folgerung

Mit den Kopien ist das Ziel von 80 % weit entfernt; der Engpass ist der ICD. Das Feintuning
ruht, bis Originalrezepte vorliegen:

- einige Originale als getrennte Entwicklungsfotos,
- davon getrennt die Originale für Runde 3 (Abnahme, daran wird nicht nachjustiert).
