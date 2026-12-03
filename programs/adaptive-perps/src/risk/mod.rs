pub mod pilot;

use crate::math::{pnl::Side, BPS};

const LAMPORTS_PER_SOL: u64 = 1_000_000_000;
const TIERS: [(u8, u64, u64, u16, u16); 5] = [
    (5, 10, 3_600, 500, 3_000),
    (10, 50, 21_600, 300, 4_000),
    (25, 250, 86_400, 150, 5_000),
    (50, 1_000, 604_800, 75, 5_500),
    (100, 5_000, 2_592_000, 25, 6_000),
];

#[derive(Clone, Copy)]
pub struct MarketRisk {
    pub capital: u64,
    pub reserved: u64,
    pub long_oi: u64,
    pub short_oi: u64,
    pub depth: u64,
    pub age: u64,
    pub volatility_bps: u16,
    pub global_cap: u8,
    pub market_cap: u8,
    pub source_cap: u8,
    pub healthy: bool,
}

pub fn leverage_limit(market: MarketRisk, side: Side, notional: u64, reserve: u64) -> u8 {
    let Some(reserved) = market.reserved.checked_add(reserve) else {
        return 0;
    };
    if !market.healthy
        || market.capital == 0
        || notional == 0
        || reserve == 0
        || reserved > market.capital
        || notional > market.depth / 4
    {
        return 0;
    }
    let long = u128::from(market.long_oi)
        + if side == Side::Long {
            u128::from(notional)
        } else {
            0
        };
    let short = u128::from(market.short_oi)
        + if side == Side::Short {
            u128::from(notional)
        } else {
            0
        };
    if long > u128::from(u64::MAX)
        || short > u128::from(u64::MAX)
        || long + short > u128::from(market.depth).min(u128::from(market.capital) * 2)
        || long.abs_diff(short) > u128::from(market.depth / 2)
    {
        return 0;
    }

    let cap = market
        .global_cap
        .min(market.market_cap)
        .min(market.source_cap);
    TIERS
        .iter()
        .rev()
        .find_map(|&(leverage, depth, age, vol, utilization)| {
            (leverage <= cap
                && market.depth >= depth * LAMPORTS_PER_SOL
                && market.age >= age
                && market.volatility_bps <= vol
                && u128::from(reserved) * BPS
                    <= u128::from(market.capital) * u128::from(utilization))
            .then_some(leverage)
        })
        .unwrap_or(0)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn each_tier_uses_projected_limits() {
        let sol = LAMPORTS_PER_SOL;
        for (leverage, depth, age, volatility_bps, utilization) in TIERS {
            let market = MarketRisk {
                capital: 1_000 * sol,
                reserved: u64::from(utilization) * sol / 10 - sol,
                long_oi: 0,
                short_oi: 0,
                depth: depth * sol,
                age,
                volatility_bps,
                global_cap: 100,
                market_cap: 100,
                source_cap: 100,
                healthy: true,
            };
            assert_eq!(leverage_limit(market, Side::Long, sol, sol), leverage);
            assert!(leverage_limit(market, Side::Long, sol, sol + 1) < leverage);
            assert!(
                leverage_limit(
                    MarketRisk {
                        depth: market.depth - 1,
                        ..market
                    },
                    Side::Long,
                    sol,
                    sol
                ) < leverage
            );
            assert!(
                leverage_limit(
                    MarketRisk {
                        age: age - 1,
                        ..market
                    },
                    Side::Short,
                    sol,
                    sol
                ) < leverage
            );
            assert!(
                leverage_limit(
                    MarketRisk {
                        volatility_bps: volatility_bps + 1,
                        ..market
                    },
                    Side::Short,
                    sol,
                    sol
                ) < leverage
            );
            assert_eq!(
                leverage_limit(
                    MarketRisk {
                        healthy: false,
                        ..market
                    },
                    Side::Long,
                    sol,
                    sol
                ),
                0
            );
        }
    }

    #[test]
    fn single_source_and_directional_exposure_fail_closed() {
        let sol = LAMPORTS_PER_SOL;
        let market = MarketRisk {
            capital: 1_000 * sol,
            reserved: 0,
            long_oi: 0,
            short_oi: 0,
            depth: 5_000 * sol,
            age: 2_592_000,
            volatility_bps: 25,
            global_cap: 100,
            market_cap: 100,
            source_cap: 10,
            healthy: true,
        };
        assert_eq!(leverage_limit(market, Side::Long, sol, sol), 10);
        assert_eq!(leverage_limit(market, Side::Long, sol, 401 * sol), 0);
        assert_eq!(
            leverage_limit(
                MarketRisk {
                    long_oi: 2_000 * sol,
                    ..market
                },
                Side::Long,
                sol,
                sol
            ),
            0
        );

        let thin = MarketRisk {
            depth: 50 * sol,
            long_oi: 25 * sol,
            ..market
        };
        assert_eq!(leverage_limit(thin, Side::Long, sol, sol), 0);
        assert_eq!(leverage_limit(thin, Side::Short, sol, sol), 10);
    }
}
