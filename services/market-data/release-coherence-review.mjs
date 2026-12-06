// Read-only replay on the existing local cache. No private keys or RPC.
import {DatabaseSync} from "node:sqlite";
import {lstatSync} from "node:fs";
import {replayTradeCoherence} from "./release-coherence.mjs";
let db;
try{
 const path=process.argv[2];if(process.argv.length!==3||!lstatSync(path).isFile())throw Error("existing-db-required");
 db=new DatabaseSync(path,{readOnly:true});db.exec("PRAGMA busy_timeout=2000; BEGIN");
 const markets=db.prepare("SELECT mint,symbol FROM markets ORDER BY mint LIMIT 257").all();
 if(markets.length>256)throw Error("replay-market-bound");
 const trades=db.prepare("SELECT time,price FROM (SELECT time,price,slot,ordinal,outer_ix,inner_ix FROM swaps WHERE mint=? ORDER BY time DESC,slot DESC,ordinal DESC,outer_ix DESC,inner_ix DESC LIMIT 50000) ORDER BY time,slot,ordinal,outer_ix,inner_ix");
 const audit=db.prepare("SELECT state,count(*) AS n FROM receipt_audit WHERE mint=? GROUP BY state");
 const rows=markets.map(m=>({...m,...replayTradeCoherence(trades.all(m.mint)),audit:audit.all(m.mint)}));
 db.exec("COMMIT");console.log(JSON.stringify({kind:"DARDO_RELEASE_COHERENCE_PROXY",markets:rows,actualOracleAvailabilityProven:false,rpcRequests:0,executionAuthorized:false}));
}catch(e){console.log(JSON.stringify({kind:"DARDO_RELEASE_COHERENCE_BLOCKED",reason:["existing-db-required","replay-market-bound","replay-invalid-trade"].includes(e.message)?e.message:"local-read-failed",rpcRequests:0,executionAuthorized:false}));process.exitCode=1;}
finally{db?.close();}
