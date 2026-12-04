// Evidence collection only. Never authorizes prices, sources or execution.
// Query native Raydium pair inventory; rank gross quote, not effective depth.
// Capture both pool states and vaults in ONE finalized RPC context.
import { PublicKey } from "@solana/web3.js";
import { createHash } from "node:crypto";
import { utils } from "@coral-xyz/anchor";
import { mkdirSync,mkdtempSync,writeFileSync,appendFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { configuredGovernor } from "./governor.mjs";
import { mainnetRead,compatibility } from "./source.mjs";
import { AMM,WSOL,TOKEN,TOKEN_2022,canonicalPool } from "../live/pumpswap.mjs";
import { assert } from "./wire.mjs";
const CLMM=new PublicKey("CAMMCzo5YL8w4VFF8KVHrK22GGUsp5VTaW7grrKgrWqK");
const loader=new PublicKey("BPFLoaderUpgradeab1e11111111111111111111111");
const tag=createHash("sha256").update("account:PoolState").digest().subarray(0,8);
const mints=[
 "5UUH9RTDiSpq6HKS6bp4NdU9PNJpXRXuiw6ShBTBhgH2",
 "2j5SaS7xy776qCBpyPQbZjyQSAtKiFgrwjfErthnW2ZM",
 "7SL2VnfYsChvog5oQY9Nmtqu1wceaMiQzWoqoLQpump",
 "CM65K38bqGePYkNQBjGRRDYMhyxgh9xTQg2HPQTFpump",
 "4nudep46jxo3zfFX17dtVGDSrw2PGGHuVioxXLbypump",
 "52a6B3qpwGN9daQBTu8kvbXQVgThuiGMJE1mmCEgpump",
 "38M2z4UCfZEkUHFzD48vhKQhFhNyRGto8pZbLjNipump",
 "9TKbd3VFaMSXsEAicD9JVQWpWwAoLi4fSgWmZL2cpump"
];
const env=process.env,final={commitment:"finalized",encoding:"base64"};
const emit=(kind,x)=>console.log(JSON.stringify({kind,...x}));
const key=(d,o)=>new PublicKey(d.subarray(o,o+32));
function raw(a,owner,min){assert(a&&!a.executable&&a.owner===String(owner)&&a.data?.[1]==="base64","wrong-account-owner");const d=Buffer.from(a.data[0],"base64");assert(d.length>=min,"short-account");return d;}
function clmmPool(address,account,mint){
  const d=raw(account,CLMM,393),m0=key(d,73),m1=key(d,105);
  assert(d.subarray(0,8).equals(tag)&&Buffer.compare(m0.toBuffer(),m1.toBuffer())<0,"clmm-prefix");
  const reverse=m0.equals(WSOL);assert(reverse?m1.equals(mint):m0.equals(mint)&&m1.equals(WSOL),"clmm-pair");
  const seeds=[Buffer.from("pool"),key(d,9).toBuffer(),m0.toBuffer(),m1.toBuffer()];
  // Current public PoolState layout: seed_index follows status and fee_on.
  // This is candidate identity validation ONLY, not executable layout approval.
  const index=d.readUInt16LE(391);
  if(index)seeds.push(d.subarray(391,393));
  const [pool,bump]=PublicKey.findProgramAddressSync(seeds,CLMM);
  assert(String(pool)===address&&d[8]===bump,"clmm-pda");
  const v0=key(d,137),v1=key(d,169);
  for(const [v,m] of [[v0,m0],[v1,m1]]){
    assert(v.equals(PublicKey.findProgramAddressSync([Buffer.from("pool_vault"),pool.toBuffer(),m.toBuffer()],CLMM)[0]),"clmm-vault-pda");
  }
  return {pool:address,baseVault:String(reverse?v1:v0),quoteVault:String(reverse?v0:v1),config:String(key(d,9)),seedIndex:index};
}
function gross(a,pool){
  const d=raw(a,TOKEN,165);
  assert(d.length===165&&key(d,0).equals(WSOL)&&String(key(d,32))===pool&&d[108]===1&&d.readUInt32LE(109)===1&&d.readUInt32LE(72)===0&&d.readUInt32LE(129)===0,"invalid-wsol");
  const n=d.readBigUInt64LE(64);assert(Number.isSafeInteger(a.lamports)&&BigInt(a.lamports)>=n+d.readBigUInt64LE(113),"unbacked-wsol");return n;
}
let governor,calls=0,phase="configuration";
try{
  assert(env.HELIUS_API_KEY&&env.DARDO_HELIUS_BUDGET_DB,"developer-mainnet-unconfigured");
  const count=Number(env.DARDO_SYNC_SAMPLES??63);
  assert(Number.isInteger(count)&&count>=2&&count<=64,"sample-bounds");
  governor=configuredGovernor();
  const read=mainnetRead(env.HELIUS_API_KEY,{take(method,params,priority){
    if(calls>=360)return "credit_budget";const denied=governor.take(method,params,priority);if(!denied)calls++;return denied;
  }});
  const rpc=async(method,params,priority=2)=>{try{return await read(method,params,priority);}catch(e){emit("READ_BLOCKED",{phase,method,rpcCode:e.rpcCode??null,reason:e.message});throw e;}};
  await rpc("getGenesisHash",[],1);
  const before=await compatibility(rpc).fingerprint();
  const pd=PublicKey.findProgramAddressSync([CLMM.toBuffer()],loader)[0];
  async function clmmHeader(){
    const r=await rpc("getMultipleAccounts",[[String(CLMM),String(pd)],{...final,dataSlice:{offset:0,length:45}}],1);
    const e=Buffer.from(r.value[0].data[0],"base64"),d=raw(r.value[1],loader,45);
    assert(r.value[0].executable&&r.value[0].owner===String(loader)&&e.length===36&&e.readUInt32LE(0)===2&&key(e,4).equals(pd)&&d.length===45&&d.readUInt32LE(0)===3,"clmm-programdata");
    const slot=Number(d.readBigUInt64LE(4));
    assert(Number.isSafeInteger(slot)&&slot<=r.context.slot&&d[12]<=1,"invalid-clmm-deployment");
    return {header:d.toString("hex"),slot,context:r.context.slot,space:r.value[1].space??null};
  }
  async function clmmFingerprint(){
    const start=await clmmHeader(),h=createHash("sha256");
    const limit=10*1024*1024,chunk=2*1024*1024;
    let offset=0,floor=start.context;
    if(start.space!==null)assert(Number.isSafeInteger(start.space)&&start.space>49&&start.space<=limit,"clmm-elf-size");
    for(;;){
      const length=Math.min(chunk,limit-offset+1);
      const r=await rpc("getAccountInfo",[String(pd),{...final,minContextSlot:floor,dataSlice:{offset,length}}],1);
      const d=raw(r.value,loader,0);
      assert(r.context.slot>=floor&&d.length<=length&&offset+d.length<=limit,"clmm-elf-changed");
      if(start.space!==null)assert(d.length===Math.max(0,Math.min(length,start.space-offset)),"clmm-elf-size");
      if(offset===0)assert(d.length>49&&d.subarray(0,45).toString("hex")===start.header&&d.subarray(45,49).equals(Buffer.from([127,69,76,70])),"clmm-elf-header");
      h.update(offset===0?d.subarray(45):d);offset+=d.length;floor=r.context.slot;
      if(d.length<length||offset===start.space)break;
    }
    const end=await clmmHeader();
    assert(end.context>=floor&&end.header===start.header&&end.space===start.space,"clmm-elf-changed");
    return {program:String(CLMM),programData:String(pd),slot:start.slot,header:start.header,payloadSha:h.digest("hex"),context:end.context};
  }
  const clmm=await clmmFingerprint();
  const candidates=[];
  for(const mintText of mints){
    phase="discover:"+mintText;
    const mint=new PublicKey(mintText);
    const pair=[mint,WSOL].sort((a,b)=>Buffer.compare(a.toBuffer(),b.toBuffer()));
    const r=await rpc("getProgramAccountsV2",[String(CLMM),{...final,withContext:true,limit:40,
      filters:[{memcmp:{offset:0,bytes:utils.bytes.bs58.encode(tag)}},{memcmp:{offset:73,bytes:String(pair[0])}},{memcmp:{offset:105,bytes:String(pair[1])}}]}],3);
    assert(Number.isSafeInteger(r.context?.slot)&&Array.isArray(r.value?.accounts)&&r.value.accounts.length<=40,"invalid-clmm-page");
    const pools=[];
    for(const row of r.value.accounts)try{pools.push(clmmPool(row.pubkey,row.account,mint));}catch(e){emit("POOL_QUARANTINED",{mint:mintText,pool:row.pubkey,reason:e.message});}
    if(!pools.length){emit("PAIR_INVENTORY",{mint:mintText,found:0,partial:!!r.value.paginationKey});continue;}
    const result=await rpc("getMultipleAccounts",[pools.map(p=>p.quoteVault),{...final,minContextSlot:r.context.slot}],3);
    assert(result.value.length===pools.length&&result.context.slot>=r.context.slot,"invalid-vault-batch");
    for(let j=0;j<pools.length;j++)try{candidates.push({mint:mintText,...pools[j],grossQuote:String(gross(result.value[j],pools[j].pool))});}catch(e){emit("POOL_QUARANTINED",{mint:mintText,pool:pools[j].pool,reason:e.message});}
    emit("PAIR_INVENTORY",{mint:mintText,found:pools.length,partial:!!r.value.paginationKey});
  }
  candidates.sort((a,b)=>BigInt(a.grossQuote)>BigInt(b.grossQuote)?-1:BigInt(a.grossQuote)<BigInt(b.grossQuote)?1:a.pool.localeCompare(b.pool));
  emit("CLMM_CANDIDATES",{candidates,completeInventory:false,pricingApproved:false});
  // At most two different mints, ranked by secondary gross balance. No
  // threshold converts these observations into an execution eligibility claim.
  const selected=[];for(const c of candidates){if(BigInt(c.grossQuote)>0n&&!selected.some(x=>x.mint===c.mint))selected.push(c);if(selected.length===2)break;}
  assert(selected.length>0,"no-secondary-candidates");
  const identities=[];
  for(const c of selected){
    const m=await rpc("getAccountInfo",[c.mint,final],2);
    const program=new PublicKey(m.value.owner);assert(program.equals(TOKEN)||program.equals(TOKEN_2022),"mint-program");
    const p=canonicalPool(new PublicKey(c.mint),program);
    identities.push({...c,tokenProgram:String(program),primary:String(p.pool),primaryBase:String(p.baseVault),primaryQuote:String(p.quoteVault),global:String(p.global)});
  }
  const keys=[...new Set(identities.flatMap(c=>[c.mint,c.primary,c.primaryBase,c.primaryQuote,c.global,c.pool,c.baseVault,c.quoteVault,c.config]))];
  mkdirSync(".dardo-data",{recursive:true});
  const dir=mkdtempSync(".dardo-data/synchronized-source-");
  writeFileSync(join(dir,"identity.json"),JSON.stringify({identities,keys,before,clmm},null,2));
  let lastSlot=0,lastTime=null,accepted=0,gaps=0;
  for(let i=0;i<count;i++){
    phase="snapshot:"+i;
    const r=await rpc("getMultipleAccounts",[keys,{...final,minContextSlot:lastSlot}],2);
    assert(Number.isSafeInteger(r.context?.slot)&&r.context.slot>lastSlot&&r.value?.length===keys.length&&r.value.every(Boolean),"invalid-snapshot");
    const time=await rpc("getBlockTime",[r.context.slot],2);
    assert(Number.isSafeInteger(time),"invalid-block-time");
    // Record all raw snapshots; do not interpolate or invent marks.
    if(lastTime!==null&&(time-lastTime<5||time-lastTime>10))gaps++;
    appendFileSync(join(dir,"snapshots.ndjson"),JSON.stringify({slot:r.context.slot,time,accounts:r.value})+"\n");
    accepted++;lastSlot=r.context.slot;lastTime=time;
    if(accepted%10===0)emit("SYNC_PROGRESS",{directory:dir,accepted,gaps,lastSlot});
    if(i+1<count)await sleep(5500);
  }
  phase="revision-after";
  const after=await compatibility(rpc).fingerprint(),end=await clmmFingerprint();
  assert(JSON.stringify(before.revisions)===JSON.stringify(after.revisions)&&clmm.header===end.header&&clmm.payloadSha===end.payloadSha,"source-revision-changed");
  const summary={directory:dir,accepted,gaps,identities,lastSlot,completeInventory:false,pricingApproved:false,executionAuthorized:false,clmmFingerprint:clmm,clmmFullElfFingerprintCaptured:true};
  writeFileSync(join(dir,"summary.json"),JSON.stringify(summary,null,2));
  emit("SYNCHRONIZED_RAW_EVIDENCE",summary);
}catch(e){emit("SYNC_BLOCKED",{phase,reason:/^[a-z0-9-]{1,100}$/.test(e.message)?e.message:"capture-failed",executionAuthorized:false});process.exitCode=1;}
finally{if(governor){emit("USAGE_ESTIMATE",{calls,remaining:governor.status().remaining});governor.close();}}
