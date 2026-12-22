"""Polymarket public fetchers: Gamma markets, v2 price history, CLOB book."""
from __future__ import annotations
import requests

GAMMA_MARKETS = "https://gamma-api.polymarket.com/markets"
DATA_API_HISTORY = "https://data-api.polymarket.com/v2/prices-history"
CLOB_BOOK = "https://clob.polymarket.com/book"
TIMEOUT = 10


def get_markets(limit: int = 100, offset: int = 0, active: bool = True) -> list[dict]:
    r = requests.get(GAMMA_MARKETS, params={
        "limit": limit, "offset": offset, "active": str(active).lower()
    }, timeout=TIMEOUT)
    r.raise_for_status()
    data = r.json()
    return data if isinstance(data, list) else data.get("data", [])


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
