"""Polymarket public fetchers: Gamma sports events/markets, v2 price history, CLOB book."""
from __future__ import annotations
from concurrent.futures import ThreadPoolExecutor, as_completed
import requests

GAMMA_MARKETS = "https://gamma-api.polymarket.com/markets"
GAMMA_EVENTS = "https://gamma-api.polymarket.com/events"
DATA_API_HISTORY = "https://data-api.polymarket.com/v2/prices-history"
CLOB_BOOK = "https://clob.polymarket.com/book"
TIMEOUT = 10

SPORT_TAG_SLUGS = [
    "sports", "soccer", "football", "epl", "premier-league",
    "champions-league", "la-liga", "serie-a", "bundesliga", "ligue-1", "mls",
    "nfl", "nba", "mlb", "nhl", "tennis", "ufc", "mma", "boxing", "f1",
]


def _flatten_event_markets(events: list[dict], tag_slug: str) -> list[dict]:
    out = []
    for e in events or []:
        if not isinstance(e, dict):
            continue
        e_title = e.get("title") or ""
        e_slug = e.get("slug") or ""
        e_tags = []
        for t in (e.get("tags") or []):
            if isinstance(t, dict):
                s = t.get("slug") or t.get("label")
                if s:
                    e_tags.append(str(s).lower())
            elif isinstance(t, str):
                e_tags.append(t.lower())
        e_tags.append(tag_slug.lower())
        e_start = e.get("startDate") or e.get("startTime") or e.get("endDate")
        for m in (e.get("markets") or []):
            if not isinstance(m, dict):
                continue
            mm = dict(m)
            mm["_event_title"] = e_title
            mm["_event_slug"] = e_slug
            mm["_event_tags"] = e_tags
            mm["_event_start"] = e_start
            out.append(mm)
    return out


def get_markets(limit: int = 100, offset: int = 0, active: bool = True,
                tag_slug: str | None = None, order: str = "volume24hr") -> list[dict]:
    params = {
        "limit": limit,
        "offset": offset,
        "active": str(active).lower(),
        "closed": "false",
        "order": order,
        "ascending": "false",
    }
    if tag_slug:
        params["tag_slug"] = tag_slug
    r = requests.get(GAMMA_MARKETS, params=params, timeout=TIMEOUT)
    r.raise_for_status()
    data = r.json()
    rows = data if isinstance(data, list) else data.get("data", [])
    if tag_slug:
        for m in rows:
            if isinstance(m, dict):
                m.setdefault("_event_tags", [tag_slug.lower()])
                m.setdefault("_event_title", m.get("question") or "")
                m.setdefault("_event_slug", m.get("slug") or "")
    return rows


def get_events(tag_slug: str, limit: int = 50) -> list[dict]:
    params = {
        "tag_slug": tag_slug,
        "active": "true",
        "closed": "false",
        "limit": limit,
        "order": "volume24hr",
        "ascending": "false",
    }
    r = requests.get(GAMMA_EVENTS, params=params, timeout=TIMEOUT)
    r.raise_for_status()
    data = r.json()
    return data if isinstance(data, list) else data.get("data", [])


def get_sports_markets(tags: list[str] | None = None, per_tag_limit: int = 40) -> tuple[list[dict], dict]:
    """Fetch sports markets via Gamma events (tag_slug) in parallel, deduped by market id."""
    tags = tags or SPORT_TAG_SLUGS
    all_markets = []
    seen = set()
    stats = {"tags_queried": 0, "tags_ok": 0, "events_total": 0, "markets_total": 0, "errors": []}

    def _fetch(tag: str):
        evts = get_events(tag, limit=per_tag_limit)
        return tag, evts

    with ThreadPoolExecutor(max_workers=6) as ex:
        futs = {ex.submit(_fetch, t): t for t in tags}
        for fut in as_completed(futs):
            tag = futs[fut]
            stats["tags_queried"] += 1
            try:
                _, evts = fut.result()
                stats["tags_ok"] += 1
                stats["events_total"] += len(evts)
                flat = _flatten_event_markets(evts, tag)
                for m in flat:
                    mid = str(m.get("id") or m.get("conditionId") or m.get("question") or "")
                    if not mid or mid in seen:
                        continue
                    seen.add(mid)
                    all_markets.append(m)
                    stats["markets_total"] += 1
            except Exception as e:
                stats["errors"].append(f"{tag}: {e}")

    # Fallback: direct /markets with tag_slug=sports if events yielded nothing
    if not all_markets:
        try:
            rows = get_markets(limit=100, tag_slug="sports", order="volume24hr")
            for m in rows:
                mid = str(m.get("id") or m.get("conditionId") or m.get("question") or "")
                if mid and mid not in seen:
                    seen.add(mid)
                    all_markets.append(m)
            stats["markets_total"] = len(all_markets)
        except Exception as e:
            stats["errors"].append(f"markets_fallback: {e}")

    return all_markets, stats


def get_price_history(token_id: str, interval: str = "1d",
                      bucket_seconds: int = 3600) -> list[dict]:
    r = requests.get(DATA_API_HISTORY, params={
        "market": token_id, "interval": interval, "bucket_seconds": bucket_seconds
    }, timeout=TIMEOUT)
    r.raise_for_status()
    data = r.json()
    return data if isinstance(data, list) else data.get("history", [])


def get_book(token_id: str) -> dict:
    r = requests.get(CLOB_BOOK, params={"token_id": token_id}, timeout=TIMEOUT)
    r.raise_for_status()
    return r.json()
