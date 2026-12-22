import math
from backend.backtest.walkforward import (
    poisson_probs, tilt, decide_verdict, underdog_bias_from_edges, run_backtest,
)
from backend.backtest.metrics import brier_one, logloss_one, bootstrap_mean_ci


def test_poisson_sums_to_one():
    p = poisson_probs(1.4, 1.1)
    assert abs(sum(p) - 1.0) < 1e-9
    assert all(0 < x < 1 for x in p)


def test_tilt_sums_to_one():
    v = [0.5, 0.3, 0.2]
    p = tilt(v, 120.0, 0.2)
    assert abs(sum(p) - 1.0) < 1e-9


def test_n_gate_blocks_under_500():
    verdict, reason = decide_verdict(214, [0.001, 0.005], 0.2, True, False)
    assert verdict == "INSUFFICIENT_SAMPLE"
    assert "shortfall 286" in reason


def test_underdog_gate_triggers():
    bias = underdog_bias_from_edges([0.6, 0.6], [1.75, 1.75])
    assert bias["triggered"] is True
    assert bias["ratio"] > 1.5


def test_underdog_gate_normal():
    bias = underdog_bias_from_edges([1.0, 1.0], [1.1, 1.1])
    assert bias["triggered"] is False


def test_verdict_plausible_and_refuted():
    v, _ = decide_verdict(620, [0.001, 0.005], 0.3, True, False)
    assert v == "EDGE_PLAUSIBLE"
    v2, r2 = decide_verdict(620, [-0.005, -0.001], 0.3, True, False)
    assert v2 == "EDGE_REFUTED"
    v3, _ = decide_verdict(620, [0.001, 0.005], -0.1, True, False)
    assert v3 == "EDGE_REFUTED"


def test_bootstrap_ci_brackets_mean():
    vals = [0.1, 0.2, 0.3, 0.25, 0.15] * 40
    lo, hi = bootstrap_mean_ci(vals, n=300)
    assert lo is not None and hi is not None
    assert lo <= hi


def test_run_backtest_on_real_fixtures():
    res = run_backtest(seasons=["2223", "2324", "2425"])
    assert res["pooled"]["n_rows"] > 300
    assert len(res["folds"]) >= 1
    assert res["verdict"] in {
        "EDGE_PLAUSIBLE", "EDGE_UNPROVEN", "EDGE_REFUTED", "INSUFFICIENT_SAMPLE"
    }
    assert res["leakage_audit"]["cross_period"] == "PASS"
    assert res["pooled"]["n_filtered_trades"] >= 0


def test_refuted_regardless_of_low_n():
    """Refutation wins over INSUFFICIENT_SAMPLE when metrics are clearly negative."""
    v, r = decide_verdict(214, [-0.005, -0.001], -0.1, True, False)
    assert v == "EDGE_REFUTED"
    assert "ci_negative" in r
