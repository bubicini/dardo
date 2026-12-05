//! H3.1: fully funded resting order, exact proportional bilateral fills.
//! No implicit netting of independent positions; no LP profit obligation.
use anchor_lang::prelude::*;
use crate::{math::{self,pnl::{Position,Side},fixed_point::{mul_div,Rounding}},
    risk::{paired_allowed,paired_allowed_v2_candidate,MarketRisk},
    state::{GlobalConfig,CONFIG_SEED,custody::*,hybrid::*}};
use super::{custody::{add,sub,map_math,CustodyError},hybrid::{enabled,verify_master,HybridError},
    hybrid_trade::{backed,move_sol,transfer_in,verify,priced,policy_fits,entry_v2,MIN_MARGIN,TERMS},
    oracle::{devnet_pilot_market,devnet_pilot_limits,UsableMark}};

fn economics(t:&PairOrderTerms,entry:u128)->Result<(u64,u64)> {
    require!(t.atomic_close_consent && t.maker_margin>=MIN_MARGIN && t.taker_margin>=MIN_MARGIN &&
        t.maker_cap<=t.taker_margin && t.taker_cap<=t.maker_margin &&
        math::valid_price(t.limit_price),HybridError::InvalidPair);
    let maker_side:Side=t.maker_side.into();
    let taker_side=if maker_side==Side::Long{Side::Short}else{Side::Long};
    let a=Position::new_reserved(t.maker_margin,t.maker_leverage,entry,maker_side,TERMS.into(),t.maker_cap).map_err(map_math)?;
    let b=Position::new_reserved(t.taker_margin,t.taker_leverage,entry,taker_side,TERMS.into(),t.taker_cap).map_err(map_math)?;
    require!(a.notional()==b.notional() && a.open_fee==b.open_fee,HybridError::InvalidPair);
    Ok((a.notional(),a.open_fee))
}

