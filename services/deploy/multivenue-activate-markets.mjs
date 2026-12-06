// Activate and authorize V4 single-source markets atomically. Devnet only.
// V2 admission does not veto ordinary window volatility; price coherence remains enforced by the deployed ELF.
import {readFileSync,lstatSync,openSync,writeFileSync,fsyncSync,closeSync,existsSync} from "node:fs";
import {join} from "node:path";
import {homedir} from "node:os";
import {createInterface} from "node:readline/promises";
import {Keypair,PublicKey,SystemProgram,SYSVAR_CLOCK_PUBKEY,Transaction,TransactionInstruction,VersionedTransaction,PACKET_DATA_SIZE} from "@solana/web3.js";
import {utils} from "@coral-xyz/anchor";
import {APPROVED} from "./manifest.mjs";
import {buildMarketProvision,marketAddresses} from "./multivenue-provision.mjs";
import {candidateMultivenueCoder,assessHybridFeed} from "../hybrid/snapshot.mjs";
import {candidateScope,sha256,parseMultivenueOracleApproval} from "../hybrid/multivenue-oracle-policy.mjs";
import {parseHybridMultivenueManifest} from "../hybrid/manifest.mjs";
import {verifyHybridMultivenueDeployment} from "../hybrid/review-gateway.mjs";
import {helius,requireCluster,pause} from "../live/runtime.mjs";
import {configuredGovernor} from "../market-data/governor.mjs";
import {HYBRID_PROGRAM_ID,hybridMasterAccounts} from "../../packages/sdk/hybrid.ts";
import {MULTIVENUE_ELF_SHA,MULTIVENUE_IDL_SHA,decodeSingleSourceTail} from "../../packages/sdk/hybrid-risk-v2.ts";
const req=(x,m)=>{if(!x)throw Error(m)},safe=n=>Number.isSafeInteger(n)&&n>=0,b=x=>BigInt(x.toString()),str=x=>String(x);
const json=x=>JSON.stringify(x,(_,v)=>typeof v==="bigint"?String(v):v),emit=(kind,x={})=>console.log(json({kind,...x}));
const custody=join(homedir(),".dardo-custody"),dir=join(custody,"hybrid-multivenue-release-v1"),runtime=join(dir,"runtime-v4");
const pin={slot:529982587,authority:APPROVED.upgrade,elfLength:1239000,capacity:1239000,elfSha:MULTIVENUE_ELF_SHA};
const inventoryDigest="7584bacca8dd5e27cba368de90cf3c00765aff69042d956a16455de9f659d0a0";
const fundSig="5zLyUNG8k96mxfFjBhKgDUFbKerQzG5XHnymCBmzVrrhRQ3hJbPnX6mK5ntowDMUvAuQ3wqurjMbt87EvA8fCDhJ";
const reviewed=[
 {symbol:"CLAUDIA",createdAt:1791337470,notional:"5000000000",digest:"b73957f6aba0c2e829f195d595555598a38c21bd7296c5192eda51e423b8c202",activate:"11ae481012c6cb61b739a94c117bea6a3cfffa9960156e23a029e38a9aeb895b"},
 {symbol:"mihao",createdAt:1792946594,notional:"4093911587",digest:"8cc069abc28b3b2126e0ac5ee67aad72e5114c0fcacc2b34c51c8ea5547bbaf2",activate:"ca13d84f12eaae0a21992cec9037a7c7f898b9e22296db953183cd1857294324"},
 {symbol:"NIO",createdAt:1792598306,notional:"2370478169",digest:"08c8e124820e96e1278f8c07deb70da47fb3a444356db1bca2f85437b40c6643",activate:"b7e5dd32863ca7698a578a624d70eb3ef49b1f7c5b4ec6235f54ada385ee9181"}
];
const admin=new PublicKey(APPROVED.admin),risk=new PublicKey(APPROVED.risk),publisher=new PublicKey(APPROVED.oracle),master=hybridMasterAccounts();
const names=["market","book","lpVault","legacyMargin","feeVault","source","feed","bucket","policy"];
const eq=(a,b)=>a instanceof PublicKey&&a.equals(b);
function priv(p,d=false){const s=lstatSync(p);req((d?s.isDirectory():s.isFile())&&s.uid===process.getuid()&&(s.mode&511)===(d?448:384),"Private custody permissions");return p;}
const bytes=p=>readFileSync(priv(p)),load=n=>JSON.parse(bytes(join(dir,n)));
function save(n,v){const fd=openSync(join(dir,n),"wx",0o600);try{writeFileSync(fd,json(v));fsyncSync(fd);}finally{closeSync(fd);}const d=openSync(dir,"r");try{fsyncSync(d);}finally{closeSync(d);}}
function key(role){const k=Keypair.fromSecretKey(Uint8Array.from(JSON.parse(bytes(join(custody,"dardo-"+role+"-keypair.json")))));req(str(k.publicKey)===APPROVED[role],"Wrong governance signer");return k;}
let phase="startup",market="none",governor;
async function main(){
 req(process.argv.length===3&&process.argv[2]==="--activate","Explicit activation required");
 priv(dir,true);priv(runtime,true);
 const u=load("upgrade-finalized.json"),fund=load("fund-master-50-finalized.json"),initial=load("markets-initialized.json");
 req(Object.keys(pin).every(k=>u.deployment[k]===pin[k]&&initial.deployment[k]===pin[k])&&u.inventoryDigest===inventoryDigest&&initial.inventoryDigest===inventoryDigest&&initial.markets.length===3&&fund.signature===fundSig&&fund.capitalLamports==="51000000000"&&fund.reservedLamports==="0"&&fund.protectedFloorLamports==="100000000"&&fund.master===str(master.master),"Release receipt mismatch");
 const idl=readFileSync(".dardo-data/hybrid-multivenue/adaptive_perps.json");req(sha256(idl)===MULTIVENUE_IDL_SHA,"IDL mismatch");
 const coder=candidateMultivenueCoder(idl);
 const plan=JSON.parse(bytes(".dardo-data/v4-release-plan-nyjlSY/plan.json"));
 req(plan.kind==="DARDO_V4_RELEASE_PLAN"&&plan.context===529954937&&plan.inventoryDigest===inventoryDigest&&plan.candidate.elfSha===MULTIVENUE_ELF_SHA&&plan.executionAuthorized===false,"Reviewed plan mismatch");
 const manifestBytes=bytes(join(runtime,"manifest.json")),oracleBytes=bytes(join(runtime,"oracle-approval.json")),raw=JSON.parse(manifestBytes),oracleApproval=JSON.parse(oracleBytes);
 const manifest=parseHybridMultivenueManifest(raw);
 req(Object.keys(pin).every(k=>manifest.deployment[k]===pin[k])&&manifest.markets.length===3,"Warmup deployment mismatch");
 // An expired oracle lease is never silently renewed. Existing intents can still be reconciled below.
 const targets=reviewed.map(p=>{
  const scope=candidateScope.find(x=>x.symbol===p.symbol),row=plan.markets.find(x=>x.symbol===p.symbol),r=initial.markets.find(x=>x.symbol===p.symbol);
  req(scope&&row&&r?.mint===scope.mint&&["mint","pool","program","payloadSha"].every(k=>row[k]===scope[k])&&row.createdAt===p.createdAt&&row.proposedEvidenceHash===p.digest&&row.approved===false&&row.groups[1].instructionSha===p.activate,"Reviewed activation mismatch");
  const a=marketAddresses(scope.mint),l=row.limits,n=BigInt(p.notional);
  req(r.market===str(a.market)&&r.bucket===str(a.bucket)&&r.feed===str(a.feed)&&l.maxPositionNotional===p.notional&&l.maxGrossOi===str(n*2n)&&l.maxSkew===l.maxGrossOi&&l.maxPositionReserve==="400000000"&&l.maxTotalReserved==="400000000"&&l.maxLeverage===100&&l.minDepth==="1000000000"&&l.minAge==="2592000"&&l.maxVolatilityBps===25&&l.utilizationBps===4000&&l.stressPositionNotional===p.notional&&l.stressGrossOi===l.maxGrossOi,"Reviewed risk terms mismatch");
  const registry=manifest.markets.find(m=>str(m.mint)===scope.mint),source=oracleApproval.markets.find(m=>m.mint===scope.mint);
  req(registry?.singleSource===true&&str(registry.primary.pool)===scope.pool&&str(registry.primary.program)===scope.program&&str(registry.primary.publisher)===APPROVED.oracle&&registry.primary.createdAt===BigInt(p.createdAt)&&source?.evidenceHash===p.digest&&source.pool===scope.pool&&source.program===scope.program&&source.payloadSha===scope.payloadSha,"Warmup scope mismatch");
  return {...p,...scope,a,limits:Object.fromEntries(Object.entries(l).map(([k,v])=>[k,typeof v==="string"?BigInt(v):v]))};
 });
 const targetSet=new Set(targets.flatMap(t=>names.map(k=>str(t.a[k]))));req(targetSet.size===27,"Target collision");
 governor=configuredGovernor();req(governor?.status().open,"Shared Helius budget unavailable");
 const rpc=helius("devnet"),c=rpc.connection;await requireCluster(rpc);let floor=(await verifyHybridMultivenueDeployment(c,pin)).context;
 async function read(fn){for(let i=0;;i++){try{return await fn();}catch(e){if(i>=3||!/rate_budget|429|timeout|timed out|fetch failed|socket|503|502|minimum context slot/i.test(String(e?.message)))throw e;await pause(1000*(i+1));}}}
 const rent=await read(()=>c.getMinimumBalanceForRentExemption(166,"finalized"));req(safe(rent)&&rent>0,"Rent unavailable");
 function decode(kind,x,size){req(x?.owner.equals(HYBRID_PROGRAM_ID)&&!x.executable&&x.data.length===size,"Account identity mismatch");return coder.decode(kind,x.data);}
 async function inventory(){
  const s=await read(()=>c.getProgramAccounts(HYBRID_PROGRAM_ID,{commitment:"finalized",withContext:true,minContextSlot:floor}));req(safe(s.context.slot)&&s.context.slot>=floor&&s.value.length>=56&&s.value.length<=59,"Inventory changed");floor=s.context.slot;
  const rows=new Map(s.value.map(x=>[str(x.pubkey),x.account]));req(rows.size===s.value.length,"Inventory duplicate");
  const mv=decode("hybridMasterVault",rows.get(str(master.master)),66),mInfo=rows.get(str(master.master));
  req(b(mv.capital)===51000000000n&&b(mv.reserved)===0n&&b(mv.protectedFloor)===100000000n&&mInfo.lamports===fund.actualLamports&&eq(mv.config,master.config),"Master not flat or funded");
  const old=s.value.filter(x=>!targetSet.has(str(x.pubkey))).map(({pubkey,account})=>{const d=Buffer.from(account.data);let l=account.lamports;if(pubkey.equals(master.master)){req(d.readBigUInt64LE(40)===51000000000n,"Master layout");d.writeBigUInt64LE(1000000000n,40);l-=50000000000;}return [str(pubkey),l,d.toString("base64")];}).sort((a,b)=>a[0].localeCompare(b[0]));
  req(old.length===32&&sha256(json(old))===inventoryDigest,"Original inventory changed");
  const cfg=decode("globalConfig",rows.get(str(master.config)),74);req(eq(cfg.admin,admin)&&eq(cfg.riskAuthority,risk)&&cfg.maxLeverage===100,"Governance configuration mismatch");
  return rows;
 }
 function inspect(t,rows){
  const a=t.a,book=decode("marketBook",rows.get(str(a.book)),153),bucket=decode("hybridMarketBucket",rows.get(str(a.bucket)),147),m=decode("market",rows.get(str(a.market)),107),source=decode("sourceConfig",rows.get(str(a.source)),147);
  req(eq(m.baseMint,new PublicKey(t.mint))&&eq(m.config,a.config)&&m.version===1&&eq(book.market,a.market)&&eq(book.config,a.config)&&book.maxLeverage===10&&!book.active&&[book.reserved,book.totalLocked,book.longOi,book.shortOi].every(v=>b(v)===0n)&&eq(bucket.master,a.master)&&eq(bucket.market,a.market)&&[bucket.reserved,bucket.longOi,bucket.shortOi,bucket.pairedNotional].every(v=>b(v)===0n),"Market exposure or identity mismatch");
  for(const k of ["maxPositionNotional","maxPositionReserve","maxTotalReserved","maxGrossOi","maxSkew"])req(b(bucket.limits[k])===t.limits[k],"Bucket limit changed");
  req(bucket.limits.maxLeverage===100&&eq(source.market,a.market)&&eq(source.pool,new PublicKey(t.pool))&&eq(source.sourceProgram,new PublicKey(t.program))&&eq(source.publisher,publisher)&&b(source.createdAt)===BigInt(t.createdAt)&&source.version===1&&"mainnet" in source.network,"Source pin mismatch");
  const p=rows.get(str(a.policy));
  if(!p){req(!bucket.active&&book.terms.cap===4,"Unexpected partial activation");return null;}
  req(bucket.active&&book.terms.cap===255&&p.owner.equals(HYBRID_PROGRAM_ID)&&!p.executable&&p.data.length===166&&p.lamports>=rent,"Unexpected policy layout");
  const v=coder.decode("hybridRiskPolicy",Buffer.from(p.data).subarray(0,102));req(eq(v.bucket,a.bucket),"Policy identity");
  for(const k of ["maxPositionNotional","maxPositionReserve","maxTotalReserved","maxGrossOi","maxSkew","minDepth","minAge","maxLeverage","maxVolatilityBps","utilizationBps"])req(b(v.limits[k])===b(t.limits[k]),"Policy terms mismatch");
  const tail=decodeSingleSourceTail(p.data,{maxPositionNotional:t.limits.maxPositionNotional,maxGrossOi:t.limits.maxGrossOi},BigInt(floor));
  req(tail.evidenceHash===t.digest&&tail.stressPositionNotional===t.limits.stressPositionNotional&&tail.stressGrossOi===t.limits.stressGrossOi,"Policy evidence mismatch");
  return tail;
 }
 async function live(t){
  const r=await read(()=>c.getMultipleAccountsInfoAndContext([t.a.feed,t.a.source,SYSVAR_CLOCK_PUBKEY],{commitment:"confirmed",minContextSlot:floor}));
  req(safe(r.context.slot)&&r.context.slot>=floor&&r.value.length===3,"Oracle context");
  const f=decode("priceFeed",r.value[0],2256),src=decode("sourceConfig",r.value[1],147),clock=r.value[2];
  req(eq(f.market,t.a.market)&&eq(f.source,t.a.source)&&eq(f.publisher,publisher)&&eq(src.market,t.a.market)&&eq(src.publisher,publisher)&&eq(src.pool,new PublicKey(t.pool))&&eq(src.sourceProgram,new PublicKey(t.program))&&b(f.sourceCreatedAt)===BigInt(t.createdAt)&&b(src.createdAt)===BigInt(t.createdAt)&&src.version===1&&"mainnet" in src.network,"Oracle identity");
  req(clock?.owner.toBase58()==="Sysvar1111111111111111111111111111111111111"&&!clock.executable&&clock.data.length===40,"Clock identity");
  const slot=clock.data.readBigUInt64LE(0),now=clock.data.readBigInt64LE(32);req(slot<=BigInt(r.context.slot)&&BigInt(r.context.slot)-slot<=32n&&now>0n,"Clock context");
  const o=assessHybridFeed(f,now),cap=o.status==="Active"&&o.spotFast<=25n&&o.fastSlow<=40n?100:10;
  return {...o,context:r.context.slot,slot,sourceCap:cap};
 }
 const eligible=(t,o)=>o.status==="Active"&&o.age>=t.limits.minAge&&o.depth>=t.limits.minDepth&&o.depth>=t.limits.stressPositionNotional&&o.depth*2n>=t.limits.stressGrossOi&&o.volatility<=300n;
 function assertLease(){req(bytes(join(runtime,"manifest.json")).equals(manifestBytes)&&bytes(join(runtime,"oracle-approval.json")).equals(oracleBytes),"Warmup lease changed");parseMultivenueOracleApproval(oracleApproval,manifest,sha256(manifestBytes),oracleApproval.ownerApprovalId);}
 async function reconcile(t,p){
  req(p.mint===t.mint&&p.evidenceHash===t.digest&&p.deploymentSlot===pin.slot&&safe(p.context)&&safe(p.fee)&&p.fee>0&&p.fee<=20000&&safe(p.expiresAtSlot)&&/^[a-f0-9]{64}$/.test(p.messageSha)&&/^[1-9A-HJ-NP-Za-km-z]{64,88}$/.test(p.signature),"Activation intent mismatch");
  let slot;
  for(let i=0;i<45;i++){const r=await read(()=>c.getSignatureStatuses([p.signature],{searchTransactionHistory:true})),s=r.value[0];req(safe(r.context.slot)&&r.value.length===1,"Receipt context");if(s?.confirmationStatus==="finalized"&&s.confirmations===null){req(s.err===null&&safe(s.slot)&&s.slot>=p.context,"Activation rejected");slot=s.slot;break;}await pause(1250);}
  req(safe(slot),"Activation unresolved; reconcile only");
  const r=await read(()=>c.getTransaction(p.signature,{commitment:"finalized",maxSupportedTransactionVersion:0}));
  req(r?.meta?.err===null&&r.slot===slot&&r.transaction.signatures[0]===p.signature&&sha256(Buffer.from(r.transaction.message.serialize()))===p.messageSha&&r.meta.fee===p.fee,"Activation receipt mismatch");
  floor=Math.max(floor,slot);const tail=inspect(t,await inventory());req(tail&&tail.expiresAtSlot===BigInt(p.expiresAtSlot),"Final policy missing");
  const result={symbol:t.symbol,mint:t.mint,signature:p.signature,slot,fee:p.fee,policy:str(t.a.policy),evidenceHash:t.digest,expiresAtSlot:p.expiresAtSlot,configuredMaxLeverage:100,ordinaryVolatilityVeto:false,executionAuthorized:false};
  const n=t.symbol+"-activate-finalized.json";if(!existsSync(join(dir,n)))save(n,result);else req(json(load(n))===json(result),"Receipt changed");
  emit("DARDO_V4_MARKET_AUTHORIZED",result);return result;
 }
 let rows=await inventory();const receipts=[],pending=[];
 for(const t of targets){market=t.symbol;const p=t.symbol+"-activate-intent.json",tail=inspect(t,rows);if(existsSync(join(dir,p))){receipts.push(await reconcile(t,load(p)));rows=await inventory();}else{req(!tail,"Policy exists without intent");pending.push(t);}}
 if(pending.length){
  assertLease();
  const wallet=await read(()=>c.getAccountInfoAndContext(admin,{commitment:"finalized",minContextSlot:floor}));req(wallet.context.slot>=floor&&wallet.value?.owner.equals(SystemProgram.programId)&&!wallet.value.executable&&wallet.value.data.length===0&&safe(wallet.value.lamports)&&wallet.value.lamports>=30000000+pending.length*(rent+20000),"Insufficient admin headroom");
  const offers=[];for(const t of pending){const o=await live(t);offers.push({symbol:t.symbol,...o,eligible:eligible(t,o),configuredMaxLeverage:100,maxPositionNotional:t.limits.maxPositionNotional,maxPositionReserve:t.limits.maxPositionReserve});}
  emit("DARDO_V4_ACTIVATION_OFFER",{markets:offers,capitalLamports:"51000000000",ordinaryVolatilityVeto:false,initialActivationVolatilityCeilingBps:300,sourceCoherenceLimitsBps:[25,40],economicPolicyApproved:false,devnetOnly:true});
  req(offers.every(x=>x.eligible),"Warmup or live depth unavailable");
  req(process.stdin.isTTY,"Interactive approval required");const rl=createInterface({input:process.stdin,output:process.stdout});
  try{req(await rl.question("Authorize reviewed experimental 100x policies on Devnet only (economics unverified). Type AUTHORIZE_V4_100X_DEVNET: ")==="AUTHORIZE_V4_100X_DEVNET","Approval declined");}finally{rl.close();}
  const ak=key("admin"),rk=key("risk");
  for(const t of pending){
   market=t.symbol;phase="activation-preflight";assertLease();floor=(await verifyHybridMultivenueDeployment(c,pin,floor)).context;req(!inspect(t,await inventory()),"Market already activated");
   const o=await live(t);req(eligible(t,o),"Live feed or depth changed");
   const block=await read(()=>c.getLatestBlockhashAndContext({commitment:"confirmed",minContextSlot:o.context}));req(safe(block.context.slot)&&block.context.slot>=o.context&&safe(block.value.lastValidBlockHeight),"Blockhash context");
   const expiry=block.context.slot+100000;
   const g=await buildMarketProvision({idlBytes:idl,mint:t.mint,createdAt:BigInt(t.createdAt),limits:t.limits,evidenceHash:t.digest,expiresAtSlot:BigInt(expiry),blockhash:block.value.blockhash});
   req(g[1].instructionSha===t.activate&&g[1].phase==="activate-after-authenticated-warmup"&&g[2].phase==="authorize-100x-after-explicit-risk-approval","Reviewed instruction changed");
   const tx=new Transaction({feePayer:admin,recentBlockhash:block.value.blockhash}).add(...g.slice(1).flatMap(x=>x.instructions).map(i=>new TransactionInstruction({programId:new PublicKey(i.program),data:Buffer.from(i.data,"base64"),keys:i.keys.map(k=>({...k,pubkey:new PublicKey(k.pubkey)}))})));
   const msg=tx.compileMessage();req(msg.header.numRequiredSignatures===2&&msg.accountKeys[0].equals(admin)&&msg.accountKeys[1].equals(risk)&&new VersionedTransaction(msg).serialize().length<=PACKET_DATA_SIZE,"Combined packet limit or signer mismatch");
   const fee=await read(()=>c.getFeeForMessage(msg,"confirmed"));req(safe(fee.context.slot)&&fee.context.slot>=block.context.slot&&safe(fee.value)&&fee.value>0&&fee.value<=20000,"Fee bound");
   tx.sign(ak,rk);req(tx.verifySignatures(),"Governance signature mismatch");const wire=tx.serialize(),signature=utils.bytes.bs58.encode(tx.signature);
   const sim=await read(()=>c.simulateTransaction(VersionedTransaction.deserialize(wire),{sigVerify:true,replaceRecentBlockhash:false,commitment:"confirmed",minContextSlot:fee.context.slot}));req(safe(sim.context.slot)&&sim.context.slot>=fee.context.slot&&sim.value.err===null,"Atomic activation simulation rejected");
   const height=await read(()=>c.getBlockHeight({commitment:"confirmed",minContextSlot:sim.context.slot}));req(safe(height)&&height<=block.value.lastValidBlockHeight,"Blockhash expired");assertLease();
   const p={mint:t.mint,evidenceHash:t.digest,deploymentSlot:pin.slot,expiresAtSlot:expiry,signature,messageSha:sha256(tx.serializeMessage()),fee:fee.value,context:sim.context.slot,height:block.value.lastValidBlockHeight};
   save(t.symbol+"-activate-intent.json",p);phase="activation-send";
   try{const sent=await c.sendRawTransaction(wire,{skipPreflight:false,maxRetries:0,preflightCommitment:"confirmed",minContextSlot:sim.context.slot});req(sent===signature,"Signature mismatch");}catch{emit("DARDO_V4_ACTIVATION_RECONCILING",{symbol:t.symbol,signature});}
   phase="activation-reconcile";receipts.push(await reconcile(t,p));
  }
 }
 phase="final-verification";rows=await inventory();req(rows.size===59&&receipts.length===3&&targets.every(t=>inspect(t,rows)),"Incomplete activation");
 const report={deployment:pin,capitalLamports:"51000000000",markets:receipts,ordinaryVolatilityVeto:false,executionAuthorized:false,ownerRuntimeArmed:false,economicPolicyApproved:false};
 if(!existsSync(join(dir,"markets-authorized.json")))save("markets-authorized.json",report);
 const feeds=[];for(const t of targets){try{const o=await live(t);feeds.push({symbol:t.symbol,...o});}catch{feeds.push({symbol:t.symbol,status:"Unavailable"});}}
 emit("DARDO_V4_MARKETS_AUTHORIZED",{...report,feeds});
}
main().catch(e=>{emit("DARDO_V4_ACTIVATION_BLOCKED",{phase,market,reason:/^[A-Za-z0-9 :_-]{1,120}$/.test(e?.message??"")?e.message:"RPC or custody unavailable",executionAuthorized:false});process.exitCode=1;}).finally(()=>governor?.close());
