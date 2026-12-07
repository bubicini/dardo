// Explicit private V4 worker service. No deployment, activation, funding or auto-renewal.
import {lstatSync,openSync,fstatSync,readFileSync,closeSync,constants,existsSync} from "node:fs";
import {join,isAbsolute} from "node:path";
import {createInterface} from "node:readline/promises";
import {homedir} from "node:os";
import {VersionedTransaction} from "@solana/web3.js";
import {configuredGovernor} from "../market-data/governor.mjs";
import {finitePilotOpeningReady} from "../market-data/v4-finite-credit.mjs";
import {nextScopedOracleDelay} from "./v4-cadence.mjs";
import {mainnetRead,compatibility} from "../market-data/source.mjs";
import {DLMM} from "../live/meteora-observation.mjs";
import {readReleaseSourceBatch,DLMM_REVISION} from "../live/release-source-batch.mjs";
import {helius,requireCluster,signer} from "../live/runtime.mjs";
import {runWorkerPair,waitWorker,keeperOpeningSnapshotAllowed,keeperReadinessRows} from "./worker-supervision.mjs";
import {parseHybridMultivenueManifest} from "./manifest.mjs";
import {parseMultivenueOracleApproval,sha256} from "./multivenue-oracle-policy.mjs";
import {openMultivenueOwnerSubmission} from "./owner-submission.mjs";
import {createMultivenueOracle} from "./multivenue-oracle.mjs";
import {createHybridMultivenueKeeperExecution} from "./keeper-execution.mjs";
import {createOracleDevnetSender} from "./oracle-devnet-sender.mjs";
import {createKeeperDevnetTransport} from "./keeper-devnet-transport.mjs";
import {candidateMultivenueCoder,readHybridSnapshot,hybridRentSizes} from "./snapshot.mjs";
import {verifyHybridMultivenueDeployment} from "./review-gateway.mjs";
import {writeMultivenueHealth} from "./multivenue-health-writer.mjs";
import {createMultivenueReadiness} from "./multivenue-readiness.mjs";
import {oracleMarketScope,scopeOracleHealth} from "./v4-single-market-scope.mjs";
const oracleFailureReason=e=>{const m=String(e?.message??"");return /rate_budget|credit_budget|oracle-fee-context-behind|oracle-blockhash-context-behind|Oracle journal\/feed divergence|Oracle finality backlog|Oracle transaction rejected/.exec(m)?.[0]??"source-or-publish-unavailable";};
const req=(x,m)=>{if(!x)throw Error(m)},safe=x=>Number.isSafeInteger(x)&&x>0,hex=x=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x)&&!/^0+$/.test(x);
const exact=(x,fields)=>x&&Object.keys(x).sort().join(",")===fields.split(",").sort().join(",");
const log=(kind,data={})=>console.log(JSON.stringify({kind,...data},(_,v)=>typeof v==="bigint"?String(v):v));
const abort=new AbortController();for(const sig of ["SIGINT","SIGTERM"])process.once(sig,()=>abort.abort());
function privateDir(path){req(isAbsolute(path),"Absolute private worker directory required");const s=lstatSync(path);req(s.isDirectory()&&(s.mode&0o077)===0&&s.uid===process.getuid(),"Private worker directory required");}
function privateFile(path,limit=262144){const fd=openSync(path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);try{const s=fstatSync(fd);req(s.isFile()&&(s.mode&0o077)===0&&s.uid===process.getuid()&&s.size>0&&s.size<=limit,"Private worker artifact required");const bytes=readFileSync(fd);req(bytes.length===s.size,"Artifact changed");return bytes;}finally{closeSync(fd);}}
let phase="startup",governor;
async function main(){
 const mode=process.argv[2],root=process.env.DARDO_HYBRID_MULTIVENUE_HEALTH;
 req(process.argv.length===3&&["--init-journals","--run","--run-prepared"].includes(mode)&&root,"Explicit worker mode and directory required");
 privateDir(root);privateDir(join(homedir(),".dardo-custody"));
 const paths={manifest:join(root,"manifest.json"),owner:join(root,"owner-approval.json"),oracle:join(root,"oracle-approval.json"),keeper:join(root,"keeper-approval.json"),idl:join(root,"adaptive_perps.json")};
 const limits={manifest:262144,owner:4096,oracle:32768,keeper:4096,idl:1048576};
 const files=Object.fromEntries(Object.entries(paths).map(([k,p])=>[k,privateFile(p,limits[k])]));
 const hashes=Object.fromEntries(Object.entries(files).map(([k,b])=>[k,sha256(b)]));
 const manifest=parseHybridMultivenueManifest(JSON.parse(files.manifest)),coder=candidateMultivenueCoder(files.idl);
 const owner=JSON.parse(files.owner),rawOracle=JSON.parse(files.oracle),rawKeeper=JSON.parse(files.keeper),now=Date.now();
 req(exact(owner,"mode,manifestSha,id,expiresAt,maxAttempts,journalPath,origin")&&owner.mode==="devnet-multivenue-owner-execution"&&owner.manifestSha===hashes.manifest&&hex(owner.id)&&safe(owner.expiresAt)&&owner.expiresAt>now&&owner.expiresAt<=now+3600000&&safe(owner.maxAttempts)&&owner.maxAttempts<=64&&owner.journalPath===join(root,"owner.sqlite"),"Owner lease mismatch");
 const oracleApproval=parseMultivenueOracleApproval(rawOracle,manifest,hashes.manifest,owner.id,now);
 const activeMarkets=oracleMarketScope(manifest,oracleApproval);
 req(exact(rawKeeper,"mode,manifestSha,ownerApprovalId,id,expiresAt,budgetLamports")&&rawKeeper.mode==="devnet-multivenue-keeper-execution"&&rawKeeper.manifestSha===hashes.manifest&&rawKeeper.ownerApprovalId===owner.id&&hex(rawKeeper.id)&&safe(rawKeeper.expiresAt)&&rawKeeper.expiresAt>now&&rawKeeper.expiresAt<=now+3600000&&safe(rawKeeper.budgetLamports)&&rawKeeper.budgetLamports>=40000&&rawKeeper.budgetLamports<=10000000,"Keeper lease mismatch");
 const approval={id:rawKeeper.id,mode:rawKeeper.mode,expiresAt:rawKeeper.expiresAt,budgetLamports:rawKeeper.budgetLamports},deadline=Math.min(owner.expiresAt,oracleApproval.expiresAt,approval.expiresAt);
 const armed=()=>{try{return !abort.signal.aborted&&Date.now()<deadline&&Object.entries(paths).every(([k,p])=>sha256(privateFile(p,limits[k]))===hashes[k]);}catch{return false;}};
 req(armed(),"Worker disarmed");req(process.env.DARDO_HELIUS_BUDGET_DB&&lstatSync(process.env.DARDO_HELIUS_BUDGET_DB).isFile(),"Existing shared governor required");
 governor=configuredGovernor();req(governor&&process.env.HELIUS_API_KEY,"Helius configuration required");
 const finiteOpeningReady=()=>{try{return !Object.hasOwn(oracleApproval,"pilotMint")||finitePilotOpeningReady(governor.status(),oracleApproval.pilotCreditBaseline);}catch{return false;}};
 req(finiteOpeningReady(),"Finite pilot opening budget unavailable");
 phase="devnet";const target=helius("devnet");await requireCluster(target);const connection=target.connection;
 const verified=await verifyHybridMultivenueDeployment(connection,manifest.deployment);
 phase="custody";for(const role of ["oracle","keeper"])privateFile(join(homedir(),".dardo-custody","dardo-"+role+"-keypair.json"),4096);
 const oracleKey=await signer("oracle"),keeperKey=await signer("keeper");
 req(!oracleKey.publicKey.equals(keeperKey.publicKey)&&manifest.markets.every(m=>m.primary.publisher.equals(oracleKey.publicKey)),"Worker signer mismatch");
 const balances=await connection.getMultipleAccountsInfoAndContext([oracleKey.publicKey,keeperKey.publicKey],{commitment:"confirmed",minContextSlot:verified.context});
 req(balances.value[0]?.lamports>=20030000&&balances.value[1]?.lamports>=10000000+approval.budgetLamports,"Insufficient worker fee headroom");
 phase="mainnet";let calls=0;
 const rpc=mainnetRead(process.env.HELIUS_API_KEY,{take(method,params){if(calls>=15000||!armed())return "credit_budget";const deny=governor.take(method,params,1);if(!deny)calls++;return deny;}});
 await rpc("getGenesisHash");
 const pumpGuard=compatibility(rpc,JSON.parse(readFileSync(new URL("../market-data/census-observed-pins.json",import.meta.url),"utf8"))),dlmmGuard=compatibility(rpc,{[String(DLMM)]:DLMM_REVISION},Date.now,[DLMM],true);
 const t=await createKeeperDevnetTransport(connection,{assertArmed:armed});
 const op=join(root,"oracle.sqlite"),kp=join(root,"keeper.sqlite"),wp=join(root,"owner.sqlite"),create=mode==="--init-journals";
 if(create)req(!existsSync(op)&&!existsSync(kp)&&!existsSync(wp),"Existing journals must not be reset");
 else req(existsSync(op)&&existsSync(kp)&&existsSync(wp),"Initialize journals explicitly first");
 log("DARDO_MULTIVENUE_WORKER_PLAN",{mode,markets:manifest.markets.map(m=>String(m.mint)),oracleMints:activeMarkets.map(m=>String(m.mint)),oracleMaxWrites:oracleApproval.maxWrites,oracleFeeBudget:oracleApproval.budgetLamports,keeperFeeBudget:approval.budgetLamports,expiresAt:deadline,devnetOnly:true,unverifiedEconomicsAcknowledged:true});
 if(mode==="--run-prepared"){
  const plan=JSON.parse(privateFile(join(root,"operational-plan.json"),32768));
  req(plan.owner.id===owner.id&&sha256(Buffer.from(JSON.stringify(plan.owner)))===hashes.owner&&sha256(Buffer.from(JSON.stringify(plan.oracle)))===hashes.oracle&&sha256(Buffer.from(JSON.stringify(plan.keeper)))===hashes.keeper,"Prepared operator approval mismatch");
 }else{
  req(process.stdin.isTTY,"Interactive operator approval required");const rl=createInterface({input:process.stdin,output:process.stdout});
  const word=create?"INITIALIZE_V4_WORKER_JOURNALS":"RUN_V4_DEVNET_WORKERS";
  try{req(await rl.question("Type "+word+": ")===word,"Approval declined");}finally{rl.close();}
 }
 phase="journals";
 const oracle=createMultivenueOracle({manifest,idlBytes:files.idl,manifestSha:hashes.manifest,ownerApprovalId:owner.id,approval:rawOracle,actor:oracleKey,connection,readSources:()=>readReleaseSourceBatch({rpc,pumpGuard,dlmmCapture:{fingerprint:()=>dlmmGuard.check()},mints:activeMarkets.map(m=>String(m.mint))}),sendExact:createOracleDevnetSender(connection,{assertArmed:armed}),assertArmed:armed,journalPath:op,createJournal:create,recoverNonexecuted:mode==="--run-prepared"});
 let keeper;
 try{
  const remaining=oracleApproval.budgetLamports-oracle.status().fees;req(remaining>=0&&balances.value[0]?.lamports>=20000000+remaining,"Oracle remaining budget exceeds wallet headroom");
  keeper=createHybridMultivenueKeeperExecution({manifest,idlBytes:files.idl,actor:keeperKey.publicKey,signWire:async wire=>{req(armed(),"Keeper disarmed");const tx=VersionedTransaction.deserialize(wire);tx.sign([keeperKey]);return tx.serialize();},connectionFor:t.connectionFor,sendExact:t.sendExact,assertArmed:armed,approval,journalPath:kp,createJournal:create});
  if(create){const ownerJournal=openMultivenueOwnerSubmission({manifest,path:wp,create:true,approval:{id:owner.id,expiresAt:owner.expiresAt,maxAttempts:owner.maxAttempts},assertArmed:armed,assertOpeningReady:()=>false,sendExact:async()=>{throw Error("Initialization cannot send");}});ownerJournal.close();log("DARDO_MULTIVENUE_WORKER_JOURNALS_READY",{chainWrites:0});return;}
  phase="workers";
  const common={root,manifestSha:hashes.manifest,approvalId:owner.id,deploymentSha:manifest.deployment.elfSha,expiresAt:deadline},empty=oracleApproval.markets.map(m=>({mint:m.mint,evidenceHash:m.evidenceHash,ready:false}));
  const ready=createMultivenueReadiness(common);let previousReady="";
  const write=(role,markets)=>{
   const scoped=role==="oracle"?scopeOracleHealth(manifest,oracleApproval,markets):markets;
   writeMultivenueHealth({...common,role,markets:!abort.signal.aborted&&Date.now()+180000<deadline&&(role!=="oracle"||finiteOpeningReady())?scoped:scoped.map(m=>({...m,ready:false}))});
   const mints=empty.filter(m=>ready(m.mint,m.evidenceHash)).map(m=>m.mint),key=mints.join(",");
   if(key!==previousReady){previousReady=key;log("DARDO_V4_RUNTIME_READINESS",{readyMints:mints,expiresAt:deadline,openingsReady:mints.length>0,devnetOnly:true});}
  };
  const keeperHealth=new Map(),rents=new Map(await Promise.all(hybridRentSizes.map(async n=>[n,BigInt(await connection.getMinimumBalanceForRentExemption(n,"confirmed"))])));
  write("oracle",empty);write("keeper",empty);
  const warmupStarted=Date.now();let warmupCheckpoint=false,everReady=false,lastWarmupMarkets=empty;
  const runOracle=async()=>{while(armed()){
   const start=Date.now();let recovery=true,results=[];
   try{const r=await oracle.tick({signal:AbortSignal.any([abort.signal,AbortSignal.timeout(18000)])});write("oracle",r.markets);log("DARDO_V4_ORACLE_TICK",{...r,tickMillis:Date.now()-start,elapsedSeconds:Math.floor((Date.now()-warmupStarted)/1000)});results=r.results;recovery=r.results.some(x=>x.state!=="submitted");
    lastWarmupMarkets=r.markets;everReady ||= r.markets.some(m=>ready(m.mint,m.evidenceHash));}
   catch(e){write("oracle",empty);log("DARDO_V4_ORACLE_BLOCKED",{reason:oracleFailureReason(e)});if(!armed())break;}
   if(!warmupCheckpoint&&Date.now()-warmupStarted>=480000){warmupCheckpoint=true;log("DARDO_V4_WARMUP_CHECKPOINT",{everReady,readyMints:lastWarmupMarkets.filter(m=>ready(m.mint,m.evidenceHash)).map(m=>m.mint),lastSuccessfulAssessment:lastWarmupMarkets,journal:oracle.status(),executionAuthorized:false});}
   // Aim inside the on-chain 5–10s interval, not exactly at its lower edge.
   // Early source snapshots, pending intents and local denials get an earlier
   // fresh read; publish still checks source timestamp, slot and journal.
   if(armed())await waitWorker(activeMarkets.length===1?nextScopedOracleDelay(Date.now()-start,results):Math.max(1000,(recovery?2500:6500)-(Date.now()-start)),abort.signal);
  }};
  const runKeeper=async()=>{while(armed()){
   try{
    const report=await keeper.tick({signal:abort.signal}),j=keeper.status();
    const openingHealthAllowed=()=>keeperOpeningSnapshotAllowed({now:Date.now(),deadline,journal:j,openingBudgetReady:finiteOpeningReady(),aborted:abort.signal.aborted});
    // The protective tick always runs under the original lease. These are
    // additional reads for NEW openings, not part of settlement eligibility.
    if(report.reconciliation||!openingHealthAllowed())keeperHealth.clear();
    if(report.mint&&openingHealthAllowed()){
     const m=manifest.markets.find(x=>String(x.mint)===report.mint),p=oracleApproval.markets.find(x=>x.mint===report.mint);
     // The keeper still scans and protects every registered market. Only the
     // extra opening-readiness snapshot is unnecessary for fenced markets.
     if(m&&p&&activeMarkets.some(x=>String(x.mint)===p.mint)){
      const pin=await verifyHybridMultivenueDeployment(connection,manifest.deployment);
      const s=await readHybridSnapshot({connection,coder,rents,registry:m,owner:keeperKey.publicKey,minContextSlot:pin.context});
      keeperHealth.set(p.mint,{mint:p.mint,evidenceHash:p.evidenceHash,at:Date.now(),ready:s.active&&s.riskV2.entryAllowed===true&&s.riskV2.evidenceHash===p.evidenceHash&&s.walletSol>=10020000n});
     }
    }
    const rows=keeperReadinessRows(empty,keeperHealth,Date.now(),openingHealthAllowed());
    write("keeper",rows);log("DARDO_V4_KEEPER_TICK",{report,journal:j});
   }catch{keeperHealth.clear();write("keeper",empty);log("DARDO_V4_KEEPER_BLOCKED",{reason:"keeper-unavailable"});}
   if(armed())await waitWorker(2000,abort.signal);
  }};
  await runWorkerPair({controller:abort,runOracle,runKeeper,clearOracle:()=>write("oracle",empty),clearKeeper:()=>write("keeper",empty)});
  log("DARDO_MULTIVENUE_WORKERS_STOPPED",{oracle:oracle.status(),keeper:keeper.status(),mainnetCalls:calls});
 }finally{keeper?.close();oracle.close();}
}
main().catch(e=>{log("DARDO_MULTIVENUE_WORKERS_BLOCKED",{phase,reason:/^[A-Za-z0-9 :_-]{1,120}$/.test(e?.message??"")?e.message:"worker-or-custody-unavailable",executionAuthorized:false});process.exitCode=1;}).finally(()=>governor?.close());
