use anchor_lang::{prelude::*, Discriminator};

use super::custody::{current_mark, initialize_book, CustodyError};
use crate::state::{custody::*, oracle::*, GlobalConfig, Market, CONFIG_SEED, MARKET_VERSION};

pub fn initialize_live_market(
    ctx: Context<InitializeLiveMarket>,
    max_leverage: u8,
    pool: Pubkey,
    source_program: Pubkey,
    publisher: Pubkey,
    created_at: i64,
    network: SourceNetwork,
) -> Result<()> {
    let InitializeLiveMarket {
        config,
        market,
        book,
        lp_vault,
        margin_vault,
        fee_vault,
        source,
        feed,
        ..
    } = ctx.accounts;
    require!(
        market.version == MARKET_VERSION
            && (5..=10.min(config.max_leverage)).contains(&max_leverage),
        CustodyError::RiskLimit
    );
    require!(
        pool != Pubkey::default()
            && source_program != Pubkey::default()
            && pool != source_program
            && publisher != Pubkey::default()
            && publisher != config.admin
            && publisher != config.risk_authority
            && publisher != pool
            && publisher != source_program,
        OracleError::WrongSource
    );
    let now = Clock::get()?.unix_timestamp;
    require!(
        created_at > 0 && created_at <= now,
        OracleError::InvalidTimestamp
    );

    initialize_book(book, market.key(), config.key(), max_leverage);
    lp_vault.market = market.key();
    margin_vault.market = market.key();
    fee_vault.market = market.key();
    source.set_inner(SourceConfig {
        market: market.key(),
        pool,
        source_program,
        publisher,
        created_at,
        version: 1,
        network,
    });
    let mut feed = feed.load_init()?;
    feed.market = market.key();
    feed.source = source.key();
    feed.publisher = publisher;
    feed.source_created_at = created_at;
    feed.status = OracleStatus::Warmup as u8;
    Ok(())
}

pub fn update_price(ctx: Context<UpdatePrice>, update: PriceUpdate) -> Result<()> {
    let mut feed = ctx.accounts.feed.load_mut()?;
    require_keys_eq!(
        feed.source,
        ctx.accounts.source.key(),
        OracleError::WrongSource
    );
    require_keys_eq!(
        feed.market,
        ctx.accounts.source.market,
        OracleError::WrongSource
    );
    require_keys_eq!(
        feed.publisher,
        ctx.accounts.publisher.key(),
        OracleError::WrongSource
    );
    let assessment = feed.record(&ctx.accounts.source, update, Clock::get()?.unix_timestamp)?;
    emit!(PriceObserved {
        market: feed.market,
        sequence: feed.latest.sequence,
        status: assessment.status,
        fast: assessment.fast,
        slow: assessment.slow,
        volatility_bps: assessment.volatility_bps,
    });
    Ok(())
}

pub struct UsableMark {
    pub mark: u128,
    pub sequence: u64,
    pub depth: u64,
    pub age: u64,
    pub volatility_bps: u16,
    pub source_cap: u8,
    pub pilot: bool,
    publisher: Option<Pubkey>,
}

impl UsableMark {
    pub fn require_independent_actor(&self, actor: Pubkey) -> Result<()> {
        require!(
            self.publisher != Some(actor),
            OracleError::PublisherConflict
        );
        Ok(())
    }
}

pub fn read_mark(
    feed: &AccountInfo,
    market: Pubkey,
    clock: &Clock,
    opening: bool,
) -> Result<UsableMark> {
    require_keys_eq!(*feed.owner, crate::ID, OracleError::InvalidFeed);
    let data = feed.try_borrow_data()?;
    let mut bytes: &[u8] = &data;
    let live = Pubkey::find_program_address(&[PRICE_FEED, market.as_ref()], &crate::ID).0;
    if feed.key() == live {
        require!(
            bytes.starts_with(PriceFeed::DISCRIMINATOR),
            OracleError::InvalidFeed
        );
        let feed = bytemuck::try_from_bytes::<PriceFeed>(&bytes[PriceFeed::DISCRIMINATOR.len()..])
            .map_err(|_| OracleError::InvalidFeed)?;
        require_keys_eq!(feed.market, market, OracleError::InvalidFeed);
        let assessment = feed.effective(clock.unix_timestamp);
        match assessment.status {
            OracleStatus::Warmup => return err!(OracleError::Warmup),
            OracleStatus::Halted => return err!(OracleError::Halted),
            OracleStatus::ReduceOnly if opening => return err!(OracleError::ReduceOnly),
            _ => {}
        }
        let age = clock
            .unix_timestamp
            .checked_sub(feed.source_created_at)
            .and_then(|age| u64::try_from(age).ok())
            .ok_or(OracleError::InvalidTimestamp)?;
        require!(
            feed.padding <= super::pilot::PILOT_MODE,
            OracleError::InvalidFeed
        );
        let pilot = feed.padding == super::pilot::PILOT_MODE;
        let uncertainty = if pilot {
            assessment
                .volatility_bps
                .max(deviation(feed.latest.mark(), assessment.fast))
                .max(deviation(assessment.fast, assessment.slow))
        } else {
            assessment.volatility_bps
        };
        return Ok(UsableMark {
            mark: feed.latest.mark(),
            sequence: feed.latest.sequence,
            depth: feed.depth,
            age,
            volatility_bps: uncertainty,
            source_cap: 10,
            pilot,
            publisher: Some(feed.publisher),
        });
    }

    let fixture = Pubkey::find_program_address(&[FIXTURE_FEED, market.as_ref()], &crate::ID).0;
    require_keys_eq!(feed.key(), fixture, OracleError::InvalidFeed);
    let feed = FixtureFeed::try_deserialize(&mut bytes)?;
    require_keys_eq!(feed.market, market, OracleError::InvalidFeed);
    Ok(UsableMark {
        mark: current_mark(&feed, clock)?,
        sequence: feed.sequence,
        depth: 5_000_000_000_000,
        age: 2_592_000,
        volatility_bps: 0,
        source_cap: 100,
        pilot: false,
        publisher: None,
    })
}

#[derive(Accounts)]
pub struct InitializeLiveMarket<'info> {
    #[account(seeds = [CONFIG_SEED], bump = config.bump, has_one = admin, has_one = risk_authority)]
    pub config: Box<Account<'info, GlobalConfig>>,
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
    #[account(init, payer = admin, space = 8 + SourceConfig::INIT_SPACE, seeds = [SOURCE_CONFIG, market.key().as_ref()], bump)]
    pub source: Box<Account<'info, SourceConfig>>,
    #[account(init, payer = admin, space = 8 + core::mem::size_of::<PriceFeed>(), seeds = [PRICE_FEED, market.key().as_ref()], bump)]
    pub feed: AccountLoader<'info, PriceFeed>,
    #[account(mut)]
    pub admin: Signer<'info>,
    pub risk_authority: Signer<'info>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct UpdatePrice<'info> {
    #[account(mut, seeds = [PRICE_FEED, source.market.as_ref()], bump)]
    pub feed: AccountLoader<'info, PriceFeed>,
    #[account(seeds = [SOURCE_CONFIG, source.market.as_ref()], bump, has_one = publisher)]
    pub source: Box<Account<'info, SourceConfig>>,
    pub publisher: Signer<'info>,
}
