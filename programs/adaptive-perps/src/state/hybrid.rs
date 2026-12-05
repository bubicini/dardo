//! Additive H2 custody candidate. No legacy accounts are reused or migrated.
use anchor_lang::prelude::*;

pub const HYBRID_MASTER: &[u8] = b"hybrid-master";
pub const HYBRID_TREASURY: &[u8] = b"hybrid-treasury";
pub const HYBRID_MARGIN: &[u8] = b"hybrid-margin";
pub const HYBRID_BUCKET: &[u8] = b"hybrid-bucket";
pub const HYBRID_VERSION: u8 = 1;

#[account]
#[derive(InitSpace)]
pub struct HybridMasterVault {
    pub config: Pubkey,
    pub capital: u64,
    pub reserved: u64,
    pub protected_floor: u64,
    pub version: u8,
    pub bump: u8,
}

impl HybridMasterVault {
    /// Booked capital only. Rent and unsolicited transfers are not LP capital.
    pub fn free_capacity(&self) -> Option<u64> {
        self.capital.checked_sub(self.reserved)?.checked_sub(self.protected_floor)
    }

    pub fn capital_after_withdraw(&self, amount: u64) -> Option<u64> {
        if amount == 0 || amount > self.free_capacity()? { return None; }
        self.capital.checked_sub(amount)
    }
}

#[account]
#[derive(InitSpace)]
pub struct HybridTreasury {
    pub master: Pubkey,
    pub accrued: u64,
    pub bump: u8,
}

#[account]
#[derive(InitSpace)]
pub struct HybridMarginVault {
    pub master: Pubkey,
    pub locked: u64,
    pub bump: u8,
}

#[derive(AnchorSerialize, AnchorDeserialize, InitSpace, Clone, Copy, PartialEq, Eq)]
pub struct HybridLimits {
    pub max_position_notional: u64,
    pub max_position_reserve: u64,
    pub max_total_reserved: u64,
    pub max_gross_oi: u64,
    pub max_skew: u64,
    pub max_leverage: u8,
}

impl HybridLimits {
    pub fn valid(&self, global_cap: u8, risk_capital: u64) -> bool {
        self.max_position_notional > 0
            && self.max_position_notional <= self.max_gross_oi
            && self.max_position_reserve > 0
            && self.max_position_reserve <= self.max_total_reserved
            && self.max_total_reserved <= risk_capital
            && self.max_skew > 0
            && self.max_skew <= self.max_gross_oi
            && (1..=100).contains(&self.max_leverage)
            && self.max_leverage <= global_cap
    }
}

#[account]
#[derive(InitSpace)]
pub struct HybridMarketBucket {
    pub master: Pubkey,
    pub market: Pubkey,
    pub limits: HybridLimits,
    pub reserved: u64,
    pub long_oi: u64,
    pub short_oi: u64,
    pub paired_notional: u64,
    pub active: bool,
    pub bump: u8,
}

#[cfg(test)]
mod tests {
    use super::*;
    fn master(capital: u64, reserved: u64, protected_floor: u64) -> HybridMasterVault {
        HybridMasterVault { config: Pubkey::default(), capital, reserved, protected_floor, version: HYBRID_VERSION, bump: 0 }
    }
    #[test]
    fn hybrid_withdrawal_preserves_global_reservations_and_floor() {
        let v = master(100, 40, 10);
        assert_eq!(v.free_capacity(), Some(50));
        assert_eq!(v.capital_after_withdraw(50), Some(50));
        assert_eq!(v.capital_after_withdraw(51), None);
        assert_eq!(v.capital_after_withdraw(0), None);
        assert_eq!(master(10, 9, 2).free_capacity(), None);
        assert_eq!(master(10, 11, 0).free_capacity(), None);
        assert_eq!(master(u64::MAX, u64::MAX - 2, 1).free_capacity(), Some(1));
    }
    #[test]
    fn hybrid_market_limits_are_individual_ceilings_not_allocated_capital() {
        let l=HybridLimits{max_position_notional:1000,max_position_reserve:10,max_total_reserved:50,
            max_gross_oi:5000,max_skew:2000,max_leverage:100};
        assert!(l.valid(100,90));
        assert!(!l.valid(10,90));
        assert!(!l.valid(100,49));
        assert!(!HybridLimits{max_position_reserve:51,..l}.valid(100,90));
        assert!(!HybridLimits{max_skew:5001,..l}.valid(100,90));
    }
}

pub const HYBRID_POLICY: &[u8] = b"hybrid-policy";
pub const HYBRID_RISK_V2_STAGE: &[u8] = b"hybrid-risk-v2-stage";
pub const HYBRID_RISK_POLICY_VERSION_V2: u8 = 2;

