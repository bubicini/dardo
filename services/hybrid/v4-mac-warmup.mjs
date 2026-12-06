// Mac V4 staged warmup. No owner/keeper execution, no frontend, no catalog.
// The publishing path requires the explicit governance orchestrator.
import {DatabaseSync} from 'node:sqlite';
import {lstatSync,fstatSync,readFileSync} from 'node:fs';
import {dirname,join,isAbsolute} from 'node:path';
import {homedir} from 'node:os';
import {randomBytes} from 'node:crypto';
import {Keypair,PublicKey} from '@solana/web3.js';
import {parseHybridMultivenueManifest} from './manifest.mjs';
import {parseMultivenueOracleApproval,sha256} from './multivenue-oracle-policy.mjs';
import {CLAUDIA_PILOT_MINT} from './v4-single-market-scope.mjs';
import {warmupPermit,recordWarmupPermit,oracleJournalStats,WARMUP_MS,WARMUP_WRITES,TRADING_RESERVE_WRITES} from './v4-local-warmup.mjs';
import {nextScopedOracleDelay} from './v4-cadence.mjs';
import {candidateMultivenueCoder,readHybridSnapshot,hybridRentSizes,discoverHybridCandidates} from './snapshot.mjs';
import {verifyHybridMultivenueDeployment} from './review-gateway.mjs';
import {configHash} from './keeper-execution.mjs';
import {createMultivenueOracle} from './multivenue-oracle.mjs';
import {createOracleDevnetSender} from "./oracle-devnet-sender.mjs";
import {createKeeperDevnetTransport} from './keeper-devnet-transport.mjs';
import {APPROVED} from '../deploy/manifest.mjs';
import {helius,requireCluster,pause} from '../live/runtime.mjs';
import {mainnetRead,compatibility} from '../market-data/source.mjs';
import {readReleaseSourceBatch} from '../live/release-source-batch.mjs';
import {configuredGovernor} from '../market-data/governor.mjs';
import {finitePilotAdmission,finitePilotOpeningReady} from '../market-data/v4-finite-credit.mjs';
const req=(v,m)=>{if(!v)throw Error(m)},safe=n=>Number.isSafeInteger(n)&&n>=0;
const json=v=>JSON.stringify(v,(_,x)=>typeof x==='bigint'?String(x):x);
const emit=(kind,v)=>console.log(json({kind,...v}));
const names={owner:'owner-approval.json',oracle:'oracle-approval.json',keeper:'keeper-approval.json'};
function priv(p,dir=false){const s=lstatSync(p);req((dir?s.isDirectory():s.isFile())&&s.uid===process.getuid()&&(s.mode&511)===(dir?448:384),'Private Mac stage required');return p;}
export function stageFence(root){
 if(process.platform==='linux'&&process.env.CODESPACES==='true'){
  const home=homedir(),custody=join(home,'.dardo-custody'),release=join(custody,'hybrid-multivenue-release-v1');
  req(!process.env.VERCEL&&process.env.DARDO_V4_CODESPACE_LOCKS==='1'&&/^[a-z0-9-]+$/.test(process.env.CODESPACE_NAME??'')&&process.env.DARDO_HYBRID_ORIGIN==='https://'+process.env.CODESPACE_NAME+'-3000.app.github.dev'&&root===join(release,'runtime-v4'),'Explicit original Codespace custody required');
  priv(custody,true);
  for(const [fd,path] of [[9,join(custody,'hybrid-candidate-stage-v1')],[8,join(custody,'hybrid-keeper-runtime-v1')],[6,join(custody,'hybrid-owner-runtime-v1')],[7,release],[5,root]]){
   const a=lstatSync(priv(path,true)),b=fstatSync(fd);
   req(b.isDirectory()&&a.dev===b.dev&&a.ino===b.ino,'Inherited custody lock required');
  }
  const budget='/workspaces/dardo-gate5e/.dardo-data/helius.sqlite';
  req(process.env.DARDO_HELIUS_BUDGET_DB===budget,'Original shared governor required');
  const b=lstatSync(budget);req(b.isFile()&&b.uid===process.getuid(),'Original governor identity required');
  return home;
 }
 req(process.platform==='darwin'&&isAbsolute(root)&&!process.env.CODESPACES&&!process.env.VERCEL,'Local Mac stage required');
 const stage=dirname(dirname(dirname(root)));
 req(root===join(stage,'.dardo-custody','hybrid-multivenue-release-v1','runtime-v4')&&/^stage\.[A-Za-z0-9]{8}$/.test(stage.split('/').at(-1))&&dirname(stage)===join(process.env.HOME,'.dardo-v4-migration'),'Invalid stage path');
 for(const d of [dirname(stage),stage,join(stage,'.dardo-custody'),dirname(root),root])priv(d,true);
 req(process.env.DARDO_HELIUS_BUDGET_DB===join(stage,'helius.sqlite'),'Staged governor required');priv(join(stage,'helius.sqlite'));
 const fd=Number(process.env.DARDO_V4_STAGE_LOCK_FD),a=lstatSync(stage),b=fstatSync(fd);
 req(Number.isSafeInteger(fd)&&fd>2&&b.isDirectory()&&a.dev===b.dev&&a.ino===b.ino,'Inherited stage lock required');
 return stage;
}
function journalState(root,manifest,manifestSha,old,priorHash){
 const dbs=[];function open(n){const db=new DatabaseSync(priv(join(root,n)),{readOnly:true});dbs.push(db);return db;}
 try{
  const o=open('oracle.sqlite'),w=open('owner.sqlite'),k=open('keeper.sqlite'),baseline=oracleJournalStats(o);
  const ownerHash=sha256(json({id:old.owner.id,expiresAt:old.owner.expiresAt,maxAttempts:old.owner.maxAttempts,owners:[...manifest.allowedOwners].sort(),pin:{...manifest.deployment},revision:4,markets:manifest.markets.map(m=>String(m.mint)).sort(),marketPins:manifest.markets.map(m=>json(m)).sort()}));
  req(o.prepare('SELECT hash FROM config').get()?.hash===priorHash&&w.prepare('SELECT hash FROM policy').get()?.hash===ownerHash,'Prior journal identity mismatch');
  const kp=k.prepare('SELECT hash,budget FROM approval WHERE id=1').get();
  req(kp?.hash===configHash(manifest,new PublicKey(APPROVED.keeper),old.keeper)&&kp.budget===old.keeper.budgetLamports,'Keeper journal identity mismatch');
  req(w.prepare('SELECT count(*) n FROM receipts').get().n===0&&k.prepare('SELECT count(*) n FROM attempts').get().n===0&&!o.prepare("SELECT 1 FROM attempts WHERE state IN ('PENDING','CONFIRMED','FAILED') AND signature NOT IN (SELECT signature FROM nonexecuted) LIMIT 1").get(),'No-trade reconciled journals required');
  if(o.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='local_warmup_permits'").get())req(!o.prepare('SELECT 1 FROM local_warmup_permits WHERE prior_hash=?').get(priorHash),'Warmup already authorized for this lease');
  return baseline;
 }finally{for(const db of dbs)db.close();}
}
export async function prepareLocalWarmup(root){
 const stage=stageFence(root),read=n=>readFileSync(priv(join(root,n))),old=JSON.parse(read('operational-plan.json')),mb=read('manifest.json'),idlBytes=read('adaptive_perps.json'),manifestSha=sha256(mb),manifest=parseHybridMultivenueManifest(JSON.parse(mb)),coder=candidateMultivenueCoder(idlBytes);
 req(old.version===1&&Object.entries(names).every(([role,n])=>read(n).equals(Buffer.from(json(old[role])))),'Prior plan mismatch');
 req(old.owner.mode==='devnet-multivenue-owner-execution'&&old.owner.maxAttempts===16&&old.owner.manifestSha===manifestSha&&old.keeper.mode==='devnet-multivenue-keeper-execution'&&old.keeper.budgetLamports===2000000&&old.keeper.manifestSha===manifestSha&&old.keeper.ownerApprovalId===old.owner.id&&old.owner.expiresAt===old.oracle.expiresAt&&old.owner.expiresAt===old.keeper.expiresAt&&old.owner.expiresAt<=Date.now(),'Expired matching V4 lease required');
 const previous=parseMultivenueOracleApproval(old.oracle,manifest,manifestSha,old.owner.id,old.oracle.expiresAt-1);
 req(previous.pilotMint===CLAUDIA_PILOT_MINT&&manifest.markets.length===3&&manifest.markets.every(m=>String(m.primary.publisher)===APPROVED.oracle),'Exact CLAUDIA scope required');
 const priorHash=sha256(json({approval:previous,actor:APPROVED.oracle,deployment:manifest.deployment})),baseline=journalState(root,manifest,manifestSha,old,priorHash);
 const governor=configuredGovernor();
 req(governor&&finitePilotAdmission(governor.status()),'Finite warmup credit headroom required');
 try{
  const rpc=helius('devnet');await requireCluster(rpc);const connection=rpc.connection,pin=await verifyHybridMultivenueDeployment(connection,manifest.deployment);
  const rents=new Map();for(const n of hybridRentSizes)rents.set(n,BigInt(await connection.getMinimumBalanceForRentExemption(n,'confirmed')));
  const markets=[];
  for(const m of manifest.markets){
   const found=await discoverHybridCandidates({connection,coder,registry:m,minContextSlot:pin.context});
   const s=await readHybridSnapshot({connection,coder,rents,registry:m,...found,minContextSlot:Math.max(pin.context,found.minContextSlot??0)});
   const p=previous.markets.find(x=>x.mint===String(m.mint));
   req(s.active&&s.riskV2.evidenceHash===p.evidenceHash&&s.capital===51000000000n&&[s.reserved,s.locked,s.longOi,s.shortOi,s.paired,s.bucketReserved].every(x=>x===0n)&&!s.orders.length&&!s.positions.length&&!s.pairs.length,'Exact flat market and policy identity required');
   markets.push({mint:String(m.mint),slot:s.slot,status:s.oracle.status,sourceCap:s.sourceCap,policyExpiresAtSlot:s.riskV2.expiresAtSlot,policyCurrent:s.riskV2.entryAllowed});
  }
  const balances=await connection.getMultipleAccountsInfoAndContext([new PublicKey(APPROVED.oracle),new PublicKey(APPROVED.keeper)],{commitment:'finalized',minContextSlot:pin.context});
  req(balances.context.slot>=pin.context&&balances.value.length===2&&balances.value.every(x=>safe(x?.lamports)),'Worker balances unavailable');
  const [oracleBalance,keeperBalance]=balances.value.map(x=>x.lamports),budget=governor.status(),issuedAt=Date.now();
  req(keeperBalance>=12000000&&finitePilotAdmission(budget),'Finite headroom required');
  warmupPermit({previous,priorHash,baseline,issuedAt,oracleBalance,creditBaseline:budget.consumed,id:'a'.repeat(64)});
  const files=['manifest.json','adaptive_perps.json','operational-plan.json',...Object.values(names)],hashes=Object.fromEntries(files.map(n=>[n,sha256(read(n))]));
  function unchanged(){try{stageFence(root);return Object.entries(hashes).every(([n,h])=>sha256(read(n))===h);}catch{return false;}}
  return {root,stage,manifest,manifestSha,idlBytes,previous,old,priorHash,baseline,governor,connection,rents,coder,oracleBalance,keeperBalance,markets,preparedAt:issuedAt,unchanged};
 }catch(e){governor.close();throw e;}
}
export function localWarmupOffer(p){
 return {mint:CLAUDIA_PILOT_MINT,markets:p.markets,baseline:p.baseline,maximumAdditionalWrites:WARMUP_WRITES,durationSeconds:WARMUP_MS/1000,reservedForTrading:TRADING_RESERVE_WRITES,remainingAfterMaximum:p.previous.maxWrites-p.baseline.attempts-WARMUP_WRITES,maximumOracleFeeLamports:WARMUP_WRITES*10000,oracleBalance:p.oracleBalance,keeperBalance:p.keeperBalance,creditHeadroom:p.governor.status().remaining,ownerAndKeeperExpired:true,governanceRequired:true,executionAuthorized:false,chainWrites:0};
}
// The callback must complete governance while the publisher remains active.
// No standalone publishing CLI: avoid spending a warmup just to let it go stale.
export async function runLocalWarmup(p,{consent,onActive,signal}){
 req(consent==='WARMUP_AND_RENEW_CLAUDIA_DEVNET_ONLY'&&typeof onActive==='function'&&signal instanceof AbortSignal&&!signal.aborted&&Date.now()-p.preparedAt<60000&&p.unchanged(),'Explicit combined warmup consent required');
 const budget=p.governor.status();req(finitePilotAdmission(budget),'Finite warmup credit headroom required');
 const keyBytes=readFileSync(priv(join(p.stage,'.dardo-custody','dardo-oracle-keypair.json'))),actor=Keypair.fromSecretKey(Uint8Array.from(JSON.parse(keyBytes)));
 req(String(actor.publicKey)===APPROVED.oracle,'Wrong oracle signer');
 const permit=warmupPermit({previous:p.previous,priorHash:p.priorHash,baseline:p.baseline,issuedAt:Date.now(),oracleBalance:p.oracleBalance,creditBaseline:budget.consumed,id:randomBytes(32).toString('hex')});
 let running=true,mainnetCalls=0,action=null,actionError=null,actionResult,actionDone=false,stopReceipts=null;
 const armed=()=>running&&!signal.aborted&&Date.now()<permit.approval.expiresAt&&p.unchanged()&&finitePilotOpeningReady(p.governor.status(),permit.creditBaseline);
 const rpc=mainnetRead(process.env.HELIUS_API_KEY,{take(method,params){if(!armed()||mainnetCalls>=6000)return 'credit_budget';const d=p.governor.take(method,params,1);if(!d)mainnetCalls++;return d;}});
 await rpc('getGenesisHash');
 const pumpGuard=compatibility(rpc,JSON.parse(readFileSync(new URL('../market-data/census-observed-pins.json',import.meta.url),'utf8')));
 const transport=await createKeeperDevnetTransport(p.connection,{assertArmed:armed});
 req(armed(),'Warmup disarmed before journal authorization');
 const db=new DatabaseSync(priv(join(p.root,'oracle.sqlite')));
 try{req(db.prepare('PRAGMA journal_mode').get().journal_mode==='delete','Rollback journal required');db.exec('PRAGMA busy_timeout=1000; PRAGMA synchronous=FULL;');recordWarmupPermit(db,permit,p.previous,p.priorHash,Date.now());}finally{db.close();}
 const oracle=createMultivenueOracle({manifest:p.manifest,idlBytes:p.idlBytes,manifestSha:p.manifestSha,ownerApprovalId:p.old.owner.id,approval:permit.approval,actor,connection:p.connection,readSources:()=>readReleaseSourceBatch({rpc,pumpGuard,mints:[CLAUDIA_PILOT_MINT]}),sendExact:createOracleDevnetSender(p.connection,{assertArmed:armed}),assertArmed:armed,journalPath:join(p.root,'oracle.sqlite'),warmupOnly:true,recoverNonexecuted:true,localWarmup:{permit,previous:p.previous}});
 emit('DARDO_V4_MAC_WARMUP_STARTED',{...localWarmupOffer(p),expiresAt:permit.approval.expiresAt,permitId:permit.id,chainWrites:0});
 try{
  while(armed()&&oracle.status().attempts<permit.approval.maxWrites&&!actionDone){
   const start=Date.now();let results=[];
   try{
    const r=await oracle.tick({signal:AbortSignal.any([signal,AbortSignal.timeout(18000)])});results=r.results;
    emit('DARDO_V4_MAC_WARMUP_TICK',{...r,elapsedSeconds:Math.floor((Date.now()-permit.issuedAt)/1000)});
    const f=r.feeds.find(x=>x.mint===CLAUDIA_PILOT_MINT);
    if(!action&&armed()&&permit.approval.expiresAt-Date.now()>=90000&&f?.status==='Active'&&f.spotFast<=25n&&f.fastSlow<=40n&&f.depth>=5000000000n&&f.age>=2592000n&&f.volatility<=300n&&f.samples>=31&&f.historySeconds>=300&&BigInt(f.latestAgeSeconds)>=0n&&BigInt(f.latestAgeSeconds)<=7n&&['CONFIRMED','FINALIZED'].includes(f.lastIntent)){
     action=Promise.resolve().then(()=>onActive({prepared:p,permit,feed:f,assertArmed:armed})).then(v=>{actionResult=v;actionDone=true;},e=>{actionError=e;actionDone=true;});
    }
   }catch(e){emit('DARDO_V4_MAC_WARMUP_TICK_BLOCKED',{reason:/^[A-Za-z0-9 :_-]{1,100}$/.test(e?.message??'')?e.message:'source-or-publish-unavailable',executionAuthorized:false});}
   if(armed()&&!actionDone)await pause(nextScopedOracleDelay(Date.now()-start,results));
  }
 }finally{
  running=false;
  if(action)await action;
  let receipts=null;
  // Bounded reconciliation, never retransmit. Any unresolved row is preserved.
  for(let i=0;i<20;i++){try{receipts=await oracle.reconcileLocalWarmup();if(!receipts.unresolved)break;}catch{/* bounded read-only reconciliation; preserve unknown rows */}if(i<19)await pause(1500);}
  emit('DARDO_V4_MAC_WARMUP_STOPPED',{journal:oracle.status(),receipts,mainnetCalls,governanceCompleted:actionDone&&!actionError,executionAuthorized:false});
  stopReceipts=receipts;oracle.close();
 }
 if(actionError)throw actionError;
 req(actionDone,'Warmup ended without governance completion');
 req(stopReceipts?.unresolved===0,'Oracle receipts unresolved; reconcile only');
 return actionResult;
}
