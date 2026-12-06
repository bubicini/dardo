// V4 Devnet market creation only. No legacy market activation, oracle publication or risk authorization.
import {readFileSync,lstatSync,openSync,writeFileSync,fsyncSync,closeSync,existsSync} from "node:fs";
import {join} from "node:path";
import {homedir} from "node:os";
import {createInterface} from "node:readline/promises";
import {Keypair,PublicKey,SystemProgram,Transaction,TransactionInstruction,VersionedTransaction} from "@solana/web3.js";
import {utils} from "@coral-xyz/anchor";
import {APPROVED} from "./manifest.mjs";
import {buildMarketProvision,marketAddresses} from "./multivenue-provision.mjs";
import {candidateMultivenueCoder} from "../hybrid/snapshot.mjs";
import {candidateScope,sha256} from "../hybrid/multivenue-oracle-policy.mjs";
import {verifyHybridMultivenueDeployment} from "../hybrid/review-gateway.mjs";
import {helius,requireCluster,pause} from "../live/runtime.mjs";
import {configuredGovernor} from "../market-data/governor.mjs";
import {HYBRID_PROGRAM_ID} from "../../packages/sdk/hybrid.ts";
import {MULTIVENUE_ELF_SHA,MULTIVENUE_IDL_SHA} from "../../packages/sdk/hybrid-risk-v2.ts";
const req=(v,m)=>{if(!v)throw Error(m)},safe=n=>Number.isSafeInteger(n)&&n>=0,b=x=>BigInt(x.toString()),str=x=>String(x);
const json=x=>JSON.stringify(x,(_,v)=>typeof v==="bigint"?String(v):v);
const emit=(kind,x={})=>console.log(json({kind,...x}));
const inventoryDigest="7584bacca8dd5e27cba368de90cf3c00765aff69042d956a16455de9f659d0a0";
const deployment={slot:529982587,authority:APPROVED.upgrade,elfLength:1239000,capacity:1239000,elfSha:MULTIVENUE_ELF_SHA};
const upgradeSignature="5T4EdZ5gSJS4Sa1w5HAFsMAXjUmQKLA3Xkg7vvmtmdPYHEFB7ALSQyBffXrFaW3eqW347S96cBXzaSdYH4aQsHPs";
const reviewed=[
 {symbol:"CLAUDIA",createdAt:1791337470,notional:"5000000000",digest:"b73957f6aba0c2e829f195d595555598a38c21bd7296c5192eda51e423b8c202",init:"05fb27382965840d34c765b147a989fb3c13f2f5ddd6e01bfba7987e7d0078ef"},
 {symbol:"mihao",createdAt:1792946594,notional:"4093911587",digest:"8cc069abc28b3b2126e0ac5ee67aad72e5114c0fcacc2b34c51c8ea5547bbaf2",init:"311b696908e59e2abb7e991d3980c21c1cf7909cdd85ebe28fc204d4b2f94b66"},
 {symbol:"NIO",createdAt:1792598306,notional:"2370478169",digest:"08c8e124820e96e1278f8c07deb70da47fb3a444356db1bca2f85437b40c6643",init:"c8f516609f79b980abcbc8ddbb6fce3c9cc3885ce0bec9c21ff951a5312cb9a0"}
];
const names=["market","book","lpVault","legacyMargin","feeVault","source","feed","bucket","policy"];
const layouts={market:["market",107],book:["marketBook",153],lpVault:["nativeVault",40],legacyMargin:["nativeVault",40],feeVault:["nativeVault",40],source:["sourceConfig",147],feed:["priceFeed",2256],bucket:["hybridMarketBucket",147]};
const custody=join(homedir(),".dardo-custody"),dir=join(custody,"hybrid-multivenue-release-v1");
const admin=new PublicKey(APPROVED.admin),risk=new PublicKey(APPROVED.risk),publisher=new PublicKey(APPROVED.oracle);
function privatePath(p,directory=false){const s=lstatSync(p);req((directory?s.isDirectory():s.isFile())&&s.uid===process.getuid()&&(s.mode&511)===(directory?448:384),"Private custody permissions");return p;}
const load=name=>JSON.parse(readFileSync(privatePath(join(dir,name)),"utf8"));
function save(name,value){const fd=openSync(join(dir,name),"wx",0o600);try{writeFileSync(fd,json(value));fsyncSync(fd);}finally{closeSync(fd);}const d=openSync(dir,"r");try{fsyncSync(d);}finally{closeSync(d);}}
function signer(role){const bytes=readFileSync(privatePath(join(custody,"dardo-"+role+"-keypair.json")),"utf8"),k=Keypair.fromSecretKey(Uint8Array.from(JSON.parse(bytes)));req(str(k.publicKey)===APPROVED[role],"Governance signer mismatch");return k;}
const equal=(a,b)=>a instanceof PublicKey&&a.equals(b);
let governor,phase="preflight",market="none";
async function main(){
 req(process.argv.length===3&&process.argv[2]==="--initialize","Explicit initialization required");
 privatePath(dir,true);
 const upgrade=load("upgrade-finalized.json");
 req(upgrade.signature===upgradeSignature&&upgrade.inventoryDigest===inventoryDigest&&Object.keys(deployment).every(k=>upgrade.deployment[k]===deployment[k])&&upgrade.executionAuthorized===false&&upgrade.marketsInitialized===false,"Finalized upgrade receipt mismatch");
 const idl=readFileSync(".dardo-data/hybrid-multivenue/adaptive_perps.json");req(sha256(idl)===MULTIVENUE_IDL_SHA,"V4 IDL mismatch");
 const coder=candidateMultivenueCoder(idl);
 const plan=JSON.parse(readFileSync(privatePath(".dardo-data/v4-release-plan-nyjlSY/plan.json"),"utf8"));
 req(plan.kind==="DARDO_V4_RELEASE_PLAN"&&plan.context===529954937&&plan.inventoryDigest===inventoryDigest&&plan.candidate.elfSha===MULTIVENUE_ELF_SHA&&plan.executionAuthorized===false,"Reviewed plan mismatch");
 const targets=reviewed.map(p=>{
  const scope=candidateScope.find(x=>x.symbol===p.symbol),row=plan.markets.find(x=>x.symbol===p.symbol);
  req(scope&&row&&["mint","pool","program","payloadSha"].every(k=>row[k]===scope[k])&&row.createdAt===p.createdAt&&row.proposedEvidenceHash===p.digest&&row.approved===false&&row.groups[0].instructionSha===p.init&&sha256(json(row.groups[0].instructions))===p.init,"Reviewed market plan mismatch");
  const a=marketAddresses(scope.mint),l=row.limits,notional=BigInt(p.notional);
  req(l.maxPositionNotional===p.notional&&l.maxGrossOi===String(notional*2n)&&l.maxSkew===l.maxGrossOi&&l.maxPositionReserve==="400000000"&&l.maxTotalReserved==="400000000"&&l.maxLeverage===100&&l.minDepth==="1000000000"&&l.minAge==="2592000"&&l.maxVolatilityBps===25&&l.utilizationBps===4000&&l.stressPositionNotional===p.notional&&l.stressGrossOi===l.maxGrossOi,"Reviewed test limits mismatch");
  return {...p,...scope,a,limits:Object.fromEntries(Object.entries(l).map(([k,v])=>[k,typeof v==="string"?BigInt(v):v])),row};
 });
 const targetKeys=targets.flatMap(t=>names.map(k=>t.a[k])),targetSet=new Set(targetKeys.map(str));req(targetSet.size===targetKeys.length,"Target PDA collision");
 governor=configuredGovernor();req(governor?.status().open,"Shared Helius budget required");
 const rpc=helius("devnet"),c=rpc.connection;await requireCluster(rpc);
 let floor=(await verifyHybridMultivenueDeployment(c,deployment,deployment.slot)).context;
 async function read(fn){for(let i=0;;i++){try{return await fn();}catch(e){if(i>=3||!/rate_budget|429|timeout|timed out|fetch failed|socket|503|502|minimum context slot/i.test(String(e?.message)))throw e;await pause(1200*(i+1));}}}
 async function inventory(){
  const full=await read(()=>c.getProgramAccounts(HYBRID_PROGRAM_ID,{commitment:"finalized",withContext:true,minContextSlot:floor}));
  req(safe(full.context.slot)&&full.context.slot>=floor&&Array.isArray(full.value)&&full.value.length>=32&&full.value.length<=56,"Program inventory bound");
  floor=full.context.slot;
  const original=full.value.filter(x=>!targetSet.has(str(x.pubkey)));
  req(original.length===32&&sha256(json(original.map(({pubkey,account})=>[str(pubkey),account.lamports,Buffer.from(account.data).toString("base64")]).sort((a,b)=>a[0].localeCompare(b[0]))))===inventoryDigest,"Original inventory changed");
  return new Map(full.value.map(x=>[str(x.pubkey),x.account]));
 }
 const rents=new Map();for(const size of new Set([...Object.values(layouts).map(x=>x[1]),166])){const n=await read(()=>c.getMinimumBalanceForRentExemption(size,"finalized"));req(safe(n)&&n>0,"Rent unavailable");rents.set(size,n);}
 const rentPerMarket=Object.values(layouts).reduce((s,[,size])=>s+rents.get(size),0),policyRent=rents.get(166);
 function inspect(t,rows){
  const {a}=t;
  req(!rows.has(str(a.policy)),"Unexpected activated policy");
  const present=Object.keys(layouts).filter(k=>rows.has(str(a[k])));
  if(!present.length)return false;
  req(present.length===8,"Partial market account group");
  const data={};for(const [k,[kind,size]] of Object.entries(layouts)){const x=rows.get(str(a[k]));req(x.owner.equals(HYBRID_PROGRAM_ID)&&!x.executable&&x.data.length===size&&safe(x.lamports)&&x.lamports>=rents.get(size),"Account layout or rent mismatch");data[k]=coder.decode(kind,x.data);}
  const m=data.market,book=data.book,bucket=data.bucket,source=data.source,feed=data.feed;
  req(equal(m.config,a.config)&&equal(m.baseMint,new PublicKey(t.mint))&&equal(m.proposer,admin)&&m.version===1&&equal(book.market,a.market)&&equal(book.config,a.config)&&book.active===false&&book.maxLeverage===10&&book.terms.cap===4,"Market identity or legacy admission mismatch");
  req([book.lpCapital,book.reserved,book.totalShares,book.totalFree,book.totalLocked,book.longOi,book.shortOi,book.protocolFees].every(v=>b(v)===0n),"Unexpected market capital");
  for(const k of ["lpVault","legacyMargin","feeVault"])req(equal(data[k].market,a.market),"Legacy vault identity");
  req(equal(bucket.master,a.master)&&equal(bucket.market,a.market)&&bucket.active===false&&[bucket.reserved,bucket.longOi,bucket.shortOi,bucket.pairedNotional].every(v=>b(v)===0n),"Hybrid bucket not inactive");
  for(const k of ["maxPositionNotional","maxPositionReserve","maxTotalReserved","maxGrossOi","maxSkew"])req(b(bucket.limits[k])===t.limits[k],"Bucket ceiling mismatch");
  req(bucket.limits.maxLeverage===100&&equal(source.market,a.market)&&equal(source.pool,new PublicKey(t.pool))&&equal(source.sourceProgram,new PublicKey(t.program))&&equal(source.publisher,publisher)&&b(source.createdAt)===BigInt(t.createdAt)&&source.version===1&&"mainnet" in source.network,"Source identity");
  req(equal(feed.market,a.market)&&equal(feed.source,a.source)&&equal(feed.publisher,publisher)&&b(feed.sourceCreatedAt)===BigInt(t.createdAt)&&b(feed.latest.sequence)===0n&&feed.status===0,"Feed not pristine");
  return true;
 }
 async function reconcile(t,intent){
  req(intent.mint===t.mint&&intent.instructionSha===t.init&&intent.deploymentSlot===deployment.slot&&safe(intent.fee)&&intent.fee<=20000&&safe(intent.context)&&/^[1-9A-HJ-NP-Za-km-z]{64,88}$/.test(intent.signature)&&/^[a-f0-9]{64}$/.test(intent.messageSha),"Invalid provisioning intent");
  let slot;
  for(let i=0;i<45;i++){
   const r=await read(()=>c.getSignatureStatuses([intent.signature],{searchTransactionHistory:true})),s=r.value[0];
   req(r.value.length===1&&safe(r.context.slot),"Signature response");
   if(s?.confirmationStatus==="finalized"&&s.confirmations===null){req(s.err===null&&safe(s.slot)&&s.slot>=intent.context,"Initialization rejected");slot=s.slot;break;}
   await pause(1250);
  }
  req(safe(slot),"Initialization unresolved; retain intent");
  const r=await read(()=>c.getTransaction(intent.signature,{commitment:"finalized",maxSupportedTransactionVersion:0}));
  req(r?.meta?.err===null&&r.slot===slot&&r.transaction.signatures[0]===intent.signature&&sha256(Buffer.from(r.transaction.message.serialize()))===intent.messageSha&&r.meta.fee===intent.fee,"Provision receipt mismatch");
  floor=Math.max(floor,slot);req(inspect(t,await inventory()),"Finalized market missing");
  const result={symbol:t.symbol,mint:t.mint,signature:intent.signature,slot,fee:intent.fee,market:str(t.a.market),bucket:str(t.a.bucket),feed:str(t.a.feed),active:false,executionAuthorized:false};
  const f=t.symbol+"-initialize-finalized.json";
  if(!existsSync(join(dir,f)))save(f,result);else{const old=load(f);req(json(old)===json(result),"Existing receipt mismatch");}
  emit("DARDO_V4_MARKET_INITIALIZED",result);return result;
 }
 let rows=await inventory();const receipts=[],pending=[];
 for(const t of targets){
  market=t.symbol;const f=t.symbol+"-initialize-intent.json",present=inspect(t,rows);
  if(existsSync(join(dir,f))){receipts.push(await reconcile(t,load(f)));rows=await inventory();}
  else{req(!present,"Target already exists without reviewed intent");pending.push(t);}
 }
 const current=await read(()=>c.getAccountInfoAndContext(admin,{commitment:"finalized",minContextSlot:floor}));
 req(current.context.slot>=floor&&current.value?.owner.equals(SystemProgram.programId)&&!current.value.executable&&current.value.data.length===0&&safe(current.value.lamports),"Admin balance unavailable");
 const required=pending.length*(rentPerMarket+20000)+targets.length*(policyRent+40000)+30000000;
 emit("DARDO_V4_INITIALIZATION_OFFER",{markets:pending.map(t=>t.symbol),alreadyInitialized:receipts.map(r=>r.symbol),balance:current.value.lamports,required,initializationRent:pending.length*rentPerMarket,reservedFuturePolicyRent:targets.length*policyRent,capitalTransfer:0,executionAuthorized:false});
 req(current.value.lamports>=required,"Admin balance insufficient for initialization and policy reserve");
 if(pending.length){
  req(process.stdin.isTTY,"Interactive approval required");
  const rl=createInterface({input:process.stdin,output:process.stdout});try{req(await rl.question("Old trading/worker services stopped. Type INITIALIZE_V4_DEVNET: ")==="INITIALIZE_V4_DEVNET","Approval declined");}finally{rl.close();}
  const adminKey=signer("admin"),riskKey=signer("risk");
  for(const t of pending){
   market=t.symbol;phase="initialize-preflight";
   floor=(await verifyHybridMultivenueDeployment(c,deployment,floor)).context;
   req(!inspect(t,await inventory()),"Market changed before initialization");
   const block=await read(()=>c.getLatestBlockhashAndContext({commitment:"confirmed",minContextSlot:floor}));
   req(safe(block.context.slot)&&block.context.slot>=floor&&safe(block.value.lastValidBlockHeight),"Blockhash context");
   const groups=await buildMarketProvision({idlBytes:idl,mint:t.mint,createdAt:BigInt(t.createdAt),limits:t.limits,evidenceHash:t.digest,expiresAtSlot:BigInt(t.row.exampleExpirySlot),blockhash:block.value.blockhash});
   const g=groups[0];req(g.instructionSha===t.init&&g.packetBytes===850&&g.phase==="initialize-inactive-market","Initialization packet changed");
   const tx=new Transaction({feePayer:admin,recentBlockhash:block.value.blockhash}).add(...g.instructions.map(i=>new TransactionInstruction({programId:new PublicKey(i.program),data:Buffer.from(i.data,"base64"),keys:i.keys.map(k=>({...k,pubkey:new PublicKey(k.pubkey)}))})));
   const fee=await read(()=>c.getFeeForMessage(tx.compileMessage(),"confirmed"));
   req(fee.context.slot>=block.context.slot&&safe(fee.value)&&fee.value>0&&fee.value<=20000,"Fee bound");
   tx.sign(adminKey,riskKey);req(tx.verifySignatures(),"Governance signatures invalid");const wire=tx.serialize(),signature=utils.bytes.bs58.encode(tx.signature);
   const sim=await read(()=>c.simulateTransaction(VersionedTransaction.deserialize(wire),{sigVerify:true,replaceRecentBlockhash:false,commitment:"confirmed",minContextSlot:fee.context.slot}));
   req(safe(sim.context.slot)&&sim.context.slot>=fee.context.slot&&sim.value.err===null,"Initialization simulation rejected");
   const height=await read(()=>c.getBlockHeight({commitment:"confirmed",minContextSlot:sim.context.slot}));req(safe(height)&&height<=block.value.lastValidBlockHeight,"Blockhash expired");
   const intent={mint:t.mint,instructionSha:t.init,deploymentSlot:deployment.slot,signature,messageSha:sha256(tx.serializeMessage()),fee:fee.value,context:sim.context.slot,height:block.value.lastValidBlockHeight};
   save(t.symbol+"-initialize-intent.json",intent);phase="initialize-send";
   try{const returned=await c.sendRawTransaction(wire,{skipPreflight:false,maxRetries:0,preflightCommitment:"confirmed",minContextSlot:sim.context.slot});req(returned===signature,"Submission signature mismatch");}catch{emit("DARDO_V4_INITIALIZATION_RECONCILING",{symbol:t.symbol,signature});}
   phase="initialize-reconcile";receipts.push(await reconcile(t,intent));
  }
 }
 phase="final-verification";rows=await inventory();req(targets.every(t=>inspect(t,rows))&&rows.size===56&&receipts.length===3,"Incomplete initialization");
 const report={deployment,inventoryDigest,markets:receipts,scope:"three-inactive-devnet-markets",executionAuthorized:false,sourcePublicationAuthorized:false,capitalTransfer:0};
 if(!existsSync(join(dir,"markets-initialized.json")))save("markets-initialized.json",report);
 emit("DARDO_V4_MARKETS_INITIALIZED",report);
}
main().catch(e=>{emit("DARDO_V4_INITIALIZATION_BLOCKED",{phase,market,reason:/^[A-Za-z0-9 :_-]{1,120}$/.test(e?.message??"")?e.message:"RPC or custody unavailable",executionAuthorized:false});process.exitCode=1;}).finally(()=>governor?.close());
