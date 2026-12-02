use super::{valid_price, MathError, MathResult};

pub const RING_CAPACITY: usize = 64;
pub const MAX_WINDOW: u64 = 300;

pub fn twap(observations: &[(u64, u128)], end: u64, window: u64, max_gap: u64) -> MathResult<u128> {
    if !(1..=MAX_WINDOW).contains(&window) || max_gap == 0 || observations.len() > RING_CAPACITY {
        return Err(MathError::InvalidInput);
    }
    let start = end.checked_sub(window).ok_or(MathError::InvalidInput)?;
    let (first, last) = observations
        .first()
        .zip(observations.last())
        .ok_or(MathError::InsufficientCoverage)?;
    if first.0 > start || last.0 > end {
        return Err(MathError::InsufficientCoverage);
    }

    let mut weighted = 0_u128;
    for (index, &(timestamp, price)) in observations.iter().enumerate() {
        let next = observations.get(index + 1).map_or(end, |row| row.0);
        if !valid_price(price) || (index + 1 < observations.len() && next <= timestamp) {
            return Err(MathError::InvalidInput);
        }
        if next > timestamp.max(start) {
            if next - timestamp > max_gap {
                return Err(MathError::InsufficientCoverage);
            }
            weighted += price * u128::from(next - timestamp.max(start));
        }
    }
    Ok(weighted / u128::from(window))
}
