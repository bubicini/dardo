use anchor_lang::prelude::*;

use crate::{
    program::AdaptivePerps,
    state::{
        GlobalConfig, Market, MarketProposed, CONFIG_SEED, MARKET_SEED, MARKET_VERSION,
        PILOT_MARKET_VERSION, SOL_QUOTE,
    },
};

pub fn initialize_config(
    ctx: Context<InitializeConfig>,
    admin: Pubkey,
    risk_authority: Pubkey,
    max_leverage: u8,
) -> Result<()> {
    require!(
        admin != Pubkey::default()
            && risk_authority != Pubkey::default()
            && admin != risk_authority
            && admin != ctx.accounts.upgrade_authority.key()
            && risk_authority != ctx.accounts.upgrade_authority.key(),
        MarketError::InvalidAuthorities
    );
    require!(
        (1..=100).contains(&max_leverage),
        MarketError::InvalidLeverage
    );

    ctx.accounts.config.set_inner(GlobalConfig {
        admin,
        risk_authority,
        max_leverage,
        bump: ctx.bumps.config,
    });
    Ok(())
}

pub fn propose_market(ctx: Context<ProposeMarket>, base_mint: Pubkey, version: u16) -> Result<()> {
    require!(
        base_mint != Pubkey::default()
            && base_mint != SOL_QUOTE
            && (version == MARKET_VERSION
                || (cfg!(feature = "gate4d-pilot") && version == PILOT_MARKET_VERSION)),
        MarketError::InvalidMarketIdentity
    );
    let market = &mut ctx.accounts.market;
    market.set_inner(Market {
        config: ctx.accounts.config.key(),
        base_mint,
        proposer: ctx.accounts.proposer.key(),
        version,
        bump: ctx.bumps.market,
    });
    emit!(MarketProposed {
        market: market.key(),
        base_mint,
        proposer: market.proposer,
        version,
    });
    Ok(())
}

#[derive(Accounts)]
pub struct InitializeConfig<'info> {
    #[account(
        init,
        payer = upgrade_authority,
        space = 8 + GlobalConfig::INIT_SPACE,
        seeds = [CONFIG_SEED],
        bump
    )]
    pub config: Account<'info, GlobalConfig>,
    #[account(mut)]
    pub upgrade_authority: Signer<'info>,
    #[account(
        constraint = program.programdata_address()? == Some(program_data.key())
            @ MarketError::WrongProgramData
    )]
    pub program: Program<'info, AdaptivePerps>,
    #[account(
        constraint = program_data.upgrade_authority_address == Some(upgrade_authority.key())
            @ MarketError::WrongUpgradeAuthority
    )]
    pub program_data: Account<'info, ProgramData>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
#[instruction(base_mint: Pubkey, version: u16)]
pub struct ProposeMarket<'info> {
    #[account(seeds = [CONFIG_SEED], bump = config.bump)]
    pub config: Account<'info, GlobalConfig>,
    #[account(
        init,
        payer = proposer,
        space = 8 + Market::INIT_SPACE,
        seeds = [MARKET_SEED, base_mint.as_ref(), SOL_QUOTE.as_ref(), &version.to_le_bytes()],
        bump
    )]
    pub market: Account<'info, Market>,
    #[account(mut)]
    pub proposer: Signer<'info>,
    pub system_program: Program<'info, System>,
}

#[error_code(offset = 6100)]
pub enum MarketError {
    #[msg("The configured roles must be distinct, nonzero keys")]
    InvalidAuthorities,
    #[msg("The global leverage cap must be between 1 and 100")]
    InvalidLeverage,
    #[msg("Invalid base mint or unsupported market version")]
    InvalidMarketIdentity,
    #[msg("The program data account does not belong to this program")]
    WrongProgramData,
    #[msg("Only the program upgrade authority can initialize configuration")]
    WrongUpgradeAuthority,
}
