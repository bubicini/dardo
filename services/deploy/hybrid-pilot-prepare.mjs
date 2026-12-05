// H5.3f4: explicit one-shot Devnet recovery funding and empty keeper lease renewal.
// Same manifest, same approval ID, same SQLite journal; no activation or trading.
import assert from "node:assert/strict";
import {readFileSync,lstatSync,existsSync,openSync,writeFileSync,fsyncSync,closeSync,renameSync} from "node:fs";
import {homedir} from "node:os";
import {join} from "node:path";
import {createHash} from "node:crypto";
import {createInterface} from "node:readline/promises";
import {DatabaseSync} from "node:sqlite";
import {Keypair,PublicKey,SystemProgram,Transaction,VersionedTransaction} from "@solana/web3.js";
import {utils} from "@coral-xyz/anchor";
import {APPROVED,CANDIDATE} from "./manifest.mjs";
import {configuredGovernor} from "../market-data/governor.mjs";
import {helius,requireCluster,pause} from "../live/runtime.mjs";
import {verifyHybridDeployment,HYBRID_ELF_SHA} from "../hybrid/review-gateway.mjs";
import {candidateCoder} from "../hybrid/snapshot.mjs";
import {createOracleTransitionGuard} from "../hybrid/oracle-transition.mjs";
import {parseOraclePrefix} from "../hybrid/activation-oracle-prefix.mjs";
import {parseHybridManifest} from "../hybrid/manifest.mjs";
import {configHash,createHybridKeeperExecution} from "../hybrid/keeper-execution.mjs";
import {HYBRID_PROGRAM_ID,hybridMarketAccounts} from "../../packages/sdk/hybrid.ts";
const root=join(homedir(),".dardo-custody"),dir=join(root,"hybrid-candidate-stage-v1"),kd=join(root,"hybrid-keeper-runtime-v1");
const intentPath=join(dir,"pilot-funding-intent.json"),receiptPath=join(dir,"pilot-funding-finalized.json");
const approvalPath=join(kd,"approval.json"),renewPath=join(kd,"pilot-renewal-intent.json"),renewReceipt=join(kd,"pilot-renewal-finalized.json");
const pin={slot:529699715,authority:APPROVED.upgrade,elfLength:1133984,capacity:1133984,elfSha:HYBRID_ELF_SHA};
const payer=new PublicKey(APPROVED.deployer),oracle=new PublicKey(APPROVED.oracle),actor=new PublicKey(APPROVED.keeper);
const market=PublicKey.findProgramAddressSync([Buffer.from("market"),new PublicKey(CANDIDATE.mint).toBuffer(),new PublicKey("So11111111111111111111111111111111111111112").toBuffer(),Buffer.from([1,0])],HYBRID_PROGRAM_ID)[0],a=hybridMarketAccounts(market,"live");
const manifestSha="38dcfd5d07e8cbfe48a5344e8476e60c9afa8fda90ffaeb4f7c60c081be19f1c",approvalId="17b5b2d026fa8d0701c6cc9d8f14a5f4544a14bd4579808a5fbafdda14fa9257";
const amount=2200000,maxFee=10000,priorOracle=21400000,priorPayer=2231157961,priorExpires=1796477639950;
const hash=x=>createHash("sha256").update(x).digest("hex"),safe=x=>Number.isSafeInteger(x)&&x>=0;
const log=(kind,row={})=>console.log(JSON.stringify({...row,kind}));
function priv(path,d=false){const st=lstatSync(path);assert.ok((d?st.isDirectory():st.isFile())&&st.uid===process.getuid()&&(st.mode&511)===(d?448:384),"Private custody permissions");}
function read(path){priv(path);return readFileSync(path,"utf8");}
function syncDir(path){const fd=openSync(path,"r");try{fsyncSync(fd);}finally{closeSync(fd);}}
function persist(path,row){const fd=openSync(path,"wx",0o600);try{writeFileSync(fd,JSON.stringify(row));fsyncSync(fd);}finally{closeSync(fd);}syncDir(path.startsWith(kd+"/")?kd:dir);}
function system(x){assert.ok(x&&x.owner.equals(SystemProgram.programId)&&!x.executable&&x.data.length===0&&safe(x.lamports),"Role account");return x.lamports;}
function approval(raw){return {id:raw.id,expiresAt:raw.expiresAt,budgetLamports:raw.budgetLamports,mode:raw.mode};}
let phase="startup";
async function main(){
 const mode=process.argv[2];assert.ok(["prepare","reconcile","renew"].includes(mode)&&process.argv.length===3,"Explicit recovery mode");
 for(const d of [root,dir,kd])priv(d,true);
 const activation=JSON.parse(read(join(dir,"activation-finalized.json")));assert.ok(activation.kind==="HYBRID_H53F3_ACTIVATION_FINALIZED"&&activation.signature==="4dxaE91B7zUWC2MYyKUTrmDWsSUFxb7YK12vB8LfHF7WWiXL16M3aZULLT43tARNecwpLS42GBZyiYhCKDoY9YD1"&&activation.hybridActivated===true&&activation.finalizedSlot===529746373,"Finalized activation pin");
 const prefix=parseOraclePrefix(read(join(dir,"oracle-warmup-v1.jsonl")));
 assert.equal(prefix.ordered.length,920);assert.ok(prefix.ordered.every(r=>["finalized","expired"].includes(prefix.receipts.get(r.signature)?.kind)),"Oracle journal unresolved");
 assert.equal(prefix.ordered.filter(r=>prefix.receipts.get(r.signature)?.kind==="finalized").length,917);
 const text=read(join(kd,"manifest.json"));assert.equal(hash(text),manifestSha);const manifest=parseHybridManifest(JSON.parse(text));assert.deepEqual(manifest.deployment,pin);
 const idl=readFileSync(".dardo-data/hybrid-h31-nonfixture/adaptive_perps.json"),coder=candidateCoder(idl);
 const journalPath=join(kd,"keeper.sqlite");priv(journalPath);
 function validateApproval(raw){assert.ok(raw.id===approvalId&&raw.manifestSha===manifestSha&&raw.mode==="devnet-keeper-execution"&&raw.budgetLamports===1000000&&safe(raw.expiresAt),"Keeper approval pin");}
 function verifyEmpty(raw){
  validateApproval(raw);const deny=()=>{throw Error("No keeper execution during recovery");};
  const x=createHybridKeeperExecution({manifest,idlBytes:idl,actor,signWire:deny,connectionFor:deny,sendExact:deny,assertArmed:()=>false,approval:approval(raw),journalPath,createJournal:false});
  try{const s=x.status();assert.ok(s.attempts===0&&s.reserved===0&&s.pending===null,"Keeper journal not empty");}finally{x.close();}
 }
 assert.ok(configuredGovernor(),"Shared RPC budget required");const target=helius("devnet");await requireCluster(target);const c=target.connection;
 async function state(minimum){
  const deployment=await verifyHybridDeployment(c,pin,minimum);
  const keys=[a.book,a.master,a.bucket,a.policy,a.feed,payer,oracle,actor];
  const {context,value}=await c.getMultipleAccountsInfoAndContext(keys,{commitment:"finalized",minContextSlot:deployment.context});
  assert.ok(context.slot>=deployment.context&&value.length===keys.length,"State context");
  const dec=(n,i,size)=>{const x=value[i];assert.ok(x&&x.owner.equals(HYBRID_PROGRAM_ID)&&!x.executable&&x.data.length===size,"State identity");return coder.decode(n,x.data);};
  const book=dec("marketBook",0,153),master=dec("hybridMasterVault",1,66),bucket=dec("hybridMarketBucket",2,147),feed=dec("priceFeed",4,2256);
  const policy=dec("hybridRiskPolicy",3,102),route=createOracleTransitionGuard({allowTransition:true})({book,master,bucket,policy});assert.ok(route.hybridActivated&&route.bucketActive&&policy.bucket.equals(a.bucket)&&BigInt(master.capital.toString())===1000000000n&&[master.reserved,bucket.reserved,bucket.longOi,bucket.shortOi,bucket.pairedNotional].every(x=>BigInt(x.toString())===0n),"Active flat pilot required");
  assert.ok(book.market.equals(market)&&book.config.equals(a.config)&&master.config.equals(a.config)&&bucket.market.equals(market)&&bucket.master.equals(a.master)&&feed.market.equals(market)&&feed.publisher.equals(oracle),"State linkage");
  const last=prefix.ordered.findLast(r=>prefix.receipts.get(r.signature)?.kind==="finalized");
  assert.ok(String(feed.latest.sequence)===last.sequence&&String(feed.sourceSlot)===last.sourceSlot,"Finalized feed changed");
  return {context:context.slot,payer:system(value[5]),oracle:system(value[6]),keeper:system(value[7])};
 }
 async function reconcileFunding(){
  phase="funding-reconcile";const row=JSON.parse(read(intentPath));
  assert.ok(row.kind==="intent"&&row.amount===amount&&row.payerBefore===priorPayer&&row.oracleBefore===priorOracle&&safe(row.context)&&safe(row.fee)&&row.fee>0&&row.fee<=maxFee&&/^[1-9A-HJ-NP-Za-km-z]{64,88}$/.test(row.signature)&&/^[0-9a-f]{64}$/.test(row.messageSha),"Funding intent invalid");
  let status;
  for(let i=0;i<45;i++){
   const res=await c.getSignatureStatuses([row.signature],{searchTransactionHistory:true});assert.ok(res.context.slot>=row.context&&res.value.length===1,"Funding receipt context");
   const v=res.value[0];if(v?.confirmationStatus==="finalized"){assert.ok(v.err===null&&v.confirmations===null&&safe(v.slot)&&v.slot>=row.context,"Funding finalized failure");status=v;break;}
   assert.ok(!v?.err,"Funding error; reconcile only");await pause(1500);
  }
  assert.ok(status,"Funding unresolved; reconcile only");
  const tx=await c.getTransaction(row.signature,{commitment:"finalized",maxSupportedTransactionVersion:0});
  assert.ok(tx?.meta&&tx.meta.err===null&&tx.meta.fee===row.fee&&tx.slot===status.slot&&tx.transaction.signatures[0]===row.signature&&hash(Buffer.from(tx.transaction.message.serialize()))===row.messageSha,"Funding receipt mismatch");
  const keys=tx.transaction.message.accountKeys;assert.ok(keys?.[0].equals(payer)&&keys?.[1].equals(oracle),"Funding account identity");
  assert.equal(tx.meta.preBalances[0],priorPayer);assert.equal(tx.meta.preBalances[1],priorOracle);
  assert.equal(tx.meta.postBalances[0],priorPayer-amount-row.fee);assert.equal(tx.meta.postBalances[1],priorOracle+amount);
  const s=await state(status.slot);assert.equal(s.payer,tx.meta.postBalances[0]);assert.equal(s.oracle,tx.meta.postBalances[1]);
  const out={kind:"HYBRID_H53H_FUNDING_FINALIZED",signature:row.signature,slot:status.slot,amount,fee:row.fee,oracleBalance:s.oracle,deployerBalance:s.payer,activationAuthorized:false};
  if(!existsSync(receiptPath))persist(receiptPath,out);else assert.deepEqual(JSON.parse(read(receiptPath)),out);
  log(out.kind,out);return out;
 }
 function renew(){
  phase="keeper-renewal";
  assert.ok(existsSync(receiptPath)&&!existsSync(renewReceipt),"Funding receipt absent or renewal completed");
  const old=JSON.parse(read(approvalPath));validateApproval(old);assert.equal(old.expiresAt,priorExpires);verifyEmpty(old);
  assert.ok(!existsSync(renewPath),"Existing keeper renewal intent; review only");
  const next={...old,expiresAt:Date.now()+60*60000},beforeHash=configHash(manifest,actor,approval(old)),afterHash=configHash(manifest,actor,approval(next));
  // Durable audit record retains old and new policy. If interrupted, fail closed.
  persist(renewPath,{kind:"empty-keeper-lease-renewal",before:old,after:next,beforeHash,afterHash,manifestSha});
  const temp=join(kd,"approval-pilot-next.json");persist(temp,next);
  const db=new DatabaseSync(journalPath);
  try{
   db.exec("PRAGMA busy_timeout=1000; PRAGMA synchronous=FULL; BEGIN IMMEDIATE;");
   try{
    const row=db.prepare("SELECT hash,budget FROM approval WHERE id=1").get();
    assert.ok(row.hash===beforeHash&&row.budget===1000000&&db.prepare("SELECT count(*) AS n FROM attempts").get().n===0,"Keeper renewal journal changed");
    assert.equal(db.prepare("UPDATE approval SET hash=? WHERE id=1 AND hash=?").run(afterHash,beforeHash).changes,1);
    db.exec("COMMIT");
   }catch(e){db.exec("ROLLBACK");throw e;}
  }finally{db.close();}
  renameSync(temp,approvalPath);syncDir(kd);verifyEmpty(next);
  const out={kind:"HYBRID_H53H_KEEPER_RENEWED",approvalId,expiresAt:next.expiresAt,budgetLamports:1000000,manifestSha,journalAttempts:0,activationAuthorized:false};
  persist(renewReceipt,out);log(out.kind,out);
 }
 if(mode==="reconcile"){await reconcileFunding();return;}
 assert.ok(process.stdin.isTTY,"Interactive approval required");
 if(mode==="renew"){
  await reconcileFunding();const rl=createInterface({input:process.stdin,output:process.stdout});
  try{assert.equal(await rl.question("Renew existing empty keeper lease for 60 minutes, same 0.001 SOL fee cap. Type RENEW_DEVNET_KEEPER_1000000: "),"RENEW_DEVNET_KEEPER_1000000");}finally{rl.close();}
  renew();return;
 }
 phase="quote";
 assert.ok(!existsSync(intentPath)&&!existsSync(receiptPath)&&!existsSync(renewPath)&&!existsSync(renewReceipt),"Existing recovery intent; reconcile only");
 const old=JSON.parse(read(approvalPath));validateApproval(old);assert.equal(old.expiresAt,priorExpires);verifyEmpty(old);
 const before=await state(529750409);assert.equal(before.payer,priorPayer);assert.equal(before.oracle,priorOracle);assert.ok(before.keeper>=11000000&&before.payer-amount-maxFee>=100000000,"Recovery funding floor");
 log("H53H_RECOVERY_QUOTE",{transferLamports:amount,maxFeeLamports:maxFee,oracleAfter:priorOracle+amount,cumulativeOracleCap:1280,oracleReserve:20000000,keeperLeaseMinutes:60,keeperBudgetLamports:1000000,activationAuthorized:false});
 const rl=createInterface({input:process.stdin,output:process.stdout});
 try{assert.equal(await rl.question("Authorize Devnet transfer of 2200000 lamports to oracle plus max 10000 fee and renew unchanged empty keeper lease. Type PREPARE_PILOT_DEVNET_ORACLE_2200000_KEEPER_1000000: "),"PREPARE_PILOT_DEVNET_ORACLE_2200000_KEEPER_1000000");}finally{rl.close();}
 phase="signed-simulation";
 const fresh=await state(before.context);assert.equal(fresh.payer,before.payer);assert.equal(fresh.oracle,before.oracle);
 const block=await c.getLatestBlockhashAndContext({commitment:"confirmed",minContextSlot:fresh.context});assert.ok(block.context.slot>=fresh.context&&safe(block.value.lastValidBlockHeight),"Funding block context");
 const tx=new Transaction({feePayer:payer,recentBlockhash:block.value.blockhash}).add(SystemProgram.transfer({fromPubkey:payer,toPubkey:oracle,lamports:amount}));
 const msg=tx.compileMessage();assert.equal(msg.header.numRequiredSignatures,1);
 const fee=await c.getFeeForMessage(msg,"confirmed");assert.ok(fee.context.slot>=block.context.slot&&safe(fee.value)&&fee.value>0&&fee.value<=maxFee,"Funding fee bound");
 const key=Keypair.fromSecretKey(Uint8Array.from(JSON.parse(read(join(root,"dardo-deployer-keypair.json")))));assert.ok(key.publicKey.equals(payer),"Funding signer mismatch");
 tx.sign(key);const wire=tx.serialize();
 const sim=await c.simulateTransaction(VersionedTransaction.deserialize(wire),{sigVerify:true,commitment:"confirmed",minContextSlot:fee.context.slot,accounts:{encoding:"base64",addresses:[payer.toBase58(),oracle.toBase58()]}});
 assert.ok(sim.context.slot>=fee.context.slot&&sim.value.err===null&&sim.value.accounts?.length===2,"Funding signed simulation");
 assert.equal(sim.value.accounts[0].lamports,priorPayer-amount-fee.value);assert.equal(sim.value.accounts[1].lamports,priorOracle+amount);
 const height=await c.getBlockHeight({commitment:"confirmed",minContextSlot:sim.context.slot});assert.ok(safe(height)&&height<=block.value.lastValidBlockHeight,"Funding block expired");
 const row={kind:"intent",signature:utils.bytes.bs58.encode(tx.signature),messageSha:hash(tx.serializeMessage()),context:sim.context.slot,lastValidBlockHeight:block.value.lastValidBlockHeight,amount,fee:fee.value,payerBefore:priorPayer,oracleBefore:priorOracle};
 phase="funding-intent";persist(intentPath,row);log("H53H_FUNDING_SUBMISSION_INTENT",{signature:row.signature,amount,fee:fee.value});
 try{const s=await c.sendRawTransaction(wire,{skipPreflight:false,maxRetries:0,preflightCommitment:"confirmed",minContextSlot:row.context});if(s!==row.signature)log("H53H_FUNDING_SEND_UNCERTAIN");}catch{log("H53H_FUNDING_SEND_UNCERTAIN");}
 await reconcileFunding();renew();
 log("HYBRID_H53H_RECOVERY_PREPARED",{oracleBalance:23600000,additionalAttempts:360,cumulativeCap:1280,activationAuthorized:false});
}
main().catch(e=>{log("H53H_RECOVERY_BLOCKED",{phase,reason:e instanceof assert.AssertionError?String(e.message).split("\n")[0]:"RPC, artifact or custody mismatch",next:existsSync(intentPath)?"RECONCILE_OR_REVIEW_ONLY":"NO_FUNDING_INTENT",activationAuthorized:false});process.exitCode=1;});
