// Classify quote responses before signing. Only unavailable/behind-context
// responses may trigger a fresh unsigned iteration; fee limits never change.
import assert from "node:assert/strict";
const safe=n=>Number.isSafeInteger(n)&&n>=0;
export class OracleQuoteUnavailable extends Error{
 constructor(reason){super(reason);this.name="OracleQuoteUnavailable";}
}
export function validateOracleBlock(block,minimum){
 assert.ok(safe(minimum)&&safe(block?.context?.slot)&&safe(block?.value?.lastValidBlockHeight)&&block.value.lastValidBlockHeight>0&&typeof block.value.blockhash==="string"&&/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(block.value.blockhash),"Invalid oracle blockhash response");
 if(block.context.slot<minimum)throw new OracleQuoteUnavailable("oracle-blockhash-context-behind");
 return block;
}
export function validateOracleFee(fee,minimum,maxFee){
 assert.ok(safe(minimum)&&safe(maxFee)&&maxFee>0&&safe(fee?.context?.slot)&&Object.hasOwn(fee,"value"),"Invalid oracle fee response");
 if(fee.value!==null){
  assert.ok(safe(fee.value)&&fee.value>0,"Invalid oracle fee amount");
  assert.ok(fee.value<=maxFee,"Oracle fee exceeds authorized maximum");
 }
 if(fee.context.slot<minimum)throw new OracleQuoteUnavailable("oracle-fee-context-behind");
 if(fee.value===null)throw new OracleQuoteUnavailable("oracle-fee-unavailable");
 return fee.value;
}
