use anchor_lang::prelude::*;

use super::custody::add;
use crate::{
    math::pnl::{MAX_NOTIONAL, MIN_MARGIN},
    state::custody::{UserMargin, USER_MARGIN},
};

pub const SESSION: &[u8] = b"session";
pub const RESERVED_SESSION: &[u8] = b"reserved-session";

#[account]
#[derive(InitSpace)]
pub struct ReservedSession {
    pub user_margin: Pubkey,
    pub generation: u64,
    pub max_reserve: u64,
    pub budget: u64,
    pub spent: u64,
}

pub fn authorize_reserved_session(ctx: Context<AuthorizeReservedSession>, generation: u64, max_reserve: u64, budget: u64) -> Result<()> {
    let session = &ctx.accounts.session;
    require!(session.active && session.generation == generation && session.limits.allow_open, SessionError::WrongGeneration);
    require!(Clock::get()?.slot < session.limits.expires_at_slot, SessionError::Expired);
    require!(max_reserve > 0 && budget >= max_reserve, SessionError::Limit);
    ctx.accounts.permit.set_inner(ReservedSession {user_margin:ctx.accounts.user_margin.key(), generation, max_reserve, budget, spent:0});
    Ok(())
}

pub fn close_reserved_session(ctx: Context<CloseReservedSession>, generation: u64) -> Result<()> {
    let session = &ctx.accounts.session;
    require!(session.generation != generation || !session.active || Clock::get()?.slot >= session.limits.expires_at_slot,
        SessionError::WrongGeneration);
    Ok(())
}

#[derive(Accounts)]
#[instruction(generation:u64)]
pub struct AuthorizeReservedSession<'info> {
    #[account(seeds=[USER_MARGIN,user_margin.market.as_ref(),owner.key().as_ref()], bump, has_one=owner)]
    pub user_margin: Account<'info,UserMargin>,
    #[account(seeds=[SESSION,user_margin.key().as_ref()], bump, has_one=user_margin)]
    pub session: Account<'info,SessionGrant>,
    #[account(init,payer=owner,space=8+ReservedSession::INIT_SPACE,seeds=[RESERVED_SESSION,user_margin.key().as_ref(),&generation.to_le_bytes()],bump)]
    pub permit: Account<'info,ReservedSession>,
    #[account(mut)]
    pub owner: Signer<'info>,
    pub system_program: Program<'info,System>,
}

#[derive(Accounts)]
#[instruction(generation:u64)]
pub struct CloseReservedSession<'info> {
    #[account(seeds=[USER_MARGIN,user_margin.market.as_ref(),owner.key().as_ref()],bump,has_one=owner)]
    pub user_margin: Account<'info,UserMargin>,
    #[account(seeds=[SESSION,user_margin.key().as_ref()],bump,has_one=user_margin)]
    pub session: Account<'info,SessionGrant>,
    #[account(mut,close=owner,seeds=[RESERVED_SESSION,user_margin.key().as_ref(),&generation.to_le_bytes()],bump,has_one=user_margin,constraint=permit.generation==generation)]
    pub permit: Account<'info,ReservedSession>,
    #[account(mut)]
    pub owner: Signer<'info>,
}

const MAX_SESSION_SLOTS: u64 = 216_000;

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, InitSpace)]
pub struct SessionLimits {
    pub expires_at_slot: u64,
    pub max_margin: u64,
    pub max_notional: u64,
    pub max_leverage: u8,
    pub budget: u64,
    pub max_orders: u32,
    pub allow_open: bool,
    pub allow_close: bool,
}

#[account]
#[derive(InitSpace)]
pub struct SessionGrant {
    pub user_margin: Pubkey,
    pub delegate: Pubkey,
    pub generation: u64,
    pub spent: u64,
    pub orders: u32,
    pub active: bool,
    pub limits: SessionLimits,
}

impl SessionGrant {
    pub fn consume(
        &mut self,
        actor: Pubkey,
        generation: u64,
        margin: u64,
        notional: u64,
        leverage: u8,
        opening_debit: Option<u64>,
    ) -> Result<()> {
        require!(
            self.active && self.generation == generation,
            SessionError::WrongGeneration
        );
        require_keys_eq!(self.delegate, actor, SessionError::WrongDelegate);
        require!(
            Clock::get()?.slot < self.limits.expires_at_slot,
            SessionError::Expired
        );
        let allowed = if opening_debit.is_some() {
            self.limits.allow_open
        } else {
            self.limits.allow_close
        };
        require!(allowed, SessionError::Scope);
        require!(
            margin <= self.limits.max_margin
                && notional <= self.limits.max_notional
                && leverage <= self.limits.max_leverage,
            SessionError::Limit
        );
        require!(
            self.orders < self.limits.max_orders,
            SessionError::OrderLimit
        );
        let spend = add(self.spent, opening_debit.unwrap_or(0))?;
        require!(spend <= self.limits.budget, SessionError::Budget);
        self.spent = spend;
        self.orders += 1;
        Ok(())
    }
}

