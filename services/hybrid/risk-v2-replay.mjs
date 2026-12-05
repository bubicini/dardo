// Local read-only replay of indexed SOL prices. No credentials or RPC.
import {DatabaseSync} from "node:sqlite";
import {observedMoves} from "./risk-v2-observed-moves.mjs";
const mint="5UUH9RTDiSpq6HKS6bp4NdU9PNJpXRXuiw6ShBTBhgH2";
const path=process.argv[2]??".dardo-data/gate6g-partial-477469907.sqlite";
let db;
try{
 db=new DatabaseSync(path,{readOnly:true});db.exec("PRAGMA busy_timeout=2000; BEGIN");
 const rows=db.prepare("SELECT time,price FROM (SELECT time,price,slot,ordinal,outer_ix,inner_ix FROM swaps WHERE mint=? ORDER BY time DESC,slot DESC,ordinal DESC,outer_ix DESC,inner_ix DESC LIMIT 50000) ORDER BY time,slot,ordinal,outer_ix,inner_ix").all(mint);
 const exclusions=db.prepare("SELECT reason,count(*) AS n FROM receipt_audit WHERE mint=? AND state='excluded' GROUP BY reason").all(mint);
 if(rows.length<2)throw Error("insufficient-indexed-trades");
 const report={kind:"DARDO_RISK_V2_OBSERVED_REPLAY",mint,trades:rows.length,from:rows[0].time,to:rows.at(-1).time,exclusions,
 windows:[observedMoves(rows,30),observedMoves(rows,300)],sourceIntegrityProven:false,executionAuthorized:false,rpcRequests:0,
 note:"Observed intrawindow trade ranges, not the oracle volatility metric, independent-source evidence, or complete history"};
 console.log(JSON.stringify(report));db.exec("COMMIT");
}catch(e){console.log(JSON.stringify({kind:"DARDO_RISK_V2_REPLAY_BLOCKED",reason:e.message==="insufficient-indexed-trades"?e.message:"local-read-failed",executionAuthorized:false,rpcRequests:0}));process.exitCode=1;}
finally{db?.close();}
