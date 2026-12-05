use crate::{math::{pnl::{Side,MAX_NOTIONAL}, BPS}, state::custody::ProfitLimits};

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

pub fn valid_profit_limits(l: &ProfitLimits) -> bool {
    l.max_position_reserve > 0 && l.max_position_reserve <= l.max_total_reserved
        && l.max_position_notional > 0 && l.max_position_notional <= MAX_NOTIONAL
        && l.max_position_notional <= l.max_gross_oi
        && l.max_skew > 0 && l.max_skew <= l.max_gross_oi
        && l.min_depth > 0 && l.min_age >= 3600 && l.max_volatility_bps <= 500
        && (1..=100).contains(&l.max_leverage) && (1..=6000).contains(&l.utilization_bps)
}

/// Candidate absolute-reserve markets: nominal is governed by explicit OI
/// budgets, not by depth/4. Depth remains a live minimum, and the existing
/// age, volatility, utilization and authenticated source ceilings apply.
/// The approved budget is a governance input, not a proof of attack cost.
pub fn adaptive_allowed(m: MarketRisk, side: Side, n: u64, r: u64, leverage: u8, l: &ProfitLimits) -> bool {
    adaptive_allowed_inner(m,side,n,r,leverage,l,true)
}
fn adaptive_allowed_inner(m: MarketRisk, side: Side, n: u64, r: u64, leverage: u8, l: &ProfitLimits, enforce_v1_volatility:bool) -> bool {
    if !valid_profit_limits(l) || !m.healthy || m.capital == 0 || n == 0 || r == 0
        || n > l.max_position_notional || r > l.max_position_reserve
        || m.depth < l.min_depth || m.age < l.min_age || (enforce_v1_volatility && m.volatility_bps > l.max_volatility_bps)
        || leverage == 0 || leverage > l.max_leverage.min(m.global_cap).min(m.market_cap).min(m.source_cap) {
        return false;
    }
    let Some((_, _, age, vol, utilization)) = TIERS.iter().copied().find(|t| leverage <= t.0) else { return false; };
    let Some(reserved) = m.reserved.checked_add(r) else { return false; };
    if m.age < age || (enforce_v1_volatility && m.volatility_bps > vol) || reserved > m.capital || reserved > l.max_total_reserved
        || u128::from(reserved)*BPS > u128::from(m.capital)*u128::from(utilization.min(l.utilization_bps)) {
        return false;
    }
    let long = u128::from(m.long_oi) + if side == Side::Long {u128::from(n)} else {0};
    let short = u128::from(m.short_oi) + if side == Side::Short {u128::from(n)} else {0};
    long + short <= u128::from(l.max_gross_oi) && long.abs_diff(short) <= u128::from(l.max_skew)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn adaptive_budget_is_independent_of_fixed_depth_notional_but_preserves_source_and_solvency() {
        let s=LAMPORTS_PER_SOL;
        let l=ProfitLimits{max_position_reserve:200*s,max_total_reserved:300*s,max_position_notional:100*s,
            max_gross_oi:200*s,max_skew:100*s,min_depth:s/4,min_age:3600,max_volatility_bps:25,
            max_leverage:100,utilization_bps:6000};
        let m=MarketRisk{capital:1000*s,reserved:0,long_oi:0,short_oi:0,depth:s/2,age:2_592_000,
            volatility_bps:25,global_cap:100,market_cap:100,source_cap:100,healthy:true};
        assert_eq!(leverage_limit(m,Side::Long,100*s,200*s),0);
        assert!(adaptive_allowed(m,Side::Long,100*s,200*s,100,&l));
        assert!(!adaptive_allowed(MarketRisk{source_cap:10,..m},Side::Long,100*s,200*s,100,&l));
        assert!(!adaptive_allowed(MarketRisk{depth:s/4-1,..m},Side::Long,100*s,200*s,100,&l));
        assert!(!adaptive_allowed(MarketRisk{capital:300*s,..m},Side::Long,100*s,200*s,100,&l));
        assert!(!adaptive_allowed(MarketRisk{reserved:101*s,..m},Side::Long,100*s,200*s,100,&l));
        assert!(!adaptive_allowed(MarketRisk{long_oi:s,..m},Side::Long,100*s,200*s,100,&l));
        assert!(adaptive_allowed(MarketRisk{long_oi:s,..m},Side::Short,100*s,100*s,100,&l));
        assert!(!adaptive_allowed(MarketRisk{volatility_bps:26,..m},Side::Long,100*s,200*s,100,&l));
        assert!(!adaptive_allowed(MarketRisk{age:2_591_999,..m},Side::Long,100*s,200*s,100,&l));
    }

    // The existing explicit policy ABI can admit thin markets without the legacy
    // fixed depth tiers. These are illustrative candidate limits, not deployment.
    #[test]
    fn bounded_small_market_policy_accepts_small_orders_but_not_excess_risk() {
        let l=ProfitLimits{max_position_reserve:10_000_000,max_total_reserved:20_000_000,
            max_position_notional:20_000_000,max_gross_oi:80_000_000,max_skew:40_000_000,
            min_depth:400_000_000,min_age:3600,max_volatility_bps:500,max_leverage:2,utilization_bps:3000};
        let m=MarketRisk{capital:200_000_000,reserved:0,long_oi:0,short_oi:0,depth:800_000_000,
            age:21600,volatility_bps:400,global_cap:100,market_cap:2,source_cap:10,healthy:true};
        for side in [Side::Long,Side::Short] {
            assert_eq!(leverage_limit(m,side,20_000_000,10_000_000),0);
            assert!(adaptive_allowed(m,side,20_000_000,10_000_000,2,&l));
            assert!(!adaptive_allowed(m,side,30_000_000,10_000_000,3,&l));
            assert!(!adaptive_allowed(MarketRisk{depth:l.min_depth-1,..m},side,20_000_000,10_000_000,2,&l));
            assert!(!adaptive_allowed(MarketRisk{reserved:11_000_000,..m},side,20_000_000,10_000_000,2,&l));
        }
    }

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

// Paired positions are backed by the opposing escrow, not Master Vault
// reservations. Preserve both legs' source/age/volatility and gross OI
// budgets. No independent LP reserve is reduced or credited.
pub fn paired_allowed(m: MarketRisk, n:u64, maker_cap:u64, taker_cap:u64,
    maker_leverage:u8, taker_leverage:u8, l:&ProfitLimits) -> bool {
    paired_allowed_inner(m,n,maker_cap,taker_cap,maker_leverage,taker_leverage,l,true)
}
fn paired_allowed_inner(m: MarketRisk, n:u64, maker_cap:u64, taker_cap:u64,
    maker_leverage:u8, taker_leverage:u8, l:&ProfitLimits, enforce_v1_volatility:bool) -> bool {
    if !valid_profit_limits(l) || !m.healthy || n==0 || n>l.max_position_notional ||
        maker_cap==0 || taker_cap==0 || maker_cap>l.max_position_reserve || taker_cap>l.max_position_reserve ||
        m.depth<l.min_depth || m.age<l.min_age || (enforce_v1_volatility && m.volatility_bps>l.max_volatility_bps) {return false;}
    for leverage in [maker_leverage,taker_leverage] {
        if leverage==0 || leverage>l.max_leverage.min(m.global_cap).min(m.market_cap).min(m.source_cap) {return false;}
        let Some((_,_,age,vol,_))=TIERS.iter().copied().find(|t| leverage<=t.0) else {return false;};
        if m.age<age || (enforce_v1_volatility && m.volatility_bps>vol) {return false;}
    }
    let long=u128::from(m.long_oi)+u128::from(n);
    let short=u128::from(m.short_oi)+u128::from(n);
    long+short<=u128::from(l.max_gross_oi) && long.abs_diff(short)<=u128::from(l.max_skew)
}

// V2 candidate only: NOT called by the deployed admission path. Ordinary
// price volatility is not a price-integrity verdict. A separately verified
// source and a stress-calibrated exposure budget are mandatory inputs.
// No policy constants are selected here; on-chain migration and replay are
// required before this can be wired into open instructions.
#[derive(Clone, Copy)]
pub struct V2Evidence {
    pub mark_integrity: bool,
    pub stress_position_notional: u64,
    pub stress_gross_oi: u64,
}
pub fn adaptive_allowed_v2_candidate(m: MarketRisk, side: Side, n:u64, r:u64, leverage:u8, l:&ProfitLimits, e:V2Evidence) -> bool {
    if !e.mark_integrity || e.stress_position_notional==0 || e.stress_gross_oi==0 || n>e.stress_position_notional {
        return false;
    }
    let long=u128::from(m.long_oi)+if side==Side::Long{u128::from(n)}else{0};
    let short=u128::from(m.short_oi)+if side==Side::Short{u128::from(n)}else{0};
    if long+short>u128::from(e.stress_gross_oi){return false;}
    // Preserve all existing capital, reserve, leverage/source, depth, age,
    // utilization and skew checks, except V1's ordinary-volatility veto.
    adaptive_allowed_inner(m,side,n,r,leverage,l,false)
}
// Paired collateral is independent from the LP reserve, but two fills
// consume twice the notional in the aggregate stress/OI budget.
// Research candidate: not wired to deployed instructions.
pub fn paired_allowed_v2_candidate(m: MarketRisk,n:u64,maker_cap:u64,taker_cap:u64,
    maker_leverage:u8,taker_leverage:u8,l:&ProfitLimits,e:V2Evidence)->bool{
    if !e.mark_integrity || e.stress_position_notional==0 || e.stress_gross_oi==0 || n>e.stress_position_notional {
        return false;
    }
    let gross=u128::from(m.long_oi)+u128::from(m.short_oi)+2*u128::from(n);
    if gross>u128::from(e.stress_gross_oi){return false;}
    paired_allowed_inner(m,n,maker_cap,taker_cap,maker_leverage,taker_leverage,l,false)
}

#[cfg(test)]
mod v2_candidate_tests {
    use super::*;
    #[test]
    fn ordinary_variation_uses_verified_exposure_not_blanket_volatility_veto() {
        let s=LAMPORTS_PER_SOL;
        let l=ProfitLimits{max_position_reserve:200*s,max_total_reserved:300*s,max_position_notional:100*s,
            max_gross_oi:200*s,max_skew:100*s,min_depth:s/4,min_age:3600,max_volatility_bps:25,
            max_leverage:100,utilization_bps:6000};
        let m=MarketRisk{capital:1000*s,reserved:0,long_oi:0,short_oi:0,depth:66*s,age:2_592_000,
            volatility_bps:47,global_cap:100,market_cap:100,source_cap:100,healthy:true};
        let e=V2Evidence{mark_integrity:true,stress_position_notional:s,stress_gross_oi:2*s};
        for side in [Side::Long,Side::Short]{
            assert!(!adaptive_allowed(m,side,s,s,1,&l));
            for vol in [25,32,47,75,100,300,500]{
                assert!(adaptive_allowed_v2_candidate(MarketRisk{volatility_bps:vol,..m},side,s,s,100,&l,e));
            }
            assert!(!adaptive_allowed_v2_candidate(m,side,s+1,s,100,&l,e));
            assert!(!adaptive_allowed_v2_candidate(m,side,s,s,100,&l,V2Evidence{mark_integrity:false,..e}));
            assert!(!adaptive_allowed_v2_candidate(MarketRisk{source_cap:10,..m},side,s,s,100,&l,e));
            assert!(!adaptive_allowed_v2_candidate(MarketRisk{healthy:false,..m},side,s,s,1,&l,e));
            assert!(!adaptive_allowed_v2_candidate(MarketRisk{long_oi:2*s,..m},side,s,s,1,&l,e));
            assert!(!adaptive_allowed_v2_candidate(MarketRisk{reserved:300*s,..m},side,s,s,1,&l,e));
        }
    }
}

#[cfg(test)]
mod v2_pair_tests {
    use super::*;
    #[test]
    fn paired_v2_preserves_both_legs_and_double_gross_budget() {
        let s=LAMPORTS_PER_SOL;
        let l=ProfitLimits{max_position_reserve:s,max_total_reserved:3*s,max_position_notional:s,
            max_gross_oi:4*s,max_skew:2*s,min_depth:10*s,min_age:3600,max_volatility_bps:25,
            max_leverage:100,utilization_bps:4000};
        let m=MarketRisk{capital:10*s,reserved:0,long_oi:0,short_oi:0,depth:66*s,age:2_592_000,
            volatility_bps:47,global_cap:100,market_cap:100,source_cap:100,healthy:true};
        let e=V2Evidence{mark_integrity:true,stress_position_notional:s,stress_gross_oi:2*s};
        assert!(!paired_allowed(m,s,s,s,100,100,&l));
        assert!(paired_allowed_v2_candidate(m,s,s,s,100,100,&l,e));
        assert!(!paired_allowed_v2_candidate(m,s,s,s,100,100,&l,V2Evidence{stress_gross_oi:2*s-1,..e}));
        assert!(!paired_allowed_v2_candidate(MarketRisk{source_cap:10,..m},s,s,s,100,10,&l,e));
        assert!(!paired_allowed_v2_candidate(m,s,s+1,s,10,10,&l,e));
        assert!(!paired_allowed_v2_candidate(m,s,s,s,10,10,&l,V2Evidence{mark_integrity:false,..e}));
        assert!(!paired_allowed_v2_candidate(MarketRisk{healthy:false,..m},s,s,s,1,1,&l,e));
        assert!(!paired_allowed_v2_candidate(MarketRisk{long_oi:1,..m},s,s,s,1,1,&l,e));
    }
}

/// Structural checks only; a nonzero evidence digest is NOT proof of source
/// integrity. Activation requires separately reviewed evidence and new code.
pub fn valid_v2_stage(l:&ProfitLimits,n:u64,g:u64,digest:[u8;32],slot:u64,expires:u64)->bool{
    valid_profit_limits(l) && n>0 && n<=l.max_position_notional && n<=g &&
    g<=l.max_gross_oi && digest!=[0;32] &&
    expires.checked_sub(slot).is_some_and(|x|(1..=1_000_000).contains(&x))
}
#[cfg(test)]
mod v2_stage_tests{
    use super::*;
    #[test]
    fn v2_stage_rejects_missing_evidence_and_unbounded_budgets(){
        let l=ProfitLimits{max_position_reserve:1_000_000_000,max_total_reserved:2_000_000_000,
            max_position_notional:1_000_000_000,max_gross_oi:2_000_000_000,max_skew:1_000_000_000,
            min_depth:10_000_000_000,min_age:2_592_000,max_volatility_bps:25,max_leverage:100,utilization_bps:4000};
        let h=[1;32];let n=1_000_000_000;let g=2*n;
        assert!(valid_v2_stage(&l,n,g,h,100,200));
        for (a,b,c,d) in [(0,g,h,200),(n,0,h,200),(n+1,g,h,200),(n,g+1,h,200),(n,n-1,h,200),(n,g,[0;32],200),(n,g,h,100),(n,g,h,99),(n,g,h,1_000_101)] {
            assert!(!valid_v2_stage(&l,a,b,c,100,d));
        }
    }
}
