"""SQLite cache + agent memory."""
from __future__ import annotations
import json
import os
import sqlite3
from datetime import datetime, timezone

DB_PATH = "data/sharpedge.db"


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def connect() -> sqlite3.Connection:
    os.makedirs(os.path.dirname(DB_PATH), exist_ok=True)
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    return conn


def init_db() -> None:
    conn = connect()
    conn.executescript("""
    CREATE TABLE IF NOT EXISTS sources (
        name TEXT PRIMARY KEY,
        url TEXT,
        status TEXT,
        last_fetch_ts TEXT,
        row_count INTEGER,
        error TEXT,
        notes TEXT
    );
    CREATE TABLE IF NOT EXISTS live_markets (
        match_id TEXT PRIMARY KEY,
        fixture TEXT,
        league TEXT,
        kickoff_ts TEXT,
        pm_token_id TEXT,
        pm_price REAL,
        pm_prob REAL,
        pm_ts TEXT,
        sharp_book TEXT,
        sharp_odds_json TEXT,
        sharp_ts TEXT,
        ts_skew_s INTEGER,
        shin_fair_prob_json TEXT,
        shin_z REAL,
        edge_pp REAL,
        ev_taker_cents REAL,
        ev_maker_cents REAL,
        confidence INTEGER,
        status TEXT,
        venue TEXT,
        flags_json TEXT,
        source_urls_json TEXT,
        unverified_json TEXT,
        live_verified INTEGER DEFAULT 0,
        live_book_json TEXT
    );
    CREATE TABLE IF NOT EXISTS logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        ts TEXT,
        agent TEXT,
        level TEXT,
        message TEXT
    );
    CREATE TABLE IF NOT EXISTS agent_memory (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        ts TEXT,
        agent TEXT,
        kind TEXT,
        content_json TEXT
    );
    """)
    conn.commit()
    conn.close()


def save_memory(agent: str, kind: str, content: dict):
    conn = connect()
    conn.execute(
        "INSERT INTO agent_memory (ts, agent, kind, content_json) VALUES (?, ?, ?, ?)",
        (now_iso(), agent, kind, json.dumps(content)),
    )
    conn.commit()
    conn.close()


def get_memories(agent: str | None = None, limit: int = 50):
    conn = connect()
    if agent:
        rows = conn.execute(
            "SELECT * FROM agent_memory WHERE agent = ? ORDER BY id DESC LIMIT ?",
            (agent, limit),
        ).fetchall()
    else:
        rows = conn.execute(
            "SELECT * FROM agent_memory ORDER BY id DESC LIMIT ?", (limit,)
        ).fetchall()
    conn.close()
    out = []
    for r in rows:
        d = dict(r)
        try:
            d["content"] = json.loads(d.pop("content_json") or "{}")
        except Exception:
            d["content"] = {}
        out.append(d)
    return out


def upsert_source(name, url, status, last_fetch_ts=None, row_count=None, error=None, notes=None):
    conn = connect()
    conn.execute("""
        INSERT INTO sources (name, url, status, last_fetch_ts, row_count, error, notes)
        VALUES (?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(name) DO UPDATE SET
            url=excluded.url, status=excluded.status,
            last_fetch_ts=excluded.last_fetch_ts, row_count=excluded.row_count,
            error=excluded.error, notes=excluded.notes
    """, (name, url, status, last_fetch_ts, row_count, error, notes))
    conn.commit()
    conn.close()


def get_sources():
    conn = connect()
    rows = [dict(r) for r in conn.execute("SELECT * FROM sources ORDER BY name").fetchall()]
    conn.close()
    return rows


def upsert_market(m: dict):
    conn = connect()
    conn.execute("""
        INSERT OR REPLACE INTO live_markets (
            match_id, fixture, league, kickoff_ts, pm_token_id, pm_price, pm_prob, pm_ts,
            sharp_book, sharp_odds_json, sharp_ts, ts_skew_s, shin_fair_prob_json, shin_z,
            edge_pp, ev_taker_cents, ev_maker_cents, confidence, status, venue,
            flags_json, source_urls_json, unverified_json, live_verified, live_book_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    """, (
        m.get("match_id"), m.get("fixture"), m.get("league"), m.get("kickoff_ts"),
        m.get("pm_token_id"), m.get("pm_price"), m.get("pm_prob"), m.get("pm_ts"),
        m.get("sharp_book"), json.dumps(m.get("sharp_odds")),
        m.get("sharp_ts"), m.get("ts_skew_s"),
        json.dumps(m.get("shin_fair_prob")), m.get("shin_z"),
        m.get("edge_pp"), m.get("ev_taker_cents"), m.get("ev_maker_cents"),
        m.get("confidence"), m.get("status"), m.get("venue"),
        json.dumps(m.get("flags") or []),
        json.dumps(m.get("source_urls") or []),
        json.dumps(m.get("unverified") or []),
        1 if m.get("live_verified") else 0,
        json.dumps(m.get("live_book")) if m.get("live_book") else None,
    ))
    conn.commit()
    conn.close()


def _row_to_market(r: sqlite3.Row) -> dict:
    d = dict(r)
    for key in ("sharp_odds_json", "shin_fair_prob_json", "flags_json", "source_urls_json", "unverified_json", "live_book_json"):
        dst = key.replace("_json", "")
        raw = d.pop(key, None)
        d[dst] = json.loads(raw) if raw else None
    d["live_verified"] = bool(d.get("live_verified"))
    return d


def get_markets(league=None, status=None, favorites_only=False, limit=200, offset=0):
    conn = connect()
    where, params = [], []
    if league:
        where.append("league = ?")
        params.append(league)
    if status:
        where.append("status = ?")
        params.append(status)
    sql = "SELECT * FROM live_markets"
    if where:
        sql += " WHERE " + " AND ".join(where)
    sql += " ORDER BY kickoff_ts ASC LIMIT ? OFFSET ?"
    params += [limit, offset]
    rows = [_row_to_market(r) for r in conn.execute(sql, params).fetchall()]
    conn.close()
    if favorites_only:
        rows = [r for r in rows if (r.get("pm_prob") or 0) >= 0.5]
    return rows


def get_market_by_id(match_id: str):
    conn = connect()
    row = conn.execute("SELECT * FROM live_markets WHERE match_id = ?", (match_id,)).fetchone()
    conn.close()
    return _row_to_market(row) if row else None


def insert_log(agent: str, level: str, message: str):
    conn = connect()
    conn.execute("INSERT INTO logs (ts, agent, level, message) VALUES (?, ?, ?, ?)",
                 (now_iso(), agent, level, message))
    conn.commit()
    conn.close()


def get_logs(agent=None, level=None, limit=300):
    conn = connect()
    where, params = [], []
    if agent:
        where.append("agent = ?")
        params.append(agent)
    if level:
        where.append("level = ?")
        params.append(level)
    sql = "SELECT * FROM logs"
    if where:
        sql += " WHERE " + " AND ".join(where)
    sql += " ORDER BY id DESC LIMIT ?"
    params.append(limit)
    rows = [dict(r) for r in conn.execute(sql, params).fetchall()]
    conn.close()
    return list(reversed(rows))


def wipe_markets():
    conn = connect()
    conn.execute("DELETE FROM live_markets")
    conn.commit()
    conn.close()
