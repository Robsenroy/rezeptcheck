# Rezeptcheck

Prüft Heilmittel-Verordnungen für die Podologie, bevor behandelt wird.
Läuft komplett im Browser des Handys. Eingaben verlassen das Gerät nicht und
werden nicht gespeichert.

## Was die App prüft

1. **Datum:** Ausstellungsdatum gültig und nicht in der Zukunft. Behandlungsbeginn
   nicht vor der Ausstellung und höchstens `fristTage` (28) Tage danach, bei
   angekreuztem dringlichem Behandlungsbedarf höchstens `fristTageDringlich` (14).
   Beide Fristen gelten für alle Diagnosegruppen, auch UI1/UI2 (28 Tage dort
   bestätigt, 14 Tage bei „dringlich“ noch offen; Stelle im Code:
   `js/pruefung.js`, Funktion `pruefeFrist`).
   Der Ausstellungstag zählt als Tag 0. Der letzte mögliche Behandlungstag wird
   immer angezeigt.
2. **Diagnose** (`js/icdPruefung.js`, Funktion `pruefeDiagnose()`):
   - Mehrere ICD-Codes pro Rezept, dazu ein Feld für eine Diagnose im Klartext.
   - Format: Buchstabe + zwei Ziffern, optional Punkt + 1–2 Ziffern (`G64` ist
     gültig). Leerzeichen, Kleinbuchstaben, Komma statt Punkt und O statt 0 werden
     toleriert, † darf als + geschrieben sein.
   - Die ICD-Tabelle in `regeln.json` ist **keine abschließende Positivliste**.
     Unbekannte oder unklare Codes ergeben **Gelb** (manuell prüfen), nicht Rot.
   - **Rot** nur, wenn eindeutig etwas fehlt: keine Diagnosegruppe, gar keine
     Diagnose (weder Code noch Klartext) oder ein Code mit A als einzige Diagnose.
   - Ein Code im falschen Format (z. B. `E11.745`) ergibt Gelb mit
     „nicht erkannt: … – Code prüfen“, auch wenn er allein steht.
   - Sonderfälle: G62.8 nicht endstellig → Gelb, G61.0 nur bedingt → Gelb,
     G63.x sind Sterncodes (brauchen einen Primärcode), G82.60–67/69 sind
     Zusatzcodes, L60.0 gehört zu UI1/UI2. Bei DF, NF und QF ist eine
     Klartextdiagnose zulässig → Gelb mit Hinweis.
   - Der Jahresblock der Tabelle wird nach dem Ausstellungsjahr gewählt. Fehlt das
     Jahr, nimmt die App den neuesten Block und zeigt einen Hinweis
     („Tabelle 2026 verwendet, 2027 noch nicht geprüft“). Der Hinweis allein macht
     nichts gelb.

**Gesamtampel:** die schlechteste Einzelprüfung (Frist grün + Diagnose gelb = Gelb).

**Kennzeichen** hinter einem Code:

| Zeichen | Bedeutung | Wirkung |
|---|---|---|
| G, L, R, B, †, *, ! | gesichert, Seite, Kreuz/Stern | normal prüfen |
| V, Z | Verdacht, Zustand nach | **Gelb**: bitte mit Praxis klären |
| A | ausgeschlossen | zählt nicht als Diagnose; ist es die einzige → **Rot** |

**Nicht geprüft:** Unterschrift, Arztstempel, Heilmittel, Anzahl der Behandlungen.
Deshalb steht unter Grün: „Bitte noch Unterschrift und Stempel ansehen.“

## Dateien

```
index.html            Oberfläche
style.css             Aussehen
regeln.json           Prüfregeln (Fristen, Diagnosegruppen, ICD-Tabelle je Jahr)
regeln-alt-2026-11-27.json   Sicherung der alten Codelisten
Codeliste-2026-zum-Abhaken.md  alle Codes der Tabelle (bestätigt am 28.11.2026)
manifest.webmanifest  Angaben für den Startbildschirm
sw.js                 Offline-Betrieb
icons/                App-Symbole
js/datum.js           Datumsrechnen
js/icdPruefung.js     Codes aus dem Text holen, pruefeDiagnose()
js/regeln.js          regeln.json laden und kontrollieren
js/pruefung.js        pruefeRezept(): Frist + Diagnose, Gesamtampel
js/app.js             verbindet Oberfläche und Prüfung
tests/                Testfälle (Browser und Node)
test.mjs              Kurztest nur für die Diagnoseprüfung: node test.mjs
```

