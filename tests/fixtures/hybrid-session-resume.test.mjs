import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync,sign } from "node:crypto";
import {createHybridPrivateHost} from "../../services/hybrid/private-host.mjs";
import {createHybridWalletAdapter,revokeHybridWalletSession} from "../../apps/web/app/r07/hybrid-wallet-adapter.mjs";
const alphabet="123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
function identity(){
 const {publicKey,privateKey}=generateKeyPairSync("ed25519");
 const raw=publicKey.export({type:"spki",format:"der"}).subarray(-32);
 let n=BigInt("0x"+raw.toString("hex")),owner="";
 while(n){owner=alphabet[Number(n%58n)]+owner;n/=58n;}
 for(const b of raw){if(b!==0)break;owner="1"+owner;}
 return {owner,privateKey};
}
function setup(){
 const a=identity(),b=identity(),origin="https://pilot.example.test";
 let clock=1700000000000,signatures=0,transactionSignatures=0;
 const host=createHybridPrivateHost({origin,allowedOwners:[a.owner,b.owner],gateway:{prepare:async()=>{},validate:async()=>{}},now:()=>clock,allowExecution:true,sessionTtl:1800000});
 const cookies=new Map();
 const fetcher=async(path,options)=>{
  const r=await host(new Request(origin+path,{...options,headers:{...options.headers,origin,cookie:[...cookies].map(([k,v])=>k+"="+v).join("; ")}}));
  for(const c of r.headers.getSetCookie()){const [k,v]=c.split(";")[0].split("=");if(v)cookies.set(k,v);else cookies.delete(k);}
  return r;
 };
 const post=(action,body)=>fetcher("/api/hybrid/auth/"+action,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body)});
 const make=who=>{
  const account={address:who.owner,chains:["solana:devnet"],features:["solana:signMessage","solana:signTransaction"]};
  const session={owner:who.owner,account,wallet:{features:{
   "solana:signMessage":{signMessage:async({message})=>{signatures++;return [{signedMessage:message,signature:new Uint8Array(sign(null,message,who.privateKey))}];}},
   "solana:signTransaction":{supportedTransactionVersions:["legacy"],signTransaction:async({transaction})=>{transactionSignatures++;return [{signedTransaction:transaction}];}}
  }}};
  return createHybridWalletAdapter({session,assertCurrent:()=>{},origin,fetcher,now:()=>clock,allowExecution:true,resumeSession:true});
 };
 return {a,b,post,make,fetcher,advance:ms=>{clock+=ms;},counts:()=>({signatures,transactionSignatures})};
}
test("V4 owner proof survives ticket remounts, no TTL extension and transactions still sign separately",async()=>{
 const f=setup(),one=f.make(f.a),first=await one.authenticate();
 one.invalidate();f.advance(360000);
 const two=f.make(f.a),second=await two.authenticate();
 assert.deepEqual(first,second);
 assert.deepEqual(f.counts(),{signatures:1,transactionSignatures:0});
 await assert.rejects(one.signWire("AQ=="),/session changed/);
 await two.signWire("AQ==");
 assert.equal(f.counts().transactionSignatures,1);
 assert.equal((await f.post("resume",{owner:f.b.owner})).status,401);
 await revokeHybridWalletSession(f.b.owner,f.fetcher);
 assert.equal((await f.post("resume",{owner:f.a.owner})).status,200);
 await revokeHybridWalletSession(f.a.owner,f.fetcher);
 assert.equal((await f.post("resume",{owner:f.a.owner})).status,401);
});
test("expired session cannot resume or sign; a fresh proof is needed",async()=>{
 const f=setup(),one=f.make(f.a);await one.authenticate();
 f.advance(1800001);
 assert.equal((await f.post("resume",{owner:f.a.owner})).status,401);
 await assert.rejects(one.signWire("AQ=="),/expired/);
 const two=f.make(f.a);await two.authenticate();
 assert.equal(f.counts().signatures,2);
});
test("a transient resume failure does not solicit another wallet signature",async()=>{
 const f=setup(),owner=f.a.owner,session={owner,account:{address:owner,chains:["solana:devnet"],features:["solana:signMessage"]},wallet:{features:{"solana:signMessage":{signMessage:()=>{throw Error("unexpected signature");}}}}};
 const adapter=createHybridWalletAdapter({session,assertCurrent:()=>{},origin:"https://pilot.example.test",allowExecution:true,resumeSession:true,fetcher:async()=>new Response("",{status:503})});
 await assert.rejects(adapter.authenticate(),/authentication unavailable/);
});

test("unanswered login prompt times out without allowing a duplicate signature",async t=>{
 const f=setup(),owner=f.a.owner;
 let prompts=0,settle,started;
 const pending=new Promise(resolve=>{settle=resolve;});
 const opened=new Promise(resolve=>{started=resolve;});
 const session={owner,account:{address:owner,chains:["solana:devnet"],features:["solana:signMessage"]},wallet:{features:{"solana:signMessage":{signMessage:()=>{prompts++;started();return pending;}}}}};
 const make=()=>createHybridWalletAdapter({session,assertCurrent:()=>{},origin:"https://pilot.example.test",fetcher:f.fetcher,now:()=>1700000000000,allowExecution:true,resumeSession:true});
 t.mock.timers.enable({apis:["setTimeout"]});
 try{
  const first=make(),request=first.authenticate();
  const rejected=assert.rejects(request,/verification timed out/);
  await opened;t.mock.timers.tick(45000);await rejected;
  first.invalidate();
  await assert.rejects(make().authenticate(),/previous wallet verification prompt/);
  assert.equal(prompts,1);
  settle([]);await pending;await Promise.resolve();
  assert.equal((await f.post("resume",{owner})).status,401);
 }finally{t.mock.timers.reset();}
});

test("stalled transaction signature releases UI but never requests a duplicate prompt or sends",async t=>{
 const f=setup(),owner=f.a.owner;await f.make(f.a).authenticate();
 let prompts=0,settle,started;const pending=new Promise(resolve=>{settle=resolve;});const opened=new Promise(resolve=>{started=resolve;});
 const session={owner,account:{address:owner,chains:["solana:devnet"],features:["solana:signTransaction"]},wallet:{features:{"solana:signTransaction":{supportedTransactionVersions:["legacy"],signTransaction:()=>{prompts++;started();return pending;}}}}};
 const make=()=>createHybridWalletAdapter({session,assertCurrent:()=>{},origin:"https://pilot.example.test",fetcher:f.fetcher,now:()=>1700000000000,allowExecution:true,resumeSession:true});
 const one=make();await one.authenticate();t.mock.timers.enable({apis:["setTimeout"]});
 try{
  const request=one.signWire("AQ=="),rejected=assert.rejects(request,/No transaction sent/);
  await opened;t.mock.timers.tick(20000);await rejected;
  one.invalidate();const two=make();await two.authenticate();
  await assert.rejects(two.signWire("AQ=="),/previous wallet prompt/);assert.equal(prompts,1);
  settle([{signedTransaction:new Uint8Array([1])}]);await pending;await Promise.resolve();
 }finally{t.mock.timers.reset();}
});
