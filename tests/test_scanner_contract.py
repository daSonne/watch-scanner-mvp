"""Contract checks for SAR, image evidence, optional prices and data provenance."""

from datetime import date, timedelta
from io import BytesIO
import json
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import MagicMock, patch

from fastapi.testclient import TestClient
from PIL import Image

import backend.main as main
from backend.pricing import convert_usd
from backend.scanner import _mock_scan


def _photo(color: str) -> bytes:
    data = BytesIO()
    Image.new("RGB", (96, 96), color).save(data, "PNG")
    return data.getvalue()


def _provider_reply(**changes: object) -> str:
    # Intentionally use the very same identity as the bundled sales examples.
    answer = {
        "brand": "Ruhla",
        "model": "Chronograph",
        "era": "1970s GDR",
        "confidence": "medium",
        "is_single_watch": True,
        "visible_condition": "The crystal has a mark near 2 o'clock.",
        "movement_hint": "Unknown",
        "resale_working_min_usd": 100,
        "resale_working_max_usd": 130,
        "resale_parts_min_usd": 30,
        "resale_parts_max_usd": 45,
        "uncertainty_note": "Movement not visible.",
        "red_flags": [],
        "inspection_checklist": ["Check the movement."],
        "ebay_query": "Ruhla Chronograph GDR",
    }
    return json.dumps({**answer, **changes})


