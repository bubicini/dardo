use anchor_lang::{prelude::*, system_program};

use crate::{
    math::{self, shares::Pool, MathError},
    state::{custody::*, GlobalConfig, Market, CONFIG_SEED, MARKET_VERSION},
};

pub fn initialize_market_vaults(
    ctx: Context<InitializeMarketVaults>,
    max_leverage: u8,
    oracle: Pubkey,
) -> Result<()> {
    require!(
        cfg!(feature = "gate2-fixtures") && ctx.accounts.market.version == MARKET_VERSION,
        CustodyError::FixturesDisabled
    );
    require!(
        (5..=ctx.accounts.config.max_leverage).contains(&max_leverage),
        CustodyError::RiskLimit
    );
    require!(
        oracle != Pubkey::default()
            && oracle != ctx.accounts.config.admin
            && oracle != ctx.accounts.config.risk_authority,
        CustodyError::WrongAuthority
    );

    let market = ctx.accounts.market.key();
    let book = &mut ctx.accounts.book;
    initialize_book(book, market, ctx.accounts.config.key(), max_leverage);
    ctx.accounts.lp_vault.market = market;
    ctx.accounts.margin_vault.market = market;
    ctx.accounts.fee_vault.market = market;
    ctx.accounts.feed.market = market;
    ctx.accounts.feed.authority = oracle;
    Ok(())
}

pub(super) fn initialize_book(
    book: &mut MarketBook,
    market: Pubkey,
    config: Pubkey,
    max_leverage: u8,
) {
    book.market = market;
    book.config = config;
    book.max_leverage = max_leverage;
    book.terms = TradeTerms {
        cap: 4,
        open_bps: 6,
        close_bps: 6,
        ko_bps: 8_500,
        reward_cap: 10_000_000,
    };
}

pub fn publish_fixture_price(
    ctx: Context<PublishFixturePrice>,
    sequence: u64,
    mark: u128,
) -> Result<()> {
    require!(
        cfg!(feature = "gate2-fixtures"),
        CustodyError::FixturesDisabled
    );
    let feed = &mut ctx.accounts.feed;
    require!(
        sequence == add(feed.sequence, 1)?,
        CustodyError::WrongSequence
    );
    require!(math::valid_price(mark), CustodyError::InvalidPrice);
    feed.mark = mark;
    feed.sequence = sequence;
    feed.received_at = Clock::get()?.unix_timestamp;
    Ok(())
}

pub fn activate_market(ctx: Context<ActivateMarket>) -> Result<()> {
    let mark = super::oracle::read_mark(
        &ctx.accounts.feed,
        ctx.accounts.book.market,
        &Clock::get()?,
        true,
    )?;
    require!(
        !mark.pilot || cfg!(feature = "gate4d-pilot"),
        CustodyError::RiskLimit
    );
    let book = &mut ctx.accounts.book;
    require!(
        book.lp_capital > 0 && book.total_shares > 0,
        CustodyError::RiskLimit
    );
    require_backing(&ctx.accounts.lp_vault, book.lp_capital)?;
    book.active = true;
    Ok(())
}

pub fn pause_market(ctx: Context<PauseMarket>) -> Result<()> {
    let config = &ctx.accounts.config;
    let authority = ctx.accounts.authority.key();
    require!(
        authority == config.admin || authority == config.risk_authority,
        CustodyError::WrongAuthority
    );
    ctx.accounts.book.active = false;
    Ok(())
}

pub fn initialize_user_margin(ctx: Context<InitializeUserMargin>) -> Result<()> {
    ctx.accounts.user_margin.market = ctx.accounts.book.market;
    ctx.accounts.user_margin.owner = ctx.accounts.owner.key();
    Ok(())
}

pub fn initialize_lp_position(ctx: Context<InitializeLpPosition>) -> Result<()> {
    ctx.accounts.lp_position.market = ctx.accounts.book.market;
    ctx.accounts.lp_position.owner = ctx.accounts.owner.key();
    Ok(())
}