pub fn initialize_session(ctx: Context<InitializeSession>) -> Result<()> {
    ctx.accounts.session.user_margin = ctx.accounts.user_margin.key();
    Ok(())
}

pub fn authorize_session(
    ctx: Context<ManageSession>,
    expected_generation: u64,
    delegate: Pubkey,
    limits: SessionLimits,
) -> Result<()> {
    let owner = ctx.accounts.owner.key();
    require!(
        delegate != Pubkey::default() && delegate != owner,
        SessionError::WrongDelegate
    );
    let slot = Clock::get()?.slot;
    require!(
        limits.expires_at_slot > slot && limits.expires_at_slot <= add(slot, MAX_SESSION_SLOTS)?,
        SessionError::Expired
    );
    require!(
        (MIN_MARGIN..=MAX_NOTIONAL).contains(&limits.max_margin)
            && (limits.max_margin..=MAX_NOTIONAL).contains(&limits.max_notional)
            && (1..=100).contains(&limits.max_leverage)
            && limits.max_orders > 0
            && (limits.allow_open || limits.allow_close)
            && (!limits.allow_open || limits.budget >= limits.max_margin),
        SessionError::Limit
    );
    let session = &mut ctx.accounts.session;
    require!(
        session.generation == expected_generation,
        SessionError::WrongGeneration
    );
    session.generation = add(session.generation, 1)?;
    session.delegate = delegate;
    session.limits = limits;
    session.spent = 0;
    session.orders = 0;
    session.active = true;
    emit!(SessionChanged {
        user_margin: session.user_margin,
        owner,
        delegate,
        generation: session.generation,
        active: true,
    });
    Ok(())
}

pub fn revoke_session(ctx: Context<ManageSession>, expected_generation: u64) -> Result<()> {
    let session = &mut ctx.accounts.session;
    require!(
        session.generation == expected_generation,
        SessionError::WrongGeneration
    );
    session.generation = add(session.generation, 1)?;
    session.active = false;
    emit!(SessionChanged {
        user_margin: session.user_margin,
        owner: ctx.accounts.owner.key(),
        delegate: session.delegate,
        generation: session.generation,
        active: false,
    });
    Ok(())
}

#[derive(Accounts)]
pub struct InitializeSession<'info> {
    #[account(seeds = [USER_MARGIN, user_margin.market.as_ref(), owner.key().as_ref()], bump, has_one = owner)]
    pub user_margin: Account<'info, UserMargin>,
    #[account(init, payer = owner, space = 8 + SessionGrant::INIT_SPACE, seeds = [SESSION, user_margin.key().as_ref()], bump)]
    pub session: Account<'info, SessionGrant>,
    #[account(mut)]
    pub owner: Signer<'info>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct ManageSession<'info> {
    #[account(seeds = [USER_MARGIN, user_margin.market.as_ref(), owner.key().as_ref()], bump, has_one = owner)]
    pub user_margin: Account<'info, UserMargin>,
    #[account(mut, seeds = [SESSION, user_margin.key().as_ref()], bump, has_one = user_margin)]
    pub session: Account<'info, SessionGrant>,
    pub owner: Signer<'info>,
}

#[event]
pub struct SessionChanged {
    pub user_margin: Pubkey,
    pub owner: Pubkey,
    pub delegate: Pubkey,
    pub generation: u64,
    pub active: bool,
}

#[error_code(offset = 6500)]
pub enum SessionError {
    #[msg("Session generation is inactive or does not match")]
    WrongGeneration,
    #[msg("The signer is not the authorized session delegate")]
    WrongDelegate,
    #[msg("The session deadline is invalid or expired")]
    Expired,
    #[msg("The session does not allow this action")]
    Scope,
    #[msg("The trade exceeds the session per-order limits")]
    Limit,
    #[msg("The session order count is exhausted")]
    OrderLimit,
    #[msg("The session spending budget is exhausted")]
    Budget,
}
