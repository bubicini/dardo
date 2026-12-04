import test from "node:test";
import assert from "node:assert/strict";
import { PublicKey } from "@solana/web3.js";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { storeAt } from "../../services/market-data/store.mjs";
import { AMM,WSOL,TOKEN,TOKEN_2022,canonicalPool } from "../../services/live/pumpswap.mjs";
import { poolHeader,measurePair,inventoryStep,compareLiquidity,fromMint } from "../../services/market-data/inventory.mjs";
import { shadowPolicy } from "../../services/market-data/shadow-admission.mjs";
import { grossPair,censusPage } from "../../services/market-data/gross-census.mjs";
const SOL=1_000_000_000n;
function fixture(n,q,virtual=0n,accrued=0n){
  const mint=new PublicKey(Buffer.alloc(32,n)),e=canonicalPool(mint,TOKEN_2022);
  const p=Buffer.alloc(287);
  p.set([241,154,109,4,17,177,109,188]);p[8]=e.bump;
  for(const [off,key] of [[11,e.creator],[43,e.base],[75,WSOL],[139,e.baseVault],[171,e.quoteVault]])p.set(key.toBuffer(),off);
  p.writeBigUInt64LE(1n,203);p.writeBigUInt64LE(BigInt.asUintN(64,virtual),245);p.writeBigInt64LE(virtual>>64n,253);p.writeBigUInt64LE(accrued,271);
  const v=Buffer.alloc(165);v.set(WSOL.toBuffer());v.set(e.pool.toBuffer(),32);v.writeBigUInt64LE(q,64);v[108]=1;v.writeUInt32LE(1,109);v.writeBigUInt64LE(2n,113);
  const account=(owner,data,lamports=1)=>({owner:String(owner),executable:false,lamports,data:[data.toString("base64"),"base64"]});
  const candidate=fromMint(String(mint));
  return {candidate,header:account(AMM,p.subarray(0,203)),pool:account(AMM,p),vault:account(TOKEN,v,Number(q+2n))};
}
test("rank by physical usable reserves, never virtual liquidity or spoofed vault",()=>{
  const a=fixture(81,100n*SOL,1000n*SOL,2n*SOL),b=fixture(82,200n*SOL,-10n*SOL,0n);
  const x=measurePair(a.candidate,a.pool,a.vault,100),y=measurePair(b.candidate,b.pool,b.vault,100);
  assert.equal(x.usable,String(98n*SOL));assert.equal(x.depth,String(98n*SOL*49n/10000n));
  assert.equal(y.usable,String(190n*SOL));assert.equal([x,y].sort(compareLiquidity)[0].mint,b.candidate.mint);
  assert.throws(()=>measurePair(a.candidate,a.pool,b.vault,100),/invalid-wsol-vault/);
  assert.throws(()=>poolHeader(b.candidate.pool,a.header),/noncanonical/);
  assert.throws(()=>measurePair(a.candidate,a.pool,{...a.vault,lamports:1},100),/unbacked/);
});
test("persist cursor across empty page; rank real canonical pools after resume",async()=>{
  const a=fixture(81,100n*SOL),b=fixture(82,200n*SOL);
  const map=new Map(),store={get:k=>map.get(k),commitInventoryPage:(revision,k,v)=>map.set(k,v)};
  const guard={check:async()=>({context:100,revisions:[{payloadSha:"a"},{program:String(AMM),idl:"e244b35ba70864c029411e81ed1bbd4dee4d2926",slot:471854493,payloadSha:"c75b6c042e6111965915ebafaba02fd4b241ff508326f6d7c83873910bba1722"}]})};
  const rpc=async(method,params)=>{
    if(method==="getProgramAccountsV2"){
      const cursor=params[1].paginationKey;
      return {context:{slot:100},value:cursor==="more"?{accounts:[],paginationKey:"last"}:
        cursor==="last"?{accounts:[{pubkey:b.candidate.pool,account:b.header}],paginationKey:null}:
        {accounts:[{pubkey:a.candidate.pool,account:a.header}],paginationKey:"more"}};
    }
    assert.equal(method,"getMultipleAccounts");
    const f=params[0][0]===a.candidate.pool?a:b;
    return {context:{slot:100},value:[f.pool,f.vault]};
  };
  const first=await inventoryStep(rpc,store,guard,{pages:1});
  assert.equal(first.cursor,"more");assert.equal(first.done,false);
  const next=await inventoryStep(rpc,store,guard,{pages:2});
  assert.equal(next.done,true);assert.equal(next.scanned,2);assert.equal(next.top[0].mint,b.candidate.mint);
});
test("USD listing and shadow risk do not enable trades or bypass caps",()=>{
  const args={usable:50n*SOL,depth:245000000n,solUsdCents:10000n,capital:10n*SOL};
  const blocked=shadowPolicy(args);
  assert.equal(blocked.listingFloor,true);assert.equal(blocked.executionAuthorized,false);
  assert.ok(blocked.rows.every(x=>!x.shadowEligible));
  const example=shadowPolicy({...args,authenticated:true,oracleHealthy:true,age:86400n,stressProfitBudget:10000000n});
  assert.ok(example.rows.find(x=>x.leverage===10).shadowEligible);
  assert.ok(!example.rows.find(x=>x.leverage===100).shadowEligible);
  assert.equal(shadowPolicy({...args,usable:49n*SOL}).listingFloor,false);
  assert.equal(shadowPolicy({...args,solUsdCents:null}).listingFloor,null);
  assert.equal(shadowPolicy({...args,capital:0n}).rows[0].maxMargin,"0");
  assert.equal(shadowPolicy({...args,longOi:args.depth/2n,stressProfitBudget:10000000n}).rows[0].maxMargin,"0");
  const high=shadowPolicy({...args,authenticated:true,oracleHealthy:true,age:2592000n,sourceCap:100,stressProfitBudget:10000000n});
  assert.ok(high.rows.find(x=>x.leverage===100).reasons.includes("source-or-market-cap"));
});

