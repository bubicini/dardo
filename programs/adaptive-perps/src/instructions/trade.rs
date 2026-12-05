use anchor_lang::prelude::*;

use super::custody::{add, map_math, move_from_vault, require_backing, sub, CustodyError};
use super::oracle::{read_mark, UsableMark, devnet_pilot_market, devnet_pilot_limits};
use super::session::{SessionGrant, ReservedSession, SessionError, SESSION, RESERVED_SESSION};
use crate::{
    math::{
        self,
        pnl::{Position, Reason, Side},
    },
    risk::{adaptive_allowed, valid_profit_limits, leverage_limit, MarketRisk},
    state::{custody::*, GlobalConfig, CONFIG_SEED},
};

pub fn open_position(
    ctx: Context<OpenPosition>,
    side: TradeSide,
    margin: u64,
    leverage: u8,
    intent: OpenIntent,
) -> Result<()> {
    require_keys_eq!(
        ctx.accounts.owner.key(),
        ctx.accounts.rent_payer.key(),
        CustodyError::WrongAuthority
    );
    process_open(ctx.accounts, side, margin, leverage, intent, None, None)
}

// Owner signs the exact absolute profit reserve. Existing risk, price,
// fees, session and custody rules are not relaxed by this instruction.
pub fn open_reserved_position(
    ctx: Context<OpenReservedPosition>,
    side: TradeSide, margin: u64, leverage: u8, intent: OpenIntent,
    profit_reserve: u64,
) -> Result<()> {
    let accounts = ctx.accounts;
    require_keys_eq!(accounts.trade.owner.key(), accounts.trade.rent_payer.key(), CustodyError::WrongAuthority);
    require!(accounts.trade.book.terms.cap == 0, CustodyError::RiskLimit);
    process_open(&mut accounts.trade, side, margin, leverage, intent, None,
        Some((profit_reserve, accounts.policy.limits)))
}

pub fn initialize_profit_policy(
    ctx: Context<InitializeProfitPolicy>,
    limits: ProfitLimits,
) -> Result<()> {
    let book = &mut ctx.accounts.book;
    let pilot=devnet_pilot_market(book.market) && book.max_leverage<=10 && limits.max_leverage==100;
    require!(
        (1..=4).contains(&book.terms.cap) && !book.active && book.reserved == 0 && book.long_oi == 0 && book.short_oi == 0
            && valid_profit_limits(&limits)
            && limits.max_total_reserved <= book.lp_capital
            && limits.max_leverage <= ctx.accounts.config.max_leverage
            && (limits.max_leverage <= book.max_leverage || (pilot && devnet_pilot_limits(&limits))),
        CustodyError::RiskLimit
    );
    ctx.accounts.policy.set_inner(ProfitPolicy {
        market: book.market, limits,
    });
    // Opt-in is exclusive: legacy opens would bypass the aggregate policy.
    // Empty paused book ensures there are no existing positions to reinterpret.
    book.terms.cap = 0;
    if pilot { book.max_leverage=100; }
    Ok(())
}

// Changes affect only new exposure. Outstanding position terms and absolute
// reserve remain untouched. A relaxation needs both authorities, paused
// market and no outstanding positions; tightening may occur while active.
fn tightening(old: &ProfitLimits, new: &ProfitLimits) -> bool {
    new.max_position_reserve <= old.max_position_reserve &&
    new.max_total_reserved <= old.max_total_reserved &&
    new.max_position_notional <= old.max_position_notional &&
    new.max_gross_oi <= old.max_gross_oi && new.max_skew <= old.max_skew &&
    new.min_depth >= old.min_depth && new.min_age >= old.min_age &&
    new.max_volatility_bps <= old.max_volatility_bps &&
    new.max_leverage <= old.max_leverage && new.utilization_bps <= old.utilization_bps
}
pub fn update_profit_policy(ctx: Context<UpdateProfitPolicy>, expected: ProfitLimits, limits: ProfitLimits) -> Result<()> {
    let book = &ctx.accounts.book;
    let policy = &mut ctx.accounts.policy;
    require!(book.terms.cap==0 && policy.limits==expected && valid_profit_limits(&limits)
        && limits.max_total_reserved <= book.lp_capital && limits.max_total_reserved >= book.reserved
        && limits.max_leverage <= book.max_leverage.min(ctx.accounts.config.max_leverage), CustodyError::RiskLimit);
    require!(tightening(&expected,&limits) ||
        (!book.active && book.reserved==0 && book.long_oi==0 && book.short_oi==0), CustodyError::RiskLimit);
    require!(!(devnet_pilot_market(book.market) && book.max_leverage==100) || devnet_pilot_limits(&limits),CustodyError::RiskLimit);
    policy.limits=limits;
    Ok(())
}

