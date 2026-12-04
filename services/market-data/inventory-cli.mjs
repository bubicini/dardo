// Read-only owner preflight. Uses existing Helius secret and shared budget.
// Inventory and migration evidence are stored outside the live market DB.
import { readFileSync,realpathSync } from "node:fs";
import { resolve,dirname,basename } from "node:path";
import { configuredGovernor } from "./governor.mjs";
import { compatibility,mainnetRead,sourceEngine } from "./source.mjs";
import { storeAt } from "./store.mjs";
import { inventoryStep,fromMint,readPairs,reviewPool,compareLiquidity } from "./inventory.mjs";
import { shadowPolicy } from "./shadow-admission.mjs";
import { assert,asAddress } from "./wire.mjs";
const env=process.env;
const emit=(kind,fields)=>console.log(JSON.stringify({kind,...fields}));
const safe=e=>/^[a-z0-9-]{1,100}$/.test(e?.message??"")?e.message:"inventory-review-failed";
// Actual public Pump.fun Trending sample observed 2026-12-04.
// Hints only, not a production whitelist and not a price feed.
const sample=[
 "4nudep46jxo3zfFX17dtVGDSrw2PGGHuVioxXLbypump",
 "CM65K38bqGePYkNQBjGRRDYMhyxgh9xTQg2HPQTFpump",
 "7SL2VnfYsChvog5oQY9Nmtqu1wceaMiQzWoqoLQpump",
 "BJL6UgRceGFc5JVtX7EPrVQdCbertqNtyVdAFWyHETCH",
 "9TKbd3VFaMSXsEAicD9JVQWpWwAoLi4fSgWmZL2cpump",
 "2j5SaS7xy776qCBpyPQbZjyQSAtKiFgrwjfErthnW2ZM",
 "52a6B3qpwGN9daQBTu8kvbXQVgThuiGMJE1mmCEgpump",
 "38M2z4UCfZEkUHFzD48vhKQhFhNyRGto8pZbLjNipump",
 "8TiMkgvsrat9tM2esko8zVTt99LZLpefUM4SnZaziXaQ",
 "9ebU8NAv26Sj5XpfVQc81pgfH33LizusJRYb81WYKXCh",
 "4CxjZyMNoF1p6eXHXHv1TWpS2X47CuUmLwtGe18spump"
];
let governor,store,calls=0,credits=0;
try{
  assert(env.HELIUS_API_KEY&&env.DARDO_HELIUS_BUDGET_DB,"developer-mainnet-unconfigured");
  // This checked-in snapshot is ONLY for read-only diagnosis; it is never a live pin file.
  const pins=JSON.parse(readFileSync(new URL("./inventory-reviewed-shadow-pins.json",import.meta.url),"utf8"));
  governor=configuredGovernor();
  const start=governor.status();
  assert(start.active&&start.open,"credit_budget");
  const rpc=mainnetRead(env.HELIUS_API_KEY,{take(method,params,priority){
    const cost=method==="getTransactionsForAddress"?100:1;
    if(calls>=800||credits+cost>5000)return "credit_budget";
    const denied=governor.take(method,params,priority);
    if(!denied){calls++;credits+=cost;}return denied;
  }});
  await rpc("getGenesisHash",[],1);
  const guard=compatibility(rpc,pins);
  let checked;
  try { checked=await guard.check(); }
  catch(error) {
    if(!["unapproved-program-revision","source-elf-mismatch"].includes(error.message))throw error;
    const observed=await compatibility(rpc).fingerprint();
    emit("REVISION_MISMATCH",{reason:error.message,observed,expected:Object.values(pins),
      executionAuthorized:false,inventoryStarted:false});
    throw error;
  }
  emit("REVIEWED_REVISION",{context:checked.context,revisions:checked.revisions});
  const path=env.DARDO_INVENTORY_DB??".dardo-data/inventory-v2.sqlite";
  const canonicalPath=x=>{const absolute=resolve(x);try{return realpathSync(absolute);}catch{return resolve(realpathSync(dirname(absolute)),basename(absolute));}};
  const target=canonicalPath(path);
  assert(target!==canonicalPath(env.DARDO_MARKET_DB??".dardo-data/markets.sqlite")&&
    target!==canonicalPath(env.DARDO_HELIUS_BUDGET_DB),"inventory-db-must-be-separate");
  store=storeAt(path);
  const extraHints=env.DARDO_TRENDING_FILE?readFileSync(env.DARDO_TRENDING_FILE,"utf8"):"";
  assert(extraHints.length<=100000,"invalid-trending-file");
  const hints=[...new Set([...(env.DARDO_TRENDING_MINTS??"").split(/[\s,]+/).filter(Boolean),
    ...extraHints.split(/[\s,]+/).filter(Boolean),...sample])];
  assert(hints.length<=1000&&hints.every(asAddress),"invalid-trending-mints");
  const usd=env.DARDO_SHADOW_SOL_USD_CENTS===undefined?null:BigInt(env.DARDO_SHADOW_SOL_USD_CENTS);
  assert(usd===null||(usd>0n&&usd<=100000000n),"invalid-usd-reference");
  // Read priority hints first even if full inventory scanning is partial.
  const priority=await readPairs(rpc,hints.map(fromMint),checked.context);
  for(const p of priority)emit("TRENDING_HINT",p);
  store.setInventoryPriority(hints);
  store.commitInventoryPage(checked.revisions.map(x=>x.payloadSha).join(":"),"inventory:preflight-hints",{count:hints.length},priority,checked.context);
  const state=await inventoryStep(rpc,store,guard,{pages:Number(env.DARDO_INVENTORY_PAGES??10),limit:500});
  emit("INVENTORY_PROGRESS",{pages:state.pages,scanned:state.scanned,canonical:state.canonical,measured:state.measured,
    done:state.done,rejected:state.rejected,lastSlot:state.lastSlot,persisted:store.inventoryCount(state.revision),
    aboveMatchedUsdFloor:usd!==null&&usd>0n?store.inventoryCount(state.revision,(1000000n*1000000000n+2n*usd-1n)/(2n*usd)):null});
  // Re-read the retained top pool balances to avoid ranking stale high scores.
  const fresh=await guard.check();
  const inventory=store.inventoryRows(state.revision,200);
  const refreshed=await readPairs(rpc,inventory.filter(x=>x.ok).map(x=>fromMint(x.mint)),fresh.context);
  const ranked=refreshed.filter(x=>x.ok).sort(compareLiquidity);
  const engine=sourceEngine(rpc,store,guard,()=>{},{oldestLookup:true});
  const selected=new Map([...priority.filter(x=>x.ok).slice(0,32),...ranked.slice(0,48)].map(x=>[x.mint,x]));
  let compatible=0,depthCandidates=0,proofs=0,reviewed=0,proofAttempts=0;
  for(const x of selected.values()){
    try{
      const p=await reviewPool(rpc,x,await guard.check());
      let migration=null,proofReason=null;
      if(p.observationCompatible){
        migration=store.proof(p.mint);
        if(!migration&&proofAttempts>=16)proofReason="native-migration-proof-queued";
        else try{if(!migration)proofAttempts++;const item=await engine.resolve(p.mint,{referenceSeed:false});migration=store.proof(p.mint);
          if(!migration)proofReason="native-migration-proof-pending";
          else if(!item)proofReason="native-market-registration-pending";
        }catch(e){proofReason=safe(e);}
      }
      const shadow=shadowPolicy({usable:BigInt(p.usable),depth:BigInt(p.depth),solUsdCents:usd,capital:0n});
      reviewed++;
      if(p.strictCompatible)compatible++;
      if(p.currentDepthCap>0&&migration)depthCandidates++;
      if(migration)proofs++;
      emit("CANDIDATE",{...p,trendingHint:hints.includes(p.mint),symbol:store.market(p.mint)?.symbol??null,
        migration,proofReason,ageSeconds:migration?Math.max(0,Math.floor(Date.now()/1000)-migration.time):null,
        estimatedMatchedLiquidityUsdCents:shadow.liquidityCents,listingFloor:shadow.listingFloor,
        usdReference:"operator-shadow-only",shadowTiers:shadow.rows,executionAuthorized:false});
    }catch(e){emit("CANDIDATE_FAILED",{mint:x.mint,pool:x.pool,reason:safe(e)});if(safe(e)==="credit_budget")break;}
  }
  emit("RANKING",{completeInventory:state.done,scope:"canonical-wsol-pools-only",
    selected: selected.size,reviewed,strictCompatible:compatible,currentDepthAndProofCandidates:depthCandidates,nativeProofs:proofs,
    top:ranked.slice(0,100),persisted:store.inventoryCount(state.revision),executionAuthorized:false});
}catch(e){emit("BLOCKED",{reason:safe(e),rpcCode:e?.rpcCode});process.exitCode=1;}
finally{emit("USAGE_ESTIMATE",{calls,credits,remaining:governor?.status().remaining});store?.close();governor?.close();}
