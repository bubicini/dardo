use super::{MathError, MathResult};

#[derive(Clone, Copy)]
pub enum Rounding {
    Down,
    Up,
}

pub fn mul_div(a: u128, b: u128, divisor: u128, rounding: Rounding) -> MathResult<u128> {
    if divisor == 0 {
        return Err(MathError::InvalidInput);
    }
    let product = a.checked_mul(b).ok_or(MathError::Overflow)?;
    let quotient = product / divisor;
    match rounding {
        Rounding::Up if product % divisor != 0 => {
            quotient.checked_add(1).ok_or(MathError::Overflow)
        }
        _ => Ok(quotient),
    }
}

pub(super) fn money(value: u128) -> MathResult<u64> {
    value.try_into().map_err(|_| MathError::Overflow)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn checks_product_and_rounds_from_remainder() {
        assert_eq!(mul_div(u128::MAX, 1, 2, Rounding::Up), Ok(1 << 127));
        assert_eq!(mul_div(7, 3, 2, Rounding::Down), Ok(10));
        assert_eq!(mul_div(6, 3, 2, Rounding::Up), Ok(9));
        assert_eq!(
            mul_div(u128::MAX, 2, 3, Rounding::Down),
            Err(MathError::Overflow)
        );
        assert_eq!(mul_div(1, 1, 0, Rounding::Up), Err(MathError::InvalidInput));
    }
}
