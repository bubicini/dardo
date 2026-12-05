use anchor_lang::prelude::*;

pub mod instructions;
pub mod math;
pub mod risk;
pub mod state;

use instructions::markets::*;
use instructions::{custody::*, hybrid::*, hybrid_pair::*, hybrid_trade::*, oracle::*, session::*, trade::*};
use state::{
    custody::{CloseIntent, OpenIntent, TradeSide, ProfitLimits},
    hybrid::{HybridLimits, PairOrderTerms},
    oracle::{PriceUpdate, SourceNetwork},
};

declare_id!("GvLxkeuVj4ytT7YQEmRuAJqERcFqKmVWjiGKTk7oXEJM");

#[program]
pub mod adaptive_perps {
    use super::*;

    pub fn initialize_config(
        ctx: Context<InitializeConfig>,
        admin: Pubkey,
        risk_authority: Pubkey,
        max_leverage: u8,
    ) -> Result<()> {
        instructions::markets::initialize_config(ctx, admin, risk_authority, max_leverage)
    }

    pub fn propose_market(
        ctx: Context<ProposeMarket>,
        base_mint: Pubkey,
        version: u16,
    ) -> Result<()> {
        instructions::markets::propose_market(ctx, base_mint, version)
    }

    pub fn initialize_market_vaults(
        ctx: Context<InitializeMarketVaults>,
        max_leverage: u8,
        oracle: Pubkey,
    ) -> Result<()> {
        instructions::custody::initialize_market_vaults(ctx, max_leverage, oracle)
    }

    pub fn initialize_live_market(
        ctx: Context<InitializeLiveMarket>,
        max_leverage: u8,
        pool: Pubkey,
        source_program: Pubkey,
        publisher: Pubkey,
        created_at: i64,
        network: SourceNetwork,
    ) -> Result<()> {
        instructions::oracle::initialize_live_market(
            ctx,
            max_leverage,
            pool,
            source_program,
            publisher,
            created_at,
            network,
        )
    }

    pub fn update_price(ctx: Context<UpdatePrice>, update: PriceUpdate) -> Result<()> {
        instructions::oracle::update_price(ctx, update)
    }

    pub fn initialize_dual_source(ctx:Context<InitializeDualSource>,pool:Pubkey,source_program:Pubkey,publisher:Pubkey,
        created_at:i64,max_leverage:u8,max_disagreement_bps:u16,evidence_hash:[u8;32])->Result<()> {
        instructions::oracle::initialize_dual_source(ctx,pool,source_program,publisher,created_at,max_leverage,max_disagreement_bps,evidence_hash)
    }

    pub fn update_dual_price(ctx:Context<UpdateDualPrice>,first:PriceUpdate,second:PriceUpdate)->Result<()> {
        instructions::oracle::update_dual_price(ctx,first,second)
    }

    pub fn publish_fixture_price(
        ctx: Context<PublishFixturePrice>,
        sequence: u64,
        mark: u128,
    ) -> Result<()> {
        instructions::custody::publish_fixture_price(ctx, sequence, mark)
    }

    pub fn activate_market(ctx: Context<ActivateMarket>) -> Result<()> {
        instructions::custody::activate_market(ctx)
    }

    pub fn pause_market(ctx: Context<PauseMarket>) -> Result<()> {
        instructions::custody::pause_market(ctx)
    }

    pub fn initialize_user_margin(ctx: Context<InitializeUserMargin>) -> Result<()> {
        instructions::custody::initialize_user_margin(ctx)
    }

    pub fn initialize_lp_position(ctx: Context<InitializeLpPosition>) -> Result<()> {
        instructions::custody::initialize_lp_position(ctx)
    }

    pub fn deposit_margin(ctx: Context<ChangeMargin>, amount: u64) -> Result<()> {
        instructions::custody::deposit_margin(ctx, amount)
    }

    pub fn withdraw_margin(ctx: Context<ChangeMargin>, amount: u64) -> Result<()> {
        instructions::custody::withdraw_margin(ctx, amount)
    }

    pub fn deposit_lp(ctx: Context<ChangeLp>, amount: u64, min_shares: u64) -> Result<()> {
        instructions::custody::deposit_lp(ctx, amount, min_shares)
    }

    pub fn withdraw_lp(ctx: Context<ChangeLp>, shares: u64, min_assets: u64) -> Result<()> {
        instructions::custody::withdraw_lp(ctx, shares, min_assets)
    }

    pub fn open_position(
        ctx: Context<OpenPosition>,
        side: TradeSide,
        margin: u64,
        leverage: u8,
        intent: OpenIntent,
    ) -> Result<()> {
        instructions::trade::open_position(ctx, side, margin, leverage, intent)
    }

    pub fn initialize_profit_policy(
        ctx: Context<InitializeProfitPolicy>,
        limits: ProfitLimits,
    ) -> Result<()> {
        instructions::trade::initialize_profit_policy(ctx, limits)
    }

