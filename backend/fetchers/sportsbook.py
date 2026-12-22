"""football-data.co.uk fetcher with Pinnacle/Betfair-Close allowlist."""
from __future__ import annotations
import csv
import io
from datetime import datetime
from typing import Optional
import requests

BASE = "https://www.football-data.co.uk/mmz4281/{season}/{division}.csv"
TIMEOUT = 10

ALLOWED_BOOKS = {
    "Pinnacle Close": ("PSCH", "PSCD", "PSCA"),
    "Betfair Exchange Close": ("BFECH", "BFECD", "BFECA"),
    "Betfair Exchange Close (old)": ("BFEH", "BFED", "BFEA"),
}


def _pf(s) -> Optional[float]:
    try:
        return float(s)
    except Exception:
        return None


def pick_sharp_book(row: dict):
    for label, cols in ALLOWED_BOOKS.items():
        nums = [_pf(row.get(c)) for c in cols]
        if all(n is not None and n > 1.0 for n in nums):
            return label, {"home": nums[0], "draw": nums[1], "away": nums[2]}
    return None, None


def parse_football_data_csv(text: str) -> list[dict]:
    reader = csv.DictReader(io.StringIO(text))
    out = []
    for row in reader:
        if not row.get("HomeTeam"):
            continue
        date_raw = (row.get("Date") or "").strip()
        dt = None
        for fmt in ("%d/%m/%Y", "%d/%m/%y"):
            try:
                dt = datetime.strptime(date_raw, fmt)
                break
            except Exception:
                pass
        book, odds = pick_sharp_book(row)
        out.append({
            "date": dt.strftime("%Y-%m-%d") if dt else None,
            "home": (row.get("HomeTeam") or "").strip(),
            "away": (row.get("AwayTeam") or "").strip(),
            "result": (row.get("FTR") or "").strip() or None,
            "sharp_book": book,
            "sharp_odds": odds,
            "allowlisted": book is not None,
        })
    return out


def fetch_football_data(season: str = "2425", division: str = "E0") -> list[dict]:
    url = BASE.format(season=season, division=division)
    r = requests.get(url, timeout=TIMEOUT)
    r.raise_for_status()
    return parse_football_data_csv(r.text)
