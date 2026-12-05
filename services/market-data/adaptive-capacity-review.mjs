// Offline scenario report from owner-provided, previously saved review.
// Never use these historical observations to register or activate a market.
import {readFileSync} from "node:fs";
import {compileAdaptivePolicy,capacityAtMinimum,SOL} from "./adaptive-capacity.mjs";
const report=JSON.parse(readFileSync(process.argv[2]??".dardo-data/priority-virtual-XlRliE/summary.json","utf8"));
if(report.executionAuthorized!==false||report.revisions?.[1]?.payloadSha!=="f805e0e4f4af4113e4b131b845de63d4c3562c0c7dc26a7d92b1717253e2f47e"||!Array.isArray(report.rows)||report.rows.length!==3)throw Error("unexpected-observation-report");
const capital=200000000n;
const emit=(x)=>console.log(JSON.stringify(x,(_,v)=>typeof v==="bigint"?String(v):v));
const targets=new Map([["CLAUDIA","2j5SaS7xy776qCBpyPQbZjyQSAtKiFgrwjfErthnW2ZM"],["mihao","4CxjZyMNoF1p6eXHXHv1TWpS2X47CuUmLwtGe18spump"],["NIO","7SL2VnfYsChvog5oQY9Nmtqu1wceaMiQzWoqoLQpump"]]);
for(const row of report.rows){
 if(targets.get(row.symbol)!==row.mint||row.executionAuthorized!==false||!/^\d{1,20}$/.test(row.depth)||!Number.isSafeInteger(row.age))throw Error("unexpected-market-evidence");
 const state={depth:BigInt(row.depth),age:BigInt(row.age),capital,sourceCap:10};
 const proposal=compileAdaptivePolicy(state);
 const scenario=(volatility)=>capacityAtMinimum({...state,...proposal,volatility,active:true,oracleHealthy:true});
 emit({kind:"ADAPTIVE_POLICY_PROPOSAL",symbol:row.symbol,mint:row.mint,sourceSlot:row.sourceSlot,observedDepth:state.depth,assumedLpCapital:capital,...proposal,scenarioAt1PercentVolatility:scenario(100n),scenarioAt4PercentVolatility:scenario(400n),assumptions:"historical observation; hypothetical healthy authenticated source; flat book; no live approval"});
}
for(const depth of [800000000n,400000000n,100000000n]){
 const state={depth,capital,age:21600n,sourceCap:10};
 const proposal=compileAdaptivePolicy(state);
 emit({kind:"SMALL_MARKET_SCENARIO",illustrativeDepth:depth,assumedLpCapital:capital,...proposal,capacity:capacityAtMinimum({...state,...proposal,volatility:100n,active:true,oracleHealthy:true}),marketCapNotUsed:true});
}
emit({kind:"ADAPTIVE_CAPACITY_REVIEW_COMPLETE",executionAuthorized:false,chainWrites:0});
