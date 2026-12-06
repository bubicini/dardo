import { PublicKey } from "@solana/web3.js";
import { utils } from "@coral-xyz/anchor";
import { AMM, WSOL, TOKEN, TOKEN_2022, canonicalPool, decodeSnapshot, decodeObservationSnapshot } from "../live/pumpswap.mjs";
import { assert, asAddress } from "./wire.mjs";

const poolTag = Buffer.from([241,154,109,4,17,177,109,188]);
const SOL = 1_000_000_000n;
const min = (a,b) => a < b ? a : b;
const key = (bytes, offset) => new PublicKey(bytes.subarray(offset,offset+32));
const final = { commitment:"finalized", encoding:"base64" };
function raw(info) {
  assert(info?.data?.[1] === "base64" && asAddress(info.owner), "invalid-inventory-account");
  return { ...info, owner: new PublicKey(info.owner), data: Buffer.from(info.data[0],"base64") };
}
// A discovery hint, not evidence of a migration or an executable market.
export function poolHeader(pubkey, info) {
  const a = raw(info), d = a.data;
  assert(a.owner.equals(AMM) && !a.executable && d.length >= 203 &&
    d.subarray(0,8).equals(poolTag) && d.readUInt16LE(9) === 0 &&
    key(d,75).equals(WSOL), "inventory-pool-layout");
  const mint = key(d,43), e = canonicalPool(mint);
  assert(String(e.pool) === pubkey && d[8] === e.bump && key(d,11).equals(e.creator) &&
    key(d,171).equals(e.quoteVault) &&
    (key(d,139).equals(e.baseVault) || key(d,139).equals(canonicalPool(mint,TOKEN_2022).baseVault)),
    "inventory-noncanonical-pool");
  return { mint:String(mint), pool:pubkey, quoteVault:String(e.quoteVault) };
}
// Coherent pool and vault reads. Ranking metrics do not authorize trading.
export function measurePair(candidate, poolRaw, vaultRaw, slot) {
  const h = poolHeader(candidate.pool,poolRaw);
  assert(h.mint === candidate.mint && h.quoteVault === candidate.quoteVault,"inventory-pool-changed");
  const p = raw(poolRaw).data, v = raw(vaultRaw);
  assert(p.length >= 243 && p.length <= 512 && p.subarray(287).every(x=>x===0) &&
    p.readBigUInt64LE(203)>0n,"inventory-unreviewed-pool-layout");
  assert(v.owner.equals(TOKEN) && !v.executable && v.data.length === 165 &&
    key(v.data,0).equals(WSOL) && String(key(v.data,32)) === candidate.pool &&
    v.data[108]===1 && v.data.readUInt32LE(72)===0 && v.data.readUInt32LE(129)===0 &&
    v.data.readUInt32LE(109)===1,"inventory-invalid-wsol-vault");
  const quote=v.data.readBigUInt64LE(64), rent=v.data.readBigUInt64LE(113);
  assert(Number.isSafeInteger(v.lamports) && BigInt(v.lamports)>=quote+rent,"inventory-unbacked-wsol");
  const d=Buffer.alloc(287); p.copy(d,0,0,287);
  const virtual=(d.readBigInt64LE(253)<<64n)|d.readBigUInt64LE(245);
  const accrued=d.readBigUInt64LE(271)+d.readBigUInt64LE(279);
  const effective=quote+virtual, physical=quote-accrued;
  assert(effective>0n && physical>0n,"inventory-empty-reserves");
  const usable=min(effective,physical);
  const flags= d.subarray(243,245).toString("hex")+":"+d.subarray(261,271).toString("hex");
  return {...h,slot,quote:String(quote),physical:String(physical),effective:String(effective),
    usable:String(usable),depth:String(usable*49n/10000n),virtual:String(virtual),accrued:String(accrued),flags};
}
export const compareLiquidity=(a,b)=>BigInt(a.usable)>BigInt(b.usable)?-1:
  BigInt(a.usable)<BigInt(b.usable)?1:a.mint.localeCompare(b.mint);