pub fn open_reserved_delegated(ctx: Context<OpenReservedDelegated>, side: TradeSide, margin:u64, leverage:u8,
    intent:OpenIntent, profit_reserve:u64, generation:u64) -> Result<()> {
    let accounts=ctx.accounts;
    require!(accounts.trade.book.terms.cap==0, CustodyError::RiskLimit);
    require!(accounts.permit.generation==generation && accounts.session.generation==generation, SessionError::WrongGeneration);
    require!(profit_reserve>0 && profit_reserve<=accounts.permit.max_reserve, SessionError::Limit);
    let spent=add(accounts.permit.spent,profit_reserve)?;
    require!(spent<=accounts.permit.budget,SessionError::Budget);
    accounts.permit.spent=spent;
    process_open(&mut accounts.trade,side,margin,leverage,intent,
        Some((&mut accounts.session,generation,accounts.actor.key())),
        Some((profit_reserve,accounts.policy.limits)))
}

pub fn open_delegated(
    ctx: Context<OpenDelegated>,
    side: TradeSide,
    margin: u64,
    leverage: u8,
    intent: OpenIntent,
    generation: u64,
) -> Result<()> {
    let accounts = ctx.accounts;
    process_open(
        &mut accounts.trade,
        side,
        margin,
        leverage,
        intent,
        Some((&mut accounts.session, generation, accounts.actor.key())),
        None,
    )
}

fn process_open(
    accounts: &mut OpenPosition<'_>,
    side: TradeSide,
    margin: u64,
    leverage: u8,
    intent: OpenIntent,
    delegated: Option<(&mut SessionGrant, u64, Pubkey)>,
    profit_reserve: Option<(u64, ProfitLimits)>,
) -> Result<()> {
    let OpenPosition {
        config,
        book,
        feed,
        user_margin,
        position,
        lp_vault,
        margin_vault,
        fee_vault,
        owner,
        ..
    } = accounts;
    require!(book.active && book.terms.cap != HYBRID_EXCLUSIVE_CAP, CustodyError::MarketPaused);
    require!(
        user_margin.next_nonce == intent.nonce,
        CustodyError::WrongNonce
    );
    let priced = signed_mark(
        feed,
        book.market,
        book.max_leverage,
        intent.sequence,
        intent.expires_at_slot,
        true,
    )?;
    priced.require_independent_actor(owner.key())?;
    priced.require_independent_actor(
        delegated
            .as_ref()
            .map_or(owner.key(), |(_, _, actor)| *actor),
    )?;
    let mark = priced.mark;
    require!(
        math::valid_price(intent.limit_price)
            && match side {
                TradeSide::Long => mark <= intent.limit_price,
                TradeSide::Short => mark >= intent.limit_price,
            },
        CustodyError::QuoteLimit
    );

    let mut terms = book.terms;
    let quote = if let Some((reserve, _)) = profit_reserve {
        terms.cap = 0;
        Position::new_reserved(margin, leverage, mark, side.into(), terms.into(), reserve)
    } else {
        Position::new(margin, leverage, mark, side.into(), terms.into())
    }.map_err(map_math)?;
    require!(
        quote.open_fee <= intent.max_open_fee,
        CustodyError::QuoteLimit
    );
    let debit = add(margin, quote.open_fee)?;
    if let Some((session, generation, actor)) = delegated {
        session.consume(
            actor,
            generation,
            margin,
            quote.notional(),
            leverage,
            Some(debit),
        )?;
    }
    verify_vaults(book, lp_vault, margin_vault, fee_vault)?;

    let risk = MarketRisk {
        capital: book.lp_capital,
        reserved: book.reserved,
        long_oi: book.long_oi,
        short_oi: book.short_oi,
        depth: priced.depth,
        age: priced.age,
        volatility_bps: priced.volatility_bps,
        global_cap: config.max_leverage,
        market_cap: book.max_leverage,
        source_cap: priced.source_cap,
        healthy: true,
    };
    let allowed = if let Some((_, limits)) = profit_reserve {
        adaptive_allowed(risk, side.into(), quote.notional(), quote.reserve(), leverage, &limits)
    } else {
        leverage <= leverage_limit(risk, side.into(), quote.notional(), quote.reserve())
    };
    require!(allowed, CustodyError::RiskLimit);

    user_margin.free = sub(user_margin.free, debit)?;
    user_margin.locked = add(user_margin.locked, margin)?;
    user_margin.next_nonce = add(user_margin.next_nonce, 1)?;
    book.total_free = sub(book.total_free, debit)?;
    book.total_locked = add(book.total_locked, margin)?;
    book.protocol_fees = add(book.protocol_fees, quote.open_fee)?;
    book.reserved = add(book.reserved, quote.reserve())?;
    let oi = directional_oi(book, side.into());
    *oi = add(*oi, quote.notional())?;
    move_from_vault(margin_vault, &fee_vault.to_account_info(), quote.open_fee)?;
    verify_vaults(book, lp_vault, margin_vault, fee_vault)?;

    position.set_inner(TradePosition {
        market: book.market,
        user_margin: user_margin.key(),
        nonce: intent.nonce,
        side,
        margin,
        leverage,
        entry: mark,
        notional: quote.notional(),
        reserve: quote.reserve(),
        terms,
    });
    emit!(TradeOpened {
        market: book.market,
        owner: owner.key(),
        nonce: intent.nonce,
        side,
        entry: mark,
        sequence: priced.sequence,
        margin,
        notional: quote.notional(),
        reserve: quote.reserve(),
        fee: quote.open_fee,
        fee_vault: fee_vault.key(),
    });
    Ok(())
}

