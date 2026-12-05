// Historical USD display: finalized receiver CPI and standard SPL mint supply history.
// Never use today's price/supply as a substitute for missing historical data.
import {createHash} from "node:crypto";
import {assert,walk} from "./wire.mjs";
import {SOL_USD_ACCOUNT,RECEIVER,FEED} from "./native-usd.mjs";
const PUSH="pythWSnswVUd12oZpeFP8e9CVaEqJg25g1Vtc2biRsT";
const TOKEN="TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
const tag=name=>createHash("sha256").update("global:"+name).digest().subarray(0,8);
const POST=tag("post_update"),UPDATE=tag("update_price_feed");
const U64=0xffffffffffffffffn;
const signaturePattern=/^[1-9A-HJ-NP-Za-km-z]{64,88}$/;
function receipt(tx,row){
 assert(tx?.transaction?.signatures?.[0]===row.signature&&tx.slot===row.slot&&Number.isSafeInteger(tx.blockTime)&&tx.blockTime>0&&tx.meta&&tx.meta.err===null,"historical-receipt-identity");
 return walk(tx);
}
export function decodeHistoricalFx(tx,row){
 const instructions=receipt(tx,row),stack=new Map(),samples=[];
 for(const ix of instructions){
  if(ix.inner===-1)stack.clear();
  assert(Number.isInteger(ix.depth)&&ix.depth>=1&&ix.depth<=16,"historical-fx-stack");
  const parent=stack.get(ix.depth-1);
  for(const level of stack.keys())if(level>=ix.depth)stack.delete(level);
  stack.set(ix.depth,ix);
  if(ix.program!==RECEIVER||!ix.accounts.includes(SOL_USD_ACCOUNT))continue;
  // Only an actual successful full-verification receiver CPI, not a stale
  // push instruction that returned without writing the price account.
  assert(ix.data.subarray(0,8).equals(POST)&&ix.accounts.length===7&&ix.accounts[4]===SOL_USD_ACCOUNT&&ix.accounts[6]===SOL_USD_ACCOUNT&&parent?.program===PUSH&&parent.data.subarray(0,8).equals(UPDATE)&&parent.accounts[5]===SOL_USD_ACCOUNT&&parent.accounts[1]===RECEIVER,"historical-fx-instruction");
  const d=ix.data;
  assert(d.length>=102&&d.readUInt32LE(8)===85,"historical-fx-message");
  const m=d.subarray(12,97),n=d.readUInt32LE(97);
  assert(n<=64&&d.length===102+20*n&&m[0]===0&&m.subarray(1,33).equals(FEED),"historical-fx-message");
  assert(parent.data.length===d.length+34&&parent.data.subarray(8,d.length).equals(d.subarray(8))&&parent.data.readUInt16LE(d.length)===0&&parent.data.subarray(d.length+2).equals(FEED),"historical-fx-parent");
  const price=m.readBigInt64BE(33),conf=m.readBigUInt64BE(41),expo=m.readInt32BE(49),published=m.readBigInt64BE(53);
  assert(price>0n&&conf*100n<=price*2n&&expo>=-12&&expo<=0&&published>=BigInt(tx.blockTime-120)&&published<=BigInt(tx.blockTime+5),"historical-fx-bound");
  const usd=Number(price)*10**expo;
  assert(Number.isFinite(usd)&&usd>=0.01&&usd<=100000,"historical-fx-bound");
  samples.push({signature:row.signature,slot:row.slot,time:tx.blockTime,publishTime:Number(published),usd});
 }
 return samples;
}
export function decodeSupplyDelta(tx,row,mint,decimals){
 let delta=0n,changed=false;
 for(const ix of receipt(tx,row)){
  if(ix.program!==TOKEN||!ix.accounts.includes(mint))continue;
  const op=ix.data[0],mintTo=op===7||op===14,burn=op===8||op===15,checked=op===14||op===15;
  if(mintTo||burn){
   if(ix.accounts[mintTo?0:1]!==mint)continue;
   assert(ix.data.length===(checked?10:9)&&ix.accounts.length>=3&&(!checked||ix.data[9]===decimals),"historical-supply-instruction");
   const n=ix.data.readBigUInt64LE(1);delta+=mintTo?n:-n;changed=true;
  }else if([0,20].includes(op)&&ix.accounts[0]===mint){
   // The initialized mint begins with zero supply. Do not cross a second
   // initialization or a mint whose history does not include its creation.
   assert(ix.data.length>=2&&ix.data[1]===decimals,"historical-supply-init");
  }
 }
 return {signature:row.signature,slot:row.slot,delta:String(delta),changed};
}
export function supplyAt(anchor,slot,changes){
 if(!anchor||!Number.isSafeInteger(slot)||slot>anchor.slot||slot<anchor.floor||slot<(anchor.covered?anchor.floor:anchor.coveredFromSlot??Infinity))return null;
 let supply=BigInt(anchor.supply);
 for(const c of changes){
  if(c.slot===slot&&c.changed)return null; // same-slot order is not inferred
  if(c.slot>slot)supply-=BigInt(c.delta);
 }
 return supply>0n&&supply<=U64?supply:null;
}
export function usdTrade(event,fx,supply,decimals){
 if(!fx||supply===null||fx.slot>=event.slot||event.time-fx.time>120||event.time<fx.time||fx.publishTime>event.time||event.time-fx.publishTime>120)return null;
 const value=Number(event.price)/1e18*(Number(supply)/10**decimals)*fx.usd;
 return Number.isFinite(value)&&value>0?value:null;
}
async function page(rpc,address,before,limit=12,minContextSlot){
 const rows=await rpc("getSignaturesForAddress",[address,{commitment:"finalized",limit,...(minContextSlot?{minContextSlot}:{}),...(before?{before}:{})}],4);
 assert(Array.isArray(rows)&&rows.length<=limit&&new Set(rows.map(x=>x.signature)).size===rows.length&&rows.every((x,i)=>signaturePattern.test(x.signature)&&x.signature!==before&&Number.isSafeInteger(x.slot)&&x.slot>0&&(!i||x.slot<=rows[i-1].slot)),"historical-usd-page");
 return rows;
}
// A larger signature-only window amortizes RPC pagination across failed
// transactions. Never advance past the 12th successful-receipt budget:
// unconsumed suffix is retrieved again using the last committed signature.
export async function boundedHistoricalPage(rpc,address,before,minContextSlot){
 const raw=await page(rpc,address,before,120,minContextSlot);
 let successes=0,end=0;
 while(end<raw.length){if(!raw[end].err&&++successes>12)break;end++;}
 return {rows:raw.slice(0,end),exhausted:end===raw.length&&raw.length<120};
}
const getTx=(rpc,row)=>rpc("getTransaction",[row.signature,{commitment:"finalized",encoding:"json",maxSupportedTransactionVersion:1}],4);
// Use the existing four-request transport concurrency and unchanged governor.
// A page is committed only when all receipts have been read and verified.
async function readReceipts(rpc,rows){
 const successful=rows.filter(r=>!r.err),out=[];
 for(let i=0;i<successful.length;i+=4){
  const batch=successful.slice(i,i+4);
  out.push(...await Promise.all(batch.map(async row=>[row,await getTx(rpc,row)])));
 }
 return out;
}
export async function historicalUsdStep(rpc,store,market){
 if(!market||market.tokenProgram!==TOKEN||!market.reference?.slot||!/^\d{1,20}$/.test(market.supply??""))return null;
 const floor=market.slot,mint=market.mint;
 // Scan mint receipts first, using a finalized exact supply anchor. The
 // reverse ledger is valid only for the scanned range, never before it.
 const supplyKey="historical-supply-v1:"+mint;
 let old=store.get(supplyKey)??{slot:market.reference.slot,supply:market.supply,decimals:market.decimals,mintAuthorityRevoked:market.mintAuthorityRevoked===true,floor,covered:false,before:null,pages:0};
 assert(old.floor===floor&&old.decimals===market.decimals&&old.slot<=market.reference.slot,"historical-supply-anchor");
 // A standard SPL mint with revoked mint authority cannot increase supply.
 // Equal finalized supply endpoints prove no intervening burns. Extend the
 // upper anchor even if backward traversal has not reached migration yet.
 if(!store.get("historical-supply-refresh:"+mint)&&old.mintAuthorityRevoked&&market.mintAuthorityRevoked===true&&old.supply===market.supply&&market.reference.slot>old.slot+256){
  old={...old,slot:market.reference.slot};
  store.commitHistoricalUsd(supplyKey,old,[],mint,[]);
 }
 if(!old.covered&&(!old.pages||store.get("historical-fx-v1")?.done||old.pages<=((store.get("historical-fx-v1")?.pages??0)+1))){
  const {rows,exhausted}=await boundedHistoricalPage(rpc,mint,old.before),eligible=rows.filter(r=>r.slot<=old.slot&&r.slot>=floor),changes=[];
  for(const [row,tx] of await readReceipts(rpc,eligible)){const delta=decodeSupplyDelta(tx,row,mint,old.decimals);if(delta.changed)changes.push(delta);}
  // Exhaustion alone does not prove we reached the known migration.
  const migrationSeen=old.migrationSeen||rows.some(r=>r.signature===market.signature&&r.slot===floor&&!r.err);
  const covered=rows.some(r=>r.slot<floor)||(exhausted&&migrationSeen);
  assert(covered||!exhausted,"historical-supply-history-exhausted");
  const next={...old,before:rows.at(-1)?.signature??old.before,covered,migrationSeen,coveredFromSlot:covered?floor:Math.max(floor,(rows.at(-1)?.slot??old.slot)+1),pages:old.pages+1};
  store.commitHistoricalUsd(supplyKey,next,[],mint,changes);
  return {stage:"supply",covered,pages:next.pages,anchorSlot:next.slot};
 }
 // A revoked standard SPL mint cannot increase supply. Equal endpoints
 // therefore establish unchanged supply even if the holder transfer history
 // has not been revisited. If supply changed, scan all new mint receipts
 // back to the previous finalized anchor and verify the exact difference.
 if(old.covered&&market.reference.slot>old.slot+256){
  const refreshKey="historical-supply-refresh:"+mint;
  const existing=store.get(refreshKey);
  if(!existing&&old.mintAuthorityRevoked&&market.mintAuthorityRevoked===true&&old.supply===market.supply){
   store.commitHistoricalUsd(supplyKey,{...old,slot:market.reference.slot},[],mint,[]);
  }else{
   const next=existing??{slot:market.reference.slot,supply:market.supply,priorSlot:old.slot,priorSupply:old.supply,before:null,delta:"0",pages:0};
   assert(next.priorSlot===old.slot&&next.priorSupply===old.supply,"historical-supply-refresh-anchor");
   const {rows,exhausted}=await boundedHistoricalPage(rpc,mint,next.before),changes=[];
   let delta=BigInt(next.delta);
   for(const [row,tx] of await readReceipts(rpc,rows.filter(row=>row.slot<=next.slot&&row.slot>old.slot))){const c=decodeSupplyDelta(tx,row,mint,old.decimals);if(c.changed){changes.push(c);delta+=BigInt(c.delta);}}
   const done=rows.some(r=>r.slot<=old.slot)||exhausted;
   if(done){
    assert(BigInt(old.supply)+delta===BigInt(next.supply),"historical-supply-delta-mismatch");
    store.commitHistoricalUsd(supplyKey,{...old,slot:next.slot,supply:next.supply},[],mint,changes);
    store.set(refreshKey,null);
   }else store.commitHistoricalUsd(refreshKey,{...next,before:rows.at(-1).signature,delta:String(delta),pages:next.pages+1},[],mint,changes);
   return {stage:"supply-refresh",done,pages:next.pages+1};
  }
 }
 const fxKey="historical-fx-v1",fx=store.get(fxKey)??{before:null,pages:0,oldestTime:null,oldestSlot:null,done:false,head:null,throughSlot:0};
 async function parse(rows){
  const samples=[],gaps=[];
  for(const [row,tx] of await readReceipts(rpc,rows)){
   try{samples.push(...decodeHistoricalFx(tx,row));}
   catch(error){
    if(!/^historical-fx-/.test(error.message))throw error;
    gaps.push({signature:row.signature,slot:row.slot,time:tx.blockTime,reason:error.message});
   }
  }
  return {samples,gaps};
 }
 // Catch up to a pinned previous head while retaining the historical cursor.
 // Only a contiguous verified signature traversal can extend the USD range.
 // Do not starve the backward traversal when the head receives continuous
 // updates. Preserve both independent cursors; coverage advances only after
 // the existing contiguous head proof succeeds.
 if(fx.head&&(fx.headFlight||Date.now()-(fx.headCheckedAt??0)>=60000)&&(fx.done||fx.lastDirection!=="head")){
  const through=fx.headFlight?.through??await rpc("getSlot",[{commitment:"finalized"}],4);
  assert(Number.isSafeInteger(through)&&through>=fx.throughSlot,"historical-fx-head-slot");
  const {rows,exhausted}=await boundedHistoricalPage(rpc,SOL_USD_ACCOUNT,fx.headFlight?.before,through);
  const anchor=rows.findIndex(r=>r.signature===fx.head),unseen=anchor>=0?rows.slice(0,anchor):rows;
  assert(anchor>=0||!exhausted,"historical-fx-head-missing");
  const {samples,gaps}=await parse(unseen);
  const head=fx.headFlight?.head??rows[0]?.signature??fx.head;
  const next={...fx,lastDirection:"head",gaps:(fx.gaps??0)+gaps.length,...(anchor>=0?{head,throughSlot:through,headCheckedAt:Date.now(),headFlight:null}:{headFlight:{head,through,before:rows.at(-1).signature}})};
  store.commitHistoricalUsd(fxKey,next,samples,mint,[],gaps);
  return {stage:"fx-head",caughtUp:anchor>=0,samples:samples.length,gaps:gaps.length,throughSlot:next.throughSlot};
 }
 if(fx.done)return {stage:old.covered?"complete":"supply-pending",supply:old,fx};
 const through=fx.head?fx.throughSlot:await rpc("getSlot",[{commitment:"finalized"}],4);
 assert(Number.isSafeInteger(through)&&through>0,"historical-fx-head-slot");
 const {rows,exhausted}=await boundedHistoricalPage(rpc,SOL_USD_ACCOUNT,fx.before,through),{samples,gaps}=await parse(rows);
 assert(fx.head||rows.length>0,"historical-fx-empty");
 const oldest=rows.at(-1);
 const next={...fx,lastDirection:"backward",head:fx.head??rows[0].signature,throughSlot:through,headCheckedAt:fx.headCheckedAt??Date.now(),before:oldest?.signature??fx.before,pages:fx.pages+1,oldestTime:oldest?.blockTime??fx.oldestTime,oldestSlot:oldest?.slot??fx.oldestSlot,gaps:(fx.gaps??0)+gaps.length,done:exhausted||Number.isSafeInteger(oldest?.blockTime)&&oldest.blockTime<market.time-120};
 store.commitHistoricalUsd(fxKey,next,samples,mint,[],gaps);
 return {stage:"fx",pages:next.pages,samples:samples.length,gaps:gaps.length,oldestTime:next.oldestTime,done:next.done};
}
