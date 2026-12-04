// Stonk venue routing evidence only; aggregator pool hints are not oracle proofs.
import {readFileSync,writeFileSync} from "node:fs";
import {join,dirname} from "node:path";
import {PublicKey} from "@solana/web3.js";
import {MARKET_SEEDS,screenCommercial} from "./commercial-rank.mjs";
import {configuredGovernor} from "./governor.mjs";
import {mainnetRead} from "./source.mjs";
import {assert} from "./wire.mjs";
let governor;
try{
 const path=process.argv[2],report=JSON.parse(readFileSync(path,"utf8"));
 assert(report.source==="DEX Screener public token-pair endpoint"&&Number.isSafeInteger(report.observedAt)&&Date.now()>=report.observedAt&&Date.now()-report.observedAt<=600000,"commercial-report-stale");
 const raw=JSON.parse(readFileSync(join(dirname(path),"pairs.json"),"utf8"));
 const rows=screenCommercial(MARKET_SEEDS,raw,report.observedAt).filter(r=>r.launchpad==="stonkFUN"&&r.commercialPass);
 const pools=rows.flatMap(row=>row.pools.filter(p=>p.commercialPass).slice(0,3).map(p=>({mint:row.mint,symbol:row.symbol,...p})));
 assert(pools.length<=12,"venue-pool-bound");
 const keys=[...new Set(pools.flatMap(p=>[p.pair,p.mint,p.quoteMint]))];
 for(const k of keys)assert(new PublicKey(k).toBase58()===k,"invalid-address");
 let result=[];
 if(keys.length){
   governor=configuredGovernor();assert(governor&&process.env.HELIUS_API_KEY,"developer-mainnet-unconfigured");
   const rpc=mainnetRead(process.env.HELIUS_API_KEY,governor);
   await rpc("getGenesisHash",[],1);
   const snap=await rpc("getMultipleAccounts",[keys,{commitment:"finalized",encoding:"base64"}],2);
   assert(Number.isSafeInteger(snap?.context?.slot)&&snap.value?.length===keys.length,"invalid-venue-snapshot");
   const accounts=new Map(keys.map((k,i)=>[k,snap.value[i]]));
   result=pools.map(p=>{
     const a=accounts.get(p.pair),base=accounts.get(p.mint),quote=accounts.get(p.quoteMint);
     return {...p,slot:snap.context.slot,ownerProgram:a?.owner??null,baseTokenProgram:base?.owner??null,quoteTokenProgram:quote?.owner??null,
       accountPresent:Boolean(a&&!a.executable&&a.data?.[1]==="base64"),status:"requires-venue-specific-layout-migration-vault-and-effective-depth-proof",executionAuthorized:false};
   });
   writeFileSync(join(dirname(path),"stonk-account-evidence.json"),JSON.stringify({slot:snap.context.slot,keys,accounts:snap.value},null,2));
 }
 console.log(JSON.stringify({kind:"STONK_VENUE_REVIEW_COMPLETE",rows:result,executionAuthorized:false}));
}catch(e){console.log(JSON.stringify({kind:"STONK_VENUE_REVIEW_BLOCKED",reason:/^[a-z0-9-]{1,100}$/.test(e?.message??"")?e.message:"venue-read-failed"}));process.exitCode=1;}
finally{governor?.close();}