fn check_entry(config:&GlobalConfig,master:&HybridMasterVault,bucket:&HybridMarketBucket,book:&MarketBook,
    policy:&Account<HybridRiskPolicy>,p:&UsableMark,t:&PairOrderTerms,n:u64)->Result<()>{
    require!(bucket.active && book.terms.cap==HYBRID_EXCLUSIVE_CAP && !book.active &&
        book.reserved==0 && book.total_locked==0 && book.long_oi==0 && book.short_oi==0,CustodyError::MarketPaused);
    let l=&policy.limits;
    require!(policy_fits(bucket,l),HybridError::InvalidLimits);
    if devnet_pilot_market(book.market) && book.max_leverage==100 {
        require!(devnet_pilot_limits(l),HybridError::InvalidLimits);
    }
    let evidence=entry_v2(policy,book,p)?;
    let single=evidence.is_some_and(|(_,single)|single);
    let risk=MarketRisk{capital:master.capital,reserved:master.reserved,long_oi:bucket.long_oi,short_oi:bucket.short_oi,
        depth:p.depth,age:p.age,volatility_bps:p.volatility_bps,global_cap:config.max_leverage,
        market_cap:if single {bucket.limits.max_leverage} else {book.max_leverage.min(bucket.limits.max_leverage)},source_cap:if single {p.single_source_cap} else {p.source_cap},healthy:true};
    let allowed=match evidence{
        Some((e,_))=>paired_allowed_v2_candidate(risk,n,t.maker_cap,t.taker_cap,t.maker_leverage,t.taker_leverage,l,e),
        None=>paired_allowed(risk,n,t.maker_cap,t.taker_cap,t.maker_leverage,t.taker_leverage,l),
    };
    require!(allowed,CustodyError::RiskLimit);
    Ok(())
}
fn within(side:TradeSide,mark:u128,limit:u128)->bool{
    math::valid_price(limit) && match side{TradeSide::Long=>mark<=limit,TradeSide::Short=>mark>=limit}
}
pub fn place_hybrid_order(ctx:Context<PlaceHybridOrder>,terms:PairOrderTerms)->Result<()>{
    enabled()?;
    let a=ctx.accounts;
    verify_master(&a.master)?;
    require!(a.trader.next_nonce==terms.nonce,CustodyError::WrongNonce);
    let slot=Clock::get()?.slot;
    require!(terms.expires_at_slot.checked_sub(slot).is_some_and(|x| (1..=10_000).contains(&x)),CustodyError::QuoteExpired);
    let p=priced(&a.feed.to_account_info(),&a.book,true,None)?;
    p.require_independent_actor(a.maker.key())?;
    let (n,f)=economics(&terms,p.mark)?;
    check_entry(&a.config,&a.master,&a.bucket,&a.book,&a.policy,&p,&terms,n)?;
    a.trader.next_nonce=add(a.trader.next_nonce,1)?;
    a.order.set_inner(HybridOrder{bucket:a.bucket.key(),trader:a.trader.key(),maker:a.maker.key(),terms,notional:n,fee:f,bump:ctx.bumps.order});
    transfer_in(&a.maker,&a.system_program,a.order.to_account_info(),add(terms.maker_margin,f)?)?;
    backed(&a.order.to_account_info(),add(terms.maker_margin,f)?)
}
pub fn cancel_hybrid_order(ctx:Context<CancelHybridOrder>)->Result<()>{
    enabled()?;
    let a=ctx.accounts;
    require!(a.actor.key()==a.maker.key() || Clock::get()?.slot>=a.order.terms.expires_at_slot,CustodyError::WrongAuthority);
    backed(&a.order.to_account_info(),add(a.order.terms.maker_margin,a.order.fee)?)
    // Anchor closes the escrow to its immutable maker, returning rent and
    // all unused collateral/fees. Cancellation never requires an oracle.
}
// Exact proportions only: no silent rounding of either participant's margin
// or maximum profit. Reject a split if its two rounded fees need more escrow.
fn split_terms(t:PairOrderTerms,total:u64,fill:u64,entry:u128)->Result<(PairOrderTerms,Option<PairOrderTerms>,u64,u64)> {
    let (n,fee)=economics(&t,entry)?;
    require!(n==total && fill>0 && fill<=total,HybridError::InvalidPair);
    if fill==total{return Ok((t,None,fee,0));}
    let exact=|v:u64|->Result<u64>{
        let product=u128::from(v)*u128::from(fill);
        require!(product%u128::from(total)==0,HybridError::InvalidPair);
        u64::try_from(product/u128::from(total)).map_err(|_|error!(HybridError::Arithmetic))
    };
    let a=PairOrderTerms{maker_margin:exact(t.maker_margin)?,taker_margin:exact(t.taker_margin)?,
        maker_cap:exact(t.maker_cap)?,taker_cap:exact(t.taker_cap)?,..t};
    let b=PairOrderTerms{maker_margin:sub(t.maker_margin,a.maker_margin)?,taker_margin:sub(t.taker_margin,a.taker_margin)?,
        maker_cap:sub(t.maker_cap,a.maker_cap)?,taker_cap:sub(t.taker_cap,a.taker_cap)?,..t};
    let (an,af)=economics(&a,entry)?;let (bn,bf)=economics(&b,entry)?;
    require!(an==fill && bn==total-fill && add(af,bf)?==fee,HybridError::InvalidPair);
    Ok((a,Some(b),af,bf))
}

