"""Integer reference for the experimental Gate 4D admission and loss envelope."""

from model import U64


def available_reserve(capital: int, budget: int, spent: int, reserved: int) -> int | None:
    if not all(0 <= n <= U64 for n in (capital, budget, spent, reserved)):
        return None
    available = min(budget - spent, capital * 6000 // 10000) - reserved
    return available if available >= 0 else None


def leverage_ceiling(global_max: int, market_max: int, uncertainty_bps: int) -> int:
    return min(global_max, market_max, 100, 2500 // max(1, uncertainty_bps))


def next_spent(budget: int, spent: int, outstanding: int, released: int, profit: int) -> int | None:
    if not all(0 <= n <= U64 for n in (budget, spent, outstanding, released, profit)):
        return None
    if released > outstanding or profit > released or spent + outstanding > budget:
        return None
    updated = spent + profit
    return updated if updated + outstanding - released <= budget else None
