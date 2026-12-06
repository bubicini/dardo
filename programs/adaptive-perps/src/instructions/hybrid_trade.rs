//! H2.1 independent positions, backed in full by the shared native SOL vault.
//! Pair/matching instructions are a later gate; no credit for opposite OI.
use anchor_lang::{prelude::*, system_program};
use crate::{
    math::{self, pnl::{Position, Reason}},
    risk::{adaptive_allowed, adaptive_allowed_v2_candidate, valid_profit_limits, valid_v2_stage, MarketRisk, V2Evidence},
    state::{GlobalConfig,Market,MARKET_SEED,MARKET_VERSION,SOL_QUOTE,CONFIG_SEED,custody::*,hybrid::*,oracle::{SourceConfig,SourceNetwork,SOURCE_CONFIG}},
};
use super::{
    custody::{add, sub, map_math, CustodyError},
    hybrid::{enabled, verify_master, HybridError},
    oracle::{read_mark, devnet_pilot_market, devnet_pilot_limits, UsableMark},
};

pub(super) const MIN_MARGIN: u64 = 10_000_000;
pub(super) const TERMS: TradeTerms = TradeTerms { cap: 0, open_bps: 6, close_bps: 6, ko_bps: 8500, reward_cap: 0 };

pub(super) fn backed(account: &AccountInfo, liability: u64) -> Result<()> {
    let rent = Rent::get()?.minimum_balance(account.data_len());
    require!(account.lamports().checked_sub(rent).is_some_and(|x| x >= liability), HybridError::Insolvent);
    Ok(())
}
pub(super) fn move_sol<'info>(from: &AccountInfo<'info>, to: &AccountInfo<'info>, amount: u64) -> Result<()> {
    if amount == 0 { return Ok(()); }
    require_keys_neq!(*from.key, *to.key, CustodyError::InvalidDestination);
    backed(from, amount)?;
    // All debited accounts are typed, program-owned PDA vaults.
    from.sub_lamports(amount)?;
    to.add_lamports(amount)?;
    Ok(())
}
pub(super) fn transfer_in<'info>(owner:&Signer<'info>,system:&Program<'info,System>,to:AccountInfo<'info>,amount:u64)->Result<()> {
    if amount==0{return Ok(());}
    system_program::transfer(CpiContext::new(system.to_account_info(),system_program::Transfer{
        from:owner.to_account_info(),to
    }),amount)
}
pub(super) fn verify(master: &Account<HybridMasterVault>, margin: &Account<HybridMarginVault>,
    treasury: &Account<HybridTreasury>, bucket: &Account<HybridMarketBucket>) -> Result<()> {
    verify_master(master)?;
    require!(master.free_capacity().is_some() && bucket.reserved <= master.reserved &&
        bucket.paired_notional <= bucket.long_oi && bucket.paired_notional <= bucket.short_oi, HybridError::ProtectedCapacity);
    backed(&margin.to_account_info(), margin.locked)?;
    backed(&treasury.to_account_info(), treasury.accrued)
}
pub(super) fn priced(feed: &AccountInfo, book: &MarketBook, opening: bool, intent: Option<(u64,u64)>) -> Result<UsableMark> {
    let clock = Clock::get()?;
    let p = read_mark(feed, book.market, &clock, opening, book.max_leverage)?;
    if let Some((sequence, deadline)) = intent {
        require!(clock.slot <= deadline, CustodyError::QuoteExpired);
        require!(p.sequence.checked_sub(sequence).is_some_and(|d| d <= 3), CustodyError::WrongSequence);
    }
    Ok(p)
}
pub(super) fn policy_fits(bucket: &HybridMarketBucket, p: &ProfitLimits) -> bool {
    let b = &bucket.limits;
    valid_profit_limits(p) && p.max_position_notional <= b.max_position_notional &&
        p.max_position_reserve <= b.max_position_reserve && p.max_total_reserved <= b.max_total_reserved &&
        p.max_gross_oi <= b.max_gross_oi && p.max_skew <= b.max_skew && p.max_leverage <= b.max_leverage
}

// The original TROLL-only feature remains unchanged. Only the explicit
// release-scaling feature can consume V2 on a canonical dual-feed market.
fn v2_market_allowed(book:&MarketBook)->bool {
    devnet_pilot_market(book.market) ||
        (cfg!(feature="hybrid-release-scaling-candidate") && book.max_leverage>10)
}
fn v2_source_allowed(book:&MarketBook,p:&UsableMark)->bool {
    if devnet_pilot_market(book.market) { p.is_live() && !p.is_dual() }
    else { cfg!(feature="hybrid-release-scaling-candidate") && book.max_leverage>10 && p.is_dual() }
}
fn v2_limits_allowed(book:&MarketBook,l:&ProfitLimits)->bool {
    !devnet_pilot_market(book.market) || devnet_pilot_limits(l)
}

/// Stage an immutable V2 proposal for review only. Does not activate V2,
/// modify V1, move vault funds, or grant permission to open.
pub fn stage_hybrid_risk_v2(ctx: Context<StageHybridRiskV2>, evidence_hash:[u8;32],
    stress_position_notional:u64, stress_gross_oi:u64, expires_at_slot:u64) -> Result<()> {
    enabled()?;
    require!(cfg!(feature="hybrid-risk-v2-candidate"),HybridError::CandidateDisabled);
    let a=ctx.accounts;
    verify_master(&a.master)?;
    require!(v2_market_allowed(&a.book) && a.book.terms.cap==HYBRID_EXCLUSIVE_CAP &&
        !a.book.active && a.book.reserved==0 && a.book.total_locked==0 && a.book.long_oi==0 && a.book.short_oi==0 &&
        a.bucket.active && a.bucket.reserved==0 && a.bucket.long_oi==0 && a.bucket.short_oi==0 &&
        a.bucket.paired_notional==0 && a.master.reserved==0 &&
        a.master.free_capacity().is_some(),HybridError::InvalidLimits);
    require_keys_neq!(a.admin.key(),a.risk_authority.key(),HybridError::InvalidLimits);
    let l=a.policy.limits;
    let slot=Clock::get()?.slot;
    require!(policy_fits(&a.bucket,&l) && v2_limits_allowed(&a.book,&l) &&
        l.max_leverage<=a.config.max_leverage.min(a.book.max_leverage) &&
        valid_v2_stage(&l,stress_position_notional,stress_gross_oi,evidence_hash,slot,expires_at_slot),
        HybridError::InvalidLimits);
    a.stage.set_inner(HybridRiskV2Stage{bucket:a.bucket.key(),v1_policy:a.policy.key(),v1_limits:l,
        evidence_hash,stress_position_notional,stress_gross_oi,staged_at_slot:slot,expires_at_slot,
        version:HYBRID_RISK_POLICY_VERSION_V2,bump:ctx.bumps.stage});
    Ok(())
}

