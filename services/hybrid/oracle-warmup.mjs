// H5.3e1: manually armed, bounded TROLL oracle warmup on Devnet.
// No activation, trade, keeper send, funds transfer, or Mainnet write.
import assert from "node:assert/strict";
import {readFileSync,lstatSync,mkdirSync,existsSync,openSync,writeFileSync,fsyncSync,closeSync,renameSync} from "node:fs";
import {homedir} from "node:os";
import {join} from "node:path";
import {createInterface} from "node:readline/promises";
import {createHash} from "node:crypto";
import {BN,Program,utils} from "@coral-xyz/anchor";
import {PublicKey,SystemProgram,SYSVAR_CLOCK_PUBKEY,Transaction,VersionedTransaction} from "@solana/web3.js";
import {APPROVED,CANDIDATE} from "../deploy/manifest.mjs";
import {configuredGovernor} from "../market-data/governor.mjs";
import {mainnetRead,compatibility} from "../market-data/source.mjs";
import {helius,requireCluster,sourceReader,signer,pause} from "../live/runtime.mjs";
import {discover,relayStep,RELAY_POLL_MS} from "../live/relay.mjs";
import {TOKEN,AMM} from "../live/pumpswap.mjs";
import {verifyHybridDeployment,HYBRID_ELF_SHA} from "./review-gateway.mjs";
import {candidateCoder,assessHybridFeed} from "./snapshot.mjs";
import {readCoherentOracleBatch} from "./oracle-clock.mjs";
import {waitOracleReceipt} from "./oracle-receipt.mjs";
import {expiredOracleAttempt} from "./oracle-expiry.mjs";
import {classifyOracleError,oracleRetryDecision} from "./oracle-transient.mjs";
import {createOracleTransitionGuard} from "./oracle-transition.mjs";
import {validateOracleBlock,validateOracleFee} from "./oracle-fee.mjs";
import {publishPilotHeartbeat} from "./pilot-health.mjs";
import {HYBRID_PROGRAM_ID,hybridMarketAccounts} from "../../packages/sdk/hybrid.ts";
const pin={slot:529699715,authority:APPROVED.upgrade,elfLength:1133984,capacity:1133984,elfSha:HYBRID_ELF_SHA};
const market=new PublicKey("6tHufjgeaZdhTvDqSv1aMGBEVz69isf1aEavZqfY8WgB"),mint=new PublicKey(CANDIDATE.mint),publisher=new PublicKey(APPROVED.oracle);
const a=hybridMarketAccounts(market,"live"),source=PublicKey.findProgramAddressSync([Buffer.from("source-config"),market.toBuffer()],HYBRID_PROGRAM_ID)[0];
const root=join(homedir(),".dardo-custody"),dir=join(root,"hybrid-candidate-stage-v1"),journal=join(dir,"oracle-warmup-v1.jsonl");
const INITIAL_MAX_WRITES=360,EXTENDED_MAX_WRITES=600,ACTIVATION_MAX_WRITES=720,RECOVERY_MAX_WRITES=960,PILOT_MAX_WRITES=1280,MAX_FEE=10000,MAX_MS=30*60*1000;
// One client submission per signature, with bounded RPC leader forwarding.
const RPC_FORWARD_RETRIES=2;
const halt=new AbortController();
for(const sig of ["SIGINT","SIGTERM"])process.once(sig,()=>halt.abort());
const safe=n=>Number.isSafeInteger(n)&&n>=0,bi=n=>BigInt(n.toString()),bn=n=>new BN(n.toString()),hash=x=>createHash("sha256").update(x).digest("hex");
const log=(kind,row={})=>console.log(JSON.stringify({...row,kind},(_,v)=>typeof v==="bigint"?v.toString():v));
function privatePath(p,d=false){const s=lstatSync(p);assert.ok((d?s.isDirectory():s.isFile())&&s.uid===process.getuid()&&(s.mode&511)===(d?448:384),"Private custody permissions");}
function append(row){const fd=openSync(journal,"a",0o600);try{writeFileSync(fd,JSON.stringify(row)+"\n");fsyncSync(fd);}finally{closeSync(fd);}}
let phase="startup";
async function main(){
 const mode=process.argv[2];assert.ok(["warmup","resume","transition","extend","activation-window","recovery-window","pilot-window","reconcile"].includes(mode)&&process.argv.length===3,"Explicit mode required");
 privatePath(root,true);privatePath(dir,true);privatePath(join(dir,"bootstrap-finalized.json"));
 const boot=JSON.parse(readFileSync(join(dir,"bootstrap-finalized.json"),"utf8"));
 assert.equal(boot.finalizedSlot,529705115);assert.equal(boot.master,a.master.toBase58());assert.equal(boot.bucket,a.bucket.toBase58());assert.equal(boot.hybridActivated,false);
 const governor=configuredGovernor();assert.ok(governor,"Shared governor required");
 const target=helius("devnet");await requireCluster(target);const c=target.connection;
 const idl=readFileSync(".dardo-data/hybrid-h31-nonfixture/adaptive_perps.json"),coder=candidateCoder(idl),program=new Program(JSON.parse(idl.toString()),{});
 let checked=await verifyHybridDeployment(c,pin,529705120),checkedAt=Date.now(),stateFloor=checked.context;
 if(existsSync(journal))privatePath(journal);
 let records=existsSync(journal)?readFileSync(journal,"utf8").trim().split("\n").filter(Boolean).map(JSON.parse):[];
 const intents=new Map(),receipts=new Map();
 for(const row of records){
  assert.ok(row&&["intent","confirmed","finalized","expired"].includes(row.kind)&&typeof row.signature==="string","Invalid journal");
  if(row.kind==="intent"){
   assert.ok(!intents.has(row.signature)&&/^[1-9A-HJ-NP-Za-km-z]{64,88}$/.test(row.signature)&&safe(row.context)&&safe(row.lastValidBlockHeight)&&safe(row.fee)&&row.fee>0&&row.fee<=MAX_FEE&&/^[0-9a-f]{64}$/.test(row.messageSha)&&/^[0-9]+$/.test(row.sequence)&&/^[0-9]+$/.test(row.sourceSlot),"Invalid intent");
   const previous=[...intents.values()].at(-1);
   if(previous){
    const disposition=receipts.get(previous.signature)?.kind;
    assert.ok(["confirmed","finalized","expired"].includes(disposition),"Previous attempt unresolved");
    assert.ok(BigInt(row.sequence)===BigInt(previous.sequence)+(disposition==="expired"?0n:1n)&&BigInt(row.sourceSlot)>BigInt(previous.sourceSlot),"Journal sequence");
   }
   intents.set(row.signature,row);
  }else {
   assert.ok(intents.has(row.signature)&&safe(row.slot)&&row.slot>=intents.get(row.signature).context,"Unknown receipt");
   assert.ok(!["finalized","expired"].includes(receipts.get(row.signature)?.kind),"Receipt already terminal");
   if(row.kind==="expired"){
    const attempt=intents.get(row.signature),prev=intents.get(row.previousSignature);
    assert.ok(!receipts.has(row.signature)&&prev&&receipts.get(prev.signature)?.kind==="finalized"&&safe(row.expiryHeight)&&row.expiryHeight>attempt.lastValidBlockHeight&&safe(row.expirySlot)&&row.expirySlot>=attempt.context&&row.slot>=row.expirySlot&&prev.sequence===row.previousSequence&&prev.sourceSlot===row.previousSourceSlot&&BigInt(attempt.sequence)===BigInt(prev.sequence)+1n,"Invalid expired receipt");
   }
   receipts.set(row.signature,row);
  }
 }
 const pending=()=>[...intents.values()].filter(r=>!receipts.has(r.signature));
 const latestFinalized=()=>[...intents.values()].reverse().find(r=>receipts.get(r.signature)?.kind==="finalized");
 const terminal=row=>["finalized","expired"].includes(receipts.get(row.signature)?.kind);
 class ReceiptReadUnavailable extends Error{}
 async function receiptRead(fn){try{return await fn();}catch{throw new ReceiptReadUnavailable("Oracle receipt RPC unavailable");}}
 async function receipt(row,finalized=false){
  const r=await receiptRead(()=>c.getSignatureStatuses([row.signature],{searchTransactionHistory:true}));
  assert.ok(safe(r.context.slot)&&Array.isArray(r.value)&&r.value.length===1,"Status context");
  if(r.context.slot<row.context)return false;
  const s=r.value[0];if(!s)return false;
  assert.equal(s.err,null,"Oracle transaction rejected; reconcile manually");
  if((s.confirmationStatus==="finalized"&&s.confirmations===null)||(!finalized&&s.confirmationStatus==="confirmed")){
   assert.ok(safe(s.slot)&&s.slot>=row.context,"Receipt slot");
   if(s.confirmationStatus==="finalized"){
    const tx=await receiptRead(()=>c.getTransaction(row.signature,{commitment:"finalized",maxSupportedTransactionVersion:0}));
    if(tx===null)return false;
    assert.ok(tx?.meta&&tx.meta.err===null&&tx.slot===s.slot&&tx.transaction.signatures[0]===row.signature&&tx.meta.fee===row.fee,"Finalized oracle receipt mismatch");
    assert.equal(hash(Buffer.from(tx.transaction.message.serialize())),row.messageSha,"Finalized oracle message mismatch");
   }
   const state={kind:s.confirmationStatus,signature:row.signature,slot:s.slot};
   append(state);receipts.set(row.signature,state);return true;
  }
  return false;
 }
 async function waitReceipt(row,finalized=false){
  return waitOracleReceipt({read:()=>receipt(row,finalized),sleep:pause,timeoutMs:90000,intervalMs:1000,retryable:e=>e instanceof ReceiptReadUnavailable,onWait:x=>log("H53E1_RECEIPT_WAIT",{sequence:row.sequence,finalized,...x})});
 }
 async function recoverExpired(row){
  if(receipts.has(row.signature))return false;
  const previous=latestFinalized();if(!previous)return false;
  const statusBefore=await c.getSignatureStatuses([row.signature],{searchTransactionHistory:true});
  if(statusBefore.value?.[0]!==null)return false;
  const epoch=await c.getEpochInfo({commitment:"finalized",minContextSlot:Math.max(row.context,checked.context)});
  if(!safe(epoch.blockHeight)||epoch.blockHeight<=row.lastValidBlockHeight)return false;
  checked=await verifyHybridDeployment(c,pin,epoch.absoluteSlot);checkedAt=Date.now();
  const {context,value}=await c.getMultipleAccountsInfoAndContext([a.feed,source],{commitment:"finalized",minContextSlot:Math.max(checked.context,epoch.absoluteSlot)});
  assert.ok(Array.isArray(value)&&value.length===2&&value.every(x=>x&&x.owner.equals(HYBRID_PROGRAM_ID)&&!x.executable),"Expiry feed identity");
  assert.equal(value[0].data.length,2256);assert.equal(value[1].data.length,147);
  const feed=coder.decode("priceFeed",value[0].data),src=coder.decode("sourceConfig",value[1].data);
  assert.ok(feed.market.equals(market)&&feed.source.equals(source)&&feed.publisher.equals(publisher)&&src.market.equals(market)&&src.pool.toBase58()===CANDIDATE.pool&&src.sourceProgram.equals(AMM)&&src.publisher.equals(publisher)&&bi(src.createdAt)===1745173826n&&bi(feed.sourceCreatedAt)===1745173826n&&src.version===1&&"mainnet" in src.network,"Expiry source pin mismatch");
  const transaction=await c.getTransaction(row.signature,{commitment:"finalized",maxSupportedTransactionVersion:0});
  const statusAfter=await c.getSignatureStatuses([row.signature],{searchTransactionHistory:true});
  const proof=expiredOracleAttempt({intent:row,previous,previousReceipt:receipts.get(previous.signature),statusBefore,epoch,feed:{context:context.slot,sequence:String(feed.latest.sequence),sourceSlot:String(feed.sourceSlot)},transaction,statusAfter});
  if(!proof){log("H53E1_EXPIRY_NOT_PROVEN",{sequence:row.sequence,finalizedHeight:epoch.blockHeight,lastValidBlockHeight:row.lastValidBlockHeight,feedSequence:String(feed.latest.sequence),feedSourceSlot:String(feed.sourceSlot)});return false;}
  append(proof);receipts.set(row.signature,proof);stateFloor=Math.max(stateFloor,proof.slot);
  log("H53E1_EXPIRED_NO_FEED_EFFECT",proof);return true;
 }
 phase="journal-reconciliation";
 if(mode==="reconcile"||mode==="resume"||mode==="transition"||mode==="extend"||mode==="activation-window"||mode==="recovery-window"||mode==="pilot-window"){
  assert.ok(intents.size>0,"No oracle intent");
  for(const row of intents.values())if(!terminal(row)){
   if(!await recoverExpired(row)&&!await waitReceipt(row,true)&&!await recoverExpired(row)){log("H53E1_UNRESOLVED",{signature:row.signature,sequence:row.sequence});process.exitCode=2;return;}
  }
  log("H53E1_ORACLE_JOURNAL_RECONCILED",{intents:intents.size,finalized:[...receipts.values()].filter(x=>x.kind==="finalized").length,expired:[...receipts.values()].filter(x=>x.kind==="expired").length});if(mode==="reconcile")return;
 }
 if(mode==="warmup")assert.ok(!existsSync(journal),"Existing warmup journal; reconcile or resume explicitly");
 const transition=mode==="transition"||mode==="extend"||mode==="activation-window"||mode==="recovery-window"||mode==="pilot-window";
 const hardMax=mode==="pilot-window"?PILOT_MAX_WRITES:mode==="recovery-window"?RECOVERY_MAX_WRITES:mode==="activation-window"?ACTIVATION_MAX_WRITES:mode==="extend"?EXTENDED_MAX_WRITES:INITIAL_MAX_WRITES;
 if(mode==="activation-window")assert.ok(intents.size>=542,"Prior activation tranche not near exhaustion");
 if(mode==="extend")assert.ok(intents.size>=331,"Original tranche not near exhaustion");
 if(mode==="recovery-window"){
  // A separate finalized funding and lease renewal is required before
  // authorizing the additional tranche. Never silently renew old budgets.
  const fundingPath=join(dir,"recovery-funding-finalized.json"),renewalPath=join(root,"hybrid-keeper-runtime-v1","recovery-renewal-finalized.json");
  privatePath(fundingPath);privatePath(renewalPath);
  const funding=JSON.parse(readFileSync(fundingPath,"utf8")),renewal=JSON.parse(readFileSync(renewalPath,"utf8"));
  assert.ok(funding.kind==="HYBRID_H53F4_FUNDING_FINALIZED"&&funding.amount===1740000&&funding.oracleBalance===22400000&&funding.activationAuthorized===false&&safe(funding.slot)&&funding.slot>529743095,"Recovery funding receipt pin");
  assert.ok(renewal.kind==="HYBRID_H53F4_KEEPER_RENEWED"&&renewal.budgetLamports===1000000&&renewal.journalAttempts===0&&renewal.expiresAt>Date.now()+30*60000,"Recovery keeper lease");
  assert.equal(intents.size,720,"Recovery window starts exactly at reconciled attempt 720");
 }
 if(mode==="pilot-window"){
  const fundingPath=join(dir,"pilot-funding-finalized.json"),renewalPath=join(root,"hybrid-keeper-runtime-v1","pilot-renewal-finalized.json");
  privatePath(fundingPath);privatePath(renewalPath);
  const funding=JSON.parse(readFileSync(fundingPath,"utf8")),renewal=JSON.parse(readFileSync(renewalPath,"utf8"));
  assert.ok(funding.kind==="HYBRID_H53H_FUNDING_FINALIZED"&&funding.amount===2200000&&funding.oracleBalance===23600000&&funding.activationAuthorized===false&&safe(funding.slot)&&funding.slot>=529750409,"Pilot funding receipt pin");
  assert.ok(renewal.kind==="HYBRID_H53H_KEEPER_RENEWED"&&renewal.budgetLamports===1000000&&renewal.journalAttempts===0&&renewal.expiresAt>Date.now()+30*60000,"Pilot keeper lease");
  assert.equal(intents.size,920,"Pilot starts at reconciled attempt 920");
 }
 assert.ok(intents.size<hardMax,"Warmup write budget exhausted");
 const prior=latestFinalized();
 const lastAttempt=[...intents.values()].at(-1);
 if(lastAttempt)stateFloor=Math.max(stateFloor,receipts.get(lastAttempt.signature).slot);
 phase="source-discovery";
 const main=helius("mainnet");await requireCluster(main);
 const raw=mainnetRead(process.env.HELIUS_API_KEY,governor);
 const pins=JSON.parse(readFileSync("services/market-data/census-observed-pins.json","utf8"));
 assert.equal(pins["6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P"].payloadSha,"ab497fa0c0194a80337ac4fe532753e5a363ff451d5278077782e07f9cb25bfe");
 assert.equal(pins[AMM.toBase58()].payloadSha,"f805e0e4f4af4113e4b131b845de63d4c3562c0c7dc26a7d92b1717253e2f47e");
 const guard=compatibility(raw,pins);await raw("getGenesisHash",[],0);await guard.check();
 const reader=sourceReader(main.connection),{expected,createdAt,sample}=await discover(reader,mint,CANDIDATE.migration,{standardOnly:true,baseProgram:TOKEN});
 assert.equal(expected.pool.toBase58(),CANDIDATE.pool);assert.equal(createdAt,1745173826n);
 assert.ok(sample.depth>=10000000000n,"Source depth below pilot floor");
 const transitionGuard=createOracleTransitionGuard({allowTransition:transition});
 async function state(){
  const {result:{context,value},now}=await readCoherentOracleBatch({
   minimum:Math.max(stateFloor,checked.context),
   read:floor=>c.getMultipleAccountsInfoAndContext([a.book,a.master,a.bucket,a.policy,source,a.feed,SYSVAR_CLOCK_PUBKEY,publisher],{commitment:"confirmed",minContextSlot:floor}),
   decodeClock:rows=>{assert.ok(Array.isArray(rows)&&rows.length===8,"Feed context");const clock=rows[6];assert.ok(clock&&clock.owner.toBase58()==="Sysvar1111111111111111111111111111111111111"&&!clock.executable&&clock.data.length===40,"Clock mismatch");return {slot:clock.data.readBigUInt64LE(0),now:clock.data.readBigInt64LE(32)};},
   sleep:pause,onRetry:row=>log("H53E1_CLOCK_REREAD",row)
  });
  stateFloor=context.slot;
  function decode(name,i,size){const x=value[i];assert.ok(x&&x.owner.equals(HYBRID_PROGRAM_ID)&&!x.executable&&x.data.length===size,"Invalid "+name);return coder.decode(name,x.data);}
  const book=decode("marketBook",0,153),master=decode("hybridMasterVault",1,66),bucket=decode("hybridMarketBucket",2,147),src=decode("sourceConfig",4,147),feed=decode("priceFeed",5,2256);
  assert.ok(book.market.equals(market)&&book.config.equals(a.config)&&master.config.equals(a.config)&&bucket.master.equals(a.master)&&bucket.market.equals(market),"Hybrid identity changed");
  const policy=value[3]===null?null:decode("hybridRiskPolicy",3,102);
  if(policy)assert.ok(policy.bucket.equals(a.bucket),"Policy identity changed");
  const route=transitionGuard({book,master,bucket,policy});
  assert.ok(src.market.equals(market)&&src.pool.equals(expected.pool)&&src.sourceProgram.equals(AMM)&&src.publisher.equals(publisher)&&bi(src.createdAt)===createdAt&&src.version===1&&"mainnet" in src.network,"Source pin mismatch");
  assert.ok(feed.market.equals(market)&&feed.source.equals(source)&&feed.publisher.equals(publisher)&&bi(feed.sourceCreatedAt)===createdAt,"Feed pin mismatch");
  const wallet=value[7];
  assert.ok(wallet&&wallet.owner.equals(SystemProgram.programId)&&!wallet.executable&&wallet.data.length===0&&safe(wallet.lamports),"Oracle wallet");
  return {context:context.slot,feed,now,balance:wallet.lamports,assessment:assessHybridFeed(feed,now),...route};
 }
 phase="initial-state";
 const before=await state();
 if(prior)assert.ok(bi(before.feed.latest.sequence)===BigInt(prior.sequence)&&bi(before.feed.sourceSlot)===BigInt(prior.sourceSlot),"Finalized journal/feed mismatch");
 // Reuse the same cumulative journal: no reset, no automatic renewal or top-up.
 const affordable=Math.floor(Math.max(0,before.balance-20000000)/MAX_FEE);
 const maxWrites=(mode==="extend"||mode==="activation-window"||mode==="recovery-window"||mode==="pilot-window")?Math.min(hardMax,intents.size+affordable):hardMax;
 if(mode==="recovery-window")assert.equal(maxWrites,RECOVERY_MAX_WRITES,"Recovery budget changed");
 if(mode==="pilot-window")assert.ok(maxWrites===PILOT_MAX_WRITES&&before.hybridActivated&&before.bucketActive,"Pilot budget or route changed");
 assert.ok(maxWrites>intents.size&&before.balance>=(maxWrites-intents.size)*MAX_FEE+20000000,"Insufficient oracle balance for bounded warmup and 0.02 SOL floor");
 log("H53E1_WARMUP_QUOTE",{balance:before.balance,sourceDepth:sample.depth,assessment:before.assessment,maxMinutes:30,previousWrites:intents.size,remainingWrites:maxWrites-intents.size,maxWrites,hardMaxWrites:hardMax,maxFeeLamports:MAX_FEE,maximumFees:(maxWrites-intents.size)*MAX_FEE,rpcForwardRetries:RPC_FORWARD_RETRIES,hybridActivated:before.hybridActivated,bucketActive:before.bucketActive,transitionAllowed:transition});
 assert.ok(process.stdin.isTTY,"Owner approval required");
 const rl=createInterface({input:process.stdin,output:process.stdout});
 try{const consent=mode==="pilot-window"?"AUTHORIZE_PILOT_ORACLE_"+maxWrites:mode==="recovery-window"?"AUTHORIZE_RECOVERY_ORACLE_"+maxWrites:mode==="activation-window"?"AUTHORIZE_ACTIVATION_WINDOW_ORACLE_"+maxWrites:mode==="extend"?"EXTEND_DEVNET_TROLL_ORACLE_"+maxWrites:transition?"CONTINUE_DEVNET_TROLL_ORACLE":"WARMUP_DEVNET_TROLL";assert.equal(await rl.question("Authorize only TROLL Devnet price updates with at most two RPC forwarding retries of the identical packet; no activation or trading consent. Type "+consent+": "),consent);}finally{rl.close();}
 privatePath(join(root,"dardo-oracle-keypair.json"));const actor=await signer("oracle");assert.ok(actor.publicKey.equals(publisher));
 if(mode==="warmup"){const fd=openSync(journal,"wx",0o600);fsyncSync(fd);closeSync(fd);const d=openSync(dir,"r");fsyncSync(d);closeSync(d);}
 const deadline=Date.now()+MAX_MS;let count=intents.size,ready=false,latestAttempt=lastAttempt,lastConfirmed=prior?{sequence:BigInt(prior.sequence),sourceSlot:BigInt(prior.sourceSlot)}:null;
 let consecutive=0,totalRecoveries=0,lastRoute=before.hybridActivated;
 if(mode==="activation-window"||mode==="recovery-window"||mode==="pilot-window"){
  // Private metadata is replaceable; the cumulative transaction journal is not.
  const sessionPath=join(dir,"oracle-activation-session.json"),temp=join(dir,"oracle-activation-session-"+process.pid+".tmp");
  const session={kind:"activation-window",pid:process.pid,startAttempts:count,maxWrites,deadline,historyFullyReconciled:true};
  const fd=openSync(temp,"wx",0o600);try{writeFileSync(fd,JSON.stringify(session));fsyncSync(fd);}finally{closeSync(fd);}
  if(existsSync(sessionPath))privatePath(sessionPath);renameSync(temp,sessionPath);
  const d=openSync(dir,"r");try{fsyncSync(d);}finally{closeSync(d);}
  log("H53F3_ORACLE_SESSION_ARMED",session);
 }
 while(!halt.signal.aborted&&Date.now()<deadline&&count<maxWrites){
  const start=Date.now();
  try{
  phase="deployment-check";
  if(Date.now()-checkedAt>=60000){checked=await verifyHybridDeployment(c,pin);checkedAt=Date.now();}
  phase="source-revision-check";await guard.check();
  let observation,landed=false;
  phase="source-observation";
  await relayStep({reader:{...reader,snapshot:async(...args)=>{phase="mainnet-snapshot";return reader.snapshot(...args);},blockTime:async(...args)=>{phase="mainnet-block-time";return reader.blockTime(...args);}},expected,createdAt,standardOnly:true,readFeed:async()=>{phase="devnet-feed";return (await state()).feed;},readClock:async()=>{phase="devnet-clock";return (await state()).now;},report:x=>observation=x,
   publish:async obs=>{
    if(halt.signal.aborted||Date.now()>=deadline)return;
    if(latestAttempt&&obs.sourceSlot<=BigInt(latestAttempt.sourceSlot))return;
    phase="prepublish-source-check";await guard.check();
    phase="prepublish-feed";const s=await state();assert.equal(bi(s.feed.latest.sequence)+1n,obs.sequence,"Feed sequence changed");
    if(lastConfirmed)assert.ok(bi(s.feed.latest.sequence)===lastConfirmed.sequence&&bi(s.feed.sourceSlot)===lastConfirmed.sourceSlot,"Confirmed feed changed; stop and reconcile");
    assert.ok(s.balance>=20000000+MAX_FEE,"Oracle balance floor");
    if(obs.timestamp>s.now||s.now-obs.timestamp>15n){log("H53E1_SAMPLE_DISCARDED",{reason:"sample-no-longer-fresh",sequence:String(obs.sequence)});return;}
    phase="instruction-build";
    const ix=await program.methods.updatePrice({...obs,network:{mainnet:{}},sourceSlot:bn(obs.sourceSlot),timestamp:bn(obs.timestamp),sequence:bn(obs.sequence),mark:bn(obs.mark),depth:bn(obs.depth)}).accountsStrict({feed:a.feed,source,publisher}).instruction();
    assert.ok(ix.programId.equals(HYBRID_PROGRAM_ID)&&ix.keys.filter(x=>x.isWritable).length===1&&ix.keys.some(x=>x.isWritable&&x.pubkey.equals(a.feed)),"Unexpected oracle instruction");
    phase="blockhash";const block=validateOracleBlock(await c.getLatestBlockhashAndContext({commitment:"confirmed",minContextSlot:s.context}),s.context);
    const tx=new Transaction({feePayer:publisher,recentBlockhash:block.value.blockhash}).add(ix);
    phase="fee-quote";const fee=await c.getFeeForMessage(tx.compileMessage(),"confirmed");
    log("H53E1_FEE_QUOTE",{blockContext:block.context.slot,feeContext:safe(fee?.context?.slot)?fee.context.slot:null,feeLamports:safe(fee?.value)?fee.value:null,maximumFeeLamports:MAX_FEE});
    validateOracleFee(fee,block.context.slot,MAX_FEE);
    phase="sign-and-simulate";tx.sign(actor);const wire=tx.serialize();
    const sim=await c.simulateTransaction(VersionedTransaction.deserialize(wire),{sigVerify:true,commitment:"confirmed",minContextSlot:fee.context.slot});
    assert.ok(sim.context.slot>=fee.context.slot&&sim.value.err===null,"Oracle simulation rejected");
    if(halt.signal.aborted||Date.now()>=deadline)return;
    const signature=utils.bytes.bs58.encode(tx.signature),row={kind:"intent",signature,context:sim.context.slot,sequence:String(obs.sequence),sourceSlot:String(obs.sourceSlot),fee:fee.value,lastValidBlockHeight:block.value.lastValidBlockHeight,messageSha:hash(tx.serializeMessage())};
    phase="durable-intent";append(row);intents.set(signature,row);latestAttempt=row;count++;
    phase="submission-and-receipt";
    // A lost/mismatched transport response is not evidence of failure.
    // Reconcile the precomputed exact signature; never call send again for this packet.
    try{
     const returned=await c.sendRawTransaction(wire,{skipPreflight:false,maxRetries:RPC_FORWARD_RETRIES,preflightCommitment:"confirmed",minContextSlot:sim.context.slot});
     if(returned!==signature)log("H53E1_SEND_RESPONSE_UNCERTAIN",{sequence:row.sequence});
    }catch{log("H53E1_SEND_RESPONSE_UNCERTAIN",{sequence:row.sequence});}
    if(!await waitReceipt(row)){
     // A new sample is safe only after every predecessor has finalized and
     // this specific packet is proven expired with no feed advancement.
     for(const earlier of intents.values())if(earlier!==row&&!terminal(earlier))assert.ok(await waitReceipt(earlier,true),"Earlier oracle receipt unresolved");
     assert.ok(await recoverExpired(row),"Oracle receipt unresolved; stop and reconcile");
     return;
    }
    landed=true;
    stateFloor=Math.max(stateFloor,receipts.get(signature).slot);
    lastConfirmed={sequence:obs.sequence,sourceSlot:obs.sourceSlot};
   }});
  // During the activation window, opportunistically finalize the oldest
  // confirmed predecessors. Do not wait on finality or resend a packet.
  if(mode==="activation-window"||mode==="recovery-window"||mode==="pilot-window"){
   phase="live-finality";
   for(const row of [...intents.values()].filter(r=>receipts.get(r.signature)?.kind==="confirmed").slice(0,2)){
    try{if(!await receipt(row,true))break;}
    catch(e){if(e instanceof ReceiptReadUnavailable)break;throw e;}
   }
  }
  phase="postpublish-feed";const after=await state(),q=after.assessment;
  if(lastConfirmed)assert.ok(q.sequence===lastConfirmed.sequence&&bi(after.feed.sourceSlot)===lastConfirmed.sourceSlot,"Confirmed feed changed; stop and reconcile");
  const eligible=q.status==="Active"&&q.depth>=10000000000n&&q.age>=2592000n&&q.volatility<=25n&&q.spotFast<=10n&&q.fastSlow<=20n;
  if(after.hybridActivated!==lastRoute){lastRoute=after.hybridActivated;log("H53E2_ORACLE_ROUTE_TRANSITION_OBSERVED",{context:after.context,hybridActivated:lastRoute,bucketActive:after.bucketActive});}
  if(mode==="pilot-window")publishPilotHeartbeat("oracle",{active:after.hybridActivated&&after.bucketActive,deadline,maxWrites,writes:count,eligible});
  log("H53E1_ORACLE_TICK",{published:landed,observation,assessment:q,eligible,writes:count,balance:after.balance,hybridActivated:after.hybridActivated,bucketActive:after.bucketActive});
  if(eligible&&!ready){ready=true;log(transition?"HYBRID_H53E2_TRANSITION_ORACLE_WINDOW_PASS":"HYBRID_H53E1_TROLL_ORACLE_100X_WINDOW_PASS",{sequence:q.sequence,context:after.context,hybridActivated:after.hybridActivated,bucketActive:after.bucketActive});}
  if(!eligible)ready=false;
  consecutive=0;
  await pause(Math.max(250,RELAY_POLL_MS-(Date.now()-start)));
  }catch(error){
   const decision=oracleRetryDecision({error,pendingCount:pending().length,consecutive,total:totalRecoveries});
   if(!decision.retry||halt.signal.aborted||Date.now()>=deadline)throw error;
   consecutive++;totalRecoveries++;ready=false;
   log("H53E1_TRANSIENT_RETRY",{phase,reason:decision.reason,consecutive,totalRecoveries,writes:count,pending:pending().length});
   // A fresh full iteration rechecks source, feed, sequence and real timestamps.
   await pause(Math.min(2000,250*consecutive));
  }
 }
 if(mode==="pilot-window")publishPilotHeartbeat("oracle",{active:false,deadline,maxWrites,writes:count,eligible:false});
 log("H53E1_WARMUP_STOPPED",{writes:count,pending:pending().length,readyAtLastTick:ready,hybridActivated:lastRoute});
}
main().catch(e=>{log("H53E1_BLOCKED",{phase,reason:e instanceof assert.AssertionError?String(e.message).split("\n")[0]:classifyOracleError(e).reason,next:existsSync(journal)?"RECONCILE_ONLY":"NO_JOURNAL"});process.exitCode=1;});
