use anchor_lang::prelude::*;

use super::custody::{add, map_math, move_from_vault, require_backing, sub, CustodyError};
use super::oracle::{read_mark, UsableMark};
use super::session::{SessionGrant, SESSION};
use crate::{
    math::{
        self,
        pnl::{Position, Reason, Side},
    },
    risk::{leverage_limit, MarketRisk},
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
    process_open(
        ctx.accounts,
        side,
        margin,
        leverage,
        intent,
        None,
        ctx.remaining_accounts.first(),
    )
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
        ctx.remaining_accounts.first(),
    )
}

fn process_open(
    accounts: &mut OpenPosition<'_>,
    side: TradeSide,
    margin: u64,
    leverage: u8,
    intent: OpenIntent,
    delegated: Option<(&mut SessionGrant, u64, Pubkey)>,
    pilot_budget: Option<&AccountInfo>,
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
    require!(book.active, CustodyError::MarketPaused);
    require!(
        user_margin.next_nonce == intent.nonce,
        CustodyError::WrongNonce
    );
    let priced = signed_mark(
        feed,
        book.market,
        intent.sequence,
        intent.expires_at_slot,
        true,
    )?;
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

    let quote =
        Position::new(margin, leverage, mark, side.into(), book.terms.into()).map_err(map_math)?;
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

    if priced.pilot {
        priced.require_independent_actor(owner.key())?;
        super::pilot::admit(
            pilot_budget,
            book,
            config.max_leverage,
            leverage,
            priced.volatility_bps,
            quote.reserve(),
        )?;
    } else {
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
        require!(
            leverage <= leverage_limit(risk, side.into(), quote.notional(), quote.reserve()),
            CustodyError::RiskLimit
        );
    }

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
        terms: book.terms,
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
    let accounts = ctx.accounts;
    require_keys_eq!(
        accounts.owner.key(),
        accounts.actor.key(),
        CustodyError::WrongAuthority
    );
    let priced = signed_mark(
        &accounts.feed,
        accounts.book.market,
        intent.sequence,
        intent.expires_at_slot,
        false,
    )?;
    finish(
        accounts,
        priced,
        false,
        intent.min_payout,
        ctx.remaining_accounts.first(),
    )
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
        intent.sequence,
        intent.expires_at_slot,
        false,
    )?;
    finish(
        trade,
        priced,
        false,
        intent.min_payout,
        ctx.remaining_accounts.first(),
    )
}

pub fn settle_position(ctx: Context<FinishPosition>, _nonce: u64) -> Result<()> {
    let priced = read_mark(
        &ctx.accounts.feed,
        ctx.accounts.book.market,
        &Clock::get()?,
        false,
    )?;
    finish(
        ctx.accounts,
        priced,
        true,
        0,
        ctx.remaining_accounts.first(),
    )
}

fn finish(
    accounts: &mut FinishPosition<'_>,
    priced: UsableMark,
    permissionless: bool,
    min_payout: u64,
    pilot_budget: Option<&AccountInfo>,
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
    priced.require_independent_actor(actor.key())?;
    verify_vaults(book, lp_vault, margin_vault, fee_vault)?;
    let original = Position::new(
        position.margin,
        position.leverage,
        position.entry,
        position.side.into(),
        position.terms.into(),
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
    if priced.pilot {
        super::pilot::charge(
            pilot_budget,
            book,
            position.reserve,
            if quote.pnl > 0 { pnl_amount } else { 0 },
        )?;
    }
    book.reserved = sub(book.reserved, position.reserve)?;
    let oi = directional_oi(book, position.side.into());
    *oi = sub(*oi, position.notional)?;
    user_margin.locked = sub(user_margin.locked, position.margin)?;
    user_margin.free = add(user_margin.free, quote.payout)?;
    book.total_locked = sub(book.total_locked, position.margin)?;
    book.total_free = add(book.total_free, quote.payout)?;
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

fn signed_mark(
    feed: &AccountInfo,
    market: Pubkey,
    sequence: u64,
    deadline: u64,
    opening: bool,
) -> Result<UsableMark> {
    let clock = Clock::get()?;
    require!(clock.slot <= deadline, CustodyError::QuoteExpired);
    let priced = read_mark(feed, market, &clock, opening)?;
    require!(priced.sequence == sequence, CustodyError::WrongSequence);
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
