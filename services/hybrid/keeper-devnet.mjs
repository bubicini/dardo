// H5.3f1: actual private Devnet keeper, default read-only preflight.
// No activation instruction, no owner trading, no auto-renewal or journal reset.
import assert from "node:assert/strict";
import {readFileSync,lstatSync} from "node:fs";
import {homedir} from "node:os";
import {join} from "node:path";
import {createHash} from "node:crypto";
import {PublicKey,SystemProgram,SYSVAR_CLOCK_PUBKEY,VersionedTransaction} from "@solana/web3.js";
import {APPROVED,CANDIDATE,ROLE_FLOORS} from "../deploy/manifest.mjs";
import {configuredGovernor} from "../market-data/governor.mjs";
import {helius,requireCluster,signer,pause} from "../live/runtime.mjs";
import {AMM} from "../live/pumpswap.mjs";
import {HYBRID_PROGRAM_ID,hybridMarketAccounts} from "../../packages/sdk/hybrid.ts";
import {candidateCoder,assessHybridFeed,discoverHybridCandidates} from "./snapshot.mjs";
import {verifyHybridDeployment,HYBRID_ELF_SHA} from "./review-gateway.mjs";
import {createOracleTransitionGuard} from "./oracle-transition.mjs";
import {parseHybridManifest} from "./manifest.mjs";
import {createKeeperDevnetTransport} from "./keeper-devnet-transport.mjs";
import {createHybridKeeperExecution} from "./keeper-execution.mjs";
import {keeperRetryDecision} from "./keeper-transient.mjs";
import {publishPilotHeartbeat} from "./pilot-health.mjs";
const root=join(homedir(),".dardo-custody"),bootDir=join(root,"hybrid-candidate-stage-v1"),dir=join(root,"hybrid-keeper-runtime-v1");
const pin=Object.freeze({slot:529699715,authority:APPROVED.upgrade,elfLength:1133984,capacity:1133984,elfSha:HYBRID_ELF_SHA});
const mint=new PublicKey(CANDIDATE.mint),market=new PublicKey("6tHufjgeaZdhTvDqSv1aMGBEVz69isf1aEavZqfY8WgB"),actor=new PublicKey(APPROVED.keeper),publisher=new PublicKey(APPROVED.oracle);
const a=hybridMarketAccounts(market,"live"),source=PublicKey.findProgramAddressSync([Buffer.from("source-config"),market.toBuffer()],HYBRID_PROGRAM_ID)[0];
const registry=Object.freeze({mint,mode:"live",pilot:true,primary:{pool:new PublicKey(CANDIDATE.pool),program:AMM,publisher,createdAt:1745173826n}});
const hash=b=>createHash("sha256").update(b).digest("hex"),bi=x=>BigInt(x.toString()),safe=n=>Number.isSafeInteger(n)&&n>=0;
const log=(kind,data={})=>console.log(JSON.stringify({...data,kind},(_,x)=>typeof x==="bigint"?x.toString():x));
function privatePath(p,d=false){const s=lstatSync(p);assert.ok((d?s.isDirectory():s.isFile())&&s.uid===process.getuid()&&(s.mode&511)===(d?448:384),"Keeper custody permissions");}
function privateFile(p,limit){privatePath(p);const b=readFileSync(p);assert.ok(b.length>0&&b.length<=limit,"Keeper private file size");return b;}
const abort=new AbortController();for(const sig of ["SIGINT","SIGTERM"])process.once(sig,()=>abort.abort());
let phase="startup";
async function main(){
 const mode=process.argv[2];assert.ok(["preflight","run","reconcile"].includes(mode)&&process.argv.length===3,"Explicit keeper mode");
 privatePath(root,true);privatePath(bootDir,true);
 const boot=JSON.parse(privateFile(join(bootDir,"bootstrap-finalized.json"),32768));
 assert.equal(boot.finalizedSlot,529705115);assert.equal(boot.master,a.master.toBase58());assert.equal(boot.bucket,a.bucket.toBase58());assert.equal(boot.hybridActivated,false);
 phase="shared-governor";assert.ok(configuredGovernor(),"Shared governor required");
 phase="devnet-genesis";const target=helius("devnet");await requireCluster(target);const c=target.connection;
 const idl=readFileSync(".dardo-data/hybrid-h31-nonfixture/adaptive_perps.json"),coder=candidateCoder(idl);
 phase="deployment-pin";const deployment=mode==="reconcile"?null:await verifyHybridDeployment(c,pin,529705120);
 const guard=createOracleTransitionGuard({allowTransition:true});
 async function state(commitment="confirmed"){
  const {context,value}=await c.getMultipleAccountsInfoAndContext([a.book,a.master,a.bucket,a.policy,source,a.feed,SYSVAR_CLOCK_PUBKEY,actor],{commitment,minContextSlot:deployment.context});
  assert.ok(safe(context.slot)&&context.slot>=deployment.context&&Array.isArray(value)&&value.length===8,"Keeper state context");
  const decode=(name,i,len)=>{const x=value[i];assert.ok(x&&x.owner.equals(HYBRID_PROGRAM_ID)&&!x.executable&&x.data.length===len,"Keeper account identity");return coder.decode(name,x.data);};
  const book=decode("marketBook",0,153),master=decode("hybridMasterVault",1,66),bucket=decode("hybridMarketBucket",2,147),policy=value[3]===null?null:decode("hybridRiskPolicy",3,102),src=decode("sourceConfig",4,147),feed=decode("priceFeed",5,2256);
  assert.ok(book.market.equals(market)&&book.config.equals(a.config)&&master.config.equals(a.config)&&bucket.master.equals(a.master)&&bucket.market.equals(market)&&(!policy||policy.bucket.equals(a.bucket)),"Keeper market identity");
  const route=guard({book,master,bucket,policy});
  assert.ok(src.market.equals(market)&&src.pool.equals(registry.primary.pool)&&src.sourceProgram.equals(AMM)&&src.publisher.equals(publisher)&&bi(src.createdAt)===registry.primary.createdAt&&src.version===1&&"mainnet" in src.network&&feed.market.equals(market)&&feed.source.equals(source)&&feed.publisher.equals(publisher)&&bi(feed.sourceCreatedAt)===registry.primary.createdAt,"Keeper source identity");
  const clock=value[6];assert.ok(clock&&clock.owner.toBase58()==="Sysvar1111111111111111111111111111111111111"&&!clock.executable&&clock.data.length===40,"Keeper Clock");
  const slot=clock.data.readBigUInt64LE(0),now=clock.data.readBigInt64LE(32);assert.ok(slot<=BigInt(context.slot)&&BigInt(context.slot)-slot<=32n&&now>0n,"Keeper Clock context");
  const wallet=value[7];assert.ok(wallet&&wallet.owner.equals(SystemProgram.programId)&&!wallet.executable&&wallet.data.length===0&&safe(wallet.lamports),"Keeper wallet");
  return {...route,context:context.slot,balance:wallet.lamports,assessment:assessHybridFeed(feed,now)};
 }
 // Preflight is read-only even if the keeper key is present. It verifies its
 // public identity without signing; no approval or journal creation.
 let key=null,first=null,counts=null;
 if(mode!=="reconcile"){
  phase="keeper-signer";privatePath(join(root,"dardo-keeper-keypair.json"));key=await signer("keeper");assert.ok(key.publicKey.equals(actor));
  phase="route-state";first=await state(mode==="run"?"finalized":"confirmed");
  phase="candidate-scan";const scans=await discoverHybridCandidates({connection:c,coder,registry,minContextSlot:first.context});
  counts={orders:scans.orders.length,positions:scans.positions.length,pairs:scans.pairs.length};
  if(!first.hybridActivated)assert.ok(Object.values(counts).every(n=>n===0),"Unexpected inactive candidates");
 }
 if(mode==="preflight"){
  assert.ok(first.balance>=ROLE_FLOORS.keeper+20000,"Keeper fee headroom");
  await createKeeperDevnetTransport(c);
  log("HYBRID_H53F1_KEEPER_DEVNET_PREFLIGHT_PASS",{...first,counts,discoveryComplete:false,deployment,keeper:APPROVED.keeper,executionAuthorized:false});return;
 }
 // Actual worker mode needs an independently reviewed private manifest and
 // immutable approval. These files are deliberately not auto-provisioned.
 phase="private-manifest";privatePath(dir,true);
 const manifestPath=join(dir,"manifest.json"),approvalPath=join(dir,"approval.json"),journalPath=join(dir,"keeper.sqlite");
 const manifestBytes=privateFile(manifestPath,32768),approvalBytes=privateFile(approvalPath,4096),manifest=parseHybridManifest(JSON.parse(manifestBytes)),raw=JSON.parse(approvalBytes);
 assert.deepEqual(manifest.deployment,pin);assert.equal(manifest.markets.length,1);
 const m=manifest.markets[0];assert.ok(m.mint.equals(mint)&&m.mode==="live"&&m.pilot&&m.primary.pool.equals(registry.primary.pool)&&m.primary.program.equals(AMM)&&m.primary.publisher.equals(publisher)&&m.primary.createdAt===registry.primary.createdAt,"Keeper manifest pin");
 assert.ok(Object.keys(raw).sort().join(",")==="budgetLamports,expiresAt,id,manifestSha,mode"&&raw.mode==="devnet-keeper-execution"&&raw.manifestSha===hash(manifestBytes)&&safe(raw.budgetLamports)&&raw.budgetLamports>=20000&&raw.budgetLamports<=1000000,"Keeper approval binding");
 const approval={id:raw.id,expiresAt:raw.expiresAt,budgetLamports:raw.budgetLamports,mode:raw.mode};
 const armed=()=>{try{return mode==="run"&&Date.now()<approval.expiresAt&&!abort.signal.aborted&&hash(privateFile(manifestPath,32768))===hash(manifestBytes)&&hash(privateFile(approvalPath,4096))===hash(approvalBytes);}catch{return false;}};
 if(mode==="run"){
  assert.ok(first.hybridActivated&&armed()&&first.balance>=ROLE_FLOORS.keeper+approval.budgetLamports,"Keeper not armed, activated or funded");
 }
 phase="transport";const t=await createKeeperDevnetTransport(c,{assertArmed:armed});
 const signWire=async wire=>{
  assert.ok(key&&armed(),"Keeper disarmed");
  const tx=VersionedTransaction.deserialize(wire);tx.sign([key]);return tx.serialize();
 };
 // Journal must have been explicitly provisioned, never recreate a missing journal.
 phase="journal";privatePath(journalPath);
 const execution=createHybridKeeperExecution({manifest,idlBytes:idl,actor,signWire,connectionFor:t.connectionFor,sendExact:t.sendExact,assertArmed:armed,approval,journalPath,createJournal:false});
 try{
  if(mode==="reconcile"){
   if(execution.status().pending)log("H53F1_KEEPER_RECONCILIATION",await execution.tick());
   else log("H53F1_KEEPER_RECONCILIATION",{pending:false});
   return;
  }
  phase="worker";log("H53F1_KEEPER_RUNNING",{context:first.context,approvalId:approval.id,budgetLamports:approval.budgetLamports,expiresAt:approval.expiresAt,hybridActivated:true});
  const deadline=Math.min(Date.now()+15*60000,approval.expiresAt);
  let consecutive=0,total=0,cycles=0,stopReason="window-ended";
  while(!abort.signal.aborted&&Date.now()<deadline){
   const before=execution.status();
   try{
    const report=await execution.tick({signal:abort.signal});const journal=execution.status();
    cycles++;consecutive=0;publishPilotHeartbeat("keeper",{active:armed(),deadline,pending:journal.pending!==null,remainingFees:journal.budgetLamports-journal.reserved});log("H53F1_KEEPER_TICK",{cycle:cycles,report,journal});
    if(report.reconciliation?.state==="EXPIRED_UNRESOLVED"){stopReason="expired-unresolved";break;}
   }catch(error){
    const after=execution.status(),decision=keeperRetryDecision({error,before,after,armed:armed(),aborted:abort.signal.aborted,consecutive,total});
    if(abort.signal.aborted){stopReason="operator-stop";break;}
    if(!decision.retry||Date.now()>=deadline){
     log("H53F1_KEEPER_CYCLE_BLOCKED",{reason:decision.reason,journal:after,cycles,consecutive,total});
     throw error;
    }
    consecutive++;total++;log("H53F1_KEEPER_TRANSIENT_RETRY",{reason:decision.reason,cycles,consecutive,total,journal:after});
    await pause(Math.min(5000,1000*consecutive));continue;
   }
   await pause(5000);
  }
  if(abort.signal.aborted)stopReason="operator-stop";
  publishPilotHeartbeat("keeper",{active:false,deadline,pending:execution.status().pending!==null,remainingFees:0});
  log("H53F1_KEEPER_STOPPED",{reason:stopReason,cycles,totalRecoveries:total,journal:execution.status()});
 }finally{execution.close();}
}
main().catch(()=>{log("H53F1_KEEPER_BLOCKED",{phase,next:"REVIEW_OR_RECONCILE_ONLY",executionAuthorized:false});process.exitCode=1;});
