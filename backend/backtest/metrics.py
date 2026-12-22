"""Pure-Python backtest metrics (no numpy dependency)."""
from __future__ import annotations
import math
import random


def outcome_vec(y: int):
    return [1.0 if y == 0 else 0.0, 1.0 if y == 1 else 0.0, 1.0 if y == 2 else 0.0]


def brier_one(probs, y: int) -> float:
    yv = outcome_vec(y)
    return sum((probs[i] - yv[i]) ** 2 for i in range(3)) / 3.0


def logloss_one(probs, y: int) -> float:
    return -math.log(max(1e-15, probs[y]))


def mean(xs):
    return sum(xs) / len(xs) if xs else 0.0


def ece_multiclass(preds, ys, n_bins: int = 10) -> float:
    pairs = []
    for p, y in zip(preds, ys):
        for i in range(3):
            pairs.append((p[i], 1.0 if y == i else 0.0))
    bins = [[] for _ in range(n_bins)]
    for pred, actual in pairs:
        b = min(n_bins - 1, int(pred * n_bins))
        bins[b].append((pred, actual))
    total = len(pairs)
    ece = 0.0
    for b in bins:
        if not b:
            continue
        mp = sum(x[0] for x in b) / len(b)
        ma = sum(x[1] for x in b) / len(b)
        ece += (len(b) / total) * abs(mp - ma)
    return ece


def calibration_bins(preds, ys, n_bins: int = 10):
    pairs = []
    for p, y in zip(preds, ys):
        for i in range(3):
            pairs.append((p[i], 1.0 if y == i else 0.0))
    out = []
    for b in range(n_bins):
        lo, hi = b / n_bins, (b + 1) / n_bins
        vals = [(pr, ac) for pr, ac in pairs if lo <= pr < hi or (b == n_bins - 1 and pr <= 1.0)]
        if vals:
            out.append({
                "bin": [round(lo, 2), round(hi, 2)],
                "predicted": round(sum(v[0] for v in vals) / len(vals), 4),
                "actual": round(sum(v[1] for v in vals) / len(vals), 4),
                "count": len(vals),
            })
    return out


def bootstrap_mean_ci(values, n: int = 1000, seed: int = 42, alpha: float = 0.05):
    if not values:
        return [None, None]
    rng = random.Random(seed)
    N = len(values)
    stats = []
    for _ in range(n):
        s = 0.0
        for _ in range(N):
            s += values[rng.randrange(N)]
        stats.append(s / N)
    stats.sort()
    lo = stats[int((alpha / 2) * n)]
    hi = stats[min(n - 1, int((1 - alpha / 2) * n))]
    return [round(lo, 5), round(hi, 5)]
