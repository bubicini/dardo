// Candidate-only trade history replay using current exact pinned AMM revision.
// Writes an isolated local evidence directory, never signs or publishes an oracle.
import {readFileSync,mkdtempSync,writeFileSync} from "node:fs";
import {join} from "node:path";
import {PublicKey} from "@solana/web3.js";
import {canonicalPool,decodeObservationSnapshot,WSOL,TOKEN,TOKEN_2022} from "../live/pumpswap.mjs";
import {compatibility,mainnetRead} from "./source.mjs";
import {configuredGovernor} from "./governor.mjs";
import {assert,decodeSwaps,migrationProof} from "./wire.mjs";
import {compileAdaptivePolicy,capacityAtMinimum} from "./adaptive-capacity.mjs";
const seeds=[["CLAUDIA","2j5SaS7xy776qCBpyPQbZjyQSAtKiFgrwjfErthnW2ZM","2gzXesHDnraUbvf84sYD5AcZSq8kN7oF4d3E2rStEBsSNRLmNzudszaswx7giun7qHxrLWMJG1tn88X5BnR7Jk8X"],["mihao","4CxjZyMNoF1p6eXHXHv1TWpS2X47CuUmLwtGe18spump","C1A9TU1DwLJdRfpYhcuc9R8PuCD6LbNfJeV2pdK75hWjQz4LiM7tYtG9yqP4Cy5akpVSWik6yQR9UwpMqpd3rmw"],["NIO","7SL2VnfYsChvog5oQY9Nmtqu1wceaMiQzWoqoLQpump","21TaVwa3XV4WkTKZ11vDorvzhDrHS5Mfy9MHh75deJ4AYCeyebFfHc5eE8BT5ZHoxSkwJyb8jLqouxVdTvS3xgXi"]];
const emit=(kind,x={})=>console.log(JSON.stringify({kind,...x},(_,v)=>typeof v==="bigint"?String(v):v));
const safe=e=>/^[a-z0-9-]{1,100}$/.test(e?.message??"")?e.message:"candidate-review-failed";
let gov,calls=0;
try{
 gov=configuredGovernor();assert(gov&&process.env.HELIUS_API_KEY,"developer-mainnet-unconfigured");
 const rpc=mainnetRead(process.env.HELIUS_API_KEY,{take(method,params,priority){if(calls>=110)return "credit_budget";const denied=gov.take(method,params,priority);if(!denied)calls++;return denied;}});
 await rpc("getGenesisHash",[],1);
 const guard=compatibility(rpc,JSON.parse(readFileSync(new URL("./census-observed-pins.json",import.meta.url),"utf8")));
 const start=await guard.check(),revision=start.revisions[1];
 assert(revision.slot===477469907&&revision.payloadSha==="f805e0e4f4af4113e4b131b845de63d4c3562c0c7dc26a7d92b1717253e2f47e","candidate-revision-required");
 const dir=mkdtempSync(".dardo-data/priority-virtual-"),rows=[];
 const read=v=>v&&v.data?.[1]==="base64"?{...v,owner:new PublicKey(v.owner),data:Buffer.from(v.data[0],"base64")}:null;
 for(const [symbol,mint,sig] of seeds){
  try{
   const proof=migrationProof(JSON.parse(readFileSync(join(".dardo-data/pump-migration-review-3s8lZf",sig+".json"),"utf8")),sig).find(p=>p.mint===mint);
   assert(proof,"migration-proof-unavailable");
   const base=new PublicKey(mint),m=await rpc("getAccountInfo",[mint,{commitment:"finalized",encoding:"base64",minContextSlot:start.context}],2);
   const token=new PublicKey(m.value.owner);assert(token.equals(TOKEN)||token.equals(TOKEN_2022),"mint-program");
   const p=canonicalPool(base,token);assert(String(p.pool)===proof.pool,"migration-pool");
   const keys=[p.pool,p.base,WSOL,p.baseVault,p.quoteVault,p.global];
   const snap=await rpc("getMultipleAccounts",[keys.map(String),{commitment:"finalized",encoding:"base64",minContextSlot:Math.max(start.context,m.context.slot)}],2);
   assert(snap.context.slot>=start.context&&snap.value.length===6,"invalid-pool-snapshot");
   const obs=decodeObservationSnapshot(p,snap.value.map(read));
   const now=await rpc("getBlockTime",[snap.context.slot],2);
   assert(Number.isSafeInteger(now)&&Math.abs(Date.now()/1000-now)<120,"stale-mainnet-clock");
   const market={mint,pool:proof.pool,tokenProgram:String(token),decimals:obs.decimals,symbol,name:symbol,createdAt:proof.time,poolMode:obs.poolMode};
   const page=await rpc("getSignaturesForAddress",[proof.pool,{commitment:"finalized",limit:24,minContextSlot:snap.context.slot}],2);
   assert(Array.isArray(page)&&page.length<=24,"invalid-activity-page");
   let checked=0;const exclusions={},events=[];
   for(const row of page){
    if(row.err||row.slot<revision.slot||row.slot>snap.context.slot||!Number.isSafeInteger(row.blockTime)||row.blockTime<now-3600||row.blockTime>now)continue;
    assert(/^[1-9A-HJ-NP-Za-km-z]{64,88}$/.test(row.signature),"invalid-receipt-signature");
    checked++;
    try{
     const tx=await rpc("getTransaction",[row.signature,{commitment:"finalized",encoding:"json",maxSupportedTransactionVersion:1}],2);
     assert(tx?.slot===row.slot&&tx.meta?.err===null,"invalid-swap-receipt");
     writeFileSync(join(dir,row.signature+".json"),JSON.stringify(tx));
     const trades=decodeSwaps(tx,row.signature,market,0,revision,{virtualObservation:true});
     events.push(...trades);
    }catch(e){const why=safe(e);exclusions[why]=(exclusions[why]??0)+1;}
   }
   const actual=events.filter(e=>e.observationOnly&&e.amountProof==="spl-cpi");
   const riskInput={depth:obs.depth,age:BigInt(now-proof.time),capital:200000000n,sourceCap:10};
   const proposal=compileAdaptivePolicy(riskInput);
   const capacity=capacityAtMinimum({...riskInput,...proposal,volatility:100n,active:true,oracleHealthy:true});
   const row={symbol,mint,pool:proof.pool,sourceSlot:snap.context.slot,depth:String(obs.depth),mark:String(obs.mark),age:now-proof.time,checked,events:events.length,positiveVirtualEvents:actual.length,buys:actual.filter(e=>e.side==="buy").length,sells:actual.filter(e=>e.side==="sell").length,exclusions,adaptiveScenario:{assumedLpCapital:"200000000",assumedVolatilityBps:"100",capacity,depthFloor:String(proposal.depthFloor),reason:proposal.reason},executionAuthorized:false};
   rows.push(row);
   emit("PRIORITY_VIRTUAL_CANDIDATE",row);
   writeFileSync(join(dir,mint+"-events.json"),JSON.stringify({market,events,row}));
  }catch(e){emit("PRIORITY_VIRTUAL_BLOCKED",{symbol,mint,reason:safe(e)});}
 }
 const end=await guard.check();assert(JSON.stringify(start.revisions)===JSON.stringify(end.revisions),"source-revision-changed");
 // Never mix candidate history with the trading worker or claim full coverage.
 writeFileSync(join(dir,"summary.json"),JSON.stringify({rows,revisions:end.revisions,executionAuthorized:false},null,2));
 emit("PRIORITY_VIRTUAL_REVIEW_COMPLETE",{directory:dir,markets:rows.length,executionAuthorized:false});
}catch(e){emit("PRIORITY_VIRTUAL_REVIEW_FAILED",{reason:safe(e)});process.exitCode=1;}
finally{gov?.close();}