`datum.js`, `icdPruefung.js`, `regeln.js` und `pruefung.js` kennen die Oberfläche nicht.
Version 2 (Scan) kann sie unverändert benutzen: Sie trägt erkannte Werte in die
Felder ein, und nach der Bestätigung läuft dieselbe Prüfung.

## Regeln ändern

Nur `regeln.json` bearbeiten, nicht den Code:

- `stand`: Datum der Regeln (Form `"2026-11-28"`). Wird unten in der App angezeigt.
  Bei jeder Änderung anpassen.
- `fristTage`, `fristTageDringlich`: ganze Zahlen (gelten für alle Gruppen).
- `diagnosegruppen`: Liste der Knöpfe mit `kuerzel` und `bezeichnung`.
- `icdTabelle`: ein Block pro Jahr, darin unter `codes` je Code:
  - `gruppen`: z. B. `["DF"]` oder `["UI1", "UI2"]`
  - `typ`: `"primaer"`, `"stern"` oder `"zusatz"`
  - optional `"endstellig": false` mit `"unterteilung": [...]` (z. B. G62.8)
  - optional `"bedingt": "nur bei ..."` (ergibt Gelb mit diesem Text)
  - optional `"pruefen": "..."` für Einträge, die selbst noch geklärt werden
    müssen (ergibt Gelb mit diesem Text, nie Grün). Zurzeit bei keinem Code
    gesetzt. Ist es geklärt, das Feld löschen oder den Code entfernen.

  Codes genau so schreiben, wie sie im Katalog stehen (Großbuchstabe, Punkt,
  keine Leerzeichen).

**Jedes Jahr im Januar:** neue ICD-10-GM-Version prüfen und einen neuen Block
(z. B. `"2027"`) anlegen. Alte Blöcke stehen lassen, sie gelten für alte Rezepte.
Bis dahin nimmt die App den neuesten Block und zeigt einen Hinweis.

Die App kontrolliert die Datei beim Start. Ist ein Code falsch geschrieben, fehlt
eine Angabe oder gibt es eine Gruppe nicht, zeigt sie eine rote Meldung und prüft
**gar nicht**. Sie zeigt also nie Grün mit kaputten Regeln.

Danach die Tests laufen lassen (siehe unten). Test R1 prüft die echte
`regeln.json`. Wenn sich Listen ändern, können einzelne Testfälle angepasst werden
müssen (`tests/testfaelle.js`).

## Am PC ausprobieren und testen

Der Browser lädt die Dateien nur über eine Adresse wie `http://localhost`, nicht
per Doppelklick. Im Ordner `rezeptcheck`:

```powershell
python tests/server.py 8765
```

Dann im Browser öffnen:

- [App mit Kamera und Bildimport](http://127.0.0.1:8765/?scan=1)
- [Funktionstests](http://127.0.0.1:8765/tests/tests.html)
- [Lokale Foto-Auswertung](http://127.0.0.1:8765/tests/scan-auswertung.html?ordner=R2G)

Für eine reine App-Vorschau ohne Testdaten und Verzeichnislisten `python tests/server.py 8765 --nur-app` verwenden. Der Server lauscht nur auf diesem PC.

Alternativ ohne Browser (braucht Node):

```powershell
node tests/run-node.js
```

```powershell
node test.mjs
```

## Veröffentlichen mit GitHub Pages

1. Auf github.com ein neues Repository anlegen, z. B. `rezeptcheck`.
   Kostenloses GitHub Pages geht nur mit **öffentlichen** Repositories. Sichtbar
   sind dann nur Programmcode und `regeln.json`, **keine Patientendaten**.
2. Für GitHub Pages die versionierten Programmdateien verwenden. `beispielrezepte/` enthält lokale Testdaten und ist in `.gitignore` ausgeschlossen.
3. Im Repository: **Settings → Pages → Branch: `main`, Ordner `/ (root)` → Save.**
4. Nach ein bis zwei Minuten läuft die App unter
   `https://<benutzername>.github.io/rezeptcheck/`.

**Änderungen:** Datei auf GitHub ersetzen. Die App holt sich die neue Version
beim nächsten Öffnen mit Internet. Wer sicher gehen will: App ganz schließen und
neu öffnen, dann unten den Regelstand kontrollieren.
Kommt eine **neue Datei** hinzu, diese in `sw.js` in die Liste `DATEIEN`
eintragen und die Zahl in `CACHE` erhöhen (`rezeptcheck-v2`).

## Zum Startbildschirm hinzufügen

Zuerst die Adresse aus Schritt 4 im Browser des Handys öffnen und warten, bis
unten der Regelstand angezeigt wird.

**iPhone (Safari):**
1. Unten auf das Teilen-Symbol tippen (Quadrat mit Pfeil nach oben).
2. Nach unten scrollen und **„Zum Home-Bildschirm“** wählen.
3. Name „Rezeptcheck“ lassen, oben rechts **„Hinzufügen“** tippen.

Ab iOS 16.4 geht das auch in Chrome oder Edge über das Teilen-Symbol (oben in
der Adressleiste). Bei älteren iPhones nur mit Safari.

**Android (Chrome):**
1. Oben rechts auf die drei Punkte **⋮** tippen.
2. **„App installieren“** oder **„Zum Startbildschirm hinzufügen“** wählen.
3. Mit **„Installieren“** bzw. **„Hinzufügen“** bestätigen.

Danach startet die App vom Startbildschirm im Vollbild und funktioniert auch
ohne Internet. Sie sollte einmal mit Internet geöffnet worden sein.

## Datenschutz

- Kein Server, keine Datenbank, kein Speichern der Eingaben (auch nicht im Browser).
- In `index.html` steht eine Sicherheitsregel (Content-Security-Policy), die dem
  Browser verbietet, Verbindungen zu anderen Adressen aufzubauen.
- „Neues Rezept“ leert alle Felder.
- Der Offline-Speicher (`sw.js`) enthält nur Programmdateien und `regeln.json`.

## Rezept fotografieren oder Druckerscan öffnen

In der Scan-Testversion (`?scan=1`) das ganze Blatt flach und gut beleuchtet aufnehmen.
Am Praxis-PC kann „Scan als Bild öffnen“ auch eine lokale PNG- oder JPEG-Datei vom
Drucker lesen. Die Erkennung läuft mit dem mitgelieferten Tesseract im Browser.

Ein Foto genügt für alle automatischen Lesedurchgänge. Unklare oder widersprüchlich
gelesene Felder bleiben zur Sichtprüfung markiert. Aussagen zu Frist und Diagnose gibt
es erst nach dem Abgleich mit „Werte stimmen – prüfen“. Eine zweite Aufnahme
ist freiwillig, die markierten Angaben können auch vom Papier übernommen werden.

Bei unklarem ICD zeigt die App den verwendeten Ausschnitt des ersten Fotos vergrößert.
Unter „Rahmen anpassen“ lässt er sich auf dem Rezept verschieben und in Breite und Höhe ändern.
„Diesen Ausschnitt erneut lesen“ erzeugt einen ICD-Vorschlag zum Abgleich. Das Foto bleibt für
das aktuelle Rezept im Arbeitsspeicher. Beim Prüfen, bei „Neues Rezept“, beim nächsten
Ganzseitenfoto oder beim Verlassen der Seite wird es freigegeben.

Die App übernimmt Ausstellungsdatum, ICD-Codes mit Zusatzkennzeichen und die
Diagnosegruppe (DF, NF, QF). Bei abweichenden ICD-Lesungen bleibt das Feld leer.
Der Empfang kann die Codes eintragen oder alle Codezeilen desselben Rezepts
aus der Nähe fotografieren. Die Nahaufnahme ändert nur den ICD-Vorschlag.
Datum und Diagnosegruppe bleiben für dieses Rezept erhalten.

Am Praxis-PC gibt es mit `?scan=scanner` einen eigenen Weg für den Drucker-Scanner: Die
App liest aus dem lokalen Ordner `RezeptCheck-Eingang` genau eine PNG-, JPEG- oder
einseitige PDF-Datei (PDF über das mitgelieferte pdf.js) und **löscht sie vor der
Texterkennung endgültig** aus dem Ordner. Dort also nur eine Arbeitskopie ablegen. Mit
einem echten Praxis-Scanner ist das noch nicht erprobt.

Das Dringlichkeitskreuz auf dem Papier abgleichen und Ja oder Nein wählen. Nach einem
Scan ist bewusst nichts vorausgewählt.
Bei unsicheren Feldern den Abgleich bestätigen. „Werte stimmen – prüfen“ startet
die Prüfung von Frist und Diagnose. Die Scan-Auswertung misst die drei automatisch
gelesenen Felder vor jeder Korrektur. Kennzahlen und Bildserien stehen in [STAND.md](STAND.md).
