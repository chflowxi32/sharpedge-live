"""football-data.co.uk fetcher with Pinnacle/Betfair-Close allowlist."""
from __future__ import annotations
import csv
import io
import os
import requests
from datetime import datetime

BASE = "https://www.football-data.co.uk/mmz4281/{season}/{division}.csv"
TIMEOUT = 15

REF_BOOKS = {
    "Pinnacle": ("PSH", "PSD", "PSA"),
    "Betfair Exchange": ("BFEH", "BFED", "BFEA"),
}
CLOSE_BOOKS = {
    "Pinnacle Close": ("PSCH", "PSCD", "PSCA"),
    "Betfair Exchange Close": ("BFECH", "BFECD", "BFECA"),
    "Betfair Exchange Close (old)": ("BFEH", "BFED", "BFEA"),
}
ALLOWED_BOOKS = CLOSE_BOOKS


def _pf(s):
    try:
        v = float(s)
        return v if v > 1.0 else None
    except Exception:
        return None


def _pick(row, books):
    for label, cols in books.items():
        nums = [_pf(row.get(c)) for c in cols]
        if all(n is not None for n in nums):
            return label, {"home": nums[0], "draw": nums[1], "away": nums[2]}
    return None, None


def pick_sharp_book(row):
    return _pick(row, CLOSE_BOOKS)


def parse_football_data_csv(text: str) -> list[dict]:
    reader = csv.DictReader(io.StringIO(text))
    out = []
    for idx, row in enumerate(reader):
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
        ftr = (row.get("FTR") or "").strip()
        result_code = {"H": 0, "D": 1, "A": 2}.get(ftr)

        def _int(s):
            try:
                return int(float(s))
            except Exception:
                return None

        ref_book, ref_odds = _pick(row, REF_BOOKS)
        close_book, close_odds = _pick(row, CLOSE_BOOKS)
        out.append({
            "row_index": idx,
            "date": dt.strftime("%Y-%m-%d") if dt else None,
            "home": (row.get("HomeTeam") or "").strip(),
            "away": (row.get("AwayTeam") or "").strip(),
            "home_goals": _int(row.get("FTHG")),
            "away_goals": _int(row.get("FTAG")),
            "result": ftr or None,
            "result_code": result_code,
            "sharp_book": close_book,
            "sharp_odds": close_odds,
            "allowlisted": close_book is not None,
            "ref_book": ref_book,
            "ref_odds": ref_odds,
            "close_book": close_book,
            "close_odds": close_odds,
        })
    return out


def fetch_football_data(season: str = "2425", division: str = "E0") -> list[dict]:
    url = BASE.format(season=season, division=division)
    r = requests.get(url, timeout=TIMEOUT)
    r.raise_for_status()
    return parse_football_data_csv(r.content.decode("latin-1", errors="replace"))


def ensure_fixtures(seasons, division: str = "E0", out_dir: str = "fixtures") -> dict:
    os.makedirs(out_dir, exist_ok=True)
    paths = {}
    for s in seasons:
        path = os.path.join(out_dir, f"{division}_{s}.csv")
        if os.path.exists(path) and os.path.getsize(path) > 500:
            paths[s] = path
            continue
        url = BASE.format(season=s, division=division)
        try:
            r = requests.get(url, timeout=TIMEOUT)
            if r.status_code == 200 and len(r.content) > 500:
                with open(path, "wb") as f:
                    f.write(r.content)
                paths[s] = path
                print(f"[ok] downloaded {s} -> {path} ({len(r.content)} bytes)")
            else:
                print(f"[warn] {s}: HTTP {r.status_code}, skipped")
        except Exception as e:
            print(f"[warn] {s}: {e}")
    return paths
