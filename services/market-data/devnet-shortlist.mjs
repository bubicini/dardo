// Reuse the measured census, not another full-chain scan. Read only.
// Current upstream fingerprints are diagnostic pins, NOT live approvals.
import {DatabaseSync} from "node:sqlite";
import {readFileSync} from "node:fs";
import {PublicKey} from "@solana/web3.js";
import {AMM,WSOL,TOKEN,TOKEN_2022,canonicalPool,decodeSnapshot,decodeExecutionSnapshot} from "../live/pumpswap.mjs";
import {compatibility,mainnetRead,sourceEngine} from "./source.mjs";
import {configuredGovernor} from "./governor.mjs";
import {storeAt} from "./store.mjs";
import {assert,asAddress,TROLL,decodeSwaps} from "./wire.mjs";
const emit=(kind,x)=>console.log(JSON.stringify({kind,...x},(_,v)=>typeof v==="bigint"?String(v):v));
const safe=e=>/^[a-z0-9-]{1,100}$/.test(e?.message??"")?e.message:"candidate-validation-failed";
const final={commitment:"finalized",encoding:"base64"};
const account=a=>a&&a.data?.[1]==="base64"?{...a,owner:new PublicKey(a.owner),data:Buffer.from(a.data[0],"base64")}:null;
const hints=[TROLL,"2j5SaS7xy776qCBpyPQbZjyQSAtKiFgrwjfErthnW2ZM",
"7SL2VnfYsChvog5oQY9Nmtqu1wceaMiQzWoqoLQpump","CM65K38bqGePYkNQBjGRRDYMhyxgh9xTQg2HPQTFpump",
"4nudep46jxo3zfFX17dtVGDSrw2PGGHuVioxXLbypump","52a6B3qpwGN9daQBTu8kvbXQVgThuiGMJE1mmCEgpump",
"38M2z4UCfZEkUHFzD48vhKQhFhNyRGto8pZbLjNipump","9TKbd3VFaMSXsEAicD9JVQWpWwAoLi4fSgWmZL2cpump"];
let governor,db,store,calls=0,credits=0;
try{
  assert(process.env.HELIUS_API_KEY&&process.env.DARDO_HELIUS_BUDGET_DB,"developer-mainnet-unconfigured");
  governor=configuredGovernor();assert(governor,"developer-mainnet-unconfigured");
  const rpc=mainnetRead(process.env.HELIUS_API_KEY,{take(method,params,priority){
    const cost=method==="getTransactionsForAddress"?100:1;
    if(calls>=300||credits+cost>1200)return "credit_budget";
    const denial=governor.take(method,params,priority);if(!denial){calls++;credits+=cost;}return denial;
  }});
  await rpc("getGenesisHash",[],1);
  const pins=JSON.parse(readFileSync(new URL("./census-observed-pins.json",import.meta.url),"utf8"));
  const guard=compatibility(rpc,pins),checked=await guard.check();
  const rev=checked.revisions.map(x=>x.payloadSha).join(":");
  db=new DatabaseSync(".dardo-data/gross-census-477469907.sqlite",{readOnly:true});
  const ranked=db.prepare("SELECT mint FROM gross WHERE revision=? ORDER BY amount DESC,mint LIMIT 120").all(rev);
  const mints=[...new Set([...hints,...ranked.map(x=>x.mint)])];
  assert(mints.every(asAddress)&&ranked.length>0,"census-revision-unavailable");
  const read=async(keys,minContextSlot)=>{
    const r=await rpc("getMultipleAccounts",[keys.map(String),{...final,minContextSlot}],2);
    assert(r.context.slot>=minContextSlot&&r.value.length===keys.length,"invalid-snapshot-context");
    return {...r,value:r.value.map(account)};
  };
  const screened=[],rejected={};
  const reject=(mint,reason)=>{rejected[reason]=(rejected[reason]??0)+1;if(hints.includes(mint))emit("PRIORITY_EXCLUDED",{mint,reason});};
  for(let i=0;i<mints.length;i+=12){
    const group=mints.slice(i,i+12),mintRows=await read(group,checked.context);
    const expected=[];
    for(let j=0;j<group.length;j++){
      const owner=mintRows.value[j]?.owner;
      if(!owner||![TOKEN,TOKEN_2022].some(p=>p.equals(owner))){reject(group[j],"unsupported-mint-program");continue;}
      expected.push(canonicalPool(new PublicKey(group[j]),owner));
    }
    if(!expected.length)continue;
    const batch=await read(expected.flatMap(p=>[p.pool,p.base,WSOL,p.baseVault,p.quoteVault,p.global]),mintRows.context.slot);
    for(let j=0;j<expected.length;j++){
      const p=expected[j],mint=String(p.base),values=batch.value.slice(j*6,j*6+6);
      try{
        // Same execution decoder as current relay. No boosted-observation
        // substitution. TROLL alone retains its existing legacy route.
        const snap=(mint===TROLL?decodeSnapshot:decodeExecutionSnapshot)(p,values);
        screened.push({mint,pool:String(p.pool),tokenProgram:String(p.baseProgram),decimals:snap.decimals,
          mark:String(snap.mark),depth:String(snap.depth),slot:batch.context.slot,priority:hints.includes(mint)});
      }catch(e){reject(mint,safe(e));}
    }
  }
  screened.sort((a,b)=>Number(b.priority)-Number(a.priority)||(BigInt(a.depth)>BigInt(b.depth)?-1:BigInt(a.depth)<BigInt(b.depth)?1:a.mint.localeCompare(b.mint)));
  emit("EXECUTION_SCREEN",{examined:mints.length,strictCompatible:screened.length,rejected,top:screened.slice(0,24),
    pricingApproved:false,executionAuthorized:false});
  // Resolve only a small shortlist to bound archival cost. The adaptive
  // contract uses explicit per-market depth budgets, not old 10/50 SOL floors.
  store=storeAt(":memory:");
  const engine=sourceEngine(rpc,store,guard,()=>{},{oldestLookup:true});
  const candidates=[];
  for(const row of screened.slice(0,4)){
    try{
      await engine.resolve(row.mint,{referenceSeed:row.mint===TROLL});
      const proof=store.proof(row.mint);
      assert(proof&&proof.pool===row.pool,"migration-proof-unavailable");
      const time=await rpc("getBlockTime",[row.slot],2);
      assert(Number.isSafeInteger(time)&&time>=proof.time+3600,"source-age");
      const signatures=await rpc("getSignaturesForAddress",[row.pool,{commitment:"finalized",limit:8}],2);
      let verified=0,failures=0;
      for(const item of signatures){
        if(item.err||item.slot<checked.revisions[1].slot)continue;
        try{
          const tx=await rpc("getTransaction",[item.signature,{commitment:"finalized",encoding:"json",maxSupportedTransactionVersion:1}],2);
          if(!tx||tx.slot!==item.slot||tx.meta?.err!==null)continue;
          const events=decodeSwaps(tx,item.signature,row,0,checked.revisions[1]);
          if(events.length){verified+=events.length;emit("NATIVE_RECEIPT",{mint:row.mint,signature:item.signature,slot:item.slot,events});}
        }catch(e){failures++;emit("RECEIPT_UNSUPPORTED",{mint:row.mint,signature:item.signature,reason:safe(e)});}
        if(verified>=2)break;
      }
      const result={...row,migration:proof.signature,createdAt:proof.time,age:time-proof.time,verifiedSwapEvents:verified,
        receiptFailures:failures,maxSourceCap:time-proof.time>=21600?10:5,requiresFreshWarmup:true,pricingApproved:false,executionAuthorized:false};
      candidates.push(result);emit("DEVNET_REVIEW_CANDIDATE",result);
    }catch(e){emit("CANDIDATE_BLOCKED",{mint:row.mint,reason:safe(e),rpcCode:e.rpcCode??null});if(safe(e)==="credit_budget")break;}
  }
  await guard.check();
  emit("DEVNET_SHORTLIST",{candidates,completeInventory:false,pricingApproved:false,executionAuthorized:false});
}catch(e){emit("SCREEN_BLOCKED",{reason:safe(e),rpcCode:e.rpcCode??null});process.exitCode=1;}
finally{emit("USAGE_ESTIMATE",{calls,credits,remaining:governor?.status().remaining});store?.close();db?.close();governor?.close();}
