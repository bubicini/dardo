use anchor_lang::{prelude::*, Discriminator};

use super::custody::{current_mark, initialize_book, CustodyError};
use crate::state::{custody::*, oracle::*, GlobalConfig, Market, CONFIG_SEED};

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
        (5..=10.min(config.max_leverage)).contains(&max_leverage),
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
    if devnet_pilot_market(feed.market) {
        require!(ctx.accounts.source.pool==pubkey!("4w2cysotX6czaUGmmWg13hDpY4QEMG2CzeKYEQyK9Ama")
            && ctx.accounts.source.source_program==pubkey!("pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA")
            && ctx.accounts.source.network==SourceNetwork::Mainnet,OracleError::WrongSource);
    }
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

// A distinct, opt-in NON-PRODUCTION build. Solana programs cannot check
// cluster genesis on chain; the deployment runbook must enforce Devnet.
// No alternate fake publisher or second feed. The default build is unchanged.
pub fn devnet_pilot_market(market: Pubkey) -> bool {
    if !cfg!(feature = "devnet-troll-pilot") { return false; }
    let mint=pubkey!("5UUH9RTDiSpq6HKS6bp4NdU9PNJpXRXuiw6ShBTBhgH2");
    let expected=Pubkey::find_program_address(&[crate::state::MARKET_SEED,mint.as_ref(),
        crate::state::SOL_QUOTE.as_ref(),&crate::state::MARKET_VERSION.to_le_bytes()],&crate::ID).0;
    market==expected
}
pub fn devnet_pilot_limits(l: &ProfitLimits) -> bool {
    // Absolute test-capital limits are upper bounds, not liquidity claims.
    // Existing actual LP utilization and collateral checks remain mandatory.
    l.max_position_notional<=100_000_000_000 && l.max_gross_oi<=100_000_000_000 &&
    l.max_skew<=100_000_000_000 && l.max_total_reserved<=10_000_000_000 &&
    l.min_depth>=10_000_000_000 && l.min_age>=2_592_000 &&
    l.max_volatility_bps<=25 && l.utilization_bps<=4000
}
// Experimental coherence ceiling only, NOT an independent price/error proof.
// Do not use ordinary window volatility as a veto. The current mark must
// still track both time scales and the existing feed must be Active.
fn single_source_candidate_cap(mark:u128,a:&Assessment)->u8 {
    fn within(a:u128,b:u128,bps:u128)->bool {
        b>0 && a.abs_diff(b).checked_mul(10_000).zip(b.checked_mul(bps))
            .is_some_and(|(delta,limit)|delta<=limit)
    }
    if cfg!(feature="hybrid-single-source-candidate") && a.status==OracleStatus::Active &&
        within(mark,a.fast,25) && within(a.fast,a.slow,40) {100} else {10}
}
fn pilot_coherent(mark:u128,a:&Assessment)->bool {
    fn within(a:u128,b:u128,bps:u128)->bool {
        b>0 && a.abs_diff(b).checked_mul(10_000).zip(b.checked_mul(bps))
            .is_some_and(|(delta,limit)|delta<=limit)
    }
    a.volatility_bps<=25 && within(mark,a.fast,10) && within(a.fast,a.slow,20)
}

// Irreversible mode switch in this candidate, only on an empty paused
// reserved-policy market. All settlement paths subsequently require the
// canonical dual feed; a legacy single-source feed cannot be substituted.
pub fn initialize_dual_source(ctx: Context<InitializeDualSource>, pool:Pubkey, source_program:Pubkey,
    publisher:Pubkey, created_at:i64,max_leverage:u8,max_disagreement_bps:u16,evidence_hash:[u8;32]) -> Result<()> {
    let a=ctx.accounts;
    let book=&mut a.book;
    let primary=&a.primary;
    require!(!devnet_pilot_market(book.market) && book.terms.cap != HYBRID_EXCLUSIVE_CAP,CustodyError::RiskLimit);
    require!(book.terms.cap==0 && !book.active && book.reserved==0 && book.long_oi==0 && book.short_oi==0
        && book.max_leverage<=10 && matches!(max_leverage,25|50|100) && max_leverage<=a.config.max_leverage,
        CustodyError::RiskLimit);
    require!(primary.network==SourceNetwork::Mainnet && primary.version==1 &&
        pool!=Pubkey::default() && pool!=primary.pool && pool!=source_program &&
        source_program!=Pubkey::default() && source_program!=primary.source_program &&
        publisher!=Pubkey::default() && publisher!=primary.publisher && publisher!=a.config.admin &&
        publisher!=a.config.risk_authority && publisher!=pool && publisher!=source_program &&
        evidence_hash.iter().any(|x|*x!=0) && (1..=10).contains(&max_disagreement_bps),
        OracleError::WrongSource);
    require!(created_at>0 && created_at<=Clock::get()?.unix_timestamp,OracleError::InvalidTimestamp);
    a.secondary.set_inner(DualSourceConfig {market:book.market,primary:primary.key(),pool,source_program,
        publisher,created_at,max_disagreement_bps,max_leverage,evidence_hash});
    let mut feed=a.feed.load_init()?;
    feed.inner.market=book.market;
    feed.inner.source=primary.key();
    feed.inner.publisher=primary.publisher;
    feed.inner.source_created_at=primary.created_at.max(created_at);
    feed.inner.status=OracleStatus::Warmup as u8;
    feed.secondary_publisher=publisher;
    book.max_leverage=max_leverage;
    Ok(())
}

