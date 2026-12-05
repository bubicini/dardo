// H5.3f3: explicitly authorized single atomic Devnet activation. Never resend.
import assert from "node:assert/strict";
import {readFileSync,lstatSync,existsSync,openSync,writeFileSync,fsyncSync,closeSync} from "node:fs";
import {createInterface} from "node:readline/promises";
import {homedir} from "node:os";
import {join} from "node:path";
import {execFileSync,spawnSync} from "node:child_process";
import {createHash} from "node:crypto";
import {BN,Program,utils} from "@coral-xyz/anchor";
import {Keypair,PublicKey,SystemProgram,SYSVAR_CLOCK_PUBKEY,Transaction,VersionedTransaction} from "@solana/web3.js";
import {APPROVED,CANDIDATE} from "./manifest.mjs";
import {configuredGovernor} from "../market-data/governor.mjs";
import {helius,requireCluster,pause} from "../live/runtime.mjs";
import {AMM} from "../live/pumpswap.mjs";
import {verifyHybridDeployment,HYBRID_ELF_SHA} from "../hybrid/review-gateway.mjs";
import {candidateCoder,assessHybridFeed,discoverHybridCandidates} from "../hybrid/snapshot.mjs";
import {readCoherentOracleBatch} from "../hybrid/oracle-clock.mjs";
import {createOracleTransitionGuard} from "../hybrid/oracle-transition.mjs";
import {parseOraclePrefix,verifyOraclePrefix,checkOracleLiveTail} from "../hybrid/activation-oracle-prefix.mjs";
import {parseHybridManifest} from "../hybrid/manifest.mjs";
import {createHybridKeeperExecution} from "../hybrid/keeper-execution.mjs";
import {HYBRID_PROGRAM_ID,hybridMarketAccounts} from "../../packages/sdk/hybrid.ts";
const deployment=Object.freeze({slot:529699715,authority:APPROVED.upgrade,elfLength:1133984,capacity:1133984,elfSha:HYBRID_ELF_SHA});
const payer=new PublicKey(APPROVED.deployer),admin=new PublicKey(APPROVED.admin),risk=new PublicKey(APPROVED.risk),publisher=new PublicKey(APPROVED.oracle),keeper=new PublicKey(APPROVED.keeper);
const mint=new PublicKey(CANDIDATE.mint),wsol=new PublicKey("So11111111111111111111111111111111111111112");
const pd=(name,...keys)=>PublicKey.findProgramAddressSync([Buffer.from(name),...keys.map(k=>k instanceof PublicKey?k.toBuffer():k)],HYBRID_PROGRAM_ID)[0];
const market=pd("market",mint,wsol,Buffer.from([1,0])),a=hybridMarketAccounts(market,"live"),source=pd("source-config",market);
const limits=Object.freeze({maxPositionNotional:2000000000,maxPositionReserve:20000000,maxTotalReserved:200000000,maxGrossOi:4000000000,maxSkew:2000000000,maxLeverage:100});
const policy=Object.freeze({...limits,minDepth:10000000000,minAge:2592000,maxVolatilityBps:25,utilizationBps:4000});
const root=join(homedir(),".dardo-custody"),dir=join(root,"hybrid-candidate-stage-v1");
const hash=x=>createHash("sha256").update(x).digest("hex"),bi=x=>BigInt(x.toString()),safe=n=>Number.isSafeInteger(n)&&n>=0;
const log=(kind,x)=>console.log(JSON.stringify({...x,kind},(_,v)=>typeof v==="bigint"?v.toString():v));
function privatePath(path,directory=false){const s=lstatSync(path);assert.ok((directory?s.isDirectory():s.isFile())&&s.uid===process.getuid()&&(s.mode&511)===(directory?448:384),"Private custody permissions");}
function readPrivate(path){privatePath(path);return readFileSync(path,"utf8");}
function system(info,absent=false){if(absent&&info===null)return 0;assert.ok(info&&info.owner.equals(SystemProgram.programId)&&!info.executable&&info.data.length===0&&safe(info.lamports),"Role balance");return info.lamports;}
function equalLimits(actual,expected){return Object.entries(expected).every(([k,v])=>bi(actual[k])===BigInt(v));}
function eligible(q){return q.status==="Active"&&q.depth>=10000000000n&&q.age>=2592000n&&q.volatility<=25n&&q.spotFast<=10n&&q.fastSlow<=20n;}
const keeperDir=join(root,"hybrid-keeper-runtime-v1"),intentPath=join(dir,"activation-intent.json"),receiptPath=join(dir,"activation-finalized.json");
const manifestSha="38dcfd5d07e8cbfe48a5344e8476e60c9afa8fda90ffaeb4f7c60c081be19f1c",approvalId="17b5b2d026fa8d0701c6cc9d8f14a5f4544a14bd4579808a5fbafdda14fa9257";
const postKeys=[a.book,a.bucket,a.policy,a.master,a.treasury,a.marginVault];
function persist(path,row){const fd=openSync(path,"wx",0o600);try{writeFileSync(fd,JSON.stringify(row));fsyncSync(fd);}finally{closeSync(fd);}const d=openSync(dir,"r");try{fsyncSync(d);}finally{closeSync(d);}}
function loadSigner(role){const k=Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readPrivate(join(root,"dardo-"+role+"-keypair.json")))));assert.equal(k.publicKey.toBase58(),APPROVED[role],"Activation signer mismatch");return k;}
function liveOracleLock(){const result=spawnSync("flock",["-n",dir,"true"],{stdio:"ignore",timeout:2000});assert.equal(result.status,1,"Exclusive oracle publisher must be running");}
function prefix(){return parseOraclePrefix(readPrivate(join(dir,"oracle-warmup-v1.jsonl")));}
function oracleSession(attempts){
 const x=JSON.parse(readPrivate(join(dir,"oracle-activation-session.json")));
 assert.ok(x.kind==="activation-window"&&x.historyFullyReconciled===true&&safe(x.pid)&&x.pid>1&&safe(x.startAttempts)&&x.startAttempts>=542&&safe(x.maxWrites)&&x.maxWrites<=960&&safe(x.deadline)&&x.deadline>Date.now()+180000,"Activation oracle session is not ready");
 assert.ok(readFileSync("/proc/"+x.pid+"/cmdline","utf8").split("\0").some(a=>a.endsWith("services/hybrid/oracle-warmup.mjs"))&&readFileSync("/proc/"+x.pid+"/cmdline","utf8").split("\0").includes("recovery-window"),"Activation oracle process mismatch");
 assert.equal(x.startAttempts,720);assert.equal(x.maxWrites,960);
 liveOracleLock();if(attempts!==undefined)assert.ok(attempts>=x.startAttempts&&x.maxWrites-attempts>=30,"Oracle authorized attempt headroom");return x;
}
function keeperReady(idl){
 privatePath(keeperDir,true);
 const raw=readPrivate(join(keeperDir,"manifest.json")),approval=JSON.parse(readPrivate(join(keeperDir,"approval.json")));
 assert.equal(hash(raw),manifestSha);assert.equal(approval.id,approvalId);assert.equal(approval.manifestSha,manifestSha);
 const renewal=JSON.parse(readPrivate(join(keeperDir,"recovery-renewal-finalized.json")));
 assert.ok(renewal.kind==="HYBRID_H53F4_KEEPER_RENEWED"&&renewal.approvalId===approvalId&&renewal.expiresAt===approval.expiresAt&&renewal.manifestSha===manifestSha&&renewal.journalAttempts===0,"Recovery renewal pin");
 assert.ok(approval.expiresAt>=Date.now()+15*60000&&approval.budgetLamports===1000000&&approval.mode==="devnet-keeper-execution","Keeper lease needs reviewed renewal");
 const manifest=parseHybridManifest(JSON.parse(raw));assert.deepEqual(manifest.deployment,deployment);
 assert.equal(manifest.allowedOwners.length,1);assert.equal(manifest.allowedOwners[0],"6b9UdwXPpa8auaSkNJ9PLXirF5u1EVvMHs2e7AQpfdyi");
 const deny=()=>{throw Error("Activation must not run keeper");};
 const x=createHybridKeeperExecution({manifest,idlBytes:idl,actor:keeper,signWire:deny,connectionFor:deny,sendExact:deny,assertArmed:()=>false,approval:{id:approval.id,expiresAt:approval.expiresAt,budgetLamports:approval.budgetLamports,mode:approval.mode},journalPath:join(keeperDir,"keeper.sqlite"),createJournal:false});
 try{const status=x.status();assert.ok(status.attempts===0&&status.reserved===0&&status.pending===null,"Keeper journal not empty");}finally{x.close();}
 return approval;
}
let phase="startup";
async function main(){
 const mode=process.argv[2];assert.ok(["activate","reconcile"].includes(mode)&&process.argv.length===3,"Explicit activation mode");privatePath(root,true);privatePath(dir,true);
 const boot=JSON.parse(readPrivate(join(dir,"bootstrap-finalized.json")));
 assert.equal(boot.finalizedSlot,529705115);assert.equal(boot.master,a.master.toBase58());assert.equal(boot.bucket,a.bucket.toBase58());assert.equal(boot.hybridActivated,false);
 assert.equal(boot.initialCapital,1000000000);assert.equal(boot.protectedFloor,100000000);assert.deepEqual(boot.limits,limits);assert.deepEqual(boot.policyProposal,policy);
 assert.ok(configuredGovernor(),"Shared governor required");
 const idl=readFileSync(".dardo-data/hybrid-h31-nonfixture/adaptive_perps.json"),coder=candidateCoder(idl),program=new Program(JSON.parse(idl.toString()),{});
 const rpc=helius("devnet");await requireCluster(rpc);const c=rpc.connection;
 async function reconcile(){
  phase="activation-reconciliation";
  const row=JSON.parse(readPrivate(intentPath));
  assert.ok(row.kind==="intent"&&row.manifestSha===manifestSha&&row.approvalId===approvalId&&row.marker===255&&safe(row.context)&&safe(row.lastValidBlockHeight)&&safe(row.fee)&&row.fee>0&&row.fee<=20000&&row.rent===592250&&/^[1-9A-HJ-NP-Za-km-z]{64,88}$/.test(row.signature)&&/^[0-9a-f]{64}$/.test(row.messageSha)&&Array.isArray(row.post)&&row.post.length===6&&row.post.every((x,i)=>x.key===postKeys[i].toBase58()&&safe(x.lamports)&&/^[0-9a-f]{64}$/.test(x.sha)),"Invalid activation intent");
  let finalized=null;
  for(let n=0;n<45;n++){
   const result=await c.getSignatureStatuses([row.signature],{searchTransactionHistory:true});
   assert.ok(result.context.slot>=row.context&&result.value.length===1,"Activation receipt context");
   const status=result.value[0];
   if(status?.confirmationStatus==="finalized"){assert.equal(status.err,null,"Finalized activation failed; do not retry");assert.ok(status.confirmations===null&&safe(status.slot)&&status.slot>=row.context,"Activation receipt slot");finalized=status;break;}
   if(status?.err)throw Error("Activation transaction error; reconcile only");
   await pause(1500);
  }
  assert.ok(finalized,"Activation not finalized; reconcile only");
  const receipt=await c.getTransaction(row.signature,{commitment:"finalized",maxSupportedTransactionVersion:0});
  assert.ok(receipt?.meta&&receipt.meta.err===null&&receipt.meta.fee===row.fee&&receipt.slot===finalized.slot&&receipt.transaction.signatures[0]===row.signature&&hash(Buffer.from(receipt.transaction.message.serialize()))===row.messageSha,"Activation receipt mismatch");
  const keys=receipt.transaction.message.accountKeys;
  assert.ok(keys&&keys[0].equals(payer)&&keys[row.adminIndex].equals(admin),"Activation payer identity");
  assert.equal(receipt.meta.preBalances[0]-receipt.meta.postBalances[0],row.fee);
  assert.equal(receipt.meta.preBalances[row.adminIndex]-receipt.meta.postBalances[row.adminIndex],row.rent);
  assert.equal(receipt.meta.preBalances[0],row.payerBefore);assert.equal(receipt.meta.preBalances[row.adminIndex],row.adminBefore);
  const pin=await verifyHybridDeployment(c,deployment,finalized.slot);
  const actual=await c.getMultipleAccountsInfoAndContext(postKeys,{commitment:"finalized",minContextSlot:pin.context});
  assert.ok(actual.context.slot>=pin.context&&actual.value.length===6,"Activation post context");
  for(const [i,x] of actual.value.entries())assert.ok(x&&x.owner.equals(HYBRID_PROGRAM_ID)&&!x.executable&&x.lamports===row.post[i].lamports&&hash(x.data)===row.post[i].sha,"Activation post-state changed");
  const book=coder.decode("marketBook",actual.value[0].data),bucket=coder.decode("hybridMarketBucket",actual.value[1].data),p=coder.decode("hybridRiskPolicy",actual.value[2].data),master=coder.decode("hybridMasterVault",actual.value[3].data);
  assert.ok(book.terms.cap===255&&!book.active&&bucket.active&&equalLimits(p.limits,policy)&&bi(master.capital)===1000000000n,"Finalized activation state");
  const report={kind:"HYBRID_H53F3_ACTIVATION_FINALIZED",signature:row.signature,finalizedSlot:finalized.slot,context:actual.context.slot,elfSha:HYBRID_ELF_SHA,master:a.master.toBase58(),bucket:a.bucket.toBase58(),policy:a.policy.toBase58(),legacyCap:255,legacyActive:false,bucketActive:true,hybridActivated:true,networkFee:row.fee,policyRent:row.rent,masterCapital:1000000000,manifestSha,approvalId,ownerExecutionAuthorized:false};
  if(!existsSync(receiptPath))persist(receiptPath,report);else assert.equal(JSON.parse(readPrivate(receiptPath)).signature,row.signature);
  log(report.kind,report);
 }
 if(mode==="reconcile"){await reconcile();return;}
 assert.ok(!existsSync(intentPath)&&!existsSync(receiptPath),"Existing activation intent; reconcile only");
 oracleSession();keeperReady(idl);
 assert.ok(process.stdin.isTTY,"Explicit owner approval required");
 log("H53F3_ACTIVATION_QUOTE",{network:"devnet",mint:CANDIDATE.mint,maximumFee:20000,maximumPolicyRent:592250,masterCapital:1000000000,protectedFloor:100000000,policy,legacyRouteRetiredPermanently:true,legacyWithdrawalsRemain:true,oracleHistoryMustFinalize:true,maximumConfirmedLiveTail:8,ownerExecutionAuthorized:false});
 const rl=createInterface({input:process.stdin,output:process.stdout});
 try{
  assert.equal(await rl.question("Confirm old trading services stopped, no pending legacy/owner trades and no program upgrade during this operation. Type FLAT_AND_FROZEN: "),"FLAT_AND_FROZEN");
  assert.equal(await rl.question("Irreversibly retire TROLL legacy admission and activate Devnet Hybrid 100x; oracle historical prefix finalized, bounded confirmed live tail allowed, reconcile remaining tail later. Type ACTIVATE_DEVNET_HYBRID_TROLL_100X_IRREVERSIBLE: "),"ACTIVATE_DEVNET_HYBRID_TROLL_100X_IRREVERSIBLE");
 }finally{rl.close();}
 phase="fresh-inventory";
 // The historical digest contains mutable oracle bytes. Do not compare it
 // to the old bootstrap digest or pretend they must be identical.
 const env={...process.env,DARDO_FINALIZED_UPGRADE_SLOT:String(deployment.slot)};delete env.DARDO_EXPECTED_INVENTORY;
 const inventory=JSON.parse(execFileSync(process.execPath,["services/deploy/hybrid-candidate-preflight.mjs",".dardo-data/wallet-first-pilot/adaptive_perps.so",".dardo-data/hybrid-h31-nonfixture/adaptive_perps.so","bootstrapped","GLGgys6swGc72Qa6cBbn3y774CRzCDiDRUrjXPvjyqtL"],{env,encoding:"utf8",timeout:90000,maxBuffer:256000,stdio:["ignore","pipe","pipe"]}));
 assert.equal(inventory.inventory.accounts,27);assert.equal(inventory.inventory.openPositions,0);assert.equal(inventory.recovery.address,"BrNhqJaxXVWg36d64TFFtB1XLgFRcmNTMYyARnFe7ZEj");
 const legacy=inventory.books.find(b=>b.address===a.book.toBase58());assert.ok(legacy&&legacy.active===true&&legacy.cap===0&&["reserved","totalLocked","longOi","shortOi"].every(k=>legacy[k]==="0"),"Legacy inventory not flat");
 phase="deployment";
 const pin=await verifyHybridDeployment(c,deployment,inventory.inventorySlot);
 const registry={mint,mode:"live",pilot:true,primary:{pool:new PublicKey(CANDIDATE.pool),program:AMM,publisher,createdAt:1745173826n}};
 const scans=await discoverHybridCandidates({connection:c,coder,registry,minContextSlot:pin.context});assert.ok([scans.orders,scans.positions,scans.pairs].every(x=>x.length===0),"Unexpected hybrid exposure");
 const keys=[a.config,market,a.book,source,a.feed,a.master,a.treasury,a.marginVault,a.bucket,a.policy,payer,admin,risk,keeper,publisher,SYSVAR_CLOCK_PUBKEY];
 const guard=createOracleTransitionGuard();
 async function state(commitment,minimum){
  const {result:{context,value},now}=await readCoherentOracleBatch({minimum,read:floor=>c.getMultipleAccountsInfoAndContext(keys,{commitment,minContextSlot:floor}),decodeClock:rows=>{
   assert.ok(Array.isArray(rows)&&rows.length===keys.length,"Activation batch");
   const clock=rows[15];assert.ok(clock&&clock.owner.toBase58()==="Sysvar1111111111111111111111111111111111111"&&!clock.executable&&clock.data.length===40,"Clock identity");
   return {slot:clock.data.readBigUInt64LE(0),now:clock.data.readBigInt64LE(32)};
  },sleep:pause});
  const decode=(name,i,size)=>{const x=value[i];assert.ok(x&&x.owner.equals(HYBRID_PROGRAM_ID)&&!x.executable&&x.data.length===size&&safe(x.lamports),"Account "+name);return coder.decode(name,x.data);};
  const cfg=decode("globalConfig",0,74),m=decode("market",1,107),book=decode("marketBook",2,153),src=decode("sourceConfig",3,147),feed=decode("priceFeed",4,2256),master=decode("hybridMasterVault",5,66),treasury=decode("hybridTreasury",6,49),margin=decode("hybridMarginVault",7,49),bucket=decode("hybridMarketBucket",8,147);
  assert.ok(cfg.admin.equals(admin)&&cfg.riskAuthority.equals(risk)&&cfg.maxLeverage===100&&m.config.equals(a.config)&&m.baseMint.equals(mint)&&m.version===1&&book.market.equals(market)&&book.config.equals(a.config)&&master.config.equals(a.config)&&treasury.master.equals(a.master)&&margin.master.equals(a.master)&&bucket.market.equals(market)&&bucket.master.equals(a.master),"Activation identity");
  assert.equal(value[9],null);assert.equal(guard({book,master,bucket,policy:null}).hybridActivated,false);
  assert.ok(equalLimits(bucket.limits,limits)&&bi(treasury.accrued)===0n&&bi(margin.locked)===0n,"Bootstrap limits or vault");
  assert.ok(src.market.equals(market)&&src.pool.equals(registry.primary.pool)&&src.sourceProgram.equals(AMM)&&src.publisher.equals(publisher)&&src.version===1&&"mainnet" in src.network&&bi(src.createdAt)===1745173826n&&feed.market.equals(market)&&feed.source.equals(source)&&feed.publisher.equals(publisher)&&bi(feed.sourceCreatedAt)===1745173826n,"Source identity");
  return {context:context.slot,value,book,bucket,feed,assessment:assessHybridFeed(feed,now),balances:{payer:system(value[10]),admin:system(value[11]),risk:system(value[12],true),keeper:system(value[13]),oracle:system(value[14])}};
 }
 // Capture a coherent finalized anchor and confirmed tail while the single
 // oracle writer is running. Retry read races only, never signing or sending.
 async function oracleFence(minimum,label){
  const started=Date.now();
  let floor=minimum;
  const retryable=new Set(["Incomplete oracle journal","Finalized feed has no exact journal anchor","Oracle finalized anchor lag","Oracle prefix not finalized","Unresolved live oracle intent","Oracle live tail bound","Oracle live feed/journal fence","Fresh 100x oracle window not eligible"]);
  for(let attempt=1;attempt<=8;attempt++){
   try{
    // Finalized RPC may legitimately lag a confirmed context. Only require
    // the pinned finalized deployment context, not a newer confirmed slot.
    const final=await state("finalized",pin.context);
    const history=prefix(),candidates=history.ordered.filter(x=>x.sequence===String(final.feed.latest.sequence)&&x.sourceSlot===String(final.feed.sourceSlot));
    assert.equal(candidates.length,1,"Finalized feed has no exact journal anchor");
    const session=oracleSession(history.ordered.length);
    assert.ok(history.ordered.slice(0,session.startAttempts).every(r=>["finalized","expired"].includes(history.receipts.get(r.signature)?.kind)),"Session historical journal not reconciled");
    const anchor=candidates[0],proof=await verifyOraclePrefix({prefix:history,anchor,connection:c,finalContext:final.context});
    const fresh=await state("confirmed",Math.max(floor,final.context));floor=fresh.context;
    log("H53F3_ORACLE_FENCE_CHECK",{label,attempt,context:fresh.context,assessment:fresh.assessment,eligible:eligible(fresh.assessment)});
    assert.ok(eligible(fresh.assessment),"Fresh 100x oracle window not eligible");
    const tail=checkOracleLiveTail(prefix(),anchor,fresh.feed);oracleSession(tail.attempts);
    log("H53F3_ORACLE_HISTORY_VERIFIED",{label,...proof,anchorSequence:anchor.sequence,finalContext:final.context,fullLiveJournalFinalized:false});
    return {final,fresh,proof,tail};
   }catch(e){
    const reason=String(e?.message??"").split("\n")[0];
    if(!(e instanceof assert.AssertionError)||!retryable.has(reason)||attempt===8||Date.now()-started>=30000)throw e;
    log("H53F3_ORACLE_FENCE_REREAD",{label,attempt,reason});
    await pause(500);
   }
  }
  throw Error("Oracle fence unavailable");
 }
 phase="finalized-oracle-anchor";
 const initial=await oracleFence(Math.max(pin.context,scans.minContextSlot),"before-signing"),s=initial.fresh;
 const rentSizes=[66,49,147,102],rents=Object.fromEntries(await Promise.all(rentSizes.map(async n=>[n,await c.getMinimumBalanceForRentExemption(n,"finalized")])));
 assert.ok(Object.values(rents).every(n=>safe(n)&&n>0)&&rents[102]===592250,"Rent quote changed");
 assert.equal(s.value[5].lamports,rents[66]+1000000000);assert.equal(s.value[6].lamports,rents[49]);assert.equal(s.value[7].lamports,rents[49]);assert.equal(s.value[8].lamports,rents[147]);
 assert.ok(s.balances.admin>=rents[102]&&s.balances.payer>=100000000+20000&&s.balances.keeper>=11000000&&s.balances.oracle>=20000000+10000,"Operational funding floor");
 const bn=x=>new BN(String(x)),args=Object.fromEntries(Object.entries(policy).map(([k,v])=>[k,["maxLeverage","maxVolatilityBps","utilizationBps"].includes(k)?v:bn(v)]));
 const ix1=await program.methods.pauseMarket().accountsStrict({config:a.config,book:a.book,authority:risk}).instruction();
 const ix2=await program.methods.activateHybridBucket(args).accountsStrict({config:a.config,master:a.master,bucket:a.bucket,book:a.book,feed:a.feed,policy:a.policy,admin,riskAuthority:risk,systemProgram:SystemProgram.programId}).instruction();
 const writable=new Set([a.book,a.bucket,a.policy,admin].map(k=>k.toBase58()));
 assert.ok([ix1,ix2].every(ix=>ix.programId.equals(HYBRID_PROGRAM_ID)&&ix.keys.filter(x=>x.isWritable).every(x=>writable.has(x.pubkey.toBase58()))),"Unexpected activation writable account");
 const block=await c.getLatestBlockhashAndContext({commitment:"confirmed",minContextSlot:s.context});
 assert.ok(block.context.slot>=s.context,"Block context");
 const tx=new Transaction({feePayer:payer,recentBlockhash:block.value.blockhash}).add(ix1,ix2);
 const msg=tx.compileMessage();assert.equal(msg.header.numRequiredSignatures,3);
 const fee=await c.getFeeForMessage(msg,"confirmed");
 assert.ok(fee.context.slot>=block.context.slot&&safe(fee.value)&&fee.value>0&&fee.value<=20000,"Activation fee");
 phase="signed-simulation";
 tx.sign(loadSigner("deployer"),loadSigner("admin"),loadSigner("risk"));
 const wire=tx.serialize();
 assert.ok(wire.length<=1232,"Activation packet bound");
 const sim=await c.simulateTransaction(VersionedTransaction.deserialize(wire),{sigVerify:true,commitment:"confirmed",minContextSlot:fee.context.slot,accounts:{encoding:"base64",addresses:[a.book,a.bucket,a.policy,a.master,a.treasury,a.marginVault].map(k=>k.toBase58())}});
 assert.ok(sim.context.slot>=fee.context.slot&&sim.value.err===null&&safe(sim.value.unitsConsumed)&&sim.value.unitsConsumed>0&&sim.value.unitsConsumed<=400000,"Signed activation simulation rejected");
 const post=sim.value.accounts;assert.ok(Array.isArray(post)&&post.length===6,"Simulated accounts");
 const decoded=(name,i,size)=>{const r=post[i];assert.ok(r&&r.owner===HYBRID_PROGRAM_ID.toBase58()&&!r.executable&&r.data[1]==="base64"&&safe(r.lamports),"Simulated account");const b=Buffer.from(r.data[0],"base64");assert.equal(b.length,size);return coder.decode(name,b);};
 const book=decoded("marketBook",0,153),bucket=decoded("hybridMarketBucket",1,147),p=decoded("hybridRiskPolicy",2,102),master=decoded("hybridMasterVault",3,66);
 assert.ok(book.terms.cap===255&&!book.active&&book.market.equals(market)&&["reserved","totalLocked","longOi","shortOi"].every(k=>bi(book[k])===0n)&&bucket.active&&bucket.market.equals(market)&&bucket.master.equals(a.master)&&["reserved","longOi","shortOi","pairedNotional"].every(k=>bi(bucket[k])===0n)&&equalLimits(bucket.limits,limits)&&p.bucket.equals(a.bucket)&&equalLimits(p.limits,policy),"Activation simulated state");
 // Only expected flag/marker and policy creation; untouched vaults exact bytes.
 for(const [i,j] of [[3,5],[4,6],[5,7]]){assert.equal(post[i].lamports,s.value[j].lamports);assert.ok(Buffer.from(post[i].data[0],"base64").equals(s.value[j].data),"Vault simulation changed");}
 assert.ok(bi(master.capital)===1000000000n&&post[2].lamports===rents[102]&&post[0].lamports===s.value[2].lamports&&post[1].lamports===s.value[8].lamports,"Activation balance change");
 const retired=createOracleTransitionGuard({allowTransition:true});assert.equal(retired({book,master,bucket,policy:p}).hybridActivated,true);
 phase="pre-send-fence";
 const latest=await verifyHybridDeployment(c,deployment,initial.final.context);
 const checked=await oracleFence(Math.max(latest.context,sim.context.slot),"before-send"),fresh=checked.fresh,tail=checked.tail,proof=checked.proof;
 for(const i of [2,5,6,7,8])assert.ok(fresh.value[i].lamports===s.value[i].lamports&&fresh.value[i].data.equals(s.value[i].data),"Activation accounts changed after simulation");
 assert.equal(fresh.balances.payer,s.balances.payer);assert.equal(fresh.balances.admin,s.balances.admin);assert.ok(fresh.balances.oracle>=20300000,"Oracle reserve headroom");
 keeperReady(idl);oracleSession(tail.attempts);
 const height=await c.getBlockHeight({commitment:"confirmed",minContextSlot:fresh.context});assert.ok(safe(height)&&height<=block.value.lastValidBlockHeight,"Activation packet expired");
 const signature=utils.bytes.bs58.encode(tx.signature),adminIndex=msg.accountKeys.findIndex(k=>k.equals(admin));
 assert.ok(adminIndex>0,"Admin account missing");
 const intent={kind:"intent",signature,messageSha:hash(tx.serializeMessage()),context:Math.max(sim.context.slot,fresh.context),lastValidBlockHeight:block.value.lastValidBlockHeight,fee:fee.value,rent:rents[102],payerBefore:s.balances.payer,adminBefore:s.balances.admin,adminIndex,manifestSha,approvalId,marker:255,history:proof,liveTail:tail,post:post.map((x,i)=>({key:postKeys[i].toBase58(),lamports:x.lamports,sha:hash(Buffer.from(x.data[0],"base64"))}))};
 phase="durable-intent";persist(intentPath,intent);log("H53F3_ACTIVATION_SUBMISSION_INTENT",{signature,networkFee:fee.value,policyRent:rents[102],liveTail:tail,unitsConsumed:sim.value.unitsConsumed});
 phase="submission";
 try{const returned=await c.sendRawTransaction(wire,{skipPreflight:false,preflightCommitment:"confirmed",maxRetries:0,minContextSlot:intent.context});if(returned!==signature)log("H53F3_ACTIVATION_SEND_UNCERTAIN",{});}catch{log("H53F3_ACTIVATION_SEND_UNCERTAIN",{});}
 await reconcile();
}
main().catch(e=>{log("H53F3_ACTIVATION_BLOCKED",{phase,reason:e instanceof assert.AssertionError?String(e.message).split("\n")[0]:"RPC, artifact, custody or instruction mismatch",next:existsSync(intentPath)?"RECONCILE_ONLY":"NO_ACTIVATION_INTENT",ownerExecutionAuthorized:false});process.exitCode=1;});
