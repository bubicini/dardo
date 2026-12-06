import test from "node:test";
import assert from "node:assert/strict";
import {hybridAutoTerms} from "../../apps/web/app/r07/hybrid-auto-terms.mjs";
import {createHybridReviewClient} from "../../apps/web/app/r07/hybrid-review-client.mjs";
import {createMultivenueReadiness} from "../../services/hybrid/multivenue-readiness.mjs";
const S=1000000000n,owner="2".repeat(44),mint="3".repeat(44),evidenceHash="e".repeat(64);
const m={mark:"824361456745092",maxReserve:String(2n*S),absoluteReserve:true,reserveByTier:{5:String(S/2n),10:String(S),25:String(S),50:String(2n*S),100:String(2n*S)}};
test("absolute reserve uses available funded capacity, not percentage or margin multiplier",()=>{
 const long=hybridAutoTerms(S/100n,100,"long",m),short=hybridAutoTerms(S/100n,100,"short",m);
 assert.equal(long.cap,2n*S);assert.equal(short.cap,S);assert.equal(long.absolute,true);assert.equal(long.bps,0n);
 assert.equal(hybridAutoTerms(S/100n,5,"long",m).cap,S/2n);
 assert.equal(hybridAutoTerms(0n,100,"long",m).cap,0n);
 assert.equal(hybridAutoTerms(S/100n,100,"long",{mark:m.mark,maxReserve:m.maxReserve}).absolute,false);
});
test("readiness is bound to both workers, exact policy, manifest and fresh timestamps",()=>{
 const manifestSha="a".repeat(64),approvalId="b".repeat(64),deploymentSha="c".repeat(64);
 const record=role=>({role,manifestSha,approvalId,deploymentSha,at:1000,expiresAt:300000,markets:[{mint,evidenceHash,ready:true}]});
 const rows={oracle:record("oracle"),keeper:record("keeper")};let now=1000;
 const ready=createMultivenueReadiness({root:"/private",manifestSha,approvalId,deploymentSha,now:()=>now,read:(_,role)=>rows[role]});
 assert.equal(ready(mint,evidenceHash),true);assert.equal(ready(mint,"d".repeat(64)),false);
 rows.keeper.markets[0].ready=false;assert.equal(ready(mint,evidenceHash),false);rows.keeper=record("keeper");
 rows.oracle.manifestSha="d".repeat(64);assert.equal(ready(mint,evidenceHash),false);rows.oracle=record("oracle");
 now=16001;assert.equal(ready(mint,evidenceHash),false);
 now=120000;rows.oracle.at=now;rows.keeper.at=now;assert.equal(ready(mint,evidenceHash),false);
 now=119999;rows.oracle.at=now;rows.keeper.at=now;assert.equal(ready(mint,evidenceHash),true);
});
test("wallet review rejects reduced or substituted absolute reserve before signing",async()=>{
 const body={owner,mint,side:"long",margin:String(S/100n),leverage:100,vaultProfitReserve:String(2n*S)};
 const correct={...body,profitCap:body.vaultProfitReserve,legs:[{kind:"vault",coClose:false,side:body.side,margin:body.margin,leverage:100,notional:String(S),profitCap:body.vaultProfitReserve}]};
 let review=correct;
 const client=createHybridReviewClient({connectedOwner:()=>owner,now:()=>1000,fetcher:async()=>Response.json({ok:true,result:{review,executionAuthorized:false,id:"a".repeat(48),digest:"b".repeat(64),unsignedWire:"AAAA",expiresAt:20000}})});
 assert.equal((await client.prepare(body)).review.profitCap,body.vaultProfitReserve);
 review={...correct,profitCap:String(S)};await assert.rejects(client.prepare(body),/Absolute reserve review changed/);
 review={...correct,legs:[{...correct.legs[0],kind:"pair"}]};await assert.rejects(client.prepare(body),/Absolute reserve review changed/);
});
