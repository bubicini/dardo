//! H2 custody foundation, explicitly disabled without the candidate feature.
//! Trading is isolated in hybrid_trade; no external LP share or treasury sweep route.
use anchor_lang::{prelude::*, system_program};
use crate::state::{
    hybrid::*, GlobalConfig, Market, CONFIG_SEED, MARKET_SEED, MARKET_VERSION, SOL_QUOTE,
};

pub(super) fn enabled() -> Result<()> {
    require!(cfg!(feature = "hybrid-devnet-candidate"), HybridError::CandidateDisabled);
    Ok(())
}

pub(super) fn verify_master(master: &Account<HybridMasterVault>) -> Result<()> {
    require!(master.version == HYBRID_VERSION && master.reserved <= master.capital, HybridError::InvalidMaster);
    let rent = Rent::get()?.minimum_balance(master.to_account_info().data_len());
    let spendable = master.get_lamports().checked_sub(rent).ok_or(HybridError::Insolvent)?;
    require!(spendable >= master.capital, HybridError::Insolvent);
    Ok(())
}

fn transfer_in<'info>(admin: &Signer<'info>, master: &Account<'info, HybridMasterVault>,
    system: &Program<'info, System>, amount: u64) -> Result<()> {
    system_program::transfer(CpiContext::new(system.to_account_info(), system_program::Transfer {
        from: admin.to_account_info(), to: master.to_account_info(),
    }), amount)
}

pub fn initialize_hybrid_master(ctx: Context<InitializeHybridMaster>, initial_capital: u64, protected_floor: u64) -> Result<()> {
    enabled()?;
    require!(protected_floor > 0 && initial_capital >= protected_floor, HybridError::InvalidAmount);
    let a = ctx.accounts;
    let master_key = a.master.key();
    a.master.set_inner(HybridMasterVault {
        config: a.config.key(), capital: initial_capital, reserved: 0,
        protected_floor, version: HYBRID_VERSION, bump: ctx.bumps.master,
    });
    a.treasury.set_inner(HybridTreasury{master: master_key, accrued: 0, bump: ctx.bumps.treasury});
    a.margin_vault.set_inner(HybridMarginVault{master: master_key, locked: 0, bump: ctx.bumps.margin_vault});
    transfer_in(&a.admin, &a.master, &a.system_program, initial_capital)?;
    verify_master(&a.master)
}

pub fn fund_hybrid_master(ctx: Context<FundHybridMaster>, amount: u64) -> Result<()> {
    enabled()?;
    let a = ctx.accounts;
    require!(amount > 0, HybridError::InvalidAmount);
    verify_master(&a.master)?;
    let capital = a.master.capital.checked_add(amount).ok_or(HybridError::Arithmetic)?;
    transfer_in(&a.admin, &a.master, &a.system_program, amount)?;
    a.master.capital = capital;
    verify_master(&a.master)
}

pub fn withdraw_hybrid_master(ctx: Context<WithdrawHybridMaster>, amount: u64) -> Result<()> {
    enabled()?;
    let a = ctx.accounts;
    verify_master(&a.master)?;
    let capital = a.master.capital_after_withdraw(amount).ok_or(HybridError::ProtectedCapacity)?;
    require_keys_neq!(a.master.key(), a.admin.key(), HybridError::InvalidMaster);
    a.master.sub_lamports(amount)?;
    a.admin.add_lamports(amount)?;
    a.master.capital = capital;
    verify_master(&a.master)
}

pub fn initialize_hybrid_bucket(ctx: Context<InitializeHybridBucket>, limits: HybridLimits) -> Result<()> {
    enabled()?;
    let a = ctx.accounts;
    verify_master(&a.master)?;
    require!(a.market.version == MARKET_VERSION, HybridError::InvalidMarket);
    let risk_capital = a.master.capital.checked_sub(a.master.protected_floor).ok_or(HybridError::ProtectedCapacity)?;
    require!(limits.valid(a.config.max_leverage, risk_capital), HybridError::InvalidLimits);
    // Ceilings are NOT allocations. Future trades must reserve globally and
    // per bucket in the same atomic instruction. No activation route here.
    a.bucket.set_inner(HybridMarketBucket {
        master: a.master.key(), market: a.market.key(), limits, reserved: 0,
        long_oi: 0, short_oi: 0, paired_notional: 0, active: false, bump: ctx.bumps.bucket,
    });
    Ok(())
}