// Keep the canonical V1 account prefix and discriminator. The mandatory
// tail selects V2 for ALL entry routes; no optional account or fallback
// can bypass an activated stress budget. Closing paths don't read policy.
const POLICY_V1_SIZE:usize=8+HybridRiskPolicy::INIT_SPACE;
const POLICY_V2_TAIL_SIZE:usize=64;
const POLICY_V2_MAGIC:&[u8;8]=b"DARDOV2!";
const POLICY_SINGLE_MAGIC:&[u8;8]=b"DARDOS1!";
pub(super) fn entry_v2(policy:&Account<HybridRiskPolicy>,book:&MarketBook,p:&UsableMark)->Result<Option<(V2Evidence,bool)>>{
    let info=policy.to_account_info();
    let data=info.try_borrow_data()?;
    if data.len()==POLICY_V1_SIZE{return Ok(None);}
    require!(cfg!(feature="hybrid-risk-v2-execution-candidate") &&
        data.len()==POLICY_V1_SIZE+POLICY_V2_TAIL_SIZE,HybridError::InvalidLimits);
    let tail=&data[POLICY_V1_SIZE..];
    let single=&tail[..8]==POLICY_SINGLE_MAGIC;
    if single {
        require!(cfg!(feature="hybrid-single-source-candidate") && !devnet_pilot_market(book.market) &&
            book.max_leverage<=10 && p.is_live() && !p.is_dual(),HybridError::InvalidLimits);
    } else {
        require!(&tail[..8]==POLICY_V2_MAGIC && v2_market_allowed(book) && v2_source_allowed(book,p),HybridError::InvalidLimits);
    }
    let digest:[u8;32]=tail[8..40].try_into().map_err(|_|error!(HybridError::InvalidLimits))?;
    let n=u64::from_le_bytes(tail[40..48].try_into().map_err(|_|error!(HybridError::InvalidLimits))?);
    let g=u64::from_le_bytes(tail[48..56].try_into().map_err(|_|error!(HybridError::InvalidLimits))?);
    let expiry=u64::from_le_bytes(tail[56..64].try_into().map_err(|_|error!(HybridError::InvalidLimits))?);
    require!(valid_v2_stage(&policy.limits,n,g,digest,Clock::get()?.slot,expiry),HybridError::InvalidLimits);
    // Caller has already obtained an authenticated, usable Active mark.
    // This is NOT proof of economically independent sources; retain source cap.
    // A live depth haircut is additional to the reviewed stress budget.
    // This is a candidate heuristic, not a verified manipulation-cost bound.
    Ok(Some((V2Evidence{mark_integrity:true,
        stress_position_notional:if single {n.min(p.depth)} else {n},
        stress_gross_oi:if single {g.min(p.depth.saturating_mul(2))} else {g}},single)))
}

/// Explicit one-way candidate activation, only after dual governance review.
/// Existing close/cancel/settle routes do not depend on the extension.
pub fn activate_hybrid_risk_v2(ctx: Context<ActivateHybridRiskV2>) -> Result<()> {
    apply_hybrid_risk_v2(ctx,false)
}

/// Renew only after expiry, with a freshly staged immutable digest and flat
/// exposure. An irreversible bucket pause cannot be undone by renewal.
pub fn renew_hybrid_risk_v2(ctx: Context<ActivateHybridRiskV2>) -> Result<()> {
    apply_hybrid_risk_v2(ctx,true)
}

fn apply_hybrid_risk_v2(ctx: Context<ActivateHybridRiskV2>,renew:bool) -> Result<()> {
    enabled()?;
    require!(cfg!(feature="hybrid-risk-v2-execution-candidate"),HybridError::CandidateDisabled);
    let a=ctx.accounts;
    verify_master(&a.master)?;
    require_keys_neq!(a.admin.key(),a.risk_authority.key(),HybridError::InvalidLimits);
    require!(v2_market_allowed(&a.book) && a.book.terms.cap==HYBRID_EXCLUSIVE_CAP &&
        !a.book.active && a.book.reserved==0 && a.book.total_locked==0 && a.book.long_oi==0 && a.book.short_oi==0 &&
        a.bucket.active && a.bucket.reserved==0 && a.bucket.long_oi==0 && a.bucket.short_oi==0 &&
        a.bucket.paired_notional==0 && a.master.reserved==0 && a.master.free_capacity().is_some(),HybridError::InvalidLimits);
    let stage=&a.stage;
    let limits=a.policy.limits;
    let slot=Clock::get()?.slot;
    require!(stage.version==HYBRID_RISK_POLICY_VERSION_V2 && stage.v1_limits==limits &&
        stage.staged_at_slot<=slot && policy_fits(&a.bucket,&limits) && v2_limits_allowed(&a.book,&limits) &&
        limits.max_leverage<=a.config.max_leverage.min(a.book.max_leverage) &&
        valid_v2_stage(&limits,stage.stress_position_notional,stage.stress_gross_oi,stage.evidence_hash,slot,stage.expires_at_slot),
        HybridError::InvalidLimits);
    let p=priced(&a.feed.to_account_info(),&a.book,true,None)?;
    require!(v2_source_allowed(&a.book,&p) && p.depth>=limits.min_depth && p.age>=limits.min_age,CustodyError::RiskLimit);
    let info=a.policy.to_account_info();
    let size=POLICY_V1_SIZE+POLICY_V2_TAIL_SIZE;
    if renew {
        require!(info.data_len()==size,HybridError::InvalidLimits);
        let data=info.try_borrow_data()?;
        let tail=&data[POLICY_V1_SIZE..];
        require!(&tail[..8]==POLICY_V2_MAGIC,HybridError::InvalidLimits);
        let old_digest:[u8;32]=tail[8..40].try_into().map_err(|_|error!(HybridError::InvalidLimits))?;
        let old_n=u64::from_le_bytes(tail[40..48].try_into().map_err(|_|error!(HybridError::InvalidLimits))?);
        let old_g=u64::from_le_bytes(tail[48..56].try_into().map_err(|_|error!(HybridError::InvalidLimits))?);
        let old_expiry=u64::from_le_bytes(tail[56..64].try_into().map_err(|_|error!(HybridError::InvalidLimits))?);
        require!(old_expiry.checked_sub(1).is_some_and(|prior|
            valid_v2_stage(&limits,old_n,old_g,old_digest,prior,old_expiry)) &&
            slot>=old_expiry && stage.staged_at_slot>old_expiry &&
            stage.evidence_hash!=old_digest,HybridError::InvalidLimits);
    } else {
        require!(info.data_len()==POLICY_V1_SIZE,HybridError::InvalidLimits);
        let rent=Rent::get()?.minimum_balance(size);
        transfer_in(&a.admin,&a.system_program,info.clone(),rent.saturating_sub(info.lamports()))?;
        #[allow(deprecated)]
        info.realloc(size,false)?;
    }
    let mut data=info.try_borrow_mut_data()?;
    let tail=&mut data[POLICY_V1_SIZE..];
    tail[..8].copy_from_slice(POLICY_V2_MAGIC);
    tail[8..40].copy_from_slice(&stage.evidence_hash);
    tail[40..48].copy_from_slice(&stage.stress_position_notional.to_le_bytes());
    tail[48..56].copy_from_slice(&stage.stress_gross_oi.to_le_bytes());
    tail[56..64].copy_from_slice(&stage.expires_at_slot.to_le_bytes());
    Ok(())
}

