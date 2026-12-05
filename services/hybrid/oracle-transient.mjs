import {OracleQuoteUnavailable} from "./oracle-fee.mjs";
// Only explicitly known temporary read/transport conditions are recoverable.
// Never print raw provider messages, URLs, RPC parameters, or response bodies.
export function classifyOracleError(error){
 if(error instanceof OracleQuoteUnavailable&&["oracle-blockhash-context-behind","oracle-fee-context-behind","oracle-fee-unavailable"].includes(error.message))return {reason:error.message,retryable:true};
 if(error?.name==="AssertionError")return {reason:"invariant-failed",retryable:false};
 const m=typeof error?.message==="string"?error.message:"";
 const code=error?.code??error?.rpcCode;
 if(m==="credit_budget"||/\bcredit_budget\b/.test(m))return {reason:"credit-budget",retryable:false};
 if(["missing-source-time","mainnet-rpc-transport","mainnet-rpc-busy","rpc-circuit-open","rate_budget"].includes(m))return {reason:m,retryable:true};
 if(m==="Clock context remained inconsistent after bounded rereads")return {reason:"clock-incoherent",retryable:true};
 if([-32004,-32005,-32016].includes(code)||/minimum context slot has not been reached|minimum context slot not reached/i.test(m))return {reason:"rpc-context-or-busy",retryable:true};
 if(error?.name==="TimeoutError"||error?.name==="AbortError"||/\b(?:fetch failed|network request failed|The operation was aborted due to timeout|The operation timed out)\b/i.test(m))return {reason:"rpc-transport-timeout",retryable:true};
 if(/^(?:mainnet-rpc-http-(?:429|50[0-9]|51[0-9]))$/.test(m)||/\b(?:429 Too Many Requests|50[0234] (?:Internal Server Error|Bad Gateway|Service Unavailable|Gateway Timeout))\b/i.test(m))return {reason:"rpc-http-temporary",retryable:true};
 if(/\brate_budget\b/.test(m))return {reason:"rate-budget",retryable:true};
 return {reason:"unclassified-error",retryable:false};
}
export function oracleRetryDecision({error,pendingCount,consecutive,total,maxConsecutive=8,maxTotal=40}){
 const classification=classifyOracleError(error);
 return {...classification,retry:classification.retryable&&pendingCount===0&&consecutive<maxConsecutive&&total<maxTotal};
}
