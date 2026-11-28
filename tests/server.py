"""Lokaler Testserver für Rezeptcheck.

Wie `python -m http.server`, aber
- nur auf diesem PC erreichbar (127.0.0.1),
- der Browser muss jede Datei neu nachfragen (Cache-Control: no-cache),
  damit nach einer Änderung nie eine alte JavaScript-Datei weiterläuft.

Aufruf im Ordner rezeptcheck:  python tests/server.py 8765
"""
import http.server
import pathlib
import sys
from functools import partial

ORDNER = pathlib.Path(__file__).resolve().parent.parent
PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8765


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


if __name__ == "__main__":
    server = http.server.ThreadingHTTPServer(("127.0.0.1", PORT), partial(Handler, directory=str(ORDNER)))
    print(f"Rezeptcheck: http://localhost:{PORT}/  (Strg+C beendet)")
    server.serve_forever()
