// Presentation scheduler only. Gateway admission and receipt verification are unchanged.
export function hybridPollPlan({visible,inFlight,actionInFlight,unresolved,force,now,inventoryAt}){
  if(!visible||inFlight)return {kind:"idle"};
  if(actionInFlight)return {kind:"wait",delayMs:unresolved?3000:1000};
  const age=now-inventoryAt;
  if(!force&&!unresolved&&inventoryAt>0&&age>=0&&age<15000)return {kind:"wait",delayMs:Math.max(1000,15000-age)};
  return {kind:"read"};
}
