use super::{
    fixed_point::{money, mul_div, Rounding},
    valid_price, MathError, MathResult, BPS,
};

pub const MIN_MARGIN: u64 = 10_000;
pub const MAX_NOTIONAL: u64 = 1_000_000_000_000_000;

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum Side {
    Long,
    Short,
}

#[derive(Clone, Copy)]
pub struct Terms {
    pub cap: u8,
    pub open_bps: u16,
    pub close_bps: u16,
    pub ko_bps: u16,
    pub reward_cap: u64,
}

#[derive(Clone, Copy)]
pub struct Position {
    margin: u64,
    notional: u64,
    reserve: u64,
    entry: u128,
    side: Side,
    close_fee: u64,
    ko_budget: u64,
    reward_cap: u64,
    pub open_fee: u64,
}

#[derive(Debug, Eq, PartialEq)]
pub enum Reason {
    Knockout,
    Cap,
    Voluntary,
}

#[derive(Debug, Eq, PartialEq)]
pub struct Settlement {
    pub pnl: i128,
    pub gross: u64,
    pub close_fee: u64,
    pub reward: u64,
    pub payout: u64,
    pub reason: Reason,
}

impl Position {
    pub fn new(
        margin: u64,
        leverage: u8,
        entry: u128,
        side: Side,
        terms: Terms,
    ) -> MathResult<Self> {
        if !(1..=4).contains(&terms.cap) {
            return Err(MathError::InvalidInput);
        }
        let reserve = margin.checked_mul(u64::from(terms.cap)).ok_or(MathError::Overflow)?;
        Self::with_reserve(margin, leverage, entry, side, terms, reserve)
    }

    // cap=0 marks the explicit, immutable SOL reserve model. It is never
    // interpreted as an unlimited promise or accepted by the legacy open.
    pub fn new_reserved(
        margin: u64, leverage: u8, entry: u128, side: Side,
        terms: Terms, reserve: u64,
    ) -> MathResult<Self> {
        if terms.cap != 0 || reserve == 0 {
            return Err(MathError::InvalidInput);
        }
        Self::with_reserve(margin, leverage, entry, side, terms, reserve)
    }

    pub fn restore(
        margin: u64, leverage: u8, entry: u128, side: Side,
        terms: Terms, reserve: u64,
    ) -> MathResult<Self> {
        let p = if terms.cap == 0 {
            Self::new_reserved(margin, leverage, entry, side, terms, reserve)?
        } else {
            Self::new(margin, leverage, entry, side, terms)?
        };
        if p.reserve != reserve { return Err(MathError::InvalidInput); }
        Ok(p)
    }

    fn with_reserve(
        margin: u64, leverage: u8, entry: u128, side: Side,
        terms: Terms, reserve: u64,
    ) -> MathResult<Self> {
        if margin < MIN_MARGIN
            || !(1..=100).contains(&leverage)
            || !valid_price(entry)
            || u128::from(terms.open_bps) > BPS
            || u128::from(terms.close_bps) > BPS
            || !(1..BPS).contains(&u128::from(terms.ko_bps))
        {
            return Err(MathError::InvalidInput);
        }
        let notional = margin
            .checked_mul(u64::from(leverage))
            .ok_or(MathError::Overflow)?;
        if notional > MAX_NOTIONAL {
            return Err(MathError::InvalidInput);
        }
        if terms.cap == 0 && side == Side::Short && reserve > notional {
            return Err(MathError::InvalidInput);
        }
        margin.checked_add(reserve).ok_or(MathError::Overflow)?;
        let open_fee = fee(notional, terms.open_bps)?;
        let close_fee = fee(notional, terms.close_bps)?;
        let ko_budget = money(mul_div(
            u128::from(margin),
            terms.ko_bps.into(),
            BPS,
            Rounding::Down,
        )?)?;
        if close_fee >= ko_budget {
            return Err(MathError::UnviablePosition);
        }
        Ok(Self {
            margin,
            notional,
            reserve,
            entry,
            side,
            open_fee,
            close_fee,
            ko_budget,
            reward_cap: terms.reward_cap,
        })
    }

    pub fn reserve(&self) -> u64 {
        self.reserve
    }

    pub fn notional(&self) -> u64 {
        self.notional
    }

