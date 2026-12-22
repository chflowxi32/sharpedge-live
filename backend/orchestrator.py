"""Pipeline orchestrator with SSE queue."""
from __future__ import annotations
import asyncio
import uuid
from datetime import datetime, timezone
from backend.db import init_db, insert_log
from backend.agents.base import PipelineContext
from backend.agents import scout, sharp_quant, trainer, auditor, gatekeeper


def now_iso():
    return datetime.now(timezone.utc).isoformat()


AGENT_NAMES = ("scout", "sharp_quant", "trainer", "auditor", "gatekeeper")


class Orchestrator:
    def __init__(self):
        self.queue: asyncio.Queue = asyncio.Queue(maxsize=512)
        self.agents_state = {
            n: {"name": n, "status": "idle", "progress": 0, "step": None, "last_ts": None}
            for n in AGENT_NAMES
        }
        self.current_run_id = None
        self.running = False
        self._lock = asyncio.Lock()

    async def emit(self, evt: dict):
        try:
            await asyncio.wait_for(self.queue.put(evt), timeout=2.0)
        except asyncio.TimeoutError:
            pass
        if evt.get("event") == "agent_update":
            d = evt["data"]
            a = d["agent"]
            if a in self.agents_state:
                self.agents_state[a] = {
                    "name": a,
                    "status": d["status"],
                    "progress": d["progress"],
                    "step": d["step"],
                    "last_ts": d["ts"],
                }
        if evt.get("event") == "log":
            d = evt["data"]
            try:
                insert_log(d["agent"], d["level"], d["message"])
            except Exception:
                pass

    def snapshot(self):
        return {
            "run_id": self.current_run_id,
            "pipeline_running": self.running,
            "agents": list(self.agents_state.values()),
        }

    async def run_pipeline(self, league="EPL", retrain=True, backtest=True, predict_today=True, run_id=None):
        async with self._lock:
            if self.running:
                return {"error": "pipeline_already_running"}
            self.running = True
            if run_id:
                self.current_run_id = run_id
            else:
                self.current_run_id = str(uuid.uuid4())
            run_id = self.current_run_id
        init_db()
        start = datetime.now(timezone.utc)
        ctx = PipelineContext(
            run_id=run_id,
            league=league,
            retrain=retrain,
            backtest=backtest,
            predict_today=predict_today,
            emit=self.emit,
        )
        # Reset agent state
        for n in AGENT_NAMES:
            self.agents_state[n] = {"name": n, "status": "idle", "progress": 0, "step": None, "last_ts": now_iso()}

        try:
            await scout.run(ctx)
            await sharp_quant.run(ctx)
            if retrain or backtest:
                await trainer.run(ctx)
            audit = await auditor.run(ctx)
            if predict_today:
                await gatekeeper.run(ctx)
            verdict = audit.get("verdict", "INSUFFICIENT_SAMPLE")
            blocked = bool(audit.get("hard_gate_blocked", True))
            dur = int((datetime.now(timezone.utc) - start).total_seconds() * 1000)
            await self.emit({
                "event": "pipeline_done",
                "data": {
                    "run_id": run_id,
                    "verdict": verdict,
                    "hard_gate_blocked": blocked,
                    "duration_ms": dur,
                    "ts": now_iso(),
                },
            })
        except Exception as e:
            await self.emit({
                "event": "log",
                "data": {"run_id": run_id, "agent": "orchestrator",
                         "level": "error", "message": f"pipeline error: {e}",
                         "ts": now_iso()},
            })
            await self.emit({
                "event": "pipeline_done",
                "data": {"run_id": run_id, "verdict": "ERROR",
                         "hard_gate_blocked": True, "duration_ms": 0,
                         "ts": now_iso()},
            })
        finally:
            self.running = False


ORCHESTRATOR = Orchestrator()
