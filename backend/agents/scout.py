"""Scout agent — fetch live Polymarket markets + register source health."""
from __future__ import annotations
import json
from datetime import datetime, timezone
from backend.db import upsert_source, upsert_market, wipe_markets
from backend.fetchers.polymarket import get_markets, get_price_history, CLOB_BOOK, GAMMA_MARKETS, DATA_API_HISTORY
from backend.agents.base import PipelineContext, now_iso

SPORTS_TAG_SLUGS = {
    "sports", "football", "soccer", "nfl", "nba", "mlb", "nhl", "tennis",
    "mma", "ufc", "boxing", "cricket", "rugby", "golf", "f1", "motorsport",
    "epl", "premier-league", "champions-league", "la-liga", "serie-a",
    "bundesliga", "ligue-1", "mls",
}
NON_SPORTS_HINTS = (
    "presidential", "president", "election", "nomination", "senate", "governor",
    "mayor", "oscar", "grammy", "award", "time person", "nobel", "prime minister",
    "ceasefire", "invade", "nuclear", "executive order", "impeach", "cabinet",
    "democratic", "republican", "candidate", "poll",
)


def _is_sports_market(m: dict) -> bool:
    q = (m.get("question") or "").lower()
    if not q or any(h in q for h in NON_SPORTS_HINTS):
        return False
    tags = m.get("tags") or []
    for t in tags:
        if isinstance(t, dict):
            slug = (t.get("slug") or t.get("label") or "").lower()
        elif isinstance(t, str):
            slug = t.lower()
        else:
            slug = ""
        if any(s in slug for s in SPORTS_TAG_SLUGS):
            return True
    category = (m.get("category") or "").lower()
    if any(s in category for s in SPORTS_TAG_SLUGS):
        return True
    if (" vs " in q or " vs. " in q or " v " in q) and "?" not in q:
        return True
    for kw in ("premier league", "champions league", "la liga", "serie a",
               "bundesliga", "ligue 1", "nfl", "nba"):
        if kw in q:
            return True
    return False


async def run(ctx: PipelineContext) -> dict:
    await ctx.send("scout", "working", 5, "fetching Polymarket markets")
    upsert_source("polymarket_gamma", GAMMA_MARKETS, "working", now_iso())

    try:
        raw = get_markets(limit=200, offset=0, active=True)
        sports = [m for m in raw if _is_sports_market(m)]
        upsert_source("polymarket_gamma", GAMMA_MARKETS, "ok", now_iso(),
                      row_count=len(sports), error=None,
                      notes=f"{len(raw)} total, {len(sports)} sports-related")
    except Exception as e:
        upsert_source("polymarket_gamma", GAMMA_MARKETS, "error", now_iso(),
                      error=str(e), notes="fetch failed")
        await ctx.send("scout", "error", 10, "gamma fetch failed", detail=str(e), level="error")
        ctx.results["markets"] = []
        return {"markets": [], "error": str(e)}

    upsert_source("polymarket_price_history", DATA_API_HISTORY, "unverified", now_iso(),
                  notes="called per-market on demand")
    upsert_source("polymarket_clob_book", CLOB_BOOK, "unverified", now_iso(),
                  notes="live only, per-market on demand")
    upsert_source("the_odds_api", "https://api.the-odds-api.com", "unverified", None,
                  notes="no key configured; live sharp source unavailable")

    await ctx.send("scout", "working", 40, f"fetched {len(sports)} sports markets")

    wipe_markets()
    ingested = 0
    for m in sports[:120]:
        try:
            q = (m.get("question") or "").strip()
            if not q:
                continue
            tokens = m.get("clobTokenIds")
            if isinstance(tokens, str):
                try:
                    tokens = json.loads(tokens)
                except Exception:
                    tokens = [tokens]
            token_id = tokens[0] if isinstance(tokens, list) and tokens else None

            prices = m.get("outcomePrices")
            if isinstance(prices, str):
                try:
                    prices = json.loads(prices)
                except Exception:
                    prices = []
            pm_price = None
            if isinstance(prices, list) and prices:
                try:
                    pm_price = float(prices[0])
                except Exception:
                    pm_price = None

            end_date = m.get("endDate") or m.get("endDateIso")
            market_id = m.get("id") or m.get("conditionId") or q[:40]

            rec = {
                "match_id": str(market_id),
                "fixture": q,
                "league": "UNKNOWN",
                "kickoff_ts": end_date,
                "pm_token_id": str(token_id) if token_id else None,
                "pm_price": pm_price,
                "pm_prob": pm_price,
                "pm_ts": m.get("updatedAt") or now_iso(),
                "sharp_book": None,
                "sharp_odds": None,
                "sharp_ts": None,
                "ts_skew_s": None,
                "shin_fair_prob": None,
                "shin_z": None,
                "edge_pp": None,
                "ev_taker_cents": None,
                "ev_maker_cents": None,
                "confidence": 20,
                "status": "EXCLUDED_NO_SHARP_LINE",
                "venue": "global",
                "flags": ["live_fetch"],
                "source_urls": [GAMMA_MARKETS],
                "unverified": ["no_live_sharp_source"],
            }
            upsert_market(rec)
            ingested += 1
        except Exception as e:
            await ctx.send("scout", "working", 50, "ingest row failed",
                           detail=str(e), level="warn")

    await ctx.send("scout", "passed", 100, f"ingested {ingested} live markets",
                   detail=f"rows_in_db={ingested}")
    ctx.results["markets"] = ingested
    return {"ingested": ingested}
