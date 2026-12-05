import test from "node:test";
import assert from "node:assert/strict";
import * as core from "../../services/hybrid/clearing.mjs";
import * as book from "../../services/hybrid/matching.mjs";
function suite(test,a,core,b){
 const S=1000000000n,P=1000000000000000000n;
 const make=(v=100n*S,floor=10n*S,wallet=1000n*S)=>b.createBook(core.createLedger({vault:v,floor,protocolOwner:"D",wallets:["A","B","C","D","E","F","G"].map(x=>[x,wallet]),markets:["CLAUDIA","NIO"].map(id=>({id,maxGross:100000n*S,maxReserve:100n*S,maxSkew:100000n*S,maxLeverage:100}))}));
 const o=(owner,side,margin=S/10n,extra={})=>({owner,side,market:"NIO",margin,leverage:10,limitPrice:P,expiry:100n,nonce:0n,atomicCloseConsent:true,pairProfitBps:1000n,...extra});
 const t=(owner="A",extra={})=>({...o(owner,"long",S),minMatchedNotional:0n,maxOpeningFee:S,minTotalProfit:0n,allowVault:true,vaultProfitBps:2000n,...extra});
 const route=(s,order=t(),mark=P)=>b.route(s,order,{actor:order.owner,mark,expectedRevision:s.revision});
 const put=(s,order)=>b.place(s,order,{actor:order.owner});
 test("resting escrow actually locks margin and worst-case fee, exact cancellation and replay refusal",()=>{
  const s=make(),x=put(s,o("B","short"));a.ok(b.locked(x.state)>S/10n);
  a.equal(x.state.ledger.wallets.get("B"),s.ledger.wallets.get("B")-b.locked(x.state));
  a.throws(()=>put(x.state,o("B","short")),/order-nonce/);
  a.throws(()=>b.cancel(x.state,x.order.id,{actor:"A"}),/cancel-authority/);
  const y=b.cancel(x.state,x.order.id,{actor:"B"});a.equal(b.locked(y),0n);a.equal(y.ledger.wallets.get("B"),s.ledger.wallets.get("B"));a.ok(b.invariant(y));
  a.throws(()=>b.place(s,o("B","short"),{actor:"A"}),/order-authority/);
 });
 test("five actual resting shorts and LP residual fill atomically",()=>{
  let s=make();for(const owner of ["B","C","E","F","G"])s=put(s,o(owner,"short")).state;
  const x=route(s,t("A",{minMatchedNotional:5n*S,minTotalProfit:1500000000n}));
  a.equal(x.matchedNotional,5n*S);a.equal(x.vaultNotional,5n*S);a.equal(x.totalProfitCap,1500000000n);a.equal(x.fills.length,6);
  a.equal(b.locked(x.state),0n);a.equal(core.exposure(x.state.ledger,"NIO").reserved,S);a.equal(core.exposure(x.state.ledger,"NIO").long,10n*S);
  a.equal(s.orders.size,5);a.ok(b.invariant(x.state));
  let closed=x.state;for(const f of x.fills)closed=b.close(closed,f.positionId,P*105n/100n,{actor:"A"}).state;
  a.equal(closed.ledger.positions.size,0);a.ok(b.invariant(closed));
 });
 test("partial maker fill leaves valid collateral; exact cancellation releases only unfilled amount",()=>{
  const p=put(make(),o("B","short",S));const x=route(p.state,t("A",{margin:S/10n,allowVault:false,minMatchedNotional:S}));
  const rest=x.state.orders.get(p.order.id);a.equal(rest.marginRemaining,9n*S/10n);a.equal(x.matchedNotional,S);a.equal(x.vaultNotional,0n);
  const y=b.cancel(x.state,p.order.id,{actor:"B"});a.equal(b.locked(y),0n);a.equal(y.ledger.positions.size,1);a.ok(b.invariant(y));
 });
 test("entire split rolls back when residual unavailable or user limits fail",()=>{
  const p=put(make(0n,0n),o("B","short"));
  for(const order of [t(),t("A",{margin:S/10n,maxOpeningFee:0n}),t("A",{margin:S/10n,minTotalProfit:S}),t("A",{margin:S/10n,minMatchedNotional:S,allowVault:false,pairProfitBps:2000n})]){
   a.throws(()=>route(p.state,order),/residual-pretrade-capacity|route-economics-limit|minimum-matched-notional/);
   a.equal(p.state.orders.size,1);a.equal(p.state.ledger.positions.size,0);a.equal(p.state.nonces.get("A"),undefined);a.ok(b.invariant(p.state));
  }
 });
 test("expired, stale, wrong market, same owner and price-invalid orders do not fill",()=>{
  let s=make();const p=put(s,o("B","short",S/10n,{expiry:2n}));s=p.state;
  a.throws(()=>b.expire(s,p.order.id),/order-not-expired/);
  s=b.advance(s,2n,{actor:"D"});
  a.throws(()=>b.route(s,t("A"),{actor:"A",mark:P,expectedRevision:p.state.revision}),/stale-route-revision/);
  s=put(s,o("A","short",S/10n)).state;s=put(s,o("C","short",S/10n,{market:"CLAUDIA"})).state;
  s=put(s,o("E","short",S/10n,{limitPrice:P+1n})).state;
  a.throws(()=>route(s,t("A",{nonce:1n,margin:S/10n,minMatchedNotional:S,allowVault:false})),/minimum-matched-notional/);
  const y=b.expire(s,p.order.id);a.equal(y.orders.size,3);a.ok(b.invariant(y));
  a.throws(()=>route(y,t("A",{nonce:1n}),P+1n),/price-limit/);
 });
 test("best price then FIFO among eligible orders",()=>{
  let s=make();const ids=[];
  for(const [owner,limit] of [["B",P],["C",P-1n],["E",P-1n]]){const x=put(s,o(owner,"short",S/10n,{limitPrice:limit}));s=x.state;ids.push(x.order.id);}
  const x=route(s,t("A",{margin:2n*S/10n,allowVault:false,minMatchedNotional:2n*S}));
  a.equal(x.fills[0].makerOrderId,ids[1]);a.equal(x.fills[1].makerOrderId,ids[2]);a.ok(x.state.orders.has(ids[0]));
 });
 test("100x pair with explicit 1% nominal cap can clear without LP; no silent cap reduction",()=>{
  const p=put(make(0n,0n),o("B","short",S,{leverage:100,pairProfitBps:100n}));
  const order=t("A",{margin:S,leverage:100,pairProfitBps:100n,allowVault:false,minMatchedNotional:100n*S,minTotalProfit:S});
  const x=route(p.state,order);a.equal(x.matchedNotional,100n*S);a.equal(x.totalProfitCap,S);a.equal(core.exposure(x.state.ledger).reserved,0n);
  a.throws(()=>route(p.state,{...order,pairProfitBps:101n}),/minimum-matched-notional/);
  const y=b.close(x.state,x.fills[0].positionId,P/10n,{permissionless:true});a.ok(b.invariant(y.state));
  a.throws(()=>route(x.state,order),/order-nonce/);
 });
 test("unequal leverage exact lot, no dust or unbacked caps",()=>{
  const p=put(make(),o("B","short",S/10n,{leverage:20,pairProfitBps:500n}));
  const x=route(p.state,t("A",{margin:S/5n,allowVault:false,pairProfitBps:500n,minMatchedNotional:2n*S}));
  a.equal(x.matchedNotional,2n*S);a.equal(x.fills[0].makerMargin,S/10n);a.equal(x.fills[0].takerMargin,S/5n);a.ok(b.invariant(x.state));
 });
 test("uncommitted fee revenue cannot finance residual; locked funds never counted as LP",()=>{
  const p=put(make(0n,0n),o("B","short"));
  a.throws(()=>route(p.state,t("A",{margin:S/5n,vaultProfitBps:1n})),/residual-pretrade-capacity/);
  a.equal(p.state.ledger.vault,0n);a.ok(b.locked(p.state)>0n);
 });
}
suite(test,assert,core,book);
