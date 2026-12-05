import test from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {utils} from "@coral-xyz/anchor";
import {decodeHistoricalFx,decodeSupplyDelta,supplyAt,usdTrade,historicalUsdStep,boundedHistoricalPage} from "../../services/market-data/historical-usd.mjs";
import {FEED,RECEIVER,SOL_USD_ACCOUNT} from "../../services/market-data/native-usd.mjs";
import {storeAt} from "../../services/market-data/store.mjs";
const PUSH="pythWSnswVUd12oZpeFP8e9CVaEqJg25g1Vtc2biRsT",TOKEN="TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
const mint="5UUH9RTDiSpq6HKS6bp4NdU9PNJpXRXuiw6ShBTBhgH2",signature="1".repeat(64),slot=10,time=1800;
const tag=name=>createHash("sha256").update("global:"+name).digest().subarray(0,8);
function fxReceipt(){
 const keys=[PUSH,RECEIVER,SOL_USD_ACCOUNT,"11111111111111111111111111111111"];
 const post=Buffer.alloc(102);tag("post_update").copy(post);post.writeUInt32LE(85,8);FEED.copy(post,13);post.writeBigInt64BE(14000000000n,45);post.writeBigUInt64BE(1000000n,53);post.writeInt32BE(-8,61);post.writeBigInt64BE(BigInt(time),65);
 const outer=Buffer.alloc(136);tag("update_price_feed").copy(outer);post.subarray(8).copy(outer,8);FEED.copy(outer,104);
 return {slot,blockTime:time,transaction:{signatures:[signature],message:{accountKeys:keys,instructions:[{programIdIndex:0,accounts:[3,1,3,3,3,2,3],data:utils.bytes.bs58.encode(outer)}]}},meta:{err:null,innerInstructions:[{index:0,instructions:[{programIdIndex:1,accounts:[3,3,3,3,2,3,2],data:utils.bytes.bs58.encode(post),stackHeight:2}]}]}};
}
test("historical Pyth receipt requires actual successful receiver CPI for the pinned feed",()=>{
 const tx=fxReceipt();const rows=decodeHistoricalFx(tx,{signature,slot});assert.equal(rows.length,1);assert.equal(rows[0].usd,140);assert.equal(rows[0].publishTime,time);
 tx.meta.innerInstructions=[];assert.deepEqual(decodeHistoricalFx(tx,{signature,slot}),[]);
 const bad=fxReceipt();bad.meta.err={InstructionError:[0,1]};assert.throws(()=>decodeHistoricalFx(bad,{signature,slot}));
 const wrong=fxReceipt();wrong.meta.innerInstructions[0].instructions[0].accounts[4]=3;assert.throws(()=>decodeHistoricalFx(wrong,{signature,slot}),/historical-fx-instruction/);
});
test("historical SPL supply rolls back burn and mint exactly and refuses ambiguous slot",()=>{
 const data=Buffer.alloc(9);data[0]=8;data.writeBigUInt64LE(20n,1);
 const tx={slot:15,blockTime:time,transaction:{signatures:[signature],message:{accountKeys:[TOKEN,mint,PUSH],instructions:[{programIdIndex:0,accounts:[2,1,2],data:utils.bytes.bs58.encode(data)}]}},meta:{err:null,innerInstructions:[]}};
 const change=decodeSupplyDelta(tx,{signature,slot:15},mint,0);assert.equal(change.delta,"-20");
 const anchor={slot:20,supply:"80",floor:1,covered:true};
 assert.equal(supplyAt(anchor,12,[change]),100n);assert.equal(supplyAt(anchor,18,[change]),80n);assert.equal(supplyAt(anchor,15,[change]),null);assert.equal(supplyAt(anchor,21,[change]),null);
 assert.equal(usdTrade({price:"1000000000000000000",slot:12,time:1801},{slot:10,time:1800,publishTime:1800,usd:100},100n,0),10000);
});
test("historical USD OHLC computes each trade separately and omits unresolved conversions",()=>{
 const store=storeAt(":memory:");
 try{
  store.register({mint,pool:PUSH,symbol:"TROLL",name:"TROLL",decimals:0,supply:"80",reference:{slot:20,price:"1000000000000000000",observedAt:time*1000}});
  store.commitHistoricalUsd("historical-supply-v1:"+mint,{slot:20,supply:"80",floor:1,covered:true},[],mint,[{signature:"burn",slot:15,delta:"-20"}]);
  store.commitHistoricalUsd("historical-fx-v1",{oldestSlot:8,throughSlot:20,head:"head"},[{signature:"fx1",slot:10,time:1800,publishTime:1800,usd:100},{signature:"fx2",slot:17,time:1810,publishTime:1810,usd:200}],mint,[]);
  const trade=(s,sl,t)=>({signature:s,slot:sl,order:0,outer:0,inner:0,time:t,price:"1000000000000000000",quote:"1000000000",base:"1",side:"buy"});
  store.apply(mint,[trade("a",12,1801),trade("b",18,1811)],{since:1800,through:1820,verifiedAt:1820*1000,gap:true,partialCandidate:true},{head:"head"});
  let x=store.snapshot(mint,"5m",1820*1000);
  assert.equal(x.usdHistory.matched,1);assert.deepEqual(x.usdCandles[0],{time:1800,open:10000,close:16000,high:16000,low:10000,trades:2,quote:"2000000000"});
  store.commitHistoricalUsd("historical-fx-v1",{oldestSlot:8,throughSlot:20,head:"head"},[],mint,[],[{signature:"gap",slot:11,time:1801,reason:"historical-fx-message"}]);
  x=store.snapshot(mint,"5m",1820*1000);assert.equal(x.usdHistory.complete,false);assert.equal(x.usdCandles.length,0);
 }finally{store.close();}
});


