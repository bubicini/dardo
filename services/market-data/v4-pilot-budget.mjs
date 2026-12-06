// Finite pilot planning only; never grants trading or changes the shared ceiling.
export const V4_DEFAULT_CUMULATIVE_CAP=4000;
export const V4_EXTENDED_CUMULATIVE_CAP=12000;
export function v4CumulativeCap(approval){
 if(!Object.hasOwn(approval,"pilotCumulativeCap"))return V4_DEFAULT_CUMULATIVE_CAP;
 if(typeof approval.pilotMint!=="string"||approval.pilotCumulativeCap!==V4_EXTENDED_CUMULATIVE_CAP)throw Error("Invalid scoped cumulative ceiling");
 return V4_EXTENDED_CUMULATIVE_CAP;
}
const integer=n=>Number.isSafeInteger(n)&&n>=0;
export function planV4SingleMarket({attempts,fees,oracleBalance,keeperBalance,budget,cumulativeCap=V4_DEFAULT_CUMULATIVE_CAP}){
 if(![attempts,fees,oracleBalance,keeperBalance].every(integer)||![V4_DEFAULT_CUMULATIVE_CAP,V4_EXTENDED_CUMULATIVE_CAP].includes(cumulativeCap)||attempts>cumulativeCap||fees!==attempts*10000)throw Error("Invalid pilot budget inputs");
 const availableWrites=Math.min(cumulativeCap-attempts,Math.max(0,Math.floor((oracleBalance-20100000)/10000)));
 const durationSeconds=Math.max(0,Math.min(2700,availableWrites*5-60));
 const minimumWrites=372,targetWrites=552;
 // This is planning headroom, not a reservation or a forecast override.
 const creditGate=budget?.active===true&&budget?.open===true&&integer(budget.remaining)&&budget.remaining>=110000;
 return {availableWrites,durationSeconds,minimumWrites,targetWrites,openingCutoffSeconds:Math.max(0,durationSeconds-180),minimumFeasible:availableWrites>=minimumWrites&&keeperBalance>=12000000,targetFeasible:availableWrites>=targetWrites&&keeperBalance>=12000000,creditGate,executionAuthorized:false};
}
// Background catalog/history is optional during execution. All its calls must
// respect the existing forecast gate, while oracle/keeper retain their priorities.
export function v4CatalogGovernor(governor,{execution=false}={}){
 return {take(method,params,priority){return governor.take(method,params,Math.max(execution?3:2,priority??2),execution?12:32);}};
}