pub fn fill_hybrid_order(ctx:Context<FillHybridOrder>,intent:OpenIntent,expected_cap:u64,accept_co_close:bool)->Result<()>{
    let fill=ctx.accounts.order.notional;
    fill_order(ctx,intent,expected_cap,accept_co_close,fill)
}
pub fn fill_hybrid_order_partial(ctx:Context<FillHybridOrder>,intent:OpenIntent,expected_cap:u64,accept_co_close:bool,fill_notional:u64)->Result<()>{
    fill_order(ctx,intent,expected_cap,accept_co_close,fill_notional)
}
fn fill_order(ctx:Context<FillHybridOrder>,intent:OpenIntent,expected_cap:u64,accept_co_close:bool,fill_notional:u64)->Result<()>{
    enabled()?;
    let a=ctx.accounts;
    verify(&a.master,&a.margin_vault,&a.treasury,&a.bucket)?;
    let original=a.order.terms;
    require!(accept_co_close,HybridError::InvalidPair);
    require_keys_neq!(a.maker.key(),a.taker.key(),HybridError::InvalidPair);
    require!(a.trader.next_nonce==intent.nonce,CustodyError::WrongNonce);
    require!(Clock::get()?.slot<original.expires_at_slot,CustodyError::QuoteExpired);
    let p=priced(&a.feed.to_account_info(),&a.book,true,Some((intent.sequence,intent.expires_at_slot)))?;
    p.require_independent_actor(a.maker.key())?;
    p.require_independent_actor(a.taker.key())?;
    let total=a.order.notional;
    let (t,remainder,f,remaining_fee)=split_terms(original,total,fill_notional,p.mark)?;
    require!(add(f,remaining_fee)?==a.order.fee,HybridError::InvalidPair);
    let opposite=match t.maker_side{TradeSide::Long=>TradeSide::Short,TradeSide::Short=>TradeSide::Long};
    require!(within(t.maker_side,p.mark,t.limit_price)&&within(opposite,p.mark,intent.limit_price)&&expected_cap==t.taker_cap,CustodyError::QuoteLimit);
    let n=fill_notional;
    require!(f<=intent.max_open_fee, CustodyError::QuoteLimit);
    check_entry(&a.config,&a.master,&a.bucket,&a.book,&a.policy,&p,&t,n)?;
    backed(&a.order.to_account_info(),add(original.maker_margin,a.order.fee)?)?;
    let margin=a.margin_vault.to_account_info();let master=a.master.to_account_info();let treasury=a.treasury.to_account_info();
    let escrow=a.order.to_account_info();
    let lp_fee=f/2;let tr_fee=sub(f,lp_fee)?;
    // Complete ALL System Program CPIs before touching program-owned
    // escrow lamports. Otherwise CPI synchronization can expose the credit
    // to its destination without the corresponding debit from escrow
    // (which is not a System transfer account), triggering UnbalancedInstruction.
    // Admission was checked before either party's fee is booked; any failure
    // rolls back all transfers, the order close, the pair init and the nonce.
    transfer_in(&a.taker,&a.system_program,margin.clone(),t.taker_margin)?;
    transfer_in(&a.taker,&a.system_program,master.clone(),lp_fee)?;
    transfer_in(&a.taker,&a.system_program,treasury.clone(),tr_fee)?;
    move_sol(&escrow,&margin,t.maker_margin)?;
    move_sol(&escrow,&master,lp_fee)?;
    move_sol(&escrow,&treasury,tr_fee)?;
    a.margin_vault.locked=add(a.margin_vault.locked,add(t.maker_margin,t.taker_margin)?)?;
    a.master.capital=add(a.master.capital,add(lp_fee,lp_fee)?)?;
    a.treasury.accrued=add(a.treasury.accrued,add(tr_fee,tr_fee)?)?;
    a.bucket.long_oi=add(a.bucket.long_oi,n)?;
    a.bucket.short_oi=add(a.bucket.short_oi,n)?;
    a.bucket.paired_notional=add(a.bucket.paired_notional,n)?;
    a.trader.next_nonce=add(a.trader.next_nonce,1)?;
    a.pair.set_inner(HybridPair{bucket:a.bucket.key(),order:a.order.key(),maker:a.maker.key(),taker:a.taker.key(),
        terms:t,taker_nonce:intent.nonce,entry:p.mark,notional:n,fee:f,bump:ctx.bumps.pair});
    if let Some(rest)=remainder{
        a.order.terms=rest;
        a.order.notional=sub(total,n)?;
        a.order.fee=remaining_fee;
        backed(&a.order.to_account_info(),add(rest.maker_margin,remaining_fee)?)?;
    }else{
        // Close only after all CPIs/direct transfers, refund rent and any
        // unsolicited surplus exclusively to the original maker.
        a.order.close(a.maker.to_account_info())?;
    }
    verify(&a.master,&a.margin_vault,&a.treasury,&a.bucket)?;
    emit!(HybridPairOpened{bucket:a.bucket.key(),pair:a.pair.key(),maker:a.maker.key(),taker:a.taker.key(),
        notional:n,entry:p.mark,maker_cap:t.maker_cap,taker_cap:t.taker_cap});
    Ok(())
}

