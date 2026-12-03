use anchor_lang::prelude::*;

pub const CONFIG_SEED: &[u8] = b"config";
pub const MARKET_SEED: &[u8] = b"market";
// Market identity uses Solana's canonical native SOL mint address.
pub const SOL_QUOTE: Pubkey = pubkey!("So11111111111111111111111111111111111111112");
pub const MARKET_VERSION: u16 = 1;
pub const PILOT_MARKET_VERSION: u16 = 3;

#[account]
#[derive(InitSpace)]
pub struct GlobalConfig {
    pub admin: Pubkey,
    pub risk_authority: Pubkey,
    pub max_leverage: u8,
    pub bump: u8,
}

#[account]
#[derive(InitSpace)]
pub struct Market {
    pub config: Pubkey,
    pub base_mint: Pubkey,
    pub proposer: Pubkey,
    pub version: u16,
    pub bump: u8,
}

#[event]
pub struct MarketProposed {
    pub market: Pubkey,
    pub base_mint: Pubkey,
    pub proposer: Pubkey,
    pub version: u16,
}

pub mod custody;
pub mod oracle;
