"""Push-Prüfung: Was würde ein Push von <ziel> nach <basis> veröffentlichen?

Vor JEDEM Push ausführen (siehe AGENTS.md). Gepusht wird nur, wenn am Ende
„ERGEBNIS: sauber“ steht.

    python tests/push-pruefung.py [ziel=HEAD] [basis=origin/main]

Geprüft wird alles, was der Push überträgt: jedes neue Objekt (git rev-list --objects
basis..ziel), der vollständige Baum jedes ausgehenden Commits und jede Commit-Nachricht.
Gesucht wird nach Merkmalen aus allen beispielrezepte/**/sollwerte*.txt: Dateinamen,
Daten, ICD-Codes und Diagnose-Klartexte (ganz und in Teilstücken). Was schon im
öffentlichen Stand (basis) steht, wird gezählt, aber nicht als neu gewertet.

Datenschutz: Die Sollwerte werden nur auf diesem Gerät gelesen. Ausgegeben werden nur
Zähler, Repository-Pfade und Commit-Kennungen, nie gefundene Werte. Fehlen die Sollwerte,
meldet das Skript nicht „sauber“.

Rückgabewert: 0 = sauber, 1 = Auffälligkeiten, 2 = Prüfung nicht möglich.
"""
import pathlib
import re
import subprocess
import sys

VERBOTEN = re.compile(r'beispielrezepte|sollwerte|\.(jpe?g|png|heic|pdf|webp|tiff?|bmp|gif)$', re.I)
ERLAUBTE_BILDER = re.compile(r'^(icons/|vendor/)')  # App-Symbole und Fremdbibliotheken


def git(*args, eingabe=None):
    return subprocess.run(['git', *args], input=eingabe, capture_output=True, check=True).stdout


def norm(t):
    return re.sub(r'\s+', ' ', t).strip().casefold()


def text(b):
    return b.decode('utf-8', 'replace')


# Format wie leseSollwerte in tests/scan-auswertung.js:
# datei: datum=… | icd=… | gruppe=… | klartext=… | dringlich=…
def lies_merkmale(repo):
    m = {'datei': set(), 'datum': set(), 'icd': set(), 'klartext': set()}
    basis = repo / 'beispielrezepte'
    dateien = list(basis.glob('**/sollwerte*.txt'))
    for sw in dateien:
        for z in sw.read_text(encoding='utf-8', errors='replace').splitlines():
            z = z.strip()
            if not z or z.startswith('#') or ':' not in z:
                continue
            datei, rest = z.split(':', 1)
            if datei.strip():
                m['datei'].add(datei.strip())
            for teil in rest.split('|'):
                if '=' not in teil:
                    continue
                k, v = (x.strip() for x in teil.split('=', 1))
                if not v:
                    continue
                k = k.lower()
                if k == 'klartext':
                    m['klartext'].add(v)
                elif k == 'datum':
                    m['datum'].add(v)
                elif k == 'icd':
                    m['icd'] |= set(re.findall(r'[A-Z]\d{2}(?:\.\d{1,2})?', v.upper()))
    for p in basis.glob('**/*'):
        if p.is_file():
            m['datei'].add(p.name)
    return len(dateien), m


def objekte(bereich):
    zeilen = text(git('rev-list', '--objects', *bereich)).splitlines()
    return [z.split(' ', 1)[0] for z in zeilen]


def blobs_lesen(ids):
    if not ids:
        return {}
    art = text(git('cat-file', '--batch-check', eingabe='\n'.join(ids).encode())).splitlines()
    blob_ids = [z.split()[0] for z in art if z.split()[1] == 'blob']
    roh = git('cat-file', '--batch', eingabe='\n'.join(blob_ids).encode())
    inhalt, pos = {}, 0
    for bid in blob_ids:
        kopf_ende = roh.index(b'\n', pos)
        groesse = int(roh[pos:kopf_ende].split()[2])
        inhalt[bid] = roh[kopf_ende + 1:kopf_ende + 1 + groesse]
        pos = kopf_ende + 1 + groesse + 1
    return inhalt