test("historical FX head and backward pages alternate without losing cursors",async()=>{
 const store=storeAt(":memory:");
 try{
  const market={mint,tokenProgram:TOKEN,decimals:0,slot:1,time:100,supply:"80",reference:{slot:1000}};
  // One immutable descending receipt ledger for both cursors. RPC 'before'
  // is exclusive. The independent head and backward walks cannot overlap
  // until the head walk reaches the pinned old head.
  const ledger=Array.from({length:500},(_,i)=>{
    const bytes=Buffer.alloc(64,7);bytes.writeUInt32LE(i+1,0);
    return {signature:utils.bytes.bs58.encode(bytes),slot:1000-i,blockTime:2000-i,err:{InstructionError:[0,1]}};
  });
  const sig=i=>ledger[i].signature;
  const key="historical-fx-v1";
  store.commitHistoricalUsd("historical-supply-v1:"+mint,{slot:1000,supply:"80",floor:1,decimals:0,covered:true},[],mint,[]);
  store.commitHistoricalUsd(key,{head:sig(300),throughSlot:700,before:sig(320),pages:3,done:false,headCheckedAt:0,headFlight:{head:sig(0),through:1000,before:sig(20)}},[],mint,[]);
  const calls=[];
  const rpc=async(method,[address,opts])=>{
    assert.equal(method,"getSignaturesForAddress");assert.equal(address,SOL_USD_ACCOUNT);assert.equal(opts.limit,120);
    const index=ledger.findIndex(row=>row.signature===opts.before);
    assert.ok(index>=0,"known exclusive cursor");
    calls.push([index,opts.minContextSlot]);
    return ledger.slice(index+1,index+1+opts.limit);
  };
  const first=await historicalUsdStep(rpc,store,market);
  assert.equal(first.stage,"fx-head");assert.equal(first.caughtUp,false);assert.equal(store.get(key).throughSlot,700);
  assert.equal(store.get(key).headFlight.before,sig(140));
  const second=await historicalUsdStep(rpc,store,market);
  assert.equal(second.stage,"fx");assert.equal(second.pages,4);
  assert.equal(store.get(key).headFlight.before,sig(140));assert.equal(store.get(key).before,sig(440));
  const third=await historicalUsdStep(rpc,store,market);
  assert.equal(third.stage,"fx-head");assert.equal(third.caughtUp,false);assert.equal(store.get(key).before,sig(440));assert.equal(store.get(key).throughSlot,700);
  assert.equal(store.get(key).headFlight.before,sig(260));
  const fourth=await historicalUsdStep(rpc,store,market);
  assert.equal(fourth.stage,"fx");assert.equal(fourth.done,true);assert.equal(store.get(key).before,sig(499));
  const fifth=await historicalUsdStep(rpc,store,market);
  assert.equal(fifth.stage,"fx-head");assert.equal(fifth.caughtUp,true);
  assert.equal(store.get(key).head,sig(0));assert.equal(store.get(key).throughSlot,1000);
  assert.equal(store.get(key).headFlight,null);assert.equal(store.get(key).before,sig(499));
  assert.deepEqual(calls,[[20,1000],[320,700],[140,1000],[440,700],[260,1000]]);
 }finally{store.close();}
});

