import test from "node:test";
import assert from "node:assert/strict";
import {createHybridReviewClient} from "../../apps/web/app/r07/hybrid-review-client.mjs";
import {createPrivateHybridHttp} from "../../services/hybrid/private-http.mjs";
const owner="11111111111111111111111111111112",mint="11111111111111111111111111111113",id="a".repeat(48),digest="b".repeat(64);
const body={owner,mint,side:"long",margin:"10000000",leverage:100,limitPrice:"10050",allowPair:false,allowVault:true,vaultProfitReserve:"400000000",minProfitCap:"400000000",minMatchedNotional:"0",maxTotalOpenFee:"600003"};
const review={id,digest,expiresAt:200000,quoteMark:"10000",networkFee:"5000",unsignedWire:"AQ==",executionAuthorized:false,submissionRequested:true,review:{owner,mint,side:"long",margin:body.margin,leverage:100,limitPrice:body.limitPrice,legs:[{kind:"vault",coClose:false,margin:body.margin,notional:"1000000000",leverage:100,side:"long",profitCap:body.vaultProfitReserve}],profitCap:body.vaultProfitReserve,openingFees:"600000",rent:"1305525",networkFeeBudget:"20000",maxWalletDebit:"11925525"}};
const ok=result=>Response.json({ok:true,result:{...result,executionAuthorized:false}});
function clientFor(submit,prepared=review){return createHybridReviewClient({allowExecution:true,connectedOwner:()=>owner,now:()=>100000,fetcher:async url=>url.endsWith("/receipt")?ok({receipt:null}):url.endsWith("/prepare-execution")?ok(prepared):submit()});}
test("definitive pre-send rejection clears lock; exactly one wallet signature",async()=>{let signs=0,calls=0;const c=clientFor(()=>{calls++;return Response.json({ok:false,code:"PRE_SEND_REJECTED"},{status:409});});const r=await c.prepareExecution(body);await assert.rejects(c.signAndSubmit({review:r,acceptedDigest:r.digest,acceptCoClose:false,acceptExecution:true,signWire:async()=>{signs++;return "AQ==";}}),/No transaction sent/);assert.equal(c.pendingReview(),null);assert.equal(signs,1);assert.equal(calls,1);});
test("ambiguous response keeps lock and prevents repeated signing",async()=>{const c=clientFor(()=>{throw Error("network");});const r=await c.prepareExecution(body);await assert.rejects(c.signAndSubmit({review:r,acceptedDigest:r.digest,acceptCoClose:false,acceptExecution:true,signWire:async()=>"AQ=="}),/unknown/);assert.equal(c.pendingReview().id,id);await assert.rejects(c.prepareExecution(body),/Resolve the previous/);});
test("changed price protection or debit rejected before wallet signing",async()=>{for(const override of [{limitPrice:"10051"},{maxWalletDebit:"11925526"},{openingFees:"600004"}]){const c=clientFor(()=>{throw Error("unexpected submit");},{...review,review:{...review.review,...override}});await assert.rejects(c.prepareExecution(body),/Absolute reserve review changed/);}});
test("private transport propagates only typed definitive rejection for consumed review",async()=>{const origin="https://pilot.example.test";let calls=0;const handle=createPrivateHybridHttp({origin,now:()=>100000,authenticate:async()=>({id:"a".repeat(32),owner}),gateway:{prepare:async()=>review,validate:async()=>{},prepareExecution:async()=>review,submit:async(_,o)=>{assert.equal(o,owner);calls++;throw Object.assign(Error("rejected"),{code:"PRE_SEND_REJECTED"});}}});const post=(action,data)=>handle(new Request(origin+"/api/hybrid/review/"+action,{method:"POST",headers:{origin,"content-type":"application/json"},body:JSON.stringify(data)}));assert.equal((await post("prepare-execution",body)).status,200);const submit={id,digest,signedWire:"AQ==",acceptExecution:true,acceptCoClose:false};const r=await post("submit",submit);assert.equal(r.status,409);assert.equal((await r.json()).code,"PRE_SEND_REJECTED");assert.equal((await post("submit",submit)).status,404);assert.equal(calls,1);});