export function fromMint(mint) {
  assert(asAddress(mint),"invalid-inventory-mint");
  const e=canonicalPool(new PublicKey(mint));
  return {mint,pool:String(e.pool),quoteVault:String(e.quoteVault)};
}
export async function readPairs(rpc,candidates,floor) {
  const result=[];
  for(let i=0;i<candidates.length;i+=50){
    const chunk=candidates.slice(i,i+50);
    const response=await rpc("getMultipleAccounts",[chunk.flatMap(x=>[x.pool,x.quoteVault]),
      {...final,minContextSlot:floor}],3);
    assert(Number.isSafeInteger(response?.context?.slot)&&response.context.slot>=floor &&
      response.value?.length===chunk.length*2,"inventory-invalid-batch");
    for(let j=0;j<chunk.length;j++){
      try{result.push({ok:true,...measurePair(chunk[j],response.value[j*2],response.value[j*2+1],response.context.slot)});}
      catch(error){result.push({ok:false,...chunk[j],reason: /^[a-z0-9-]{1,90}$/.test(error.message)?error.message:"inventory-invalid-pair"});}
    }
  }
  return result;
}
export function reviewedInventoryRevision(checked) {
  const revision=checked?.revisions?.[1];
  assert(revision?.program===String(AMM)&&revision.idl==="e244b35ba70864c029411e81ed1bbd4dee4d2926"&&
    revision.slot===471854493&&revision.payloadSha==="c75b6c042e6111965915ebafaba02fd4b241ff508326f6d7c83873910bba1722",
    "inventory-unreviewed-revision");
  return checked.revisions.map(x=>x.payloadSha).join(":");
}
// Persist progress only after an entire page has been read and ranked.
// Cursor is opaque. Short/empty pages with a cursor are not completion.
// R3D uses the accepted partial-observation revision for discovery hints only.
 // Does not change the old inventory default or authorize execution.
