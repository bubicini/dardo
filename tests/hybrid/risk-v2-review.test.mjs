import {test} from "node:test";
import assert from "node:assert/strict";
import {PublicKey,Keypair} from "@solana/web3.js";
import {decodeRiskV2Tail} from "../../packages/sdk/hybrid-risk-v2.ts";
import {reviewHybridOpening,reviewHybridOpeningV2,reviewHybridLifecycleV2} from "../../services/hybrid/admission.mjs";
const S=1000000000n,limits={maxPositionNotional:2n*S,maxGrossOi:4n*S,maxPositionReserve:S/50n,maxTotalReserved:S/5n,maxSkew:2n*S,minDepth:10n*S,minAge:2592000n,maxLeverage:100,maxVolatilityBps:25,utilizationBps:4000};
const bytes=()=>{const d=Buffer.alloc(166);d.write("DARDOV2!",102);d.fill(42,110,142);d.writeBigUInt64LE(S,142);d.writeBigUInt64LE(2n*S,150);d.writeBigUInt64LE(1000n,158);return d;};
test("canonical extension offsets, expiry and malformed tails",()=>{
 const d=bytes(),v=decodeRiskV2Tail(d,limits,1n);
 assert.equal(v.evidenceHash,"2a".repeat(32));assert.equal(v.stressPositionNotional,S);assert.equal(v.stressGrossOi,2n*S);assert.equal(v.entryAllowed,true);
 assert.equal(decodeRiskV2Tail(d,limits,1000n).entryAllowed,false);
 assert.throws(()=>decodeRiskV2Tail(d.subarray(0,102),limits,1n));
 for(const offset of [102,110,142,150,158]){const x=bytes();x.fill(0,offset,offset+(offset===110?32:8));assert.throws(()=>decodeRiskV2Tail(x,limits,1n));}
});
const owner=Keypair.generate().publicKey,market=Keypair.generate().publicKey,mint=Keypair.generate().publicKey;
const snapshot=()=>({owner,market,mode:"live",active:true,slot:1n,context:1,oracle:{status:"Active",age:3000000n,depth:65n*S,volatility:47n,mark:S,sequence:10n},publishers:[],sourceCap:10,globalCap:100,bookCap:100,limits,capital:S,reserved:0n,floor:S/10n,bucketReserved:0n,longOi:0n,shortOi:0n,locked:0n,walletSol:S,traderNonce:0n,orders:[],positions:[],pairs:[],rents:new Map([[81,1000n],[170,1000n],[189,1000n],[245,1000n]]),riskV2:decodeRiskV2Tail(bytes(),limits,1n)});
const request={side:"long",margin:S/10n,leverage:10,intent:{nonce:0n,sequence:10n,expiresAtSlot:100n,limitPrice:S,maxOpenFee:S},allowPair:false,allowVault:true,minProfitCap:1n,minMatchedNotional:0n,maxTotalOpenFee:S,vaultProfitCap:()=>S/100n};
const options={networkFeeBudget:10000n};
test("V2 vault review preserves source, expiry and stress limits; V1 denies V2",()=>{
 const s=snapshot();
 assert.throws(()=>reviewHybridOpening(s,request,options),/version mismatch/);
 const v1={...s};delete v1.riskV2;
 assert.throws(()=>reviewHybridOpening(v1,request,options),/oracle or market/);
 const q=reviewHybridOpeningV2(s,request,options);
 assert.equal(q.executionAuthorized,false);assert.equal(q.projected.long,S);
 assert.throws(()=>reviewHybridOpeningV2({...s,sourceCap:5},request,options),/leverage tier/);
 assert.throws(()=>reviewHybridOpeningV2({...s,longOi:2n*S},request,options),/exposure/);
 assert.throws(()=>reviewHybridOpeningV2({...s,riskV2:{...s.riskV2,stressPositionNotional:S-1n}},request,options),/position/);
 assert.throws(()=>reviewHybridOpeningV2({...s,slot:1000n},request,options),/expired/);
});
test("V2 funded order reviews count both legs and reject expired policy",()=>{
 const s=snapshot(),r={action:"place-order",owner,mint,side:"short",makerMargin:S/10n,makerLeverage:10,takerMargin:S/10n,takerLeverage:10,makerCap:S/100n,takerCap:S/100n,limitPrice:S,maxOpenFee:S};
 const intent={nonce:0n,expiresAtSlot:100n};
 assert.equal(reviewHybridLifecycleV2(s,r,intent,options).executionAuthorized,false);
 assert.throws(()=>reviewHybridLifecycleV2({...s,longOi:1n},r,intent,options),/paired exposure/);
 assert.throws(()=>reviewHybridLifecycleV2({...s,riskV2:{...s.riskV2,entryAllowed:false}},r,intent,options),/expired/);
});
