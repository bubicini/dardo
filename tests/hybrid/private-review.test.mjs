import test from "node:test";
import assert from "node:assert/strict";
import {createPrivateHybridHttp} from "../../services/hybrid/private-http.mjs";
import {createHybridReviewClient} from "../../apps/web/app/r07/hybrid-review-client.mjs";
const origin="http://127.0.0.1:3000",owner="A".repeat(32),other="B".repeat(32),mint="C".repeat(32);
const body={owner,mint,side:"long",margin:"10000000",leverage:10};
function setup(){
 let time=1000,serial=0,prepared=0,validated=0,failValidation=false,hold;
 const gateway={
  async prepare(b){prepared++;const id=(++serial).toString(16).padStart(48,"0");return {id,digest:"a".repeat(64),expiresAt:time+20000,review:{...b,legs:[{kind:"pair",coClose:true},{kind:"vault",coClose:false}]},unsignedWire:"AAAA",executionAuthorized:false};},
  async validate(b){validated++;if(hold)await hold;if(failValidation)throw Error("private rpc URL must never leak");return {reviewId:b.id,validated:true,executionAuthorized:false};}
 };
 const sessions={one:{id:"session-one-000000",owner},two:{id:"session-two-000000",owner},other:{id:"session-other-0000",owner:other}};
 const handler=createPrivateHybridHttp({gateway,origin,now:()=>time,authenticate:async req=>sessions[req.headers.get("x-test-session")]});
 function send(action,b,{session="one",requestOrigin=origin,method="POST",type="application/json",raw}={}){
  return handler(new Request(origin+"/api/hybrid/review/"+action,{method,headers:{"origin":requestOrigin,"content-type":type,"x-test-session":session},...(method==="POST"?{body:raw??JSON.stringify(b)}:{})}));
 }
 const fetcher=(path,opts)=>send(path.split("/").at(-1),JSON.parse(opts.body));
 return {send,fetcher,now:()=>time,advance:n=>time+=n,counts:()=>({prepared,validated}),reject:()=>failValidation=true,hold:p=>hold=p};
}
const payload=r=>({id:r.id,digest:r.digest,signedWire:"BBBB"});
async function review(s){const res=await s.send("prepare",body);assert.equal(res.status,200);assert.equal(res.headers.get("cache-control"),"no-store");return (await res.json()).result;}
test("private HTTP rejects public, cross-origin, malformed, oversized and mismatched owner requests before gateway",async()=>{
 const s=setup();
 assert.equal((await s.send("prepare",body,{session:"missing"})).status,401);
 assert.equal((await s.send("prepare",body,{requestOrigin:"https://evil.invalid"})).status,403);
 assert.equal((await s.send("prepare",body,{method:"GET"})).status,405);
 assert.equal((await s.send("prepare",body,{type:"text/plain"})).status,415);
 assert.equal((await s.send("prepare",body,{raw:"{"})).status,400);
 assert.equal((await s.send("prepare",body,{raw:" ".repeat(4097)})).status,400);
 assert.equal((await s.send("prepare",{...body,owner:other})).status,403);
 assert.equal((await s.send("submit",body)).status,404);
 assert.deepEqual(s.counts(),{prepared:0,validated:0});
});
test("session-scoped one-use validation, cross-session isolation, expiration and sanitized errors",async()=>{
 const s=setup(),r=await review(s);
 assert.equal((await s.send("validate",payload(r),{session:"two"})).status,404);
 assert.equal((await s.send("validate",payload(r),{session:"other"})).status,404);
 assert.equal(s.counts().validated,0);
 const res=await s.send("validate",payload(r));assert.equal(res.status,200);
 assert.equal((await res.json()).result.executionAuthorized,false);
 assert.equal((await s.send("validate",payload(r))).status,404);
 const expired=await review(s);s.advance(20001);assert.equal((await s.send("validate",payload(expired))).status,404);
 const fail=await review(s);s.reject();const err=await s.send("validate",payload(fail));assert.equal(err.status,409);
 assert.deepEqual(await err.json(),{ok:false,code:"REVIEW_UNAVAILABLE"});
 assert.equal((await s.send("validate",payload(fail))).status,404);
 assert.equal(s.counts().validated,2);
});
test("concurrent validation consumes exactly once",async()=>{
 const s=setup(),r=await review(s);let release;s.hold(new Promise(resolve=>release=resolve));
 const first=s.send("validate",payload(r));
 // Wait until the first request has reached the held gateway.
 for(let i=0;i<100&&s.counts().validated===0;i++)await new Promise(resolve=>setImmediate(resolve));
 assert.equal(s.counts().validated,1);
 assert.equal((await s.send("validate",payload(r))).status,404);
 release();assert.equal((await first).status,200);assert.equal(s.counts().validated,1);
});
test("terminal controller requires exact reviewed object, digest and co-close consent; signs but never sends",async()=>{
 const s=setup();let wallet=owner,signs=0;
 const client=createHybridReviewClient({fetcher:s.fetcher,now:s.now,connectedOwner:()=>wallet});
 const r=await client.prepare(body);assert.ok(Object.isFrozen(r.review.legs[0]));
 const signWire=async w=>{assert.equal(w,r.unsignedWire);signs++;return "BBBB";};
 await assert.rejects(client.signAndValidate({review:{...r},acceptedDigest:r.digest,acceptCoClose:true,signWire}),/Explicit current/);
 await assert.rejects(client.signAndValidate({review:r,acceptedDigest:"b".repeat(64),acceptCoClose:true,signWire}),/Explicit current/);
 await assert.rejects(client.signAndValidate({review:r,acceptedDigest:r.digest,acceptCoClose:false,signWire}),/explicit consent/);
 assert.equal(signs,0);
 const result=await client.signAndValidate({review:r,acceptedDigest:r.digest,acceptCoClose:true,signWire});
 assert.equal(result.validated,true);assert.equal(result.executionAuthorized,false);assert.equal(signs,1);
 await assert.rejects(client.signAndValidate({review:r,acceptedDigest:r.digest,acceptCoClose:true,signWire}),/Explicit current/);
 const next=await client.prepare(body);
 await assert.rejects(client.signAndValidate({review:next,acceptedDigest:next.digest,acceptCoClose:true,signWire:async()=>{wallet=other;return "BBBB";}}),/Wallet or review changed/);
 assert.equal(s.counts().validated,1);
});
test("expired review and cleared review cannot prompt wallet or validate",async()=>{
 const s=setup();let signs=0;
 const client=createHybridReviewClient({fetcher:s.fetcher,now:s.now,connectedOwner:()=>owner});
 const r=await client.prepare(body);s.advance(20001);
 const signWire=async()=>{signs++;return "BBBB";};
 await assert.rejects(client.signAndValidate({review:r,acceptedDigest:r.digest,acceptCoClose:true,signWire}),/Wallet or review changed/);
 const next=await client.prepare(body);client.clear();
 await assert.rejects(client.signAndValidate({review:next,acceptedDigest:next.digest,acceptCoClose:true,signWire}),/Explicit current/);
 assert.equal(signs,0);assert.equal(s.counts().validated,0);
});
