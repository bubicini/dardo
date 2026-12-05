// Bounded receipt polling: reads only, no transaction transport or resubmission.
// Return false on unresolved deadline; the caller retains its durable intent.
export async function waitOracleReceipt({read,sleep,now=Date.now,timeoutMs=90000,intervalMs=1000,onWait=()=>{},retryable=()=>false}){
 if(!Number.isSafeInteger(timeoutMs)||timeoutMs<1||timeoutMs>120000||!Number.isSafeInteger(intervalMs)||intervalMs<1||intervalMs>5000)throw Error("Invalid receipt polling configuration");
 const start=now(),deadline=start+timeoutMs,maxReads=Math.ceil(timeoutMs/intervalMs)+1;
 for(let attempt=1;attempt<=maxReads;attempt++){
  if(attempt>1&&now()>=deadline)return false;
  try{if(await read())return true;}
  catch(error){if(!retryable(error))throw error;}
  const remaining=deadline-now();
  if(remaining<=0||attempt===maxReads)return false;
  if(attempt===1||attempt%10===0)onWait({attempt,elapsedMs:now()-start});
  await sleep(Math.min(intervalMs,remaining));
 }
 return false;
}
