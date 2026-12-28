"""Optional device-sized Chromium smoke test against a throwaway local mock server.

Run from the repository root with PYTHONPATH=. python tests/browser_smoke.py. Requires
Playwright, Chromium and FFmpeg. No external services, API keys or physical camera.
"""

import os
from pathlib import Path
import socket
import subprocess
import tempfile
import threading
import time
from unittest.mock import patch

import uvicorn
from playwright.sync_api import sync_playwright

from backend import main


ROOT = Path(__file__).resolve().parents[1]


def check(base, clip):
    errors = []
    with sync_playwright() as pw:
        browser = pw.chromium.launch(
            executable_path=os.getenv("CHROMIUM_PATH"),
            args=[
                "--use-fake-device-for-media-stream",
                "--use-file-for-fake-video-capture=" + str(clip),
                "--use-fake-ui-for-media-stream",
            ],
        )
        page = browser.new_page(
            viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True
        )
        page.set_default_timeout(9000)
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.goto(base)
        page.wait_for_function("finder.ready && finder.candidates.length && mode()==='demo'")
        page.click("#camera")
        page.wait_for_function(
            "finder.source==='camera' && finder.ready && finder.candidates.length"
        )
        page.evaluate("window.testTrack = finder.video.srcObject.getVideoTracks()[0]")
        # Use the central proposal. Convert from camera coordinates to CSS pixels.
        x, y = page.evaluate("""() => {
          const b=finder.bounds(), r=finder.overlay.getBoundingClientRect();
          const d=c=>Math.hypot(c.x+c.w/2-.55,c.y+c.h/2-.43);
          const c=finder.candidates.slice().sort((a,b)=>d(a)-d(b))[0];
          return [r.x+b.x+(c.x+c.w/2)*b.w, r.y+b.y+(c.y+c.h/2)*b.h];
        }""")
        page.touchscreen.tap(x, y)
        page.wait_for_function("!!finder.box")
        start = page.evaluate("finder.box.x")
        page.wait_for_function("x=>finder.box && finder.box.x < x-0.025", arg=start)
        page.click("#shutter")
        page.wait_for_selector("#review")
        page.fill("#ask", "100")
        page.click("#extra")
        page.set_input_files("#file", ROOT / "sample_images" / "rolex_datejust_1987.jpg")
        page.wait_for_function("finder.source==='photo' && finder.ready")
        assert page.evaluate("window.testTrack.readyState") == "ended"
        page.click("#shutter")
        page.wait_for_selector("#backThumb")
        with patch.object(main, "scan_watch", wraps=main.scan_watch) as scanner:
            page.click("#analyze")
            page.wait_for_selector("#output")
            scanner.assert_called_once()
            front, back = scanner.call_args.args
            assert front and back and front != back
        assert page.inner_text("#rProfit") == "394.44"
        page.click("#language")
        assert page.locator("html").get_attribute("dir") == "rtl"
        for w, h in [(320, 640), (390, 844), (844, 390), (1280, 860)]:
            page.set_viewport_size({"width": w, "height": h})
            assert page.evaluate("document.documentElement.scrollWidth<=innerWidth"), w
        page.click("#details")
        page.click("#full")
        page.wait_for_selector("#resultCard")
        assert "Ruhla" in page.inner_text("#watchTitle")
        print("PASS simulated camera, moving target, release, two images, SAR, RTL, Studio")
        page.goto(base)
        page.wait_for_function("finder.ready && mode()==='demo'")
        page.set_input_files("#file", ROOT / "sample_images" / "rolex_datejust_1987.jpg")
        page.wait_for_function("finder.source==='photo' && finder.ready")
        page.click("#shutter")
        # A late result must not be attributed to another target, even if the
        # provider ignores AbortSignal. No request leaves the browser here.
        page.evaluate("""() => {
          const original = window.fetch;
          window.fetch = (url, opts) => url !== '/api/scan' ? original(url,opts) :
            new Promise(resolve => { window.finish = () => resolve(new Response(
              JSON.stringify({is_mock:true, brand:'LATE', model:'OLD'}))); });
        }""")
        page.click("#analyze")
        page.wait_for_function("!!window.finish")
        page.click("#reset")
        page.evaluate("window.finish()")
        page.wait_for_function("phase==='dial' && result===null")
        assert not page.is_visible("#liveReadout")
        page.evaluate("""() => {
            navigator.mediaDevices.getUserMedia = async () => { throw new DOMException('Denied'); };
        }""")
        page.click("#camera")
        page.wait_for_selector("#error")
        assert page.is_enabled("#import")
        assert not errors, errors
        print("PASS stale-response isolation and denied-camera fallback")
        browser.close()


def run():
    os.environ.update(
        SCAN_MODE="mock",
        APP_PASSCODE="",
        GEMINI_API_KEY="",
        DEFAULT_CURRENCY="SAR",
        USD_TO_SAR="3.75",
        REPAIR_BUFFER_SAR="93.75",
        COMPS_FILE="",
        MARKETPLACE_FEE_PCT="15",
        FIXED_ORDER_FEE_USD="0.40",
        INTL_FEE_PCT="0",
    )
    with tempfile.TemporaryDirectory() as tmp, socket.socket() as sock:
        workdir = Path(tmp)
        main.DATA_FILE = workdir / "scans.json"
        clip = workdir / "tray.y4m"
        subprocess.run(
            [
                "ffmpeg",
                "-loglevel",
                "error",
                "-i",
                str(ROOT / "sample_clips/tray_watches_red.mp4"),
                "-vf",
                "fps=15,scale=540:960",
                "-pix_fmt",
                "yuv420p",
                str(clip),
            ],
            check=True,
        )
        sock.bind(("127.0.0.1", 0))
        server = uvicorn.Server(uvicorn.Config(main.app, log_level="warning"))
        thread = threading.Thread(target=server.run, kwargs={"sockets": [sock]}, daemon=True)
        thread.start()
        try:
            for _ in range(100):
                if server.started:
                    break
                time.sleep(0.05)
            check(f"http://127.0.0.1:{sock.getsockname()[1]}/", clip)
        finally:
            server.should_exit = True
            thread.join(timeout=5)


if __name__ == "__main__":
    run()
