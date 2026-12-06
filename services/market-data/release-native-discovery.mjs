// Bounded native Mainnet read-only discovery in a separate release cache.
import {readFileSync,lstatSync,mkdirSync} from "node:fs";
import {resolve,dirname} from "node:path";
import {PublicKey} from "@solana/web3.js";
import {configuredGovernor} from "./governor.mjs";
import {mainnetRead,compatibility,sourceEngine} from "./source.mjs";
import {storeAt} from "./store.mjs";
import {inventoryStep,releaseInventoryRevision} from "./inventory.mjs";
import {readSolUsd} from "./native-usd.mjs";
import {canonicalPool,observe,TOKEN,TOKEN_2022} from "../live/pumpswap.mjs";
import {assert} from "./wire.mjs";
const emit=(kind,data)=>console.log(JSON.stringify({kind,...data},(_,v)=>typeof v==="bigint"?String(v):v));
const reason=e=>/^[a-z0-9-]{1,100}$/.test(e?.message??"")?e.message:"release-discovery-failed";
const start=Date.now(),maxCalls=350,maxCredits=1800,maxReview=16;
let governor,store,calls=0,credits=0,inventory=null,recent=null;
const outcomes=[];
try{
 assert(process.argv.length===3&&process.argv[2]==="--discover","explicit-discovery-required");
 const path=resolve(".dardo-data/release-native-477469907.sqlite");
 assert(process.env.HELIUS_API_KEY&&process.env.DARDO_HELIUS_BUDGET_DB&&lstatSync(process.env.DARDO_HELIUS_BUDGET_DB).isFile(),"shared-budget-required");
 governor=configuredGovernor();assert(governor?.status().open,"credit_budget");
 mkdirSync(dirname(path),{recursive:true});store=storeAt(path);
 const rpc=mainnetRead(process.env.HELIUS_API_KEY,{take(method,params){
  const cost=method==="getTransactionsForAddress"?Math.max(100,10*Math.ceil((params?.[1]?.limit??100)/100)):1;
  if(calls>=maxCalls||credits+cost>maxCredits||Date.now()-start>150000)return "credit_budget";
  const denied=governor.take(method,params,3);if(!denied){calls++;credits+=cost;}return denied;
 }});
 await rpc("getGenesisHash");
 const guard=compatibility(rpc,JSON.parse(readFileSync(new URL("./census-observed-pins.json",import.meta.url),"utf8")));
 const before=await guard.check(),revision=releaseInventoryRevision(before);
 const source=sourceEngine(rpc,store,guard,()=>{},{oldestLookup:true,partialCandidate:true});
 const fx=await readSolUsd(rpc);store.recordCurrentFx(fx);
 recent=await source.discover();
 inventory=await inventoryStep(rpc,store,guard,{pages:2,limit:500,retain:256,releaseDiscovery:true});
 const minQuote=10000/(2*fx.usd);
 const ranked=store.inventoryRows(revision,256).filter(x=>x.ok&&Number(BigInt(x.usable))/1e9>=minQuote);
 const pending=store.inventoryPending(revision,32).filter(x=>x.ok&&Number(BigInt(x.usable))/1e9>=minQuote);
 const chosen=[...new Set([...recent.markets,...pending.map(x=>x.mint),...ranked.map(x=>x.mint)])].slice(0,maxReview);
 const reader={snapshot:async(keys,minSlot)=>{
  const floor=Math.max(before.context,minSlot??0);
  const x=await rpc("getMultipleAccounts",[keys.map(String),{commitment:"finalized",encoding:"base64",minContextSlot:floor}],3);
  assert(x.context.slot>=floor&&x.value.length===keys.length,"invalid-snapshot-context");
  return {context:x.context,value:x.value.map(a=>a&&a.data?.[1]==="base64"?{...a,owner:new PublicKey(a.owner),data:Buffer.from(a.data[0],"base64")}:null)};
 },blockTime:slot=>rpc("getBlockTime",[slot],3)};
 for(const mint of chosen){
  if(calls>maxCalls-25||credits>maxCredits-150||Date.now()-start>120000)break;
  let item=null;
  try{
   item=await source.resolve(mint,{referenceSeed:false});
   if(!item){outcomes.push({mint,stage:"migration-unresolved",executionAuthorized:false});store.inventoryAttempt(revision,mint,Date.now()+600000);continue;}
   const proof=store.proof(mint);assert(proof&&proof.pool===item.pool&&proof.mint===mint,"migration-proof-unavailable");
   const tokenProgram=new PublicKey(item.tokenProgram);assert(tokenProgram.equals(TOKEN)||tokenProgram.equals(TOKEN_2022),"mint-program");
   const expected=canonicalPool(new PublicKey(mint),tokenProgram);assert(String(expected.pool)===proof.pool,"migration-pool");
   store.register({...item,nativeReview:null});
   await observe(reader,expected,proof.slot,{standardOnly:true});
   let activity;
   try{activity=await source.sync(mint);}catch(e){activity={error:reason(e),caughtUp:false};}
   const mark=await observe(reader,expected,proof.slot,{standardOnly:true});
   const latest=store.market(mint)??item;
   const observedAt=Date.now();
   store.register({...latest,poolMode:"standard-observation",nativeReview:{revision,slot:Number(mark.sourceSlot),observedAt},reference:{price:String(mark.mark),depth:String(mark.depth),base:String(mark.base),quote:String(mark.sol),slot:Number(mark.sourceSlot),observedAt}});
   const age=Number(mark.timestamp)-proof.time,usd=2*Number(mark.sol)/1e9*fx.usd;
   outcomes.push({mint,pool:proof.pool,symbol:latest.symbol,stage:"source-observed",ageSeconds:age,ageTier100xPass:age>=2592000,spotLiquidityUsdEstimate:usd,conservativeDepthLamports:String(mark.depth),sourceSlot:String(mark.sourceSlot),activity,executionAuthorized:false});
  }catch(e){outcomes.push({mint,stage:"review-blocked",reason:reason(e),executionAuthorized:false});}
 }
 const after=await guard.check();assert(releaseInventoryRevision(after)===revision,"release-inventory-revision-changed");
 store.recordCurrentFx(await readSolUsd(rpc));
 emit("DARDO_RELEASE_NATIVE_DISCOVERY",{scope:"bounded-native-inventory-and-recent-migrations-not-official-trending",cache:path,pages:inventory.pages,scanned:inventory.scanned,inventoryDone:inventory.done,liquidityRankedHints:ranked.length,recentMigrations:recent.proofs.length,reviewed:outcomes.length,outcomes,notReviewed:chosen.length-outcomes.length,actualTradingEligibility:"not-evaluated",executionAuthorized:false});
}catch(e){emit("DARDO_RELEASE_NATIVE_DISCOVERY_BLOCKED",{reason:reason(e),rpcCode:e?.rpcCode,scanned:inventory?.scanned??null,recentMigrations:recent?.proofs?.length??null,outcomes,executionAuthorized:false});process.exitCode=1;}
finally{emit("DARDO_RELEASE_DISCOVERY_USAGE",{calls,creditsEstimated:credits,maxCalls,maxCredits,remainingEstimated:governor?.status().remaining,chainWrites:0});store?.close();governor?.close();}
