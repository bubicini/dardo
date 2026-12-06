// Explicit bounded publisher. Mainnet reads only; signer/transport exclusively Devnet.
import {readClockBatch} from "./clock-batch.mjs";
import {observationCadence,oracleSendOutcome} from "./v4-cadence.mjs";
import {createOracleDeliveryRecovery} from "./oracle-delivery-recovery.mjs";
import {assertWarmupPermit,validateWarmupPermit} from "./v4-local-warmup.mjs";
import {oracleMarketScope,scopeOracleHealth} from "./v4-single-market-scope.mjs";
import {DatabaseSync} from "node:sqlite";
import {lstatSync,openSync,closeSync,constants} from "node:fs";
import {dirname,isAbsolute} from "node:path";
import {BN,Program,utils} from "@coral-xyz/anchor";
import {PublicKey,SystemProgram,SYSVAR_CLOCK_PUBKEY,Transaction,VersionedTransaction} from "@solana/web3.js";
import {HYBRID_PROGRAM_ID,hybridMarketAccounts} from "../../packages/sdk/hybrid.ts";
import {PRICE_MAX} from "../../packages/sdk/quote.ts";
import {candidateMultivenueCoder,assessHybridFeed,readHybridSnapshot,hybridRentSizes} from "./snapshot.mjs";
import {verifyHybridMultivenueDeployment} from "./review-gateway.mjs";
import {isHybridMultivenueManifest} from "./manifest.mjs";
import {parseMultivenueOracleApproval,approvedObservation,sha256} from "./multivenue-oracle-policy.mjs";
import {validateOracleBlock,validateOracleFee,OracleQuoteUnavailable} from "./oracle-fee.mjs";
const req=(x,m)=>{if(!x)throw Error(m)},b=x=>BigInt(x.toString()),bn=x=>new BN(String(x)),safe=x=>Number.isSafeInteger(x)&&x>=0;
const WSOL=new PublicKey("So11111111111111111111111111111111111111112"),MAX_FEE=10000;
const pd=(name,...keys)=>PublicKey.findProgramAddressSync([Buffer.from(name),...keys.map(k=>k instanceof PublicKey?k.toBuffer():k)],HYBRID_PROGRAM_ID)[0];
function privateJournal(path,create){
 req(isAbsolute(path),"Private oracle journal required");const d=lstatSync(dirname(path)),uid=process.getuid?.();
 req(d.isDirectory()&&(d.mode&0o077)===0&&(uid===undefined||d.uid===uid),"Private oracle directory required");
 if(create){const fd=openSync(path,constants.O_WRONLY|constants.O_CREAT|constants.O_EXCL|constants.O_NOFOLLOW,0o600);closeSync(fd);}
 const s=lstatSync(path);req(s.isFile()&&(s.mode&0o077)===0&&(uid===undefined||s.uid===uid),"Private oracle journal required");
 return new DatabaseSync(path);
}
export function createMultivenueOracle({manifest,idlBytes,manifestSha,ownerApprovalId,approval:raw,actor,connection,readSources,sendExact,assertArmed,journalPath,createJournal=false,warmupOnly=false,recoverNonexecuted=false,localWarmup=null,now=Date.now}){
 req(isHybridMultivenueManifest(manifest)&&actor?.publicKey instanceof PublicKey&&manifest.markets.every(m=>m.primary.publisher.equals(actor.publicKey))&&!manifest.allowedOwners.includes(String(actor.publicKey))&&manifest.deployment.authority!==String(actor.publicKey)&&typeof readSources==="function"&&typeof sendExact==="function"&&typeof assertArmed==="function","Explicit oracle dependencies required");
 const approval=parseMultivenueOracleApproval(raw,manifest,manifestSha,ownerApprovalId,now()),coder=candidateMultivenueCoder(idlBytes),program=new Program(JSON.parse(idlBytes.toString()),{});
 const activeMarkets=oracleMarketScope(manifest,approval);
 const hashApproval=a=>sha256(JSON.stringify({approval:a,actor:String(actor.publicKey),deployment:manifest.deployment}));
 let priorApproval=null,policy=hashApproval(approval);
 if(localWarmup){
  req(warmupOnly===true&&createJournal===false&&JSON.stringify(raw)===JSON.stringify(localWarmup.permit?.approval),"Local warmup cannot authorize trading");
  priorApproval=parseMultivenueOracleApproval(localWarmup.previous,manifest,manifestSha,ownerApprovalId,localWarmup.previous.expiresAt-1);
  policy=hashApproval(priorApproval);validateWarmupPermit(localWarmup.permit,priorApproval,policy,now());
 }
 const arm=()=>{req(now()<approval.expiresAt&&assertArmed()===true,"Oracle disarmed");if(localWarmup)assertWarmupPermit(db,localWarmup.permit,priorApproval,policy,now());};
 if(createJournal)arm();
 const db=privateJournal(journalPath,createJournal);
 try{
  db.exec("PRAGMA busy_timeout=1000; PRAGMA journal_mode=DELETE; PRAGMA synchronous=FULL;");
  if(createJournal){db.exec("CREATE TABLE config(hash TEXT NOT NULL); CREATE TABLE attempts(signature TEXT PRIMARY KEY,mint TEXT NOT NULL,sequence TEXT NOT NULL,sourceSlot TEXT NOT NULL,context INTEGER NOT NULL,height INTEGER NOT NULL,fee INTEGER NOT NULL,state TEXT NOT NULL CHECK(state IN ('PENDING','CONFIRMED','FINALIZED','FAILED'))); CREATE UNIQUE INDEX one_pending_mint ON attempts(mint) WHERE state='PENDING';");db.prepare("INSERT INTO config VALUES(?)").run(policy);}
  req(db.prepare("SELECT hash FROM config").get()?.hash===policy,"Oracle journal approval mismatch");
  if(localWarmup)assertWarmupPermit(db,localWarmup.permit,priorApproval,policy,now());
  db.exec("CREATE TABLE IF NOT EXISTS nonexecuted(signature TEXT PRIMARY KEY, reason TEXT NOT NULL CHECK(reason IN ('expired','finalized-error')), finalized_slot INTEGER NOT NULL, finalized_height INTEGER NOT NULL);");
 }catch(e){db.close();throw e;}
 const atomic=fn=>{db.exec("BEGIN IMMEDIATE");try{const v=fn();db.exec("COMMIT");return v;}catch(e){db.exec("ROLLBACK");throw e;}};
 const stats=()=>db.prepare("SELECT count(*) AS attempts,coalesce(sum(fee),0) AS fees FROM attempts").get();
 const latest=m=>db.prepare("SELECT * FROM attempts WHERE mint=? AND signature NOT IN (SELECT signature FROM nonexecuted) ORDER BY rowid DESC LIMIT 1").get(m);
 const failures=()=>db.prepare("SELECT 1 FROM attempts WHERE state='FAILED' AND signature NOT IN (SELECT signature FROM nonexecuted) LIMIT 1").get();
 let busy=false,rentCache=null;
 const delivery=createOracleDeliveryRecovery({now,assertArmed:()=>{arm();return true;},sendExact});
 async function state(m,floor,commitment="confirmed"){
  const market=pd("market",m.mint,WSOL,Buffer.from([1,0])),source=pd("source-config",market),a=hybridMarketAccounts(market,"live"),publisher=actor.publicKey;
  const {context,value}=await readClockBatch(connection,[source,a.feed,SYSVAR_CLOCK_PUBKEY,publisher],{commitment,minContextSlot:floor,clockIndex:2,contextError:"Oracle state context",identityError:"Oracle clock or wallet",clockError:"Oracle clock context"});
  req(safe(context.slot)&&context.slot>=floor&&value.length===4,"Oracle state context");
  const decode=(name,i,size)=>{const x=value[i];req(x&&x.owner.equals(HYBRID_PROGRAM_ID)&&!x.executable&&x.data.length===size,"Oracle account identity");return coder.decode(name,Buffer.from(x.data));};
  const src=decode("sourceConfig",0,147),feed=decode("priceFeed",1,2256),clock=value[2],wallet=value[3];
  req(src.market.equals(market)&&src.pool.equals(m.primary.pool)&&src.sourceProgram.equals(m.primary.program)&&src.publisher.equals(publisher)&&b(src.createdAt)===m.primary.createdAt&&src.version===1&&"mainnet" in src.network&&feed.market.equals(market)&&feed.source.equals(source)&&feed.publisher.equals(publisher)&&b(feed.sourceCreatedAt)===m.primary.createdAt,"Oracle source mismatch");
  req(clock?.owner.toBase58()==="Sysvar1111111111111111111111111111111111111"&&!clock.executable&&clock.data.length===40&&wallet?.owner.equals(SystemProgram.programId)&&!wallet.executable&&wallet.data.length===0&&safe(wallet.lamports),"Oracle clock or wallet");
  const data=Buffer.from(clock.data),slot=data.readBigUInt64LE(0),unix=data.readBigInt64LE(32);
  req(slot<=BigInt(context.slot)&&BigInt(context.slot)-slot<=32n&&unix>0n,"Oracle clock context");
  return {context:context.slot,now:unix,feed,createdAt:m.primary.createdAt,pool:src.pool,program:src.sourceProgram,source,feedKey:a.feed,publisher,balance:wallet.lamports};
 }
 // Release only the latest intent after a finalized proof of no execution.
 // Preserve every attempt and its pessimistically reserved fee.
 async function resolveNonexecuted(r){
  req(recoverNonexecuted&&["PENDING","FAILED"].includes(r.state)&&safe(r.context)&&safe(r.height),"Unresolved oracle intent");
  const m=manifest.markets.find(x=>String(x.mint)===r.mint);req(m&&latest(r.mint)?.signature===r.signature,"Nonlatest oracle intent");
  const root=await connection.getSlot({commitment:"finalized",minContextSlot:r.context});
  req(safe(root)&&root>=r.context,"Oracle finality fence");
  const height=await connection.getBlockHeight({commitment:"finalized",minContextSlot:root});
  req(safe(height),"Oracle expiry height");
  const rr=await connection.getSignatureStatuses([r.signature],{searchTransactionHistory:true});
  req(safe(rr?.context?.slot)&&rr.context.slot>=root&&rr.value.length===1,"Oracle reconciliation context");
  const status=rr.value[0];let reason;
  if(status===null&&height>r.height){
   const receipt=await connection.getTransaction(r.signature,{commitment:"finalized",maxSupportedTransactionVersion:0});
   req(receipt===null,"Oracle transaction receipt exists");reason="expired";
  }
  else if(status?.confirmationStatus==="finalized"&&status.confirmations===null&&status.err!==null&&safe(status.slot)&&status.slot>=r.context&&root>=status.slot){
   const receipt=await connection.getTransaction(r.signature,{commitment:"finalized",maxSupportedTransactionVersion:0});
   req(receipt?.meta?.err!=null&&receipt.slot===status.slot&&receipt.transaction.signatures[0]===r.signature&&safe(receipt.meta.fee)&&receipt.meta.fee<=r.fee,"Oracle failed receipt mismatch");
   reason="finalized-error";
  }else return false;
  const before=db.prepare("SELECT * FROM attempts WHERE mint=? AND state='FINALIZED' AND signature NOT IN (SELECT signature FROM nonexecuted) ORDER BY rowid DESC LIMIT 1").get(r.mint);
  const seq=BigInt(r.sequence),s=await state(m,root,"finalized");
  req(seq>0n&&b(s.feed.latest.sequence)===seq-1n&&(before?BigInt(before.sequence)===seq-1n&&b(s.feed.sourceSlot)===BigInt(before.sourceSlot):seq===1n&&b(s.feed.sourceSlot)===0n),"Cannot prove oracle intent had no state effect");
  atomic(()=>{
   req(latest(r.mint)?.signature===r.signature,"Oracle intent changed");
   db.prepare("INSERT INTO nonexecuted VALUES(?,?,?,?)").run(r.signature,reason,root,height);
   db.prepare("UPDATE attempts SET state='FAILED' WHERE signature=?").run(r.signature);
  });
  return true;
 }
 async function reconcile(signal){
  const rows=db.prepare("SELECT * FROM attempts WHERE state IN ('PENDING','CONFIRMED','FAILED') AND signature NOT IN (SELECT signature FROM nonexecuted) ORDER BY rowid LIMIT 65").all();
  req(rows.length<=64,"Oracle finality backlog");
  if(!rows.length)return;
  const result=await connection.getSignatureStatuses(rows.map(x=>x.signature),{searchTransactionHistory:true});
  req(safe(result?.context?.slot)&&result.value.length===rows.length,"Oracle receipt context");
  for(const [i,r] of rows.entries()){
   const x=result.value[i];if(result.context.slot<r.context)continue;
   if(!x){
    if(recoverNonexecuted&&["PENDING","FAILED"].includes(r.state)){
     const height=await connection.getBlockHeight({commitment:"confirmed",minContextSlot:r.context});
     if(height>r.height){delivery.forget(r.signature);await resolveNonexecuted(r);}
     else if(r.state==="PENDING"&&signal)await delivery.retry({signature:r.signature,context:result.context.slot,height,signal});
    }
    continue;
   }
   delivery.forget(r.signature);
   req(safe(x.slot)&&x.slot>=r.context&&Object.hasOwn(x,"err"),"Oracle receipt mismatch");
   if(x.err!==null){
    if(x.confirmationStatus!=="finalized"||x.confirmations!==null){if(!recoverNonexecuted)throw Error("Oracle transaction rejected");continue;}
    db.prepare("UPDATE attempts SET state='FAILED' WHERE signature=?").run(r.signature);
    if(recoverNonexecuted&&await resolveNonexecuted({...r,state:"FAILED"}))continue;
    throw Error("Oracle transaction rejected");
   }
   if(x.confirmationStatus==="finalized"&&x.confirmations===null)db.prepare("UPDATE attempts SET state='FINALIZED' WHERE signature=?").run(r.signature);
   else if(x.confirmationStatus==="confirmed")db.prepare("UPDATE attempts SET state='CONFIRMED' WHERE signature=? AND state='PENDING'").run(r.signature);
  }
 }
 async function publish(m,row,pin,signal){
  arm();signal.throwIfAborted();const mint=String(m.mint),policyRow=approval.markets.find(x=>x.mint===mint),prior=latest(mint);
  if(prior?.state==="PENDING")return {mint,state:"pending"};
  req(prior?.state!=="FAILED","Oracle journal failure");
  const publishStarted=now(),s=await state(m,pin.context),stateMillis=now()-publishStarted;
  if(prior)req(b(s.feed.latest.sequence)===BigInt(prior.sequence)&&b(s.feed.sourceSlot)===BigInt(prior.sourceSlot),"Oracle journal/feed divergence");
  const obs=approvedObservation(row,s,policyRow,Math.floor(now()/1000));
  const cadence=observationCadence(row,s);
  if(!obs)return {mint,state:"cadence",cadence,timing:{stateMillis}};
  req(obs.mark<=PRICE_MAX&&s.balance>=20000000+MAX_FEE*activeMarkets.length,"Oracle balance/mark");
  const ix=await program.methods.updatePrice({...obs,sourceSlot:bn(obs.sourceSlot),timestamp:bn(obs.timestamp),sequence:bn(obs.sequence),mark:bn(obs.mark),depth:bn(obs.depth)}).accountsStrict({feed:s.feedKey,source:s.source,publisher:s.publisher}).instruction();
  req(ix.programId.equals(HYBRID_PROGRAM_ID)&&ix.keys.filter(k=>k.isWritable).length===1&&ix.keys.some(k=>k.isWritable&&k.pubkey.equals(s.feedKey)),"Unexpected price instruction");
  const packetStarted=now();
  const block=validateOracleBlock(await connection.getLatestBlockhashAndContext({commitment:"confirmed",minContextSlot:s.context}),s.context),tx=new Transaction({feePayer:s.publisher,recentBlockhash:block.value.blockhash}).add(ix);
  let fee;
  for(let i=0;;i++){
   signal.throwIfAborted();arm();fee=await connection.getFeeForMessage(tx.compileMessage(),"confirmed");
   try{validateOracleFee(fee,block.context.slot,MAX_FEE);break;}catch(e){if(!(e instanceof OracleQuoteUnavailable)||i>=2)throw e;await new Promise(resolve=>setTimeout(resolve,125));}
  }
  arm();tx.sign(actor);const wire=tx.serialize(),signature=utils.bytes.bs58.encode(tx.signature),packetMillis=now()-packetStarted,simulationStarted=now();
  const sim=await connection.simulateTransaction(VersionedTransaction.deserialize(wire),{sigVerify:true,replaceRecentBlockhash:false,commitment:"confirmed",minContextSlot:fee.context.slot});
  req(safe(sim.context.slot)&&sim.context.slot>=fee.context.slot&&sim.value.err===null,"Oracle simulation rejected");
  const height=await connection.getBlockHeight({commitment:"confirmed",minContextSlot:sim.context.slot});
  req(safe(height)&&height<=block.value.lastValidBlockHeight,"Oracle packet expired");
  const simulationMillis=now()-simulationStarted;
  signal.throwIfAborted();arm();
  if(Math.floor(now()/1000)<row.timestamp||Math.floor(now()/1000)-row.timestamp>15)return {mint,state:"stale"};
  atomic(()=>{const n=stats();req(n.attempts<approval.maxWrites&&n.fees+MAX_FEE<=approval.budgetLamports,"Oracle budget exhausted");req(latest(mint)?.signature===prior?.signature,"Oracle attempt changed");db.prepare("INSERT INTO attempts VALUES(?,?,?,?,?,?,?,'PENDING')").run(signature,mint,String(obs.sequence),String(obs.sourceSlot),sim.context.slot,block.value.lastValidBlockHeight,MAX_FEE);});
  delivery.remember({signature,wire,context:sim.context.slot,height:block.value.lastValidBlockHeight,sourceTimestamp:row.timestamp});
  let sendOutcome="rpc-returned";const sendStarted=now();
  try{await sendExact(Uint8Array.from(wire),{skipPreflight:true,maxRetries:2,preflightCommitment:"confirmed",minContextSlot:sim.context.slot},signal,signature);}catch(error){sendOutcome=oracleSendOutcome(error);/* exact signature remains pending; never create a replacement until reconciled */}
  return {mint,state:"submitted",signature,sendOutcome,cadence,timing:{stateMillis,packetMillis,simulationMillis,sendMillis:now()-sendStarted,totalMillis:now()-publishStarted}};
 }
 async function readiness(pin,results){
  if(!rentCache||now()-rentCache.at>=60000){const values=await Promise.all(hybridRentSizes.map(async n=>[n,BigInt(await connection.getMinimumBalanceForRentExemption(n,"confirmed"))]));rentCache={at:now(),rents:new Map(values)};}
  const rents=rentCache.rents;
  return Promise.all(activeMarkets.map(async m=>{const mint=String(m.mint),p=approval.markets.find(x=>x.mint===mint);let ready=false,diagnostic={status:"Unavailable"};
   try{const s=await readHybridSnapshot({connection,coder,rents,registry:m,minContextSlot:pin.context});const last=latest(mint);
    diagnostic={status:s.oracle.status,sourceCap:s.sourceCap,sequence:String(s.oracle.sequence),spotFast:String(s.oracle.spotFast),fastSlow:String(s.oracle.fastSlow),depth:String(s.oracle.depth),lastIntent:last?.state??null,feedHistory:s.feedHistory??null};
    ready=!!last&&["CONFIRMED","FINALIZED"].includes(last.state)&&s.oracle.sequence===BigInt(last.sequence)&&results.some(r=>r.mint===mint&&["cadence","submitted"].includes(r.state))&&s.active&&s.oracle.status==="Active"&&s.oracle.depth>=s.limits.minDepth&&s.riskV2.entryAllowed===true&&s.riskV2.evidenceHash===p.evidenceHash&&stats().attempts+activeMarkets.length*3<=approval.maxWrites&&stats().fees+activeMarkets.length*3*MAX_FEE<=approval.budgetLamports;
   }catch{/* pre-activation or unavailable: not ready */}
   return {mint,evidenceHash:p.evidenceHash,ready,...diagnostic};
  }));
 }
 return Object.freeze({status:stats,async tick({signal=AbortSignal.timeout(18000)}={}){
  req(!busy,"Oracle already running");busy=true;
  try{
   signal.throwIfAborted();arm();if(!recoverNonexecuted)req(!failures(),"Oracle failed receipt");
   // Independent reads and receipt reconciliation can overlap. All must finish
   // successfully before any signing; never publish a partial result.
   const started=now();
   const checks=await Promise.allSettled([verifyHybridMultivenueDeployment(connection,manifest.deployment),reconcile(signal),readSources()]);
   for(const x of checks)if(x.status==="rejected")throw x.reason;
   const pin=checks[0].value,batch=checks[2].value;
   req(!failures(),"Oracle failed receipt unresolved");
   const sourceMillis=now()-started;
   req(batch?.sourceRevisionMatched===true&&batch.executionAuthorized===false&&Array.isArray(batch.rows)&&batch.rows.length<=4&&new Set(batch.rows.map(r=>r.mint)).size===batch.rows.length&&batch.rows.every(r=>r.sourceSlot===batch.slot&&r.timestamp===batch.time),"Unverified source batch");
   const settled=await Promise.allSettled(activeMarkets.map(m=>publish(m,batch.rows.find(r=>r.mint===String(m.mint)),pin,signal)));
   const results=settled.map((x,i)=>x.status==="fulfilled"?x.value:{mint:String(activeMarkets[i].mint),state:"blocked",reason:/^[A-Za-z0-9 :_-]{1,100}$/.test(x.reason?.message??"")?x.reason.message:"rpc-or-observation-unavailable"});
   // Poll the same signatures only; confirmation may arrive immediately or in a later tick.
   if(results.some(r=>r.state==="submitted"||r.state==="pending")){
    for(let i=0;i<3;i++){
     signal.throwIfAborted();await reconcile(signal);
     if(!db.prepare("SELECT 1 FROM attempts WHERE state='PENDING' LIMIT 1").get())break;
     if(i<2)await new Promise(resolve=>setTimeout(resolve,400));
    }
   }
   if(warmupOnly){
    const feeds=await Promise.all(activeMarkets.map(async m=>{
      const mint=String(m.mint);try{const s=await state(m,pin.context),a=assessHybridFeed(s.feed,s.now);return {mint,...a,samples:s.feed.len,historySeconds:s.feed.len?Number(b(s.feed.latest.timestamp)-b(s.feed.history[(s.feed.head+64-s.feed.len)%64].timestamp)):0,latestAgeSeconds:String(s.now-b(s.feed.latest.timestamp)),lastIntent:latest(mint)?.state??null,readyForTrading:false};}catch{return {mint,status:"Unavailable",readyForTrading:false};}
    }));
    return {results,feeds,markets:manifest.markets.map(m=>({mint:String(m.mint),evidenceHash:approval.markets.find(p=>p.mint===String(m.mint)).evidenceHash,ready:false})),journal:stats(),timing:{sourceMillis,totalMillis:now()-started},executionAuthorized:false};
   }
   const publishedMillis=now()-started,markets=scopeOracleHealth(manifest,approval,await readiness(pin,results));
   return {results,markets,journal:stats(),timing:{sourceMillis,publishedMillis,readinessMillis:now()-started-publishedMillis},executionAuthorized:false};
  }finally{busy=false;}
 },async reconcileLocalWarmup(){
  req(localWarmup&&warmupOnly&&!busy,"Local warmup reconciliation only");busy=true;
  try{await reconcile();return {journal:stats(),unresolved:db.prepare("SELECT count(*) n FROM attempts WHERE state IN ('PENDING','CONFIRMED','FAILED') AND signature NOT IN (SELECT signature FROM nonexecuted)").get().n,executionAuthorized:false};}finally{busy=false;}
 },close(){req(!busy,"Oracle busy");db.close();}});
}
