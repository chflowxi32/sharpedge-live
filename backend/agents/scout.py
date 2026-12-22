"""Scout agent (Muse): plans tags, fetches sports moneylines, critiques leakage."""
from __future__ import annotations
import json
from backend.db import upsert_source, upsert_market, wipe_markets, save_memory
from backend.fetchers.polymarket import (
    get_sports_markets, CLOB_BOOK, GAMMA_MARKETS, GAMMA_EVENTS, DATA_API_HISTORY
)
from backend.agents.base import PipelineContext, now_iso

NON_SPORTS_HINTS = (
    "presidential", "president", "election", "nomination", "senate", "governor",
    "mayor", "oscar", "grammy", "time person", "nobel", "prime minister",
    "ceasefire", "invade", "nuclear", "executive order", "impeach", "cabinet",
    "democratic", "republican", "candidate", "poll", "bitcoin", "ethereum",
    "crypto", "fed rate", "inflation", "gdp",
)
LEAGUE_HINTS = [
    ("EPL", ("premier league", "epl", "e0")),
    ("UCL", ("champions league", "ucl")),
    ("LaLiga", ("la liga", "laliga")),
    ("Bundesliga", ("bundesliga",)),
    ("SerieA", ("serie a", "seriea")),
    ("Ligue1", ("ligue 1", "ligue1")),
    ("MLS", ("mls",)),
    ("NFL", ("nfl", "super bowl")),
    ("NBA", ("nba", "basketball")),
    ("MLB", ("mlb", "baseball")),
    ("NHL", ("nhl", "hockey")),
    ("Tennis", ("tennis", "atp", "wta")),
    ("UFC", ("ufc", "mma")),
]
EXCLUDE_MARKET_HINTS = (
    "exact score", "correct score", "halftime", "half time", "1st half", "2nd half",
    "first half", "second half", "total goals", "both teams", "btts", "over ",
    "under ", "spread", "handicap", "corners", "cards", "booking", "player",
    "assist", "scorer", "first goal", "last goal", "method of victory",
    "by decision", "by ko", "by tko", "by submission", "round ", "distance",
    "clean sheet", "odd/even", "win to nil", "to score", "anytime",
)


def _json_list(val):
    if isinstance(val, list):
        return val
    if isinstance(val, str):
        try:
            v = json.loads(val)
            return v if isinstance(v, list) else []
        except Exception:
            return []
    return []


def _infer_league(m: dict) -> str:
    blob = " ".join([
        str(m.get("question") or ""),
        str(m.get("_event_title") or ""),
        str(m.get("_event_slug") or ""),
        " ".join(m.get("_event_tags") or []),
    ]).lower()
    for league, kws in LEAGUE_HINTS:
        if any(k in blob for k in kws):
            return league
    return "SPORTS"


def _is_sports_market(m: dict) -> bool:
    q = (m.get("question") or "").lower()
    e_title = (m.get("_event_title") or "").lower()
    e_slug = (m.get("_event_slug") or "").lower()
    tags = [str(t).lower() for t in (m.get("_event_tags") or [])]
    blob = f"{q} {e_title} {e_slug} {' '.join(tags)}"
    if not q:
        return False
    if any(h in blob for h in NON_SPORTS_HINTS):
        return False
    sports_tag_hit = any(t in {
        "sports", "soccer", "football", "epl", "premier-league", "champions-league",
        "la-liga", "serie-a", "bundesliga", "ligue-1", "mls", "nfl", "nba", "mlb",
        "nhl", "tennis", "ufc", "mma", "boxing", "f1",
    } for t in tags)
    if sports_tag_hit:
        return True
    if any(kw in blob for kw in (
        "premier league", "champions league", "la liga", "serie a", "bundesliga",
        "ligue 1", "nfl", "nba", "mlb", "nhl", " vs ", " vs. ", " beat ",
    )):
        return True
    return False


def _is_moneyline_market(m: dict) -> bool:
    q = (m.get("question") or "").lower().strip()
    if not q:
        return False
    if any(h in q for h in EXCLUDE_MARKET_HINTS):
        return False
    if "draw" in q:
        return True
    if " win" in q or q.endswith("win?") or " win on " in q:
        return True
    if "beat" in q:
        return True
    if "winner" in q and "method" not in q:
        return True
    return False


