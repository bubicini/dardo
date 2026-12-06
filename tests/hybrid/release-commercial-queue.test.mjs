import assert from "node:assert/strict";
import {test} from "node:test";
import {buildReleaseCommercialQueue} from "../../services/market-data/release-commercial-queue.mjs";
const a="2j5SaS7xy776qCBpyPQbZjyQSAtKiFgrwjfErthnW2ZM",b="4CxjZyMNoF1p6eXHXHv1TWpS2X47CuUmLwtGe18spump",c="7SL2VnfYsChvog5oQY9Nmtqu1wceaMiQzWoqoLQpump",p="Fe7bpDYCs74GqiCUF14HwgUMToPKV1d9mDYVX5BTohFr",q="So11111111111111111111111111111111111111112";
const item=(mint,cap,liq,vol)=>({mint,symbol:mint.slice(0,3),launchpad:"pump.fun",best:{pair:p,quoteMint:q,marketCapUsd:cap,poolLiquidityUsd:liq,volume24hUsd:vol}});
const commercial=rows=>({observedAt:1000,rows,executionAuthorized:false}),reserve={executionAuthorized:false,rows:[{mint:a,pool:p,mode:"boosted-observation",strictSourceCompatible:false,executionAuthorized:false}]};
test("cap leads liquidity and volume; blocked source retains commercial priority",()=>{
 const rows=buildReleaseCommercialQueue(commercial([item(b,100,999999,999999),item(a,200,10000,1),item(c,null,999999,999999)]),reserve,{now:100000});
 assert.deepEqual(rows.map(x=>x.mint),[a,b,c]);assert.equal(rows[0].sourceTask,"implement-reviewed-virtual-reserve-source");assert.equal(rows[0].commercialMetricsStale,true);assert.ok(rows.every(x=>!x.executionAuthorized));
});
test("liquidity then volume breaks ties; missing values never invented",()=>{
 const rows=buildReleaseCommercialQueue(commercial([item(a,100,10000,1),item(b,100,20000,1),item(c,100,20000,2)]),reserve,{now:1000});
 assert.deepEqual(rows.map(x=>x.mint),[c,b,a]);
});
test("reject duplicate mint and mismatched source pool does not confer compatibility",()=>{
 assert.throws(()=>buildReleaseCommercialQueue(commercial([item(a,1,1,1),item(a,2,2,2)]),reserve,{now:1000}),/commercial-queue-market-identity/);
 const rows=buildReleaseCommercialQueue(commercial([item(a,1,1,1)]),{...reserve,rows:[{...reserve.rows[0],pool:q}]},{now:1000});
 assert.equal(rows[0].sourceTask,"verify-canonical-pump-source");assert.equal(rows[0].sourceEvidence,null);
});
