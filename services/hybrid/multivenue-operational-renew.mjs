// One explicit expired or stopped-flat V4 lease transition. No signer, chain writes, budget reset,
// or automatic extension. Caller holds all private supervisor custody locks.
import {DatabaseSync} from "node:sqlite";
import {lstatSync,readFileSync,openSync,closeSync,writeFileSync,fsyncSync,renameSync,existsSync} from "node:fs";
import {join} from "node:path";
import {homedir} from "node:os";
import {randomBytes} from "node:crypto";
import {createInterface} from "node:readline/promises";
import {PublicKey} from "@solana/web3.js";
import {parseHybridMultivenueManifest} from "./manifest.mjs";
import {parseMultivenueOracleApproval,sha256} from "./multivenue-oracle-policy.mjs";
import {configHash} from "./keeper-execution.mjs";
import {verifyHybridMultivenueDeployment} from "./review-gateway.mjs";
import {candidateMultivenueCoder,readHybridSnapshot,hybridRentSizes,discoverHybridCandidates} from "./snapshot.mjs";
import {helius,requireCluster} from "../live/runtime.mjs";
import {configuredGovernor} from "../market-data/governor.mjs";
import {APPROVED} from "../deploy/manifest.mjs";
import {CLAUDIA_PILOT_MINT,oracleMarketScope} from "./v4-single-market-scope.mjs";
import {planV4SingleMarket,v4CumulativeCap,V4_EXTENDED_CUMULATIVE_CAP} from "../market-data/v4-pilot-budget.mjs";
import {finitePilotAdmission,FINITE_OPENING_CREDITS,FINITE_ADMISSION_HEADROOM,FINITE_PROTECTIVE_HEADROOM} from "../market-data/v4-finite-credit.mjs";
import {readGovernanceIntent,reconcileGovernanceIntent} from "./v4-governance-intent.mjs";
import {verifiedPolicyReader} from "./v4-mac-governance.mjs";
import {stageFence} from "./v4-mac-warmup.mjs";
import {assertGovernanceTransitionMarket} from "./v4-governance-transition.mjs";
import {verifySettledOwnerReceipts,assertFlatRenewalCapital} from "./v4-settled-resume.mjs";
const req=(v,m)=>{if(!v)throw Error(m)},safe=v=>Number.isSafeInteger(v)&&v>=0;
const json=v=>JSON.stringify(v,(_,x)=>typeof x==="bigint"?String(x):x);
const emit=(kind,v)=>console.log(json({kind,...v}));
const root=join(homedir(),".dardo-custody","hybrid-multivenue-release-v1","runtime-v4");
const names={oracle:"oracle-approval.json",owner:"owner-approval.json",keeper:"keeper-approval.json"};
function priv(p,dir=false){const s=lstatSync(p);req((dir?s.isDirectory():s.isFile())&&s.uid===process.getuid()&&(s.mode&511)===(dir?448:384),"Private custody permissions");return p;}
const bytes=n=>readFileSync(priv(join(root,n))),read=n=>JSON.parse(bytes(n));
function syncDir(){const fd=openSync(root,"r");try{fsyncSync(fd);}finally{closeSync(fd);}}
function save(n,v){const fd=openSync(join(root,n),"wx",0o600);try{writeFileSync(fd,json(v));fsyncSync(fd);}finally{closeSync(fd);}syncDir();}
function replace(n,v){const tmp=n+"-"+randomBytes(8).toString("hex")+".tmp";save(tmp,v);renameSync(join(root,tmp),join(root,n));syncDir();}
const lease=x=>({id:x.id,expiresAt:x.expiresAt,maxAttempts:x.maxAttempts});
const keeperLease=x=>({id:x.id,mode:x.mode,expiresAt:x.expiresAt,budgetLamports:x.budgetLamports});
function hashes(plan,manifest,manifestSha){
 const a=parseMultivenueOracleApproval(plan.oracle,manifest,manifestSha,plan.owner.id,plan.oracle.expiresAt-1);
 const o=lease(plan.owner),k=keeperLease(plan.keeper);
 const marketPins=manifest.markets.map(m=>json(m)).sort();
 return {
  oracle:sha256(json({approval:a,actor:APPROVED.oracle,deployment:manifest.deployment})),
  owner:sha256(json({id:o.id,expiresAt:o.expiresAt,maxAttempts:o.maxAttempts,owners:[...manifest.allowedOwners].sort(),pin:{...manifest.deployment},revision:4,markets:manifest.markets.map(m=>String(m.mint)).sort(),marketPins})),
  keeper:configHash(manifest,new PublicKey(APPROVED.keeper),k)
 };
}
let governor,db,phase="preflight";
async function main(){
 const resumeScoped=process.argv.length===3&&process.argv[2]==="--resume-claudia";
 const replaceStopped=resumeScoped||process.argv.length===3&&process.argv[2]==="--replace-stopped";
 const afterGovernance=process.argv.length===3&&process.argv[2]==="--after-governance";
 const singleMarket=process.argv.length===3&&(process.argv[2]==="--single-market"||afterGovernance||resumeScoped);
 req((process.argv.length===2||replaceStopped||singleMarket)&&process.stdin.isTTY&&process.env.DARDO_HYBRID_MULTIVENUE_HEALTH===root,"Interactive private renewal required");
 priv(root,true);
 if(afterGovernance||resumeScoped)stageFence(root);
 const origin=process.env.DARDO_HYBRID_ORIGIN;
 req(process.env.CODESPACES==="true"&&/^[a-z0-9-]+$/.test(process.env.CODESPACE_NAME??"")&&origin==="https://"+process.env.CODESPACE_NAME+"-3000.app.github.dev","Private Codespaces origin required");
 const mb=bytes("manifest.json"),manifestSha=sha256(mb),manifest=parseHybridMultivenueManifest(JSON.parse(mb)),coder=candidateMultivenueCoder(bytes("adaptive_perps.json"));
 const old=read("operational-plan.json");
 req(old.version===1&&Object.entries(names).every(([role,n])=>bytes(n).equals(Buffer.from(json(old[role])))),"Prior approval mismatch; inspect preserved renewal record");
 req(old.owner.origin===origin&&old.owner.mode==="devnet-multivenue-owner-execution"&&old.owner.manifestSha===manifestSha&&old.owner.journalPath===join(root,"owner.sqlite")&&old.owner.maxAttempts===16&&old.keeper.mode==="devnet-multivenue-keeper-execution"&&old.keeper.manifestSha===manifestSha&&old.keeper.ownerApprovalId===old.owner.id&&old.keeper.budgetLamports===2000000&&old.oracle.expiresAt===old.owner.expiresAt&&old.owner.expiresAt===old.keeper.expiresAt&&(replaceStopped||old.owner.expiresAt<=Date.now()),"Expired or explicitly stopped matching V4 approval required");
 req(manifest.markets.length===3&&manifest.markets.every(m=>String(m.primary.publisher)===APPROVED.oracle),"Approved worker scope required");
 req(singleMarket||!Object.hasOwn(old.oracle,"pilotMint"),"Scoped lease requires explicit single-market renewal");
 if(singleMarket)oracleMarketScope(manifest,{pilotMint:CLAUDIA_PILOT_MINT});
 if(resumeScoped)req(old.oracle.pilotMint===CLAUDIA_PILOT_MINT,"Previously scoped CLAUDIA lease required");
 const record="renewal-"+old.owner.id+".json";
 req(!existsSync(join(root,record)),"Existing renewal record; manual recovery required, do not reset");
 const previous=hashes(old,manifest,manifestSha);
 phase="journals";
 db=new DatabaseSync(priv(join(root,"oracle.sqlite")));
 db.prepare("ATTACH DATABASE ? AS ownerdb").run(priv(join(root,"owner.sqlite")));
 db.prepare("ATTACH DATABASE ? AS keeperdb").run(priv(join(root,"keeper.sqlite")));
 db.exec("PRAGMA busy_timeout=1000;");
 for(const schema of ["main","ownerdb","keeperdb"]){
  req(db.prepare("PRAGMA "+schema+".journal_mode").get().journal_mode==="delete","Rollback journal mode required");
  db.exec("PRAGMA "+schema+".synchronous=FULL");
 }
 function stats(){
  const o=db.prepare("SELECT count(*) attempts,coalesce(sum(fee),0) fees FROM main.attempts").get(),w=db.prepare("SELECT count(*) attempts FROM ownerdb.receipts").get(),k=db.prepare("SELECT count(*) attempts,coalesce(sum(reserved),0) reserved FROM keeperdb.attempts").get();
  req(!db.prepare("SELECT 1 FROM main.attempts WHERE state IN ('PENDING','CONFIRMED','FAILED') AND signature NOT IN (SELECT signature FROM main.nonexecuted) LIMIT 1").get()&&!db.prepare("SELECT 1 FROM ownerdb.receipts WHERE state='PENDING' LIMIT 1").get()&&!db.prepare("SELECT 1 FROM keeperdb.attempts WHERE state='PENDING' LIMIT 1").get(),"Unresolved journal rows");
  req(safe(o.attempts)&&o.fees===o.attempts*10000&&o.attempts<=old.oracle.maxWrites&&o.fees<=old.oracle.budgetLamports&&(resumeScoped?safe(w.attempts)&&w.attempts<=old.owner.maxAttempts-6:w.attempts===0)&&k.attempts===0&&k.reserved===0,"Bounded settled-owner renewal only");
  return {oracle:o,owner:w,keeper:k};
 }
 function verifyPrevious(){
  req(db.prepare("SELECT hash FROM main.config").get()?.hash===previous.oracle&&db.prepare("SELECT hash FROM ownerdb.policy").get()?.hash===previous.owner,"Prior journal hash mismatch");
  const k=db.prepare("SELECT hash,budget FROM keeperdb.approval WHERE id=1").get();
  req(k?.hash===previous.keeper&&k.budget===old.keeper.budgetLamports,"Prior keeper hash mismatch");
 }
 verifyPrevious();const baseline=stats();
 phase="devnet";
 governor=configuredGovernor();const budget=governor?.status();
 if(singleMarket)emit("DARDO_V4_HELIUS_BUDGET",{...budget,executionAuthorized:false});
 req(singleMarket?finitePilotAdmission(budget):budget?.open,"Shared Helius budget required");
 const rpc=helius("devnet");await requireCluster(rpc);const c=rpc.connection,pin=await verifyHybridMultivenueDeployment(c,manifest.deployment);
 let governance=null;
 if(afterGovernance){
  const row=readGovernanceIntent(db,previous.oracle),p=old.oracle.markets.find(x=>x.mint===CLAUDIA_PILOT_MINT);
  req(row&&p&&row.intent.evidence.previousDigest===p.evidenceHash&&row.intent.evidence.pool===p.pool&&row.intent.evidence.program===p.program&&row.intent.evidence.payloadSha===p.payloadSha&&row.intent.evidence.deploymentSha===manifest.deployment.elfSha,"Exact CLAUDIA governance intent required");
  const permit=db.prepare("SELECT permit_json FROM main.local_warmup_permits WHERE prior_hash=?").get(previous.oracle);
  req(permit&&JSON.parse(permit.permit_json).id===row.intent.permitId,"Governance permit mismatch");
  const proof=await reconcileGovernanceIntent({db,priorHash:previous.oracle,connection:c,verifyPolicy:verifiedPolicyReader(c,manifest,coder)});
  req(proof.state==="finalized","Governance not finalized; reconcile only");
  governance=proof.receipt;
  emit("DARDO_V4_GOVERNANCE_REVERIFIED",{...governance,chainWrites:0});
 }
 const rents=new Map();for(const n of hybridRentSizes)rents.set(n,BigInt(await c.getMinimumBalanceForRentExemption(n,"confirmed")));
 const markets=[],capitalSnapshots=[];
 const settled=resumeScoped?await verifySettledOwnerReceipts({connection:c,rows:db.prepare("SELECT signature,owner,mint,context,fee,state,slot FROM ownerdb.receipts ORDER BY slot,signature").all(),owners:manifest.allowedOwners,pilotMint:CLAUDIA_PILOT_MINT,maxAttempts:old.owner.maxAttempts}):[];
 if(resumeScoped)emit("DARDO_V4_SETTLED_OWNER_HISTORY",{receipts:settled,chainWrites:0,journalWrites:0});
 for(const m of manifest.markets){
  const found=await discoverHybridCandidates({connection:c,coder,registry:m,minContextSlot:pin.context});
  const s=await readHybridSnapshot({connection:c,coder,rents,registry:m,...found,minContextSlot:Math.max(pin.context,found.minContextSlot??0)});
  const p=old.oracle.markets.find(x=>x.mint===String(m.mint));
  const mint=String(m.mint),pilot=mint===CLAUDIA_PILOT_MINT;
  const flat=s.active&&s.bookCap===100&&[s.reserved,s.locked,s.longOi,s.shortOi,s.paired,s.bucketReserved].every(x=>x===0n)&&!s.orders.length&&!s.positions.length&&!s.pairs.length;
  req(flat&&p,"Exact flat market required");
  if(afterGovernance){
   assertGovernanceTransitionMarket({mint,pilotMint:CLAUDIA_PILOT_MINT,policy:s.riskV2,prior:p,receipt:governance,slot:s.slot});
  }else if(resumeScoped){
   req(s.riskV2.evidenceHash===p.evidenceHash&&(pilot?s.riskV2.entryAllowed===true&&s.riskV2.expiresAtSlot>s.slot+12000n:s.riskV2.entryAllowed===false&&s.riskV2.expiresAtSlot<=s.slot),"Renewed pilot or nonpilot fence mismatch");
  }else req(s.riskV2.entryAllowed===true&&s.riskV2.evidenceHash===p.evidenceHash&&s.riskV2.expiresAtSlot>s.slot+(singleMarket?12000n:5000n),"Current flat market and policy required");
  capitalSnapshots.push({capital:s.capital,floor:s.floor});
  markets.push({mint,status:s.oracle.status,sourceCap:s.sourceCap,slot:s.slot,capital:s.capital,openingScope:!singleMarket||pilot});
 }
 assertFlatRenewalCapital(capitalSnapshots,resumeScoped?settled.length:0);
 const balances=await c.getMultipleAccountsInfoAndContext([new PublicKey(APPROVED.oracle),new PublicKey(APPROVED.keeper)],{commitment:"finalized",minContextSlot:pin.context});
 req(balances.context.slot>=pin.context&&balances.value.length===2&&balances.value.every(x=>safe(x?.lamports)),"Worker balances unavailable");
 const [oracleBalance,keeperBalance]=balances.value.map(x=>x.lamports);
 // Retain all historical charges and the already established cumulative Devnet ceiling.
 const cumulativeCap=resumeScoped?V4_EXTENDED_CUMULATIVE_CAP:v4CumulativeCap(old.oracle);
 const extra=Math.min(cumulativeCap-baseline.oracle.attempts,Math.floor((oracleBalance-20100000)/10000),resumeScoped?552:Number.MAX_SAFE_INTEGER);
 const scopedBudget=singleMarket?planV4SingleMarket({attempts:baseline.oracle.attempts,fees:baseline.oracle.fees,oracleBalance,keeperBalance,budget:governor.status(),cumulativeCap}):null;
 if(scopedBudget)req(finitePilotAdmission(governor.status())&&scopedBudget.minimumFeasible,"Finite single-market budget unavailable");
 const duration=scopedBudget?scopedBudget.durationSeconds*1000:Math.min(2700000,Math.floor(extra/3)*5000-60000);
 const marketCount=singleMarket?1:3;
 const minimumWrites=marketCount*Math.ceil((1800000+60000)/5000),targetWrites=marketCount*Math.ceil((2700000+60000)/5000);
 emit("DARDO_V4_LONG_WINDOW_PREFLIGHT",{historicalAttempts:baseline.oracle.attempts,oracleBalance,keeperBalance,availableWrites:extra,minimumWrites,targetWrites,minimumAdditionalLamports:Math.max(0,20100000+minimumWrites*10000-oracleBalance),targetAdditionalLamports:Math.max(0,20100000+targetWrites*10000-oracleBalance),cumulativeCap,chainWrites:0});
 req(cumulativeCap-baseline.oracle.attempts>=minimumWrites,"Cumulative budget insufficient for scoped 30 minutes");
 req(duration>=1800000&&keeperBalance>=12000000,"Insufficient 30 minute window; inspect preflight");
 const offeredAt=Date.now();
 emit("DARDO_V4_RENEWAL_OFFER",{markets,finiteCreditPolicy:singleMarket?{openingCredits:FINITE_OPENING_CREDITS,requiredHeadroom:FINITE_ADMISSION_HEADROOM,protectiveHeadroom:FINITE_PROTECTIVE_HEADROOM,monthlyForecastUnchanged:true}:null,oracleMints:singleMarket?[CLAUDIA_PILOT_MINT]:manifest.markets.map(m=>String(m.mint)),baseline,oracleBalance,keeperBalance,replaceStopped,previousExpiresAt:old.owner.expiresAt,additionalWrites:extra,cumulativeCap,cumulativeWrites:baseline.oracle.attempts+extra,cumulativeFeeBudget:baseline.oracle.fees+extra*10000,durationSeconds:duration/1000,openingCutoffSeconds:duration/1000-180,ownerAttempts:old.owner.maxAttempts-baseline.owner.attempts,keeperBudgetLamports:2000000,chainWrites:0,devnetOnly:true});
 const rl=createInterface({input:process.stdin,output:process.stdout});
 const word=resumeScoped?"RESUME_V4_CLAUDIA_45MIN_DEVNET":singleMarket?"RENEW_V4_CLAUDIA_FINITE_DEVNET":replaceStopped?"REPLACE_STOPPED_V4_DEVNET":"RENEW_V4_LONG_DEVNET";
 try{req(await rl.question("Verify port 3000 PRIVATE. Type "+word+": ")===word,"Approval declined");}finally{rl.close();}
 const finalBudget=governor.status();
 req(Date.now()-offeredAt<60000&&(singleMarket?finitePilotAdmission(finalBudget):finalBudget.open),"Offer expired or Helius admission closed");
 const expiresAt=Date.now()+duration,id=randomBytes(32).toString("hex");
 const nextMarkets=afterGovernance?old.oracle.markets.map(m=>m.mint===CLAUDIA_PILOT_MINT?{...m,evidenceHash:governance.digest}:m):old.oracle.markets;
 const plan={version:1,previous:old.oracle,oracle:{...old.oracle,markets:nextMarkets,...(singleMarket?{pilotMint:CLAUDIA_PILOT_MINT,pilotCreditBaseline:finalBudget.consumed,...(resumeScoped?{pilotCumulativeCap:cumulativeCap}:{})}:{}),ownerApprovalId:id,expiresAt,maxWrites:baseline.oracle.attempts+extra,budgetLamports:baseline.oracle.fees+extra*10000},owner:{...old.owner,id,expiresAt},keeper:{...old.keeper,ownerApprovalId:id,id:randomBytes(32).toString("hex"),expiresAt},baseline:baseline.oracle};
 const next=hashes(plan,manifest,manifestSha);
 parseMultivenueOracleApproval(plan.oracle,manifest,manifestSha,id);
 phase="durable-renewal";
 // Save both plans first. If interrupted, fail closed rather than issue a new lease.
 save(record,{version:1,old,plan,previous,next,baseline,...(afterGovernance?{governance}: {})});
 db.exec("BEGIN IMMEDIATE");
 try{
  verifyPrevious();req(json(stats())===json(baseline),"Journal changed");
  db.exec("CREATE TABLE IF NOT EXISTS main.lease_transitions(previous_hash TEXT PRIMARY KEY,next_hash TEXT NOT NULL,plan_sha TEXT NOT NULL)");
  db.prepare("INSERT INTO main.lease_transitions VALUES(?,?,?)").run(previous.oracle,next.oracle,sha256(json(plan)));
  req(db.prepare("UPDATE main.config SET hash=? WHERE hash=?").run(next.oracle,previous.oracle).changes===1,"Oracle transition");
  req(db.prepare("UPDATE ownerdb.policy SET hash=? WHERE hash=?").run(next.owner,previous.owner).changes===1,"Owner transition");
  req(db.prepare("UPDATE keeperdb.approval SET hash=? WHERE id=1 AND hash=?").run(next.keeper,previous.keeper).changes===1,"Keeper transition");
  db.exec("COMMIT");
 }catch(e){db.exec("ROLLBACK");throw e;}
 db.close();db=null;
 // New identity fences all old readiness files. Plan is published last.
 for(const [role,n] of Object.entries(names))replace(n,plan[role]);
 replace("operational-plan.json",plan);
 emit("DARDO_V4_RENEWAL_PREPARED",{expiresAt,openingCutoff:expiresAt-180000,baseline,oracleRemainingWrites:extra,chainWrites:0,journalsPreserved:true,devnetOnly:true});
}
main().catch(e=>{emit("DARDO_V4_RENEWAL_BLOCKED",{phase,reason:/^[A-Za-z0-9 :_-]{1,120}$/.test(e?.message??"")?e.message:"rpc-or-artifact-unavailable",executionAuthorized:false});process.exitCode=1;}).finally(()=>{db?.close();governor?.close();});
