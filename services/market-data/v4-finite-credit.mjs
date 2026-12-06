// Explicit short Devnet admission only. Does not change the shared governor.
// 45min * 40 calls/s * 10 credits/call = 1,080,000 modelled RPC credits.
// Keep that headroom plus 100k monthly reserve when allowing new exposure.
export const FINITE_OPENING_CREDITS=120000;
export const FINITE_PROTECTIVE_HEADROOM=1180000;
export const FINITE_ADMISSION_HEADROOM=FINITE_OPENING_CREDITS+FINITE_PROTECTIVE_HEADROOM;
const integer=n=>Number.isSafeInteger(n)&&n>=0;
function validBudget(b){return b?.active===true&&integer(b.consumed)&&integer(b.remaining)&&b.connections===0&&b.subscriptions===0;}
export function finitePilotAdmission(b){return validBudget(b)&&b.remaining>=FINITE_ADMISSION_HEADROOM;}
export function finitePilotOpeningReady(b,baseline){
 return validBudget(b)&&integer(baseline)&&b.consumed>=baseline&&b.consumed-baseline<FINITE_OPENING_CREDITS&&b.remaining>=FINITE_PROTECTIVE_HEADROOM;
}
// Optional chart/catalog work may still use ordinary forecast-admitted reads.
// Do not admit expensive enhanced history methods during this finite pilot.
const ordinaryCatalogMethods=new Set(["getGenesisHash","getMultipleAccounts","getAccountInfo","getProgramAccountsV2","getSignaturesForAddress","getTransaction","getBlock","getSlot","getBlockTime"]);
export function finitePilotCatalogAllowed(method){return ordinaryCatalogMethods.has(method);}