/// Monotonic exposure/reserve capacity increase, atomic with a fresh V2
/// evidence commitment. No modification of any position, order, vault,
/// oracle, market cap or settlement term. Neither signer alone may expand.
pub fn expand_hybrid_risk_v2(ctx:Context<ExpandHybridRiskV2>, expected_digest:[u8;32],
    expected_expiry:u64,new_digest:[u8;32],new_limits:ProfitLimits,
    stress_position_notional:u64,stress_gross_oi:u64,expires_at_slot:u64)->Result<()> {
    enabled()?;
    require!(cfg!(feature="hybrid-release-scaling-candidate"),HybridError::CandidateDisabled);
    let a=ctx.accounts;
    verify_master(&a.master)?;
    require_keys_neq!(a.admin.key(),a.risk_authority.key(),HybridError::InvalidLimits);
    require!(v2_market_allowed(&a.book) && a.bucket.active &&
        a.book.terms.cap==HYBRID_EXCLUSIVE_CAP && !a.book.active &&
        a.book.reserved==0 && a.book.total_locked==0 && a.book.long_oi==0 && a.book.short_oi==0 &&
        a.bucket.reserved<=a.master.reserved && a.bucket.paired_notional<=a.bucket.long_oi &&
        a.bucket.paired_notional<=a.bucket.short_oi,HybridError::InvalidLimits);
    let old=a.policy.limits;
    let l=new_limits;
    let b=a.bucket.limits;
    // Preserve all existing risk gates and make only the amount ceilings
    // monotonic. Resting orders are not included in OI; their immutable
    // terms stay valid and are checked against the new policy at fill.
    require!(policy_fits(&a.bucket,&old) && v2_limits_allowed(&a.book,&l) &&
        valid_profit_limits(&l) && l.min_depth==old.min_depth && l.min_age==old.min_age &&
        l.max_volatility_bps==old.max_volatility_bps && l.max_leverage==old.max_leverage &&
        l.utilization_bps==old.utilization_bps &&
        l.max_position_notional>=old.max_position_notional && l.max_position_reserve>=old.max_position_reserve &&
        l.max_total_reserved>=old.max_total_reserved && l.max_gross_oi>=old.max_gross_oi && l.max_skew>=old.max_skew,
        HybridError::InvalidLimits);
    let next=HybridLimits{
        max_position_notional:b.max_position_notional.max(l.max_position_notional),
        max_position_reserve:b.max_position_reserve.max(l.max_position_reserve),
        max_total_reserved:b.max_total_reserved.max(l.max_total_reserved),
        max_gross_oi:b.max_gross_oi.max(l.max_gross_oi),
        max_skew:b.max_skew.max(l.max_skew),max_leverage:b.max_leverage};
    let risk_capital=a.master.capital.checked_sub(a.master.protected_floor).ok_or(HybridError::ProtectedCapacity)?;
    require!(next.valid(a.config.max_leverage,risk_capital) &&
        l.max_leverage<=a.config.max_leverage.min(a.book.max_leverage) &&
        a.bucket.reserved<=l.max_total_reserved &&
        u128::from(a.bucket.long_oi)+u128::from(a.bucket.short_oi)<=u128::from(stress_gross_oi) &&
        a.bucket.long_oi.abs_diff(a.bucket.short_oi)<=l.max_skew,
        HybridError::InvalidLimits);
    let p=priced(&a.feed.to_account_info(),&a.book,true,None)?;
    require!(v2_source_allowed(&a.book,&p) && p.depth>=l.min_depth && p.age>=l.min_age &&
        l.max_leverage<=p.source_cap,CustodyError::RiskLimit);
    let slot=Clock::get()?.slot;
    let info=a.policy.to_account_info();
    require!(info.data_len()==POLICY_V1_SIZE+POLICY_V2_TAIL_SIZE,HybridError::InvalidLimits);
    let mut data=info.try_borrow_mut_data()?;
    let tail=&mut data[POLICY_V1_SIZE..];
    require!(&tail[..8]==POLICY_V2_MAGIC,HybridError::InvalidLimits);
    let old_digest:[u8;32]=tail[8..40].try_into().map_err(|_|error!(HybridError::InvalidLimits))?;
    let old_n=u64::from_le_bytes(tail[40..48].try_into().map_err(|_|error!(HybridError::InvalidLimits))?);
    let old_g=u64::from_le_bytes(tail[48..56].try_into().map_err(|_|error!(HybridError::InvalidLimits))?);
    let old_expiry=u64::from_le_bytes(tail[56..64].try_into().map_err(|_|error!(HybridError::InvalidLimits))?);
    require!(old_expiry.checked_sub(1).is_some_and(|prior|
        valid_v2_stage(&old,old_n,old_g,old_digest,prior,old_expiry)) &&
        old_digest==expected_digest && old_expiry==expected_expiry &&
        new_digest!=old_digest && expires_at_slot>old_expiry &&
        stress_position_notional>=old_n && stress_gross_oi>=old_g &&
        valid_v2_stage(&l,stress_position_notional,stress_gross_oi,new_digest,slot,expires_at_slot),
        HybridError::InvalidLimits);
    // Actual expansion, not an alternative generic renewal path.
    require!(l!=old || stress_position_notional>old_n || stress_gross_oi>old_g,HybridError::InvalidLimits);
    tail[8..40].copy_from_slice(&new_digest);
    tail[40..48].copy_from_slice(&stress_position_notional.to_le_bytes());
    tail[48..56].copy_from_slice(&stress_gross_oi.to_le_bytes());
    tail[56..64].copy_from_slice(&expires_at_slot.to_le_bytes());
    drop(data);
    a.bucket.limits=next;
    a.policy.limits=l;
    Ok(())
}

