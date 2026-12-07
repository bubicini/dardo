// Local lifecycle coordination only. Does not grant or extend authorizations.
import {setTimeout as sleep} from 'node:timers/promises';
export async function waitWorker(ms,signal){
  if(!Number.isFinite(ms)||ms<0||!(signal instanceof AbortSignal))throw Error('Invalid worker delay');
  if(signal.aborted)return false;
  try{await sleep(ms,undefined,{signal});return !signal.aborted;}
  catch(error){if(signal.aborted&&error?.name==='AbortError')return false;throw error;}
}
export async function runWorkerPair({controller,runOracle,runKeeper,clearOracle,clearKeeper}){
  if(!(controller instanceof AbortController)||![runOracle,runKeeper,clearOracle,clearKeeper].every(fn=>typeof fn==='function'))throw Error('Invalid worker supervisor');
  let stopping;
  function stop(){
    stopping??=Promise.allSettled([clearOracle,clearKeeper].map(fn=>Promise.resolve().then(fn)));
    controller.abort();
    return stopping;
  }
  const onAbort=()=>{void stop();};
  controller.signal.addEventListener('abort',onAbort,{once:true});
  try{
    if(controller.signal.aborted)await stop();
    const workers=await Promise.allSettled([runOracle,runKeeper].map(async run=>{
      try{if(!controller.signal.aborted)await run();}finally{await stop();}
    }));
    const health=await stop();
    const failure=[...workers,...health].find(row=>row.status==='rejected');
    if(failure)throw failure.reason;
  }finally{controller.signal.removeEventListener('abort',onAbort);}
}
export function keeperOpeningSnapshotAllowed({now,deadline,journal,openingBudgetReady,aborted}){
  return !aborted&&openingBudgetReady===true&&Number.isSafeInteger(now)&&Number.isSafeInteger(deadline)&&now+180000<deadline&&
    !!journal&&!journal.pending&&Number.isSafeInteger(journal.budgetLamports)&&Number.isSafeInteger(journal.reserved)&&journal.reserved>=0&&journal.budgetLamports-journal.reserved>=40000;
}
export function keeperReadinessRows(empty,health,now,allowed){
  return empty.map(p=>{const x=health.get(p.mint);return {...p,ready:allowed===true&&!!x&&x.ready===true&&x.evidenceHash===p.evidenceHash&&Number.isSafeInteger(x.at)&&x.at<=now&&now-x.at<=12000};});
}