test("bounded signature scans skip no successful receipts and retain exact cursor",async()=>{
 const sig=n=>utils.bytes.bs58.encode(Buffer.alloc(64,n));
 const entries=Array.from({length:120},(_,i)=>({signature:sig(i+1),slot:500-i,blockTime:1800-i,err:i%4===0?null:{InstructionError:[0,1]}}));
 let calls=0;
 const rpc=async(method,[address,opts])=>{
   assert.equal(method,"getSignaturesForAddress");assert.equal(address,SOL_USD_ACCOUNT);assert.equal(opts.limit,120);
   calls++;
   return opts.before?entries.slice(entries.findIndex(x=>x.signature===opts.before)+1):entries;
 };
 let before,visited=[];
 for(let i=0;i<4;i++){
   const page=await boundedHistoricalPage(rpc,SOL_USD_ACCOUNT,before,500);
   assert.ok(page.rows.filter(x=>!x.err).length<=12);
   visited.push(...page.rows);before=page.rows.at(-1)?.signature??before;
   if(page.exhausted)break;
 }
 assert.deepEqual(visited,entries);assert.equal(calls,3);
});


test("revoked mint equal anchors extend verified supply before migration is covered",async()=>{
 const store=storeAt(":memory:");
 try{
  const key="historical-supply-v1:"+mint,fxKey="historical-fx-v1";
  const old={slot:1000,supply:"80",decimals:0,floor:1,covered:false,coveredFromSlot:800,mintAuthorityRevoked:true,before:"2".repeat(64),pages:10};
  store.commitHistoricalUsd(key,old,[],mint,[]);
  store.commitHistoricalUsd(fxKey,{done:false,pages:1,head:null,throughSlot:0},[],mint,[]);
  const market={mint,tokenProgram:TOKEN,decimals:0,slot:1,time:100,supply:"80",mintAuthorityRevoked:true,reference:{slot:1500}};
  // A blocked RPC after the atomic anchor extension must not discard it.
  const rpc=async()=>{throw Error("test-rpc-blocked");};
  await assert.rejects(historicalUsdStep(rpc,store,market),/test-rpc-blocked/);
  const updated=store.get(key);
  assert.equal(updated.slot,1500);assert.equal(updated.covered,false);assert.equal(updated.coveredFromSlot,800);
  assert.equal(updated.before,old.before);assert.equal(supplyAt(updated,1499,[]),80n);
  assert.equal(supplyAt(updated,799,[]),null);
  // Different endpoint supply is not proof; do not extend anchor.
  await assert.rejects(historicalUsdStep(rpc,store,{...market,supply:"79",reference:{slot:2000}}),/test-rpc-blocked/);
  assert.equal(store.get(key).slot,1500);
 }finally{store.close();}
});
