import test from "node:test";
import assert from "node:assert/strict";
import {createKeeperDevnetTransport} from "../../services/hybrid/keeper-devnet-transport.mjs";
const genesis="EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG";
const options={maxRetries:0,minContextSlot:10,preflightCommitment:"confirmed",skipPreflight:false};
test("wrong network and default-disarmed transport reject sends",async()=>{
 await assert.rejects(createKeeperDevnetTransport({getGenesisHash:async()=>"mainnet"}));
 const t=await createKeeperDevnetTransport({getGenesisHash:async()=>genesis,sendRawTransaction:async()=>assert.fail("unexpected send")});
 await assert.rejects(t.sendExact(new Uint8Array(100),options,new AbortController().signal),/disarmed/);
});
test("scoped reads have no sender; exact options and wire forwarded once",async()=>{
 const sent=[],wire=Uint8Array.from({length:100},(_,i)=>i);
 const t=await createKeeperDevnetTransport({getGenesisHash:async()=>genesis,getBlockHeight:async()=>11,sendRawTransaction:async(...a)=>{sent.push(a);return "signature";}},{assertArmed:()=>true});
 const signal=new AbortController().signal,read=t.connectionFor(signal);
 assert.equal(await read.getBlockHeight(),11);assert.equal(read.sendRawTransaction,undefined);
 await assert.rejects(t.sendExact(wire,{...options,maxRetries:1},signal));
 assert.equal(await t.sendExact(wire,options,signal),"signature");
 assert.equal(sent.length,1);assert.deepEqual(sent[0],[wire,options]);
});
test("abort and uncertain transport do not retry",async()=>{
 let sends=0;const t=await createKeeperDevnetTransport({getGenesisHash:async()=>genesis,sendRawTransaction:async()=>{sends++;throw Error("lost");}},{assertArmed:()=>true});
 const ac=new AbortController();ac.abort();
 await assert.rejects(t.connectionFor(ac.signal).getGenesisHash());
 await assert.rejects(t.sendExact(new Uint8Array(100),options,ac.signal));assert.equal(sends,0);
 await assert.rejects(t.sendExact(new Uint8Array(100),options,new AbortController().signal));assert.equal(sends,1);
});