pub fn close_position(
    ctx: Context<FinishPosition>,
    _nonce: u64,
    intent: CloseIntent,
) -> Result<()> {
    close_owner(ctx.accounts, intent, false)
}

/// Owner-only settlement with the actual realized payout sent to the wallet.
/// Existing free margin and other open positions are not swept or modified.
pub fn close_position_to_wallet(
    ctx: Context<FinishPosition>,
    _nonce: u64,
    intent: CloseIntent,
) -> Result<()> {
    close_owner(ctx.accounts, intent, true)
}

fn close_owner(
    accounts: &mut FinishPosition<'_>,
    intent: CloseIntent,
    to_wallet: bool,
) -> Result<()> {
    require_keys_eq!(
        accounts.owner.key(),
        accounts.actor.key(),
        CustodyError::WrongAuthority
    );
    let priced = signed_mark(
        &accounts.feed,
        accounts.book.market,
        accounts.book.max_leverage,
        intent.sequence,
        intent.expires_at_slot,
        false,
    )?;
    finish(accounts, priced, false, intent.min_payout, to_wallet)
}

pub fn close_delegated(
    ctx: Context<CloseDelegated>,
    _nonce: u64,
    intent: CloseIntent,
    generation: u64,
) -> Result<()> {
    let accounts = ctx.accounts;
    let trade = &mut accounts.trade;
    accounts.session.consume(
        trade.actor.key(),
        generation,
        trade.position.margin,
        trade.position.notional,
        trade.position.leverage,
        None,
    )?;
    let priced = signed_mark(
        &trade.feed,
        trade.book.market,
        trade.book.max_leverage,
        intent.sequence,
        intent.expires_at_slot,
        false,
    )?;
    finish(trade, priced, false, intent.min_payout, false)
}

pub fn settle_position(ctx: Context<FinishPosition>, _nonce: u64) -> Result<()> {
    let priced = read_mark(
        &ctx.accounts.feed,
        ctx.accounts.book.market,
        &Clock::get()?,
        false,
        ctx.accounts.book.max_leverage,
    )?;
    finish(ctx.accounts, priced, true, 0, false)
}