pub fn update_dual_price(ctx:Context<UpdateDualPrice>, mut first:PriceUpdate, second:PriceUpdate)->Result<()> {
    let a=ctx.accounts;
    let secondary=&a.secondary;
    let mut feed=a.feed.load_mut()?;
    require_keys_eq!(feed.inner.market,a.primary.market,OracleError::WrongSource);
    require_keys_eq!(feed.inner.source,a.primary.key(),OracleError::WrongSource);
    require_keys_eq!(feed.inner.publisher,a.primary_publisher.key(),OracleError::WrongSource);
    require_keys_eq!(feed.secondary_publisher,a.secondary_publisher.key(),OracleError::WrongSource);
    require!(second.pool==secondary.pool && second.source_program==secondary.source_program &&
        second.version==1 && second.network==SourceNetwork::Mainnet &&
        first.source_slot==second.source_slot && first.timestamp==second.timestamp &&
        first.sequence==second.sequence && first.timestamp>=secondary.created_at,
        OracleError::WrongSource);
    require!(crate::math::valid_price(first.mark)&&crate::math::valid_price(second.mark),OracleError::BadObservation);
    let primary_mark=first.mark;
    let low=first.mark.min(second.mark);
    let diff=first.mark.abs_diff(second.mark);
    let product=diff.checked_mul(10_000).ok_or(OracleError::BadObservation)?;
    let disagreement=u16::try_from(product/low+u128::from(product%low!=0)).unwrap_or(u16::MAX);
    first.mark=low+diff/2;
    first.depth=first.depth.min(second.depth);
    first.volatility_bps=first.volatility_bps.max(second.volatility_bps).max(disagreement);
    first.source_valid=first.source_valid && second.source_valid && first.depth>0 &&
        disagreement<=secondary.max_disagreement_bps;
    // A signed disagreement is committed as a HALTED observation, not an
    // instruction error that would leave the previous price falsely healthy.
    let assessment=feed.inner.record(&a.primary,first,Clock::get()?.unix_timestamp)?;
    emit!(DualPriceObserved{market:feed.inner.market,sequence:feed.inner.latest.sequence,primary_mark,
        secondary_mark:second.mark,disagreement_bps:disagreement,status:assessment.status});
    Ok(())
}

#[derive(Accounts)]
pub struct InitializeDualSource<'info> {
    #[account(seeds=[CONFIG_SEED],bump=config.bump,has_one=admin,has_one=risk_authority)]
    pub config:Box<Account<'info,GlobalConfig>>,
    #[account(mut,seeds=[BOOK,book.market.as_ref()],bump,has_one=config)]
    pub book:Box<Account<'info,MarketBook>>,
    #[account(seeds=[SOURCE_CONFIG,book.market.as_ref()],bump,constraint=primary.market==book.market)]
    pub primary:Box<Account<'info,SourceConfig>>,
    #[account(init,payer=admin,space=8+DualSourceConfig::INIT_SPACE,seeds=[DUAL_SOURCE,book.market.as_ref()],bump)]
    pub secondary:Box<Account<'info,DualSourceConfig>>,
    #[account(init,payer=admin,space=8+core::mem::size_of::<DualPriceFeed>(),seeds=[DUAL_FEED,book.market.as_ref()],bump)]
    pub feed:AccountLoader<'info,DualPriceFeed>,
    #[account(mut)]
    pub admin:Signer<'info>,
    pub risk_authority:Signer<'info>,
    pub system_program:Program<'info,System>,
}