/// One-way migration from ordinary live <=10x Hybrid to a separately
/// tagged, expiring single-source candidate. Book cap and settlement feed
/// are unchanged. Both governance signers commit to an external risk review.
/// The commitment and coherence checks do not establish independent pricing.
pub fn authorize_hybrid_single_source(ctx:Context<AuthorizeHybridSingleSource>,expected_digest:[u8;32],
    expected_expiry:u64,new_digest:[u8;32],limits:ProfitLimits,
    stress_position_notional:u64,stress_gross_oi:u64,expires_at_slot:u64)->Result<()> {
    enabled()?;
    require!(cfg!(feature="hybrid-single-source-candidate"),HybridError::CandidateDisabled);
    let a=ctx.accounts;
    verify_master(&a.master)?;
    require_keys_neq!(a.admin.key(),a.risk_authority.key(),HybridError::InvalidLimits);
    require!(!devnet_pilot_market(a.book.market) && a.book.max_leverage<=10 &&
        a.book.terms.cap==HYBRID_EXCLUSIVE_CAP && !a.book.active &&
        a.book.reserved==0 && a.book.total_locked==0 && a.book.long_oi==0 && a.book.short_oi==0 &&
        a.bucket.active && a.master.free_capacity().is_some() && a.bucket.reserved<=a.master.reserved &&
        a.bucket.paired_notional<=a.bucket.long_oi && a.bucket.paired_notional<=a.bucket.short_oi,
        HybridError::InvalidLimits);
    // Verify the immutable canonical source pin, not just a publisher claim.
    let pump=pubkey!("6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P");
    let amm=pubkey!("pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA");
    let creator=Pubkey::find_program_address(&[b"pool-authority",a.market.base_mint.as_ref()],&pump).0;
    let pool=Pubkey::find_program_address(&[b"pool",&0u16.to_le_bytes(),creator.as_ref(),a.market.base_mint.as_ref(),SOL_QUOTE.as_ref()],&amm).0;
    let canonical_pump=a.source.source_program==amm && a.source.pool==pool;
    // External Mainnet accounts cannot be inspected by a Devnet program.
    // Scope this experiment to the previously identified SOL pair. The two
    // governance signers still attest to source/economic evidence. This is
    // not a proof of deployed DLMM code, pool lineage or fair market price.
    let reviewed_dlmm_scope=cfg!(feature="hybrid-multivenue-candidate") &&
        a.market.base_mint==pubkey!("6GmAFSYs4gk3FDao5FzzySQpPZaWsa4rUJHacpMpUNgx") &&
        a.source.source_program==pubkey!("LBUZKhRxPF3XUpBCjp4YzTKgLccjZhTSDM9YuVaPwxo") &&
        a.source.pool==pubkey!("zxTpi4BtaWX3mgdAPoezkMD1hxx8CdeCfrqXMWvSCLX");
    require!(a.source.version==1 && a.source.network==SourceNetwork::Mainnet &&
        (canonical_pump || reviewed_dlmm_scope),CustodyError::RiskLimit);
    let p=priced(&a.feed.to_account_info(),&a.book,true,None)?;
    require!(p.matches_single_publisher(a.source.publisher) && p.depth>=limits.min_depth &&
        p.age>=limits.min_age,CustodyError::RiskLimit);
    let old=a.policy.limits;
    let b=a.bucket.limits;
    require!(policy_fits(&a.bucket,&old) && valid_profit_limits(&limits) &&
        matches!(limits.max_leverage,25|50|100) && limits.max_leverage>=old.max_leverage &&
        limits.max_leverage<=a.config.max_leverage &&
        limits.min_depth>=old.min_depth && limits.min_age>=old.min_age &&
        limits.max_volatility_bps<=old.max_volatility_bps && limits.utilization_bps<=old.utilization_bps &&
        limits.max_position_notional>=old.max_position_notional && limits.max_position_reserve>=old.max_position_reserve &&
        limits.max_total_reserved>=old.max_total_reserved && limits.max_gross_oi>=old.max_gross_oi && limits.max_skew>=old.max_skew,
        HybridError::InvalidLimits);
    let next=HybridLimits{
        max_position_notional:b.max_position_notional.max(limits.max_position_notional),
        max_position_reserve:b.max_position_reserve.max(limits.max_position_reserve),
        max_total_reserved:b.max_total_reserved.max(limits.max_total_reserved),
        max_gross_oi:b.max_gross_oi.max(limits.max_gross_oi),
        max_skew:b.max_skew.max(limits.max_skew),max_leverage:b.max_leverage.max(limits.max_leverage)};
    let capital=a.master.capital.checked_sub(a.master.protected_floor).ok_or(HybridError::ProtectedCapacity)?;
    let slot=Clock::get()?.slot;
    require!(next.valid(a.config.max_leverage,capital) &&
        valid_v2_stage(&limits,stress_position_notional,stress_gross_oi,new_digest,slot,expires_at_slot) &&
        stress_position_notional<=p.depth && stress_gross_oi<=p.depth.saturating_mul(2) &&
        a.bucket.reserved<=limits.max_total_reserved &&
        u128::from(a.bucket.long_oi)+u128::from(a.bucket.short_oi)<=u128::from(stress_gross_oi),
        HybridError::InvalidLimits);
    let info=a.policy.to_account_info();
    let size=POLICY_V1_SIZE+POLICY_V2_TAIL_SIZE;
    if info.data_len()==POLICY_V1_SIZE {
        require!(expected_digest==[0;32] && expected_expiry==0 && old.max_leverage<=10 &&
            a.bucket.reserved==0 && a.bucket.long_oi==0 && a.bucket.short_oi==0 && a.bucket.paired_notional==0,
            HybridError::InvalidLimits);
        let rent=Rent::get()?.minimum_balance(size);
        transfer_in(&a.admin,&a.system_program,info.clone(),rent.saturating_sub(info.lamports()))?;
        #[allow(deprecated)]
        info.realloc(size,false)?;
    } else {
        require!(info.data_len()==size,HybridError::InvalidLimits);
        let data=info.try_borrow_data()?;
        let tail=&data[POLICY_V1_SIZE..];
        require!(&tail[..8]==POLICY_SINGLE_MAGIC && tail[8..40]==expected_digest &&
            tail[56..64]==expected_expiry.to_le_bytes() && new_digest!=expected_digest &&
            expires_at_slot>expected_expiry,HybridError::InvalidLimits);
    }
    let mut data=info.try_borrow_mut_data()?;
    let tail=&mut data[POLICY_V1_SIZE..];
    tail[..8].copy_from_slice(POLICY_SINGLE_MAGIC);
    tail[8..40].copy_from_slice(&new_digest);
    tail[40..48].copy_from_slice(&stress_position_notional.to_le_bytes());
    tail[48..56].copy_from_slice(&stress_gross_oi.to_le_bytes());
    tail[56..64].copy_from_slice(&expires_at_slot.to_le_bytes());
    drop(data);
    a.bucket.limits=next;
    a.policy.limits=limits;
    Ok(())
}

