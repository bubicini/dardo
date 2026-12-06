// One explicit 50 SOL Devnet accounting deposit; no market activation or change of risk limits.
// Can run while the bounded V4 warmup process publishes only the three existing price feeds.
import {readFileSync,lstatSync,openSync,writeFileSync,fsyncSync,closeSync,existsSync} from "node:fs";
import {join} from "node:path";
import {homedir} from "node:os";
import {createInterface} from "node:readline/promises";
import {BN,Program,utils} from "@coral-xyz/anchor";
import {PublicKey,Keypair,SystemProgram,Transaction,VersionedTransaction} from "@solana/web3.js";
import {APPROVED} from "./manifest.mjs";
import {marketAddresses} from "./multivenue-provision.mjs";
import {candidateScope,sha256} from "../hybrid/multivenue-oracle-policy.mjs";
import {candidateMultivenueCoder} from "../hybrid/snapshot.mjs";
import {verifyHybridMultivenueDeployment} from "../hybrid/review-gateway.mjs";
import {helius,requireCluster,pause} from "../live/runtime.mjs";
import {configuredGovernor} from "../market-data/governor.mjs";
import {HYBRID_PROGRAM_ID,hybridMasterAccounts} from "../../packages/sdk/hybrid.ts";
import {MULTIVENUE_ELF_SHA,MULTIVENUE_IDL_SHA} from "../../packages/sdk/hybrid-risk-v2.ts";
const req=(x,m)=>{if(!x)throw Error(m)},safe=n=>Number.isSafeInteger(n)&&n>=0,b=x=>BigInt(x.toString());
const json=x=>JSON.stringify(x,(_,v)=>typeof v==="bigint"?String(v):v),emit=(kind,x={})=>console.log(json({kind,...x}));
const root=join(homedir(),".dardo-custody"),dir=join(root,"hybrid-multivenue-release-v1");
const pin={slot:529982587,authority:APPROVED.upgrade,elfLength:1239000,capacity:1239000,elfSha:MULTIVENUE_ELF_SHA};
const originalDigest="7584bacca8dd5e27cba368de90cf3c00765aff69042d956a16455de9f659d0a0";
const amount=50000000000n,initialCapital=1000000000n,finalCapital=initialCapital+amount,maxFee=10000,admin=new PublicKey(APPROVED.admin),a=hybridMasterAccounts();
const names=["market","book","lpVault","legacyMargin","feeVault","source","feed","bucket"];
const targets=candidateScope.filter(t=>["CLAUDIA","mihao","NIO"].includes(t.symbol)).map(t=>({...t,a:marketAddresses(t.mint)}));
const targetKeys=new Set(targets.flatMap(t=>names.map(k=>String(t.a[k]))));
let phase="startup",governor;
function privatePath(path,d=false){const s=lstatSync(path);req((d?s.isDirectory():s.isFile())&&s.uid===process.getuid()&&(s.mode&511)===(d?448:384),"Private custody permissions");return path;}
const load=name=>JSON.parse(readFileSync(privatePath(join(dir,name)),"utf8"));
function save(name,obj){const fd=openSync(join(dir,name),"wx",0o600);try{writeFileSync(fd,json(obj));fsyncSync(fd);}finally{closeSync(fd);}const d=openSync(dir,"r");try{fsyncSync(d);}finally{closeSync(d);}}
const intentName="fund-master-50-intent.json",finalName="fund-master-50-finalized.json";
async function main(){
 req(process.argv.length===3&&["--fund-master","--reconcile-fund-master"].includes(process.argv[2]),"Explicit capital operation required");
 privatePath(dir,true);
 const u=load("upgrade-finalized.json"),m=load("markets-initialized.json");
 req(Object.keys(pin).every(k=>u.deployment[k]===pin[k]&&m.deployment[k]===pin[k])&&u.inventoryDigest===originalDigest&&m.inventoryDigest===originalDigest&&m.executionAuthorized===false&&m.markets.length===3&&targets.length===3&&targetKeys.size===24,"Release receipt mismatch");
 for(const t of targets){const row=m.markets.find(x=>x.mint===t.mint);req(row?.market===String(t.a.market)&&row.bucket===String(t.a.bucket)&&row.feed===String(t.a.feed)&&row.active===false,"Market receipt mismatch");}
 const idl=readFileSync(".dardo-data/hybrid-multivenue/adaptive_perps.json");req(sha256(idl)===MULTIVENUE_IDL_SHA,"V4 IDL mismatch");
 const coder=candidateMultivenueCoder(idl),program=new Program(JSON.parse(idl.toString()),{});
 governor=configuredGovernor();req(governor?.status().open,"Shared Helius budget required");
 const rpc=helius("devnet"),c=rpc.connection;await requireCluster(rpc);let floor=(await verifyHybridMultivenueDeployment(c,pin)).context;
 async function read(fn){for(let i=0;;i++){try{return await fn();}catch(e){if(i>=3||!/rate_budget|429|timeout|timed out|fetch failed|socket|503|502|minimum context slot/i.test(String(e?.message)))throw e;await pause(1000*(i+1));}}}
 const masterRent=await read(()=>c.getMinimumBalanceForRentExemption(66,"finalized")),policyRent=await read(()=>c.getMinimumBalanceForRentExemption(166,"finalized"));
 req(safe(masterRent)&&masterRent>0&&safe(policyRent)&&policyRent>0,"Rent unavailable");
 async function snapshot(after=false){
  const s=await read(()=>c.getProgramAccounts(HYBRID_PROGRAM_ID,{commitment:"finalized",withContext:true,minContextSlot:floor}));
  req(safe(s.context.slot)&&s.context.slot>=floor&&s.value.length===56,"Inventory changed");floor=s.context.slot;
  const rows=new Map(s.value.map(x=>[String(x.pubkey),x.account]));
  req(rows.size===56&&[...targetKeys].every(k=>rows.has(k)),"Target inventory mismatch");
  for(const t of targets){
   const x=rows.get(String(t.a.bucket)),book=rows.get(String(t.a.book));
   req(!rows.has(String(t.a.policy))&&x?.owner.equals(HYBRID_PROGRAM_ID)&&x.data.length===147&&book?.owner.equals(HYBRID_PROGRAM_ID)&&book.data.length===153,"Unexpected market activation");
   const bucket=coder.decode("hybridMarketBucket",x.data),legacy=coder.decode("marketBook",book.data);
   req(bucket.master.equals(a.master)&&bucket.market.equals(t.a.market)&&bucket.active===false&&[bucket.reserved,bucket.longOi,bucket.shortOi,bucket.pairedNotional].every(v=>b(v)===0n)&&legacy.active===false&&[legacy.reserved,legacy.totalLocked,legacy.longOi,legacy.shortOi].every(v=>b(v)===0n),"Existing exposure");
  }
  const x=rows.get(String(a.master));req(x?.owner.equals(HYBRID_PROGRAM_ID)&&!x.executable&&x.data.length===66&&safe(x.lamports),"Master identity");
  const v=coder.decode("hybridMasterVault",x.data),capital=b(v.capital),reserved=b(v.reserved),protectedFloor=b(v.protectedFloor);
  req(v.config.equals(a.config)&&v.version===1&&capital===(after?finalCapital:initialCapital)&&reserved===0n&&protectedFloor===100000000n&&BigInt(x.lamports)>=capital+BigInt(masterRent),"Master accounting or backing mismatch");
  // Normalize only the precisely authorized capital/lamport delta for the original inventory check.
  const old=s.value.filter(r=>!targetKeys.has(String(r.pubkey))).map(({pubkey,account})=>{
   const bytes=Buffer.from(account.data);let lamports=account.lamports;
   if(after&&pubkey.equals(a.master)){req(bytes.readBigUInt64LE(40)===finalCapital,"Master layout changed");bytes.writeBigUInt64LE(initialCapital,40);lamports-=Number(amount);}
   return [String(pubkey),lamports,bytes.toString("base64")];
  }).sort((x,y)=>x[0].localeCompare(y[0]));
  req(old.length===32&&sha256(json(old))===originalDigest,"Original inventory changed outside authorized deposit");
  const cfg=coder.decode("globalConfig",rows.get(String(a.config)).data);req(cfg.admin.equals(admin),"Admin authority mismatch");
  return {capital,reserved,protectedFloor,free:capital-reserved-protectedFloor,lamports:x.lamports,context:floor};
 }
 const ix=await program.methods.fundHybridMaster(new BN(String(amount))).accountsStrict({config:a.config,master:a.master,admin,systemProgram:SystemProgram.programId}).instruction();
 req(ix.programId.equals(HYBRID_PROGRAM_ID)&&ix.keys.filter(k=>k.isSigner).length===1&&ix.keys.some(k=>k.isSigner&&k.pubkey.equals(admin))&&ix.keys.filter(k=>k.isWritable).length===2&&ix.keys.some(k=>k.isWritable&&k.pubkey.equals(a.master)),"Unexpected deposit instruction");
 async function reconcile(){
  const p=load(intentName);req(p.amount===String(amount)&&p.master===String(a.master)&&p.deploymentSlot===pin.slot&&p.originalDigest===originalDigest&&safe(p.beforeLamports)&&safe(p.context)&&safe(p.fee)&&p.fee>0&&p.fee<=maxFee&&/^[a-f0-9]{64}$/.test(p.messageSha)&&/^[1-9A-HJ-NP-Za-km-z]{64,88}$/.test(p.signature),"Deposit intent mismatch");
  phase="receipt";let slot;
  for(let i=0;i<45;i++){const r=await read(()=>c.getSignatureStatuses([p.signature],{searchTransactionHistory:true})),st=r.value[0];req(r.value.length===1&&safe(r.context.slot),"Receipt context");if(st?.confirmationStatus==="finalized"&&st.confirmations===null){req(st.err===null&&safe(st.slot)&&st.slot>=p.context,"Deposit rejected");slot=st.slot;break;}await pause(1250);}
  req(safe(slot),"Deposit unresolved; reconcile only");
  const r=await read(()=>c.getTransaction(p.signature,{commitment:"finalized",maxSupportedTransactionVersion:0}));
  req(r?.meta?.err===null&&r.slot===slot&&r.transaction.signatures[0]===p.signature&&sha256(Buffer.from(r.transaction.message.serialize()))===p.messageSha&&r.meta.fee===p.fee,"Deposit receipt mismatch");
  const keys=r.transaction.message.staticAccountKeys??r.transaction.message.accountKeys,i=keys.findIndex(k=>k.equals(a.master)),j=keys.findIndex(k=>k.equals(admin));
  req(i>=0&&j===0&&r.meta.preBalances[i]===p.beforeLamports&&BigInt(r.meta.postBalances[i])-BigInt(r.meta.preBalances[i])===amount&&BigInt(r.meta.preBalances[j])-BigInt(r.meta.postBalances[j])===amount+BigInt(p.fee),"Deposit lamport delta mismatch");
  floor=Math.max(floor,slot);phase="final-accounting";await verifyHybridMultivenueDeployment(c,pin,floor);const after=await snapshot(true);
  req(after.lamports===p.beforeLamports+Number(amount),"Final backing delta mismatch");
  const result={signature:p.signature,slot,fee:p.fee,master:String(a.master),depositLamports:String(amount),capitalLamports:String(after.capital),freeLamports:String(after.free),protectedFloorLamports:String(after.protectedFloor),reservedLamports:String(after.reserved),actualLamports:after.lamports,executionAuthorized:false,marketLimitsChanged:false};
  if(!existsSync(join(dir,finalName)))save(finalName,result);else req(json(load(finalName))===json(result),"Final receipt changed");
  emit("DARDO_V4_MASTER_FUNDED",result);
 }
 if(existsSync(join(dir,intentName))){await reconcile();return;}
 req(process.argv[2]==="--fund-master"&&!existsSync(join(dir,finalName)),"No deposit intent to reconcile");
 phase="fund-offer";const before=await snapshot();
 const readAdmin=async()=>{const r=await read(()=>c.getAccountInfoAndContext(admin,{commitment:"finalized",minContextSlot:floor}));req(r.context.slot>=floor&&r.value?.owner.equals(SystemProgram.programId)&&!r.value.executable&&r.value.data.length===0&&safe(r.value.lamports),"Admin balance unavailable");return r.value.lamports;};
 const needed=amount+BigInt(30000000+targets.length*(policyRent+40000)+maxFee),balance=await readAdmin();
 emit("DARDO_V4_FUND_OFFER",{admin:String(admin),master:String(a.master),adminBalance:balance,required:needed,deposit:amount,capitalBefore:before.capital,capitalAfter:finalCapital,shortfall:needed>BigInt(balance)?needed-BigInt(balance):0n,executionAuthorized:false});
 req(BigInt(balance)>=needed,"Admin funds insufficient");
 req(process.stdin.isTTY,"Interactive approval required");const rl=createInterface({input:process.stdin,output:process.stdout});
 try{req(await rl.question("Deposit exactly 50 test SOL through the contract. Type FUND_MASTER_50_DEVNET: ")==="FUND_MASTER_50_DEVNET","Approval declined");}finally{rl.close();}
 phase="fund-preflight";floor=(await verifyHybridMultivenueDeployment(c,pin,floor)).context;const fresh=await snapshot();
 req(fresh.lamports===before.lamports&&BigInt(await readAdmin())>=needed,"Funding state changed");
 const k=Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(privatePath(join(root,"dardo-admin-keypair.json")),"utf8"))));req(k.publicKey.equals(admin),"Admin signer mismatch");
 const block=await read(()=>c.getLatestBlockhashAndContext({commitment:"confirmed",minContextSlot:floor}));
 req(safe(block.context.slot)&&block.context.slot>=floor&&safe(block.value.lastValidBlockHeight),"Blockhash context");
 const tx=new Transaction({feePayer:admin,recentBlockhash:block.value.blockhash}).add(ix),fee=await read(()=>c.getFeeForMessage(tx.compileMessage(),"confirmed"));
 req(safe(fee.context.slot)&&fee.context.slot>=block.context.slot&&safe(fee.value)&&fee.value>0&&fee.value<=maxFee,"Fee bound");
 tx.sign(k);req(tx.verifySignatures(),"Invalid admin signature");const wire=tx.serialize(),signature=utils.bytes.bs58.encode(tx.signature);
 const sim=await read(()=>c.simulateTransaction(VersionedTransaction.deserialize(wire),{sigVerify:true,replaceRecentBlockhash:false,commitment:"confirmed",minContextSlot:fee.context.slot}));req(safe(sim.context.slot)&&sim.context.slot>=fee.context.slot&&sim.value.err===null,"Deposit simulation rejected");
 const height=await read(()=>c.getBlockHeight({commitment:"confirmed",minContextSlot:sim.context.slot}));req(safe(height)&&height<=block.value.lastValidBlockHeight,"Deposit blockhash expired");
 save(intentName,{signature,amount:String(amount),master:String(a.master),deploymentSlot:pin.slot,originalDigest,beforeLamports:fresh.lamports,fee:fee.value,messageSha:sha256(tx.serializeMessage()),context:sim.context.slot,height:block.value.lastValidBlockHeight});
 phase="send";try{const result=await c.sendRawTransaction(wire,{skipPreflight:false,maxRetries:0,preflightCommitment:"confirmed",minContextSlot:sim.context.slot});req(result===signature,"Deposit signature mismatch");}catch{emit("DARDO_V4_FUND_RECONCILING",{signature});}
 await reconcile();
}
main().catch(e=>{emit("DARDO_V4_FUND_BLOCKED",{phase,reason:/^[A-Za-z0-9 :_-]{1,120}$/.test(e?.message??"")?e.message:"RPC or custody unavailable",next:existsSync(join(dir,intentName))?"RECONCILE_ONLY":"NO_DEPOSIT_SENT",executionAuthorized:false});process.exitCode=1;}).finally(()=>governor?.close());