fn finish(
    accounts: &mut FinishPosition<'_>,
    priced: UsableMark,
    permissionless: bool,
    min_payout: u64,
    to_wallet: bool,
) -> Result<()> {
    let FinishPosition {
        book,
        feed: _,
        user_margin,
        position,
        lp_vault,
        margin_vault,
        fee_vault,
        actor,
        owner,
    } = accounts;
    priced.require_independent_actor(owner.key())?;
    priced.require_independent_actor(actor.key())?;
    verify_vaults(book, lp_vault, margin_vault, fee_vault)?;
    let original = Position::restore(
        position.margin,
        position.leverage,
        position.entry,
        position.side.into(),
        position.terms.into(),
        position.reserve,
    )
    .map_err(map_math)?;
    require!(
        original.reserve() == position.reserve && original.notional() == position.notional,
        CustodyError::Insolvent
    );
    let mark = priced.mark;
    let quote = original.settle(mark, permissionless).map_err(map_math)?;
    require!(quote.payout >= min_payout, CustodyError::QuoteLimit);
    require!(
        !permissionless || quote.reason != Reason::Voluntary,
        CustodyError::NoKnockout
    );

    let pnl_amount =
        u64::try_from(quote.pnl.unsigned_abs()).map_err(|_| CustodyError::Arithmetic)?;
    book.reserved = sub(book.reserved, position.reserve)?;
    let oi = directional_oi(book, position.side.into());
    *oi = sub(*oi, position.notional)?;
    user_margin.locked = sub(user_margin.locked, position.margin)?;
    book.total_locked = sub(book.total_locked, position.margin)?;
    if !to_wallet {
        user_margin.free = add(user_margin.free, quote.payout)?;
        book.total_free = add(book.total_free, quote.payout)?;
    }
    book.protocol_fees = add(book.protocol_fees, quote.close_fee)?;
    if quote.pnl > 0 {
        book.lp_capital = sub(book.lp_capital, pnl_amount)?;
        move_from_vault(lp_vault, &margin_vault.to_account_info(), pnl_amount)?;
    } else if quote.pnl < 0 {
        book.lp_capital = add(book.lp_capital, pnl_amount)?;
        move_from_vault(margin_vault, &lp_vault.to_account_info(), pnl_amount)?;
    }
    move_from_vault(margin_vault, &fee_vault.to_account_info(), quote.close_fee)?;
    move_from_vault(margin_vault, &actor.to_account_info(), quote.reward)?;
    if to_wallet {
        require!(!permissionless, CustodyError::WrongAuthority);
        require_keys_eq!(owner.key(), actor.key(), CustodyError::WrongAuthority);
        move_from_vault(margin_vault, &owner.to_account_info(), quote.payout)?;
    }
    verify_vaults(book, lp_vault, margin_vault, fee_vault)?;

    emit!(TradeSettled {
        market: book.market,
        owner: owner.key(),
        actor: actor.key(),
        nonce: position.nonce,
        mark,
        sequence: priced.sequence,
        pnl: quote.pnl,
        payout: quote.payout,
        fee: quote.close_fee,
        fee_vault: fee_vault.key(),
        keeper_reward: quote.reward,
        reason: match quote.reason {
            Reason::Voluntary => CloseReason::Voluntary,
            Reason::Knockout => CloseReason::Knockout,
            Reason::Cap => CloseReason::Cap,
        },
    });
    Ok(())
}

fn directional_oi(book: &mut MarketBook, side: Side) -> &mut u64 {
    match side {
        Side::Long => &mut book.long_oi,
        Side::Short => &mut book.short_oi,
    }
}

// With the terminal's 32-slot review, the five-second publishing cadence
// can advance up to three observations across review and final preflight.
const MAX_QUOTE_SEQUENCE_ADVANCE: u64 = 3;

fn quote_sequence_allowed(signed: u64, current: u64) -> bool {
    current.checked_sub(signed).is_some_and(|advance| advance <= MAX_QUOTE_SEQUENCE_ADVANCE)
}

