import test from "node:test";
import assert from "node:assert/strict";
import {hybridAutoTerms} from "../../apps/web/app/r07/hybrid-auto-terms.mjs";
const m={mark:"335310898902422",maxReserve:"20000000"};
test("100x small margin defaults respect actual reserved profit ceiling",()=>{
 const x=hybridAutoTerms(10000000n,100,"long",m);
 assert.equal(x.cap,20000000n);assert.equal(x.bps,200n);assert.ok(x.limit>=BigInt(m.mark));assert.ok(x.limit*10000n>=BigInt(m.mark)*10050n);
});
test("short price bound rounds down and cap never exceeds quoted reserve",()=>{
 const x=hybridAutoTerms(10000000n,10,"short",{...m,maxReserve:"1234567"});
 assert.ok(x.cap<=1234567n);assert.ok(x.limit*10000n<=BigInt(m.mark)*9950n);
});
test("zero capacity gives no usable cap and malformed inputs are rejected",()=>{
 assert.equal(hybridAutoTerms(10000000n,100,"long",{...m,maxReserve:"0"}).bps,0n);
 assert.throws(()=>hybridAutoTerms(10000000n,101,"long",m));
});