    pub fn settle(&self, mark: u128, permissionless: bool) -> MathResult<Settlement> {
        if !valid_price(mark) {
            return Err(MathError::InvalidInput);
        }
        let loss = match self.side {
            Side::Long => mark < self.entry,
            Side::Short => mark > self.entry,
        };
        let rounding = if loss { Rounding::Up } else { Rounding::Down };
        let raw = mul_div(
            self.notional.into(),
            mark.abs_diff(self.entry),
            self.entry,
            rounding,
        )?;
        let magnitude = money(raw.min(if loss { self.margin } else { self.reserve }.into()))?;
        let (pnl, gross, loss_amount) = if loss {
            (-i128::from(magnitude), self.margin - magnitude, magnitude)
        } else {
            (i128::from(magnitude), self.margin + magnitude, 0)
        };
        let close_fee = self.close_fee.min(gross);
        let reason = if loss_amount + close_fee >= self.ko_budget {
            Reason::Knockout
        } else if !loss && magnitude == self.reserve {
            Reason::Cap
        } else {
            Reason::Voluntary
        };
        let remainder = gross - close_fee;
        let reward = if permissionless && reason == Reason::Knockout {
            (remainder / 10).min(self.reward_cap)
        } else {
            0
        };
        Ok(Settlement {
            pnl,
            gross,
            close_fee,
            reward,
            payout: remainder - reward,
            reason,
        })
    }
}

fn fee(notional: u64, bps: u16) -> MathResult<u64> {
    money(mul_div(notional.into(), bps.into(), BPS, Rounding::Up)?)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn explicit_profit_reserve_preserves_legacy_and_handles_gaps() {
        let mut terms = Terms { cap: 4, open_bps: 6, close_bps: 6, ko_bps: 8500, reward_cap: 10_000_000 };
        let sol = 1_000_000_000u64;
        let entry = 1_000_000_000u128;
        let legacy = Position::new(sol, 100, entry, Side::Long, terms).unwrap();
        assert_eq!(legacy.settle(entry * 2, false).unwrap().pnl, i128::from(4 * sol));
        assert!(Position::restore(sol, 100, entry, Side::Long, terms, 5 * sol).is_err());
        terms.cap = 0;
        assert!(Position::new(sol, 100, entry, Side::Long, terms).is_err());
        let p = Position::new_reserved(sol, 100, entry, Side::Long, terms, 200 * sol).unwrap();
        assert_eq!(p.settle(entry * 2, false).unwrap().pnl, i128::from(100 * sol));
        assert_eq!(p.settle(entry * 10, true).unwrap().pnl, i128::from(200 * sol));
        assert_eq!(p.settle(entry * 10, true).unwrap().reason, Reason::Cap);
        assert_eq!(p.settle(entry / 2, true).unwrap().pnl, -i128::from(sol));
        assert!(Position::new_reserved(sol, 100, entry, Side::Short, terms, 101 * sol).is_err());
        assert!(Position::new_reserved(sol, 100, entry, Side::Long, terms, u64::MAX).is_err());
        assert!(Position::new_reserved(sol, 100, entry, Side::Long, terms, 0).is_err());
        let restored = Position::restore(sol, 100, entry, Side::Long, terms, 200 * sol).unwrap();
        assert_eq!(restored.settle(entry * 2, false), p.settle(entry * 2, false));
    }

    #[test]
    fn settlements_conserve_lamports_and_release_fully_funded_reserves() {
        let mut seed = 20261202_u64;
        let terms = Terms {
            cap: 4,
            open_bps: 6,
            close_bps: 6,
            ko_bps: 8500,
            reward_cap: 10_000_000,
        };
        let entry = 1_000_000_000_u128;
        for index in 0..1_000 {
            seed = seed.wrapping_mul(6364136223846793005).wrapping_add(1);
            let margin = MIN_MARGIN + seed % 1_000_000_000;
            let side = if index % 2 == 0 {
                Side::Long
            } else {
                Side::Short
            };
            let position =
                Position::new(margin, [1, 10, 25, 50, 100][index % 5], entry, side, terms).unwrap();
            let mark = 1 + u128::from(seed >> 16) % (entry * 2);
            let quote = position.settle(mark, true).unwrap();
            let lp_before = i128::from(position.reserve()) * 2;
            let lp_after = lp_before - quote.pnl;
            assert!(lp_after >= lp_before - i128::from(position.reserve()));
            assert!(quote.pnl >= -i128::from(margin));
            assert_eq!(
                lp_before + i128::from(margin),
                lp_after
                    + i128::from(quote.payout)
                    + i128::from(quote.close_fee)
                    + i128::from(quote.reward),
            );
        }
    }
}