pub fn deposit_margin(ctx: Context<ChangeMargin>, amount: u64) -> Result<()> {
    let ChangeMargin {
        book,
        user_margin,
        margin_vault,
        owner,
        system_program,
    } = ctx.accounts;
    if book.max_leverage == super::pilot::PILOT_BOOK_CAP {
        require!(cfg!(feature = "gate4d-pilot"), CustodyError::RiskLimit);
        super::pilot::load_budget(ctx.remaining_accounts.first(), book.market)?;
    }
    require!(amount > 0, CustodyError::InvalidAmount);
    require_backing(margin_vault, add(book.total_free, book.total_locked)?)?;
    user_margin.free = add(user_margin.free, amount)?;
    book.total_free = add(book.total_free, amount)?;
    deposit(owner, margin_vault, system_program, amount)?;
    require_backing(margin_vault, add(book.total_free, book.total_locked)?)
}

pub fn withdraw_margin(ctx: Context<ChangeMargin>, amount: u64) -> Result<()> {
    let ChangeMargin {
        book,
        user_margin,
        margin_vault,
        owner,
        ..
    } = ctx.accounts;
    require!(amount > 0, CustodyError::InvalidAmount);
    require_backing(margin_vault, add(book.total_free, book.total_locked)?)?;
    user_margin.free = sub(user_margin.free, amount)?;
    book.total_free = sub(book.total_free, amount)?;
    move_from_vault(margin_vault, &owner.to_account_info(), amount)?;
    require_backing(margin_vault, add(book.total_free, book.total_locked)?)
}

pub fn deposit_lp(ctx: Context<ChangeLp>, amount: u64, min_shares: u64) -> Result<()> {
    let ChangeLp {
        book,
        lp_position,
        lp_vault,
        owner,
        system_program,
    } = ctx.accounts;
    if book.max_leverage == super::pilot::PILOT_BOOK_CAP {
        require!(cfg!(feature = "gate4d-pilot"), CustodyError::RiskLimit);
        super::pilot::load_budget(ctx.remaining_accounts.first(), book.market)?;
    }
    require_backing(lp_vault, book.lp_capital)?;
    let issued = pool(book)?.mint(amount, min_shares).map_err(map_math)?;
    book.lp_capital = add(book.lp_capital, amount)?;
    book.total_shares = add(book.total_shares, issued)?;
    lp_position.shares = add(lp_position.shares, issued)?;
    deposit(owner, lp_vault, system_program, amount)?;
    require_backing(lp_vault, book.lp_capital)
}

pub fn withdraw_lp(ctx: Context<ChangeLp>, shares: u64, min_assets: u64) -> Result<()> {
    let ChangeLp {
        book,
        lp_position,
        lp_vault,
        owner,
        ..
    } = ctx.accounts;
    require_backing(lp_vault, book.lp_capital)?;
    let assets = pool(book)?.redeem(shares, min_assets).map_err(map_math)?;
    lp_position.shares = sub(lp_position.shares, shares)?;
    book.total_shares = sub(book.total_shares, shares)?;
    book.lp_capital = sub(book.lp_capital, assets)?;
    move_from_vault(lp_vault, &owner.to_account_info(), assets)?;
    require_backing(lp_vault, book.lp_capital)
}

fn pool(book: &MarketBook) -> Result<Pool> {
    Ok(Pool {
        capital: book.lp_capital,
        shares: book.total_shares,
        reserved: book.reserved,
        open_interest: add(book.long_oi, book.short_oi)?,
    })
}

pub(super) fn deposit<'info>(
    owner: &Signer<'info>,
    vault: &Account<'info, NativeVault>,
    system: &Program<'info, System>,
    amount: u64,
) -> Result<()> {
    let accounts = system_program::Transfer {
        from: owner.to_account_info(),
        to: vault.to_account_info(),
    };
    system_program::transfer(CpiContext::new(system.to_account_info(), accounts), amount)
}

fn spendable(vault: &Account<NativeVault>) -> Result<u64> {
    let rent = Rent::get()?.minimum_balance(vault.to_account_info().data_len());
    vault
        .get_lamports()
        .checked_sub(rent)
        .ok_or_else(|| error!(CustodyError::Insolvent))
}

pub(super) fn require_backing(vault: &Account<NativeVault>, liability: u64) -> Result<()> {
    require!(spendable(vault)? >= liability, CustodyError::Insolvent);
    Ok(())
}

