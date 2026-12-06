// Short-lived exact-packet recovery; only after the journal reservation and signed simulation.
 // A process restart discards this cache, never recreates an unresolved intent.
export function createOracleDeliveryRecovery({now=Date.now,assertArmed,sendExact}){
 const packets=new Map(),req=(x,m)=>{if(!x)throw Error(m)};
 return Object.freeze({
  remember({signature,wire,context,height,sourceTimestamp}){
   req(typeof signature==="string"&&wire instanceof Uint8Array&&Number.isSafeInteger(context)&&Number.isSafeInteger(height)&&Number.isSafeInteger(sourceTimestamp),"Invalid recovery packet");
   for(const [key,p] of packets)if(now()-p.sourceTimestamp*1000>8000)packets.delete(key);
   req(!packets.has(signature)&&packets.size<4,"Recovery packet capacity");
   packets.set(signature,{wire:Uint8Array.from(wire),context,height,sourceTimestamp,retries:0,lastAt:now()});
  },
  forget(signature){packets.delete(signature);},
  async retry({signature,context,height,signal}){
   const p=packets.get(signature);if(!p)return false;
   const age=now()-p.sourceTimestamp*1000;
   if(age<0||age>8000||height>p.height||p.retries>=2){packets.delete(signature);return false;}
   if(!Number.isSafeInteger(context)||!Number.isSafeInteger(height)||context<p.context||height<0||now()-p.lastAt<350)return false;
   signal.throwIfAborted();req(assertArmed()===true,"Oracle recovery disarmed");
   p.retries++;p.lastAt=now();
   try{await sendExact(Uint8Array.from(p.wire),{skipPreflight:true,maxRetries:2,preflightCommitment:"confirmed",minContextSlot:p.context},signal,signature);}catch{/* same journal intent remains pending */}
   return true;
  }
 });
}
