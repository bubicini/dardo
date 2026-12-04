// Read-only candidate selection. Historical Pump.fun hints are seeds, NOT a
// live official Trending feed. Recent finalized swap samples rank the subset.
import {readFileSync,mkdirSync,mkdtempSync,writeFileSync} from "node:fs";
import {join} from "node:path";
import {PublicKey} from "@solana/web3.js";
import {configuredGovernor} from "./governor.mjs";
import {compatibility,mainnetRead,sourceEngine} from "./source.mjs";
import {storeAt} from "./store.mjs";
import {assert,asAddress,TROLL,decodeSwaps} from "./wire.mjs";
import {canonicalPool,observe,TOKEN,TOKEN_2022} from "../live/pumpswap.mjs";
import {activitySample,rankActivity} from "./activity-rank.mjs";

const hints=[
 "DLGRpmkMGr7J4KD1xR5x2XjaGeQH64PLFQkyxNNSpump",
 "F5tfztTnE4sYsMhZT5KrFpWvHmYSfJZoRjCuxKPbpump",
 "8oosbx7jJrZxm5m4ThKhBpvwwG4QpoAe6i4GiG19pump",
 "4nudep46jxo3zfFX17dtVGDSrw2PGGHuVioxXLbypump",
 "CM65K38bqGePYkNQBjGRRDYMhyxgh9xTQg2HPQTFpump",
 "7SL2VnfYsChvog5oQY9Nmtqu1wceaMiQzWoqoLQpump",
 "BJL6UgRceGFc5JVtX7EPrVQdCbertqNtyVdAFWyHETCH",
 "9TKbd3VFaMSXsEAicD9JVQWpWwAoLi4fSgWmZL2cpump",
 "2j5SaS7xy776qCBpyPQbZjyQSAtKiFgrwjfErthnW2ZM",
 "52a6B3qpwGN9daQBTu8kvbXQVgThuiGMJE1mmCEgpump",
 "38M2z4UCfZEkUHFzD48vhKQhFhNyRGto8pZbLjNipump"
];
const emit=(kind,data)=>console.log(JSON.stringify({kind,...data},(_,v)=>typeof v==="bigint"?String(v):v));
const safe=e=>/^[a-z0-9-]{1,100}$/.test(e?.message??"")?e.message:"shortlist-review-failed";
let store,governor,calls=0,credits=0;
try{
  const mints=[...new Set([TROLL,...(process.env.DARDO_TRENDING_MINTS??"").split(/[\s,]+/).filter(Boolean),...hints])];
  assert(mints.length<=24&&mints.every(asAddress),"invalid-trending-mints");
  governor=configuredGovernor();
  assert(governor&&process.env.HELIUS_API_KEY,"developer-mainnet-unconfigured");
  const rpc=mainnetRead(process.env.HELIUS_API_KEY,{take(method,params,priority){
    const cost=method==="getTransactionsForAddress"?100:1;
    if(calls>=300||credits+cost>1800)return "credit_budget";
    const denied=governor.take(method,params,priority);if(!denied){calls++;credits+=cost;}return denied;
  }});
  await rpc("getGenesisHash",[],1);
  const guard=compatibility(rpc,JSON.parse(readFileSync(new URL("./census-observed-pins.json",import.meta.url),"utf8")));
  const before=await guard.check();
  const through=await rpc("getBlockTime",[before.context],2);
  assert(Number.isSafeInteger(through)&&through>3600&&Math.abs(Math.floor(Date.now()/1000)-through)<120,"stale-mainnet-clock");
  const from=through-3600;
  mkdirSync(".dardo-data",{recursive:true});
  const dir=mkdtempSync(".dardo-data/product-shortlist-");
  // Isolated, revision-scoped discovery cache. Do not reset unresolved migration cursors on every review.
  const revisionKey=before.revisions.map(r=>r.payloadSha).join("-");
  assert(/^[a-f0-9]{64}-[a-f0-9]{64}$/.test(revisionKey),"invalid-cache-revision");
  store=storeAt(join(".dardo-data","product-shortlist-"+revisionKey+".sqlite"));
  const engine=sourceEngine(rpc,store,guard,()=>{},{oldestLookup:true});
  const rows=[],blocked=[];
  for(const mint of mints){
    // Reserve enough budget for the final compatibility check.
    if(calls>=275||credits>=1600){blocked.push({mint,reason:"sample-budget"});continue;}
    try{
      const item=await engine.resolve(mint);
      const proof=store.proof(mint);assert(item&&proof,"migration-proof-unavailable");
      const owner=new PublicKey(item.tokenProgram);
      assert(owner.equals(TOKEN)||owner.equals(TOKEN_2022),"mint-program");
      const expected=canonicalPool(new PublicKey(mint),owner);
      assert(String(expected.pool)===proof.pool,"migration-pool");
      const reader={snapshot:async(keys,minSlot)=>{
        const floor=Math.max(before.context,minSlot??0,proof.slot);
        const r=await rpc("getMultipleAccounts",[keys.map(String),{commitment:"finalized",encoding:"base64",minContextSlot:floor}],2);
        assert(r.context.slot>=floor&&r.value.length===keys.length,"invalid-snapshot-context");
        return {context:r.context,value:r.value.map(a=>a&&a.data?.[1]==="base64"?{...a,owner:new PublicKey(a.owner),data:Buffer.from(a.data[0],"base64")}:null)};
      },blockTime:slot=>rpc("getBlockTime",[slot],2)};
      const observation=await observe(reader,expected,before.context,{standardOnly:true});
      const signatures=await rpc("getSignaturesForAddress",[proof.pool,{commitment:"finalized",limit:20,minContextSlot:before.context}],2);
      assert(Array.isArray(signatures)&&signatures.length<=20,"invalid-activity-page");
      const events=[];let checked=0,excluded=0;const exclusions={};
      for(const s of signatures){
        if(s.err||s.slot>before.context||s.slot<before.revisions[1].slot||!Number.isSafeInteger(s.blockTime)||s.blockTime<from||s.blockTime>through)continue;
        assert(/^[1-9A-HJ-NP-Za-km-z]{64,88}$/.test(s.signature),"invalid-receipt-signature");
        checked++;
        const tx=await rpc("getTransaction",[s.signature,{commitment:"finalized",encoding:"json",maxSupportedTransactionVersion:1}],2);
        if(!tx||tx.slot!==s.slot||tx.meta?.err!==null){excluded++;exclusions["missing-or-invalid-receipt"]=(exclusions["missing-or-invalid-receipt"]??0)+1;continue;}
        writeFileSync(join(dir,s.signature+".json"),JSON.stringify(tx));
        try{events.push(...decodeSwaps(tx,s.signature,item,0,before.revisions[1]));}
        catch(e){excluded++;const reason=safe(e);exclusions[reason]=(exclusions[reason]??0)+1;}
      }
      const age=observation.timestamp-BigInt(proof.time);
      const row={...activitySample(mint,events,{from,through,checked,excluded}),symbol:item.symbol,name:item.name,pool:proof.pool,
        migration:proof.signature,createdAt:proof.time,depth:String(observation.depth),mark:String(observation.mark),sourceSlot:String(observation.sourceSlot),
        age:String(age),proposedCap:age>=21600n&&observation.depth>=1000000000n?10:age>=3600n&&observation.depth>=1000000000n?5:0,
        hintSource:"previous-observation-or-operator",sourceCompatible:true,exclusions};
      rows.push(row);emit("ACTIVITY_CANDIDATE",row);
    }catch(e){const row={mint,reason:safe(e)};blocked.push(row);emit("ACTIVITY_BLOCKED",row);}
  }
  const end=await guard.check();
  assert(JSON.stringify(before.revisions)===JSON.stringify(end.revisions),"source-revision-changed");
  const ranked=rankActivity(rows);
  const result={from,through,revisions:end.revisions,ranked,blocked,requested:mints.length,
    scope:"bounded-finalized-receipt-sample-not-complete-volume-or-official-trending",executionAuthorized:false};
  writeFileSync(join(dir,"shortlist.json"),JSON.stringify(result,null,2));
  emit("PRODUCT_SHORTLIST_COMPLETE",{...result,directory:dir});
}catch(e){emit("PRODUCT_SHORTLIST_BLOCKED",{reason:safe(e),rpcCode:e?.rpcCode});process.exitCode=1;}
finally{emit("USAGE_ESTIMATE",{calls,credits,remaining:governor?.status().remaining});store?.close();governor?.close();}
