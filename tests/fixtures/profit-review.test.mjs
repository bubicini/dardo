import test from "node:test";
import assert from "node:assert/strict";
import {Keypair,Transaction,Connection} from "@solana/web3.js";
import {dardoInstructions,decodeReservedOpen,decodeProfitPolicy,profitPolicyAddress,DARDO_PROGRAM_ID} from "../../packages/sdk/instructions.ts";
import {MARKET,MINT} from "../../apps/web/app/r07/live/devnet.ts";
import {openQuote,marginRange,availableLeverage,openingBlocker,compactSol} from "../../apps/web/app/r07/live/admission.ts";
import {planAction,refreshTradePlan,recheckPlan} from "../../apps/web/app/r07/live/transaction.ts";
import {withReviewedBudget} from "../../apps/web/app/r07/live/reviewed-wire.ts";
import {validatePacket} from "../../apps/web/app/api/terminal/packet.ts";
const SOL=1000000000n,owner=Keypair.generate(),blockhash=Keypair.generate().publicKey.toBase58();
const p={maxPositionReserve:100n*SOL,maxTotalReserved:300n*SOL,maxPositionNotional:100n*SOL,
  maxGrossOi:200n*SOL,maxSkew:100n*SOL,minDepth:SOL/4n,minAge:3600n,maxVolatility:300n,maxLeverage:10,utilization:4000n};
const state={mint:MINT.toBase58(),market:MARKET.toBase58(),owner:owner.publicKey.toBase58(),margin:{free:20n*SOL,nonce:0n},walletSol:0n,
  oracle:{status:"Active",age:86400n,depth:SOL/2n,volatility:10n,mark:1000000000n,sequence:1n},
  active:true,cap:10,capital:1000n*SOL,reserved:0n,longOi:0n,shortOi:0n,slot:1n,context:1,
  terms:{cap:0n,openBps:6n,closeBps:6n,koBps:8500n,rewardCap:10000000n},profitPolicy:p};
const policyData=Buffer.alloc(101);
policyData.set([231,117,26,223,19,76,149,146]);policyData.set(MARKET.toBuffer(),8);
[p.maxPositionReserve,p.maxTotalReserved,p.maxPositionNotional,p.maxGrossOi,p.maxSkew,p.minDepth,p.minAge]
  .forEach((v,i)=>policyData.writeBigUInt64LE(v,40+i*8));
policyData.writeUInt16LE(Number(p.maxVolatility),96);policyData[98]=p.maxLeverage;policyData.writeUInt16LE(Number(p.utilization),99);
const policyAccount={data:policyData,owner:DARDO_PROGRAM_ID,executable:false,lamports:1,rentEpoch:0};
const connection=new Connection("http://127.0.0.1:1",{fetch:async()=>{throw Error("unexpected RPC");}});
connection.getAccountInfo=async key=>{assert.ok(key.equals(profitPolicyAddress(MARKET)));return policyAccount;};
test("candidate terminal signs useful nominal and exact reserve, refuses changed capacity",async()=>{
  assert.deepEqual(decodeProfitPolicy(MARKET,policyAccount),p);
  assert.equal(marginRange(state,"long",10).upper,10n*SOL);
  assert.equal(openQuote(state,"long",SOL,10).reserve,100n*SOL);
  assert.equal(openQuote(state,"short",SOL,10).reserve,10n*SOL);
  assert.equal(marginRange({...state,profitPolicy:null},"long",10),null);
  assert.equal(marginRange({...state,oracle:{...state.oracle,depth:p.minDepth-1n}},"long",10),null);
  assert.equal(marginRange(state,"long",25),null);
  const plan=await planAction(connection,state,{kind:"open",side:"long",margin:SOL,leverage:10});
  assert.equal(plan.trade.profitReserve,100n*SOL);
  const refreshed=await refreshTradePlan(connection,plan,{...state,slot:2n,oracle:{...state.oracle,sequence:2n}});
  assert.equal(decodeReservedOpen(refreshed.instructions.at(-1).data).data.profitReserve,100n*SOL);
  assert.equal(decodeReservedOpen(refreshed.instructions.at(-1).data).data.intent.sequence,2n);
  await assert.rejects(recheckPlan(connection,plan,{...state,reserved:250n*SOL}),/reserve|risk/i);
  await assert.rejects(recheckPlan(connection,plan,{...state,terms:{...state.terms,cap:4n}}),/changed/);
});
test("gateway rejects disabled, altered, wrong-policy and suspended reserved opens",async t=>{
  const before=process.env.DARDO_EXPLICIT_PROFIT_REVIEW;
  t.after(()=>{if(before===undefined)delete process.env.DARDO_EXPLICIT_PROFIT_REVIEW;else process.env.DARDO_EXPLICIT_PROFIT_REVIEW=before;});
  const plan=await planAction(connection,state,{kind:"open",side:"long",margin:SOL,leverage:10});
  const wire=ix=>{
    const tx=withReviewedBudget(new Transaction({feePayer:owner.publicKey,recentBlockhash:blockhash}).add(ix));tx.sign(owner);
    return tx.serialize().toString("base64");
  };
  const ix=plan.instructions.at(-1);
  delete process.env.DARDO_EXPLICIT_PROFIT_REVIEW;
  await assert.rejects(validatePacket(connection,wire(ix),true),/invalid_parameters/);
  process.env.DARDO_EXPLICIT_PROFIT_REVIEW="1";
  assert.ok((await validatePacket(connection,wire(ix),true,async()=>true)).opens);
  await assert.rejects(validatePacket(connection,wire(ix),true,async()=>false),/opening_suspended/);
  const sdk=dardoInstructions({connection});
  const oversized=await sdk.openReserved(MARKET,owner.publicKey,"long",SOL,10,
    {nonce:0n,sequence:1n,expiresAtSlot:129n,limitPrice:state.oracle.mark,maxOpenFee:SOL},101n*SOL,"live");
  await assert.rejects(validatePacket(connection,wire(oversized),true),/invalid_parameters/);
  const wrong=await sdk.openReserved(Keypair.generate().publicKey,owner.publicKey,"long",SOL,10,
    {nonce:0n,sequence:1n,expiresAtSlot:129n,limitPrice:state.oracle.mark,maxOpenFee:SOL},100n*SOL,"live");
  await assert.rejects(validatePacket(connection,wire(wrong),true),/instruction|account keys|invalid_parameters/);
});

