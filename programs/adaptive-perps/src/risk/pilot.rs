//! Experimental liability-based admission, in lamports and basis points.
pub const UTILIZATION_BPS: u128 = 6_000;
pub const UNCERTAINTY_MARGIN_BPS: u128 = 2_500;
pub const BPS: u128 = 10_000;

pub fn available_reserve(capital: u64, budget: u64, spent: u64, reserved: u64) -> Option<u64> {
    let concurrent = (u128::from(capital) * UTILIZATION_BPS / BPS) as u64;
    budget
        .checked_sub(spent)?
        .min(concurrent)
        .checked_sub(reserved)
}

pub fn leverage_ceiling(global: u8, market: u8, error_bps: u16) -> u8 {
    let ceiling = (UNCERTAINTY_MARGIN_BPS / u128::from(error_bps.max(1))).min(100) as u8;
    global.min(market).min(ceiling)
}

pub fn next_spent(
    cap: u64,
    spent: u64,
    outstanding: u64,
    released: u64,
    profit: u64,
) -> Option<u64> {
    let remaining = outstanding.checked_sub(released)?;
    if profit > released || spent.checked_add(outstanding)? > cap {
        return None;
    }
    let updated = spent.checked_add(profit)?;
    (updated.checked_add(remaining)? <= cap).then_some(updated)
}