pub(super) fn move_from_vault<'info>(
    vault: &Account<'info, NativeVault>,
    receiver: &AccountInfo<'info>,
    amount: u64,
) -> Result<()> {
    if amount == 0 {
        return Ok(());
    }
    require_keys_neq!(
        vault.key(),
        receiver.key(),
        CustodyError::InvalidDestination
    );
    require_backing(vault, amount)?;
    vault.sub_lamports(amount)?;
    receiver.add_lamports(amount)?;
    Ok(())
}

pub(super) fn current_mark(feed: &FixtureFeed, clock: &Clock) -> Result<u128> {
    require!(
        cfg!(feature = "gate2-fixtures"),
        CustodyError::FixturesDisabled
    );
    require!(
        feed.sequence > 0 && math::valid_price(feed.mark),
        CustodyError::InvalidPrice
    );
    let age = clock
        .unix_timestamp
        .checked_sub(feed.received_at)
        .ok_or(CustodyError::StalePrice)?;
    require!((0..=15).contains(&age), CustodyError::StalePrice);
    Ok(feed.mark)
}

pub(super) fn add(a: u64, b: u64) -> Result<u64> {
    a.checked_add(b)
        .ok_or_else(|| error!(CustodyError::Arithmetic))
}

pub(super) fn sub(a: u64, b: u64) -> Result<u64> {
    a.checked_sub(b)
        .ok_or_else(|| error!(CustodyError::InsufficientBalance))
}

pub(super) fn map_math(error: MathError) -> Error {
    match error {
        MathError::LockedLiquidity => error!(CustodyError::LiquidityLocked),
        MathError::Slippage => error!(CustodyError::QuoteLimit),
        MathError::Overflow => error!(CustodyError::Arithmetic),
        _ => error!(CustodyError::InvalidAmount),
    }
}

#[derive(Accounts)]
pub struct InitializeMarketVaults<'info> {
    #[account(seeds = [CONFIG_SEED], bump = config.bump, has_one = admin)]
    pub config: Account<'info, GlobalConfig>,
    #[account(has_one = config)]
    pub market: Box<Account<'info, Market>>,
    #[account(init, payer = admin, space = 8 + MarketBook::INIT_SPACE, seeds = [BOOK, market.key().as_ref()], bump)]
    pub book: Box<Account<'info, MarketBook>>,
    #[account(init, payer = admin, space = 8 + NativeVault::INIT_SPACE, seeds = [LP_VAULT, market.key().as_ref()], bump)]
    pub lp_vault: Box<Account<'info, NativeVault>>,
    #[account(init, payer = admin, space = 8 + NativeVault::INIT_SPACE, seeds = [MARGIN_VAULT, market.key().as_ref()], bump)]
    pub margin_vault: Box<Account<'info, NativeVault>>,
    #[account(init, payer = admin, space = 8 + NativeVault::INIT_SPACE, seeds = [FEE_VAULT, market.key().as_ref()], bump)]
    pub fee_vault: Box<Account<'info, NativeVault>>,
    #[account(init, payer = admin, space = 8 + FixtureFeed::INIT_SPACE, seeds = [FIXTURE_FEED, market.key().as_ref()], bump)]
    pub feed: Box<Account<'info, FixtureFeed>>,
    #[account(mut)]
    pub admin: Signer<'info>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct PublishFixturePrice<'info> {
    #[account(mut, seeds = [FIXTURE_FEED, feed.market.as_ref()], bump, has_one = authority)]
    pub feed: Account<'info, FixtureFeed>,
    pub authority: Signer<'info>,
}

#[derive(Accounts)]
pub struct ActivateMarket<'info> {
    #[account(seeds = [CONFIG_SEED], bump = config.bump, has_one = admin)]
    pub config: Account<'info, GlobalConfig>,
    #[account(mut, seeds = [BOOK, book.market.as_ref()], bump, has_one = config)]
    pub book: Account<'info, MarketBook>,
    #[account(seeds = [LP_VAULT, book.market.as_ref()], bump)]
    pub lp_vault: Account<'info, NativeVault>,
    /// CHECK: read_mark checks ownership, discriminator and canonical market PDA.
    pub feed: UncheckedAccount<'info>,
    pub admin: Signer<'info>,
}