function recoverableHost(submit,{hasReceipt=()=>false,clock=()=>100000}={}){
 const origin="https://pilot.example.test";
 const handle=createPrivateHybridHttp({origin,now:clock,authenticate:async()=>({id:"a".repeat(32),owner}),gateway:{prepare:async()=>review,validate:async()=>{},prepareExecution:async()=>review,submit,hasReceipt,receipt:async(_owner,ref)=>{if(ref!==null)throw Error("Unknown receipt");return null;}}});
 return {post:(action,data)=>handle(new Request(origin+"/api/hybrid/review/"+action,{method:"POST",headers:{origin,"content-type":"application/json"},body:JSON.stringify(data)})),fetcher:(url,options)=>handle(new Request(origin+url,{...options,headers:{...options.headers,origin}}))};
}
const submission={id,digest,signedWire:"AQ==",acceptExecution:true,acceptCoClose:false};
test("reconciliation revokes known unsent review and refuses any later submit",async()=>{
 let calls=0;const f=recoverableHost(async()=>{calls++;throw Error("unexpected");});
 assert.equal((await f.post("prepare-execution",body)).status,200);
 const unknown=await f.post("receipt",{owner,reviewId:"c".repeat(48)});assert.equal(unknown.status,409);
 const found=await f.post("receipt",{owner,reviewId:id});assert.equal(found.status,200);assert.deepEqual((await found.json()).result,{receipt:null,notSubmitted:true,reviewId:id,executionAuthorized:false});
 const late=await f.post("submit",submission);assert.equal(late.status,409);assert.equal((await late.json()).code,"PRE_SEND_REJECTED");assert.equal(calls,0);
});
test("receipt cannot report no send during active submission; durable row never cleared",async()=>{
 let started,finish,recorded=false;const active=new Promise(r=>{started=r;});const wait=new Promise(r=>{finish=r;});
 const f=recoverableHost(async()=>{started();await wait;throw Error("network");},{hasReceipt:()=>recorded});
 await f.post("prepare-execution",body);
 const attempt=f.post("submit",submission);await active;
 assert.equal((await f.post("receipt",{owner,reviewId:id})).status,409);
 assert.equal((await f.post("receipt",{owner,reviewId:null})).status,409);
 recorded=true;finish();await attempt;
 const result=await f.post("receipt",{owner,reviewId:id});assert.equal(result.status,409);
});
test("client automatically clears uncertainty only on exact revoked review proof",async()=>{
 let explicit=false;const c=createHybridReviewClient({allowExecution:true,connectedOwner:()=>owner,now:()=>100000,fetcher:async(url,options)=>{
 if(url.endsWith("/prepare-execution"))return ok(review);
 if(url.endsWith("/submit"))throw Error("response lost");
 const req=JSON.parse(options.body);
 return ok(req.reviewId===null?{receipt:null}:{receipt:null,notSubmitted:true,reviewId:explicit?id:"c".repeat(48)});
 }});
 const r=await c.prepareExecution(body);await assert.rejects(c.signAndSubmit({review:r,acceptedDigest:r.digest,acceptCoClose:false,acceptExecution:true,signWire:async()=>"AQ=="}),/unknown/);
 await assert.rejects(c.receipt(),/Unresolved submission/);assert.equal(c.pendingReview().id,id);
 explicit=true;assert.equal(await c.receipt(),null);assert.equal(c.pendingReview(),null);
});
test("expired capability is definitive rejection only when no journal row exists",async()=>{
 let now=100000;const f=recoverableHost(async()=>{throw Error("unexpected");},{clock:()=>now});
 await f.post("prepare-execution",body);now=200001;
 const result=await f.post("submit",submission);assert.equal(result.status,409);assert.equal((await result.json()).code,"PRE_SEND_REJECTED");
});
