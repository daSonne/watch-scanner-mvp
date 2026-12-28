# Luqta · لقطة

A phone-friendly watch scanner built on [Watch Scanner MVP](https://github.com/Abhaii11/watch-scanner-mvp). Pick a dial in a moving tray, follow it in the camera view and review the pictures before asking Gemini to identify it. Enter a seller's asking price to see a resale range, fees, repair allowance and estimated profit.

**The default is Demo.** Tracking uses the actual image in both modes. Demo identification and prices are fictional and repeat for every watch. A Gemini scan requires server configuration.

## Try the camera

1. Play the sample tray, open the camera, or import a photo or a video. Switch between English and Arabic at the top.
2. Tap a suggested dial or drag a box around a watch. The brackets follow **one** target. Tap again if the watch leaves the frame or the tracker loses it.
3. Enter the asking price if known. The default is SAR. USD and INR are also available.
4. Tap the shutter. Check that the crop shows the whole dial. Optionally take or import a second picture of the case back.
5. Confirm the scan. Open the report to see the estimate, its source and what to inspect. Open History to see saved results in the English-language Studio.

The browser searches for dial-like shapes and tracks the selected patch at multiple scales. Glare, rapid motion, similar watches and unusual cases can cause errors. Drag a box if a circle is missing. A confident-looking outline is not evidence of identity or authenticity.

## Run locally

Use Python 3.10 or later. While the pull request is open, select the feature branch.

```bash
git clone -b feature/luqta-live https://github.com/daSonne/watch-scanner-mvp.git
cd watch-scanner-mvp
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
cp .env.example .env
python -m uvicorn backend.main:app --host 127.0.0.1 --port 8000
```

Open [the scanner](http://127.0.0.1:8000/) on the same computer. The sample clip works without camera permission or an API key. On Windows, use `py -m venv .venv`, `.\.venv\Scripts\Activate.ps1` and `Copy-Item .env.example .env` in PowerShell.

Alternatively, from the checkout with Docker Compose installed, copy the environment template once and run `docker compose up --build`. The container uses a named volume for history and mounts the local sale records read-only.

### Use a phone

Serve the FastAPI app through a trusted **HTTPS** address and allow camera access in Safari or Chrome. A plain HTTP LAN address can prevent camera access. The phone's localhost points to the phone itself. Keep the server private, set a strong `APP_PASSCODE` before sharing and limit who can reach the API. A static GitHub Pages site cannot run this backend.

### Enable Gemini

In the server's private `.env` or hosting secrets, set `SCAN_MODE=vision_api` and supply `GEMINI_API_KEY`. Restart the process or recreate the container. Check the mode badge and test with a clear, well-lit watch. The health endpoint reports configuration only. A successful scan verifies access to the selected model.

- The live camera page processes video on the device. Confirming sends the dial crop and optional case-back image to FastAPI. In vision mode the server sends those images to Gemini. The stream stays in the browser.
- Each confirmed Gemini scan can incur a charge. Cancellation stops the browser waiting. A submitted request may still complete at the provider.
- Keep secrets out of source control, client code, URLs and screenshots. Errors in vision mode are shown to the user. The server does not substitute the fictional demo result.
- The model defaults to `gemini-3.5-flash-lite`. Set `GEMINI_MODEL` for your account and optionally choose a distinct `GEMINI_FALLBACK_MODEL` for timeouts, 429s or 503s. The per-call timeout defaults to 45 seconds.

## Understand the estimate

Gemini can suggest an identity, visible condition, uncertainty and inspection steps. It cannot verify the movement, service history, authenticity or a sale price from photos. Check the exact reference, condition and comparable sold listings before making an offer.

- **AI estimate** means a model-generated range. There is no automatic sold-listings feed.
- **Saved sales** means local records matched the identity. Add your own verified USD records in `data/comps.json` or use `COMPS_FILE`. Each record needs a title, source, positive `price_usd`, ISO `sold_date` and specific match terms such as `["Seiko", "SKX007"]`. A source URL is optional. The two included demo records cannot price a Gemini scan.
- **Net profit** uses the low working resale estimate less marketplace fees, repair allowance and asking price. A blank asking price leaves profit unknown. The maximum offer also reserves a target margin.
- Exchange rates and fees are configurable assumptions. Review [the settings](.env.example), especially `USD_TO_SAR`, `REPAIR_BUFFER_SAR`, `MARKETPLACE_FEE_PCT` and `TARGET_MARGIN_PCT`.

## History, Studio and API

The server stores up to 50 recent individual results and small dial thumbnails in `data/scans.json`, subject to a 2 MB total limit. Run a single server worker with persistent storage. Everyone with access shares that history. A shared passcode is stored in the browser when saved. The Studio also caches history and can queue offline scans on that device. Use a trusted device and clear its site data to remove local copies.

| Route | Use |
| --- | --- |
| `/` · `/sample.mp4` | Live scanner and bundled tray footage |
| `/studio.html` · `/studio.html#history` | Photo and tray scans, saved results, sale tracking and CSV export |
| `GET /api/health` | Mode, model name and configuration flags |
| `POST /api/scan` | Multipart dial photo, optional case-back photo, asking price and currency |
| `POST /api/check-photo` | Local image quality checks |
| `POST /api/scan-tray` · `POST /api/detect-tray` | Tray list and optional computer vision detection |
| `GET /api/scans` · `PATCH` or `DELETE /api/scans/{id}` | History and record maintenance |
| `/docs` | Interactive API reference |

For Studio tray detection and the offline video renderer, install `requirements-cv.txt`. The detector downloads model weights on first use. Without those packages, Studio falls back to a text tray list. The live browser tracker needs neither those packages nor a JavaScript build step.

```bash
python scripts/annotate_video.py sample_clips/tray_watches_red.mp4 --ask 500 --currency INR --mode mock
```

## Check the build

The Python tests use simulated provider responses. The moving-clip test uses FFmpeg. Use a recent Node.js release with the built-in test runner.

```bash
python -m pip install ruff
python -m unittest discover -s tests
ruff check backend scripts tests
node --test tests/*.test.cjs
```

For a phone-sized Chromium check with a simulated camera, install FFmpeg on the system, then run the following from the repository root.

```bash
python -m pip install playwright
python -m playwright install chromium
PYTHONPATH=. python tests/browser_smoke.py
```

This exercises camera selection and capture, two separate photos, right-to-left layout, delayed responses, permission denial and the Studio. A physical phone and an authenticated Gemini call still need separate checks.

## Credits

The original Watch Scanner MVP and contributors are credited in [the upstream repository](https://github.com/Abhaii11/watch-scanner-mvp). Code is distributed under the [MIT License](LICENSE). The sample tray clip by Ninety Seven Years uses the [Pexels License](sample_clips/README.md). The [sample photos](sample_images/README.md) have separate attribution and license terms. The static examples under `docs/demo` illustrate the original project.
