"""Exact Shin (1992/1993) de-vig + deprecated proportional comparison."""
from __future__ import annotations
import math
import warnings
from typing import Sequence


class DevigError(ValueError):
    pass


def _shin_p(z: float, q_i: float, S: float) -> float:
    return (math.sqrt(z * z + 4.0 * (1.0 - z) * (q_i * q_i) / S) - z) / (2.0 * (1.0 - z))


def _solve(odds: Sequence[float], tol: float = 1e-12, max_iter: int = 200):
    if len(odds) < 2:
        raise DevigError("need at least 2 outcomes")
    if any(o <= 1.0 for o in odds):
        raise DevigError("decimal odds must be > 1.0")
    q = [1.0 / float(o) for o in odds]
    S = sum(q)
    if S <= 1.0 + 1e-12:
        return 0.0, [x / S for x in q]

    def f(z: float) -> float:
        return sum(_shin_p(z, qi, S) for qi in q) - 1.0

    lo, hi = 0.0, 1.0 - 1e-12
    flo, fhi = f(lo), f(hi)
    if flo <= 0.0:
        return 0.0, [x / S for x in q]
    if fhi >= 0.0:
        raise DevigError("Shin solver did not bracket a root")
    for _ in range(max_iter):
        mid = 0.5 * (lo + hi)
        fm = f(mid)
        if abs(fm) < tol or (hi - lo) < tol:
            lo = hi = mid
            break
        if fm > 0.0:
            lo = mid
        else:
            hi = mid
    z = 0.5 * (lo + hi)
    p = [_shin_p(z, qi, S) for qi in q]
    total = sum(p)
    return z, [x / total for x in p]


def shin_devig_with_z(odds: Sequence[float]):
    return _solve(odds)


def shin_devig(odds: Sequence[float]) -> list[float]:
    return _solve(odds)[1]


def shin_devig_2way(odds: Sequence[float]) -> list[float]:
    return _solve(odds)[1]


shin_devig_multi = shin_devig


def proportional_devig(odds: Sequence[float]) -> list[float]:
    warnings.warn("proportional_devig is deprecated; use shin_devig",
                  DeprecationWarning, stacklevel=2)
    q = [1.0 / float(o) for o in odds]
    S = sum(q)
    return [x / S for x in q]
