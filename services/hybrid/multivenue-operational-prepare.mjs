// Transition the existing warmup journal to a bounded private Devnet trading session.
// No chain writes. Old approvals/attempts remain durable. No reset on interruption.
import {DatabaseSync} from "node:sqlite";
import {readFileSync,lstatSync,openSync,closeSync,writeFileSync,fsyncSync,renameSync,existsSync} from "node:fs";
import {join} from "node:path";
import {homedir} from "node:os";
import {randomBytes} from "node:crypto";
import {createInterface} from "node:readline/promises";
import {parseHybridMultivenueManifest} from "./manifest.mjs";
import {parseMultivenueOracleApproval,sha256} from "./multivenue-oracle-policy.mjs";
import {createHybridMultivenueKeeperExecution} from "./keeper-execution.mjs";
import {openMultivenueOwnerSubmission} from "./owner-submission.mjs";
import {verifyHybridMultivenueDeployment} from "./review-gateway.mjs";
import {candidateMultivenueCoder,readHybridSnapshot,hybridRentSizes} from "./snapshot.mjs";
import {helius,requireCluster,signer} from "../live/runtime.mjs";
import {configuredGovernor} from "../market-data/governor.mjs";
import {APPROVED} from "../deploy/manifest.mjs";
const req=(x,m)=>{if(!x)throw Error(m)},safe=x=>Number.isSafeInteger(x)&&x>=0;
const json=x=>JSON.stringify(x,(_,v)=>typeof v==="bigint"?String(v):v);
const emit=(kind,x={})=>console.log(json({kind,...x}));
const custody=join(homedir(),".dardo-custody"),release=join(custody,"hybrid-multivenue-release-v1"),root=join(release,"runtime-v4");
const planName="operational-plan.json",oracleName="oracle-approval.json",ownerName="owner-approval.json",keeperName="keeper-approval.json";
function priv(p,d=false){const s=lstatSync(p);req((d?s.isDirectory():s.isFile())&&s.uid===process.getuid()&&(s.mode&511)===(d?448:384),"Private custody permissions");return p;}
const load=p=>readFileSync(priv(p)),read=n=>JSON.parse(load(join(root,n))),has=n=>existsSync(join(root,n));
function syncDir(){const d=openSync(root,"r");try{fsyncSync(d);}finally{closeSync(d);}}
function save(n,v){const fd=openSync(join(root,n),"wx",0o600);try{writeFileSync(fd,json(v));fsyncSync(fd);}finally{closeSync(fd);}syncDir();}
function ensure(n,v){if(has(n))req(load(join(root,n)).equals(Buffer.from(json(v))),"Existing approval differs");else save(n,v);}
function replace(n,v){const tmp=n+"-"+randomBytes(8).toString("hex")+".tmp";save(tmp,v);renameSync(join(root,tmp),join(root,n));syncDir();}
let governor,db,phase="preflight";
async function main(){
 req(process.argv.length===2&&process.stdin.isTTY,"Interactive operational transition required");
 priv(release,true);priv(root,true);
 const origin=process.env.DARDO_HYBRID_ORIGIN;req(process.env.CODESPACES==="true"&&/^[a-z0-9-]+$/.test(process.env.CODESPACE_NAME??"")&&origin==="https://"+process.env.CODESPACE_NAME+"-3000.app.github.dev","Private Codespaces origin required");
 const mb=load(join(root,"manifest.json")),idl=load(join(root,"adaptive_perps.json")),manifestSha=sha256(mb),manifest=parseHybridMultivenueManifest(JSON.parse(mb)),coder=candidateMultivenueCoder(idl);
 const accepted=JSON.parse(load(join(release,"markets-authorized.json"))),fund=JSON.parse(load(join(release,"fund-master-50-finalized.json")));
 req(accepted.deployment.slot===529982587&&accepted.deployment.elfSha===manifest.deployment.elfSha&&accepted.capitalLamports==="51000000000"&&accepted.markets.length===3&&accepted.ordinaryVolatilityVeto===false&&fund.capitalLamports==="51000000000"&&manifest.markets.length===3,"Finalized release receipts required");
 const current=read(oracleName);
 const actor=await signer("oracle"),keeperKey=await signer("keeper");
 req(String(actor.publicKey)===APPROVED.oracle&&String(keeperKey.publicKey)===APPROVED.keeper&&manifest.markets.every(m=>m.primary.publisher.equals(actor.publicKey)),"Worker custody mismatch");
 const prior=has(planName)?read(planName).previous:current;
 const parsedPrior=parseMultivenueOracleApproval(prior,manifest,manifestSha,prior.ownerApprovalId,prior.expiresAt-1);
 for(const p of parsedPrior.markets){const a=accepted.markets.find(m=>m.mint===p.mint);req(a?.evidenceHash===p.evidenceHash&&a.configuredMaxLeverage===100,"Policy receipt scope");}
 governor=configuredGovernor();req(governor?.status().open,"Shared Helius budget required");
 const rpc=helius("devnet");await requireCluster(rpc);const c=rpc.connection,pin=await verifyHybridMultivenueDeployment(c,manifest.deployment);
 const rents=new Map();for(const n of hybridRentSizes)rents.set(n,BigInt(await c.getMinimumBalanceForRentExemption(n,"confirmed")));
 const states=[];for(const m of manifest.markets){
  const s=await readHybridSnapshot({connection:c,coder,rents,registry:m,minContextSlot:pin.context}),a=accepted.markets.find(x=>x.mint===String(m.mint));
  req(s.active&&s.riskV2.entryAllowed===true&&s.riskV2.evidenceHash===a.evidenceHash&&s.riskV2.expiresAtSlot===BigInt(a.expiresAtSlot)&&s.bookCap===100,"Finalized policy mismatch");
  states.push({mint:String(m.mint),symbol:a.symbol,oracleStatus:s.oracle.status,sourceCap:s.sourceCap,capital:s.capital,reserved:s.reserved});
 }
 const balances=await c.getMultipleAccountsInfoAndContext([actor.publicKey,keeperKey.publicKey],{commitment:"finalized",minContextSlot:pin.context});
 req(balances.context.slot>=pin.context&&balances.value.length===2&&balances.value.every(x=>safe(x?.lamports)),"Worker balance unavailable");
 const [oracleBalance,keeperBalance]=balances.value.map(x=>x.lamports);
 const op=priv(join(root,"oracle.sqlite"));db=new DatabaseSync(op);db.exec("PRAGMA busy_timeout=1000; PRAGMA journal_mode=DELETE; PRAGMA synchronous=FULL;");
 const oldHash=sha256(JSON.stringify({approval:parsedPrior,actor:String(actor.publicKey),deployment:manifest.deployment}));
 const stats=db.prepare("SELECT count(*) AS attempts,coalesce(sum(fee),0) AS fees FROM attempts").get(),hash=db.prepare("SELECT hash FROM config").get()?.hash;
 req(safe(stats.attempts)&&safe(stats.fees)&&stats.fees===stats.attempts*10000,"Oracle journal accounting");
 let plan;
 if(has(planName)){
  plan=read(planName);
  req(plan.previous.ownerApprovalId===prior.ownerApprovalId&&plan.owner.origin===origin&&plan.owner.manifestSha===manifestSha&&plan.owner.id===prior.ownerApprovalId&&plan.keeper.ownerApprovalId===plan.owner.id,"Existing operational plan mismatch");
 }else{
  req(hash===oldHash&&!has(ownerName)&&!has(keeperName)&&!has("owner.sqlite")&&!has("keeper.sqlite"),"Existing operational state must be preserved");
  req(states.every(s=>s.capital===51000000000n&&s.reserved===0n),"Initial trading inventory not flat");
  const extra=Math.min(2400-stats.attempts,Math.floor((oracleBalance-20000000)/10000));
  req(extra>=240&&keeperBalance>=12000000,"Insufficient bounded worker headroom");
  const duration=Math.min(1800000,Math.floor(extra/3)*5000-60000);
  req(duration>=300000,"Insufficient operational window");
  const expiresAt=Date.now()+duration,id=prior.ownerApprovalId;
  const oracle={...prior,expiresAt,maxWrites:stats.attempts+extra,budgetLamports:stats.fees+extra*10000};
  const owner={mode:"devnet-multivenue-owner-execution",manifestSha,id,expiresAt,maxAttempts:16,journalPath:join(root,"owner.sqlite"),origin};
  const keeper={mode:"devnet-multivenue-keeper-execution",manifestSha,ownerApprovalId:id,id:randomBytes(32).toString("hex"),expiresAt,budgetLamports:2000000};
  plan={version:1,previous:prior,oracle,owner,keeper,baseline:stats};
 }
 const next=parseMultivenueOracleApproval(plan.oracle,manifest,manifestSha,plan.owner.id);
 const nextHash=sha256(JSON.stringify({approval:next,actor:String(actor.publicKey),deployment:manifest.deployment}));
 req(plan.version===1&&plan.owner.mode==="devnet-multivenue-owner-execution"&&plan.owner.maxAttempts===16&&plan.owner.journalPath===join(root,"owner.sqlite")&&plan.owner.expiresAt===next.expiresAt&&plan.keeper.expiresAt===next.expiresAt&&plan.keeper.budgetLamports===2000000&&plan.keeper.manifestSha===manifestSha&&json(next.markets)===json(parsedPrior.markets)&&(hash===oldHash||hash===nextHash)&&[json(prior),json(plan.oracle)].includes(json(current)),"Operational lease mismatch");
 req(next.expiresAt-Date.now()>240000&&next.budgetLamports-stats.fees>=90000&&oracleBalance>=20000000+next.budgetLamports-stats.fees&&keeperBalance>=12000000,"Operational lease or worker funds exhausted");
 emit("DARDO_V4_OPERATIONAL_OFFER",{origin,markets:states,expiresAt:next.expiresAt,oracleAttemptsAlreadyRecorded:stats.attempts,oracleRemainingWrites:next.maxWrites-stats.attempts,oracleRemainingFeeBudget:next.budgetLamports-stats.fees,keeperFeeBudget:plan.keeper.budgetLamports,maxOwnerAttempts:plan.owner.maxAttempts,devnetOnly:true,chainWrites:0,economicPolicyApproved:false});
 const rl=createInterface({input:process.stdin,output:process.stdout});try{req(await rl.question("Verify port 3000 PRIVATE, authorize bounded test trading. Type RUN_V4_PRIVATE_DEVNET: ")==="RUN_V4_PRIVATE_DEVNET","Approval declined");}finally{rl.close();}
 phase="lease-transition";
 if(!has(planName))save(planName,plan);
 // Immutable plan precedes DB update. If interrupted, resume same plan, never reset attempts.
 db.exec("BEGIN IMMEDIATE");
 try{
  const currentHash=db.prepare("SELECT hash FROM config").get()?.hash;req(currentHash===oldHash||currentHash===nextHash,"Oracle configuration changed");
  db.exec("CREATE TABLE IF NOT EXISTS lease_transitions(previous_hash TEXT PRIMARY KEY, next_hash TEXT NOT NULL, plan_sha TEXT NOT NULL)");
  const transition=db.prepare("SELECT * FROM lease_transitions WHERE previous_hash=?").get(oldHash),planSha=sha256(json(plan));
  if(transition)req(transition.next_hash===nextHash&&transition.plan_sha===planSha,"Oracle transition conflict");
  else db.prepare("INSERT INTO lease_transitions VALUES(?,?,?)").run(oldHash,nextHash,planSha);
  db.prepare("UPDATE config SET hash=? WHERE hash=?").run(nextHash,oldHash);db.exec("COMMIT");
 }catch(e){db.exec("ROLLBACK");throw e;}
 db.close();db=null;
 if(json(current)!==json(plan.oracle))replace(oracleName,plan.oracle);
 ensure(ownerName,plan.owner);ensure(keeperName,plan.keeper);
 const armed=()=>Date.now()<next.expiresAt&&load(join(root,oracleName)).equals(Buffer.from(json(plan.oracle)))&&load(join(root,ownerName)).equals(Buffer.from(json(plan.owner)))&&load(join(root,keeperName)).equals(Buffer.from(json(plan.keeper)));
 const noSend=async()=>{throw Error("Preparation cannot send")};
 phase="journal-prepare";
 const owner=openMultivenueOwnerSubmission({manifest,path:join(root,"owner.sqlite"),create:!has("owner.sqlite"),approval:{id:plan.owner.id,expiresAt:plan.owner.expiresAt,maxAttempts:plan.owner.maxAttempts},assertArmed:armed,assertOpeningReady:()=>false,sendExact:noSend});owner.close();
 const keeper=createHybridMultivenueKeeperExecution({manifest,idlBytes:idl,actor:keeperKey.publicKey,signWire:noSend,connectionFor:noSend,sendExact:noSend,assertArmed:armed,approval:{id:plan.keeper.id,mode:plan.keeper.mode,expiresAt:plan.keeper.expiresAt,budgetLamports:plan.keeper.budgetLamports},journalPath:join(root,"keeper.sqlite"),createJournal:!has("keeper.sqlite")});keeper.close();
 emit("DARDO_V4_OPERATIONAL_PREPARED",{origin,expiresAt:next.expiresAt,oracleJournalPreserved:true,chainWrites:0,ownerAttempts:16});
}
main().catch(e=>{emit("DARDO_V4_OPERATIONAL_BLOCKED",{phase,reason:/^[A-Za-z0-9 :_-]{1,120}$/.test(e?.message??"")?e.message:"rpc-or-custody-unavailable",executionAuthorized:false});process.exitCode=1;}).finally(()=>{db?.close();governor?.close();});