    pub fn open_reserved_position(
        ctx: Context<OpenReservedPosition>,
        side: TradeSide,
        margin: u64,
        leverage: u8,
        intent: OpenIntent,
        profit_reserve: u64,
    ) -> Result<()> {
        instructions::trade::open_reserved_position(ctx, side, margin, leverage, intent, profit_reserve)
    }

    pub fn close_position(
        ctx: Context<FinishPosition>,
        nonce: u64,
        intent: CloseIntent,
    ) -> Result<()> {
        instructions::trade::close_position(ctx, nonce, intent)
    }

    pub fn close_position_to_wallet(
        ctx: Context<FinishPosition>,
        nonce: u64,
        intent: CloseIntent,
    ) -> Result<()> {
        instructions::trade::close_position_to_wallet(ctx, nonce, intent)
    }

    pub fn initialize_session(ctx: Context<InitializeSession>) -> Result<()> {
        instructions::session::initialize_session(ctx)
    }

    pub fn authorize_session(
        ctx: Context<ManageSession>,
        expected_generation: u64,
        delegate: Pubkey,
        limits: SessionLimits,
    ) -> Result<()> {
        instructions::session::authorize_session(ctx, expected_generation, delegate, limits)
    }

    pub fn revoke_session(ctx: Context<ManageSession>, expected_generation: u64) -> Result<()> {
        instructions::session::revoke_session(ctx, expected_generation)
    }

    pub fn update_profit_policy(ctx: Context<UpdateProfitPolicy>, expected:ProfitLimits, limits:ProfitLimits) -> Result<()> {
        instructions::trade::update_profit_policy(ctx,expected,limits)
    }

    pub fn authorize_reserved_session(ctx:Context<AuthorizeReservedSession>, generation:u64,max_reserve:u64,budget:u64) -> Result<()> {
        instructions::session::authorize_reserved_session(ctx,generation,max_reserve,budget)
    }

    pub fn close_reserved_session(ctx:Context<CloseReservedSession>,generation:u64) -> Result<()> {
        instructions::session::close_reserved_session(ctx,generation)
    }

    pub fn open_reserved_delegated(ctx:Context<OpenReservedDelegated>,side:TradeSide,margin:u64,leverage:u8,intent:OpenIntent,profit_reserve:u64,generation:u64) -> Result<()> {
        instructions::trade::open_reserved_delegated(ctx,side,margin,leverage,intent,profit_reserve,generation)
    }

    pub fn open_delegated(
        ctx: Context<OpenDelegated>,
        side: TradeSide,
        margin: u64,
        leverage: u8,
        intent: OpenIntent,
        generation: u64,
    ) -> Result<()> {
        instructions::trade::open_delegated(ctx, side, margin, leverage, intent, generation)
    }

    pub fn close_delegated(
        ctx: Context<CloseDelegated>,
        nonce: u64,
        intent: CloseIntent,
        generation: u64,
    ) -> Result<()> {
        instructions::trade::close_delegated(ctx, nonce, intent, generation)
    }

    pub fn settle_position(ctx: Context<FinishPosition>, nonce: u64) -> Result<()> {
        instructions::trade::settle_position(ctx, nonce)
    }

    // Additive H2 candidate. Existing market books, positions and vaults are unchanged.
    pub fn initialize_hybrid_master(ctx: Context<InitializeHybridMaster>, initial_capital: u64, protected_floor: u64) -> Result<()> {
        instructions::hybrid::initialize_hybrid_master(ctx, initial_capital, protected_floor)
    }

    pub fn fund_hybrid_master(ctx: Context<FundHybridMaster>, amount: u64) -> Result<()> {
        instructions::hybrid::fund_hybrid_master(ctx, amount)
    }

    pub fn withdraw_hybrid_master(ctx: Context<WithdrawHybridMaster>, amount: u64) -> Result<()> {
        instructions::hybrid::withdraw_hybrid_master(ctx, amount)
    }

    pub fn initialize_hybrid_bucket(ctx: Context<InitializeHybridBucket>, limits: HybridLimits) -> Result<()> {
        instructions::hybrid::initialize_hybrid_bucket(ctx, limits)
    }

    pub fn stage_hybrid_risk_v2(ctx: Context<StageHybridRiskV2>, evidence_hash:[u8;32], stress_position_notional:u64, stress_gross_oi:u64, expires_at_slot:u64) -> Result<()> {
        instructions::hybrid_trade::stage_hybrid_risk_v2(ctx,evidence_hash,stress_position_notional,stress_gross_oi,expires_at_slot)
    }

    pub fn activate_hybrid_risk_v2(ctx: Context<ActivateHybridRiskV2>) -> Result<()> {
        instructions::hybrid_trade::activate_hybrid_risk_v2(ctx)
    }

    pub fn renew_hybrid_risk_v2(ctx: Context<ActivateHybridRiskV2>) -> Result<()> {
        instructions::hybrid_trade::renew_hybrid_risk_v2(ctx)
    }

