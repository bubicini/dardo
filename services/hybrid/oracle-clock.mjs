// A mismatched clock is never used for a price decision. Re-read the entire
// confirmed account batch, not just Clock, with a nondecreasing context floor.
export async function readCoherentOracleBatch({read,minimum,decodeClock,sleep,onRetry=()=>{},attempts=6}){
 if(!Number.isSafeInteger(minimum)||minimum<0||!Number.isInteger(attempts)||attempts<1||attempts>8)throw Error("Invalid clock retry configuration");
 let floor=minimum;
 for(let attempt=1;attempt<=attempts;attempt++){
  const result=await read(floor);
  const context=result?.context?.slot;
  if(!Number.isSafeInteger(context)||context<floor)throw Error("Feed context");
  const {slot,now}=decodeClock(result.value);
  if(typeof slot!=="bigint"||typeof now!=="bigint")throw Error("Invalid Clock");
  if(now>0n&&slot<=BigInt(context)&&BigInt(context)-slot<=32n)return {result,now};
  onRetry({attempt,context,clockSlot:String(slot),clockUnix:String(now),gap:String(BigInt(context)-slot)});
  // Do not use an inconsistent Clock to advance the next read floor.
  floor=context;
  if(attempt<attempts)await sleep(250*attempt);
 }
 throw Error("Clock context remained inconsistent after bounded rereads");
}
