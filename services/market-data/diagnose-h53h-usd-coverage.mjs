// Local read-only diagnostic. No RPC, no schema changes, no credentials.
import {DatabaseSync} from "node:sqlite";
import {existsSync} from "node:fs";
import {supplyAt,usdTrade} from "./historical-usd.mjs";
const mint="5UUH9RTDiSpq6HKS6bp4NdU9PNJpXRXuiw6ShBTBhgH2";
const path=".dardo-data/gate6g-partial-477469907.sqlite";
let db;
try{
 if(!existsSync(path))throw Error("database-unavailable");
 db=new DatabaseSync(path,{readOnly:true});db.exec("PRAGMA busy_timeout=2000; BEGIN");
 const get=key=>JSON.parse(db.prepare("SELECT json FROM checkpoints WHERE key=?").get(key)?.json??"null");
 const market=JSON.parse(db.prepare("SELECT data FROM markets WHERE mint=?").get(mint)?.data??"null");
 const a=get("historical-supply-v1:"+mint),f=get("historical-fx-v1");
 const changes=a?db.prepare("SELECT slot,delta,1 AS changed FROM historical_supply_changes WHERE mint=? AND slot<=? ORDER BY slot DESC").all(mint,a.slot):[];
 const fxAt=db.prepare("SELECT slot,time,published AS publishTime,usd FROM historical_fx WHERE slot<? AND time<=? AND time>=? AND published<=? ORDER BY slot DESC,published DESC LIMIT 1");
 const same=db.prepare("SELECT 1 AS present FROM historical_fx WHERE slot=? AND signature NOT LIKE 'account:%' LIMIT 1");
 const gap=db.prepare("SELECT 1 AS gap FROM historical_fx_gaps WHERE slot>=? AND slot<=? LIMIT 1");
 const buckets=db.prepare("SELECT time,trades FROM candles WHERE mint=? AND interval=? ORDER BY time DESC LIMIT 420");
 const swaps=db.prepare("SELECT slot,time,price FROM swaps WHERE mint=? AND time>=? AND time<? ORDER BY slot,ordinal,outer_ix,inner_ix LIMIT 50001");
 const exclusions=db.prepare("SELECT reason,count(*) AS n FROM receipt_audit WHERE mint=? AND state='excluded' GROUP BY reason ORDER BY n DESC").all(mint);
 const examples=db.prepare("SELECT signature,slot,reason FROM receipt_audit WHERE mint=? AND state='excluded' ORDER BY slot DESC LIMIT 5").all(mint);
 const repair=get("h53h-amount-replay-status");
 const audit=db.prepare("SELECT state,COUNT(*) AS n FROM receipt_audit WHERE mint=? GROUP BY state").all(mint);
 const remaining=db.prepare("SELECT signature FROM receipt_audit WHERE mint=? AND state='excluded' AND reason='swap-cpi-amount-mismatch'").all(mint);
 const unattempted=remaining.filter(x=>!get("h53h-amount-v2:"+x.signature)).length;
 const intervals={};
 for(const sec of [60,300,900,3600,14400,86400]){
  const rows=buckets.all(mint,sec),reasons={};let matched=0,remaining=50000;
  for(const c of rows){
   let reason=null;
   if(c.trades>remaining){reasons.workLimit=(reasons.workLimit??0)+1;continue;}remaining-=c.trades;
   const events=swaps.all(mint,c.time,c.time+sec);
   if(events.length!==c.trades)reason="trade-count";
   else for(const e of events){
    if(!a||!f){reason="missing-anchor";break;}
    const supply=supplyAt(a,e.slot,changes);
    if(supply===null){reason="supply-coverage";break;}
    if(!Number.isSafeInteger(f.oldestSlot)||e.slot<=f.oldestSlot||e.slot>f.throughSlot){reason="fx-coverage";break;}
    const fx=fxAt.get(e.slot,e.time,e.time-120,e.time);
    if(!fx||fx.slot<=f.oldestSlot){reason="fx-sample";break;}
    if(same.get(e.slot)||gap.get(fx.slot,e.slot)){reason="fx-order-or-gap";break;}
    if(usdTrade(e,fx,supply,market.decimals)===null){reason="conversion";break;}
   }
   if(reason)reasons[reason]=(reasons[reason]??0)+1;else if(events.length)matched++;
  }
  intervals[sec]={total:rows.length,matched,reasons};
 }
 console.log(JSON.stringify({kind:"H53H_USD_COVERAGE_DIAGNOSTIC",supply:a?{anchorSlot:a.slot,coveredFromSlot:a.coveredFromSlot,covered:a.covered,pages:a.pages}:null,fx:f?{oldestSlot:f.oldestSlot,oldestTime:f.oldestTime,throughSlot:f.throughSlot,pages:f.pages,headPending:!!f.headFlight}:null,intervals,exclusions,examples,audit,repair,unattempted,executionAuthorized:false,rpcRequests:0}));
 db.exec("COMMIT");
}catch(error){console.log(JSON.stringify({kind:"H53H_USD_COVERAGE_DIAGNOSTIC_BLOCKED",reason:error.message==="database-unavailable"?"database-unavailable":"local-read-failed",rpcRequests:0,executionAuthorized:false}));process.exitCode=1;}
finally{db?.close();}
