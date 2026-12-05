// H5.3c2: one exact loader Upgrade only; no Dardo instruction or migration.
// Reconciliation reads the durable intent and never submits a transaction.
import assert from "node:assert/strict";
import {readFileSync,lstatSync,openSync,writeFileSync,fsyncSync,closeSync,existsSync} from "node:fs";
import {execFileSync} from "node:child_process";
import {homedir} from "node:os";
import {join} from "node:path";
import {createInterface} from "node:readline/promises";
import {Keypair,PublicKey,Transaction} from "@solana/web3.js";
import {utils} from "@coral-xyz/anchor";
import {helius,requireCluster,pause} from "../live/runtime.mjs";
import {configuredGovernor} from "../market-data/governor.mjs";
import {APPROVED} from "./manifest.mjs";
import {sha256,upgradeInstructions} from "./gate5e-rehearsal.mjs";

const payer=new PublicKey(APPROVED.deployer),authority=new PublicKey(APPROVED.upgrade);
const buffer=new PublicKey("GLGgys6swGc72Qa6cBbn3y774CRzCDiDRUrjXPvjyqtL");
const recovery="BrNhqJaxXVWg36d64TFFtB1XLgFRcmNTMYyARnFe7ZEj";
const oldSha="7e02d9811a9ff6dc8a1b563359cdcb0269b6c60ded60b711397036c893774234",newSha="ef34d7b211126a366d60c3dd0df8f62aeb4b6f82c7d658e82f93fd93ad6d1057";
const digest="c31432af829eaf8a1397190b08da0a9f48055cc5e77b74c776336ff915aead7e";
const custody=join(homedir(),".dardo-custody"),dir=join(custody,"hybrid-candidate-stage-v1"),intentPath=join(dir,"upgrade-intent.json"),receiptPath=join(dir,"upgrade-finalized.json");
const old=".dardo-data/wallet-first-pilot/adaptive_perps.so",next=".dardo-data/hybrid-h31-nonfixture/adaptive_perps.so";
const safe=n=>Number.isSafeInteger(n)&&n>=0;
const emit=(kind,data={})=>console.log(JSON.stringify({kind,...data},null,2));
let phase="read";
function privatePath(path,directory=false){
 const st=lstatSync(path);assert.ok((directory?st.isDirectory():st.isFile())&&st.uid===process.getuid()&&(st.mode&511)===(directory?448:384),"Private custody permissions");
}
function key(role){
 const p=join(custody,"dardo-"+role+"-keypair.json");privatePath(p);
 const k=Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(p,"utf8"))));
 assert.equal(k.publicKey.toBase58(),APPROVED[role],"Wrong signer");return k;
}
function persist(path,data){
 const fd=openSync(path,"wx",0o600);
 try{writeFileSync(fd,JSON.stringify(data,null,2));fsyncSync(fd);}finally{closeSync(fd);}
 const d=openSync(dir,"r");try{fsyncSync(d);}finally{closeSync(d);}
}
function preflight(mode,slot){
 let result;
 try{
  result=JSON.parse(execFileSync(process.execPath,["services/deploy/hybrid-candidate-preflight.mjs",old,next,mode,buffer.toBase58()],{
   encoding:"utf8",timeout:90000,maxBuffer:256000,stdio:["ignore","pipe","pipe"],
   env:{...process.env,DARDO_EXPECTED_INVENTORY:digest,DARDO_FINALIZED_UPGRADE_SLOT:slot===undefined?"":String(slot)}
  }));
 }catch{throw Error("Pinned preflight blocked");}
 assert.equal(result.inventory.digest,digest,"Inventory digest changed");
 assert.equal(result.inventory.openPositions,0);
 assert.equal(result.recovery.address,recovery);assert.equal(result.recovery.sha,oldSha);
 assert.equal(result.inventoryBlocker,null);assert.ok(safe(result.slot)&&safe(result.inventorySlot)&&result.inventorySlot>=result.slot,"Preflight context");
 if(mode==="staged"){
  assert.equal(result.current.slot,529549312);assert.equal(result.current.payloadSha,oldSha);
  assert.equal(result.staged.address,buffer.toBase58());assert.equal(result.staged.sha,newSha);
  assert.equal(result.quote.shortfallLamports,0);assert.ok(result.staged.unsignedUpgradeCU>0);
 }else{
  assert.equal(result.current.slot,slot);assert.equal(result.current.payloadSha,newSha);
  assert.equal(result.current.capacity,1133984);assert.equal(result.current.padding,0);
  assert.equal(result.staged,null);
 }
 return result;
}
async function main(){
 const mode=process.argv[2];
 assert.ok(["upgrade","reconcile"].includes(mode)&&process.argv.length===3,"Explicit mode required");
 assert.ok(configuredGovernor(),"Shared governor required");privatePath(custody,true);privatePath(dir,true);
 for(const f of ["verified.json","candidate-address","stage-attempt"])privatePath(join(dir,f));
 assert.equal(readFileSync(join(dir,"candidate-address"),"utf8").trim(),buffer.toBase58());
 assert.equal(readFileSync(join(dir,"stage-attempt"),"utf8").trim(),buffer.toBase58());
 const stage=JSON.parse(readFileSync(join(dir,"verified.json"),"utf8"));
 assert.equal(stage.staged.address,buffer.toBase58());assert.equal(stage.staged.sha,newSha);assert.equal(stage.inventory.digest,digest);
 assert.equal(sha256(readFileSync(old)),oldSha);assert.equal(sha256(readFileSync(next)),newSha);
 assert.equal(sha256(readFileSync(".dardo-data/wallet-first-fixture/adaptive_perps.json")),"95863393c2d7f39028d799c919b205072ae1ab827faacca23b4d322889bf9a37");
 assert.equal(sha256(readFileSync(".dardo-data/hybrid-h31-nonfixture/adaptive_perps.json")),"7fd1fbd75a58d0242017b70136778f0a7d4a49e2ef459997dca639172c9f8348");
 const rpc=helius("devnet");await requireCluster(rpc);const c=rpc.connection;
 async function reconcile(intent){
  assert.equal(intent.buffer,buffer.toBase58());assert.equal(intent.recovery,recovery);assert.equal(intent.inventoryDigest,digest);
  assert.ok(/^[1-9A-HJ-NP-Za-km-z]{64,88}$/.test(intent.signature)&&/^[a-f0-9]{64}$/.test(intent.messageSha)&&safe(intent.context)&&safe(intent.fee)&&intent.fee>0&&intent.fee<=20000,"Invalid upgrade intent");
  let final;
  for(let i=0;i<30;i++){
   const response=await c.getSignatureStatuses([intent.signature],{searchTransactionHistory:true});
   assert.ok(safe(response.context.slot)&&response.context.slot>=intent.context&&response.value.length===1,"Status context");
   const s=response.value[0];
   if(s?.confirmationStatus==="finalized"){
    assert.equal(s.err,null,"Finalized upgrade rejected; do not retry");
    assert.ok(safe(s.slot)&&s.slot>=intent.context&&s.confirmations===null,"Finalized status");final=s;break;
   }
   await pause(1500);
  }
  assert.ok(final,"Upgrade confirmation unresolved; reconcile only");
  const receipt=await c.getTransaction(intent.signature,{commitment:"finalized",maxSupportedTransactionVersion:0});
  assert.ok(receipt?.meta&&receipt.meta.err===null&&receipt.slot===final.slot&&receipt.transaction.signatures[0]===intent.signature,"Finalized receipt mismatch");
  assert.equal(sha256(Buffer.from(receipt.transaction.message.serialize())),intent.messageSha,"Receipt message mismatch");
  assert.equal(receipt.meta.fee,intent.fee,"Receipt fee mismatch");
  const after=preflight("installed",final.slot);
  assert.deepEqual(after.recovery,intent.recoveryReport,"Recovery changed");
  assert.ok(safe(receipt.meta.postBalances[0])&&after.payerLamports>=receipt.meta.postBalances[0],"Payer balance not reconciled");
  const report={signature:intent.signature,finalizedSlot:final.slot,fee:receipt.meta.fee,payerBefore:receipt.meta.preBalances[0],payerAfterTransaction:receipt.meta.postBalances[0],...after,hybridActivated:false,executionAuthorized:false};
  if(!existsSync(receiptPath))persist(receiptPath,report);
  emit("HYBRID_H53C2_DEVNET_BINARY_UPGRADE_VERIFIED",report);
 }
 if(mode==="reconcile"){privatePath(intentPath);await reconcile(JSON.parse(readFileSync(intentPath,"utf8")));return;}
 assert.ok(!existsSync(intentPath)&&!existsSync(receiptPath),"Existing intent; reconcile only");
 const before=preflight("staged");
 emit("H53C2_UPGRADE_QUOTE",{...before,maximumTransactionFee:20000,hybridActivated:false});
 assert.ok(process.stdin.isTTY,"Interactive owner approval required");
 const rl=createInterface({input:process.stdin,output:process.stdout});
 try{
  assert.equal(await rl.question("Confirm all entry points, oracle and keeper stopped; pending signatures reconciled. Type FLAT_AND_STOPPED: "),"FLAT_AND_STOPPED","Owner did not confirm freeze");
  assert.equal(await rl.question("Upgrade exact Devnet binary only; do not initialize hybrid state. Type UPGRADE_DEVNET_HYBRID_BINARY: "),"UPGRADE_DEVNET_HYBRID_BINARY","Owner did not authorize upgrade");
 }finally{rl.close();}
 const fresh=preflight("staged");
 for(const field of ["current","recovery","rent","fees"])assert.deepEqual(fresh[field],before[field],field+" changed");
 assert.equal(fresh.payerLamports,before.payerLamports,"Payer changed");
 assert.equal(fresh.staged.lamports,before.staged.lamports,"Candidate rent changed");
 const floor=Math.max(fresh.slot,fresh.inventorySlot,fresh.staged.simulationContext);
 const block=await c.getLatestBlockhashAndContext({commitment:"finalized",minContextSlot:floor});
 assert.ok(block.context.slot>=floor,"Block context");
 // Same single loader variant 3 and account ordering used by accepted unsigned simulation.
 const tx=new Transaction({feePayer:payer,recentBlockhash:block.value.blockhash}).add(...upgradeInstructions(buffer,authority,payer).slice(1));
 const quote=await c.getFeeForMessage(tx.compileMessage(),{commitment:"finalized",minContextSlot:floor});
 const fee=quote.value;assert.ok(quote.context.slot>=floor&&safe(fee)&&fee>0&&fee<=20000&&fee===fresh.fees.finalizeFee,"Fee bound");
 tx.sign(key("deployer"),key("upgrade"));
 assert.ok(tx.verifySignatures(),"Invalid signature");
 const sim=await c.simulateTransaction(new (await import("@solana/web3.js")).VersionedTransaction(tx.compileMessage(),tx.signatures.map(x=>Uint8Array.from(x.signature))),{sigVerify:true,commitment:"finalized",minContextSlot:floor});
 assert.ok(sim.context.slot>=floor&&sim.value.err===null&&safe(sim.value.unitsConsumed)&&sim.value.unitsConsumed>0,"Signed loader simulation rejected");
 const signature=utils.bytes.bs58.encode(tx.signature);
 const intent={signature,buffer:buffer.toBase58(),recovery,recoveryReport:fresh.recovery,inventoryDigest:digest,messageSha:sha256(tx.serializeMessage()),fee,context:floor,lastValidBlockHeight:block.value.lastValidBlockHeight,signedSimulationCU:sim.value.unitsConsumed};
 persist(intentPath,intent);phase="submission";emit("H53C2_UPGRADE_INTENT",intent);
 assert.equal(await c.sendRawTransaction(tx.serialize(),{skipPreflight:false,maxRetries:0,preflightCommitment:"finalized",minContextSlot:floor}),signature,"Signature mismatch; reconcile only");
 await reconcile(intent);
}
main().catch(e=>{emit("H53C2_BLOCKED",{phase,reason:e instanceof assert.AssertionError?String(e.message).split("\n")[0]:e?.message==="Pinned preflight blocked"?"Pinned preflight blocked":"RPC, custody or configuration error",next:existsSync(intentPath)?"RECONCILE_ONLY":"NO_SUBMISSION_INTENT"});process.exitCode=1;});