test("pilot reserves are sized to exposure instead of draining the whole book",()=>{
 const policy={...p,maxPositionReserve:800000000n,maxTotalReserved:800000000n,maxPositionNotional:10n*SOL,maxGrossOi:20n*SOL,maxSkew:10n*SOL,minDepth:10n*SOL,minAge:2592000n,maxVolatility:25n,maxLeverage:100};
 let s={...state,pilot:true,cap:100,capital:2n*SOL,profitPolicy:policy,oracle:{...state.oracle,depth:65n*SOL,age:3000000n}};
 for(let i=0;i<4;i++){
   const q=openQuote(s,"long",SOL/100n,100);
   assert.equal(q.notional,SOL);assert.equal(q.reserve,SOL/5n);
   s={...s,reserved:s.reserved+q.reserve,longOi:s.longOi+q.notional};
 }
 assert.equal(s.reserved,800000000n);assert.equal(marginRange(s,"long",100),null);
 assert.equal(openQuote({...s,reserved:600000000n,longOi:3n*SOL},"long",SOL/100n,100,200000000n).reserve,200000000n);
 assert.throws(()=>openQuote({...s,reserved:700000000n},"long",SOL/100n,100,200000000n),/reserve/i);
});

import {TCG_LIMITS,isTcgPolicy} from "../../apps/web/app/r07/live/tcg-pilot.ts";
test("TCG consent is exact and explicit reserves share the isolated budget",()=>{
 assert.equal(isTcgPolicy(TCG_LIMITS),true);assert.equal(isTcgPolicy({...TCG_LIMITS,maxLeverage:100}),false);
 const s={...state,secondaryPilot:true,profitPolicy:TCG_LIMITS,capital:100000000n,oracle:{...state.oracle,depth:3108763741n}};
 const q=openQuote(s,"long",10000000n,10);assert.equal(q.reserve,20000000n);assert.equal(q.notional,100000000n);
 assert.throws(()=>openQuote(s,"long",10000000n,25),/risk/i);
});

test("fresh funded wallet: risk policy blocks high volatility even at 1x; not a deposit requirement",()=>{
 const policy={...p,maxPositionReserve:800000000n,maxTotalReserved:800000000n,maxPositionNotional:10n*SOL,maxGrossOi:20n*SOL,maxSkew:10n*SOL,minDepth:10n*SOL,minAge:2592000n,maxVolatility:25n,maxLeverage:100};
 const healthy={...state,pilot:true,cap:10,capital:2n*SOL,profitPolicy:policy,margin:null,walletSol:SOL,
   oracle:{...state.oracle,depth:65n*SOL,age:3000000n,volatility:25n}};
 assert.equal(availableLeverage(healthy,"long",SOL/100n),10);
 assert.ok(openQuote(healthy,"long",SOL/100n,2).shortfall>0n);
 const volatile={...healthy,oracle:{...healthy.oracle,volatility:26n}};
 assert.equal(availableLeverage(volatile,"long",SOL/100n),0);
 assert.equal(openingBlocker(volatile,1),"Volatility limit · new entries paused");
 assert.throws(()=>openQuote(volatile,"long",SOL/100n,1),/Volatility limit/);
 assert.equal(openingBlocker({...healthy,oracle:{...healthy.oracle,depth:policy.minDepth-1n}},1),"Liquidity below risk minimum");
});

test("product minimum is symmetric and display precision never changes lamports",()=>{for(const side of ["long","short"]){assert.throws(()=>openQuote(state,side,9999999n,1),/Minimum margin 0.01 SOL/);assert.equal(openQuote(state,side,10000000n,1).margin,10000000n);}});

test("compact SOL preserves nonzero dust and truncates visual precision only",()=>{assert.equal(compactSol(999338632n),"0.999 SOL");assert.equal(compactSol(-38568n),"−<0.001 SOL");assert.equal(compactSol(0n),"0 SOL");assert.equal(compactSol(10000000n,false),"0.01");});
