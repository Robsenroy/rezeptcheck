# Tesseract-Dateien (lokal, kein CDN)

Heruntergeladen am 28.11.2026. Nicht von Hand ändern; für ein Update alle
Dateien gemeinsam ersetzen und diese Liste anpassen.

| Datei | Herkunft | Version | Größe | SHA-256 (Anfang) |
|---|---|---|---|---|
| `tesseract.esm.min.js` | npm `tesseract.js`, `dist/` | 7.0.0 (15.12.2025) | 62 KB | 64871D76C75609FD |
| `worker.min.js` | npm `tesseract.js`, `dist/` | 7.0.0 | 109 KB | 576B7DF7E3393E13 |
| `core/tesseract-core-lstm.wasm.js` | npm `tesseract.js-core` | 7.0.0 (15.12.2025) | 3805 KB | EEF5F8B2F8E20E15 |
| `core/tesseract-core-simd-lstm.wasm.js` | npm `tesseract.js-core` | 7.0.0 | 3808 KB | C58B46A4C796C0B8 |
| `core/tesseract-core-relaxedsimd-lstm.wasm.js` | npm `tesseract.js-core` | 7.0.0 | 3814 KB | 861A536CF9EF8E63 |
| `lang/deu.traineddata` | GitHub `tesseract-ocr/tessdata_fast`, Commit `87416418657359cb625c412a48b6e1d6d41c29bd` (01.08.2024) | tessdata_fast | 1490 KB | 19D219BBB6672C86 |

Vom Kern wird je Gerät nur **eine** der drei Dateien geladen (je nachdem, ob der
Browser SIMD bzw. Relaxed SIMD kann). Es werden nur die LSTM-Varianten
mitgeliefert, die Legacy-Erkennung wird nicht gebraucht.

Lizenzen: tesseract.js und tesseract.js-core Apache 2.0
(`LICENSE-tesseract.js.txt`, `core/LICENSE-tesseract.js-core.txt`),
tessdata_fast Apache 2.0 (`lang/LICENSE-tessdata_fast.txt`).