#[derive(Debug)]
struct PairResult { maker_pnl:i128, maker_fee:u64, taker_fee:u64, maker_payout:u64,taker_payout:u64,trigger:bool }
fn pair_quote(t:&PairOrderTerms,entry:u128,mark:u128)->Result<PairResult>{
    require!(math::valid_price(mark),CustodyError::InvalidPrice);
    let (n,f)=economics(t,entry)?;
    let maker_wins=match t.maker_side{TradeSide::Long=>mark>=entry,TradeSide::Short=>mark<=entry};
    let raw=mul_div(n.into(),mark.abs_diff(entry),entry,Rounding::Down).map_err(map_math)?;
    let limit=if maker_wins{t.maker_cap}else{t.taker_cap};
    let amount=u64::try_from(raw.min(u128::from(limit))).map_err(|_|error!(HybridError::Arithmetic))?;
    let (mg,tg,ml,tl,pnl)=if maker_wins{(add(t.maker_margin,amount)?,sub(t.taker_margin,amount)?,0,amount,i128::from(amount))}
        else{(sub(t.maker_margin,amount)?,add(t.taker_margin,amount)?,amount,0,-i128::from(amount))};
    let mf=f.min(mg);let tf=f.min(tg);
    let ko=|m:u64,l:u64,fee:u64| u128::from(l)+u128::from(fee)>=u128::from(m)*8500/10000;
    Ok(PairResult{maker_pnl:pnl,maker_fee:mf,taker_fee:tf,maker_payout:sub(mg,mf)?,taker_payout:sub(tg,tf)?,
        trigger:amount==limit||ko(t.maker_margin,ml,mf)||ko(t.taker_margin,tl,tf)})
}
pub fn close_hybrid_pair(ctx:Context<FinishHybridPair>,intent:CloseIntent)->Result<()>{
    finish(ctx.accounts,Some(intent))
}
pub fn settle_hybrid_pair(ctx:Context<FinishHybridPair>)->Result<()>{
    finish(ctx.accounts,None)
}
fn finish(a:&mut FinishHybridPair<'_>,intent:Option<CloseIntent>)->Result<()>{
    enabled()?;
    verify(&a.master,&a.margin_vault,&a.treasury,&a.bucket)?;
    require!(a.book.terms.cap==HYBRID_EXCLUSIVE_CAP,CustodyError::RiskLimit);
    require_keys_neq!(a.maker.key(),a.taker.key(),HybridError::InvalidPair);
    let p=priced(&a.feed.to_account_info(),&a.book,false,intent.as_ref().map(|i|(i.sequence,i.expires_at_slot)))?;
    for who in [a.maker.key(),a.taker.key(),a.actor.key()]{p.require_independent_actor(who)?;}
    let pair=&a.pair;let t=pair.terms;
    let (n,f)=economics(&t,pair.entry)?;
    require!(n==pair.notional && f==pair.fee,HybridError::InvalidPair);
    let r=pair_quote(&t,pair.entry,p.mark)?;
    if let Some(i)=intent{
        let who=a.actor.key();
        require!(who==a.maker.key()||who==a.taker.key(),CustodyError::WrongAuthority);
        let payout=if who==a.maker.key(){r.maker_payout}else{r.taker_payout};
        require!(payout>=i.min_payout,CustodyError::QuoteLimit);
    }else{require!(r.trigger,CustodyError::NoKnockout);}
    let lp_fee=add(r.maker_fee/2,r.taker_fee/2)?;
    let total_fee=add(r.maker_fee,r.taker_fee)?;
    let tr_fee=sub(total_fee,lp_fee)?;
    let margin=a.margin_vault.to_account_info();
    move_sol(&margin,&a.maker.to_account_info(),r.maker_payout)?;
    move_sol(&margin,&a.taker.to_account_info(),r.taker_payout)?;
    move_sol(&margin,&a.master.to_account_info(),lp_fee)?;
    move_sol(&margin,&a.treasury.to_account_info(),tr_fee)?;
    a.margin_vault.locked=sub(a.margin_vault.locked,add(t.maker_margin,t.taker_margin)?)?;
    a.master.capital=add(a.master.capital,lp_fee)?;
    a.treasury.accrued=add(a.treasury.accrued,tr_fee)?;
    a.bucket.long_oi=sub(a.bucket.long_oi,n)?;a.bucket.short_oi=sub(a.bucket.short_oi,n)?;
    a.bucket.paired_notional=sub(a.bucket.paired_notional,n)?;
    verify(&a.master,&a.margin_vault,&a.treasury,&a.bucket)?;
    emit!(HybridPairSettled{bucket:a.bucket.key(),pair:a.pair.key(),maker:a.maker.key(),taker:a.taker.key(),
        mark:p.mark,maker_pnl:r.maker_pnl,maker_payout:r.maker_payout,taker_payout:r.taker_payout,fee:total_fee});
    Ok(())
}

