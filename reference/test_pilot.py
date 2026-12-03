import unittest
from itertools import product

from pilot import available_reserve, leverage_ceiling, next_spent


class PilotReferenceTests(unittest.TestCase):
    def test_exact_leverage_boundaries(self):
        for error, ceiling in [(0, 100), (25, 100), (26, 96), (50, 50), (51, 49),
                               (100, 25), (101, 24), (2501, 0)]:
            self.assertEqual(leverage_ceiling(100, 100, error), ceiling)
        self.assertEqual(leverage_ceiling(85, 70, 1), 70)

    def test_risk_capacity_downscales_with_withdrawals_and_never_recycles_spend(self):
        for remaining, expected in [(100, 51), (50, 21), (10, None), (0, None)]:
            self.assertEqual(available_reserve(remaining, 90, 10, 9), expected)
        self.assertEqual(available_reserve(100, 24, 15, 5), 4)
        self.assertEqual(available_reserve(1000, 24, 15, 5), 4)
        self.assertEqual(available_reserve((1 << 64) - 1, 1, 0, 0), 1)

    def test_settlement_invariant_exhaustive_small_integers(self):
        for cap, spent, outstanding, released, profit in product(range(8), repeat=5):
            actual = next_spent(cap, spent, outstanding, released, profit)
            if spent + outstanding <= cap and 0 <= profit <= released <= outstanding:
                self.assertEqual(actual, spent + profit)
                self.assertLessEqual(actual + outstanding - released, cap)
            else:
                self.assertIsNone(actual)

    def test_repeated_wins_and_losses_across_wallets(self):
        cap, spent = 24, 0
        for owner in range(12):
            self.assertGreaterEqual(available_reserve(100, cap, spent, 0), 4)
            # A loss on a parallel position does not offset a winning payout.
            self.assertEqual(next_spent(cap, spent, 4, 4, 0), spent)
            spent = next_spent(cap, spent, 4, 4, 1 if owner < 10 else 3)
        self.assertEqual(spent, 16)
        self.assertEqual(available_reserve(10000, cap, spent, 0), 8)
        self.assertEqual(next_spent(cap, spent, 8, 8, 8), cap)
        self.assertEqual(available_reserve(10000, cap, cap, 0), 0)