#[derive(Accounts)]
pub struct PauseMarket<'info> {
    #[account(seeds = [CONFIG_SEED], bump = config.bump)]
    pub config: Account<'info, GlobalConfig>,
    #[account(mut, seeds = [BOOK, book.market.as_ref()], bump, has_one = config)]
    pub book: Account<'info, MarketBook>,
    pub authority: Signer<'info>,
}

#[derive(Accounts)]
pub struct InitializeUserMargin<'info> {
    #[account(seeds = [BOOK, book.market.as_ref()], bump)]
    pub book: Account<'info, MarketBook>,
    #[account(init, payer = owner, space = 8 + UserMargin::INIT_SPACE, seeds = [USER_MARGIN, book.market.as_ref(), owner.key().as_ref()], bump)]
    pub user_margin: Account<'info, UserMargin>,
    #[account(mut)]
    pub owner: Signer<'info>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct InitializeLpPosition<'info> {
    #[account(seeds = [BOOK, book.market.as_ref()], bump)]
    pub book: Account<'info, MarketBook>,
    #[account(init, payer = owner, space = 8 + LpPosition::INIT_SPACE, seeds = [LP_POSITION, book.market.as_ref(), owner.key().as_ref()], bump)]
    pub lp_position: Account<'info, LpPosition>,
    #[account(mut)]
    pub owner: Signer<'info>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct ChangeMargin<'info> {
    #[account(mut, seeds = [BOOK, book.market.as_ref()], bump)]
    pub book: Account<'info, MarketBook>,
    #[account(mut, seeds = [USER_MARGIN, book.market.as_ref(), owner.key().as_ref()], bump, has_one = owner)]
    pub user_margin: Account<'info, UserMargin>,
    #[account(mut, seeds = [MARGIN_VAULT, book.market.as_ref()], bump)]
    pub margin_vault: Account<'info, NativeVault>,
    #[account(mut)]
    pub owner: Signer<'info>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct ChangeLp<'info> {
    #[account(mut, seeds = [BOOK, book.market.as_ref()], bump)]
    pub book: Account<'info, MarketBook>,
    #[account(mut, seeds = [LP_POSITION, book.market.as_ref(), owner.key().as_ref()], bump, has_one = owner)]
    pub lp_position: Account<'info, LpPosition>,
    #[account(mut, seeds = [LP_VAULT, book.market.as_ref()], bump)]
    pub lp_vault: Account<'info, NativeVault>,
    #[account(mut)]
    pub owner: Signer<'info>,
    pub system_program: Program<'info, System>,
}

#[error_code(offset = 6200)]
pub enum CustodyError {
    #[msg("Fixture markets require the explicit gate2-fixtures build")]
    FixturesDisabled,
    #[msg("The signer is not authorized for this operation")]
    WrongAuthority,
    #[msg("Amount or trade parameters are invalid")]
    InvalidAmount,
    #[msg("Checked arithmetic failed")]
    Arithmetic,
    #[msg("Insufficient accounted balance")]
    InsufficientBalance,
    #[msg("Spendable lamports do not cover accounted liabilities")]
    Insolvent,
    #[msg("LP liquidity is locked while positions are open")]
    LiquidityLocked,
    #[msg("Price, payout, fee or liquidity amount exceeds the signed limit")]
    QuoteLimit,
    #[msg("The price sequence does not match")]
    WrongSequence,
    #[msg("The fixture price is missing or invalid")]
    InvalidPrice,
    #[msg("The fixture price is stale")]
    StalePrice,
    #[msg("The requested trade exceeds market risk limits")]
    RiskLimit,
    #[msg("The market is closed to new positions")]
    MarketPaused,
    #[msg("The signed quote has expired")]
    QuoteExpired,
    #[msg("The position nonce does not match the next unused nonce")]
    WrongNonce,
    #[msg("Permissionless settlement requires an adverse KO or favorable cap")]
    NoKnockout,
    #[msg("Source and destination must be different")]
    InvalidDestination,
}
