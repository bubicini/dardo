import test from "node:test";
import assert from "node:assert/strict";
import * as engine from "../../services/hybrid/clearing.mjs";
function suite(test,a,e){
 const S=1000000000n,P=1000000000000000000n;
 const setup=(vault=100n*S,floor=10n*S)=>e.createLedger({vault,floor,protocolOwner:"D",wallets:[["A",1000n*S],["B",1000n*S],["C",1000n*S],["D",1000n*S]],markets:["CLAUDIA","NIO"].map(id=>({id,maxGross:100000n*S,maxReserve:100n*S,maxSkew:100000n*S,maxLeverage:100}))});
 const order=(owner,side,margin=S,leverage=10,profitCap=S)=>({owner,side,margin,leverage,profitCap,entry:P});
 test("global vault reserves across markets without double spending",()=>{
  let s=setup();s=e.openVault(s,"CLAUDIA",order("A","long",S,100,60n*S)).state;
  a.throws(()=>e.openVault(s,"NIO",order("B","long",S,100,31n*S)),/protected-vault/);
  s=e.openVault(s,"NIO",order("B","long",S,100,30n*S)).state;
  a.equal(e.exposure(s).reserved,90n*S);a.ok(e.invariant(s));a.throws(()=>e.withdraw(s,"D",S),/withdrawal-capacity/);
 });
 test("matched legs need zero LP only with mutual co-close consent and backed caps",()=>{
  const s=setup(0n,0n),l={...order("A","long",S/10n,10,S/10n),atomicCloseConsent:true},r={...order("B","short",S/10n,10,S/10n),atomicCloseConsent:true};
  a.throws(()=>e.openPair(s,"NIO",l,{...r,atomicCloseConsent:false}),/invalid-pair/);
  a.throws(()=>e.openPair(s,"NIO",{...l,profitCap:S},r),/unfunded-pair/);
  a.throws(()=>e.openPair(s,"NIO",l,{...r,owner:"A"}),/invalid-pair/);
  const x=e.openPair(s,"NIO",l,r);a.equal(e.exposure(x.state).reserved,0n);a.equal(e.exposure(x.state).paired,S);
  const y=e.close(x.state,x.position.id,P*105n/100n,{actor:"A"});a.equal(y.settlements[0].pnl,50000000n);a.equal(y.settlements[1].pnl,-50000000n);a.equal(y.state.positions.size,0);a.ok(e.invariant(y.state));
  a.throws(()=>e.close(y.state,x.position.id,P,{actor:"A"}),/invalid-close/);
 });
 test("five matched fills plus residual LP fill; opposite exit cannot strand exposure",()=>{
  let s=setup(),ids=[];
  for(let i=0;i<5;i++){const x=e.openPair(s,"CLAUDIA",{...order("A","long",S/10n,10,S/10n),atomicCloseConsent:true},{...order("B","short",S/10n,10,S/10n),atomicCloseConsent:true});s=x.state;ids.push(x.position.id);}
  s=e.openVault(s,"CLAUDIA",order("A","long",S/2n,10,S)).state;
  const b=e.exposure(s,"CLAUDIA");a.equal(b.long,10n*S);a.equal(b.short,5n*S);a.equal(b.paired,5n*S);a.equal(b.reserved,S);
  s=e.close(s,ids[0],P,{actor:"B"}).state;const q=e.exposure(s,"CLAUDIA");a.equal(q.long,9n*S);a.equal(q.short,4n*S);a.equal(q.unmatchedSkew,5n*S);a.ok(e.invariant(s));
 });
 test("independent positions never net away contractual caps",()=>{
  let s=setup();s=e.openVault(s,"NIO",order("A","long",S,100,20n*S)).state;s=e.openVault(s,"NIO",order("B","short",S,100,20n*S)).state;
  a.equal(e.exposure(s).unmatchedSkew,0n);a.equal(e.exposure(s).reserved,40n*S);a.equal(e.exposure(s).paired,0n);a.ok(e.invariant(s));
 });
 test("gap KO and capped profit preserve assets and authorization",()=>{
  const x=e.openVault(setup(),"NIO",order("A","long",S,100,20n*S));
  a.throws(()=>e.close(x.state,x.position.id,P,{actor:"C"}),/close-not-authorized/);
  a.throws(()=>e.close(x.state,x.position.id,P,{permissionless:true}),/close-not-authorized/);
  const y=e.close(x.state,x.position.id,P*3n,{permissionless:true});a.equal(y.settlements[0].pnl,20n*S);a.ok(e.invariant(y.state));a.ok(y.state.vault>=y.state.floor);
  const z=e.close(x.state,x.position.id,1n,{permissionless:true});a.equal(z.settlements[0].payout,0n);a.ok(e.invariant(z.state));a.ok(e.invariant(x.state));
 });
 test("100x capacity uses actual reserve and wallet, not arbitrary 0.1 SOL ceiling",()=>{
  const c=e.capacity(setup(),"NIO",{owner:"A",side:"long",leverage:100,entry:P});
  a.equal(c.maxMargin,4500000000n);a.equal(c.maxNotional,450n*S);
  a.equal(e.capacity(setup(0n,0n),"NIO",{owner:"A",side:"long",leverage:100,entry:P}).maxMargin,0n);
 });
 test("fee split exact, withdrawal guarded, failed call leaves original unchanged",()=>{
  const s=setup(),x=e.openVault(s,"NIO",order("A","long",S,100,20n*S));
  a.equal(x.state.treasury,30000000n);a.equal(x.state.vault,s.vault+30000000n);
  a.throws(()=>e.withdraw(x.state,"D",71n*S),/withdrawal-capacity/);a.throws(()=>e.withdraw(x.state,"A",1n),/withdrawal-authority/);
  a.equal(s.positions.size,0);a.equal(s.wallets.get("A"),1000n*S);a.ok(e.invariant(x.state));
  a.ok(e.invariant(e.fund(s,"D",S)));a.ok(e.invariant(e.withdraw(s,"D",S)));
 });
 test("different entry or nominal and same owner fail closed",()=>{
  const s=setup(),l={...order("A","long",S,10,S),atomicCloseConsent:true},b={...order("B","short",S,10,S),atomicCloseConsent:true};
  for(const bad of [{...b,entry:P+1n},{...b,leverage:11},{...b,owner:"A"}])a.throws(()=>e.openPair(s,"CLAUDIA",l,bad),/invalid-pair/);
 });
 test("2000 deterministic gap settlements conserve all balances",()=>{
  let seed=13n;const rand=n=>{seed=(seed*1664525n+1013904223n)%4294967296n;return seed%n;};
  for(let i=0;i<2000;i++){
   const s=setup(),m=10000000n+rand(S),l=1+Number(rand(100n)),n=m*BigInt(l),side=i%2?"long":"short",cap=side==="short"?(n<S?n:S):S;
   const x=e.openVault(s,i%2?"NIO":"CLAUDIA",order("A",side,m,l,cap)),y=e.close(x.state,x.position.id,1n+rand(4000000000n)*1000000000n,{actor:"A"});
   a.equal(e.assets(y.state),s.totalAssets);a.ok(y.state.vault>=y.state.floor);a.ok(e.invariant(y.state));
  }
 });
}
suite(test,assert,engine);
