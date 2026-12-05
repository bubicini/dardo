// H5.3f1: scoped keeper Devnet transport, no scheduler or default approval.
// The underlying operator-owned Helius connection enforces the shared governor.
import assert from "node:assert/strict";
const GENESIS="EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG";
const READS=Object.freeze(["getGenesisHash","getMultipleAccountsInfoAndContext","getProgramAccounts","getMinimumBalanceForRentExemption","getLatestBlockhashAndContext","getFeeForMessage","getBlockHeight","simulateTransaction","getSignatureStatuses","getTransaction"]);
export async function createKeeperDevnetTransport(connection,{assertArmed=()=>false}={}){
 assert.ok(connection&&typeof assertArmed==="function","Keeper transport dependencies");
 assert.equal(await connection.getGenesisHash(),GENESIS,"Keeper transport requires Devnet");
 function connectionFor(signal){
  assert.ok(signal instanceof AbortSignal,"Keeper scoped signal required");
  return Object.freeze(Object.fromEntries(READS.map(name=>[name,async(...args)=>{
   signal.throwIfAborted();
   const value=await connection[name](...args);
   signal.throwIfAborted();return value;
  }])));
 }
 async function sendExact(wire,options,signal){
  assert.ok(signal instanceof AbortSignal,"Keeper scoped signal required");
  signal.throwIfAborted();
  assert.ok(assertArmed()===true,"Keeper transport disarmed");
  assert.ok(wire instanceof Uint8Array&&wire.length>64&&wire.length<=1232,"Keeper packet length");
  assert.ok(options&&Object.keys(options).sort().join(",")==="maxRetries,minContextSlot,preflightCommitment,skipPreflight"&&options.maxRetries===0&&options.skipPreflight===false&&options.preflightCommitment==="confirmed"&&Number.isSafeInteger(options.minContextSlot)&&options.minContextSlot>0,"Keeper transport options");
  // The caller has already validated, simulated and durably reserved this exact packet.
  // One client submission, no retries or alternate RPC, no exposed sender on the read scope.
  return await connection.sendRawTransaction(Uint8Array.from(wire),{...options});
 }
 return Object.freeze({connectionFor,sendExact});
}
