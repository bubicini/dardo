import json
from pathlib import Path
import unittest

from model import BPS, U64, Position, muldiv, quote


def quote_v2(values):
    """Apply Gate 1 domain checks around the uploaded economic model."""
    margin, leverage, entry, mark = (int(values[key]) for key in ("margin", "leverage", "entry", "mark"))
    cap, open_bps, close_bps, ko_bps, reward_cap = (
        int(values["terms"][key]) for key in ("cap", "openBps", "closeBps", "koBps", "rewardCap")
    )
    if not (10_000 <= margin <= U64 and 1 <= leverage <= 100 and 1 <= cap <= 4
            and 0 < entry <= 10**23 and 0 <= open_bps <= BPS and 0 <= close_bps <= BPS
            and 0 < ko_bps < BPS and 0 <= reward_cap <= U64
            and values['side'] in ('long', 'short')):
        return {"error": "InvalidInput"}
    notional = margin * leverage
    if notional > U64:
        return {"error": "Overflow"}
    if notional > 10**15:
        return {"error": "InvalidInput"}
    if muldiv(notional, close_bps, BPS, True) >= margin * ko_bps // BPS:
        return {"error": "UnviablePosition"}
    if not 0 < mark <= 10**23:
        return {"error": "InvalidInput"}
    position = Position("fixture", margin, leverage, entry, 1 if values["side"] == "long" else -1,
                        margin * cap, notional)
    result = quote(position, mark, close_bps=close_bps, ko_bps=ko_bps)
    reward = min(result.payout // 10, reward_cap) if values["permissionless"] and result.reason == "KO" else 0
    return {
        "notional": str(notional), "reserve": str(position.reserve),
        "openFee": str(muldiv(notional, open_bps, BPS, True)),
        "pnl": str(result.pnl), "gross": str(result.gross), "closeFee": str(result.close_fee),
        "reward": str(reward), "payout": str(result.payout - reward), "reason": result.reason,
    }


class GoldenTests(unittest.TestCase):
    def test_settlement_matches_corpus(self):
        path = Path(__file__).resolve().parents[1] / "tests" / "fixtures" / "golden_vectors.json"
        corpus = json.loads(path.read_text())
        self.assertEqual(corpus["schema_version"], 1)
        for case in corpus["settlement"]:
            with self.subTest(name=case["name"]):
                self.assertEqual(quote_v2(case["input"]), case["expected"])
