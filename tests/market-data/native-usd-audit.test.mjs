import test from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {decodeSolUsd,displayCap,FEED,RECEIVER,readSolUsd,SOL_USD_ACCOUNT} from "../../services/market-data/native-usd.mjs";
import {storeAt} from "../../services/market-data/store.mjs";
const now=1796470000,slot=477800000,mint="5UUH9RTDiSpq6HKS6bp4NdU9PNJpXRXuiw6ShBTBhgH2";
const fixture=({full=true,price=14000000000n,publish=now,conf=1000000n,owner=RECEIVER}={})=>{
 const b=Buffer.alloc(134);createHash("sha256").update("account:PriceUpdateV2").digest().copy(b,0,0,8);
 b[40]=full?1:0;FEED.copy(b,41);b.writeBigInt64LE(price,73);b.writeBigUInt64LE(conf,81);b.writeInt32LE(-8,89);b.writeBigInt64LE(BigInt(publish),93);b.writeBigUInt64LE(BigInt(slot-1),125);
 return {owner,executable:false,data:[b.toString("base64"),"base64"]};
};
test("native USD uses only finalized pinned account and coherent on-chain clock",async()=>{
 const calls=[];
 const fx=await readSolUsd(async(method,params,priority)=>{calls.push({method,params,priority});return method==="getAccountInfo"?{context:{slot},value:fixture()}:now;});
 assert.equal(fx.usd,140);assert.equal(fx.executionAuthorized,false);
 assert.deepEqual(calls.map(x=>x.method),["getAccountInfo","getBlockTime"]);assert.equal(calls[0].params[0],SOL_USD_ACCOUNT);assert.equal(calls[0].params[1].commitment,"finalized");
 for(const args of [{full:false},{publish:now-121},{conf:1000000000n},{owner:"wrong"},{price:0n}])assert.throws(()=>decodeSolUsd(fixture(args),slot,now));
});
test("display cap uses exact mint supply denomination; stale basis fails closed",()=>{
 const market={mint,decimals:6,supply:"1000000000000000",reference:{price:"300000000000000",slot,observedAt:now*1000}};
 const fx=decodeSolUsd(fixture(),slot,now),cap=displayCap(market,fx,now*1000);
 assert.equal(cap.marketCapUsd,42000000);assert.equal(cap.usdPerSolPrice,140000000000);assert.equal(cap.executionAuthorized,false);
 assert.equal(displayCap(market,fx,(now+126)*1000),null);
 assert.equal(displayCap({...market,supply:undefined},fx,now*1000),null);
});
test("historical audit cursor and unique receipt outcomes survive atomic pages without duplicates",()=>{
 const store=storeAt(":memory:");
 try{
  const sync={head:"current",watermark:slot},coverage={partialCandidate:true,gap:true,since:now-10,through:now,verifiedAt:now*1000};
  const checkpoint={before:"older",pages:1,done:false,headSeen:true};
  const row={signature:"receipt",slot,time:now,state:"excluded",reason:"unsupported-swap-fee-mode"};
  store.apply(mint,[],coverage,sync,null,null,{rows:[row],checkpoint});
  assert.deepEqual(store.get("partial-audit-v2:"+mint),checkpoint);
  assert.equal(store.receiptAudit(mint).excluded.length,1);
  store.apply(mint,[],coverage,sync,null,null,{rows:[{...row,state:"indexed",reason:null}],checkpoint:{...checkpoint,pages:2}});
  assert.equal(store.receiptAudit(mint).excluded.length,0);
  assert.equal(store.receiptAudit(mint).counts[0].n,1);
  assert.deepEqual(store.get("sync:"+mint),sync);
 }finally{store.close();}
});
