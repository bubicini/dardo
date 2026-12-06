// R3E: targeted reserve evidence. Mainnet reads only; no signer or execution.
import {readFileSync,lstatSync,mkdirSync,mkdtempSync,writeFileSync,appendFileSync} from "node:fs";
import {join} from "node:path";
import {PublicKey} from "@solana/web3.js";
import {configuredGovernor} from "./governor.mjs";
import {mainnetRead,compatibility} from "./source.mjs";
import {releaseInventoryRevision} from "./inventory.mjs";
import {canonicalPool,decodeExecutionSnapshot,decodeObservationSnapshot,TOKEN,TOKEN_2022,WSOL} from "../live/pumpswap.mjs";
import {readSolUsd} from "./native-usd.mjs";
import {assert,migrationProof,decodeSwaps,TROLL,TROLL_MIGRATION} from "./wire.mjs";
import {assessReserveSeries} from "./release-reserve-coherence.mjs";
const seeds=[
 {symbol:"TROLL",mint:TROLL,signature:TROLL_MIGRATION,slot:334769623},
 {symbol:"CLAUDIA",mint:"2j5SaS7xy776qCBpyPQbZjyQSAtKiFgrwjfErthnW2ZM",signature:"2gzXesHDnraUbvf84sYD5AcZSq8kN7oF4d3E2rStEBsSNRLmNzudszaswx7giun7qHxrLWMJG1tn88X5BnR7Jk8X",slot:454078888},
 {symbol:"mihao",mint:"4CxjZyMNoF1p6eXHXHv1TWpS2X47CuUmLwtGe18spump",signature:"C1A9TU1DwLJdRfpYhcuc9R8PuCD6LbNfJeV2pdK75hWjQz4LiM7tYtG9yqP4Cy5akpVSWik6yQR9UwpMqpd3rmw",slot:461329322},
 {symbol:"NIO",mint:"7SL2VnfYsChvog5oQY9Nmtqu1wceaMiQzWoqoLQpump",signature:"21TaVwa3XV4WkTKZ11vDorvzhDrHS5Mfy9MHh75deJ4AYCeyebFfHc5eE8BT5ZHoxSkwJyb8jLqouxVdTvS3xgXi",slot:459688197}
];
const emit=(kind,data)=>console.log(JSON.stringify({kind,...data},(_,v)=>typeof v==="bigint"?String(v):v));
const reason=e=>/^[a-z0-9-]{1,100}$/.test(e?.message??"")?e.message:"reserve-review-failed";
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const started=Date.now(),maxCalls=300,maxCredits=300;
const samples=72,intervalMs=6500;
let calls=0,credits=0,governor,dir;
const markets=[],blocked=[];
try{
 assert(process.argv.length===3&&process.argv[2]==="--sample","explicit-reserve-sampling-required");
 assert(process.env.HELIUS_API_KEY&&process.env.DARDO_HELIUS_BUDGET_DB&&lstatSync(process.env.DARDO_HELIUS_BUDGET_DB).isFile(),"shared-budget-required");
 governor=configuredGovernor();assert(governor?.status().open,"credit_budget");
 const rpc=mainnetRead(process.env.HELIUS_API_KEY,{take(method,params){
  if(!["getGenesisHash","getMultipleAccounts","getAccountInfo","getTransaction","getBlockTime","getSignaturesForAddress"].includes(method))return "credit_budget";
  if(calls>=maxCalls||credits>=maxCredits||Date.now()-started>590000)return "credit_budget";
  const denied=governor.take(method,params,3);if(!denied){calls++;credits++;}return denied;
 }});
 await rpc("getGenesisHash");
 const guard=compatibility(rpc,JSON.parse(readFileSync(new URL("./census-observed-pins.json",import.meta.url),"utf8")));
 const before=await guard.check(),revision=releaseInventoryRevision(before);
 mkdirSync(".dardo-data",{recursive:true});dir=mkdtempSync(".dardo-data/release-reserve-evidence-");
 for(const seed of seeds){
  try{
   const tx=await rpc("getTransaction",[seed.signature,{commitment:"finalized",encoding:"json",maxSupportedTransactionVersion:1}],3);
   assert(tx?.slot===seed.slot&&tx.meta?.err===null,"migration-receipt-identity");
   const proof=migrationProof(tx,seed.signature).find(x=>x.mint===seed.mint);
   assert(proof,"migration-proof-unavailable");
   const classic=canonicalPool(new PublicKey(seed.mint)),extended=canonicalPool(new PublicKey(seed.mint),TOKEN_2022);
   assert(proof.pool===String(classic.pool),"migration-pool");
   writeFileSync(join(dir,seed.symbol+".migration.json"),JSON.stringify(tx),{mode:0o600,flag:"wx"});
   markets.push({...seed,proof,classic,extended,rows:[],activity:null});
  }catch(e){blocked.push({symbol:seed.symbol,mint:seed.mint,reason:reason(e)});}
 }
 assert(markets.length>0,"no-verified-migrations");
 const keys=[...new Set(markets.flatMap(({classic:c,extended:e})=>[c.pool,c.base,WSOL,c.baseVault,c.quoteVault,c.global,e.baseVault].map(String)))];
 assert(keys.length<=100,"snapshot-account-bound");
 let floor=before.context;
 for(let i=0;i<samples;i++){
  const tick=Date.now();let batch=null,clock=null,error=null;
  if(i%12===0){const check=await guard.check();assert(releaseInventoryRevision(check)===revision,"release-inventory-revision-changed");floor=Math.max(floor,check.context);}
  try{
   const response=await rpc("getMultipleAccounts",[keys,{commitment:"finalized",encoding:"base64",minContextSlot:floor}],3);
   assert(Number.isSafeInteger(response?.context?.slot)&&response.context.slot>=floor&&response.value?.length===keys.length,"invalid-reserve-batch");
   floor=response.context.slot;
   clock=await rpc("getBlockTime",[floor],3);
   assert(Number.isSafeInteger(clock)&&clock>0,"invalid-reserve-time");
   batch=new Map(keys.map((k,j)=>{const a=response.value[j];return [k,a&&a.data?.[1]==="base64"?{...a,owner:new PublicKey(a.owner),data:Buffer.from(a.data[0],"base64")}:null];}));
  }catch(e){error=reason(e);if(error==="credit_budget")throw e;}
  const observedTime=Math.floor(Date.now()/1000),cycle=[];
  for(const m of markets){
   let row;
   try{
    assert(batch,error??"reserve-batch-unavailable");
    const get=k=>batch.get(String(k)),mint=get(m.classic.base);
    assert(mint?.owner.equals(TOKEN)||mint?.owner.equals(TOKEN_2022),"mint-program");
    const expected=mint.owner.equals(TOKEN_2022)?m.extended:m.classic;
    const values=[expected.pool,expected.base,WSOL,expected.baseVault,expected.quoteVault,expected.global].map(get);
    const o=decodeObservationSnapshot(expected,values);
    let strict=false,strictReason=null;try{decodeExecutionSnapshot(expected,values);strict=true;}catch(e){strictReason=reason(e);}
    assert(clock>=m.proof.time&&observedTime>=clock&&observedTime-clock<=15,"reserve-clock-stale");
    row={valid:true,time:clock,observedTime,slot:floor,mark:String(o.mark),depth:String(o.depth),quote:String(o.sol),base:String(o.base),mode:o.poolMode,strict,strictReason,decimals:o.decimals,tokenProgram:String(expected.baseProgram)};
   }catch(e){row={valid:false,reason:reason(e),slot:floor,time:clock,observedTime};}
   m.rows.push(row);cycle.push({mint:m.mint,...row});
  }
  appendFileSync(join(dir,"samples.jsonl"),JSON.stringify({i,cycle})+"\n",{mode:0o600});
  if((i+1)%12===0||i+1===samples)emit("DARDO_RESERVE_SAMPLE_PROGRESS",{samples:i+1,total:samples,valid:markets.map(m=>({symbol:m.symbol,n:m.rows.filter(x=>x.valid).length})),executionAuthorized:false});
  if(i+1<samples)await sleep(Math.max(0,intervalMs-(Date.now()-tick)));
 }
 const after=await guard.check();assert(releaseInventoryRevision(after)===revision,"release-inventory-revision-changed");
 const fx=await readSolUsd(rpc);
 for(const m of markets){
  const last=m.rows.at(-1);if(!last?.valid)continue;
  try{
   const page=await rpc("getSignaturesForAddress",[m.proof.pool,{commitment:"finalized",limit:12,minContextSlot:after.context}],3);
   assert(Array.isArray(page)&&page.length<=12,"activity-page-invalid");
   let swaps=0,quote=0n,checked=0,excluded=0;const since=Math.floor(Date.now()/1000)-3600;
   const seen=new Set();
   for(const x of page){
    if(x.err||!Number.isSafeInteger(x.blockTime)||x.blockTime<since||x.slot<after.revisions[1].slot||seen.has(x.signature))continue;
    seen.add(x.signature);checked++;
    try{
     const tx=await rpc("getTransaction",[x.signature,{commitment:"finalized",encoding:"json",maxSupportedTransactionVersion:1}],3);
     assert(tx?.slot===x.slot&&tx.blockTime===x.blockTime&&tx.meta?.err===null,"activity-receipt-mismatch");
     const events=decodeSwaps(tx,x.signature,{mint:m.mint,pool:m.proof.pool,decimals:last.decimals,tokenProgram:last.tokenProgram},0,after.revisions[1],{virtualObservation:true,historicalObservation:true});
     assert(events.every(e=>e.historicalObservation&&e.observationOnly&&["spl-cpi","spl-cpi-burn"].includes(e.amountProof)),"activity-proof-missing");
     swaps+=events.length;quote+=events.reduce((n,e)=>n+BigInt(e.quote),0n);
    }catch(e){excluded++;if(reason(e)==="credit_budget")break;}
   }
   m.activity={checked,excluded,swaps,quoteLamports:String(quote),complete:false};
  }catch(e){m.activity={reason:reason(e),complete:false};}
 }
 const final=await guard.check();assert(releaseInventoryRevision(final)===revision,"release-inventory-revision-changed");
 const rows=markets.map(m=>{
  const last=m.rows.at(-1),observed=m.rows.filter(x=>x.valid),model=assessReserveSeries(m.rows);
  // Strict observations alone can support a candidate execution-source review;
  // boosted observations are deliberately excluded from this count.
  const strictModel=assessReserveSeries(m.rows.map(x=>x.strict?x:null));
  const current=last?.valid&&Math.floor(Date.now()/1000)-last.time<=125;
  return {symbol:m.symbol,mint:m.mint,pool:m.proof.pool,migration:m.proof.signature,ageDays:last?.valid?Math.floor((last.time-m.proof.time)/86400):null,
   mode:last?.mode??null,strictSourceCompatible:last?.strict===true,strictReason:last?.strictReason??last?.reason??null,
   estimatedGrossSpotLiquidityUsdAtLastSample:last?.valid?2*Number(BigInt(last.quote))/1e9*fx.usd:null,
   lastSampleFresh:!!current,depthLamports:last?.depth??null,activity:m.activity,validSamples:observed.length,model,strictModel,
   sourceIntegrityProven:false,economicPolicyApproved:false,executionAuthorized:false};
 });
 const report={revision,samples,intervalMs,rows,blocked,scope:"short-finalized-reserve-sample-not-signed-oracle-or-official-trending",actualTradingEligibility:"not-evaluated",executionAuthorized:false};
 writeFileSync(join(dir,"summary.json"),JSON.stringify(report,null,2),{mode:0o600,flag:"wx"});
 emit("DARDO_RELEASE_RESERVE_EVIDENCE", {...report,directory:dir});
}catch(e){emit("DARDO_RELEASE_RESERVE_EVIDENCE_BLOCKED",{reason:reason(e),rpcCode:e?.rpcCode,blocked,directory:dir,executionAuthorized:false});process.exitCode=1;}
finally{emit("DARDO_RELEASE_RESERVE_USAGE",{calls,creditsEstimated:credits,maxCalls,maxCredits,remainingEstimated:governor?.status().remaining,chainWrites:0});governor?.close();}