class ScannerContract(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        for guard in (
            patch.object(main, "DATA_FILE", self.root / "history.json"),
            patch.dict(os.environ, {"SCAN_MODE": "mock"}, clear=True),
        ):
            guard.start()
            self.addCleanup(guard.stop)
        self.client = TestClient(main.app)
        self.addCleanup(self.client.close)
        self.files = {"dial_photo": ("front.png", _photo("navy"), "image/png")}

    def enable_fake_provider(self, **changes):
        os.environ.update(
            SCAN_MODE="vision_api",
            GEMINI_API_KEY="offline-test-only",
            GEMINI_MODEL="chosen-vision-model",
            GEMINI_FALLBACK_MODEL="chosen-vision-model",
        )
        fake = MagicMock()
        fake.interactions.create.return_value.output_text = _provider_reply(**changes)
        guard = patch("backend.scanner.genai.Client", return_value=fake)
        guard.start()
        self.addCleanup(guard.stop)
        return fake

    def scan(self, **data):
        response = self.client.post("/api/scan", files=self.files, data=data)
        self.assertEqual(response.status_code, 200, response.text)
        return response.json()

    def test_stale_demo_page_cannot_trigger_a_live_scan(self):
        provider = self.enable_fake_provider()
        response = self.client.post("/api/scan", files=self.files, headers={"X-Scan-Mode": "mock"})
        self.assertEqual(response.status_code, 409)
        provider.interactions.create.assert_not_called()
        self.assertEqual(self.client.get("/api/scans").json(), [])

    def test_viewfinder_and_sample_range(self):
        self.assertIn("viewfinder.js", self.client.get("/").text)
        self.assertIn("scanForm", self.client.get("/studio.html").text)
        if not (main.BASE_DIR / "sample_clips" / "tray_watches_red.mp4").is_file():
            self.skipTest("Optional sample video unavailable")
        response = self.client.get("/sample.mp4", headers={"Range": "bytes=0-31"})
        self.assertEqual(response.status_code, 206)
        self.assertEqual(len(response.content), 32)
        self.assertEqual(response.headers["content-type"], "video/mp4")

    def test_default_sar_missing_price_differs_from_free(self):
        health = self.client.get("/api/health").json()
        self.assertEqual(health["default_currency"], "SAR")
        self.assertFalse(health["gemini_configured"])
        item = self.scan()
        self.assertEqual(item["pricing_basis"], "demo")
        self.assertEqual(item["currency"], "SAR")
        self.assertEqual(item["usd_to_currency"], 3.75)
        self.assertEqual(item["resale_working_min"], 693.75)
        self.assertEqual(item["resale_working_max"], 881.25)
        self.assertEqual(item["repair_buffer"], 93.75)
        self.assertEqual(item["marketplace_fee_amount"], 105.56)
        self.assertIsNone(item["asking_price"])
        self.assertIsNone(item["estimated_net_profit_working"])
        self.assertIsNone(item["estimated_net_profit_parts"])
        self.assertEqual(item["verdict"], "CHECK_FIRST")
        self.assertEqual(self.scan(asking_price="0")["estimated_net_profit_working"], 494.44)
        self.assertEqual(self.scan(asking_price="100")["estimated_net_profit_working"], 394.44)
        self.assertIsNone(self.client.get("/api/scans").json()[-1]["asking_price"])

    def test_currencies_and_rate_override(self):
        os.environ.update(DEFAULT_CURRENCY="USD", USD_TO_SAR="4", REPAIR_BUFFER_SAR="40")
        self.assertEqual(self.scan()["currency"], "USD")
        sar = self.scan(currency="SAR", asking_price="100")
        self.assertEqual(sar["usd_to_currency"], 4)
        self.assertEqual(sar["resale_working_min"], 740)
        self.assertEqual(sar["estimated_net_profit_working"], 487.40)
        self.assertEqual(convert_usd(10.13, "SAR", 92.57), 40.52)
        self.assertEqual(convert_usd(10.13, "USD", 92.57), 10.13)
        self.assertEqual(convert_usd(10.13, "INR", 92.57), 938)

    def test_omit_tray_price(self):
        response = self.client.post("/api/scan-tray", files=self.files)
        self.assertEqual(response.status_code, 200, response.text)
        for row in response.json():
            self.assertEqual(row["currency"], "SAR")
            self.assertIsNone(row["asking_price"])
            self.assertIsNone(row["estimated_net_profit_working"])
            self.assertEqual(row["verdict"], "CHECK_FIRST")

    def test_two_views_are_sent_and_demo_sales_are_ignored(self):
        provider = self.enable_fake_provider()
        self.files["caseback_photo"] = ("back.png", _photo("gold"), "image/png")
        result = self.scan()
        kwargs = provider.interactions.create.call_args.kwargs
        images = [part for part in kwargs["input"] if part["type"] == "image"]
        self.assertEqual(len(images), 2)
        self.assertNotEqual(images[0]["data"], images[1]["data"])
        self.assertFalse(kwargs["store"])
        self.assertEqual(kwargs["model"], "chosen-vision-model")
        self.assertEqual(result["caseback_filename"], "back.png")
        self.assertFalse(result["is_mock"])
        self.assertEqual(result["authenticity"], "unverified")
        self.assertIn("crystal", result["visible_condition"])
        self.assertEqual(result["comps"], [])
        self.assertEqual(result["pricing_basis"], "ai_estimate")
        self.assertEqual(result["resale_working_min"], 375.0)
        self.assertNotIn("offline-test-only", json.dumps(result))
        self.assertTrue(self.client.get("/api/health").json()["gemini_configured"])

    def test_saved_sales_are_deduplicated_and_legacy_demo_excluded(self):
        self.enable_fake_provider()
        path = self.root / "comps.json"
        os.environ["COMPS_FILE"] = str(path)
        valid = dict(
            match=["ruhla", "chronograph"],
            source="Dealer receipt",
            title="Ruhla chronograph",
            price_usd=125,
            sold_date=date.today().isoformat(),
        )
        records = [
            dict(valid, source="DEMO watch sale", price_usd=30),
            dict(valid, is_demo=True, price_usd=31),
            dict(valid, price_usd=10, sold_date=(date.today() + timedelta(days=1)).isoformat()),
            dict(valid, match=["ruhla"], price_usd=50000),
            dict(valid, price_usd=-3),
            dict(valid, price_usd=True),
            dict(valid, match=["ruhla", "chrono"], price_usd=20),
            dict(valid, match=None),
            valid,
            valid,
            dict(valid, price_usd=155),
        ]
        path.write_text(json.dumps(records), encoding="utf-8")
        result = self.scan(currency="USD")
        self.assertEqual(result["pricing_basis"], "saved_sales")
        self.assertEqual(len(result["comps"]), 2)
        self.assertEqual(result["resale_working_min"], 125)
        self.assertEqual(result["resale_working_max"], 155)
        self.assertIn("user-supplied", result["comps_source"])

    def test_invalid_api_payload_never_yields_fictional_data(self):
        self.enable_fake_provider(resale_working_max_usd=2)
        response = self.client.post("/api/scan", files=self.files)
        self.assertEqual(response.status_code, 502, response.text)
        self.assertEqual(self.client.get("/api/scans").json(), [])

    def test_no_watch_means_no_valuation_even_with_inconsistent_model_answer(self):
        self.enable_fake_provider(is_single_watch=False)
        result = self.scan(asking_price="15")
        self.assertEqual(result["pricing_basis"], "unavailable")
        self.assertEqual(result["resale_working_max"], 0)
        self.assertEqual(result["verdict"], "RETAKE")
        self.assertIsNone(result["estimated_net_profit_working"])

    def test_timeout_never_falls_back_to_demo(self):
        provider = self.enable_fake_provider()
        provider.interactions.create.side_effect = TimeoutError("offline")
        response = self.client.post("/api/scan", files=self.files)
        self.assertEqual(response.status_code, 504, response.text)
        self.assertEqual(self.client.get("/api/scans").json(), [])

    def test_invalid_ask_is_rejected_before_model_runs(self):
        with patch.object(main, "scan_watch", return_value=_mock_scan()) as scanner:
            for value in ["-1", "infinity", "NaN"]:
                response = self.client.post(
                    "/api/scan", files=self.files, data={"asking_price": value}
                )
                self.assertEqual(response.status_code, 422, response.text)
            scanner.assert_not_called()
