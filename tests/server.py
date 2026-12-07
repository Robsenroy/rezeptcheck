"""Lokaler Testserver für Rezeptcheck.

Wie `python -m http.server`, aber
- nur auf diesem PC erreichbar (127.0.0.1),
- der Browser muss jede Datei neu nachfragen (Cache-Control: no-cache),
  damit nach einer Änderung nie eine alte JavaScript-Datei weiterläuft.

Aufruf im Ordner rezeptcheck:  python tests/server.py 8765
"""
import argparse
import http.server
import pathlib
from functools import partial

ORDNER = pathlib.Path(__file__).resolve().parent.parent


class Handler(http.server.SimpleHTTPRequestHandler):
    extensions_map = {
        **http.server.SimpleHTTPRequestHandler.extensions_map,
        ".js": "text/javascript",
        ".mjs": "text/javascript",
        ".json": "application/json",
        ".webmanifest": "application/manifest+json",
        ".wasm": "application/wasm",
    }

    def end_headers(self):
        self.send_header("Cache-Control", "no-cache")
        super().end_headers()


class AppHandler(Handler):
    """Zeigt in der Vorschau ausschließlich die Dateien der App."""
    def send_head(self):
        ziel = pathlib.Path(self.translate_path(self.path)).resolve()
        try:
            pfad = ziel.relative_to(ORDNER)
        except ValueError:
            self.send_error(404)
            return None
        if pfad == pathlib.Path(".") and (ORDNER / "index.html").is_file():
            return super().send_head()
        dateien = {"index.html", "regeln.json", "style.css", "sw.js", "manifest.webmanifest"}
        if ziel.is_file() and (pfad.as_posix() in dateien or pfad.parts[0] in {"js", "icons", "vendor"}):
            return super().send_head()
        self.send_error(404)
        return None


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("port", type=int, nargs="?", default=8765)
    parser.add_argument("--nur-app", action="store_true", help="Vorschau ohne Testdaten und Verzeichnislisten")
    args = parser.parse_args()
    handler = AppHandler if args.nur_app else Handler
    server = http.server.ThreadingHTTPServer(("127.0.0.1", args.port), partial(handler, directory=str(ORDNER)))
    print(f"Rezeptcheck: http://localhost:{args.port}/  (Strg+C beendet)")
    server.serve_forever()
