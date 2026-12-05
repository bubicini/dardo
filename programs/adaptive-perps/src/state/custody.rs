use anchor_lang::prelude::*;

use crate::math::pnl::{Side, Terms};

pub const BOOK: &[u8] = b"market-book";
// A terminal routing marker, never a valid legacy Position cap. Existing
// serialized book size is unchanged. Only a paused, flat book may be retired.
pub const HYBRID_EXCLUSIVE_CAP: u8 = u8::MAX;
pub const PROFIT_POLICY: &[u8] = b"profit-policy";

// Separate account: no reallocation or migration of existing books/positions.
#[account]
#[derive(InitSpace)]
pub struct ProfitPolicy {
    pub market: Pubkey,
    pub limits: ProfitLimits,
}

// Explicit governance-approved market budgets, NOT inferred from gross TVL.
// A separate account preserves the existing book and position layouts.
#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, InitSpace, PartialEq, Eq)]
pub struct ProfitLimits {
    pub max_position_reserve: u64,
    pub max_total_reserved: u64,
    pub max_position_notional: u64,
    pub max_gross_oi: u64,
    pub max_skew: u64,
    pub min_depth: u64,
    pub min_age: u64,
    pub max_volatility_bps: u16,
    pub max_leverage: u8,
    pub utilization_bps: u16,
}
pub const LP_VAULT: &[u8] = b"lp-vault";
pub const MARGIN_VAULT: &[u8] = b"margin-vault";
pub const FEE_VAULT: &[u8] = b"fee-vault";
pub const USER_MARGIN: &[u8] = b"user-margin";
pub const LP_POSITION: &[u8] = b"lp-position";
pub const POSITION: &[u8] = b"position";
pub const FIXTURE_FEED: &[u8] = b"fixture-feed";

#[account]
#[derive(InitSpace)]
pub struct MarketBook {
    pub market: Pubkey,
    pub config: Pubkey,
    pub lp_capital: u64,
    pub reserved: u64,
    pub total_shares: u64,
    pub total_free: u64,
    pub total_locked: u64,
    pub long_oi: u64,
    pub short_oi: u64,
    pub protocol_fees: u64,
    pub active: bool,
    pub max_leverage: u8,
    pub terms: TradeTerms,
}

#[account]
#[derive(InitSpace)]
pub struct NativeVault {
    pub market: Pubkey,
}

#[account]
#[derive(InitSpace)]
pub struct UserMargin {
    pub market: Pubkey,
    pub owner: Pubkey,
    pub free: u64,
    pub locked: u64,
    pub next_nonce: u64,
}

#[account]
#[derive(InitSpace)]
pub struct LpPosition {
    pub market: Pubkey,
    pub owner: Pubkey,
    pub shares: u64,
}

#[account]
#[derive(InitSpace)]
pub struct TradePosition {
    pub market: Pubkey,
    pub user_margin: Pubkey,
    pub nonce: u64,
    pub side: TradeSide,
    pub margin: u64,
    pub leverage: u8,
    pub entry: u128,
    pub notional: u64,
    pub reserve: u64,
    pub terms: TradeTerms,
}

#[account]
#[derive(InitSpace)]
pub struct FixtureFeed {
    pub market: Pubkey,
    pub authority: Pubkey,
    pub mark: u128,
    pub sequence: u64,
    pub received_at: i64,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, InitSpace)]
pub struct TradeTerms {
    pub cap: u8,
    pub open_bps: u16,
    pub close_bps: u16,
    pub ko_bps: u16,
    pub reward_cap: u64,
}

impl From<TradeTerms> for Terms {
    fn from(terms: TradeTerms) -> Self {
        Self {
            cap: terms.cap,
            open_bps: terms.open_bps,
            close_bps: terms.close_bps,
            ko_bps: terms.ko_bps,
            reward_cap: terms.reward_cap,
        }
    }
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, InitSpace)]
pub enum TradeSide {
    Long,
    Short,
}

impl From<TradeSide> for Side {
    fn from(side: TradeSide) -> Self {
        match side {
            TradeSide::Long => Self::Long,
            TradeSide::Short => Self::Short,
        }
    }
}

#[derive(AnchorSerialize, AnchorDeserialize)]
pub struct OpenIntent {
    pub nonce: u64,
    pub sequence: u64,
    pub expires_at_slot: u64,
    pub limit_price: u128,
    pub max_open_fee: u64,
}

#[derive(AnchorSerialize, AnchorDeserialize)]
pub struct CloseIntent {
    pub sequence: u64,
    pub expires_at_slot: u64,
    pub min_payout: u64,
}

#[event]
pub struct TradeOpened {
    pub market: Pubkey,
    pub owner: Pubkey,
    pub nonce: u64,
    pub side: TradeSide,
    pub entry: u128,
    pub sequence: u64,
    pub margin: u64,
    pub notional: u64,
    pub reserve: u64,
    pub fee: u64,
    pub fee_vault: Pubkey,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy)]
pub enum CloseReason {
    Voluntary,
    Knockout,
    Cap,
}

#[event]
pub struct TradeSettled {
    pub market: Pubkey,
    pub owner: Pubkey,
    pub actor: Pubkey,
    pub nonce: u64,
    pub mark: u128,
    pub sequence: u64,
    pub pnl: i128,
    pub payout: u64,
    pub fee: u64,
    pub fee_vault: Pubkey,
    pub keeper_reward: u64,
    pub reason: CloseReason,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn gate_two_account_sizes_include_anchor_discriminator() {
        assert_eq!(8 + MarketBook::INIT_SPACE, 153);
        assert_eq!(8 + NativeVault::INIT_SPACE, 40);
        assert_eq!(8 + UserMargin::INIT_SPACE, 96);
        assert_eq!(8 + LpPosition::INIT_SPACE, 80);
        assert_eq!(8 + TradePosition::INIT_SPACE, 137);
        assert_eq!(8 + FixtureFeed::INIT_SPACE, 104);
    }
}