export function releaseInventoryRevision(checked){
 const revision=checked?.revisions?.[1];
 assert(revision?.program===String(AMM)&&revision.idl==="e244b35ba70864c029411e81ed1bbd4dee4d2926"&&
    revision.slot===477469907&&revision.payloadSha==="f805e0e4f4af4113e4b131b845de63d4c3562c0c7dc26a7d92b1717253e2f47e",
    "release-inventory-unreviewed-revision");
 return checked.revisions.map(x=>x.payloadSha).join(":");
}
export async function inventoryStep(rpc,store,guard,{pages=3,limit=500,retain=200,releaseDiscovery=false}={}){
  assert(Number.isInteger(pages)&&pages>=1&&pages<=20&&Number.isInteger(limit)&&limit>=1&&limit<=1000&&
    Number.isInteger(retain)&&retain>=20&&retain<=500,"inventory-bounds");
  const checked=await guard.check();
  const verifyRevision=releaseDiscovery===true?releaseInventoryRevision:reviewedInventoryRevision;
  const revision=verifyRevision(checked);
  const id=(releaseDiscovery===true?"release-inventory:v1:":"inventory:v2:")+revision+":"+limit;
  let state=store.get(id)??{cursor:null,done:false,pages:0,scanned:0,canonical:0,measured:0,rejected:{},top:[],recentCursors:[]};
  for(let i=0;i<pages&&!state.done;i++){
    const response=await rpc("getProgramAccountsV2",[String(AMM),{...final,withContext:true,
      minContextSlot:checked.context,limit,dataSlice:{offset:0,length:203},
      filters:[{memcmp:{offset:0,bytes:utils.bytes.bs58.encode(poolTag)}},
        {memcmp:{offset:9,bytes:utils.bytes.bs58.encode(Buffer.alloc(2))}},
        {memcmp:{offset:75,bytes:String(WSOL)}}],
      ...(state.cursor?{paginationKey:state.cursor}:{})}],3);
    const page=response?.value, slot=response?.context?.slot;
    assert(Number.isSafeInteger(slot)&&slot>=checked.context&&Array.isArray(page?.accounts)&&page.accounts.length<=limit &&
      (page.paginationKey==null||(typeof page.paginationKey==="string"&&page.paginationKey.length>0&&page.paginationKey.length<=512&&page.paginationKey!==state.cursor&&!(state.recentCursors??[]).includes(page.paginationKey))),
      "inventory-invalid-page");
    const candidates=[], rejected={...state.rejected};
    const reject=reason=>{rejected[reason]=(rejected[reason]??0)+1;};
    const seen=new Set();
    for(const row of page.accounts){
      try{
        const h=poolHeader(row.pubkey,row.account);
        if(seen.has(h.pool)){reject("duplicate-page-pool");continue;}
        seen.add(h.pool);candidates.push(h);
      }catch{reject("invalid-or-noncanonical-header");}
    }
    const measured=await readPairs(rpc,candidates,slot);
    const top=new Map(state.top.map(x=>[x.mint,x]));
    for(const x of measured){
      if(x.ok)top.set(x.mint,x);
      else{top.delete(x.mint);reject(x.reason);}
    }
    const end=await guard.check();
    assert(verifyRevision(end)===revision,"inventory-revision-changed");
    state={cursor:page.paginationKey??null,done:page.paginationKey==null,pages:state.pages+1,
      scanned:state.scanned+page.accounts.length,canonical:state.canonical+candidates.length,
      measured:state.measured+measured.filter(x=>x.ok).length,rejected,
      top:[...top.values()].sort(compareLiquidity).slice(0,retain),lastSlot:slot,
      recentCursors:page.paginationKey?[...(state.recentCursors??[]),page.paginationKey].slice(-64):[]};
    store.commitInventoryPage(revision,id,state,measured,slot);
  }
  return {...state,revision};
}
// Full account validation is independent of discovery ranking. Pin check
// must precede this function; the existing strict decoder still governs relay.
export async function reviewPool(rpc,candidate,checked){
  reviewedInventoryRevision(checked);
  const e=canonicalPool(new PublicKey(candidate.mint));
  const e22=canonicalPool(e.base,TOKEN_2022);
  const keys=[e.pool,e.base,WSOL,e.baseVault,e.quoteVault,e.global,e22.baseVault].map(String);
  const r=await rpc("getMultipleAccounts",[keys,{...final,minContextSlot:checked.context}],3);
  assert(Number.isSafeInteger(r?.context?.slot)&&r.context.slot>=checked.context&&r.value?.length===keys.length,"inventory-invalid-review");
  const measured=measurePair(candidate,r.value[0],r.value[4],r.context.slot);
  const vals=r.value.map(x=>x?raw(x):null);
  const expected=vals[1]?.owner.equals(TOKEN_2022)?e22:e;
  if(expected===e22)vals[3]=vals[6];
  let observation,strict,reason=null,observationReason=null;
  try{observation=decodeObservationSnapshot(expected,vals);}catch(e){observationReason=e.message;}
  try{strict=decodeSnapshot(expected,vals);}catch(e){reason=e.message;}
  return {...measured,tokenProgram:String(expected.baseProgram),mode:observation?.poolMode??null,
    observationCompatible:!!observation,observationReason,strictCompatible:!!strict,strictReason:reason,
    currentDepthCap:strict?(strict.depth>=50n*SOL?10:strict.depth>=10n*SOL?5:0):0};
}

/** Catalog registration means observation only. No execution or signing. */
export async function catalogInventoryStep(rpc,store,source,guard,{scan=false,hints=[],limit=2,now=Date.now()}={}) {
  const checked=await guard.check(), revision=reviewedInventoryRevision(checked);
  if(hints.length) {
    assert(hints.length<=1000&&hints.every(asAddress),"invalid-trending-mints");
    store.setInventoryPriority(hints);
  }
  let inventory=null;
  if(scan) inventory=await inventoryStep(rpc,store,guard,{pages:1,limit:500});
  const rows=store.inventoryPending(revision,limit,now), outcomes=[];
  for(const row of rows) {
    // Retry unresolved proof/mode failures later, not on every viewer request.
    store.inventoryAttempt(revision,row.mint,now+600000);
    try {
      const market=await source.resolve(row.mint,{referenceSeed:false});
      outcomes.push({mint:row.mint,discovered:!!market});
    } catch(error) {
      outcomes.push({mint:row.mint,discovered:false,reason:/^[a-z0-9-]{1,90}$/.test(error.message)?error.message:"inventory-resolution-failed"});
      if(["credit_budget","unapproved-program-revision","source-elf-mismatch"].includes(error.message))break;
    }
  }
  return {revision,inventory:inventory&&{pages:inventory.pages,scanned:inventory.scanned,done:inventory.done},
    outcomes,executionAuthorized:false};
}
