// Read-only by default. Reclaim ONLY the two obsolete V1 recovery buffers
// after exact byte/authority validation and explicit owner consent on Devnet.
import assert from "node:assert/strict";
import {readFileSync,lstatSync,mkdirSync,writeFileSync} from "node:fs";
import {homedir} from "node:os";
import {join} from "node:path";
import {createInterface} from "node:readline/promises";
import {Keypair,PublicKey,SystemProgram,TransactionMessage,VersionedTransaction,TransactionInstruction} from "@solana/web3.js";
import {helius,requireCluster,pause} from "../live/runtime.mjs";
import {APPROVED} from "./manifest.mjs";
import {LOADER} from "./upload-plan.mjs";
import {program,programData,verifyDeployment,verifyBuffer,sha256} from "./gate5e-rehearsal.mjs";

const expected="c7eeb44700fc4fc00d54e37a9bba7ef1f7a56ae06cb1c902a34a1e5f880c344b";
const candidate="7e02d9811a9ff6dc8a1b563359cdcb0269b6c60ded60b711397036c893774234";
const obsolete=[
 {address:"AuduFupjscBeekLAQPFpM9Xu6nvN5sH9MLDKCtgfUU3J",hash:"d6ec0d80f8c154569b2ed821a167af7fa005bf9da4a32a45c1ac0a2a7937b2b9",bytes:640832},
 {address:"CoPk54dzw7uupvqtjfa2RASsnZh1EFkgW7XZ8Wg7HgVk",hash:"af960652306452d1ef2cababa8a34a23b7a7ffaaf7b44c65688988945189418b",bytes:640856}
];
const payer=new PublicKey(APPROVED.deployer),authority=new PublicKey(APPROVED.upgrade);
const emit=(kind,data={})=>console.log(JSON.stringify({kind,...data}));
let phase="read";
function key(role){
 const d=join(homedir(),".dardo-custody"),p=join(d,"dardo-"+role+"-keypair.json");
 const a=lstatSync(d),b=lstatSync(p);
 assert(a.isDirectory()&&a.uid===process.getuid()&&(a.mode&511)===448,"custody-directory");
 assert(b.isFile()&&b.uid===process.getuid()&&(b.mode&511)===384,"custody-file");
 const k=Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(p,"utf8"))));
 assert.equal(k.publicKey.toBase58(),APPROVED[role],"wrong-signer");return k;
}
try{
 const mode=process.argv[2]??"quote";assert(["quote","reclaim"].includes(mode),"mode");
 const rpc=helius("devnet");await requireCluster(rpc);const c=rpc.connection;
 const old=readFileSync(".dardo-data/gate6f-devnet-pilot/adaptive_perps.so"),next=readFileSync(".dardo-data/wallet-first-pilot/adaptive_perps.so");
 assert(sha256(old)===expected&&sha256(next)===candidate,"artifact-mismatch");
 async function read(){
  const {context,value}=await c.getMultipleAccountsInfoAndContext([program,programData,payer,...obsolete.map(x=>new PublicKey(x.address))],"finalized");
  assert.equal(verifyDeployment(value[0],value[1],old,authority).slot,529520419,"installed-slot");
  assert(value[2]&&value[2].owner.equals(SystemProgram.programId)&&!value[2].executable&&value[2].data.length===0&&Number.isSafeInteger(value[2].lamports),"payer-account");
  const rows=obsolete.map((x,i)=>{
    const a=value[i+3];if(!a)return {...x,status:"absent",lamports:0};
    assert(Number.isSafeInteger(a.lamports)&&a.lamports>0,"buffer-lamports");
    assert(a.data.length===37+x.bytes&&sha256(a.data.subarray(37))===x.hash,"obsolete-buffer-hash");
    verifyBuffer(a,a.data.subarray(37),authority);
    return {...x,status:"verified-obsolete",lamports:a.lamports};
  });
  return {slot:context.slot,payerLamports:value[2].lamports,rows};
 }
 const before=await read();
 const available=before.rows.reduce((n,x)=>n+x.lamports,0);
 const [oldRent,newRent,oldBuffer,newBuffer]=await Promise.all([45+old.length,45+next.length,37+old.length,37+next.length].map(n=>c.getMinimumBalanceForRentExemption(n,"finalized")));
 const peak=oldBuffer+newBuffer+Math.max(0,newRent-oldRent)+(Math.ceil(old.length/512)+Math.ceil(next.length/512)+200)*10000+80000;
 const projected=before.payerLamports+available-20000;
 emit("RECOVERY_CAPITAL_QUOTE",{...before,recoverableLamports:available,estimatedAfterReclaim:projected,estimatedPeak:peak,estimatedAdditionalFunding:Math.max(0,peak+100000000-projected),executionAuthorized:false});
 if(mode==="reclaim"&&available>0){
   assert(process.stdin.isTTY,"interactive-owner-approval-required");
   const rl=createInterface({input:process.stdin,output:process.stdout});
   try{assert.equal(await rl.question("Only obsolete V1 buffers; retain both local compatible ELF files. Type RECYCLE_OLD_DEVNET_BUFFERS to authorize: "),"RECYCLE_OLD_DEVNET_BUFFERS","owner-did-not-authorize");}finally{rl.close();}
   const fresh=await read();assert.deepEqual(fresh.rows,before.rows,"buffer-state-changed");
   const p=key("deployer"),a=key("upgrade");
   const block=await c.getLatestBlockhash("finalized");
   const instructions=[];
   for(const row of fresh.rows.filter(r=>r.status==="verified-obsolete")){
     const data=Buffer.alloc(4);data.writeUInt32LE(5);
     instructions.push(new TransactionInstruction({programId:LOADER,data,keys:[
       {pubkey:new PublicKey(row.address),isWritable:true,isSigner:false},
       {pubkey:payer,isWritable:true,isSigner:false},{pubkey:authority,isWritable:false,isSigner:true}]}));
   }
   const tx=new VersionedTransaction(new TransactionMessage({payerKey:payer,recentBlockhash:block.blockhash,instructions}).compileToV0Message());
   const fee=(await c.getFeeForMessage(tx.message,"finalized")).value;
   assert(Number.isSafeInteger(fee)&&fee>0&&fee<=20000,"fee-limit");
   tx.sign([p,a]);
   const sim=await c.simulateTransaction(tx,{sigVerify:true,commitment:"finalized"});
   assert(sim.value.err===null,"reclaim-simulation-rejected");
   const {utils}=await import("@coral-xyz/anchor");
   const signature=utils.bytes.bs58.encode(tx.signatures[0]);
   const dir=join(homedir(),".dardo-custody","wallet-first-recycle-"+signature);
   mkdirSync(dir,{mode:0o700});writeFileSync(join(dir,"intent.json"),JSON.stringify({signature,addresses:fresh.rows.filter(r=>r.status==="verified-obsolete").map(r=>r.address),lastValidBlockHeight:block.lastValidBlockHeight}),{mode:0o600});
   phase="submission";emit("RECYCLE_SUBMISSION_INTENT",{signature,lastValidBlockHeight:block.lastValidBlockHeight});
   assert.equal(await c.sendRawTransaction(tx.serialize(),{maxRetries:0,preflightCommitment:"finalized"}),signature,"signature-mismatch");
   let finalized=false;
   for(let i=0;i<60;i++){
     const s=(await c.getSignatureStatuses([signature],{searchTransactionHistory:true})).value[0];
     assert(!s?.err,"reclaim-rejected");
     if(s?.confirmationStatus==="finalized"){finalized=true;break;}
     await pause(1000);
   }
   assert(finalized,"confirmation-pending-do-not-retry");
   const after=await read();
   assert(after.rows.every(x=>x.status==="absent"),"buffer-not-closed");
   assert(after.payerLamports>=fresh.payerLamports+available-fee,"refund-not-reconciled");
   emit("RECYCLE_FINALIZED",{signature,payerLamports:after.payerLamports,additionalFunding:Math.max(0,peak+100000000-after.payerLamports)});
 }
}catch(e){emit("RECOVERY_CAPITAL_BLOCKED",{phase,reason:e instanceof assert.AssertionError?String(e.message).split("\n")[0]:"rpc-or-configuration-failed"});process.exitCode=1;}