pub fn activate_hybrid_bucket(ctx: Context<ActivateHybridBucket>, limits: ProfitLimits) -> Result<()> {
    enabled()?;
    let a = ctx.accounts;
    verify_master(&a.master)?;
    require!(a.book.terms.cap <= 4 && !a.book.active && a.book.reserved == 0 && a.book.total_locked == 0 && a.book.long_oi == 0 && a.book.short_oi == 0,
        CustodyError::RiskLimit);
    require!(!a.bucket.active && a.bucket.reserved == 0 && a.bucket.long_oi == 0 && a.bucket.short_oi == 0 &&
        policy_fits(&a.bucket, &limits) && limits.max_leverage <= a.config.max_leverage.min(a.book.max_leverage) &&
        limits.max_total_reserved <= a.master.capital.checked_sub(a.master.protected_floor).ok_or(HybridError::ProtectedCapacity)?,
        HybridError::InvalidLimits);
    if devnet_pilot_market(a.book.market) && a.book.max_leverage == 100 {
        require!(devnet_pilot_limits(&limits), HybridError::InvalidLimits);
    }
    let p = priced(&a.feed.to_account_info(), &a.book, true, None)?;
    require!(limits.max_leverage <= p.source_cap && p.depth >= limits.min_depth && p.age >= limits.min_age &&
        p.volatility_bps <= limits.max_volatility_bps, CustodyError::RiskLimit);
    a.policy.set_inner(HybridRiskPolicy{bucket:a.bucket.key(),limits,bump:ctx.bumps.policy});
    // One-way route selection: all legacy admission and oracle-mode mutation
    // routes reject this marker. Legacy LP and margin withdrawals remain valid.
    a.book.terms.cap=HYBRID_EXCLUSIVE_CAP;
    a.bucket.active=true;
    Ok(())
}