/// Immutable stage-only record of a proposed policy. Not an admission
/// authority. Existing V1 account layouts and position terms are unchanged.
#[account]
#[derive(InitSpace)]
pub struct HybridRiskV2Stage {
    pub bucket: Pubkey,
    pub v1_policy: Pubkey,
    pub v1_limits: ProfitLimits,
    pub evidence_hash: [u8;32],
    pub stress_position_notional: u64,
    pub stress_gross_oi: u64,
    pub staged_at_slot: u64,
    pub expires_at_slot: u64,
    pub version: u8,
    pub bump: u8,
}

pub const HYBRID_TRADER: &[u8] = b"hybrid-trader";
pub const HYBRID_POSITION: &[u8] = b"hybrid-position";

use super::custody::{ProfitLimits, TradeSide, TradeTerms};

#[account]
#[derive(InitSpace)]
pub struct HybridRiskPolicy {
    pub bucket: Pubkey,
    pub limits: ProfitLimits,
    pub bump: u8,
}

#[account]
#[derive(InitSpace)]
pub struct HybridTrader {
    pub master: Pubkey,
    pub owner: Pubkey,
    pub next_nonce: u64,
    pub bump: u8,
}

#[account]
#[derive(InitSpace)]
pub struct HybridPosition {
    pub bucket: Pubkey,
    pub trader: Pubkey,
    pub owner: Pubkey,
    pub nonce: u64,
    pub side: TradeSide,
    pub margin: u64,
    pub leverage: u8,
    pub entry: u128,
    pub notional: u64,
    pub reserve: u64,
    pub terms: TradeTerms,
    pub bump: u8,
}

#[event]
pub struct HybridOpened {
    pub master: Pubkey,
    pub bucket: Pubkey,
    pub owner: Pubkey,
    pub nonce: u64,
    pub side: TradeSide,
    pub margin: u64,
    pub notional: u64,
    pub reserve: u64,
    pub entry: u128,
    pub sequence: u64,
    pub fee: u64,
}
#[event]
pub struct HybridSettled {
    pub master: Pubkey,
    pub bucket: Pubkey,
    pub owner: Pubkey,
    pub nonce: u64,
    pub mark: u128,
    pub sequence: u64,
    pub pnl: i128,
    pub fee: u64,
    pub payout: u64,
    pub reason: super::custody::CloseReason,
}

pub const HYBRID_ORDER: &[u8] = b"hybrid-order";
pub const HYBRID_PAIR: &[u8] = b"hybrid-pair";

/// Entire bilateral contract is committed by the maker. Taker signs the
/// immutable order address and its own price, fee, nonce and cap limits.
/// Both sides explicitly accept atomic co-close; H3.1 supports exact proportional partials.
#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, InitSpace)]
pub struct PairOrderTerms {
    pub nonce: u64,
    pub maker_side: TradeSide,
    pub maker_margin: u64,
    pub maker_leverage: u8,
    pub taker_margin: u64,
    pub taker_leverage: u8,
    pub maker_cap: u64,
    pub taker_cap: u64,
    pub limit_price: u128,
    pub expires_at_slot: u64,
    pub atomic_close_consent: bool,
}
#[account]
#[derive(InitSpace)]
pub struct HybridOrder {
    pub bucket: Pubkey,
    pub trader: Pubkey,
    pub maker: Pubkey,
    pub terms: PairOrderTerms,
    pub notional: u64,
    pub fee: u64,
    pub bump: u8,
}
#[account]
#[derive(InitSpace)]
pub struct HybridPair {
    pub bucket: Pubkey,
    pub order: Pubkey,
    pub maker: Pubkey,
    pub taker: Pubkey,
    pub terms: PairOrderTerms,
    pub taker_nonce: u64,
    pub entry: u128,
    pub notional: u64,
    pub fee: u64,
    pub bump: u8,
}
#[event]
pub struct HybridPairOpened {
    pub bucket: Pubkey,
    pub pair: Pubkey,
    pub maker: Pubkey,
    pub taker: Pubkey,
    pub notional: u64,
    pub entry: u128,
    pub maker_cap: u64,
    pub taker_cap: u64,
}
#[event]
pub struct HybridPairSettled {
    pub bucket: Pubkey,
    pub pair: Pubkey,
    pub maker: Pubkey,
    pub taker: Pubkey,
    pub mark: u128,
    pub maker_pnl: i128,
    pub maker_payout: u64,
    pub taker_payout: u64,
    pub fee: u64,
}
