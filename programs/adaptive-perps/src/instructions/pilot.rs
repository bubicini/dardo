use anchor_lang::prelude::*;

use super::{
    custody::{add, deposit, initialize_book, require_backing, CustodyError},
    oracle::{
        InitializeLiveMarket, InitializeLiveMarketBumps, __client_accounts_initialize_live_market,
        __cpi_client_accounts_initialize_live_market,
    },
};
use crate::{
    risk::pilot,
    state::{custody::*, oracle::*, GlobalConfig, CONFIG_SEED, PILOT_MARKET_VERSION},
};

pub const PILOT_GLOBAL: &[u8] = b"pilot-global-v1";
pub const PILOT_BUDGET: &[u8] = b"pilot-budget-v1";
pub const PILOT_MODE: u8 = 1;
// Gate 4C's admission rejects all positive leverage on this book.
pub const PILOT_BOOK_CAP: u8 = 0;
pub const PILOT_SOURCE_VERSION: u16 = 2;

#[account]
#[derive(InitSpace)]
pub struct PilotEnvelope {
    pub cap: u64,
    pub allocated: u64,
}

#[account]
#[derive(InitSpace)]
pub struct PilotBudget {
    pub market: Pubkey,
    pub cap: u64,
    pub spent: u64,
}

pub fn initialize_pilot_envelope(ctx: Context<InitializePilotEnvelope>, cap: u64) -> Result<()> {
    require!(
        cfg!(feature = "gate4d-pilot") && cap > 0,
        CustodyError::RiskLimit
    );
    ctx.accounts
        .envelope
        .set_inner(PilotEnvelope { cap, allocated: 0 });
    Ok(())
}

pub fn initialize_pilot_market(
    ctx: Context<InitializePilotMarket>,
    cap: u64,
    initial_capital: u64,
    publisher: Pubkey,
) -> Result<()> {
    let accounts = ctx.accounts;
    let venue = &mut accounts.venue;
    require!(
        cfg!(feature = "gate4d-pilot")
            && venue.market.version == PILOT_MARKET_VERSION
            && cap > 0
            && initial_capital >= cap,
        CustodyError::RiskLimit
    );
    require!(
        publisher != Pubkey::default()
            && publisher != venue.config.admin
            && publisher != venue.config.risk_authority,
        CustodyError::WrongAuthority
    );
    let allocated = add(accounts.envelope.allocated, cap)?;
    require!(allocated <= accounts.envelope.cap, CustodyError::RiskLimit);
    accounts.envelope.allocated = allocated;
    let market = venue.market.key();
    accounts.budget.set_inner(PilotBudget {
        market,
        cap,
        spent: 0,
    });
    initialize_book(
        &mut venue.book,
        market,
        venue.config.key(),
        PILOT_BOOK_CAP,
    );
    venue.book.lp_capital = initial_capital;
    venue.book.total_shares = initial_capital;
    venue.lp_vault.market = market;
    venue.margin_vault.market = market;
    venue.fee_vault.market = market;
    accounts.sponsor_position.set_inner(LpPosition {
        market,
        owner: venue.admin.key(),
        shares: initial_capital,
    });
    deposit(
        &venue.admin,
        &venue.lp_vault,
        &venue.system_program,
        initial_capital,
    )?;
    require_backing(&venue.lp_vault, initial_capital)?;

    let created_at = Clock::get()?.unix_timestamp;
    venue.source.set_inner(SourceConfig {
        market,
        pool: market,
        source_program: crate::ID,
        publisher,
        created_at,
        version: PILOT_SOURCE_VERSION,
        network: SourceNetwork::Devnet,
    });
    let mut feed = venue.feed.load_init()?;
    feed.market = market;
    feed.source = venue.source.key();
    feed.publisher = publisher;
    feed.source_created_at = created_at;
    feed.status = OracleStatus::Warmup as u8;
    // The original zero byte continues to identify all legacy feeds.
    feed.padding = PILOT_MODE;
    Ok(())
}

pub(super) fn load_budget(info: Option<&AccountInfo>, market: Pubkey) -> Result<PilotBudget> {
    let info = info.ok_or(CustodyError::RiskLimit)?;
    let expected = Pubkey::find_program_address(&[PILOT_BUDGET, market.as_ref()], &crate::ID).0;
    require_keys_eq!(info.key(), expected, CustodyError::RiskLimit);
    require_keys_eq!(*info.owner, crate::ID, CustodyError::RiskLimit);
    let data = info.try_borrow_data()?;
    let budget = PilotBudget::try_deserialize(&mut &data[..])?;
    require_keys_eq!(budget.market, market, CustodyError::RiskLimit);
    Ok(budget)
}

pub(super) fn admit(
    info: Option<&AccountInfo>,
    book: &MarketBook,
    global: u8,
    leverage: u8,
    error_bps: u16,
    reserve: u64,
) -> Result<()> {
    require!(cfg!(feature = "gate4d-pilot"), CustodyError::RiskLimit);
    let budget = load_budget(info, book.market)?;
    require!(
        leverage <= pilot::leverage_ceiling(global, 100, error_bps)
            && pilot::available_reserve(book.lp_capital, budget.cap, budget.spent, book.reserved)
                .is_some_and(|available| reserve <= available),
        CustodyError::RiskLimit
    );
    Ok(())
}

pub(super) fn charge(
    info: Option<&AccountInfo>,
    book: &MarketBook,
    released: u64,
    profit: u64,
) -> Result<()> {
    let mut budget = load_budget(info, book.market)?;
    let info = info.ok_or(CustodyError::RiskLimit)?;
    require!(info.is_writable, CustodyError::RiskLimit);
    budget.spent = pilot::next_spent(budget.cap, budget.spent, book.reserved, released, profit)
        .ok_or(CustodyError::RiskLimit)?;
    budget.try_serialize(&mut &mut info.try_borrow_mut_data()?[..])
}

#[derive(Accounts)]
pub struct InitializePilotEnvelope<'info> {
    #[account(seeds = [CONFIG_SEED], bump = config.bump, has_one = admin, has_one = risk_authority)]
    pub config: Account<'info, GlobalConfig>,
    #[account(init, payer = admin, space = 8 + PilotEnvelope::INIT_SPACE, seeds = [PILOT_GLOBAL], bump)]
    pub envelope: Account<'info, PilotEnvelope>,
    #[account(mut)]
    pub admin: Signer<'info>,
    pub risk_authority: Signer<'info>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct InitializePilotMarket<'info> {
    pub venue: InitializeLiveMarket<'info>,
    pub system_program: Program<'info, System>,
    #[account(mut, seeds = [PILOT_GLOBAL], bump)]
    pub envelope: Box<Account<'info, PilotEnvelope>>,
    #[account(init, payer = venue.admin, space = 8 + PilotBudget::INIT_SPACE, seeds = [PILOT_BUDGET, venue.market.key().as_ref()], bump)]
    pub budget: Box<Account<'info, PilotBudget>>,
    #[account(init, payer = venue.admin, space = 8 + LpPosition::INIT_SPACE, seeds = [LP_POSITION, venue.market.key().as_ref(), venue.admin.key().as_ref()], bump)]
    pub sponsor_position: Box<Account<'info, LpPosition>>,
}