// Irreversible pause in H2.1. Existing exits stay available. Reviewed policy
// update/re-activation will be an additive instruction in a later checkpoint.
pub fn pause_hybrid_bucket(ctx: Context<PauseHybridBucket>) -> Result<()> {
    enabled()?;
    let a=ctx.accounts;
    let who=a.authority.key();
    require!(who==a.config.admin || who==a.config.risk_authority,CustodyError::WrongAuthority);
    a.bucket.active=false;
    Ok(())
}
pub fn initialize_hybrid_trader(ctx: Context<InitializeHybridTrader>) -> Result<()> {
    enabled()?;
    let a=ctx.accounts;
    a.trader.set_inner(HybridTrader{master:a.master.key(),owner:a.owner.key(),next_nonce:0,bump:ctx.bumps.trader});
    Ok(())
}
pub fn open_hybrid_position(ctx: Context<OpenHybridPosition>, side:TradeSide, margin:u64, leverage:u8,
    intent:OpenIntent, profit_reserve:u64) -> Result<()> {
    enabled()?;
    let a=ctx.accounts;
    verify(&a.master,&a.margin_vault,&a.treasury,&a.bucket)?;
    require!(a.bucket.active,CustodyError::MarketPaused);
    // Do not admit new hybrid risk while the legacy route is active or exposed.
    require!(a.book.terms.cap==HYBRID_EXCLUSIVE_CAP && !a.book.active && a.book.reserved == 0 && a.book.total_locked == 0 && a.book.long_oi == 0 && a.book.short_oi == 0,CustodyError::RiskLimit);
    require!(a.trader.next_nonce==intent.nonce,CustodyError::WrongNonce);
    require!(margin>=MIN_MARGIN,CustodyError::InvalidAmount);
    let p=priced(&a.feed.to_account_info(),&a.book,true,Some((intent.sequence,intent.expires_at_slot)))?;
    p.require_independent_actor(a.owner.key())?;
    require!(math::valid_price(intent.limit_price) && match side {
        TradeSide::Long=>p.mark<=intent.limit_price,TradeSide::Short=>p.mark>=intent.limit_price
    },CustodyError::QuoteLimit);
    let q=Position::new_reserved(margin,leverage,p.mark,side.into(),TERMS.into(),profit_reserve).map_err(map_math)?;
    require!(q.open_fee<=intent.max_open_fee,CustodyError::QuoteLimit);
    let limits=a.policy.limits;
    require!(policy_fits(&a.bucket,&limits),HybridError::InvalidLimits);
    if devnet_pilot_market(a.book.market) && a.book.max_leverage==100 {
        require!(devnet_pilot_limits(&limits),HybridError::InvalidLimits);
    }
    // Test the real global balance and already reserved capital, not just
    // this market's budget. Existing tier utilization applies globally.
    let evidence=entry_v2(&a.policy,&a.book,&p)?;
    let single=evidence.is_some_and(|(_,single)|single);
    let risk=MarketRisk{capital:a.master.capital,reserved:a.master.reserved,
        long_oi:a.bucket.long_oi,short_oi:a.bucket.short_oi,depth:p.depth,age:p.age,
        volatility_bps:p.volatility_bps,global_cap:a.config.max_leverage,
        market_cap:if single {a.bucket.limits.max_leverage} else {a.book.max_leverage.min(a.bucket.limits.max_leverage)},source_cap:if single {p.single_source_cap} else {p.source_cap},healthy:true};
    let global_limits=ProfitLimits{max_total_reserved:a.master.capital,..limits};
    let allowed=match evidence {
        Some((e,_))=>adaptive_allowed_v2_candidate(risk,side.into(),q.notional(),q.reserve(),leverage,&global_limits,e),
        None=>adaptive_allowed(risk,side.into(),q.notional(),q.reserve(),leverage,&global_limits),
    };
    require!(allowed &&
        add(a.bucket.reserved,q.reserve())?<=limits.max_total_reserved &&
        q.reserve()<=a.master.free_capacity().ok_or(HybridError::ProtectedCapacity)?,
        CustodyError::RiskLimit);
    // Reserve BEFORE booking fee proceeds. No order finances itself.
    a.master.reserved=add(a.master.reserved,q.reserve())?;
    a.bucket.reserved=add(a.bucket.reserved,q.reserve())?;
    match side {
        TradeSide::Long=>a.bucket.long_oi=add(a.bucket.long_oi,q.notional())?,
        TradeSide::Short=>a.bucket.short_oi=add(a.bucket.short_oi,q.notional())?,
    }
    a.margin_vault.locked=add(a.margin_vault.locked,margin)?;
    a.trader.next_nonce=add(a.trader.next_nonce,1)?;
    let lp_fee=q.open_fee/2;
    let treasury_fee=sub(q.open_fee,lp_fee)?;
    // Separate explicit CPI transfers, all atomic.
    transfer_in(&a.owner,&a.system_program,a.margin_vault.to_account_info(),margin)?;
    transfer_in(&a.owner,&a.system_program,a.master.to_account_info(),lp_fee)?;
    transfer_in(&a.owner,&a.system_program,a.treasury.to_account_info(),treasury_fee)?;
    a.master.capital=add(a.master.capital,lp_fee)?;
    a.treasury.accrued=add(a.treasury.accrued,treasury_fee)?;
    a.position.set_inner(HybridPosition{bucket:a.bucket.key(),trader:a.trader.key(),owner:a.owner.key(),nonce:intent.nonce,
        side,margin,leverage,entry:p.mark,notional:q.notional(),reserve:q.reserve(),terms:TERMS,bump:ctx.bumps.position});
    verify(&a.master,&a.margin_vault,&a.treasury,&a.bucket)?;
    emit!(HybridOpened{master:a.master.key(),bucket:a.bucket.key(),owner:a.owner.key(),nonce:intent.nonce,
        side,margin,notional:q.notional(),reserve:q.reserve(),entry:p.mark,sequence:p.sequence,fee:q.open_fee});
    Ok(())
}
pub fn close_hybrid_position(ctx: Context<FinishHybridPosition>, nonce:u64,intent:CloseIntent)->Result<()> {
    require_keys_eq!(ctx.accounts.owner.key(),ctx.accounts.actor.key(),CustodyError::WrongAuthority);
    finish(ctx.accounts,nonce,Some(intent))
}
pub fn settle_hybrid_position(ctx: Context<FinishHybridPosition>,nonce:u64)->Result<()> {
    finish(ctx.accounts,nonce,None)
}
fn finish(a:&mut FinishHybridPosition<'_>,nonce:u64,intent:Option<CloseIntent>)->Result<()> {
    enabled()?;
    verify(&a.master,&a.margin_vault,&a.treasury,&a.bucket)?;
    require!(a.book.terms.cap==HYBRID_EXCLUSIVE_CAP,CustodyError::RiskLimit);
    let pos=&a.position;
    require!(pos.nonce==nonce,CustodyError::WrongNonce);
    let p=priced(&a.feed.to_account_info(),&a.book,false,intent.as_ref().map(|i|(i.sequence,i.expires_at_slot)))?;
    p.require_independent_actor(a.owner.key())?;
    p.require_independent_actor(a.actor.key())?;
    let q=Position::restore(pos.margin,pos.leverage,pos.entry,pos.side.into(),pos.terms.into(),pos.reserve).map_err(map_math)?;
    require!(q.notional()==pos.notional,HybridError::InvalidMaster);
    // No keeper reward in H2.1, matches reference economics. A separate
    // reviewed incentive is needed before public automated keeper rollout.
    let r=q.settle(p.mark,false).map_err(map_math)?;
    if let Some(i)=intent {require!(r.payout>=i.min_payout,CustodyError::QuoteLimit);}
    else {require!(r.reason!=Reason::Voluntary,CustodyError::QuoteLimit);}
    let master=a.master.to_account_info();let margin=a.margin_vault.to_account_info();
    let treasury=a.treasury.to_account_info();let owner=a.owner.to_account_info();
    if r.pnl>=0 {
        let profit=u64::try_from(r.pnl).map_err(|_|error!(HybridError::Arithmetic))?;
        a.master.capital=sub(a.master.capital,profit)?;
        move_sol(&master,&margin,profit)?;
    } else {
        let loss=u64::try_from(-r.pnl).map_err(|_|error!(HybridError::Arithmetic))?;
        a.master.capital=add(a.master.capital,loss)?;
        move_sol(&margin,&master,loss)?;
    }
    let lp_fee=r.close_fee/2;let treasury_fee=sub(r.close_fee,lp_fee)?;
    move_sol(&margin,&master,lp_fee)?;
    move_sol(&margin,&treasury,treasury_fee)?;
    move_sol(&margin,&owner,r.payout)?;
    a.master.capital=add(a.master.capital,lp_fee)?;
    a.treasury.accrued=add(a.treasury.accrued,treasury_fee)?;
    a.margin_vault.locked=sub(a.margin_vault.locked,pos.margin)?;
    a.master.reserved=sub(a.master.reserved,pos.reserve)?;
    a.bucket.reserved=sub(a.bucket.reserved,pos.reserve)?;
    match pos.side {
        TradeSide::Long=>a.bucket.long_oi=sub(a.bucket.long_oi,pos.notional)?,
        TradeSide::Short=>a.bucket.short_oi=sub(a.bucket.short_oi,pos.notional)?,
    }
    verify(&a.master,&a.margin_vault,&a.treasury,&a.bucket)?;
    let reason=match r.reason{Reason::Voluntary=>CloseReason::Voluntary,Reason::Knockout=>CloseReason::Knockout,Reason::Cap=>CloseReason::Cap};
    emit!(HybridSettled{master:a.master.key(),bucket:a.bucket.key(),owner:a.owner.key(),nonce,
        mark:p.mark,sequence:p.sequence,pnl:r.pnl,fee:r.close_fee,payout:r.payout,reason});
    Ok(())
}