#[derive(Accounts)]
#[instruction(terms:PairOrderTerms)]
pub struct PlaceHybridOrder<'info>{
    #[account(seeds=[CONFIG_SEED],bump=config.bump)]
    pub config:Box<Account<'info,GlobalConfig>>,
    #[account(seeds=[HYBRID_MASTER,config.key().as_ref()],bump=master.bump,has_one=config)]
    pub master:Box<Account<'info,HybridMasterVault>>,
    #[account(seeds=[HYBRID_BUCKET,master.key().as_ref(),bucket.market.as_ref()],bump=bucket.bump,has_one=master)]
    pub bucket:Box<Account<'info,HybridMarketBucket>>,
    #[account(seeds=[HYBRID_POLICY,bucket.key().as_ref()],bump=policy.bump,has_one=bucket)]
    pub policy:Box<Account<'info,HybridRiskPolicy>>,
    #[account(seeds=[BOOK,bucket.market.as_ref()],bump,has_one=config,constraint=book.market==bucket.market)]
    pub book:Box<Account<'info,MarketBook>>,
    /// CHECK: canonical feed validated by priced.
    pub feed:UncheckedAccount<'info>,
    #[account(mut,seeds=[HYBRID_TRADER,master.key().as_ref(),maker.key().as_ref()],bump=trader.bump,has_one=master,constraint=trader.owner==maker.key())]
    pub trader:Box<Account<'info,HybridTrader>>,
    #[account(init,payer=maker,space=8+HybridOrder::INIT_SPACE,seeds=[HYBRID_ORDER,trader.key().as_ref(),&terms.nonce.to_le_bytes()],bump)]
    pub order:Box<Account<'info,HybridOrder>>,
    #[account(mut)]
    pub maker:Signer<'info>,
    pub system_program:Program<'info,System>,
}
#[derive(Accounts)]
pub struct CancelHybridOrder<'info>{
    #[account(mut,close=maker,seeds=[HYBRID_ORDER,order.trader.as_ref(),&order.terms.nonce.to_le_bytes()],bump=order.bump,has_one=maker)]
    pub order:Account<'info,HybridOrder>,
    /// CHECK: immutable recipient from order; does not need to sign expiry.
    #[account(mut)]
    pub maker:UncheckedAccount<'info>,
    pub actor:Signer<'info>,
}
#[derive(Accounts)]
#[instruction(intent:OpenIntent)]
pub struct FillHybridOrder<'info>{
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
    /// CHECK: canonical feed verified by priced.
    pub feed:UncheckedAccount<'info>,
    #[account(mut,seeds=[HYBRID_MARGIN,master.key().as_ref()],bump=margin_vault.bump,has_one=master)]
    pub margin_vault:Box<Account<'info,HybridMarginVault>>,
    #[account(mut,seeds=[HYBRID_TREASURY,master.key().as_ref()],bump=treasury.bump,has_one=master)]
    pub treasury:Box<Account<'info,HybridTreasury>>,
    #[account(mut,seeds=[HYBRID_TRADER,master.key().as_ref(),taker.key().as_ref()],bump=trader.bump,has_one=master,constraint=trader.owner==taker.key())]
    pub trader:Box<Account<'info,HybridTrader>>,
    #[account(mut,seeds=[HYBRID_ORDER,order.trader.as_ref(),&order.terms.nonce.to_le_bytes()],bump=order.bump,has_one=maker,has_one=bucket)]
    pub order:Box<Account<'info,HybridOrder>>,
    #[account(init,payer=taker,space=8+HybridPair::INIT_SPACE,seeds=[HYBRID_PAIR,order.key().as_ref(),taker.key().as_ref(),&intent.nonce.to_le_bytes()],bump)]
    pub pair:Box<Account<'info,HybridPair>>,
    /// CHECK: bound immutable maker; receives unused order rent.
    #[account(mut)]
    pub maker:UncheckedAccount<'info>,
    #[account(mut)]
    pub taker:Signer<'info>,
    pub system_program:Program<'info,System>,
}
#[derive(Accounts)]
pub struct FinishHybridPair<'info>{
    #[account(seeds=[CONFIG_SEED],bump=config.bump)]
    pub config:Box<Account<'info,GlobalConfig>>,
    #[account(mut,seeds=[HYBRID_MASTER,config.key().as_ref()],bump=master.bump,has_one=config)]
    pub master:Box<Account<'info,HybridMasterVault>>,
    #[account(mut,seeds=[HYBRID_BUCKET,master.key().as_ref(),bucket.market.as_ref()],bump=bucket.bump,has_one=master)]
    pub bucket:Box<Account<'info,HybridMarketBucket>>,
    #[account(seeds=[BOOK,bucket.market.as_ref()],bump,has_one=config,constraint=book.market==bucket.market)]
    pub book:Box<Account<'info,MarketBook>>,
    /// CHECK: canonical feed validated by priced.
    pub feed:UncheckedAccount<'info>,
    #[account(mut,seeds=[HYBRID_MARGIN,master.key().as_ref()],bump=margin_vault.bump,has_one=master)]
    pub margin_vault:Box<Account<'info,HybridMarginVault>>,
    #[account(mut,seeds=[HYBRID_TREASURY,master.key().as_ref()],bump=treasury.bump,has_one=master)]
    pub treasury:Box<Account<'info,HybridTreasury>>,
    #[account(mut,close=taker,seeds=[HYBRID_PAIR,pair.order.as_ref(),pair.taker.as_ref(),&pair.taker_nonce.to_le_bytes()],bump=pair.bump,has_one=bucket,has_one=maker,has_one=taker)]
    pub pair:Box<Account<'info,HybridPair>>,
    /// CHECK: immutable recipient bound by pair.
    #[account(mut)]
    pub maker:UncheckedAccount<'info>,
    /// CHECK: immutable recipient and original pair rent payer.
    #[account(mut)]
    pub taker:UncheckedAccount<'info>,
    pub actor:Signer<'info>,
}

