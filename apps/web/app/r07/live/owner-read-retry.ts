// Only idempotent pre-sign account reads. Never wrap signing or submission.
// Keep all identity checks outside the retry catch so they cannot be retried.
export async function retryOwnerSnapshot<T>({read,validate,retryable,onRetry,delay = ms => new Promise<void>(resolve => setTimeout(resolve,ms))}: {
  read: () => Promise<T>; validate: () => void; retryable: (error:unknown)=>boolean;
  onRetry: () => void; delay?: (ms:number)=>Promise<void>;
}):Promise<T> {
  for(let attempt=0;;attempt++){
    validate();
    let value:T;
    try { value=await read(); }
    catch(error){
      validate();
      if(attempt>=2 || !retryable(error))throw error;
      onRetry();
      await delay(attempt===0?350:900);
      continue;
    }
    validate();
    return value;
  }
}