test("durable inventory retains more than 200 rows, prioritizes hints and survives restart",t=>{
  const folder=mkdtempSync(join(tmpdir(),"dardo-inventory-"));
  const path=join(folder,"catalog.sqlite");
  t.after(()=>rmSync(folder,{recursive:true,force:true}));
  let db=storeAt(path);
  const rows=Array.from({length:301},(_,n)=>({ok:true,mint:"mint-"+n,usable:String(BigInt(n+1)*SOL),slot:100}));
  db.commitInventoryPage("rev","progress",{cursor:"next"},rows,100);
  db.setInventoryPriority(["mint-3","mint-2"]);
  db.close();db=storeAt(path);
  try{
    assert.equal(db.inventoryCount("rev"),301);
    assert.equal(db.inventoryCount("rev",100n*SOL),202);
    assert.equal(db.inventoryRows("rev",100,200).length,100);
    assert.equal(db.inventoryRows("rev",1)[0].mint,"mint-300");
    assert.equal(db.get("progress").cursor,"next");
    assert.equal(db.inventoryPending("rev",1,1000)[0].mint,"mint-3");
    db.inventoryAttempt("rev","mint-3",2000);
    assert.equal(db.inventoryPending("rev",1,1000)[0].mint,"mint-2");
    db.commitInventoryPage("rev","progress",{cursor:"later"},[{ok:false,mint:"mint-300",reason:"empty",slot:101}],101);
    assert.equal(db.inventoryRows("rev",1)[0].mint,"mint-299");
    assert.equal(db.inventoryCount("rev",1n),300);
    assert.throws(()=>db.commitInventoryPage("rev","progress",{cursor:"bad"},[{ok:true,mint:"bad",usable:"-1",slot:102}],102),/invalid-inventory-amount/);
    assert.equal(db.get("progress").cursor,"later");
    assert.equal(db.inventoryCount("rev"),301);
  }finally{db.close();}
});

test("gross census authenticates SPL vault balances without interpreting unreviewed AMM tail",()=>{
  const a=fixture(81,100n*SOL,1000n*SOL,2n*SOL),b=fixture(82,200n*SOL);
  const tail=Buffer.concat([Buffer.from(a.pool.data[0],"base64"),Buffer.alloc(100,255)]);
  const row=grossPair(a.candidate,{...a.pool,data:[tail.toString("base64"),"base64"]},a.vault,100);
  assert.equal(row.grossQuote,String(100n*SOL));assert.equal(row.reviewedPrice,false);assert.equal(row.executionAuthorized,false);
  assert.equal(row.depth,undefined);assert.equal(row.usable,undefined);
  assert.throws(()=>grossPair(a.candidate,a.pool,b.vault,100),/invalid-vault/);
  assert.throws(()=>grossPair(a.candidate,a.pool,{...a.vault,lamports:1},100),/unbacked/);
});
test("gross census persists only pages bracketed by unchanged fingerprints",async()=>{
  const a=fixture(81,100n*SOL),map=new Map();
  const store={get:k=>map.get(k),commit:(rev,k,v)=>map.set(k,v)};
  let reads=0;
  const guard={check:async()=>({context:100,revisions:[{payloadSha:"a"},{payloadSha:++reads===2?"changed":"b"}]})};
  const rpc=async(method)=>method==="getProgramAccountsV2"?
    {context:{slot:100},value:{accounts:[{pubkey:a.candidate.pool,account:a.header}],paginationKey:null}}:
    {context:{slot:100},value:[a.pool,a.vault]};
  await assert.rejects(censusPage(rpc,guard,store),/revision-changed/);
  assert.equal(map.size,0);
  const stable={check:async()=>({context:100,revisions:[{payloadSha:"a"},{payloadSha:"b"}]})};
  const row=await censusPage(rpc,stable,store);assert.equal(row.done,true);assert.equal(row.measured,1);
  assert.equal(map.size,1);
});
