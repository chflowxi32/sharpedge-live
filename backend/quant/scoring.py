"""Venue fees, EV, confidence and status gates. Rules R1-R11 in SPEC.md."""
from __future__ import annotations

GLOBAL_TAKER_RATE = 0.05
US_TAKER_RATE = 0.11
MAKER_RATE = 0.0
MAX_TS_SKEW_S = 60
MIN_EDGE_PP = 3.0


def fee_per_share(price: float, venue: str = "global", maker: bool = False) -> float:
    p = min(max(price, 0.0), 1.0)
    if maker:
        return 0.0
    if venue == "us":
        return US_TAKER_RATE * p * (1.0 - p)
    return GLOBAL_TAKER_RATE * p * (1.0 - p)


def compute_edge_pp(model_prob: float, market_prob: float) -> float:
    return (model_prob - market_prob) * 100.0


def compute_ev_cents(model_prob: float, price: float, venue: str = "global",
                     maker: bool = False, half_spread_cents: float = 0.5) -> float:
    fee = fee_per_share(price, venue=venue, maker=maker)
    ev = model_prob * (1.0 - price) - (1.0 - model_prob) * price - fee
    return ev * 100.0 - half_spread_cents


def confidence_score(*, live_book_verified: bool, model_tier: str,
                     volume_verified: bool, ts_skew_s: int,
                     source_disagreement_pp: float = 0.0,
                     anomaly: bool = False) -> int:
    c = 100
    if not live_book_verified:
        c -= 20
    if model_tier != "calibrated_ml":
        c -= 15
    if not volume_verified:
        c -= 15
    if ts_skew_s > MAX_TS_SKEW_S:
        c -= 10
    if source_disagreement_pp > 3.0:
        c -= 10
    if anomaly:
        c -= 20
    return max(0, min(100, c))


def classify_status(*, allowlist_ok: bool, ts_skew_s: int, anomaly: bool,
                    model_available: bool, edge_pp: float, ev_cents: float,
                    confidence: int, underdog_gate_blocked: bool) -> str:
    if not allowlist_ok:
        return "EXCLUDED_NO_SHARP_LINE"
    if ts_skew_s > MAX_TS_SKEW_S:
        return "EXCLUDED_STALE_TS"
    if anomaly:
        return "EXCLUDED_ANOMALY"
    if not model_available:
        return "EXCLUDED_INSUFFICIENT_MODEL"
    if edge_pp <= 0.0 or ev_cents <= 0.0:
        return "EXCLUDED_LOW_EV"
    if underdog_gate_blocked:
        return "WATCH"
    if confidence >= 40 and edge_pp >= MIN_EDGE_PP and ev_cents > 0.0:
        return "QUALIFIED_DEGRADED"
    return "WATCH"
