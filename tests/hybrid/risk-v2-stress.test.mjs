import {test} from "node:test";
import assert from "node:assert/strict";
import {stressSensitivity} from "../../services/hybrid/risk-v2-stress.mjs";
const S=1000000000n;
const limits={maxPositionNotional:2n*S,maxGrossOi:4n*S,maxPositionReserve:S/50n,maxTotalReserved:S/5n,maxSkew:2n*S,utilizationBps:4000n};
const input={capital:S,reserved:0n,protectedFloor:S/10n,bucketReserved:0n,longOi:0n,shortOi:0n,limits};
test("stress scenarios preserve separate free capital, gross exposure and reserve ceilings",()=>{
 const r=stressSensitivity(input);
 assert.equal(r.freeCapital,900000000n);assert.equal(r.reserveRoom,200000000n);
 const a=r.scenarios.find(x=>x.assumedMarkErrorBps===25n&&x.assumedFreeCapitalLossBps===100n);
 assert.equal(a.roundTripErrorBps,51n);assert.equal(a.grossOiCeiling,1764705882n);
 assert.equal(a.pairNotionalPerLegCeiling,882352941n);assert.equal(a.minMargin100xVaultNotionalFits,true);assert.equal(a.minMargin100xPairNotionalFits,false);
 assert.ok(r.scenarios.every(x=>x.maxAdditionalGrossError<=x.assumedLossBudget));
 assert.equal(r.tiers.at(-1).approxKoMoveBps,79n);
 assert.equal(r.tiers.at(-1).errorHeadroom.find(x=>x.assumedMarkErrorBps===50n).belowKoDistance,false);
 assert.equal(r.policyRecommended,false);assert.equal(r.executionAuthorized,false);
});
test("existing exposure consumes stress and reserve room; inconsistent state rejects",()=>{
 const r=stressSensitivity({...input,reserved:S/5n,bucketReserved:S/5n,longOi:2n*S,shortOi:2n*S});
 assert.equal(r.reserveRoom,0n);assert.ok(r.scenarios.every(x=>x.vaultNotionalCeiling===0n));
 assert.throws(()=>stressSensitivity({...input,reserved:S}),/invalid-stress-input/);
 assert.throws(()=>stressSensitivity({...input,bucketReserved:1n}),/invalid-stress-input/);
});
