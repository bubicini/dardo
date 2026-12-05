// H5.3d2: atomic inactive bootstrap with explicit consent, one send and durable reconciliation.
// No activation, pause, marker, oracle or keeper changes.
import assert from "node:assert/strict";
import {readFileSync,lstatSync,openSync,writeFileSync,fsyncSync,closeSync,existsSync} from "node:fs";
import {homedir} from "node:os";
import {join} from "node:path";
import {execFileSync} from "node:child_process";
import {createInterface} from "node:readline/promises";
import {createHash} from "node:crypto";
import {Program,BN,utils} from "@coral-xyz/anchor";
import {Keypair,PublicKey,SystemProgram,SYSVAR_CLOCK_PUBKEY,Transaction,VersionedTransaction} from "@solana/web3.js";
import {APPROVED,CANDIDATE} from "./manifest.mjs";
import {configuredGovernor} from "../market-data/governor.mjs";
import {helius,requireCluster,pause} from "../live/runtime.mjs";
import {verifyHybridDeployment,HYBRID_ELF_SHA} from "../hybrid/review-gateway.mjs";
import {candidateCoder,assessHybridFeed} from "../hybrid/snapshot.mjs";
import {HYBRID_PROGRAM_ID,hybridMarketAccounts} from "../../packages/sdk/hybrid.ts";
const deployment={slot:529699715,authority:APPROVED.upgrade,elfLength:1133984,capacity:1133984,elfSha:HYBRID_ELF_SHA};
const payer=new PublicKey(APPROVED.deployer),admin=new PublicKey(APPROVED.admin),risk=new PublicKey(APPROVED.risk),publisher=new PublicKey(APPROVED.oracle);
const mint=new PublicKey(CANDIDATE.mint),wsol=new PublicKey("So11111111111111111111111111111111111111112");
const pd=(name,...keys)=>PublicKey.findProgramAddressSync([Buffer.from(name),...keys.map(k=>k instanceof PublicKey?k.toBuffer():k)],HYBRID_PROGRAM_ID)[0];
const market=pd("market",mint,wsol,Buffer.from([1,0])),a=hybridMarketAccounts(market,"live"),source=pd("source-config",market);
const initialCapital=1000000000,protectedFloor=100000000,adminHeadroom=50000000,payerHeadroom=100000000;
const limits={maxPositionNotional:2000000000,maxPositionReserve:20000000,maxTotalReserved:200000000,maxGrossOi:4000000000,maxSkew:2000000000,maxLeverage:100};
const policy={...limits,minDepth:10000000000,minAge:2592000,maxVolatilityBps:25,utilizationBps:4000};
const bn=n=>new BN(String(n)),safe=n=>Number.isSafeInteger(n)&&n>=0,bi=n=>BigInt(n.toString()),json=x=>JSON.stringify(x,(_,v)=>typeof v==="bigint"?v.toString():v,2);
function sysBalance(info,allowAbsent=false){
 if(info===null&&allowAbsent)return 0;
 assert.ok(info&&info.owner.equals(SystemProgram.programId)&&!info.executable&&info.data.length===0&&safe(info.lamports),"Invalid role account");
 return info.lamports;
}
const custody=join(homedir(),".dardo-custody"),dir=join(custody,"hybrid-candidate-stage-v1");
const intentPath=join(dir,"bootstrap-intent.json"),receiptPath=join(dir,"bootstrap-finalized.json");
const digest="c31432af829eaf8a1397190b08da0a9f48055cc5e77b74c776336ff915aead7e";
const hash=bytes=>createHash("sha256").update(bytes).digest("hex");
let phase="read";
function privatePath(path,directory=false){
 const st=lstatSync(path);assert.ok((directory?st.isDirectory():st.isFile())&&st.uid===process.getuid()&&(st.mode&511)===(directory?448:384),"Private custody permissions");
}
function key(role){
 const path=join(custody,"dardo-"+role+"-keypair.json");privatePath(path);
 const k=Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(path,"utf8"))));assert.equal(k.publicKey.toBase58(),APPROVED[role],"Wrong signer");return k;
}
function persist(path,row){
 const fd=openSync(path,"wx",0o600);try{writeFileSync(fd,json(row));fsyncSync(fd);}finally{closeSync(fd);}
 const d=openSync(dir,"r");try{fsyncSync(d);}finally{closeSync(d);}
}
function preflight(mode){
 const result=JSON.parse(execFileSync(process.execPath,["services/deploy/hybrid-candidate-preflight.mjs",".dardo-data/wallet-first-pilot/adaptive_perps.so",".dardo-data/hybrid-h31-nonfixture/adaptive_perps.so",mode,"GLGgys6swGc72Qa6cBbn3y774CRzCDiDRUrjXPvjyqtL"],{encoding:"utf8",timeout:90000,maxBuffer:256000,stdio:["ignore","pipe","pipe"],env:{...process.env,DARDO_EXPECTED_INVENTORY:digest,DARDO_FINALIZED_UPGRADE_SLOT:String(deployment.slot)}}));
 assert.equal(result.inventory.digest,digest);assert.equal(result.inventory.accounts,27);assert.equal(result.inventory.openPositions,0);assert.equal(result.recovery.address,"BrNhqJaxXVWg36d64TFFtB1XLgFRcmNTMYyARnFe7ZEj");return result;
}
async function main(){
 const mode=process.argv[2];assert.ok(["bootstrap","reconcile"].includes(mode)&&process.argv.length===3,"Explicit mode required");
 privatePath(custody,true);privatePath(dir,true);privatePath(join(dir,"upgrade-finalized.json"));
 const upgrade=JSON.parse(readFileSync(join(dir,"upgrade-finalized.json"),"utf8"));
 assert.equal(upgrade.finalizedSlot,deployment.slot);assert.equal(upgrade.current.payloadSha,deployment.elfSha);assert.equal(upgrade.inventory.digest,digest);assert.equal(upgrade.hybridActivated,false);
 assert.ok(configuredGovernor(),"Shared RPC governor required");
 const idl=readFileSync(".dardo-data/hybrid-h31-nonfixture/adaptive_perps.json"),coder=candidateCoder(idl),program=new Program(JSON.parse(idl.toString()),{});
 const rpc=helius("devnet");await requireCluster(rpc);const c=rpc.connection;
 async function snapshot(minimum=529702293){
 const pin=await verifyHybridDeployment(c,deployment,minimum);
 const keys=[a.config,market,a.book,source,a.feed,a.master,a.treasury,a.marginVault,a.bucket,a.policy,payer,admin,risk,SYSVAR_CLOCK_PUBKEY];
 const {context,value}=await c.getMultipleAccountsInfoAndContext(keys,{commitment:"finalized",minContextSlot:pin.context});
 assert.ok(safe(context.slot)&&context.slot>=pin.context&&value.length===keys.length,"Invalid context");
 const decode=(name,index,size)=>{
  const row=value[index];assert.ok(row&&row.owner.equals(HYBRID_PROGRAM_ID)&&!row.executable&&row.data.length===size,"Invalid "+name);
  return coder.decode(name,Buffer.from(row.data));
 };
 const cfg=decode("globalConfig",0,74),m=decode("market",1,107),book=decode("marketBook",2,153),src=decode("sourceConfig",3,147),feed=decode("priceFeed",4,2256);
 assert.ok(cfg.admin.equals(admin)&&cfg.riskAuthority.equals(risk)&&cfg.maxLeverage===100,"Config mismatch");
 assert.ok(m.config.equals(a.config)&&m.baseMint.equals(mint)&&m.version===1&&book.market.equals(market)&&book.config.equals(a.config)&&book.maxLeverage===100&&book.terms.cap<=4,"Unexpected TROLL legacy market");
 assert.ok([book.reserved,book.totalLocked,book.longOi,book.shortOi].every(x=>bi(x)===0n),"Legacy exposure exists");
 assert.ok(src.market.equals(market)&&src.pool.toBase58()===CANDIDATE.pool&&src.sourceProgram.toBase58()==="pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA"&&src.publisher.equals(publisher)&&src.version===1&&"mainnet" in src.network,"Source identity mismatch");
 assert.ok(feed.market.equals(market)&&feed.source.equals(source)&&feed.publisher.equals(publisher)&&bi(feed.sourceCreatedAt)===bi(src.createdAt),"Feed identity mismatch");
 assert.ok(value[9]===null,"Hybrid policy already exists; activation not authorized");
 const balances={deployer:sysBalance(value[10]),admin:sysBalance(value[11]),risk:sysBalance(value[12],true)};
 const clock=value[13];assert.ok(clock&&clock.owner.toBase58()==="Sysvar1111111111111111111111111111111111111"&&!clock.executable&&clock.data.length===40,"Clock identity");
 const now=Buffer.from(clock.data).readBigInt64LE(32),clockSlot=Buffer.from(clock.data).readBigUInt64LE(0);
 assert.ok(now>0n&&clockSlot<=BigInt(context.slot)&&BigInt(context.slot)-clockSlot<=32n,"Clock context");
 const oracle=assessHybridFeed(feed,now);
 const rentSizes=[66,49,147,102],rents=Object.fromEntries(await Promise.all(rentSizes.map(async size=>[size,await c.getMinimumBalanceForRentExemption(size,"finalized")])));
 assert.ok(Object.values(rents).every(n=>safe(n)&&n>0),"Invalid rent quote");
 return {context,value,book,src,oracle,balances,rents};
 }
 function checkState(post,rents){
 const postDecode=(name,i,size)=>{
  const row=post[i];assert.ok(row&&row.owner.equals(HYBRID_PROGRAM_ID)&&!row.executable&&safe(row.lamports)&&row.data.length===size,"Invalid bootstrap account");
  return coder.decode(name,Buffer.from(row.data));
 };
 const v=postDecode("hybridMasterVault",0,66),t=postDecode("hybridTreasury",1,49),margin=postDecode("hybridMarginVault",2,49),bucket=postDecode("hybridMarketBucket",3,147);
 assert.ok(v.config.equals(a.config)&&bi(v.capital)===BigInt(initialCapital)&&bi(v.protectedFloor)===BigInt(protectedFloor)&&bi(v.reserved)===0n&&v.version===1,"Master mismatch");
 assert.ok(t.master.equals(a.master)&&margin.master.equals(a.master)&&bi(t.accrued)===0n&&bi(margin.locked)===0n,"Vault mismatch");
 assert.ok(bucket.master.equals(a.master)&&bucket.market.equals(market)&&!bucket.active&&[bucket.reserved,bucket.longOi,bucket.shortOi,bucket.pairedNotional].every(x=>bi(x)===0n),"Bucket mismatch");
 assert.ok(Object.entries(limits).every(([k,n])=>bi(bucket.limits[k])===BigInt(n)),"Bucket limits mismatch");
 assert.equal(post[0].lamports,rents[66]+initialCapital);assert.equal(post[1].lamports,rents[49]);assert.equal(post[2].lamports,rents[49]);assert.equal(post[3].lamports,rents[147]);
 }
 async function reconcile(intent){
 assert.equal(intent.inventoryDigest,digest);assert.equal(intent.master,a.master.toBase58());assert.equal(intent.bucket,a.bucket.toBase58());assert.equal(intent.initialCapital,initialCapital);assert.equal(intent.protectedFloor,protectedFloor);
 assert.ok(/^[1-9A-HJ-NP-Za-km-z]{64,88}$/.test(intent.signature)&&/^[a-f0-9]{64}$/.test(intent.messageSha)&&safe(intent.context)&&safe(intent.fee)&&intent.fee>0&&intent.fee<=20000&&safe(intent.topup)&&intent.topup<=943608125,"Invalid bootstrap intent");
 let final;for(let i=0;i<30;i++){
  const response=await c.getSignatureStatuses([intent.signature],{searchTransactionHistory:true});
  assert.ok(safe(response.context.slot)&&response.context.slot>=intent.context&&response.value.length===1,"Status context");
  const st=response.value[0];if(st?.confirmationStatus==="finalized"){assert.equal(st.err,null,"Finalized bootstrap failed; no retry");assert.ok(st.confirmations===null&&safe(st.slot)&&st.slot>=intent.context,"Receipt slot");final=st;break;}
  await pause(1500);
 }
 assert.ok(final,"Bootstrap confirmation unresolved; reconcile only");
 const receipt=await c.getTransaction(intent.signature,{commitment:"finalized",maxSupportedTransactionVersion:0});
 assert.ok(receipt?.meta&&receipt.meta.err===null&&receipt.slot===final.slot&&receipt.transaction.signatures[0]===intent.signature,"Receipt mismatch");
 assert.equal(hash(Buffer.from(receipt.transaction.message.serialize())),intent.messageSha,"Receipt message mismatch");assert.equal(receipt.meta.fee,intent.fee);
 const after=await snapshot(final.slot);checkState(after.value.slice(5,9),after.rents);
 const inventory=preflight("bootstrapped");assert.equal(inventory.inventory.digest,digest);assert.equal(after.book.terms.cap,0);assert.equal(after.book.active,true);
 assert.equal(receipt.meta.preBalances[0]-receipt.meta.postBalances[0],intent.topup+intent.fee,"Payer debit mismatch");
 assert.equal(after.balances.deployer,intent.payerBefore-intent.topup-intent.fee);assert.equal(after.balances.admin,intent.adminBefore+intent.topup-initialCapital-intent.bootstrapRent);
 const report={kind:"HYBRID_H53D2_INACTIVE_BOOTSTRAP_FINALIZED",signature:intent.signature,finalizedSlot:final.slot,context:after.context.slot,balances:after.balances,master:intent.master,bucket:intent.bucket,initialCapital,protectedFloor,freeCapacity:initialCapital-protectedFloor,limits,policyProposal:policy,bootstrapRent:intent.bootstrapRent,fee:intent.fee,legacyInventoryDigest:digest,legacyActive:true,legacyCap:0,bucketActive:false,hybridActivated:false,executionAuthorized:false};
 if(!existsSync(receiptPath))persist(receiptPath,report);console.log(json(report));
 }
 if(mode==="reconcile"){privatePath(intentPath);await reconcile(JSON.parse(readFileSync(intentPath,"utf8")));return;}
 assert.ok(!existsSync(intentPath)&&!existsSync(receiptPath),"Existing bootstrap intent; reconcile only");
 const inventory=preflight("installed");
 const before=await snapshot(inventory.inventorySlot);
 assert.ok(before.value.slice(5,10).every(x=>x===null),"Hybrid state exists");
 const proposal=(s)=>({balances:s.balances,rents:s.rents,topup:Math.max(0,initialCapital+s.rents[66]+2*s.rents[49]+s.rents[147]+adminHeadroom-s.balances.admin)});
 const offer=proposal(before);assert.ok(offer.topup<=943608125&&offer.balances.deployer-offer.topup-20000>=payerHeadroom,"Approved proposal exceeds funding bound");
 console.log(json({kind:"H53D2_BOOTSTRAP_QUOTE",...offer,initialCapital,protectedFloor,limits,maximumFee:20000,hybridActivated:false}));
 assert.ok(process.stdin.isTTY,"Interactive owner approval required");
 const rl=createInterface({input:process.stdin,output:process.stdout});
 try{
 assert.equal(await rl.question("Confirm services stopped and no pending signatures. Type FLAT_AND_STOPPED: "),"FLAT_AND_STOPPED");
 assert.equal(await rl.question("Initialize 1 SOL vault, 0.1 SOL protected and currently not withdrawable; bucket stays inactive. Type INIT_DEVNET_HYBRID_1SOL: "),"INIT_DEVNET_HYBRID_1SOL","Owner did not authorize");
 }finally{rl.close();}
 const freshInventory=preflight("installed");
 const {context,value,book,src,oracle,balances,rents}=await snapshot(freshInventory.inventorySlot);
 assert.ok(value.slice(5,10).every(x=>x===null),"Hybrid state exists");
 assert.deepEqual(proposal({balances,rents}),offer,"Quote changed");
 assert.equal(book.active,true);assert.equal(book.terms.cap,0);
 const bootstrapRent=rents[66]+2*rents[49]+rents[147],topup=Math.max(0,initialCapital+bootstrapRent+adminHeadroom-balances.admin);
 const gov={config:a.config,master:a.master,admin,riskAuthority:risk};
 const limitArgs=Object.fromEntries(Object.entries(limits).map(([k,v])=>[k,k==="maxLeverage"?v:bn(v)]));
 const instructions=[...(topup?[SystemProgram.transfer({fromPubkey:payer,toPubkey:admin,lamports:topup})]:[]),
  await program.methods.initializeHybridMaster(bn(initialCapital),bn(protectedFloor)).accountsStrict({...gov,treasury:a.treasury,marginVault:a.marginVault,systemProgram:SystemProgram.programId}).instruction(),
  await program.methods.initializeHybridBucket(limitArgs).accountsStrict({...gov,market,bucket:a.bucket,systemProgram:SystemProgram.programId}).instruction()];
 const block=await c.getLatestBlockhashAndContext({commitment:"finalized",minContextSlot:context.slot});
 assert.ok(block.context.slot>=context.slot,"Block context");
 const tx=new Transaction({feePayer:payer,recentBlockhash:block.value.blockhash}).add(...instructions);
 const feeQuote=await c.getFeeForMessage(tx.compileMessage(),{commitment:"finalized",minContextSlot:context.slot});
 const fee=feeQuote.value;
 assert.ok(feeQuote.context.slot>=context.slot&&safe(fee)&&fee>0&&fee<=20000,"Bootstrap fee bound");
 const estimatedPayer=balances.deployer-topup-fee;
 assert.ok(estimatedPayer>=payerHeadroom,"Insufficient test capital for proposed bootstrap");
 assert.ok(!instructions.some(ix=>ix.keys.some(k=>k.pubkey.equals(a.book)&&k.isWritable)),"Bootstrap must not write legacy book");
 tx.sign(key("deployer"),key("admin"),key("risk"));assert.ok(tx.verifySignatures(),"Invalid bootstrap signatures");
 const wire=tx.serialize();assert.ok(wire.length<=1232,"Bootstrap packet exceeds size");
 const sim=await c.simulateTransaction(VersionedTransaction.deserialize(wire),{sigVerify:true,commitment:"finalized",minContextSlot:context.slot,accounts:{encoding:"base64",addresses:[a.master,a.treasury,a.marginVault,a.bucket].map(x=>x.toBase58())}});
 assert.ok(sim.context.slot>=context.slot&&sim.value.err===null&&safe(sim.value.unitsConsumed)&&sim.value.unitsConsumed>0,"Signed bootstrap simulation rejected");
 assert.ok(Array.isArray(sim.value.accounts)&&sim.value.accounts.length===4,"Missing simulation accounts");
 checkState(sim.value.accounts.map(row=>{assert.ok(row&&row.data[1]==="base64","Invalid simulated account");return {...row,owner:new PublicKey(row.owner),data:Buffer.from(row.data[0],"base64")};}),rents);
 const signature=utils.bytes.bs58.encode(tx.signature),intent={signature,messageSha:hash(tx.serializeMessage()),context:sim.context.slot,lastValidBlockHeight:block.value.lastValidBlockHeight,inventoryDigest:digest,master:a.master.toBase58(),bucket:a.bucket.toBase58(),initialCapital,protectedFloor,topup,bootstrapRent,fee,payerBefore:balances.deployer,adminBefore:balances.admin,signedSimulationCU:sim.value.unitsConsumed};
 persist(intentPath,intent);phase="submission";console.log(json({kind:"H53D2_BOOTSTRAP_INTENT",...intent}));
 assert.equal(await c.sendRawTransaction(wire,{skipPreflight:false,preflightCommitment:"finalized",maxRetries:0,minContextSlot:sim.context.slot}),signature,"Signature mismatch; reconcile only");
 await reconcile(intent);
}
main().catch(e=>{console.log(json({kind:"H53D2_BLOCKED",phase,reason:e instanceof assert.AssertionError?String(e.message).split("\n")[0]:"RPC, custody, preflight or instruction mismatch",next:existsSync(intentPath)?"RECONCILE_ONLY":"NO_SUBMISSION_INTENT"}));process.exitCode=1;});
