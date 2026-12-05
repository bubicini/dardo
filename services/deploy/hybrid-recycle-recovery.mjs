// H5.3b: close ONLY the superseded c7 buffer. Reconcile mode never sends.
import assert from "node:assert/strict";
import {readFileSync,lstatSync,openSync,writeFileSync,fsyncSync,closeSync,existsSync} from "node:fs";
import {homedir} from "node:os";
import {join} from "node:path";
import {createInterface} from "node:readline/promises";
import {Keypair,PublicKey,SystemProgram,TransactionMessage,VersionedTransaction,TransactionInstruction} from "@solana/web3.js";
import {utils} from "@coral-xyz/anchor";
import {helius,requireCluster,pause} from "../live/runtime.mjs";
import {configuredGovernor} from "../market-data/governor.mjs";
import {APPROVED} from "./manifest.mjs";
import {LOADER} from "./upload-plan.mjs";
import {program,programData,verifyDeployment,verifyBuffer,sha256} from "./gate5e-rehearsal.mjs";
const payer=new PublicKey(APPROVED.deployer),authority=new PublicKey(APPROVED.upgrade);
const prior=new PublicKey("DqMsLKoPV77wQiYKAyh9c4AsrgN4H3dAmqsvdggQ19ot");
const replacement=new PublicKey("BrNhqJaxXVWg36d64TFFtB1XLgFRcmNTMYyARnFe7ZEj");
const oldSha="c7eeb44700fc4fc00d54e37a9bba7ef1f7a56ae06cb1c902a34a1e5f880c344b",currentSha="7e02d9811a9ff6dc8a1b563359cdcb0269b6c60ded60b711397036c893774234",hybridSha="ef34d7b211126a366d60c3dd0df8f62aeb4b6f82c7d658e82f93fd93ad6d1057";
const custody=join(homedir(),".dardo-custody"),dir=join(custody,"hybrid-wallet-first-recovery-v1"),intentPath=join(dir,"recycle-intent.json"),receiptPath=join(dir,"recycle-finalized.json");
const safe=n=>Number.isSafeInteger(n)&&n>=0;
const emit=(kind,data={})=>console.log(JSON.stringify({kind,...data},null,2));
let phase="read";
function privatePath(path,directory=false){
 const st=lstatSync(path);assert.ok((directory?st.isDirectory():st.isFile())&&st.uid===process.getuid()&&(st.mode&511)===(directory?448:384),"Private custody permissions");
}
function key(role){
 const p=join(custody,"dardo-"+role+"-keypair.json");privatePath(p);
 const k=Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(p,"utf8"))));assert.equal(k.publicKey.toBase58(),APPROVED[role],"Wrong signer");return k;
}
function persist(path,data){
 const fd=openSync(path,"wx",0o600);try{writeFileSync(fd,JSON.stringify(data,null,2));fsyncSync(fd);}finally{closeSync(fd);}
 const d=openSync(dir,"r");try{fsyncSync(d);}finally{closeSync(d);}
}
async function main(){
 const mode=process.argv[2];assert.ok(["reclaim","reconcile"].includes(mode)&&process.argv.length===3,"Explicit mode required");
 assert.ok(configuredGovernor(),"Shared RPC budget required");privatePath(custody,true);privatePath(dir,true);
 privatePath(join(dir,"verified.json"));privatePath(join(dir,"recovery-address"));
 assert.equal(readFileSync(join(dir,"recovery-address"),"utf8").trim(),replacement.toBase58(),"Recovery address mismatch");
 const staged=JSON.parse(readFileSync(join(dir,"verified.json"),"utf8"));
 assert.equal(staged.verified?.address,replacement.toBase58());assert.equal(staged.verified.sha,currentSha);
 const old=readFileSync(".dardo-data/gate6f-devnet-pilot/adaptive_perps.so"),current=readFileSync(".dardo-data/wallet-first-pilot/adaptive_perps.so"),hybrid=readFileSync(".dardo-data/hybrid-h31-nonfixture/adaptive_perps.so");
 assert.equal(sha256(old),oldSha);assert.equal(sha256(current),currentSha);assert.equal(sha256(hybrid),hybridSha);
 const rpc=helius("devnet");await requireCluster(rpc);const c=rpc.connection;
 async function snapshot(minContextSlot){
  const {context,value}=await c.getMultipleAccountsInfoAndContext([program,programData,payer,prior,replacement],{commitment:"finalized",...(minContextSlot===undefined?{}:{minContextSlot})});
  assert.ok(safe(context.slot)&&context.slot>=Math.max(529695260,minContextSlot??0)&&value.length===5,"Snapshot context");
  const installed=verifyDeployment(value[0],value[1],current,authority);assert.equal(installed.slot,529549312,"Installed wallet-first changed");
  const w=value[2];assert.ok(w&&w.owner.equals(SystemProgram.programId)&&!w.executable&&w.data.length===0&&safe(w.lamports),"Payer account");
  const [oldRent,newRent,programRent,candidateRent,candidateBufferRent]=await Promise.all([37+old.length,37+current.length,45+current.length,45+hybrid.length,37+hybrid.length].map(n=>c.getMinimumBalanceForRentExemption(n,"finalized")));
  assert.ok([oldRent,newRent,programRent,candidateRent,candidateBufferRent].every(n=>safe(n)&&n>0),"Invalid rent quote");
  const next=value[4];verifyBuffer(next,current,authority);assert.ok(safe(next.lamports)&&next.lamports>=newRent,"Replacement rent");
  let gross=0;if(value[3]!==null){verifyBuffer(value[3],old,authority);gross=value[3].lamports;assert.ok(safe(gross)&&gross>=oldRent,"Prior rent");}
  const remainingPeak=candidateBufferRent+Math.max(0,candidateRent-programRent)+(Math.ceil(hybrid.length/512)+100)*10000+40000;
  return {context:context.slot,installed,payerLamports:w.lamports,oldBuffer:prior.toBase58(),oldLamports:gross,replacement:{address:replacement.toBase58(),sha:currentSha,lamports:next.lamports,authority:authority.toBase58()},remainingPeak,headroom:100000000};
 }
 async function reconcile(intent){
  assert.equal(intent.oldBuffer,prior.toBase58());assert.equal(intent.replacement,replacement.toBase58());assert.equal(intent.payer,payer.toBase58());
  assert.ok(typeof intent.signature==="string"&&/^[1-9A-HJ-NP-Za-km-z]{64,88}$/.test(intent.signature)&&safe(intent.context)&&safe(intent.payerBefore)&&safe(intent.gross)&&intent.gross>0&&safe(intent.fee)&&intent.fee>0&&intent.fee<=20000,"Invalid intent");
  let finalized;
  for(let i=0;i<30;i++){
   const result=await c.getSignatureStatuses([intent.signature],{searchTransactionHistory:true});
   assert.ok(safe(result.context.slot)&&result.context.slot>=intent.context&&result.value.length===1,"Status context");
   const s=result.value[0];if(s?.confirmationStatus==="finalized"){assert.equal(s.err,null,"Finalized recycle rejected; do not retry");assert.ok(safe(s.slot)&&s.slot>=intent.context,"Receipt slot");finalized=s;break;}
   await pause(1500);
  }
  assert.ok(finalized,"Confirmation unresolved; use reconcile only, never resend");
  const after=await snapshot(finalized.slot);
  assert.equal(after.oldLamports,0,"Old buffer not closed");
  assert.ok(after.payerLamports>=intent.payerBefore+intent.gross-intent.fee,"Refund not reconciled");
  const report={...after,signature:intent.signature,finalizedSlot:finalized.slot,grossRefund:intent.gross,fee:intent.fee,netRefund:intent.gross-intent.fee,additionalFunding:Math.max(0,after.remainingPeak+after.headroom-after.payerLamports),executionAuthorized:false};
  if(!existsSync(receiptPath))persist(receiptPath,report);
  emit("HYBRID_H53B_RECOVERY_RECYCLED_FINALIZED",report);
 }
 if(mode==="reconcile"){
  privatePath(intentPath);await reconcile(JSON.parse(readFileSync(intentPath,"utf8")));return;
 }
 assert.ok(!existsSync(intentPath)&&!existsSync(receiptPath),"Existing recycle intent; use reconcile only");
 const before=await snapshot();
 assert.ok(before.oldLamports>0,"Old buffer absent; reconcile first");
 emit("H53B_RECYCLE_QUOTE",{...before,maxFee:20000,projectedPayer:before.payerLamports+before.oldLamports-20000,executionAuthorized:false});
 assert.ok(process.stdin.isTTY,"Interactive owner approval required");
 const rl=createInterface({input:process.stdin,output:process.stdout});
 try{assert.equal(await rl.question("Type RECYCLE_C7_DEVNET_BUFFER to recover only the superseded buffer: "),"RECYCLE_C7_DEVNET_BUFFER","Owner did not authorize");}finally{rl.close();}
 const fresh=await snapshot(before.context);
 assert.deepEqual(fresh.installed,before.installed);assert.deepEqual(fresh.replacement,before.replacement);assert.equal(fresh.oldLamports,before.oldLamports);assert.equal(fresh.payerLamports,before.payerLamports);
 const p=key("deployer"),a=key("upgrade");
 const block=await c.getLatestBlockhashAndContext({commitment:"finalized",minContextSlot:fresh.context});
 assert.ok(block.context.slot>=fresh.context,"Block context");
 const data=Buffer.alloc(4);data.writeUInt32LE(5);
 const ix=new TransactionInstruction({programId:LOADER,data,keys:[{pubkey:prior,isWritable:true,isSigner:false},{pubkey:payer,isWritable:true,isSigner:false},{pubkey:authority,isWritable:false,isSigner:true}]});
 const tx=new VersionedTransaction(new TransactionMessage({payerKey:payer,recentBlockhash:block.value.blockhash,instructions:[ix]}).compileToV0Message());
 const quote=await c.getFeeForMessage(tx.message,{commitment:"finalized",minContextSlot:fresh.context});
 const fee=quote.value;assert.ok(quote.context.slot>=fresh.context&&safe(fee)&&fee>0&&fee<=20000,"Fee bound");
 tx.sign([p,a]);
 const sim=await c.simulateTransaction(tx,{sigVerify:true,commitment:"finalized",minContextSlot:fresh.context});
 assert.equal(sim.value.err,null,"Recycle simulation rejected");assert.ok(sim.context.slot>=fresh.context,"Simulation context");
 const signature=utils.bytes.bs58.encode(tx.signatures[0]);
 const intent={signature,oldBuffer:prior.toBase58(),replacement:replacement.toBase58(),payer:payer.toBase58(),payerBefore:fresh.payerLamports,gross:fresh.oldLamports,fee,context:fresh.context,lastValidBlockHeight:block.value.lastValidBlockHeight};
 persist(intentPath,intent);phase="submission";emit("H53B_RECYCLE_INTENT",intent);
 assert.equal(await c.sendRawTransaction(tx.serialize(),{skipPreflight:false,maxRetries:0,preflightCommitment:"finalized",minContextSlot:fresh.context}),signature,"Signature mismatch; reconcile only");
 await reconcile(intent);
}
main().catch(e=>{emit("H53B_BLOCKED",{phase,reason:e instanceof assert.AssertionError?String(e.message).split("\n")[0]:"RPC, custody or configuration error",next:existsSync(intentPath)?"RECONCILE_ONLY":"NO_SUBMISSION_INTENT"});process.exitCode=1;});