#[derive(Accounts)]
pub struct InitializeHybridMaster<'info> {
    #[account(seeds=[CONFIG_SEED], bump=config.bump, has_one=admin, has_one=risk_authority)]
    pub config: Account<'info, GlobalConfig>,
    #[account(init, payer=admin, space=8+HybridMasterVault::INIT_SPACE, seeds=[HYBRID_MASTER, config.key().as_ref()], bump)]
    pub master: Account<'info, HybridMasterVault>,
    #[account(init, payer=admin, space=8+HybridTreasury::INIT_SPACE, seeds=[HYBRID_TREASURY, master.key().as_ref()], bump)]
    pub treasury: Account<'info, HybridTreasury>,
    #[account(init, payer=admin, space=8+HybridMarginVault::INIT_SPACE, seeds=[HYBRID_MARGIN, master.key().as_ref()], bump)]
    pub margin_vault: Account<'info, HybridMarginVault>,
    #[account(mut)]
    pub admin: Signer<'info>,
    pub risk_authority: Signer<'info>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct FundHybridMaster<'info> {
    #[account(seeds=[CONFIG_SEED], bump=config.bump, has_one=admin)]
    pub config: Account<'info, GlobalConfig>,
    #[account(mut, seeds=[HYBRID_MASTER, config.key().as_ref()], bump=master.bump, has_one=config)]
    pub master: Account<'info, HybridMasterVault>,
    #[account(mut)]
    pub admin: Signer<'info>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct WithdrawHybridMaster<'info> {
    #[account(seeds=[CONFIG_SEED], bump=config.bump, has_one=admin, has_one=risk_authority)]
    pub config: Account<'info, GlobalConfig>,
    #[account(mut, seeds=[HYBRID_MASTER, config.key().as_ref()], bump=master.bump, has_one=config)]
    pub master: Account<'info, HybridMasterVault>,
    #[account(mut)]
    pub admin: Signer<'info>,
    pub risk_authority: Signer<'info>,
}

#[derive(Accounts)]
pub struct InitializeHybridBucket<'info> {
    #[account(seeds=[CONFIG_SEED], bump=config.bump, has_one=admin, has_one=risk_authority)]
    pub config: Account<'info, GlobalConfig>,
    #[account(seeds=[HYBRID_MASTER, config.key().as_ref()], bump=master.bump, has_one=config)]
    pub master: Account<'info, HybridMasterVault>,
    #[account(seeds=[MARKET_SEED, market.base_mint.as_ref(), SOL_QUOTE.as_ref(), &market.version.to_le_bytes()], bump=market.bump, has_one=config)]
    pub market: Account<'info, Market>,
    #[account(init, payer=admin, space=8+HybridMarketBucket::INIT_SPACE, seeds=[HYBRID_BUCKET, master.key().as_ref(), market.key().as_ref()], bump)]
    pub bucket: Account<'info, HybridMarketBucket>,
    #[account(mut)]
    pub admin: Signer<'info>,
    pub risk_authority: Signer<'info>,
    pub system_program: Program<'info, System>,
}

#[error_code(offset = 6900)]
pub enum HybridError {
    #[msg("Hybrid custody candidate is disabled")] CandidateDisabled,
    #[msg("Invalid master vault")] InvalidMaster,
    #[msg("Master vault lamports do not back booked capital")] Insolvent,
    #[msg("Invalid funding or protected floor")] InvalidAmount,
    #[msg("Checked arithmetic failed")] Arithmetic,
    #[msg("Withdrawal would consume protected or reserved capital")] ProtectedCapacity,
    #[msg("Market identity does not match")] InvalidMarket,
    #[msg("Invalid market risk ceilings")] InvalidLimits,
    #[msg("Invalid or unfunded paired order terms")] InvalidPair,
}
