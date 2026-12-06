import {test} from "node:test";
import assert from "node:assert/strict";
import {documentedPumpReserves as calc} from "../../services/live/pump-documented-reserves.mjs";
const S=1000000000n;
const input={base:1000n*S,quote:100n*S,virtualQuote:0n,protocolFees:0n,creatorFees:0n,decimals:9};
test("plain signed reserves, fee retention and sweep preserve mark and depth",()=>{
 const a=calc(input),b=calc({...input,quote:100n*S+30000000n,virtualQuote:-30000000n,protocolFees:20000000n,creatorFees:10000000n});
 assert.deepEqual(b,{...a,accrued:30000000n});assert.equal(a.boostQuote,0n);
});
test("boosted retained and swept balances are identical economically",()=>{
 const a=calc({...input,virtualQuote:20n*S}),b=calc({...input,quote:101n*S,virtualQuote:19n*S,creatorFees:S});
 assert.equal(a.mark,b.mark);assert.equal(a.physicalQuote,b.physicalQuote);assert.equal(a.candidateDepth,b.candidateDepth);assert.equal(b.effectiveQuote,120n*S);assert.equal(b.boostQuote,20n*S);
 assert.equal(b.executionAuthorized,false);assert.equal(b.candidateDepth,490000000n);
});
test("invalid backing, overflow, negative boost and non-integer input rejected",()=>{
 for(const patch of [{quote:S,creatorFees:S},{virtualQuote:-(101n*S)},{virtualQuote:1n<<64n},{virtualQuote:-S},{protocolFees:1.5},{base:0n},{decimals:10}])assert.throws(()=>calc({...input,...patch}));
});
