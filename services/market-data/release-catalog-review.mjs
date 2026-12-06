// Read-only coherent SQLite snapshot of the existing active catalog.
import {DatabaseSync} from "node:sqlite";
import {lstatSync} from "node:fs";
import {screenReleaseMarket,rankReleaseMarkets} from "./release-market-screen.mjs";
const path=process.argv[2],strictNative=process.argv[3]==="--strict-native";let db;
try{
 if((process.argv.length!==3&&!(process.argv.length===4&&strictNative))||!lstatSync(path).isFile())throw Error("existing-db-required");
 db=new DatabaseSync(path,{readOnly:true});db.exec("PRAGMA busy_timeout=2000; BEGIN");
 const now=Date.now(),end=Math.floor(now/60000)*60,start=end-3600;
 const get=k=>JSON.parse(db.prepare("SELECT json FROM checkpoints WHERE key=?").get(k)?.json??"null");
 const fx=get("sol-usd"),rows=db.prepare("SELECT m.mint,m.data,p.data AS proof FROM markets m LEFT JOIN migration_catalog p ON p.mint=m.mint ORDER BY m.mint LIMIT 4097").all();
 if(rows.length>4096)throw Error("catalog-bound-exceeded");
 const volume=db.prepare("SELECT quote,trades FROM candles WHERE mint=? AND interval=60 AND time>=? AND time<? ORDER BY time");
 const results=rows.map(row=>{
  const market=JSON.parse(row.data),proof=JSON.parse(row.proof??"null"),c=get("coverage:"+row.mint);
  const recent=volume.all(row.mint,start,end);
  const activity={indexedVolume1hLamports:String(recent.reduce((a,x)=>a+BigInt(x.quote),0n)),indexedTrades1h:recent.reduce((a,x)=>a+x.trades,0),
   complete:!!c&&!c.gap&&!c.partialCandidate&&c.since<=start&&c.through>=end&&Number.isSafeInteger(c.verifiedAt)&&now-c.verifiedAt<=45000&&c.verifiedAt<=now};
  const screened=screenReleaseMarket({market,proof,fx,activity,now});
  const strict=market.nativeReview;
  if(strictNative&&(!strict||strict.revision!=="ab497fa0c0194a80337ac4fe532753e5a363ff451d5278077782e07f9cb25bfe:f805e0e4f4af4113e4b131b845de63d4c3562c0c7dc26a7d92b1717253e2f47e"||strict.slot!==market.reference?.slot||strict.observedAt!==market.reference?.observedAt)){
   screened.commercialScreenPass=false;screened.reasons.push("strict-standard-review-unavailable");screened.estimatedSpotLiquidityUsd=null;
  }
  return {...screened,ageDays:Number.isSafeInteger(proof?.time)?Math.floor((now/1000-proof.time)/86400):null,ageTier100xPass:Number.isSafeInteger(proof?.time)&&now/1000-proof.time>=2592000};
 });
 db.exec("COMMIT");
 const ranked=rankReleaseMarkets(results),eligible=ranked.filter(x=>x.commercialScreenPass),reasons={};
 for(const row of ranked)for(const reason of row.reasons)reasons[reason]=(reasons[reason]??0)+1;
 console.log(JSON.stringify({kind:"DARDO_RELEASE_CATALOG_SCREEN",at:now,scope:"existing-local-native-catalog-not-official-trending",total:ranked.length,commercialScreenPass:eligible.length,completeActivity:ranked.filter(x=>x.activityComplete).length,excluded:reasons,top:ranked.slice(0,256),actualTradingEligibility:"not-evaluated",rpcRequests:0,executionAuthorized:false}));
}catch(error){console.log(JSON.stringify({kind:"DARDO_RELEASE_CATALOG_SCREEN_BLOCKED",reason:["existing-db-required","catalog-bound-exceeded"].includes(error.message)?error.message:"local-read-unavailable",rpcRequests:0,executionAuthorized:false}));process.exitCode=1;}
finally{db?.close();}
