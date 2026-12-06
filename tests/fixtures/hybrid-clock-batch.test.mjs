import test from "node:test";
import assert from "node:assert/strict";
import {readClockBatch} from "../../services/hybrid/clock-batch.mjs";
const owner={toBase58:()=>"Sysvar1111111111111111111111111111111111111"};
function batch(context,slot,marker,clockOwner=owner,unix=1700000000n){
 const data=Buffer.alloc(40);data.writeBigUInt64LE(BigInt(slot));data.writeBigInt64LE(unix,32);
 return {context:{slot:context},value:[marker,{owner:clockOwner,executable:false,data}]};
}
function fixture(rows){
 const calls=[];
 const connection={async getMultipleAccountsInfoAndContext(keys,options){calls.push({keys,options});assert.ok(rows.length,"Unexpected retry");return rows.shift();}};
 return {connection,calls};
}
const keys=["market","clock"],options={clockIndex:1,minContextSlot:100,pause:async()=>{}};
test("retry full batch without mixing accounts, preserve commitment and advance context floor",async()=>{
 const f=fixture([batch(150,100,"old"),batch(151,152,"future"),batch(152,150,"fresh")]);
 const result=await readClockBatch(f.connection,keys,{...options,commitment:"finalized"});
 assert.equal(result.value[0],"fresh");
 assert.deepEqual(f.calls.map(x=>x.options),[{commitment:"finalized",minContextSlot:100},{commitment:"finalized",minContextSlot:150},{commitment:"finalized",minContextSlot:151}]);
});
test("valid 32-slot boundary passes on first read",async()=>{
 const f=fixture([batch(150,118,"valid")]);
 assert.equal((await readClockBatch(f.connection,keys,options)).value[0],"valid");assert.equal(f.calls.length,1);
});
test("persistently inconsistent clock fails closed after three reads",async()=>{
 const f=fixture([batch(150,100,"a"),batch(151,100,"b"),batch(152,100,"c")]);
 await assert.rejects(readClockBatch(f.connection,keys,options),/Invalid clock context/);assert.equal(f.calls.length,3);
});
test("wrong owner and regression in RPC context are not retried",async()=>{
 const f=fixture([batch(150,149,"bad",{toBase58:()=>"wrong"})]);
 await assert.rejects(readClockBatch(f.connection,keys,options),/Invalid Clock/);assert.equal(f.calls.length,1);
 const g=fixture([batch(150,100,"a"),batch(149,149,"b")]);
 await assert.rejects(readClockBatch(g.connection,keys,options),/Inconsistent RPC context/);assert.equal(g.calls.length,2);
});