fn signed_mark(
    feed: &AccountInfo,
    market: Pubkey,
    book_cap: u8,
    sequence: u64,
    deadline: u64,
    opening: bool,
) -> Result<UsableMark> {
    let clock = Clock::get()?;
    require!(clock.slot <= deadline, CustodyError::QuoteExpired);
    let priced = read_mark(feed, market, &clock, opening,book_cap)?;
    require!(quote_sequence_allowed(sequence, priced.sequence), CustodyError::WrongSequence);
    Ok(priced)
}

fn verify_vaults(
    book: &MarketBook,
    lp_vault: &Account<NativeVault>,
    margin_vault: &Account<NativeVault>,
    fee_vault: &Account<NativeVault>,
) -> Result<()> {
    require!(book.reserved <= book.lp_capital, CustodyError::Insolvent);
    require_backing(lp_vault, book.lp_capital)?;
    require_backing(margin_vault, add(book.total_free, book.total_locked)?)?;
    require_backing(fee_vault, book.protocol_fees)
}

#[derive(Accounts)]
#[instruction(side: TradeSide, margin: u64, leverage: u8, intent: OpenIntent)]
pub struct OpenPosition<'info> {
    #[account(seeds = [CONFIG_SEED], bump = config.bump)]
    pub config: Box<Account<'info, GlobalConfig>>,
    #[account(mut, seeds = [BOOK, book.market.as_ref()], bump, has_one = config)]
    pub book: Box<Account<'info, MarketBook>>,
    /// CHECK: read_mark checks ownership, discriminator and canonical market PDA.
    pub feed: UncheckedAccount<'info>,
    #[account(mut, seeds = [USER_MARGIN, book.market.as_ref(), owner.key().as_ref()], bump, has_one = owner)]
    pub user_margin: Box<Account<'info, UserMargin>>,
    #[account(init, payer = rent_payer, space = 8 + TradePosition::INIT_SPACE, seeds = [POSITION, user_margin.key().as_ref(), &intent.nonce.to_le_bytes()], bump)]
    pub position: Box<Account<'info, TradePosition>>,
    #[account(seeds = [LP_VAULT, book.market.as_ref()], bump)]
    pub lp_vault: Box<Account<'info, NativeVault>>,
    #[account(mut, seeds = [MARGIN_VAULT, book.market.as_ref()], bump)]
    pub margin_vault: Box<Account<'info, NativeVault>>,
    #[account(mut, seeds = [FEE_VAULT, book.market.as_ref()], bump)]
    pub fee_vault: Box<Account<'info, NativeVault>>,
    /// CHECK: The user-margin PDA and has_one bind the owner to the funded ledger.
    pub owner: UncheckedAccount<'info>,
    #[account(mut)]
    pub rent_payer: Signer<'info>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
#[instruction(nonce: u64)]
pub struct FinishPosition<'info> {
    #[account(mut, seeds = [BOOK, book.market.as_ref()], bump)]
    pub book: Box<Account<'info, MarketBook>>,
    /// CHECK: read_mark checks ownership, discriminator and canonical market PDA.
    pub feed: UncheckedAccount<'info>,
    #[account(mut, seeds = [USER_MARGIN, book.market.as_ref(), owner.key().as_ref()], bump, has_one = owner)]
    pub user_margin: Box<Account<'info, UserMargin>>,
    #[account(mut, close = owner, seeds = [POSITION, user_margin.key().as_ref(), &nonce.to_le_bytes()], bump, has_one = user_margin)]
    pub position: Box<Account<'info, TradePosition>>,
    #[account(mut, seeds = [LP_VAULT, book.market.as_ref()], bump)]
    pub lp_vault: Box<Account<'info, NativeVault>>,
    #[account(mut, seeds = [MARGIN_VAULT, book.market.as_ref()], bump)]
    pub margin_vault: Box<Account<'info, NativeVault>>,
    #[account(mut, seeds = [FEE_VAULT, book.market.as_ref()], bump)]
    pub fee_vault: Box<Account<'info, NativeVault>>,
    /// CHECK: The user-margin PDA and has_one bind this rent recipient to the original signer.
    #[account(mut)]
    pub owner: UncheckedAccount<'info>,
    #[account(mut)]
    pub actor: Signer<'info>,
}