#[derive(Accounts)]
pub struct UpdateDualPrice<'info> {
    #[account(seeds=[SOURCE_CONFIG,primary.market.as_ref()],bump,constraint=primary.publisher==primary_publisher.key())]
    pub primary:Box<Account<'info,SourceConfig>>,
    #[account(seeds=[DUAL_SOURCE,primary.market.as_ref()],bump,constraint=secondary.market==primary.market,
        constraint=secondary.primary==primary.key(),constraint=secondary.publisher==secondary_publisher.key())]
    pub secondary:Box<Account<'info,DualSourceConfig>>,
    #[account(mut,seeds=[DUAL_FEED,primary.market.as_ref()],bump)]
    pub feed:AccountLoader<'info,DualPriceFeed>,
    pub primary_publisher:Signer<'info>,
    pub secondary_publisher:Signer<'info>,
}

pub struct UsableMark {
    pub mark: u128,
    pub sequence: u64,
    pub depth: u64,
    pub age: u64,
    pub volatility_bps: u16,
    pub source_cap: u8,
    pub(crate) single_source_cap: u8,
    publisher: Option<Pubkey>,
    secondary_publisher: Option<Pubkey>,
}

impl UsableMark {
    // Distinguish authenticated live marks from legacy fixture marks; this
    // is source topology, not a claim of independently verified economics.
    pub(crate) fn is_live(&self) -> bool { self.publisher.is_some() }
    pub(crate) fn is_dual(&self) -> bool { self.publisher.is_some() && self.secondary_publisher.is_some() }
    pub(crate) fn matches_single_publisher(&self, publisher:Pubkey)->bool { self.publisher==Some(publisher) && !self.is_dual() }
    pub fn require_independent_actor(&self, actor: Pubkey) -> Result<()> {
        require!(
            self.publisher != Some(actor) && self.secondary_publisher != Some(actor),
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
    book_cap: u8,
) -> Result<UsableMark> {
    require_keys_eq!(*feed.owner, crate::ID, OracleError::InvalidFeed);
    let data = feed.try_borrow_data()?;
    let mut bytes: &[u8] = &data;
    let live = Pubkey::find_program_address(&[PRICE_FEED, market.as_ref()], &crate::ID).0;
    let dual=Pubkey::find_program_address(&[DUAL_FEED,market.as_ref()],&crate::ID).0;
    if feed.key()==live || feed.key()==dual {
        let pilot=devnet_pilot_market(market) && book_cap==100;
        let (price_feed,second,mut cap)=if feed.key()==dual {
            require!(!pilot && book_cap>10 && bytes.starts_with(DualPriceFeed::DISCRIMINATOR),OracleError::InvalidFeed);
            let dual=bytemuck::try_from_bytes::<DualPriceFeed>(&bytes[DualPriceFeed::DISCRIMINATOR.len()..])
                .map_err(|_|OracleError::InvalidFeed)?;
            require!(dual.secondary_publisher!=Pubkey::default() && dual.secondary_publisher!=dual.inner.publisher,OracleError::InvalidFeed);
            (&dual.inner,Some(dual.secondary_publisher),book_cap)
        } else {
            require!((book_cap<=10 || pilot) && bytes.starts_with(PriceFeed::DISCRIMINATOR),OracleError::InvalidFeed);
            let price=bytemuck::try_from_bytes::<PriceFeed>(&bytes[PriceFeed::DISCRIMINATOR.len()..])
                .map_err(|_|OracleError::InvalidFeed)?;
            (price,None,10)
        };
        require_keys_eq!(price_feed.market,market,OracleError::InvalidFeed);
        let assessment=price_feed.effective(clock.unix_timestamp);
        if pilot && pilot_coherent(price_feed.latest.mark(),&assessment) { cap=100; }
        match assessment.status {
            OracleStatus::Warmup => return err!(OracleError::Warmup),
            OracleStatus::Halted => return err!(OracleError::Halted),
            OracleStatus::ReduceOnly if opening => return err!(OracleError::ReduceOnly),
            _=>{}
        }
        let age=clock.unix_timestamp.checked_sub(price_feed.source_created_at)
            .and_then(|age|u64::try_from(age).ok()).ok_or(OracleError::InvalidTimestamp)?;
        return Ok(UsableMark{mark:price_feed.latest.mark(),sequence:price_feed.latest.sequence,
            depth:price_feed.depth,age,volatility_bps:assessment.volatility_bps,source_cap:cap,
            single_source_cap:if second.is_none() && !pilot {single_source_candidate_cap(price_feed.latest.mark(),&assessment)} else {10},
            publisher:Some(price_feed.publisher),secondary_publisher:second});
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
        single_source_cap: 10,
        publisher: None,
        secondary_publisher: None,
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
