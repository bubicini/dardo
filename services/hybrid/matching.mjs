// H1.2 reference order lifecycle. Separate escrow ledger; no network/signatures.
import * as core from "./clearing.mjs";
function buildMatching(core){
 const BPS=10000n,MIN=10000000n,U64=(1n<<64n)-1n,MAX_PRICE=100000000000000000000000n,MAX_NOTIONAL=1000000000000000n;
 const min=(a,b)=>a<b?a:b,ceil=(a,b)=>(a+b-1n)/b;
 const ok=(v,reason)=>{if(!v)throw Error(reason)};
 const uint=v=>typeof v==="bigint"&&v>=0n&&v<=U64,price=v=>uintOr128(v)&&v>0n&&v<=MAX_PRICE;
 function uintOr128(v){return typeof v==="bigint"&&v>=0n;}
 const fee=n=>ceil(n*6n,BPS),cap=(n,b)=>n*b/BPS;
 const positiveRate=b=>uint(b)&&b>0n&&b<=100000n;
 const sum=(a)=>a.reduce((x,y)=>x+y,0n);
 const gcd=(a,b)=>b===0n?a:gcd(b,a%b);
 const lcm=(a,b)=>a/gcd(a,b)*b;
 function clone(s){return {...s,revision:s.revision+1n,orders:new Map(s.orders),nonces:new Map(s.nonces),ledger:{...s.ledger,wallets:new Map(s.ledger.wallets)}};}
 function locked(s){return sum([...s.orders.values()].map(o=>o.marginRemaining+o.feeRemaining));}
 function invariant(s){
  core.invariant(s.ledger);
  ok([s.totalAssets,s.revision,s.slot,s.nextOrder,...s.nonces.values()].every(uint),"invalid-book");
  ok(s.ledger.totalAssets+locked(s)===s.totalAssets,"escrow-conservation");
  for(const [id,o] of s.orders){
   ok(id===o.id&&s.ledger.wallets.has(o.owner)&&s.ledger.markets.has(o.market)&&uint(o.marginRemaining)&&o.marginRemaining>=MIN&&uint(o.feeRemaining)&&o.feeRemaining>=fee(o.marginRemaining*BigInt(o.leverage)),"resting-order-backing");
  }
  return true;
 }
 function createBook(ledger,{slot=0n}={}){
  core.invariant(ledger);ok(uint(slot),"invalid-slot");
  const s={ledger,slot,revision:0n,nextOrder:1n,orders:new Map(),nonces:new Map(),totalAssets:ledger.totalAssets};
  invariant(s);return s;
 }
 function consume(s,owner,nonce){
  ok(uint(nonce)&&nonce===(s.nonces.get(owner)??0n)&&nonce<U64,"order-nonce");
  s.nonces.set(owner,nonce+1n);
 }
 function walletTransfer(s,owner,amount,toEscrow){
  ok(uint(amount)&&s.ledger.wallets.has(owner),"wallet-identity");
  const balance=s.ledger.wallets.get(owner),v=toEscrow?balance-amount:balance+amount;
  ok(uint(v),"wallet-capacity");
  s.ledger.wallets.set(owner,v);
  s.ledger.totalAssets+=toEscrow?-amount:amount;
 }
 function common(s,o,actor){
  const p=s.ledger.markets.get(o.market);
  ok(actor===o.owner&&s.ledger.wallets.has(o.owner),"order-authority");
  ok(p&&["long","short"].includes(o.side)&&uint(o.margin)&&o.margin>=MIN&&Number.isInteger(o.leverage)&&o.leverage>=1&&o.leverage<=p.maxLeverage&&price(o.limitPrice)&&uint(o.expiry)&&o.expiry>s.slot&&o.expiry-s.slot<=10000n&&positiveRate(o.pairProfitBps)&&o.atomicCloseConsent===true,"invalid-order-terms");
  const n=o.margin*BigInt(o.leverage);
  ok(n<=MAX_NOTIONAL&&fee(n)<o.margin*8500n/BPS&&(o.side!=="short"||o.pairProfitBps<=BPS),"invalid-order-economics");
  return n;
 }
 function place(state,o,{actor}={}){
  invariant(state);const s=clone(state),n=common(s,o,actor);
  ok(s.orders.size<256,"book-order-limit");consume(s,o.owner,o.nonce);
  // Each fill is >=MIN margin. Rounding may charge at most one extra
  // lamport per fill relative to a single rounded fee.
  const feeBudget=fee(n)+o.margin/MIN;
  walletTransfer(s,o.owner,o.margin+feeBudget,true);
  const id=String(s.nextOrder);s.nextOrder++;
  const row=Object.freeze({id,priority:s.nextOrder-1n,owner:o.owner,market:o.market,side:o.side,leverage:o.leverage,limitPrice:o.limitPrice,expiry:o.expiry,pairProfitBps:o.pairProfitBps,atomicCloseConsent:true,marginRemaining:o.margin,feeRemaining:feeBudget});
  s.orders.set(id,row);invariant(s);return {state:s,order:row,executionAuthorized:false};
 }
 function remove(s,o){
  s.orders.delete(o.id);walletTransfer(s,o.owner,o.marginRemaining+o.feeRemaining,false);
 }
 function cancel(state,id,{actor}={}){
  invariant(state);const o=state.orders.get(id);ok(o&&actor===o.owner,"cancel-authority");
  const s=clone(state);remove(s,o);invariant(s);return s;
 }
 function expire(state,id){
  invariant(state);const o=state.orders.get(id);ok(o&&state.slot>=o.expiry,"order-not-expired");
  const s=clone(state);remove(s,o);invariant(s);return s;
 }
 function advance(state,slot,{actor}={}){
  invariant(state);ok(actor===state.ledger.protocolOwner&&uint(slot)&&slot>state.slot,"clock-authority-or-order");
  const s=clone(state);s.slot=slot;invariant(s);return s;
 }
 const acceptable=(side,mark,limit)=>side==="long"?mark<=limit:mark>=limit;
 function candidates(s,o,mark){
  return [...s.orders.values()].filter(r=>r.market===o.market&&r.side!==o.side&&r.owner!==o.owner&&s.slot<r.expiry&&acceptable(r.side,mark,r.limitPrice))
   .sort((a,b)=>a.limitPrice===b.limitPrice?(a.priority<b.priority?-1:1):o.side==="long"?(a.limitPrice<b.limitPrice?-1:1):(a.limitPrice>b.limitPrice?-1:1));
 }
 function fillSize(takerRemaining,takerLeverage,maker){
  const a=BigInt(takerLeverage),b=BigInt(maker.leverage),q=lcm(a,b);
  const ta=takerRemaining*a,ma=maker.marginRemaining*b;
  let n=min(ta,ma)/q*q;
  // Leave either zero or a valid minimum-margin remainder on both legs.
  // Reducing the size only increases both remainders.
  for(let i=0;i<3&&n>0n;i++){
   const tr=(ta-n)/a,mr=(ma-n)/b;
   if(tr>0n&&tr<MIN){n=(ta-MIN*a)/q*q;continue;}
   if(mr>0n&&mr<MIN){n=(ma-MIN*b)/q*q;continue;}
   break;
  }
  const tr=ta-n,mr=ma-n;
  if(n<MIN*a||n<MIN*b||n%q!==0n||n>ta||n>ma||(tr!==0n&&tr<MIN*a)||(mr!==0n&&mr<MIN*b))return 0n;
  return n;
 }
 function takeMaker(s,m,n){
  const mMargin=n/BigInt(m.leverage),f=fee(n);
  ok(marginValid(mMargin,m.marginRemaining)&&m.feeRemaining>=f,"maker-escrow");
  s.orders.delete(m.id);
  const remaining=m.marginRemaining-mMargin,feesLeft=m.feeRemaining-f;
  // Move exactly the filled collateral and fee back into the core wallet;
  // core.openPair immediately consumes them. Unused fee dust refunds on full fill.
  walletTransfer(s,m.owner,mMargin+f+(remaining===0n?feesLeft:0n),false);
  if(remaining>0n)s.orders.set(m.id,Object.freeze({...m,marginRemaining:remaining,feeRemaining:feesLeft}));
 }
 function marginValid(n,remaining){return n>=MIN&&n<=remaining&&(remaining===n||remaining-n>=MIN);}
 function route(state,o,{actor,mark,expectedRevision}={}){
  invariant(state);ok(expectedRevision===state.revision,"stale-route-revision");
  const s=clone(state),total=common(s,o,actor);
  ok(price(mark)&&acceptable(o.side,mark,o.limitPrice),"price-limit");
  ok(uint(o.minMatchedNotional)&&o.minMatchedNotional<=total&&uint(o.maxOpeningFee)&&uint(o.minTotalProfit)&&typeof o.allowVault==="boolean"&&positiveRate(o.vaultProfitBps)&&(o.side!=="short"||o.vaultProfitBps<=BPS),"invalid-route-authorization");
  // Do not use fees from earlier fills in this transaction to enlarge the
  // residual reserve. All risk room is measured on the pre-route ledger.
  const beforeVault=state.ledger.vault,beforeReserved=core.exposure(state.ledger).reserved;
  consume(s,o.owner,o.nonce);
  let remaining=o.margin,matched=0n,totalProfit=0n,openingFees=0n;const fills=[];
  for(const maker of candidates(s,o,mark)){
   if(remaining===0n||fills.length>=16)break;
   const n=fillSize(remaining,o.leverage,maker);
   if(!n)continue;
   const tm=n/BigInt(o.leverage),mm=n/BigInt(maker.leverage);
   const tc=cap(n,o.pairProfitBps),mc=cap(n,maker.pairProfitBps);
   if(!tc||!mc||tc>mm||mc>tm)continue; // Never lower signed caps silently.
   const t={owner:o.owner,side:o.side,margin:tm,leverage:o.leverage,entry:mark,profitCap:tc,atomicCloseConsent:true};
   const m={owner:maker.owner,side:maker.side,margin:mm,leverage:maker.leverage,entry:mark,profitCap:mc,atomicCloseConsent:true};
   takeMaker(s,maker,n);
   const x=core.openPair(s.ledger,o.market,t.side==="long"?t:m,t.side==="long"?m:t);
   s.ledger=x.state;remaining-=tm;matched+=n;totalProfit+=tc;openingFees+=fee(n);
   fills.push({kind:"pair",positionId:x.position.id,makerOrderId:maker.id,notional:n,takerMargin:tm,takerProfitCap:tc,makerMargin:mm,makerProfitCap:mc});
  }
  ok(matched>=o.minMatchedNotional,"minimum-matched-notional");
  if(remaining>0n){
   ok(o.allowVault&&remaining>=MIN,"residual-not-authorized");
   const n=remaining*BigInt(o.leverage),r=cap(n,o.vaultProfitBps);
   ok(r>0n&&beforeVault>=state.ledger.floor&&beforeReserved+r<=beforeVault-state.ledger.floor,"residual-pretrade-capacity");
   const x=core.openVault(s.ledger,o.market,{owner:o.owner,side:o.side,margin:remaining,leverage:o.leverage,entry:mark,profitCap:r});
   s.ledger=x.state;totalProfit+=r;openingFees+=fee(n);
   fills.push({kind:"vault",positionId:x.position.id,notional:n,takerMargin:remaining,takerProfitCap:r});
   remaining=0n;
  }
  ok(openingFees<=o.maxOpeningFee&&totalProfit>=o.minTotalProfit,"route-economics-limit");
  invariant(s);
  return {state:s,fills,matchedNotional:matched,vaultNotional:total-matched,totalProfitCap:totalProfit,openingFees,executionAuthorized:false};
 }
 function close(state,id,mark,auth){
  invariant(state);const s=clone(state),r=core.close(s.ledger,id,mark,auth);s.ledger=r.state;invariant(s);return {...r,state:s};
 }
 function fund(state,owner,amount){invariant(state);const s=clone(state);s.ledger=core.fund(s.ledger,owner,amount);invariant(s);return s;}
 function withdraw(state,owner,amount){invariant(state);const s=clone(state);s.ledger=core.withdraw(s.ledger,owner,amount);invariant(s);return s;}
 return {createBook,invariant,locked,place,cancel,expire,advance,route,close,fund,withdraw};
}
const engine=buildMatching(core);
export const {createBook,invariant,locked,place,cancel,expire,advance,route,close,fund,withdraw}=engine;