#[cfg(test)]
mod tests{
    use super::*;
    #[test]
    fn exact_split_preserves_caps_and_escrow(){
        let s=1_000_000_000u64;let p=1_000_000_000u128;
        let t=PairOrderTerms{nonce:0,maker_side:TradeSide::Short,maker_margin:s,maker_leverage:100,
            taker_margin:s,taker_leverage:100,maker_cap:s,taker_cap:s,limit_price:p,expires_at_slot:100,atomic_close_consent:true};
        let (a,b,f,g)=split_terms(t,100*s,40*s,p).unwrap();
        let b=b.unwrap();
        assert_eq!(a.maker_margin+b.maker_margin,s);
        assert_eq!(a.taker_cap+b.taker_cap,s);
        assert_eq!(f+g,60_000_000);
        assert!(split_terms(t,100*s,40*s+1,p).is_err());
        assert!(split_terms(t,100*s,100*s-100,p).is_err());
        assert!(split_terms(t,100*s,0,p).is_err());
        let tiny=PairOrderTerms{maker_leverage:1,taker_leverage:1,maker_margin:20_000_002,taker_margin:20_000_002,
            maker_cap:20_000_002,taker_cap:20_000_002,..t};
        assert!(split_terms(tiny,20_000_002,10_000_001,p).is_err()); // two ceil fees exceed original
    }
    #[test]
    fn pair_conserves_even_with_gap_and_rounding(){
        let s=1_000_000_000;let entry=1_000_000_000u128;
        for side in [TradeSide::Long,TradeSide::Short]{
            let t=PairOrderTerms{nonce:0,maker_side:side,maker_margin:s,maker_leverage:100,taker_margin:s,
                taker_leverage:100,maker_cap:s,taker_cap:s,limit_price:entry,expires_at_slot:100,atomic_close_consent:true};
            for mark in [1,entry-1,entry,entry+1,entry*2,entry*100]{
                let r=pair_quote(&t,entry,mark).unwrap();
                assert_eq!(r.maker_payout+r.taker_payout+r.maker_fee+r.taker_fee,2*s);
                assert!(r.maker_pnl.abs()<=i128::from(s));
                if mark==entry{assert!(!r.trigger);}
                if mark==1||mark>=entry*2{assert!(r.trigger);}
            }
        }
    }
}
