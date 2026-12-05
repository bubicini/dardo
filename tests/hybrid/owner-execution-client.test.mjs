import test from "node:test";
import assert from "node:assert/strict";
import {createHybridReviewClient} from "../../apps/web/app/r07/hybrid-review-client.mjs";
const owner="2".repeat(44),mint="3".repeat(44),id="a".repeat(48),digest="b".repeat(64),signature="4".repeat(88);
const body={owner,mint,side:"long",margin:"10000000",leverage:10};
function fixture(){
 let wallet=owner,now=1000,submits=0,prompts=0,lose=false,pending=null,receiptState="PENDING_UNKNOWN";
 const row=()=>({owner,mint,reviewId:id,signature,state:receiptState,...(receiptState.startsWith("FINALIZED_")?{slot:20}:{})});
 const fetcher=async(path,options)=>{
  const action=path.split("/").at(-1),b=JSON.parse(options.body);
  const ok=result=>Response.json({ok:true,result:{...result,executionAuthorized:false}});
  if(action==="receipt"){
   assert.equal(b.owner,owner);
   if(b.reviewId===null)return ok({receipt:pending?row():null});
   assert.equal(b.reviewId,id);
   return ok({receipt:row()});
  }
  if(action==="prepare"||action==="prepare-execution")return ok({id,digest,expiresAt:now+20000,review:{...body,legs:[{kind:"pair",coClose:true}]},unsignedWire:"AAAA",...(action==="prepare-execution"?{submissionRequested:true}:{})});
  if(action==="submit"){
   assert.equal(b.id,id);assert.equal(b.digest,digest);assert.equal(b.acceptCoClose,true);assert.equal(b.acceptExecution,true);assert.equal(b.signedWire,"AQID");
   submits++;pending=true;
   if(lose)throw Error("response lost");
   return ok({validated:true,reviewId:id,receipt:row()});
  }
  if(action==="inventory")return ok({owner,mint,context:20,slot:"20",active:true,complete:false,oracleStatus:"Active",rows:[]});
  if(action==="validate")return ok({validated:true,reviewId:id});
  throw Error("unexpected request");
 };
 const options={fetcher,connectedOwner:()=>wallet,now:()=>now};
 const client=createHybridReviewClient({...options,allowExecution:true});
 const signWire=async()=>{prompts++;return "AQID";};
 return {client,options,signWire,counts:()=>({submits,prompts}),lose:()=>lose=true,change:()=>wallet="5".repeat(44),expire:()=>now+=30000,finalize:()=>{receiptState="FINALIZED_OK";pending=false;}};
}
test("simulation default has no execution capability; explicit review purpose and consent precede signing",async()=>{
 const f=fixture(),normal=createHybridReviewClient(f.options);
 assert.equal(normal.prepareExecution,undefined);assert.equal(normal.signAndSubmit,undefined);
 const sim=await f.client.prepare(body);
 await assert.rejects(f.client.signAndSubmit({review:sim,acceptedDigest:digest,acceptCoClose:true,acceptExecution:true,signWire:f.signWire}),/Explicit current execution review/);
 const r=await f.client.prepareExecution(body);
 await assert.rejects(f.client.signAndValidate({review:r,acceptedDigest:digest,acceptCoClose:true,signWire:f.signWire}),/Explicit current review/);
 await assert.rejects(f.client.signAndSubmit({review:r,acceptedDigest:digest,acceptCoClose:true,acceptExecution:false,signWire:f.signWire}),/Explicit current execution review/);
 await assert.rejects(f.client.signAndSubmit({review:r,acceptedDigest:digest,acceptCoClose:false,acceptExecution:true,signWire:f.signWire}),/explicit consent/);
 assert.deepEqual(f.counts(),{submits:0,prompts:0});
 const result=await f.client.signAndSubmit({review:r,acceptedDigest:digest,acceptCoClose:true,acceptExecution:true,signWire:f.signWire});
 assert.equal(result.receipt.state,"PENDING_UNKNOWN");assert.equal(f.client.pendingReview().id,id);
 await assert.rejects(f.client.prepareExecution(body),/Resolve the previous/);
 f.finalize();assert.equal((await f.client.receipt()).state,"FINALIZED_OK");assert.equal(f.client.pendingReview(),null);
 assert.deepEqual(f.counts(),{submits:1,prompts:1});
});
test("response loss retains receipt reference through clear; reload discovers server pending",async()=>{
 const f=fixture();const r=await f.client.prepareExecution(body);f.lose();
 await assert.rejects(f.client.signAndSubmit({review:r,acceptedDigest:digest,acceptCoClose:true,acceptExecution:true,signWire:f.signWire}),/outcome unknown/);
 f.client.clear();assert.equal(f.client.pendingReview().id,id);
 await assert.rejects(f.client.prepareExecution(body),/Resolve the previous/);
 const reloaded=createHybridReviewClient({...f.options,allowExecution:true});
 await assert.rejects(reloaded.prepareExecution(body),/Resolve the previous/);
 assert.equal(reloaded.pendingReview().id,id);
 f.expire();assert.equal((await reloaded.receipt()).state,"PENDING_UNKNOWN");
 f.finalize();assert.equal((await reloaded.receipt()).state,"FINALIZED_OK");
 assert.equal(reloaded.pendingReview(),null);assert.equal(f.counts().submits,1);
});
test("wallet changes before signing or receipt cannot reuse a review",async()=>{
 const f=fixture(),r=await f.client.prepareExecution(body);f.change();
 await assert.rejects(f.client.signAndSubmit({review:r,acceptedDigest:digest,acceptCoClose:true,acceptExecution:true,signWire:f.signWire}),/Wallet or review changed/);
 assert.deepEqual(f.counts(),{submits:0,prompts:0});
 const g=fixture(),v=await g.client.prepareExecution(body);
 await g.client.signAndSubmit({review:v,acceptedDigest:digest,acceptCoClose:true,acceptExecution:true,signWire:g.signWire});g.change();
 await assert.rejects(g.client.receipt(),/Wallet changed/);
 assert.equal(g.counts().submits,1);
});

test("background inventory reads preserve a reviewed transaction and never sign",async()=>{
 const f=fixture(),r=await f.client.prepareExecution(body);
 const snapshot=await f.client.readInventory({owner,mint});
 assert.equal(snapshot.context,20);assert.equal(Object.isFrozen(snapshot),true);
 assert.deepEqual(f.counts(),{submits:0,prompts:0});
 await f.client.signAndSubmit({review:r,acceptedDigest:digest,acceptCoClose:true,acceptExecution:true,signWire:f.signWire});
 assert.equal(f.counts().submits,1);assert.equal(f.client.pendingReview().id,id);
 await f.client.readInventory({owner,mint});assert.equal(f.client.pendingReview().id,id);
 f.change();await assert.rejects(f.client.readInventory({owner,mint}),/Wallet changed/);
});
