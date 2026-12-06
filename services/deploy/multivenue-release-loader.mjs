// V4 release loader operations. Only Devnet; two verified buffers before upgrade.
// Every send has a durable intent. An interrupted upload is never blindly replayed.
import assert from "node:assert/strict";
import {readFileSync,lstatSync,mkdirSync,openSync,writeFileSync,fsyncSync,closeSync,existsSync} from "node:fs";
import {execFileSync} from "node:child_process";
import {join} from "node:path";
import {homedir} from "node:os";
import {createInterface} from "node:readline/promises";
import {Keypair,PublicKey,SystemProgram,Transaction,TransactionInstruction,VersionedTransaction} from "@solana/web3.js";
import {utils} from "@coral-xyz/anchor";
import {APPROVED} from "./manifest.mjs";
import {LOADER,writeTransaction,writeChunkSize,planChunks} from "./upload-plan.mjs";
import {METADATA,program,programData,verifyBuffer,verifyDeployment,upgradeInstructions,sha256} from "./gate5e-rehearsal.mjs";
import {helius,requireCluster,pause} from "../live/runtime.mjs";
import {configuredGovernor} from "../market-data/governor.mjs";
import {verifyHybridMultivenueDeployment,HYBRID_ELF_SHA} from "../hybrid/review-gateway.mjs";
import {MULTIVENUE_ELF_SHA,MULTIVENUE_IDL_SHA} from "../../packages/sdk/hybrid-risk-v2.ts";
const req=(x,m)=>{if(!x)throw Error(m)},safe=x=>Number.isSafeInteger(x)&&x>=0;
const payer=new PublicKey(APPROVED.deployer),authority=new PublicKey(APPROVED.upgrade);
const root=join(homedir(),".dardo-custody"),dir=join(root,"hybrid-multivenue-release-v1");
const inventoryDigest="7584bacca8dd5e27cba368de90cf3c00765aff69042d956a16455de9f659d0a0";
const oldDir="/workspaces/dardo-gate5e/.dardo-data/hybrid-h31-nonfixture",newDir=join(process.cwd(),".dardo-data/hybrid-multivenue");
const paths=[join(oldDir,"adaptive_perps.so"),join(oldDir,"adaptive_perps.json"),join(newDir,"adaptive_perps.so"),join(newDir,"adaptive_perps.json")];
const [oldElf,oldIdl,newElf,newIdl]=paths.map(p=>readFileSync(p));
req(sha256(oldElf)===HYBRID_ELF_SHA&&oldElf.length===1133984&&sha256(oldIdl)==="7fd1fbd75a58d0242017b70136778f0a7d4a49e2ef459997dca639172c9f8348"&&sha256(newElf)===MULTIVENUE_ELF_SHA&&newElf.length===1239000&&sha256(newIdl)===MULTIVENUE_IDL_SHA,"Exact release artifacts required");
const emit=(kind,data={})=>console.log(JSON.stringify({kind,...data},(_,v)=>typeof v==="bigint"?String(v):v));
let phase="preflight",governor;
function privatePath(p,isDir=false){const s=lstatSync(p);req((isDir?s.isDirectory():s.isFile())&&s.uid===process.getuid()&&(s.mode&511)===(isDir?448:384),"Private custody permissions");return p;}
function save(name,data){const p=join(dir,name),fd=openSync(p,"wx",0o600);try{writeFileSync(fd,JSON.stringify(data));fsyncSync(fd);}finally{closeSync(fd);}const d=openSync(dir,"r");try{fsyncSync(d);}finally{closeSync(d);}return p;}
const load=name=>JSON.parse(readFileSync(privatePath(join(dir,name)),"utf8"));
function key(role){const k=Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(privatePath(join(root,"dardo-"+role+"-keypair.json")),"utf8"))));req(String(k.publicKey)===APPROVED[role],"Wrong custody signer");return k;}
function freshPlan(){
 const stdout=execFileSync(process.execPath,["--experimental-strip-types","services/deploy/multivenue-release-plan.mjs",...paths],{encoding:"utf8",timeout:120000,maxBuffer:512000,stdio:["ignore","pipe","pipe"]});
 const p=stdout.split("\n").filter(x=>x.startsWith("{")).map(JSON.parse).find(x=>x.kind==="DARDO_V4_RELEASE_PLAN");
 req(p?.flat===true&&p.inventoryDigest===inventoryDigest&&p.candidate.elfSha===MULTIVENUE_ELF_SHA&&p.candidate.bytes===newElf.length&&p.oldDeployment.elfSha===HYBRID_ELF_SHA&&p.vault.capital==="1000000000"&&p.vault.free==="900000000"&&p.journals.owner.pending===0&&p.journals.keeper.pending===0&&p.markets.every(m=>m.existing.length===0),"Reviewed inventory or deployment changed");
 return p;
}
async function consent(prompt,answer){req(process.stdin.isTTY,"Interactive approval required");const rl=createInterface({input:process.stdin,output:process.stdout});try{req(await rl.question(prompt)===answer,"Approval declined");}finally{rl.close();}}
async function main(){
 const mode=process.argv[2];req(process.argv.length===3&&["--stage","--upgrade","--reconcile"].includes(mode),"Explicit loader mode required");
 privatePath(root,true);governor=configuredGovernor();req(governor?.status().open,"Existing shared Helius budget required");
 const rpc=helius("devnet"),c=rpc.connection;await requireCluster(rpc);
 let minSlot=0;
 async function info(pubkey,floor=minSlot){const r=await c.getAccountInfoAndContext(pubkey,{commitment:"finalized",minContextSlot:floor});req(safe(r.context.slot)&&r.context.slot>=floor,"Finalized account context");return r.value;}
 async function block(){const x=await c.getLatestBlockhashAndContext({commitment:"confirmed",minContextSlot:minSlot});req(safe(x.context.slot)&&x.context.slot>=minSlot&&safe(x.value.lastValidBlockHeight),"Blockhash context");return x;}
 async function fee(tx,floor,max){const r=await c.getFeeForMessage(tx.compileMessage(),"confirmed");req(safe(r.context.slot)&&r.context.slot>=floor&&safe(r.value)&&r.value>0&&r.value<=max,"Fee exceeds approved bound");return r.value;}
 async function waitFinal(signatures,finalized=true){for(let i=0;i<45;i++){const x=await c.getSignatureStatuses(signatures,{searchTransactionHistory:true});req(safe(x.context.slot)&&x.value.length===signatures.length,"Receipt response");req(x.value.every(s=>!s||s.err===null),"Transaction rejected; reconcile only");if(x.value.every(s=>s&&safe(s.slot)&&(finalized?s.confirmationStatus==="finalized"&&s.confirmations===null:["confirmed","finalized"].includes(s.confirmationStatus))))return Math.max(...x.value.map(s=>s.slot));await pause(1250);}throw Error("Confirmation unresolved; retain journals");}
 async function packet(tx,signers,floor,maximum,simulate=true){const charge=await fee(tx,floor,maximum);tx.sign(...signers);req(tx.verifySignatures(),"Invalid local signatures");const wire=tx.serialize();let context=floor;if(simulate){const s=await c.simulateTransaction(VersionedTransaction.deserialize(wire),{sigVerify:true,replaceRecentBlockhash:false,commitment:"confirmed",minContextSlot:floor});req(safe(s.context.slot)&&s.context.slot>=floor&&s.value.err===null,"Signed simulation rejected");context=s.context.slot;}return {wire,signature:utils.bytes.bs58.encode(tx.signature),messageSha:sha256(tx.serializeMessage()),fee:charge,context};}
 async function send(p){const returned=await c.sendRawTransaction(p.wire,{skipPreflight:false,maxRetries:0,preflightCommitment:"confirmed",minContextSlot:p.context});req(returned===p.signature,"Signature mismatch; reconcile only");await pause(350);}
 async function inspectBuffers(meta){for(const [role,bytes] of [["recovery",oldElf],["candidate",newElf]]){const k=new PublicKey(meta[role].address),x=await info(k);verifyBuffer(x,bytes,authority);req(safe(x.lamports)&&x.lamports>=meta[role].rent,"Buffer rent shortfall");await pause(150);}}
 async function currentInventory(floor){const scan=await c.getProgramAccounts(program,{commitment:"finalized",withContext:true,minContextSlot:floor});req(safe(scan.context.slot)&&scan.context.slot>=floor&&Array.isArray(scan.value)&&scan.value.length===32,"Inventory changed");const digest=sha256(JSON.stringify(scan.value.map(({pubkey,account})=>[String(pubkey),account.lamports,Buffer.from(account.data).toString("base64")]).sort((a,b)=>a[0].localeCompare(b[0]))));req(digest===inventoryDigest,"Inventory changed");return scan.context.slot;}
 if(mode==="--stage"){
  req(!existsSync(dir),"Existing release directory: reconcile, do not retry");
  const q=freshPlan();minSlot=q.context;const need=BigInt(q.quote.stagePeak)+BigInt(q.quote.separateRecoveryBufferEstimate)+BigInt(q.quote.headroom);
  emit("DARDO_V4_STAGE_OFFER",{balance:q.balances.deployer,required:String(need),shortfall:String(need>BigInt(q.balances.deployer)?need-BigInt(q.balances.deployer):0n),recoveryIncluded:true,chainWrites:0});
  req(BigInt(q.balances.deployer)>=need,"Deployer funding insufficient for both buffers");
  await consent("Confirm all trading entry points and old workers stopped. Type FLAT_AND_STOPPED: ","FLAT_AND_STOPPED");
  await consent("Authorize exact two Devnet buffer uploads, no upgrade. Type STAGE_V4 "+need+": ","STAGE_V4 "+need);
  const fresh=freshPlan();req(fresh.inventoryDigest===q.inventoryDigest&&BigInt(fresh.balances.deployer)>=need&&fresh.quote.newBufferRent===q.quote.newBufferRent&&fresh.quote.separateRecoveryBufferEstimate===q.quote.separateRecoveryBufferEstimate&&fresh.quote.stagePeak===q.quote.stagePeak,"Stage quote changed");
  minSlot=fresh.context;const pk=key("deployer"),ak=key("upgrade");mkdirSync(dir,{mode:0o700});
  save("approved-stage.json",{inventoryDigest,maximumLamports:String(need),quote:fresh.quote,context:minSlot});
  const meta={};let totalFees=0;
  for(const [role,bytes] of [["recovery",oldElf],["candidate",newElf]]){
   phase=role+"-create";const bk=Keypair.generate(),buffer=bk.publicKey,rent=await c.getMinimumBalanceForRentExemption(METADATA.buffer+bytes.length,"finalized");
   req(safe(rent)&&rent>0&&BigInt(rent)<=BigInt(role==="candidate"?fresh.quote.newBufferRent:fresh.quote.separateRecoveryBufferEstimate),"Buffer rent changed");
   req(await info(buffer)===null,"Buffer address already exists");
   save(role+"-keypair.json",Array.from(bk.secretKey));meta[role]={address:String(buffer),rent,sha:sha256(bytes),length:bytes.length};
   const b=await block(),tx=new Transaction({feePayer:payer,recentBlockhash:b.value.blockhash}).add(SystemProgram.createAccount({fromPubkey:payer,newAccountPubkey:buffer,lamports:rent,space:METADATA.buffer+bytes.length,programId:LOADER}),new TransactionInstruction({programId:LOADER,data:Buffer.alloc(4),keys:[{pubkey:buffer,isSigner:false,isWritable:true},{pubkey:authority,isSigner:false,isWritable:false}]}));
   const p=await packet(tx,[pk,bk],b.context.slot,10000);totalFees+=p.fee;
   save(role+"-create-intent.json",{...meta[role],signature:p.signature,messageSha:p.messageSha,fee:p.fee,context:p.context,height:b.value.lastValidBlockHeight});await send(p);minSlot=await waitFinal([p.signature]);save(role+"-create-finalized.json",{signature:p.signature,slot:minSlot});
   const x=await info(buffer);req(x?.owner.equals(LOADER)&&!x.executable&&x.data.length===METADATA.buffer+bytes.length&&x.data.readUInt32LE(0)===1&&x.data[4]===1&&new PublicKey(x.data.subarray(5,37)).equals(authority)&&x.data.subarray(37).every(v=>v===0),"Unexpected new buffer");
   phase=role+"-upload";const chunkSize=writeChunkSize({payer,authority,buffer,blockhash:b.value.blockhash}),chunks=planChunks(bytes,x.data.subarray(37),chunkSize).pending,all=[];
   const maxFees=BigInt(fresh.quote.uploadFeeEstimate)+BigInt(fresh.quote.separateRecoveryBufferEstimate)-BigInt(meta.recovery.rent);
   for(let i=0;i<chunks.length;i+=12){
    const blockhash=await block(),group=chunks.slice(i,i+12),packets=[];
    for(const row of group){const tx=writeTransaction({payer,authority,buffer,blockhash:blockhash.value.blockhash},row.offset,row.bytes,false);const p=await packet(tx,[pk,ak],blockhash.context.slot,10000,false);packets.push(p);totalFees+=p.fee;}
    req(BigInt(totalFees)<=maxFees,"Upload fee budget exceeded");
    save(role+"-write-"+i+".json",{buffer:String(buffer),lastValidBlockHeight:blockhash.value.lastValidBlockHeight,packets:packets.map((p,j)=>({signature:p.signature,messageSha:p.messageSha,fee:p.fee,offset:group[j].offset,bytes:group[j].bytes.length,context:p.context}))});
    for(const p of packets){await send(p);all.push(p.signature);}
    const slot=await waitFinal(packets.map(p=>p.signature),false);save(role+"-write-"+i+"-confirmed.json",{slot,signatures:packets.map(p=>p.signature)});
    if(i%120===0||i+12>=chunks.length)emit("DARDO_V4_BUFFER_PROGRESS",{role,confirmed:Math.min(i+12,chunks.length),total:chunks.length,feeLamports:totalFees});
   }
   for(let i=0;i<all.length;i+=128)minSlot=Math.max(minSlot,await waitFinal(all.slice(i,i+128)));
   const installed=await info(buffer);verifyBuffer(installed,bytes,authority);req(installed.lamports>=rent,"Buffer rent shortfall");
   save(role+"-verified.json",{...meta[role],slot:minSlot,writeCount:all.length});
  }
  phase="stage-verification";await inspectBuffers(meta);minSlot=await currentInventory(minSlot);
  const current=await freshPlan();req(current.inventoryDigest===inventoryDigest,"Inventory changed");
  save("staged.json",{...meta,inventoryDigest,context:minSlot,totalFees});
  emit("DARDO_V4_BUFFERS_STAGED",{...meta,totalFees,context:minSlot,executionAuthorized:false,upgraded:false});return;
 }
 privatePath(dir,true);const meta=load("staged.json");req(meta.inventoryDigest===inventoryDigest&&meta.recovery.sha===HYBRID_ELF_SHA&&meta.candidate.sha===MULTIVENUE_ELF_SHA,"Stage identity");minSlot=meta.context;
 async function reconcile(){
  const intent=load("upgrade-intent.json");req(intent.inventoryDigest===inventoryDigest&&intent.buffer===meta.candidate.address&&intent.recovery===meta.recovery.address&&/^[1-9A-HJ-NP-Za-km-z]{64,88}$/.test(intent.signature)&&/^[a-f0-9]{64}$/.test(intent.messageSha)&&safe(intent.context)&&safe(intent.fee)&&intent.fee<=20000,"Upgrade intent identity");
  const slot=await waitFinal([intent.signature]);const receipt=await c.getTransaction(intent.signature,{commitment:"finalized",maxSupportedTransactionVersion:0});
  req(receipt?.meta?.err===null&&receipt.slot===slot&&receipt.transaction.signatures[0]===intent.signature&&sha256(Buffer.from(receipt.transaction.message.serialize()))===intent.messageSha&&receipt.meta.fee===intent.fee,"Upgrade receipt mismatch");
  const r=await c.getMultipleAccountsInfoAndContext([program,programData,new PublicKey(meta.candidate.address)],{commitment:"finalized",minContextSlot:slot});req(r.context.slot>=slot&&r.value.length===3&&r.value[2]===null,"Candidate not consumed");
  const v=verifyDeployment(r.value[0],r.value[1],newElf,authority,r.value[1].data.length-45);req(v.slot===slot&&v.capacity>=newElf.length&&v.capacity<=newElf.length+1048576,"Installed revision mismatch");
  const pin={slot,authority:String(authority),elfLength:newElf.length,capacity:v.capacity,elfSha:MULTIVENUE_ELF_SHA};
  await verifyHybridMultivenueDeployment(c,pin,r.context.slot);verifyBuffer(await info(new PublicKey(meta.recovery.address),r.context.slot),oldElf,authority);await currentInventory(r.context.slot);
  const report={signature:intent.signature,fee:intent.fee,deployment:pin,recovery:meta.recovery,inventoryDigest,executionAuthorized:false,marketsInitialized:false};
  if(!existsSync(join(dir,"upgrade-finalized.json")))save("upgrade-finalized.json",report);emit("DARDO_V4_UPGRADE_FINALIZED",report);
 }
 if(mode==="--reconcile"){phase="reconcile";await reconcile();return;}
 req(!existsSync(join(dir,"upgrade-intent.json"))&&!existsSync(join(dir,"upgrade-finalized.json")),"Existing upgrade intent: reconcile only");
 phase="upgrade-preflight";const before=freshPlan();minSlot=Math.max(minSlot,before.context);await inspectBuffers(meta);await currentInventory(minSlot);
 req(BigInt(before.balances.deployer)>=BigInt(before.quote.extensionRent)+100020000n,"Insufficient upgrade headroom");
 await consent("Confirm all trading and old workers remain stopped. Type FLAT_AND_STOPPED: ","FLAT_AND_STOPPED");
 await consent("Authorize exact Devnet V4 loader upgrade, no market activation. Type UPGRADE_V4_DEVNET: ","UPGRADE_V4_DEVNET");
 const fresh=freshPlan();minSlot=Math.max(minSlot,fresh.context);await inspectBuffers(meta);await currentInventory(minSlot);req(BigInt(fresh.balances.deployer)>=BigInt(fresh.quote.extensionRent)+100020000n,"Upgrade headroom changed");
 const b=await block(),tx=new Transaction({feePayer:payer,recentBlockhash:b.value.blockhash}).add(...upgradeInstructions(new PublicKey(meta.candidate.address),authority,payer));
 const p=await packet(tx,[key("deployer"),key("upgrade")],b.context.slot,20000);
 const height=await c.getBlockHeight("confirmed");req(safe(height)&&height<=b.value.lastValidBlockHeight,"Upgrade blockhash expired");
 save("upgrade-intent.json",{signature:p.signature,messageSha:p.messageSha,fee:p.fee,context:p.context,lastValidBlockHeight:b.value.lastValidBlockHeight,buffer:meta.candidate.address,recovery:meta.recovery.address,inventoryDigest});
 phase="upgrade-send";await send(p);phase="reconcile";await reconcile();
}
main().catch(e=>{emit("DARDO_V4_LOADER_BLOCKED",{phase,reason:/^[A-Za-z0-9 :_-]{1,120}$/.test(e?.message??"")?e.message:"RPC or custody unavailable",next:existsSync(join(dir,"upgrade-intent.json"))?"RECONCILE_ONLY":existsSync(dir)?"RETAIN_STAGE_JOURNALS":"NO_STAGE_STARTED",executionAuthorized:false});process.exitCode=1;}).finally(()=>governor?.close());
