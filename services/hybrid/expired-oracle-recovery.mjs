// Stopped expired oracle recovery; no signer or transaction sender.
const req=(v,m)=>{if(!v)throw Error(m)},safe=v=>Number.isSafeInteger(v)&&v>=0;
const unresolved=db=>db.prepare("SELECT * FROM attempts WHERE state IN ('PENDING','CONFIRMED','FAILED') AND signature NOT IN (SELECT signature FROM nonexecuted) ORDER BY rowid LIMIT 65").all();
const latest=(db,mint)=>db.prepare("SELECT * FROM attempts WHERE mint=? AND signature NOT IN (SELECT signature FROM nonexecuted) ORDER BY rowid DESC LIMIT 1").get(mint);
const stats=db=>db.prepare("SELECT count(*) attempts,coalesce(sum(fee),0) fees FROM attempts").get();
const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
export async function recoverExpiredOracle({db,connection,readFeed,allowedMints,configHash,minContextSlot,apply=false}){
 const check=()=>req(db.prepare("SELECT hash FROM config").get()?.hash===configHash,"Oracle journal approval mismatch");
 check();const baseline=stats(db),rows=unresolved(db);
 req(safe(minContextSlot)&&rows.length<=64&&baseline.fees===baseline.attempts*10000&&baseline.attempts<=4000,"Oracle journal budget mismatch");
 const proofs=[];
 for(const r of rows){
  req(r.state==="PENDING"&&allowedMints.includes(r.mint)&&safe(r.context)&&safe(r.height)&&r.fee===10000&&latest(db,r.mint)?.signature===r.signature,"Only latest pending oracle intent supported");
  const floor=Math.max(minContextSlot,r.context),root=await connection.getSlot({commitment:"finalized",minContextSlot:floor});
  req(safe(root)&&root>=floor,"Oracle finality fence");
  const height=await connection.getBlockHeight({commitment:"finalized",minContextSlot:root});
  req(safe(height)&&height>r.height,"Oracle intent not expired");
  const result=await connection.getSignatureStatuses([r.signature],{searchTransactionHistory:true});
  req(safe(result?.context?.slot)&&result.context.slot>=root&&result.value?.length===1&&result.value[0]===null,"Oracle receipt requires separate review");
  const receipt=await connection.getTransaction(r.signature,{commitment:"finalized",maxSupportedTransactionVersion:0});
  req(receipt===null,"Oracle transaction receipt exists");
  const before=db.prepare("SELECT * FROM attempts WHERE mint=? AND state='FINALIZED' AND signature NOT IN (SELECT signature FROM nonexecuted) ORDER BY rowid DESC LIMIT 1").get(r.mint);
  const seq=BigInt(r.sequence),feed=await readFeed(r.mint,root);
  req(safe(feed?.context)&&feed.context>=root&&seq>0n&&BigInt(feed.sequence)===seq-1n&&(before?BigInt(before.sequence)===seq-1n&&BigInt(feed.sourceSlot)===BigInt(before.sourceSlot):seq===1n&&BigInt(feed.sourceSlot)===0n),"Cannot prove oracle intent had no state effect");
  proofs.push({signature:r.signature,mint:r.mint,sequence:r.sequence,finalizedSlot:root,finalizedHeight:height,feedContext:feed.context,feedSequence:String(feed.sequence),feedSourceSlot:String(feed.sourceSlot)});
 }
 if(apply&&rows.length){
  db.exec("BEGIN IMMEDIATE");
  try{
   check();req(equal(rows,unresolved(db))&&equal(baseline,stats(db)),"Oracle journal changed");
   for(const p of proofs){
    req(latest(db,p.mint)?.signature===p.signature,"Oracle intent changed");
    db.prepare("INSERT INTO nonexecuted VALUES(?,?,?,?)").run(p.signature,"expired",p.finalizedSlot,p.finalizedHeight);
    req(db.prepare("UPDATE attempts SET state='FAILED' WHERE signature=? AND state='PENDING'").run(p.signature).changes===1,"Oracle intent changed");
   }
   req(equal(baseline,stats(db))&&unresolved(db).length===0,"Oracle recovery invariant");
   db.exec("COMMIT");
  }catch(e){db.exec("ROLLBACK");throw e;}
 }
 return {baseline,proofs,unresolved:unresolved(db).length,journalWrites:apply?proofs.length*2:0,chainWrites:0,executionAuthorized:false};
}
