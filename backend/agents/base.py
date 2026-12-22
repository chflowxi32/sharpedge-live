"""Agent base helpers."""
from __future__ import annotations
from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Any, Awaitable, Callable


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


@dataclass
class PipelineContext:
    run_id: str
    league: str = "EPL"
    retrain: bool = True
    backtest: bool = True
    predict_today: bool = True
    emit: Callable[[dict], Awaitable[None]] = None
    results: dict = field(default_factory=dict)

    async def send(self, agent: str, status: str, progress: int, step: str,
                   detail: str | None = None, level: str = "info"):
        evt = {
            "event": "agent_update",
            "data": {
                "run_id": self.run_id,
                "agent": agent,
                "status": status,
                "progress": progress,
                "step": step,
                "detail": detail,
                "ts": now_iso(),
            },
        }
        await self.emit(evt)
        if detail:
            await self.emit({
                "event": "log",
                "data": {
                    "run_id": self.run_id,
                    "agent": agent,
                    "level": level,
                    "message": detail,
                    "ts": now_iso(),
                },
            })
