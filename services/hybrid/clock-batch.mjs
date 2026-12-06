// Retry only incoherent Clock/context pairs, never merge accounts from
// different RPC responses or relax the original 32-slot freshness bound.
const SYSVAR="Sysvar1111111111111111111111111111111111111";
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
export async function readClockBatch(connection,keys,{commitment="confirmed",minContextSlot,clockIndex,contextError="Inconsistent RPC context",identityError="Invalid Clock",clockError="Invalid clock context",attempts=3,pause=sleep}={}){
 if(!Number.isInteger(clockIndex)||clockIndex<0||clockIndex>=keys.length||!Number.isInteger(attempts)||attempts<1||attempts>3)throw Error("Invalid clock batch configuration");
 let floor=minContextSlot;
 for(let i=0;i<attempts;i++){
  const batch=await connection.getMultipleAccountsInfoAndContext(keys,{commitment,minContextSlot:floor});
  const context=batch?.context?.slot,value=batch?.value;
  if(!Number.isSafeInteger(context)||context<0||(floor!==undefined&&context<floor)||!Array.isArray(value)||value.length!==keys.length)throw Error(contextError);
  const clock=value[clockIndex];
  if(!clock||clock.owner?.toBase58()!==SYSVAR||clock.executable!==false||clock.data?.length!==40)throw Error(identityError);
  const raw=Buffer.from(clock.data),slot=raw.readBigUInt64LE(0),unix=raw.readBigInt64LE(32);
  if(unix<=0n)throw Error(clockError);
  if(slot<=BigInt(context)&&BigInt(context)-slot<=32n)return batch;
  if(i+1===attempts)throw Error(clockError);
  // A later coherent full batch must be at least as recent as this response.
  floor=Math.max(floor??0,context);
  await pause(150*(i+1));
 }
 throw Error(clockError);
}
