// One shared oracle process for the three initialized markets. Devnet price writes only.
import {readFileSync,lstatSync,mkdirSync,openSync,writeFileSync,fsyncSync,closeSync,existsSync} from "node:fs";
import {join} from "node:path";
import {homedir} from "node:os";
import {randomBytes} from "node:crypto";
import {createInterface} from "node:readline/promises";
import {APPROVED} from "../deploy/manifest.mjs";
import {parseHybridMultivenueManifest} from "./manifest.mjs";
import {candidateScope,sha256,parseMultivenueOracleApproval} from "./multivenue-oracle-policy.mjs";
import {createMultivenueOracle} from "./multivenue-oracle.mjs";
import {createKeeperDevnetTransport} from "./keeper-devnet-transport.mjs";
import {verifyHybridMultivenueDeployment} from "./review-gateway.mjs";
import {helius,requireCluster,signer,pause} from "../live/runtime.mjs";
import {configuredGovernor} from "../market-data/governor.mjs";
import {mainnetRead,compatibility} from "../market-data/source.mjs";
import {readReleaseSourceBatch} from "../live/release-source-batch.mjs";
import {MULTIVENUE_ELF_SHA,MULTIVENUE_IDL_SHA} from "../../packages/sdk/hybrid-risk-v2.ts";
const req=(v,m)=>{if(!v)throw Error(m)},json=v=>JSON.stringify(v,(_,x)=>typeof x==="bigint"?String(x):x);
const emit=(kind,x={})=>console.log(json({kind,...x}));
const custody=join(homedir(),".dardo-custody"),release=join(custody,"hybrid-multivenue-release-v1"),root=join(release,"runtime-v4");
const deployment={slot:529982587,authority:APPROVED.upgrade,elfLength:1239000,capacity:1239000,elfSha:MULTIVENUE_ELF_SHA};
const expected=[
 {symbol:"CLAUDIA",createdAt:"1791337470",depth:"19405056378",evidenceHash:"b73957f6aba0c2e829f195d595555598a38c21bd7296c5192eda51e423b8c202",signature:"6reXCcSzZVbjdJgMJ7z7NzH2utt61VUEF61XbtnwcMfMbLdEYHKmLJdPvzSKxaDU9mN2VUm6EKLVhZdFao446Ry"},
 {symbol:"mihao",createdAt:"1792946594",depth:"8187823174",evidenceHash:"8cc069abc28b3b2126e0ac5ee67aad72e5114c0fcacc2b34c51c8ea5547bbaf2",signature:"5daMHcvKJBdyMpkE5s44MvQcQsHmH9VvKJtZaU2D4Ppim7kqyNU9MQDqwKVvHrK8MBjw9iFVm7drW5tsDTV62oqx"},
 {symbol:"NIO",createdAt:"1792598306",depth:"4740956338",evidenceHash:"08c8e124820e96e1278f8c07deb70da47fb3a444356db1bca2f85437b40c6643",signature:"21Bi66PjCTX1YJwftHAyR43SmPpZTKD9sXPQcbijs9Vgi4DekSp1DqvDVcq7jfCnpEAyithqVZWmrYAmgJEqL9zY"}
];
function privatePath(p,d=false){const s=lstatSync(p);req((d?s.isDirectory():s.isFile())&&s.uid===process.getuid()&&(s.mode&511)===(d?448:384),"Private custody permissions");return p;}
const load=p=>readFileSync(privatePath(p));
function save(name,bytes){const fd=openSync(join(root,name),"wx",0o600);try{writeFileSync(fd,bytes);fsyncSync(fd);}finally{closeSync(fd);}}
const abort=new AbortController();for(const signal of ["SIGINT","SIGTERM"])process.once(signal,()=>abort.abort());
let governor,phase="startup";
async function main(){
 req(process.argv.length===3&&["--warmup","--resume-warmup"].includes(process.argv[2]),"Explicit warmup mode required");
 const resume=process.argv[2]==="--resume-warmup";privatePath(release,true);
 const receipt=JSON.parse(load(join(release,"markets-initialized.json")));
 req(receipt.executionAuthorized===false&&receipt.sourcePublicationAuthorized===false&&receipt.markets.length===3&&Object.keys(deployment).every(k=>receipt.deployment[k]===deployment[k]),"Initialization receipt mismatch");
 const old=load(join(custody,"hybrid-keeper-runtime-v1","manifest.json"));
 req(sha256(old)==="38dcfd5d07e8cbfe48a5344e8476e60c9afa8fda90ffaeb4f7c60c081be19f1c","Previously approved owner manifest mismatch");
 const approvedOwners=JSON.parse(old).allowedOwners;
 const rows=expected.map(x=>{const scope=candidateScope.find(t=>t.symbol===x.symbol),r=receipt.markets.find(t=>t.symbol===x.symbol);req(scope&&r?.signature===x.signature&&r.mint===scope.mint&&r.active===false,"Market receipt mismatch");return {...x,...scope};});
 const raw={version:4,network:"devnet",deployment,allowedOwners:approvedOwners,markets:rows.map(r=>({mint:r.mint,mode:"live",pilot:false,singleSource:true,primary:{pool:r.pool,program:r.program,publisher:APPROVED.oracle,createdAt:r.createdAt}}))};
 const manifestBytes=Buffer.from(json(raw)),manifestSha=sha256(manifestBytes),manifest=parseHybridMultivenueManifest(raw);
 const idl=readFileSync(".dardo-data/hybrid-multivenue/adaptive_perps.json");req(sha256(idl)===MULTIVENUE_IDL_SHA,"IDL mismatch");
 governor=configuredGovernor();req(governor?.status().open,"Shared Helius budget unavailable");
 const target=helius("devnet");await requireCluster(target);const c=target.connection,pin=await verifyHybridMultivenueDeployment(c,deployment);
 privatePath(join(custody,"dardo-oracle-keypair.json"));const actor=await signer("oracle");
 const balance=await c.getBalance(actor.publicKey,{commitment:"finalized",minContextSlot:pin.context});
 let approval,id,approvalBytes;
 if(resume){
  privatePath(root,true);req(load(join(root,"manifest.json")).equals(manifestBytes)&&load(join(root,"adaptive_perps.json")).equals(idl),"Existing warmup scope mismatch");
  approvalBytes=load(join(root,"oracle-approval.json"));approval=JSON.parse(approvalBytes);id=approval.ownerApprovalId;
  parseMultivenueOracleApproval(approval,manifest,manifestSha,id);
  req(balance>=20030000,"Oracle balance below protected floor");
 }else{
  req(!existsSync(root),"Existing warmup session: use --resume-warmup");
  const budgetLamports=12000000,maxWrites=1200;
  req(balance>=20000000+budgetLamports,"Oracle funds insufficient");
  id=randomBytes(32).toString("hex");
  approval={mode:"devnet-test-sol-only",manifestSha,ownerApprovalId:id,expiresAt:Date.now()+3600000,maxWrites,budgetLamports,acknowledgesUnverifiedEconomics:true,markets:rows.map(r=>({mint:r.mint,pool:r.pool,program:r.program,payloadSha:r.payloadSha,maxDepthLamports:r.depth,evidenceHash:r.evidenceHash}))};
  parseMultivenueOracleApproval(approval,manifest,manifestSha,id);
  approvalBytes=Buffer.from(json(approval));
 }
 emit("DARDO_V4_WARMUP_OFFER",{markets:rows.map(r=>r.symbol),processes:1,oracleBalance:balance,maxWrites:approval.maxWrites,maxFeeLamports:approval.budgetLamports,expiresAt:approval.expiresAt,devnetOnly:true,economicPolicyApproved:false,tradingEnabled:false,resume});
 req(process.stdin.isTTY,"Interactive approval required");const rl=createInterface({input:process.stdin,output:process.stdout});
 try{req(await rl.question("Authorize authentic source publication on Devnet only (economics unverified). Type WARMUP_V4_DEVNET: ")==="WARMUP_V4_DEVNET","Approval declined");}finally{rl.close();}
 if(!resume){mkdirSync(root,{mode:0o700});save("manifest.json",manifestBytes);save("adaptive_perps.json",idl);save("oracle-approval.json",approvalBytes);}
 const armed=()=>{try{return !abort.signal.aborted&&Date.now()<approval.expiresAt&&load(join(root,"manifest.json")).equals(manifestBytes)&&load(join(root,"oracle-approval.json")).equals(approvalBytes)&&sha256(load(join(root,"adaptive_perps.json")))===MULTIVENUE_IDL_SHA;}catch{return false;}};
 phase="source";let calls=0;
 const rpc=mainnetRead(process.env.HELIUS_API_KEY,{take(method,params,priority){if(calls>=15000||!armed())return "credit_budget";const d=governor.take(method,params,Math.min(priority,1));if(!d)calls++;return d;}});
 await rpc("getGenesisHash",[],1);
 const pumpGuard=compatibility(rpc,JSON.parse(readFileSync(new URL("../market-data/census-observed-pins.json",import.meta.url),"utf8")));
 await pumpGuard.check();
 const transport=await createKeeperDevnetTransport(c,{assertArmed:armed});
 const journalPath=join(root,"oracle.sqlite"),createJournal=!existsSync(journalPath);
 req(!resume||!createJournal,"Existing oracle journal required for resume");
 phase="warmup";
 const worker=createMultivenueOracle({manifest,idlBytes:idl,manifestSha,ownerApprovalId:id,approval,actor,connection:c,readSources:()=>readReleaseSourceBatch({rpc,pumpGuard,mints:rows.map(r=>r.mint)}),sendExact:transport.sendExact,assertArmed:armed,journalPath,createJournal,warmupOnly:true,recoverNonexecuted:true});
 let announced=false,ticks=0,allReady=false;
 try{
  while(armed()&&worker.status().attempts+3<=approval.maxWrites){
   const started=Date.now();
   try{
    const report=await worker.tick({signal:AbortSignal.any([abort.signal,AbortSignal.timeout(20000)])});
    const feeds=report.feeds.map(f=>({...f,symbol:rows.find(r=>r.mint===f.mint)?.symbol}));
    emit("DARDO_V4_WARMUP_TICK",{feeds,results:report.results,journal:report.journal,mainnetCalls:calls,executionAuthorized:false});
    allReady=feeds.every(f=>f.status==="Active"&&f.historySeconds>=290&&f.depth>=1000000000n);
    if(allReady&&!announced){announced=true;emit("DARDO_V4_WARMUP_ACTIVE",{feeds,executionAuthorized:false,keepWorkerRunning:true});}
   }catch(e){allReady=false;emit("DARDO_V4_WARMUP_BLOCKED_TICK",{reason:/^[a-zA-Z0-9 :_-]{1,100}$/.test(e?.message??"")?e.message:"rpc-or-source-unavailable",executionAuthorized:false});}
   ticks++;if(armed())await pause(Math.max(250,5000-(Date.now()-started)));
  }
  emit("DARDO_V4_WARMUP_STOPPED",{ticks,allReady,journal:worker.status(),mainnetCalls:calls,executionAuthorized:false});
 }finally{worker.close();}
}
main().catch(e=>{emit("DARDO_V4_WARMUP_BLOCKED",{phase,reason:/^[a-zA-Z0-9 :_-]{1,100}$/.test(e?.message??"")?e.message:"rpc-or-custody-unavailable",executionAuthorized:false});process.exitCode=1;}).finally(()=>governor?.close());
