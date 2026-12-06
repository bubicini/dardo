import assert from "node:assert/strict";
import {test} from "node:test";
import {pumpReserveEnvelope,dlmmDepthEnvelope} from "../../services/live/release-source-math.mjs";
test("virtual reserves change candidate price, not physical backing",()=>{
 const a=pumpReserveEnvelope({base:1000000000n,quote:100000000000n,virtualQuote:2000000000n,accrued:50000000n,decimals:6});
 assert.equal(a.physicalQuote,99950000000n);assert.equal(a.curveQuoteLower,101950000000n);assert.equal(a.curveQuoteUpper,102000000000n);
 assert.equal(a.candidateDepth,489755000n);assert.equal(a.accountingUncertaintyBps,5n);assert.equal(a.executionAuthorized,false);
});
test("standard mark interval collapses, negative or unbacked reserve is rejected",()=>{
 const a={base:1000000000n,quote:100000000000n,virtualQuote:0n,accrued:0n,decimals:6};
 const x=pumpReserveEnvelope(a);assert.equal(x.markLower,x.markUpper);
 for(const y of [{...a,virtualQuote:-1n},{...a,accrued:a.quote},{...a,virtualQuote:(1n<<64n)-1n},{...a,base:0n}])assert.throws(()=>pumpReserveEnvelope(y),/candidate-pump/);
});
test("DLMM uses weaker side and physical cap, not gross TVL",()=>{
 const x=dlmmDepthEnvelope({buyQuote:41n,sellQuote:59n,physicalQuote:4770n,coveredBins:10});
 assert.equal(x.candidateDepth,41n);assert.equal(x.executionAuthorized,false);
 assert.equal(dlmmDepthEnvelope({buyQuote:41n,sellQuote:59n,physicalQuote:30n,coveredBins:10}).candidateDepth,30n);
 assert.throws(()=>dlmmDepthEnvelope({buyQuote:0n,sellQuote:59n,physicalQuote:4770n,coveredBins:10}),/one-sided/);
});