#[derive(Accounts)]
#[instruction(evidence_hash:[u8;32])]
pub struct StageHybridRiskV2<'info> {
    #[account(seeds=[CONFIG_SEED],bump=config.bump,has_one=admin,has_one=risk_authority)]
    pub config:Box<Account<'info,GlobalConfig>>,
    #[account(seeds=[HYBRID_MASTER,config.key().as_ref()],bump=master.bump,has_one=config)]
    pub master:Box<Account<'info,HybridMasterVault>>,
    #[account(seeds=[HYBRID_BUCKET,master.key().as_ref(),bucket.market.as_ref()],bump=bucket.bump,has_one=master)]
    pub bucket:Box<Account<'info,HybridMarketBucket>>,
    #[account(seeds=[HYBRID_POLICY,bucket.key().as_ref()],bump=policy.bump,has_one=bucket)]
    pub policy:Box<Account<'info,HybridRiskPolicy>>,
    #[account(seeds=[BOOK,bucket.market.as_ref()],bump,has_one=config,constraint=book.market==bucket.market)]
    pub book:Box<Account<'info,MarketBook>>,
    #[account(init,payer=admin,space=8+HybridRiskV2Stage::INIT_SPACE,seeds=[HYBRID_RISK_V2_STAGE,bucket.key().as_ref(),evidence_hash.as_ref()],bump)]
    pub stage:Box<Account<'info,HybridRiskV2Stage>>,
    #[account(mut)]
    pub admin:Signer<'info>,
    pub risk_authority:Signer<'info>,
    pub system_program:Program<'info,System>,
}

#[derive(Accounts)]
pub struct ActivateHybridRiskV2<'info> {
    #[account(seeds=[CONFIG_SEED],bump=config.bump,has_one=admin,has_one=risk_authority)]
    pub config:Box<Account<'info,GlobalConfig>>,
    #[account(seeds=[HYBRID_MASTER,config.key().as_ref()],bump=master.bump,has_one=config)]
    pub master:Box<Account<'info,HybridMasterVault>>,
    #[account(seeds=[HYBRID_BUCKET,master.key().as_ref(),bucket.market.as_ref()],bump=bucket.bump,has_one=master)]
    pub bucket:Box<Account<'info,HybridMarketBucket>>,
    #[account(mut,seeds=[HYBRID_POLICY,bucket.key().as_ref()],bump=policy.bump,has_one=bucket)]
    pub policy:Box<Account<'info,HybridRiskPolicy>>,
    #[account(seeds=[HYBRID_RISK_V2_STAGE,bucket.key().as_ref(),stage.evidence_hash.as_ref()],bump=stage.bump,has_one=bucket,constraint=stage.v1_policy==policy.key())]
    pub stage:Box<Account<'info,HybridRiskV2Stage>>,
    #[account(seeds=[BOOK,bucket.market.as_ref()],bump,has_one=config,constraint=book.market==bucket.market)]
    pub book:Box<Account<'info,MarketBook>>,
    /// CHECK: priced authenticates canonical feed and current status.
    pub feed:UncheckedAccount<'info>,
    #[account(mut)]
    pub admin:Signer<'info>,
    pub risk_authority:Signer<'info>,
    pub system_program:Program<'info,System>,
}

#[derive(Accounts)]
pub struct ExpandHybridRiskV2<'info> {
    #[account(seeds=[CONFIG_SEED],bump=config.bump,has_one=admin,has_one=risk_authority)]
    pub config:Box<Account<'info,GlobalConfig>>,
    #[account(seeds=[HYBRID_MASTER,config.key().as_ref()],bump=master.bump,has_one=config)]
    pub master:Box<Account<'info,HybridMasterVault>>,
    #[account(mut,seeds=[HYBRID_BUCKET,master.key().as_ref(),bucket.market.as_ref()],bump=bucket.bump,has_one=master)]
    pub bucket:Box<Account<'info,HybridMarketBucket>>,
    #[account(mut,seeds=[HYBRID_POLICY,bucket.key().as_ref()],bump=policy.bump,has_one=bucket)]
    pub policy:Box<Account<'info,HybridRiskPolicy>>,
    #[account(seeds=[BOOK,bucket.market.as_ref()],bump,has_one=config,constraint=book.market==bucket.market)]
    pub book:Box<Account<'info,MarketBook>>,
    /// CHECK: priced authenticates canonical feed and current source topology.
    pub feed:UncheckedAccount<'info>,
    pub admin:Signer<'info>,
    pub risk_authority:Signer<'info>,
}

#[derive(Accounts)]
pub struct AuthorizeHybridSingleSource<'info> {
    #[account(seeds=[CONFIG_SEED],bump=config.bump,has_one=admin,has_one=risk_authority)]
    pub config:Box<Account<'info,GlobalConfig>>,
    #[account(seeds=[HYBRID_MASTER,config.key().as_ref()],bump=master.bump,has_one=config)]
    pub master:Box<Account<'info,HybridMasterVault>>,
    #[account(mut,seeds=[HYBRID_BUCKET,master.key().as_ref(),market.key().as_ref()],bump=bucket.bump,has_one=master,has_one=market)]
    pub bucket:Box<Account<'info,HybridMarketBucket>>,
    #[account(mut,seeds=[HYBRID_POLICY,bucket.key().as_ref()],bump=policy.bump,has_one=bucket)]
    pub policy:Box<Account<'info,HybridRiskPolicy>>,
    #[account(seeds=[MARKET_SEED,market.base_mint.as_ref(),SOL_QUOTE.as_ref(),&MARKET_VERSION.to_le_bytes()],bump=market.bump,has_one=config,constraint=market.version==MARKET_VERSION)]
    pub market:Box<Account<'info,Market>>,
    #[account(seeds=[BOOK,market.key().as_ref()],bump,has_one=config,has_one=market)]
    pub book:Box<Account<'info,MarketBook>>,
    #[account(seeds=[SOURCE_CONFIG,market.key().as_ref()],bump,has_one=market)]
    pub source:Box<Account<'info,SourceConfig>>,
    /// CHECK: priced authenticates canonical feed and live topology.
    pub feed:UncheckedAccount<'info>,
    #[account(mut)]
    pub admin:Signer<'info>,
    pub risk_authority:Signer<'info>,
    pub system_program:Program<'info,System>,
}