async def run(ctx: PipelineContext) -> dict:
    await ctx.send("scout", "working", 5, "planning sports tags")
    await ctx.think("scout", "Plan: query Gamma events tag_slug=sports + leagues, filter moneyline only, reject politics/props.", 90)
    upsert_source("polymarket_gamma", GAMMA_EVENTS, "working", now_iso())

    try:
        await ctx.tool("scout", "gamma_events", {"tags": "sports, epl, nfl, nba, ..."}, "fetching", True)
        raw_markets, stats = get_sports_markets()
        sports_all = [m for m in raw_markets if _is_sports_market(m)]
        sports = [m for m in sports_all if _is_moneyline_market(m)]
        note = (f"tags_ok={stats.get('tags_ok')}/{stats.get('tags_queried')} "
                f"events={stats.get('events_total')} markets_raw={stats.get('markets_total')} "
                f"sports_matched={len(sports_all)} moneyline={len(sports)}")
        if stats.get("errors"):
            note += f" errors={len(stats['errors'])}"
        upsert_source(
            "polymarket_gamma", GAMMA_EVENTS,
            "ok" if sports else "working",
            now_iso(), row_count=len(sports), error=None, notes=note
        )
        await ctx.tool("scout", "gamma_events", {"raw": stats.get("markets_total")}, f"moneyline={len(sports)}", True)
        if len(sports_all) and len(sports) / max(1, len(sports_all)) < 0.4:
            await ctx.critique("scout", "moneyline_filter", f"Only {len(sports)}/{len(sports_all)} sports events are moneyline; rest are props.", "info")
        if stats.get("errors"):
            await ctx.critique("scout", "tag_fetch", f"{len(stats['errors'])} tag fetches errored (non-fatal).", "warn")
    except Exception as e:
        upsert_source("polymarket_gamma", GAMMA_EVENTS, "error", now_iso(),
                      error=str(e), notes="sports fetch failed")
        await ctx.critique("scout", "gamma_events", f"Fetch failed: {e}", "error")
        await ctx.send("scout", "error", 10, "gamma sports fetch failed",
                       detail=str(e), level="error")
        return {"markets": 0, "error": str(e)}

    upsert_source("polymarket_price_history", DATA_API_HISTORY, "unverified", now_iso(),
                  notes="called per-market on demand")
    upsert_source("polymarket_clob_book", CLOB_BOOK, "unverified", now_iso(),
                  notes="live only, per-market on demand")
    upsert_source("the_odds_api", "https://api.the-odds-api.com", "unverified", None,
                  notes="no key configured; live sharp source unavailable")

    await ctx.think("scout", f"Observed {len(sports)} clean moneyline sports markets. Writing to SQLite cache.", 86)
    await ctx.send("scout", "working", 40, f"fetched {len(sports)} sports markets", detail=note)

    wipe_markets()
    ingested = 0
    for m in sports[:150]:
        try:
            q = (m.get("question") or "").strip()
            if not q:
                continue
            tokens = _json_list(m.get("clobTokenIds"))
            token_id = str(tokens[0]) if tokens else None
            prices = _json_list(m.get("outcomePrices"))
            outcomes = _json_list(m.get("outcomes"))
            pm_price = None
            if prices:
                try:
                    pm_price = float(prices[0])
                except Exception:
                    pm_price = None
            end_date = (m.get("gameStartTime") or m.get("endDate") or m.get("_event_start"))
            market_id = str(m.get("id") or m.get("conditionId") or q[:40])
            league = _infer_league(m)

            rec = {
                "match_id": market_id,
                "fixture": q,
                "league": league,
                "kickoff_ts": end_date,
                "pm_token_id": token_id,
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
                "flags": ["live_sports_fetch"] + ([f"outcomes={outcomes}"] if outcomes else []),
                "source_urls": [GAMMA_EVENTS],
                "unverified": ["no_live_sharp_source"],
            }
            upsert_market(rec)
            ingested += 1
        except Exception as e:
            await ctx.send("scout", "working", 50, "ingest row failed", detail=str(e), level="warn")

    save_memory("scout", "run_summary", {"ingested": ingested, "note": note})
    await ctx.handoff("scout", "sharp_quant", f"{ingested} live sports moneylines cached; proceed to de-vig/gating.")
    await ctx.send("scout", "passed", 100, f"ingested {ingested} live sports markets",
                   detail=f"rows_in_db={ingested}")
    ctx.results["markets"] = ingested
    return {"ingested": ingested}