#[derive(Accounts)]
pub struct InitializeProfitPolicy<'info> {
    #[account(seeds = [CONFIG_SEED], bump = config.bump, has_one = admin, has_one = risk_authority)]
    pub config: Box<Account<'info, GlobalConfig>>,
    #[account(mut, seeds = [BOOK, book.market.as_ref()], bump, has_one = config)]
    pub book: Box<Account<'info, MarketBook>>,
    #[account(init, payer = admin, space = 8 + ProfitPolicy::INIT_SPACE, seeds = [PROFIT_POLICY, book.market.as_ref()], bump)]
    pub policy: Account<'info, ProfitPolicy>,
    #[account(mut)]
    pub admin: Signer<'info>,
    pub risk_authority: Signer<'info>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct OpenReservedPosition<'info> {
    pub trade: OpenPosition<'info>,
    #[account(seeds = [PROFIT_POLICY, trade.book.market.as_ref()], bump, constraint = policy.market == trade.book.market)]
    pub policy: Account<'info, ProfitPolicy>,
}

#[derive(Accounts)]
pub struct UpdateProfitPolicy<'info> {
    #[account(seeds=[CONFIG_SEED],bump=config.bump,has_one=admin,has_one=risk_authority)]
    pub config: Box<Account<'info,GlobalConfig>>,
    #[account(seeds=[BOOK,book.market.as_ref()],bump,has_one=config)]
    pub book: Box<Account<'info,MarketBook>>,
    #[account(mut,seeds=[PROFIT_POLICY,book.market.as_ref()],bump,constraint=policy.market==book.market)]
    pub policy: Account<'info,ProfitPolicy>,
    pub admin: Signer<'info>,
    pub risk_authority: Signer<'info>,
}

// OpenPosition already deserializes its instruction prefix for the nonce.
// Do not deserialize a second prefix in the enclosing Accounts struct.
// The permit PDA is derived from its stored generation; the handler binds
// that generation to BOTH the signed argument and the current SessionGrant.
#[derive(Accounts)]
pub struct OpenReservedDelegated<'info> {
    pub trade: OpenPosition<'info>,
    #[account(seeds=[PROFIT_POLICY,trade.book.market.as_ref()],bump,constraint=policy.market==trade.book.market)]
    pub policy: Account<'info,ProfitPolicy>,
    #[account(mut,seeds=[SESSION,trade.user_margin.key().as_ref()],bump,constraint=session.user_margin==trade.user_margin.key())]
    pub session: Account<'info,SessionGrant>,
    #[account(mut,seeds=[RESERVED_SESSION,trade.user_margin.key().as_ref(),&permit.generation.to_le_bytes()],bump,
        constraint=permit.user_margin==trade.user_margin.key())]
    pub permit: Account<'info,ReservedSession>,
    pub actor: Signer<'info>,
}

#[derive(Accounts)]
pub struct OpenDelegated<'info> {
    pub trade: OpenPosition<'info>,
    #[account(mut, seeds = [SESSION, trade.user_margin.key().as_ref()], bump, constraint = session.user_margin == trade.user_margin.key())]
    pub session: Account<'info, SessionGrant>,
    pub actor: Signer<'info>,
}

#[derive(Accounts)]
pub struct CloseDelegated<'info> {
    pub trade: FinishPosition<'info>,
    #[account(mut, seeds = [SESSION, trade.user_margin.key().as_ref()], bump, constraint = session.user_margin == trade.user_margin.key())]
    pub session: Account<'info, SessionGrant>,
}


#[cfg(test)]
mod quote_sequence_tests {
    use super::quote_sequence_allowed;

    #[test]
    fn accepts_monotonic_bounded_advance_without_overflow() {
        assert!(quote_sequence_allowed(10, 10));
        assert!(quote_sequence_allowed(10, 13));
        assert!(!quote_sequence_allowed(10, 14));
        assert!(!quote_sequence_allowed(11, 10));
        assert!(quote_sequence_allowed(u64::MAX - 3, u64::MAX));
        assert!(!quote_sequence_allowed(u64::MAX, 0));
    }
}