#[derive(Accounts)]
pub struct ActivateHybridBucket<'info> {
    #[account(seeds=[CONFIG_SEED],bump=config.bump,has_one=admin,has_one=risk_authority)]
    pub config:Box<Account<'info,GlobalConfig>>,
    #[account(seeds=[HYBRID_MASTER,config.key().as_ref()],bump=master.bump,has_one=config)]
    pub master:Box<Account<'info,HybridMasterVault>>,
    #[account(mut,seeds=[HYBRID_BUCKET,master.key().as_ref(),bucket.market.as_ref()],bump=bucket.bump,has_one=master)]
    pub bucket:Box<Account<'info,HybridMarketBucket>>,
    #[account(mut,seeds=[BOOK,bucket.market.as_ref()],bump,has_one=config,constraint=book.market==bucket.market)]
    pub book:Box<Account<'info,MarketBook>>,
    /// CHECK: read_mark verifies canonical PDA, owner, discriminator and freshness.
    pub feed:UncheckedAccount<'info>,
    #[account(init,payer=admin,space=8+HybridRiskPolicy::INIT_SPACE,seeds=[HYBRID_POLICY,bucket.key().as_ref()],bump)]
    pub policy:Box<Account<'info,HybridRiskPolicy>>,
    #[account(mut)]
    pub admin:Signer<'info>,
    pub risk_authority:Signer<'info>,
    pub system_program:Program<'info,System>,
}
#[derive(Accounts)]
pub struct PauseHybridBucket<'info> {
    #[account(seeds=[CONFIG_SEED],bump=config.bump)]
    pub config:Account<'info,GlobalConfig>,
    #[account(seeds=[HYBRID_MASTER,config.key().as_ref()],bump=master.bump,has_one=config)]
    pub master:Account<'info,HybridMasterVault>,
    #[account(mut,seeds=[HYBRID_BUCKET,master.key().as_ref(),bucket.market.as_ref()],bump=bucket.bump,has_one=master)]
    pub bucket:Account<'info,HybridMarketBucket>,
    pub authority:Signer<'info>,
}
#[derive(Accounts)]
pub struct InitializeHybridTrader<'info> {
    #[account(seeds=[CONFIG_SEED],bump=config.bump)]
    pub config:Account<'info,GlobalConfig>,
    #[account(seeds=[HYBRID_MASTER,config.key().as_ref()],bump=master.bump,has_one=config)]
    pub master:Account<'info,HybridMasterVault>,
    #[account(init,payer=owner,space=8+HybridTrader::INIT_SPACE,seeds=[HYBRID_TRADER,master.key().as_ref(),owner.key().as_ref()],bump)]
    pub trader:Account<'info,HybridTrader>,
    #[account(mut)]
    pub owner:Signer<'info>,
    pub system_program:Program<'info,System>,
}
#[derive(Accounts)]
#[instruction(side:TradeSide,margin:u64,leverage:u8,intent:OpenIntent)]
pub struct OpenHybridPosition<'info> {
    #[account(seeds=[CONFIG_SEED],bump=config.bump)]
    pub config:Box<Account<'info,GlobalConfig>>,
    #[account(mut,seeds=[HYBRID_MASTER,config.key().as_ref()],bump=master.bump,has_one=config)]
    pub master:Box<Account<'info,HybridMasterVault>>,
    #[account(mut,seeds=[HYBRID_BUCKET,master.key().as_ref(),bucket.market.as_ref()],bump=bucket.bump,has_one=master)]
    pub bucket:Box<Account<'info,HybridMarketBucket>>,
    #[account(seeds=[HYBRID_POLICY,bucket.key().as_ref()],bump=policy.bump,has_one=bucket)]
    pub policy:Box<Account<'info,HybridRiskPolicy>>,
    #[account(seeds=[BOOK,bucket.market.as_ref()],bump,has_one=config,constraint=book.market==bucket.market)]
    pub book:Box<Account<'info,MarketBook>>,
    /// CHECK: read_mark authenticates canonical feed.
    pub feed:UncheckedAccount<'info>,
    #[account(mut,seeds=[HYBRID_MARGIN,master.key().as_ref()],bump=margin_vault.bump,has_one=master)]
    pub margin_vault:Box<Account<'info,HybridMarginVault>>,
    #[account(mut,seeds=[HYBRID_TREASURY,master.key().as_ref()],bump=treasury.bump,has_one=master)]
    pub treasury:Box<Account<'info,HybridTreasury>>,
    #[account(mut,seeds=[HYBRID_TRADER,master.key().as_ref(),owner.key().as_ref()],bump=trader.bump,has_one=master,has_one=owner)]
    pub trader:Box<Account<'info,HybridTrader>>,
    #[account(init,payer=owner,space=8+HybridPosition::INIT_SPACE,seeds=[HYBRID_POSITION,trader.key().as_ref(),&intent.nonce.to_le_bytes()],bump)]
    pub position:Box<Account<'info,HybridPosition>>,
    #[account(mut)]
    pub owner:Signer<'info>,
    pub system_program:Program<'info,System>,
}
#[derive(Accounts)]
#[instruction(nonce:u64)]
pub struct FinishHybridPosition<'info> {
    #[account(seeds=[CONFIG_SEED],bump=config.bump)]
    pub config:Box<Account<'info,GlobalConfig>>,
    #[account(mut,seeds=[HYBRID_MASTER,config.key().as_ref()],bump=master.bump,has_one=config)]
    pub master:Box<Account<'info,HybridMasterVault>>,
    #[account(mut,seeds=[HYBRID_BUCKET,master.key().as_ref(),bucket.market.as_ref()],bump=bucket.bump,has_one=master)]
    pub bucket:Box<Account<'info,HybridMarketBucket>>,
    #[account(seeds=[BOOK,bucket.market.as_ref()],bump,has_one=config,constraint=book.market==bucket.market)]
    pub book:Box<Account<'info,MarketBook>>,
    /// CHECK: read_mark authenticates canonical feed.
    pub feed:UncheckedAccount<'info>,
    #[account(mut,seeds=[HYBRID_MARGIN,master.key().as_ref()],bump=margin_vault.bump,has_one=master)]
    pub margin_vault:Box<Account<'info,HybridMarginVault>>,
    #[account(mut,seeds=[HYBRID_TREASURY,master.key().as_ref()],bump=treasury.bump,has_one=master)]
    pub treasury:Box<Account<'info,HybridTreasury>>,
    #[account(seeds=[HYBRID_TRADER,master.key().as_ref(),owner.key().as_ref()],bump=trader.bump,has_one=master,has_one=owner)]
    pub trader:Box<Account<'info,HybridTrader>>,
    #[account(mut,close=owner,seeds=[HYBRID_POSITION,trader.key().as_ref(),&nonce.to_le_bytes()],bump=position.bump,has_one=trader,has_one=bucket,has_one=owner)]
    pub position:Box<Account<'info,HybridPosition>>,
    /// CHECK: original owner is bound by both trader and position PDA. Receives payout and rent.
    #[account(mut)]
    pub owner:UncheckedAccount<'info>,
    pub actor:Signer<'info>,
}