    pub fn expand_hybrid_risk_v2(ctx:Context<ExpandHybridRiskV2>,expected_digest:[u8;32],expected_expiry:u64,
        new_digest:[u8;32],new_limits:ProfitLimits,stress_position_notional:u64,stress_gross_oi:u64,expires_at_slot:u64)->Result<()> {
        instructions::hybrid_trade::expand_hybrid_risk_v2(ctx,expected_digest,expected_expiry,new_digest,new_limits,
            stress_position_notional,stress_gross_oi,expires_at_slot)
    }

    pub fn authorize_hybrid_single_source(ctx:Context<AuthorizeHybridSingleSource>,expected_digest:[u8;32],expected_expiry:u64,
        new_digest:[u8;32],limits:ProfitLimits,stress_position_notional:u64,stress_gross_oi:u64,expires_at_slot:u64)->Result<()> {
        instructions::hybrid_trade::authorize_hybrid_single_source(ctx,expected_digest,expected_expiry,new_digest,limits,
            stress_position_notional,stress_gross_oi,expires_at_slot)
    }

    pub fn activate_hybrid_bucket(ctx: Context<ActivateHybridBucket>, limits: ProfitLimits) -> Result<()> {
        instructions::hybrid_trade::activate_hybrid_bucket(ctx, limits)
    }

    pub fn pause_hybrid_bucket(ctx: Context<PauseHybridBucket>) -> Result<()> {
        instructions::hybrid_trade::pause_hybrid_bucket(ctx)
    }

    pub fn initialize_hybrid_trader(ctx: Context<InitializeHybridTrader>) -> Result<()> {
        instructions::hybrid_trade::initialize_hybrid_trader(ctx)
    }

    pub fn open_hybrid_position(ctx: Context<OpenHybridPosition>, side: TradeSide, margin: u64, leverage: u8, intent: OpenIntent, profit_reserve: u64) -> Result<()> {
        instructions::hybrid_trade::open_hybrid_position(ctx, side, margin, leverage, intent, profit_reserve)
    }

    pub fn close_hybrid_position(ctx: Context<FinishHybridPosition>, nonce: u64, intent: CloseIntent) -> Result<()> {
        instructions::hybrid_trade::close_hybrid_position(ctx, nonce, intent)
    }

    pub fn settle_hybrid_position(ctx: Context<FinishHybridPosition>, nonce: u64) -> Result<()> {
        instructions::hybrid_trade::settle_hybrid_position(ctx, nonce)
    }

    pub fn place_hybrid_order(ctx: Context<PlaceHybridOrder>, terms: PairOrderTerms) -> Result<()> {
        instructions::hybrid_pair::place_hybrid_order(ctx, terms)
    }

    pub fn cancel_hybrid_order(ctx: Context<CancelHybridOrder>) -> Result<()> {
        instructions::hybrid_pair::cancel_hybrid_order(ctx)
    }

    pub fn fill_hybrid_order(ctx: Context<FillHybridOrder>, intent: OpenIntent, expected_cap: u64, accept_co_close: bool) -> Result<()> {
        instructions::hybrid_pair::fill_hybrid_order(ctx, intent, expected_cap, accept_co_close)
    }

    pub fn fill_hybrid_order_partial(ctx: Context<FillHybridOrder>, intent: OpenIntent, expected_cap: u64, accept_co_close: bool, fill_notional:u64) -> Result<()> {
        instructions::hybrid_pair::fill_hybrid_order_partial(ctx, intent, expected_cap, accept_co_close, fill_notional)
    }

    pub fn close_hybrid_pair(ctx: Context<FinishHybridPair>, intent: CloseIntent) -> Result<()> {
        instructions::hybrid_pair::close_hybrid_pair(ctx, intent)
    }

    pub fn settle_hybrid_pair(ctx: Context<FinishHybridPair>) -> Result<()> {
        instructions::hybrid_pair::settle_hybrid_pair(ctx)
    }

    pub fn initialize_probe(ctx: Context<InitializeProbe>) -> Result<()> {
        ctx.accounts.probe.authority = ctx.accounts.authority.key();
        ctx.accounts.probe.value = 1;
        Ok(())
    }

    pub fn increment_probe(ctx: Context<IncrementProbe>) -> Result<()> {
        let probe = &mut ctx.accounts.probe;
        probe.value = probe.value.checked_add(1).ok_or(ProbeError::Overflow)?;
        Ok(())
    }
}

#[derive(Accounts)]
pub struct InitializeProbe<'info> {
    #[account(
        init,
        payer = authority,
        space = 8 + Probe::INIT_SPACE,
        seeds = [b"bootstrap-probe", authority.key().as_ref()],
        bump
    )]
    pub probe: Account<'info, Probe>,
    #[account(mut)]
    pub authority: Signer<'info>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct IncrementProbe<'info> {
    #[account(mut, has_one = authority)]
    pub probe: Account<'info, Probe>,
    pub authority: Signer<'info>,
}

#[account]
#[derive(InitSpace)]
pub struct Probe {
    pub authority: Pubkey,
    pub value: u64,
}

#[error_code]
pub enum ProbeError {
    #[msg("The probe counter cannot increase further")]
    Overflow,
}
