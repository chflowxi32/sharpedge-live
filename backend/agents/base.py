"""Pipeline context with Muse-style reasoning events."""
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

    async def think(self, agent: str, thought: str, confidence: int = 80):
        await self.emit({
            "event": "agent_thought",
            "data": {
                "run_id": self.run_id,
                "agent": agent,
                "thought": thought,
                "confidence": confidence,
                "ts": now_iso(),
            },
        })

    async def tool(self, agent: str, name: str, args: dict, result: Any, ok: bool = True):
        await self.emit({
            "event": "agent_tool",
            "data": {
                "run_id": self.run_id,
                "agent": agent,
                "tool": name,
                "args": args,
                "ok": ok,
                "result_summary": str(result)[:240],
                "ts": now_iso(),
            },
        })

    async def critique(self, agent: str, target: str, issue: str, severity: str = "warn"):
        await self.emit({
            "event": "agent_critique",
            "data": {
                "run_id": self.run_id,
                "agent": agent,
                "target": target,
                "issue": issue,
                "severity": severity,
                "ts": now_iso(),
            },
        })

    async def handoff(self, from_agent: str, to_agent: str, message: str):
        await self.emit({
            "event": "agent_handoff",
            "data": {
                "run_id": self.run_id,
                "from": from_agent,
                "to": to_agent,
                "message": message,
                "ts": now_iso(),
            },
        })