def pruefe(ziel, basis_ref):
    repo = pathlib.Path(text(git('rev-parse', '--show-toplevel')).strip())
    anzahl_sollwerte, merkmale = lies_merkmale(repo)
    if not anzahl_sollwerte or not merkmale['klartext']:
        print('Keine Sollwerte unter beispielrezepte/ gefunden – Prüfung nicht möglich, NICHT pushen.')
        return 2
    teilstuecke = {t.strip() for k in merkmale['klartext']
                   for t in re.split(r'[,;/()]|\s-\s', k) if len(t.strip()) >= 8}

    commits = text(git('rev-list', f'{basis_ref}..{ziel}')).split()
    if not commits:
        print(f'Keine ausgehenden Commits ({basis_ref}..{ziel}).')
        print('ERGEBNIS: sauber')
        return 0
    neu = objekte([ziel, f'^{basis_ref}'])
    neue_blobs = blobs_lesen(neu)
    oeffentlich = norm('\n'.join(text(b) for b in blobs_lesen(objekte([basis_ref])).values()))
    nachrichten = [text(git('log', '-1', '--format=%B', c)) for c in commits]
    baeume = {c: {z.split('\t')[0].split()[2]: z.split('\t', 1)[1]
                  for z in text(git('ls-tree', '-r', c)).splitlines()} for c in commits}

    print(f'Sollwert-Dateien: {anzahl_sollwerte} | ausgehende Commits: {len(commits)} '
          f'| neue Objekte: {len(neu)}, davon Dateiinhalte: {len(neue_blobs)}')

    # 1. Pfade in den Bäumen aller ausgehenden Commits (nur Anzahl, Pfade könnten Namen enthalten)
    pfade = {p for b in baeume.values() for p in b.values()}
    verbotene = [p for p in pfade if VERBOTEN.search(p) and not ERLAUBTE_BILDER.match(p)]
    print(f'Pfade in ausgehenden Commits: {len(pfade)} | verbotene Pfade: {len(verbotene)}')

    # 2. Merkmale in neuen Dateiinhalten und Commit-Nachrichten
    def suche(art, werte, normalisiert):
        gefunden, schon_oeffentlich, in_nachricht, blobs_je_wert = set(), set(), set(), {}
        inhalte = {bid: (norm(text(b)) if normalisiert else text(b)) for bid, b in neue_blobs.items()}
        for w in werte:
            muster = norm(w) if normalisiert else w
            if not muster:
                continue
            ist_oeffentlich = (muster if normalisiert else norm(muster)) in oeffentlich
            if ist_oeffentlich:
                schon_oeffentlich.add(w)
            treffer = (lambda t: muster in t) if normalisiert else (
                lambda t: re.search(r'(?<![\w.])' + re.escape(muster) + r'(?![\w])', t))
            for bid, t in inhalte.items():
                if treffer(t):
                    gefunden.add(w)
                    blobs_je_wert.setdefault(w, set()).add(bid)
            if not ist_oeffentlich and any(treffer(norm(n) if normalisiert else n) for n in nachrichten):
                in_nachricht.add(w)
        nur_neu = gefunden - schon_oeffentlich
        print(f'{art}: {len(werte)} Merkmale | in neuen Inhalten: {len(gefunden)}, davon schon '
              f'öffentlich: {len(gefunden & schon_oeffentlich)}, NEU: {len(nur_neu)} '
              f'| NEU in Commit-Nachrichten: {len(in_nachricht)}')
        if nur_neu:
            blobs = set().union(*(blobs_je_wert[w] for w in nur_neu))
            betroffen = [c for c in commits if blobs & set(baeume[c])]
            dateien = sorted({baeume[c][b] for c in betroffen for b in blobs if b in baeume[c]})
            print(f'    in {len(blobs)} Dateiinhalten, Bäume von {len(betroffen)} der {len(commits)} '
                  f'ausgehenden Commits; Dateien: {", ".join(dateien)}')
            print(f'    Commits: {" ".join(c[:7] for c in betroffen)}')
        return len(nur_neu) + len(in_nachricht)

    auffaellig = len(verbotene)
    auffaellig += suche('Dateinamen', merkmale['datei'], normalisiert=False)
    auffaellig += suche('Daten', merkmale['datum'], normalisiert=False)
    auffaellig += suche('ICD-Codes', merkmale['icd'], normalisiert=False)
    auffaellig += suche('Klartexte (ganz)', merkmale['klartext'], normalisiert=True)
    auffaellig += suche('Klartext-Teilstücke (ab 8 Zeichen)', teilstuecke, normalisiert=True)

    schon = sum(1 for k in merkmale['klartext'] if norm(k) in oeffentlich)
    print(f'Zur Information – Klartexte, die schon im öffentlichen Stand ({basis_ref}) stehen: {schon}')
    print('ERGEBNIS:', 'sauber' if auffaellig == 0 else f'{auffaellig} Auffälligkeiten – NICHT pushen')
    return 0 if auffaellig == 0 else 1


if __name__ == '__main__':
    sys.stdout.reconfigure(encoding='utf-8')
    ziel = sys.argv[1] if len(sys.argv) > 1 else 'HEAD'
    basis = sys.argv[2] if len(sys.argv) > 2 else 'origin/main'
    try:
        sys.exit(pruefe(ziel, basis))
    except Exception as fehler:  # nie Inhalte ausgeben, nur die Art des Fehlers
        print(f'Prüfung abgebrochen ({type(fehler).__name__}) – NICHT pushen.')
        sys.exit(2)
