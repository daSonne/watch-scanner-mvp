"""Match local USD sale records against the identified watch.

Use data/comps.json or COMPS_FILE. Live records require a title, source,
positive price_usd, ISO sold_date and a match list such as ["Seiko", "SKX007"].
An optional URL links to the source. Example rows are restricted to mock mode.
Only user-supplied records can replace a live AI estimate. These matches do
not independently verify that a sale occurred or that a watch is genuine.
"""

from datetime import date
import json
import os
import re
from pathlib import Path
from urllib.parse import urlsplit

from backend.schemas import ScanIdentification, SoldComp

BASE_DIR = Path(__file__).resolve().parent.parent
DEFAULT_COMPS_FILE = BASE_DIR / "data" / "comps.json"


def comps_file_path() -> Path:
    """Return the comps table path from COMPS_FILE or the default data file."""
    raw = os.getenv("COMPS_FILE", "").strip()
    return Path(raw) if raw else DEFAULT_COMPS_FILE


def load_comps_table() -> list[dict]:
    """Read the comps table. Return an empty list if the file is missing or bad."""
    path = comps_file_path()
    if not path.exists():
        return []
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, UnicodeError, json.JSONDecodeError):
        return []
    return data if isinstance(data, list) else []


def match_comps(ident: ScanIdentification) -> list[SoldComp]:
    """Return saved sold comps that match this watch (all keywords must match)."""
    if not ident.is_single_watch or ident.resale_working_max_usd <= 0:
        return []
    # A search suggestion alone is weak evidence. A live match requires the
    # identified watch, not merely a word suggested for a marketplace query.
    text = f"{ident.brand} {ident.model} {ident.era}".casefold()
    if ident.is_mock:
        text += " " + ident.ebay_query.casefold()
    elif ident.confidence == "low":
        return []
    seen = set()
    matched: list[SoldComp] = []
    for row in load_comps_table():
        if not isinstance(row, dict) or not isinstance(row.get("match"), list):
            continue
        title = str(row.get("title") or "").strip()
        source = str(row.get("source") or "").strip()
        # Also recognize the old unflagged sample data in existing installs.
        demo = row.get("is_demo") or re.search(
            r"\b(demo|mock|sample)\b", title + " " + source, re.I
        )
        if not ident.is_mock and demo:
            continue
        keywords = [k.casefold().strip() for k in row["match"] if isinstance(k, str) and k.strip()]
        if not keywords or not all(
            re.search(r"(?<!\w)" + re.escape(k) + r"(?!\w)", text) for k in keywords
        ):
            continue
        if not ident.is_mock and len(set(keywords)) < 2 and len(keywords[0].split()) < 2:
            # A brand alone is too broad for a real-world valuation.
            continue
        price = row.get("price_usd")
        if type(price) not in (float, int) or not 0 < price <= 1e12:
            continue
        try:
            sold = date.fromisoformat(str(row.get("sold_date")))
            url = str(row.get("url") or "").strip()
            parsed = urlsplit(url)
        except ValueError:
            continue
        if not source or not title or (not ident.is_mock and sold > date.today()):
            continue
        if url and (parsed.scheme not in {"http", "https"} or not parsed.hostname):
            continue
        key = url or (title.casefold(), sold, source.casefold(), price)
        if key in seen:
            continue
        seen.add(key)
        matched.append(
            SoldComp(
                title=title, price_usd=price, sold_date=sold.isoformat(), source=source, url=url
            )
        )
    # Newest sale first for display.
    matched.sort(key=lambda comp: comp.sold_date, reverse=True)
    return matched


def apply_saved_comps(ident: ScanIdentification) -> ScanIdentification:
    """Use saved sold comps for the working range when any match the watch."""
    comps = match_comps(ident)
    if not comps:
        return ident
    prices = [comp.price_usd for comp in comps]
    dates = sorted(comp.sold_date for comp in comps)
    source = (
        f"Saved sold comps: {len(comps)} listing(s), sold {dates[0]} to {dates[-1]} "
        "(user-supplied USD records, not a live feed)"
    )
    if ident.is_mock:
        source = f"DEMO — Saved sold comps: {len(comps)} listing(s), illustrative data only."
    return ident.model_copy(
        update={
            "resale_working_min_usd": round(min(prices), 2),
            "resale_working_max_usd": round(max(prices), 2),
            "comps_source": source,
            "comps": comps,
        }
    )
