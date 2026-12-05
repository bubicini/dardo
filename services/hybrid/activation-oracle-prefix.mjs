// Read-only verification of a complete oracle journal prefix while the
// authorized publisher continues writing. Never mutate another process's journal.
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
const safe=x=>Number.isSafeInteger(x)&&x>=0;
const signature=x=>typeof x==="string"&&/^[1-9A-HJ-NP-Za-km-z]{64,88}$/.test(x);
const decimal=x=>typeof x==="string"&&/^[0-9]+$/.test(x);
const hash=x=>createHash("sha256").update(x).digest("hex");
export function parseOraclePrefix(raw){
 assert.ok(typeof raw==="string"&&raw.length<=2000000&&raw.endsWith("\n"),"Incomplete oracle journal");
 const rows=raw.trim().split("\n").map(JSON.parse),intents=new Map(),receipts=new Map();
 assert.ok(rows.length<=3840,"Oracle journal bound");
 for(const row of rows){
  assert.ok(row&&signature(row.signature)&&["intent","confirmed","finalized","expired"].includes(row.kind),"Oracle journal record");
  if(row.kind==="intent"){
   assert.ok(!intents.has(row.signature)&&safe(row.context)&&safe(row.lastValidBlockHeight)&&safe(row.fee)&&row.fee>0&&row.fee<=10000&&decimal(row.sequence)&&decimal(row.sourceSlot)&&/^[0-9a-f]{64}$/.test(row.messageSha),"Oracle journal intent");
   const prev=[...intents.values()].at(-1);
   if(prev){const r=receipts.get(prev.signature);assert.ok(r&&BigInt(row.sequence)===BigInt(prev.sequence)+(r.kind==="expired"?0n:1n)&&BigInt(row.sourceSlot)>BigInt(prev.sourceSlot),"Oracle journal sequence");}
   intents.set(row.signature,row);
  }else{
   const intent=intents.get(row.signature),prior=receipts.get(row.signature);
   assert.ok(intent&&safe(row.slot)&&row.slot>=intent.context&&(!prior||prior.kind==="confirmed"),"Oracle receipt order");
   if(row.kind==="expired"){
    const previous=intents.get(row.previousSignature);
    assert.ok(!prior&&previous&&receipts.get(previous.signature)?.kind==="finalized"&&safe(row.expiryHeight)&&row.expiryHeight>intent.lastValidBlockHeight&&safe(row.expirySlot)&&row.expirySlot>=intent.context&&row.slot>=row.expirySlot&&previous.sequence===row.previousSequence&&previous.sourceSlot===row.previousSourceSlot&&BigInt(intent.sequence)===BigInt(previous.sequence)+1n,"Oracle expiry proof");
   }
   receipts.set(row.signature,row);
  }
 }
 const ordered=[...intents.values()];
 assert.ok(ordered.length>=542&&ordered.length<=1280,"Oracle cumulative attempt bound");
 return {ordered,receipts,digest:hash(raw)};
}
export async function verifyOraclePrefix({prefix,anchor,connection,finalContext}){
 const at=prefix.ordered.findIndex(x=>x.signature===anchor.signature);
 assert.ok(at>=0&&prefix.ordered.length-at-1<=8,"Oracle finalized anchor lag");
 let finalized=0,expired=0,verified=0;
 for(const row of prefix.ordered.slice(0,at+1)){
  const local=prefix.receipts.get(row.signature);
  // Only the exact finalized feed anchor may be ahead of its local receipt.
  // All historical predecessors still require their durable disposition.
  assert.ok(local||row.signature===anchor.signature,"Unresolved historical oracle intent");
  if(local?.kind==="expired"){assert.notEqual(row.signature,anchor.signature);expired++;continue;}
  if(local?.kind==="finalized"&&row.signature!==anchor.signature){assert.ok(local.slot<=finalContext,"Oracle receipt beyond finalized context");finalized++;continue;}
  assert.ok(++verified<=180,"Oracle historical verification bound");
  const response=await connection.getSignatureStatuses([row.signature],{searchTransactionHistory:true}),s=response.value?.[0];
  assert.ok(response.context.slot>=row.context&&s?.confirmationStatus==="finalized"&&s.confirmations===null&&s.err===null&&safe(s.slot)&&s.slot>=row.context&&s.slot<=finalContext,"Oracle prefix not finalized");
  const tx=await connection.getTransaction(row.signature,{commitment:"finalized",maxSupportedTransactionVersion:0});
  assert.ok(tx?.meta&&tx.meta.err===null&&tx.meta.fee===row.fee&&tx.slot===s.slot&&tx.transaction.signatures[0]===row.signature&&hash(Buffer.from(tx.transaction.message.serialize()))===row.messageSha,"Oracle prefix receipt mismatch");
  finalized++;
 }
 return {anchorIndex:at,finalized,expired,verified,anchorReceiptLocal:prefix.receipts.has(anchor.signature),prefixDigest:prefix.digest};
}
export function checkOracleLiveTail(prefix,anchor,feed,{maximum=8}={}){
 const index=prefix.ordered.findIndex(r=>r.signature===anchor.signature);
 assert.ok(index>=0&&prefix.ordered.length-index-1<=maximum,"Oracle live tail bound");
 const tail=prefix.ordered.slice(index+1);
 assert.ok(tail.every(r=>["confirmed","finalized"].includes(prefix.receipts.get(r.signature)?.kind)),"Unresolved live oracle intent");
 const last=prefix.ordered.at(-1);
 assert.ok(last.sequence===String(feed.latest.sequence)&&last.sourceSlot===String(feed.sourceSlot),"Oracle live feed/journal fence");
 return {attempts:prefix.ordered.length,liveTail:tail.length,lastSequence:last.sequence};
}
