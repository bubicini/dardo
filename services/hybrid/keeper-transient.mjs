// Bounded retry policy for a keeper cycle. Never retry an ambiguous send,
// an exhausted lease/budget or any changed durable reservation.
import {classifyOracleError} from "./oracle-transient.mjs";
const SAFE_CONTEXT=new Map([
 ["Invalid clock context","clock-context"],["Keeper Clock context","clock-context"],
 ["Inconsistent RPC context","snapshot-context"],["Deployment context","deployment-context"],
 ["Keeper deadline","cycle-deadline"],
]);
const TERMINAL=new Map([
 ["Keeper execution disarmed","lease-or-disarmed"],["Persistent keeper budget exhausted","fee-budget"],
 ["Keeper journal approval mismatch","journal-binding"],["Candidate scan bound","candidate-scan-bound"],
 ["Deployment ELF mismatch","deployment-elf-mismatch"],["Deployment revision","deployment-revision"],
 ["Invalid Clock","invalid-clock-account"],["Keeper signed simulation rejected","simulation-rejected"],
 ["Keeper fee unavailable","fee-unavailable"],["Keeper fee changed","fee-changed"],
]);
export function keeperRetryDecision({error,before,after,armed,aborted,consecutive,total}){
 const m=typeof error?.message==="string"?error.message:"";
 const known=TERMINAL.get(m);
 const classified=known?{reason:known,retryable:false}:SAFE_CONTEXT.has(m)?{reason:SAFE_CONTEXT.get(m),retryable:true}:classifyOracleError(error);
 const unchanged=before&&after&&before.pending===null&&after.pending===null&&Number.isSafeInteger(before.attempts)&&Number.isSafeInteger(before.reserved)&&before.attempts===after.attempts&&before.reserved===after.reserved&&before.budgetLamports===after.budgetLamports;
 return {reason:classified.reason,retry:!!(classified.retryable&&unchanged&&armed===true&&!aborted&&consecutive<3&&total<12)};
}
