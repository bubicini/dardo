import {multivenueSourceAllowed} from "./multivenue-scope.mjs";
// Private operator-supplied, post-review manifest. No default market or deployment.
import {PublicKey} from "@solana/web3.js";
import {HYBRID_ELF_SHA} from "./review-gateway.mjs";
import {RELEASE_SCALING_ELF_SHA,SINGLE_SOURCE_ELF_SHA,MULTIVENUE_ELF_SHA} from "../../packages/sdk/hybrid-risk-v2.ts";
const req=(x,m)=>{if(!x)throw Error(m)};
const exact=(x,keys)=>x&&typeof x==="object"&&!Array.isArray(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const safe=(n,min,max)=>Number.isSafeInteger(n)&&n>=min&&n<=max;
const key=x=>{req(typeof x==="string"&&x.length>=32&&x.length<=44,"Invalid public key");const p=new PublicKey(x);req(p.toBase58()===x&&!p.equals(PublicKey.default),"Invalid public key");return p;};
const hash=x=>typeof x==="string"&&/^[0-9a-f]{64}$/.test(x)&&!/^0+$/.test(x);
const TROLL="5UUH9RTDiSpq6HKS6bp4NdU9PNJpXRXuiw6ShBTBhgH2",WSOL="So11111111111111111111111111111111111111112";
function source(x,secondary=false){
 req(exact(x,["pool","program","publisher","createdAt",...(secondary?["evidenceHash"]:[])]),"Invalid source pin");
 req(typeof x.createdAt==="string"&&/^[1-9][0-9]{0,11}$/.test(x.createdAt),"Invalid source age");
 if(secondary)req(hash(x.evidenceHash),"Invalid secondary evidence");
 return Object.freeze({pool:key(x.pool),program:key(x.program),publisher:key(x.publisher),createdAt:BigInt(x.createdAt),...(secondary?{evidenceHash:x.evidenceHash}:{})});
}
const releaseManifests=new WeakSet(),singleManifests=new WeakSet(),multivenueManifests=new WeakSet();
export const isHybridMultivenueManifest=m=>multivenueManifests.has(m);
export const isHybridSingleSourceManifest=m=>singleManifests.has(m);
export const isHybridReleaseManifest=m=>releaseManifests.has(m);
export function parseHybridManifest(raw){return parse(raw,false);}
export function parseHybridReleaseManifest(raw){return parse(raw,true);}
export function parseHybridSingleSourceManifest(raw){return parse(raw,true,true);}
export function parseHybridMultivenueManifest(raw){return parse(raw,true,true,true);}
function parse(raw,release,singleRevision=false,multivenue=false){
 req(exact(raw,["version","network","deployment","allowedOwners","markets"])&&raw.version===(multivenue?4:singleRevision?3:release?2:1)&&raw.network==="devnet","Invalid hybrid manifest");
 const d=raw.deployment;
 req(exact(d,["slot","authority","elfLength","capacity","elfSha"])&&safe(d.slot,1,Number.MAX_SAFE_INTEGER)&&safe(d.elfLength,1,2_000_000)&&safe(d.capacity,d.elfLength,2_000_000)&&d.capacity<=d.elfLength+1048576&&d.elfSha===(multivenue?MULTIVENUE_ELF_SHA:singleRevision?SINGLE_SOURCE_ELF_SHA:release?RELEASE_SCALING_ELF_SHA:HYBRID_ELF_SHA),"Unapproved deployment revision");
 key(d.authority);
 req(Array.isArray(raw.allowedOwners)&&raw.allowedOwners.length>=1&&raw.allowedOwners.length<=64&&new Set(raw.allowedOwners).size===raw.allowedOwners.length,"Invalid wallet allowlist");
 raw.allowedOwners.forEach(key);
 req(Array.isArray(raw.markets)&&raw.markets.length>=1&&raw.markets.length<=(release?256:4),"Invalid private market registry");
 const markets=raw.markets.map(m=>{
  const single=singleRevision&&m?.singleSource===true;
  req(m&&["live","dual"].includes(m.mode)&&exact(m,["mint","mode","pilot","primary",...(m.mode==="dual"?["secondary"]:[]),...(single?["singleSource"]:[])])&&typeof m.pilot==="boolean","Invalid market pin");
  const mint=key(m.mint);req(m.mint!==WSOL&&(!m.pilot||(m.mint===TROLL&&m.mode==="live")),"Invalid pilot");
  if(release)req(m.pilot?m.mint===TROLL&&m.mode==="live"&&!single:m.mint!==TROLL&&(single?m.mode==="live":m.mode==="dual"),"Release source scope");
  const primary=source(m.primary),secondary=m.mode==="dual"?source(m.secondary,true):undefined;
  if(multivenue&&single)req(multivenueSourceAllowed(mint,primary.pool,primary.program),"Multivenue source scope");
  if(secondary)req(!primary.pool.equals(secondary.pool)&&!primary.program.equals(secondary.program)&&!primary.publisher.equals(secondary.publisher),"Non-distinct source pins");
  return Object.freeze({mint,mode:m.mode,pilot:m.pilot,primary,...(secondary?{secondary}:{}),...(single?{singleSource:true}:{})});
 });
 req(new Set(markets.map(m=>m.mint.toBase58())).size===markets.length,"Duplicate market");
 const manifest=Object.freeze({deployment:Object.freeze({...d}),allowedOwners:Object.freeze([...raw.allowedOwners]),markets:Object.freeze(markets)});
 if(release)releaseManifests.add(manifest);if(multivenue)multivenueManifests.add(manifest);else if(singleRevision)singleManifests.add(manifest);return manifest;
}
