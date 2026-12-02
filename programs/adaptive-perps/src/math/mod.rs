pub mod fixed_point;
pub mod pnl;
pub mod shares;
pub mod twap;

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum MathError {
    InvalidInput,
    Overflow,
    UnviablePosition,
    LockedLiquidity,
    Slippage,
    InsufficientCoverage,
}

pub type MathResult<T> = Result<T, MathError>;

pub const BPS: u128 = 10_000;
pub const PRICE_MAX: u128 = 100_000_000_000_000_000_000_000;

pub fn valid_price(price: u128) -> bool {
    (1..=PRICE_MAX).contains(&price)
}
