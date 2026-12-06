// V4 release loader operations. Only Devnet; two verified buffers before upgrade.
// Every send has a durable intent. An interrupted upload is never blindly replayed.
import assert from "node:assert/strict";
import {readFileSync,lstatSync,mkdirSync,openSync,writeFileSync,fsyncSync,closeSync,existsSync,readdirSync} from "node:fs";
import {execFileSync} from "node:child_process";
import {join} from "node:path";
import {homedir} from "node:os";
import {createInterface} from "node:readline/promises";
import {Keypair,PublicKey,SystemProgram,Transaction,TransactionInstruction,VersionedTransaction} from "@solana/web3.js";
import {utils} from "@coral-xyz/anchor";
import {APPROVED} from "./manifest.mjs";
import {LOADER,writeTransaction,writeChunkSize,planChunks,failureCategory} from "./upload-plan.mjs";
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
let phase="preflight",operation="startup",governor;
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
 const mode=process.argv[2];req(process.argv.length===3&&["--stage","--resume-stage","--upgrade","--reconcile"].includes(mode),"Explicit loader mode required");
 privatePath(root,true);governor=configuredGovernor();req(governor?.status().open,"Existing shared Helius budget required");
 const rpc=helius("devnet"),c=rpc.connection;await requireCluster(rpc);
 let minSlot=0;
 async function read(label,fn){operation=label;for(let i=0;;i++){try{return await fn();}catch(e){const m=String(e?.message??"");if(i>=4||!/rate_budget|429|timeout|timed out|fetch failed|socket|ECONN|503|502|minimum context slot|database is locked/i.test(m))throw e;await pause(1200*(i+1));}}}
 async function info(pubkey,floor=minSlot){const r=await read("account",()=>c.getAccountInfoAndContext(pubkey,{commitment:"finalized",minContextSlot:floor}));req(safe(r.context.slot)&&r.context.slot>=floor,"Finalized account context");return r.value;}
 async function block(){const x=await read("blockhash",()=>c.getLatestBlockhashAndContext({commitment:"confirmed",minContextSlot:minSlot}));req(safe(x.context.slot)&&x.context.slot>=minSlot&&safe(x.value.lastValidBlockHeight),"Blockhash context");return x;}
 async function fee(tx,floor,max){const r=await read("fee",()=>c.getFeeForMessage(tx.compileMessage(),"confirmed"));req(safe(r.context.slot)&&r.context.slot>=floor&&safe(r.value)&&r.value>0&&r.value<=max,"Fee exceeds approved bound");return r.value;}
 async function waitFinal(signatures,finalized=true){for(let i=0;i<45;i++){const x=await read("signature-status",()=>c.getSignatureStatuses(signatures,{searchTransactionHistory:true}));req(safe(x.context.slot)&&x.value.length===signatures.length,"Receipt response");req(x.value.every(s=>!s||s.err===null),"Transaction rejected; reconcile only");if(x.value.every(s=>s&&safe(s.slot)&&(finalized?s.confirmationStatus==="finalized"&&s.confirmations===null:["confirmed","finalized"].includes(s.confirmationStatus))))return Math.max(...x.value.map(s=>s.slot));await pause(1250);}throw Error("Confirmation unresolved; retain journals");}
 async function packet(tx,signers,floor,maximum,simulate=true,knownFee){const charge=knownFee??await fee(tx,floor,maximum);req(safe(charge)&&charge>0&&charge<=maximum,"Fee exceeds approved bound");tx.sign(...signers);req(tx.verifySignatures(),"Invalid local signatures");const wire=tx.serialize();let context=floor;if(simulate){const s=await c.simulateTransaction(VersionedTransaction.deserialize(wire),{sigVerify:true,replaceRecentBlockhash:false,commitment:"confirmed",minContextSlot:floor});req(safe(s.context.slot)&&s.context.slot>=floor&&s.value.err===null,"Signed simulation rejected");context=s.context.slot;}return {wire,signature:utils.bytes.bs58.encode(tx.signature),messageSha:sha256(tx.serializeMessage()),fee:charge,context};}
 async function send(p){operation="send";const returned=await c.sendRawTransaction(p.wire,{skipPreflight:false,maxRetries:0,preflightCommitment:"confirmed",minContextSlot:p.context});req(returned===p.signature,"Signature mismatch; reconcile only");await pause(550);}
 async function inspectBuffers(meta){for(const [role,bytes] of [["recovery",oldElf],["candidate",newElf]]){const k=new PublicKey(meta[role].address),x=await info(k);verifyBuffer(x,bytes,authority);req(safe(x.lamports)&&x.lamports>=meta[role].rent,"Buffer rent shortfall");await pause(150);}}
 async function currentInventory(floor){const scan=await c.getProgramAccounts(program,{commitment:"finalized",withContext:true,minContextSlot:floor});req(safe(scan.context.slot)&&scan.context.slot>=floor&&Array.isArray(scan.value)&&scan.value.length===32,"Inventory changed");const digest=sha256(JSON.stringify(scan.value.map(({pubkey,account})=>[String(pubkey),account.lamports,Buffer.from(account.data).toString("base64")]).sort((a,b)=>a[0].localeCompare(b[0]))));req(digest===inventoryDigest,"Inventory changed");return scan.context.slot;}
 if(mode==="--stage"||mode==="--resume-stage"){
  const resume=mode==="--resume-stage";
  if(resume){privatePath(dir,true);req(!existsSync(join(dir,"staged.json"))&&!existsSync(join(dir,"upgrade-intent.json")),"Stage already completed or upgrade pending");}
  else req(!existsSync(dir),"Existing release directory: use --resume-stage");
  const q=freshPlan();minSlot=q.context;
  const need=BigInt(q.quote.stagePeak)+BigInt(q.quote.separateRecoveryBufferEstimate)+BigInt(q.quote.headroom);
  let approved;
  if(resume){
   approved=load("approved-stage.json");
   req(approved.inventoryDigest===inventoryDigest&&BigInt(approved.maximumLamports)===need&&approved.quote.newBufferRent===q.quote.newBufferRent&&approved.quote.separateRecoveryBufferEstimate===q.quote.separateRecoveryBufferEstimate&&approved.quote.stagePeak===q.quote.stagePeak,"Original stage approval or rent changed");
   emit("DARDO_V4_RESUME_OFFER",{balance:q.balances.deployer,originalMaximumLamports:approved.maximumLamports,inventoryDigest,existingStage:true,chainWrites:0});
   await consent("Confirm trading and old workers remain stopped. Type FLAT_AND_STOPPED: ","FLAT_AND_STOPPED");
   await consent("Resume existing Devnet buffers within original approved budget. Type RESUME_V4: ","RESUME_V4");
  }else{
   emit("DARDO_V4_STAGE_OFFER",{balance:q.balances.deployer,required:String(need),shortfall:String(need>BigInt(q.balances.deployer)?need-BigInt(q.balances.deployer):0n),recoveryIncluded:true,chainWrites:0});
   req(BigInt(q.balances.deployer)>=need,"Deployer funding insufficient for both buffers");
   await consent("Confirm all trading entry points and old workers stopped. Type FLAT_AND_STOPPED: ","FLAT_AND_STOPPED");
   await consent("Authorize exact two Devnet buffer uploads, no upgrade. Type STAGE_V4 "+need+": ","STAGE_V4 "+need);
  }
  const fresh=freshPlan();req(fresh.inventoryDigest===q.inventoryDigest&&fresh.quote.newBufferRent===q.quote.newBufferRent&&fresh.quote.separateRecoveryBufferEstimate===q.quote.separateRecoveryBufferEstimate&&fresh.quote.stagePeak===q.quote.stagePeak,"Stage quote changed");
  minSlot=fresh.context;const pk=key("deployer"),ak=key("upgrade");
  if(!resume){req(BigInt(fresh.balances.deployer)>=need,"Stage funding changed");mkdirSync(dir,{mode:0o700});approved={inventoryDigest,maximumLamports:String(need),quote:fresh.quote,context:minSlot};save("approved-stage.json",approved);}
  const meta={},attempts=new Map(),seenSignatures=new Set();let totalFees=0;
  const specs=[["recovery",oldElf],["candidate",newElf]];
  const rents={};for(const [role,bytes] of specs){rents[role]=await read("buffer-rent",()=>c.getMinimumBalanceForRentExemption(METADATA.buffer+bytes.length,"finalized"));req(safe(rents[role])&&rents[role]>0,"Buffer rent unavailable");}
  req(BigInt(rents.candidate)===BigInt(approved.quote.newBufferRent)&&BigInt(rents.recovery)<BigInt(approved.quote.separateRecoveryBufferEstimate),"Buffer rent changed");
  const maxFees=BigInt(approved.quote.uploadFeeEstimate)+BigInt(approved.quote.separateRecoveryBufferEstimate)-BigInt(rents.recovery);
  const signatureOK=v=>typeof v==="string"&&/^[1-9A-HJ-NP-Za-km-z]{64,88}$/.test(v);
  function charge(p){
   req(signatureOK(p.signature)&&!seenSignatures.has(p.signature)&&/^[a-f0-9]{64}$/.test(p.messageSha)&&safe(p.context)&&safe(p.fee)&&p.fee>0&&p.fee<=10000,"Invalid or duplicate journal packet");
   seenSignatures.add(p.signature);totalFees+=p.fee;req(BigInt(totalFees)<=maxFees,"Original upload fee budget exhausted");
  }
  // Reconcile every signed packet before considering its missing byte range.
  // A null status only permits a new attempt AFTER finalized height passes its validity window.
  async function reconcilePackets(packets){
   let pending=packets.slice(),floor=minSlot,finalized=0,expired=0;const successful=[];
   for(let poll=0;pending.length&&poll<100;poll++){
    const expiryFloor=await read("expiry-slot",()=>c.getSlot({commitment:"finalized",minContextSlot:floor}));req(safe(expiryFloor)&&expiryFloor>=floor,"Invalid expiry slot");
    const height=await read("finalized-height",()=>c.getBlockHeight({commitment:"finalized",minContextSlot:expiryFloor}));req(safe(height),"Invalid finalized height");
    const next=[];
    for(let i=0;i<pending.length;i+=128){
     const group=pending.slice(i,i+128);
     const response=await read("reconcile-signatures",()=>c.getSignatureStatuses(group.map(x=>x.signature),{searchTransactionHistory:true}));
     req(safe(response.context.slot)&&response.value.length===group.length,"Invalid reconciliation response");
     for(const [j,p] of group.entries()){
      const st=response.value[j];
      if(st?.confirmationStatus==="finalized"&&st.confirmations===null){req(safe(st.slot)&&st.slot>=p.context&&response.context.slot>=st.slot&&st.err===null,"Finalized write rejected or receipt context mismatch");floor=Math.max(floor,st.slot);finalized++;successful.push(p);}
      else if(st===null&&height>p.height&&response.context.slot>=Math.max(p.context,expiryFloor)){expired++;floor=Math.max(floor,expiryFloor);}
      else next.push(p);
     }
    }
    pending=next;if(pending.length)await pause(1600);
   }
   req(pending.length===0,"Previous signatures unresolved; no retry");
   // Obtain a finalized slot after expiry rather than using a possibly newer confirmed status context.
   const finalizedSlot=await read("finalized-slot",()=>c.getSlot({commitment:"finalized",minContextSlot:floor}));
   req(safe(finalizedSlot)&&finalizedSlot>=floor,"Invalid finalized slot");minSlot=Math.max(minSlot,finalizedSlot);
   return {finalized,expired,successful};
  }
  const previous={};
  for(const [role,bytes] of specs){
   const name=role+"-create-intent.json",keyPath=join(dir,role+"-keypair.json");
   if(!existsSync(join(dir,name))){req(!existsSync(keyPath),"Orphaned buffer key; reconcile before creation");continue;}
   const p=load(name),bk=Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(privatePath(keyPath),"utf8"))));
   req(String(bk.publicKey)===p.address&&p.sha===sha256(bytes)&&p.length===bytes.length&&p.rent===rents[role]&&safe(p.height),"Existing buffer intent mismatch");
   charge(p);
   const cr=await reconcilePackets([{...p,height:p.height}]);req(cr.finalized===1&&cr.expired===0,"Buffer creation unresolved or expired; do not allocate again");
   const ci=await read("create-receipt",()=>c.getTransaction(p.signature,{commitment:"finalized",maxSupportedTransactionVersion:0}));
   req(ci?.meta?.err===null&&ci.transaction.signatures[0]===p.signature&&sha256(Buffer.from(ci.transaction.message.serialize()))===p.messageSha&&ci.meta.fee===p.fee,"Create receipt mismatch");
   if(!existsSync(join(dir,role+"-create-finalized.json")))save(role+"-create-finalized.json",{signature:p.signature,slot:ci.slot});
   meta[role]={address:p.address,rent:p.rent,sha:p.sha,length:p.length};
   const rows=[],files=readdirSync(dir).filter(n=>new RegExp("^"+role+"-write-[0-9]+(?:-resume-[0-9]+)?\\.json$").test(n)).sort();
   for(const name of files){
    const group=load(name);req(group.buffer===p.address&&safe(group.lastValidBlockHeight)&&Array.isArray(group.packets)&&group.packets.length>0&&group.packets.length<=12,"Invalid write journal");
    for(const w of group.packets){req(safe(w.offset)&&safe(w.bytes)&&w.bytes>0&&w.bytes<=900&&w.offset+w.bytes<=bytes.length,"Journal write range");charge(w);const id=role+":"+w.offset;attempts.set(id,(attempts.get(id)??0)+1);rows.push({...w,height:group.lastValidBlockHeight});}
   }
   phase=role+"-reconcile";const resolved=await reconcilePackets(rows);
   const x=await info(bk.publicKey);req(x?.owner.equals(LOADER)&&!x.executable&&x.data.length===37+bytes.length&&x.data.readUInt32LE(0)===1&&x.data[4]===1&&new PublicKey(x.data.subarray(5,37)).equals(authority)&&x.lamports>=p.rent,"Existing buffer identity");
   // A finalized successful write MUST already be reflected in the finalized buffer.
   // Reconciliation above waits through any confirmed-only statuses; full byte comparison below rejects corruption.
   planChunks(bytes,x.data.subarray(37),writeChunkSize({payer,authority,buffer:bk.publicKey,blockhash:PublicKey.default.toBase58()}));
   req(resolved.successful.every(w=>bytes.subarray(w.offset,w.offset+w.bytes).equals(x.data.subarray(37+w.offset,37+w.offset+w.bytes))),"Finalized journal write not present");
   previous[role]={key:bk,account:x,rows};emit("DARDO_V4_STAGE_RECONCILED",{role,address:p.address,journalPackets:rows.length,finalized:resolved.finalized,expired:resolved.expired,reservedFees:totalFees});
  }
  const remainingRent=specs.reduce((n,[role])=>n+BigInt(meta[role]?0:rents[role]),0n);
  const balance=await info(payer);req(balance?.owner.equals(SystemProgram.programId)&&!balance.executable&&balance.data.length===0&&safe(balance.lamports),"Invalid payer account");
  req(BigInt(balance.lamports)>=remainingRent+(maxFees-BigInt(totalFees))+BigInt(approved.quote.extensionRent)+BigInt(approved.quote.headroom),"Remaining approved stage funding insufficient");
  let serial=0;
  for(const [role,bytes] of specs){
   let buffer,x;
   if(previous[role]){buffer=previous[role].key.publicKey;x=previous[role].account;}
   else {
    phase=role+"-create";const bk=Keypair.generate();buffer=bk.publicKey;const rent=rents[role];
    req(await info(buffer)===null,"Buffer address already exists");
    save(role+"-keypair.json",Array.from(bk.secretKey));meta[role]={address:String(buffer),rent,sha:sha256(bytes),length:bytes.length};
    const b=await block(),tx=new Transaction({feePayer:payer,recentBlockhash:b.value.blockhash}).add(SystemProgram.createAccount({fromPubkey:payer,newAccountPubkey:buffer,lamports:rent,space:METADATA.buffer+bytes.length,programId:LOADER}),new TransactionInstruction({programId:LOADER,data:Buffer.alloc(4),keys:[{pubkey:buffer,isSigner:false,isWritable:true},{pubkey:authority,isSigner:false,isWritable:false}]}));
    const p=await packet(tx,[pk,bk],b.context.slot,10000);charge(p);
    save(role+"-create-intent.json",{...meta[role],signature:p.signature,messageSha:p.messageSha,fee:p.fee,context:p.context,height:b.value.lastValidBlockHeight});
    await send(p);minSlot=await waitFinal([p.signature]);save(role+"-create-finalized.json",{signature:p.signature,slot:minSlot});
    x=await info(buffer);req(x?.owner.equals(LOADER)&&!x.executable&&x.data.length===37+bytes.length&&x.data.readUInt32LE(0)===1&&x.data[4]===1&&new PublicKey(x.data.subarray(5,37)).equals(authority)&&x.data.subarray(37).every(v=>v===0),"Unexpected new buffer");
   }
   phase=role+"-upload";
   const chunkSize=writeChunkSize({payer,authority,buffer,blockhash:PublicKey.default.toBase58()});
   let work=planChunks(bytes,x.data.subarray(37),chunkSize),all=[];
   emit("DARDO_V4_BUFFER_RESUME",{role,verified:work.verifiedChunks,pending:work.pending.length,total:work.totalChunks,feeLamportsReserved:totalFees});
   while(work.pending.length){
    const todo=work.pending.slice(),baseline=work.verifiedChunks,total=work.totalChunks;let interrupted=false;
    for(let i=0;i<todo.length;i+=12){
     const blockhash=await block(),group=todo.slice(i,i+12),packets=[];
     // All write messages have the same two signers and no priority fee.
     const sample=writeTransaction({payer,authority,buffer,blockhash:blockhash.value.blockhash},group[0].offset,group[0].bytes,false);
     const quoted=await fee(sample,blockhash.context.slot,10000);
     for(const row of group){
      const id=role+":"+row.offset;req((attempts.get(id)??0)<3,"Bounded write attempts exhausted");
      const tx=writeTransaction({payer,authority,buffer,blockhash:blockhash.value.blockhash},row.offset,row.bytes,false);
      req(tx.compileMessage().header.numRequiredSignatures===2,"Write signer count changed");
      const p=await packet(tx,[pk,ak],blockhash.context.slot,10000,false,quoted);packets.push(p);charge(p);
     }
     const records=packets.map((p,j)=>({signature:p.signature,messageSha:p.messageSha,fee:p.fee,offset:group[j].offset,bytes:group[j].bytes.length,context:p.context}));
     let name;do{name=role+"-write-"+group[0].offset+"-resume-"+serial++;}while(existsSync(join(dir,name+".json")));
     save(name+".json",{buffer:String(buffer),lastValidBlockHeight:blockhash.value.lastValidBlockHeight,packets:records});
     for(const row of group){const id=role+":"+row.offset;attempts.set(id,(attempts.get(id)??0)+1);}
     all.push(...records.map(p=>({...p,height:blockhash.value.lastValidBlockHeight})));
     try{
      for(const p of packets)await send(p);
      const slot=await waitFinal(packets.map(p=>p.signature),false);save(name+"-confirmed.json",{slot,signatures:packets.map(p=>p.signature)});
     }catch(e){
      emit("DARDO_V4_BATCH_RECONCILING",{role,operation,reason:failureCategory(e),signed:packets.length});
      // Never retransmit any packet on error. Wait for terminal status/expiry, then replan missing bytes.
      interrupted=true;break;
     }
     if(i%120===0||i+12>=todo.length)emit("DARDO_V4_BUFFER_PROGRESS",{role,confirmed:baseline+Math.min(i+12,todo.length),total,feeLamportsReserved:totalFees});
    }
    const resolved=await reconcilePackets(all);all=[];
    x=await info(buffer);req(x?.owner.equals(LOADER)&&!x.executable&&x.data.length===37+bytes.length&&x.data.readUInt32LE(0)===1&&x.data[4]===1&&new PublicKey(x.data.subarray(5,37)).equals(authority),"Buffer identity changed");
    req(resolved.successful.every(w=>bytes.subarray(w.offset,w.offset+w.bytes).equals(x.data.subarray(37+w.offset,37+w.offset+w.bytes))),"Finalized journal write not present");
    work=planChunks(bytes,x.data.subarray(37),chunkSize);
    if(!interrupted)req(work.pending.length===0,"Confirmed writes missing from finalized buffer");
    else {emit("DARDO_V4_BATCH_RESOLVED",{role,finalized:resolved.finalized,expired:resolved.expired,pending:work.pending.length});await pause(1500);}
   }
   verifyBuffer(x,bytes,authority);req(x.lamports>=meta[role].rent,"Buffer rent shortfall");
   const verified={...meta[role],slot:minSlot,writeCount:[...attempts.keys()].filter(k=>k.startsWith(role+":")).length};
   if(!existsSync(join(dir,role+"-verified.json")))save(role+"-verified.json",verified);
   else {const v=load(role+"-verified.json");req(v.address===verified.address&&v.sha===verified.sha&&v.length===verified.length&&v.rent===verified.rent,"Existing verification mismatch");}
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
main().catch(e=>{emit("DARDO_V4_LOADER_BLOCKED",{phase,operation,reason:/rate_budget/.test(String(e?.message))?"rate_budget":/credit_budget/.test(String(e?.message))?"credit_budget":/^[A-Za-z0-9 :_-]{1,120}$/.test(e?.message??"")?e.message:failureCategory(e),next:existsSync(join(dir,"upgrade-intent.json"))?"RECONCILE_ONLY":existsSync(dir)?"RETAIN_STAGE_JOURNALS":"NO_STAGE_STARTED",executionAuthorized:false});process.exitCode=1;}).finally(()=>governor?.close());
