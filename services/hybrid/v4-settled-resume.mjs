// Scoped stopped-flat continuation. Historical owner budgets remain cumulative.
const req=(x,m)=>{if(!x)throw Error(m)},safe=n=>Number.isSafeInteger(n)&&n>=0;
export async function verifySettledOwnerReceipts({connection,rows,owners,pilotMint,maxAttempts}){
 req(Array.isArray(rows)&&safe(maxAttempts)&&maxAttempts<=64&&rows.length<=maxAttempts&&Array.isArray(owners),"Owner history bound");
 const known=new Set(owners.map(String)),seen=new Set();
 for(const r of rows){
  req(typeof r.signature==="string"&&/^[1-9A-HJ-NP-Za-km-z]{64,88}$/.test(r.signature)&&!seen.has(r.signature)&&known.has(r.owner)&&r.mint===pilotMint&&["FINALIZED_OK","FINALIZED_ERR"].includes(r.state)&&safe(r.context)&&r.context>0&&safe(r.slot)&&r.slot>=r.context&&safe(r.fee)&&r.fee<=50000,"Invalid settled owner history");
  seen.add(r.signature);
 }
 if(!rows.length)return [];
 const result=await connection.getSignatureStatuses(rows.map(r=>r.signature),{searchTransactionHistory:true});
 req(safe(result?.context?.slot)&&Array.isArray(result?.value)&&result.value.length===rows.length,"Owner history response");
 return rows.map((r,i)=>{
  const x=result.value[i];
  req(result.context.slot>=r.slot&&x?.confirmationStatus==="finalized"&&x.confirmations===null&&x.slot===r.slot&&Object.hasOwn(x,"err")&&((x.err===null)===(r.state==="FINALIZED_OK")),"Owner finalized history mismatch");
  return {signature:r.signature,state:r.state,slot:r.slot,recordedFeeLamports:r.fee};
 });
}
export function assertFlatRenewalCapital(snapshots,settledCount){
 req(Array.isArray(snapshots)&&snapshots.length===3&&safe(settledCount),"Shared vault snapshot count");
 const first=snapshots[0];
 req(typeof first.capital==="bigint"&&typeof first.floor==="bigint"&&first.floor>0n&&first.capital>=first.floor&&snapshots.every(x=>x.capital===first.capital&&x.floor===first.floor),"Shared vault backing mismatch");
 if(settledCount===0)req(first.capital===51000000000n,"Initial vault capital mismatch");
 return first.capital;
}
