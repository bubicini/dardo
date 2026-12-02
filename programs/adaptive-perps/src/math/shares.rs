use super::{
    fixed_point::{money, mul_div, Rounding},
    MathError, MathResult,
};

#[derive(Clone, Copy)]
pub struct Pool {
    pub capital: u64,
    pub shares: u64,
    pub reserved: u64,
    pub open_interest: u64,
}

impl Pool {
    pub fn mint(self, deposit: u64, min_shares: u64) -> MathResult<u64> {
        self.require_flat()?;
        if deposit == 0
            || (self.capital == 0 && self.shares > 0)
            || (self.capital > 0 && self.shares == 0)
        {
            return Err(MathError::InvalidInput);
        }
        let issued = if self.shares == 0 {
            deposit
        } else {
            money(mul_div(
                deposit.into(),
                self.shares.into(),
                self.capital.into(),
                Rounding::Down,
            )?)?
        };
        if issued == 0 || issued < min_shares {
            return Err(MathError::Slippage);
        }
        self.capital
            .checked_add(deposit)
            .ok_or(MathError::Overflow)?;
        self.shares.checked_add(issued).ok_or(MathError::Overflow)?;
        Ok(issued)
    }

    pub fn redeem(self, shares: u64, min_assets: u64) -> MathResult<u64> {
        self.require_flat()?;
        if shares == 0 || shares > self.shares {
            return Err(MathError::InvalidInput);
        }
        let assets = money(mul_div(
            shares.into(),
            self.capital.into(),
            self.shares.into(),
            Rounding::Down,
        )?)?;
        if assets == 0 || assets < min_assets {
            return Err(MathError::Slippage);
        }
        Ok(assets)
    }

    fn require_flat(self) -> MathResult<()> {
        if self.reserved != 0 || self.open_interest != 0 {
            return Err(MathError::LockedLiquidity);
        }
        Ok(())
    }
}
