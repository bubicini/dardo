// Dedicated oracle transport. Caller has already checked Devnet genesis, signed
// simulation, context, block height, source freshness and durably reserved
// this exact signature. RPC may retransmit only the identical signed packet.
import assert from "node:assert/strict";
export function createOracleDevnetSender(connection,{assertArmed}){
 assert.ok(typeof connection?.sendRawTransaction==="function"&&typeof assertArmed==="function","Oracle transport dependencies");
 return async (wire,options,signal,signature)=>{
  assert.ok(signal instanceof AbortSignal,"Oracle signal required");
  signal.throwIfAborted();
  assert.equal(assertArmed(),true,"Oracle transport disarmed");
  assert.ok(wire instanceof Uint8Array&&wire.length>65&&wire.length<=1232,"Oracle packet length");
  assert.ok(typeof signature==="string"&&/^[1-9A-HJ-NP-Za-km-z]{64,88}$/.test(signature),"Oracle signature required");
  assert.ok(options&&Object.keys(options).sort().join(",")==="maxRetries,minContextSlot,preflightCommitment,skipPreflight"&&options.skipPreflight===true&&options.maxRetries===2&&options.preflightCommitment==="confirmed"&&Number.isSafeInteger(options.minContextSlot)&&options.minContextSlot>0,"Oracle transport options");
  const returned=await connection.sendRawTransaction(Uint8Array.from(wire),{...options});
  assert.equal(returned,signature,"Oracle RPC signature mismatch");
  return returned;
 };
}
