import test from "node:test";
import assert from "node:assert/strict";
import {generateKeyPairSync,sign} from "node:crypto";
import {createHybridPrivateHost} from "../../services/hybrid/private-host.mjs";
import {createHybridWalletAdapter} from "../../apps/web/app/r07/hybrid-wallet-adapter.mjs";
import {createHybridReviewClient} from "../../apps/web/app/r07/hybrid-review-client.mjs";
const origin="https://private.dardo.test";
const alphabet="123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
function identity(){
 const {publicKey,privateKey}=generateKeyPairSync("ed25519");
 const raw=publicKey.export({format:"der",type:"spki"}).subarray(-32);
 let n=BigInt("0x"+raw.toString("hex")),owner="";
 while(n){owner=alphabet[Number(n%58n)]+owner;n/=58n;}
 for(const b of raw){if(b!==0)break;owner="1"+owner;}
 return {owner,raw,privateKey};
}
const a=identity(),b=identity(),c=identity();
function fixture(){
 let now=1000000,serial=0,prepares=0,validates=0;
 const gateway={
  async prepare(body){prepares++;return {id:(++serial).toString(16).padStart(48,"0"),digest:"a".repeat(64),expiresAt:now+20000,review:{...body,legs:[{kind:"pair",coClose:true}]},unsignedWire:"AAAA",executionAuthorized:false};},
  async validate(body){validates++;return {reviewId:body.id,validated:true,executionAuthorized:false};}
 };
 const host=createHybridPrivateHost({origin,allowedOwners:[a.owner,b.owner],gateway,now:()=>now});
 function browser(){
  const jar=new Map();
  async function send(path,body,{requestOrigin=origin,cookies=true,method="POST"}={}){
   const response=await host(new Request(origin+path,{method,headers:{origin:requestOrigin,"content-type":"application/json",cookie:cookies?[...jar].map(([k,v])=>k+"="+v).join("; "):""},...(method==="POST"?{body:JSON.stringify(body)}:{})}));
   for(const cookie of response.headers.getSetCookie()){
    assert.match(cookie,/HttpOnly/);assert.match(cookie,/SameSite=Strict/);assert.match(cookie,/; Secure/);assert.match(cookie,/^__Host-/);
    const [name,value]=cookie.split(";")[0].split("=");if(value)jar.set(name,value);else jar.delete(name);
   }
   return response;
  }
  return {send,jar,fetcher:(path,opts)=>send(path,JSON.parse(opts.body))};
 }
 return {browser,now:()=>now,advance:n=>now+=n,counts:()=>({prepares,validates}),gateway};
}
const path=name=>"/api/hybrid/auth/"+name;
async function challenge(browser,who=a){const r=await browser.send(path("challenge"),{owner:who.owner});assert.equal(r.status,200);return (await r.json()).result;}
const proof=(challenge,who=a)=>({owner:challenge.owner,nonce:challenge.nonce,signature:sign(null,Buffer.from(challenge.message),who.privateKey).toString("base64")});
const reviewBody={owner:a.owner,mint:b.owner,side:"long",margin:"10000000",leverage:10};
test("host default-denies and requires allowed wallet, exact origin and browser challenge",async()=>{
 const f=fixture(),x=f.browser(),y=f.browser();
 assert.throws(()=>createHybridPrivateHost({origin,allowedOwners:[],gateway:f.gateway}),/allowlist/);
 assert.equal((await x.send("/api/hybrid/review/prepare",reviewBody)).status,401);
 assert.equal((await x.send(path("challenge"),{owner:c.owner})).status,403);
 assert.equal((await x.send(path("challenge"),{owner:a.owner},{requestOrigin:"https://evil.test"})).status,403);
 assert.equal((await x.send(path("challenge"),{owner:a.owner},{method:"GET"})).status,405);
 const ch=await challenge(x);
 assert.equal((await y.send(path("verify"),proof(ch))).status,401);
 assert.equal((await x.send(path("verify"),proof(ch,b))).status,401);
 assert.equal((await x.send(path("verify"),proof(ch))).status,401);
 const fresh=await challenge(x);const good=await x.send(path("verify"),proof(fresh));
 assert.equal(good.status,200);assert.equal((await good.json()).result.owner,a.owner);
 assert.equal((await x.send(path("verify"),proof(fresh))).status,401);
 assert.equal((await x.send("/api/hybrid/review/prepare",{...reviewBody,owner:b.owner})).status,403);
 assert.equal((await x.send("/api/hybrid/review/prepare",reviewBody)).status,200);
 assert.equal((await y.send("/api/hybrid/review/prepare",reviewBody)).status,401);
 assert.deepEqual(f.counts(),{prepares:1,validates:0});
});
test("expiry, challenge replacement, session rotation and logout invalidate access",async()=>{
 const f=fixture(),x=f.browser();
 const old=await challenge(x),fresh=await challenge(x);
 assert.equal((await x.send(path("verify"),proof(old))).status,401);
 f.advance(60001);assert.equal((await x.send(path("verify"),proof(fresh))).status,401);
 const ch=await challenge(x);assert.equal((await x.send(path("verify"),proof(ch))).status,200);
 const firstCookie=[...x.jar.entries()].find(([k])=>k.endsWith("session"));
 const next=await challenge(x);assert.equal((await x.send(path("verify"),proof(next))).status,200);
 const y=f.browser();y.jar.set(...firstCookie);
 assert.equal((await y.send("/api/hybrid/review/prepare",reviewBody)).status,401);
 const r=await x.send("/api/hybrid/review/prepare",reviewBody);assert.equal(r.status,200);const review=(await r.json()).result;
 assert.equal((await x.send(path("logout"),{})).status,200);
 assert.equal((await x.send("/api/hybrid/review/validate",{id:review.id,digest:review.digest,signedWire:"AAAA"})).status,401);
 const last=await challenge(x);assert.equal((await x.send(path("verify"),proof(last))).status,200);
 f.advance(300001);assert.equal((await x.send("/api/hybrid/review/prepare",reviewBody)).status,401);
 assert.equal(f.counts().validates,0);
});
function walletFixture(f,x){
 let current=true,messages=0,transactions=0,mutate=false;
 const account={address:a.owner,publicKey:new Uint8Array(a.raw),chains:["solana:devnet"],features:["solana:signMessage","solana:signTransaction"]};
 const wallet={features:{"solana:signMessage":{signMessage:async({message})=>{messages++;return [{signedMessage:mutate?Uint8Array.of(1):message,signature:new Uint8Array(sign(null,message,a.privateKey))}];}},
 "solana:signTransaction":{supportedTransactionVersions:["legacy"],signTransaction:async({chain,transaction})=>{transactions++;assert.equal(chain,"solana:devnet");assert.deepEqual([...transaction],[0,0,0]);return [{signedTransaction:Uint8Array.of(1,2,3)}];}},
 "solana:signAndSendTransaction":{signAndSendTransaction:()=>{throw Error("MUST NEVER SEND");}}}};
 const adapter=createHybridWalletAdapter({session:{account,wallet,owner:a.owner},assertCurrent:()=>{if(!current)throw Error("Wallet changed");},origin,fetcher:x.fetcher,now:f.now});
 return {adapter,counts:()=>({messages,transactions}),change:()=>current=false,mutate:()=>mutate=true};
}
test("Wallet Standard proof, reviewed consent and sign-only flow through private HTTP",async()=>{
 const f=fixture(),x=f.browser(),w=walletFixture(f,x);
 await assert.rejects(w.adapter.signWire("AAAA"),/expired/);
 await w.adapter.authenticate();
 const client=createHybridReviewClient({fetcher:x.fetcher,connectedOwner:()=>a.owner,now:f.now});
 const r=await client.prepare(reviewBody);
 await assert.rejects(client.signAndValidate({review:r,acceptedDigest:r.digest,acceptCoClose:false,signWire:w.adapter.signWire}),/explicit consent/);
 assert.deepEqual(w.counts(),{messages:1,transactions:0});
 const done=await client.signAndValidate({review:r,acceptedDigest:r.digest,acceptCoClose:true,signWire:w.adapter.signWire});
 assert.equal(done.validated,true);assert.equal(done.executionAuthorized,false);
 assert.deepEqual(w.counts(),{messages:1,transactions:1});
 await w.adapter.logout();await assert.rejects(w.adapter.signWire("AAAA"),/expired/);
 assert.deepEqual(f.counts(),{prepares:1,validates:1});
});
test("wallet changed, altered message and locally invalidated session fail closed",async()=>{
 const f=fixture(),x=f.browser(),w=walletFixture(f,x);
 w.mutate();await assert.rejects(w.adapter.authenticate(),/Invalid signed login proof/);
 assert.equal((await x.send("/api/hybrid/review/prepare",reviewBody)).status,401);
 const y=f.browser(),good=walletFixture(f,y);await good.adapter.authenticate();good.adapter.invalidate();
 await assert.rejects(good.adapter.signWire("AAAA"),/expired/);
 const z=f.browser(),changed=walletFixture(f,z);await changed.adapter.authenticate();changed.change();
 await assert.rejects(changed.adapter.signWire("AAAA"),/Wallet changed/);
});
