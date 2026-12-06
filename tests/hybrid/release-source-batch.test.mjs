import {test} from "node:test";
import assert from "node:assert/strict";
import {dlmmFeeReference,readDlmmFeeReference} from "../../services/live/dlmm-fee-reference.mjs";
import {assertDlmmRevision,assertSourceClock,DLMM_REVISION} from "../../services/live/release-source-batch.mjs";
test("SDK fee formula, ceil and cap",()=>{
 const input={baseFactor:100,binStep:10,baseFeePowerFactor:0,variableFeeControl:1,volatilityAccumulator:1,maxVolatilityAccumulator:100000};
 const a=dlmmFeeReference(input);assert.equal(a.baseFeeRate,10000n);assert.equal(a.storedVariableFeeRate,1n);assert.equal(a.maxConfiguredFeeRate,10010n);
 assert.equal(dlmmFeeReference({...input,variableFeeControl:4294967295}).maxConfiguredFeeRate,100000000n);
 assert.throws(()=>dlmmFeeReference({...input,volatilityAccumulator:100001}),/dlmm-fee-input/);
});
test("wire offsets and unknown modes",()=>{
 const data=Buffer.alloc(904);data.writeUInt16LE(100,8);data.writeUInt16LE(10,80);data.writeUInt32LE(1,16);data.writeUInt32LE(100000,20);data.writeUInt32LE(1,40);
 const r=readDlmmFeeReference(data);assert.equal(r.storedTotalFeeRate,10001n);assert.equal(r.executionAuthorized,false);assert.equal(r.limitOrdersIncluded,false);
 data[36]=2;assert.throws(()=>readDlmmFeeReference(data),/dlmm-unknown-fee-mode/);
});
test("revision equality and fresh source clock fail closed",()=>{
 assertDlmmRevision(DLMM_REVISION);assertSourceClock(12,10,100,115);
 for(const k of ["program","programData","slot","authority","payloadSha","idl"])assert.throws(()=>assertDlmmRevision({...DLMM_REVISION,[k]:"wrong"}),/dlmm-revision-changed/);
 for(const args of [[9,10,100,100],[12,10,100,116],[12,10,101,100],[12,10,null,100]])assert.throws(()=>assertSourceClock(...args),/candidate-source-stale/);
});
