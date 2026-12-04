// Private Devnet wallet-first acceptance, read-only deployment and worker readiness.
import assert from "node:assert/strict";
import {readFileSync,lstatSync,mkdirSync,writeFileSync} from "node:fs";
import {homedir} from "node:os";
import {join} from "node:path";
import {createInterface} from "node:readline/promises";
import anchor from "@coral-xyz/anchor";
import {PublicKey,SystemProgram,Keypair,TransactionMessage,VersionedTransaction,SYSVAR_CLOCK_PUBKEY} from "@solana/web3.js";
import {helius,requireCluster,signer,pause} from "./runtime.mjs";
import {APPROVED,ROLE_FLOORS} from "../deploy/manifest.mjs";
import {program,programData,sha256,verifyDeployment,verifyBuffer} from "../deploy/gate5e-rehearsal.mjs";
import {readTerminal} from "../../apps/web/app/r07/live/state.ts";
import {DARDO_PROGRAM_ID,dardoInstructions,marketAccounts} from "../../packages/sdk/instructions.ts";
const emit=(kind,data={})=>console.log(JSON.stringify({kind,...data},(_,v)=>typeof v==="bigint"?String(v):v));
try{
 const mode=process.argv[2]??"prestart";assert(["prestart","ready","fund"].includes(mode),"invalid-mode");
 assert(process.env.DARDO_PRIVATE_RPC==="1"&&process.env.DARDO_DEVNET_100X_PILOT==="1"&&process.env.DARDO_EXPLICIT_PROFIT_REVIEW==="1","private-pilot-required");
 const old=readFileSync(".dardo-data/gate6f-devnet-pilot/adaptive_perps.so"),next=readFileSync(".dardo-data/wallet-first-pilot/adaptive_perps.so");
 assert(old.length===776400&&sha256(old)==="c7eeb44700fc4fc00d54e37a9bba7ef1f7a56ae06cb1c902a34a1e5f880c344b","recovery-artifact");
 assert(next.length===777920&&sha256(next)==="7e02d9811a9ff6dc8a1b563359cdcb0269b6c60ded60b711397036c893774234","candidate-artifact");
 const rpc=helius("devnet");await requireCluster(rpc);const c=rpc.connection;
 const recovery=new PublicKey("DqMsLKoPV77wQiYKAyh9c4AsrgN4H3dAmqsvdggQ19ot"),authority=new PublicKey(APPROVED.upgrade);
 const roles=["oracle","keeper"];
 const payer=new PublicKey(APPROVED.deployer);
 const keys=[program,programData,recovery,...roles.map(r=>new PublicKey(APPROVED[r])),payer];
 const {context,value}=await c.getMultipleAccountsInfoAndContext(keys,"finalized");
 const current=verifyDeployment(value[0],value[1],next,authority);
 assert.equal(current.slot,529549312,"unexpected-deployment-slot");
 verifyBuffer(value[2],old,authority);
 assert(value[2].lamports>=await c.getMinimumBalanceForRentExemption(37+old.length,"finalized"),"recovery-buffer-rent");
 const balances={};
 for(let i=0;i<roles.length;i++){
   const role=roles[i],a=value[i+3],k=await signer(role);
   assert(k.publicKey.equals(keys[i+3]),"worker-signer");
   assert(a&&a.owner.equals(SystemProgram.programId)&&!a.executable&&a.data.length===0&&Number.isSafeInteger(a.lamports),"worker-system-account");
   balances[role]={address:String(k.publicKey),lamports:a.lamports,floor:ROLE_FLOORS[role],shortfall:Math.max(0,ROLE_FLOORS[role]-a.lamports)};
 }
 emit("WALLET_FIRST_RUNTIME_BALANCES",{current,context:context.slot,recovery:String(recovery),balances});
 if(mode==="fund"){
   const targets={oracle:50000000,keeper:20000000};
   const transfers=roles.map(role=>({role,address:APPROVED[role],lamports:Math.max(0,targets[role]-balances[role].lamports)})).filter(t=>t.lamports>0);
   const total=transfers.reduce((n,t)=>n+t.lamports,0);
   assert(total<=45000000,"topup-cap");
   const p=value[5];
   assert(p&&p.owner.equals(SystemProgram.programId)&&!p.executable&&p.data.length===0&&Number.isSafeInteger(p.lamports)&&p.lamports>=total+20000+100000000,"payer-headroom");
   emit("WALLET_FIRST_WORKER_FUNDING_QUOTE",{transfers,totalLamports:total,maxFee:20000,payerLamports:p.lamports});
   if(total){
     assert(process.stdin.isTTY,"interactive-owner-approval-required");
     const custody=join(homedir(),".dardo-custody"),file=join(custody,"dardo-deployer-keypair.json");
     const d=lstatSync(custody),k=lstatSync(file);
     assert(d.isDirectory()&&d.uid===process.getuid()&&(d.mode&511)===448,"custody-directory");
     assert(k.isFile()&&k.uid===process.getuid()&&(k.mode&511)===384,"custody-file");
     const actor=Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(file,"utf8"))));
     assert(actor.publicKey.equals(payer),"wrong-deployer");
     const rl=createInterface({input:process.stdin,output:process.stdout});
     try{assert.equal(await rl.question("Services stopped, Devnet topup only. Type FUND_DEVNET_WORKERS to authorize: "),"FUND_DEVNET_WORKERS","owner-did-not-authorize");}finally{rl.close();}
     const fresh=await c.getMultipleAccountsInfo([payer,...roles.map(r=>new PublicKey(APPROVED[r]))],"finalized");
     assert(fresh[0]?.lamports===p.lamports&&roles.every((r,i)=>fresh[i+1]?.lamports===balances[r].lamports),"balances-changed-review");
     const block=await c.getLatestBlockhash("finalized");
     const tx=new VersionedTransaction(new TransactionMessage({payerKey:payer,recentBlockhash:block.blockhash,instructions:transfers.map(t=>SystemProgram.transfer({fromPubkey:payer,toPubkey:new PublicKey(t.address),lamports:t.lamports}))}).compileToV0Message());
     const fee=(await c.getFeeForMessage(tx.message,"finalized")).value;
     assert(Number.isSafeInteger(fee)&&fee>0&&fee<=20000,"fee-limit");
     tx.sign([actor]);
     assert((await c.simulateTransaction(tx,{sigVerify:true,commitment:"finalized"})).value.err===null,"topup-simulation-rejected");
     const signature=anchor.utils.bytes.bs58.encode(tx.signatures[0]);
     const dir=join(custody,"wallet-first-worker-fund-"+signature);
     mkdirSync(dir,{mode:0o700});writeFileSync(join(dir,"intent.json"),JSON.stringify({signature,lastValidBlockHeight:block.lastValidBlockHeight,transfers,fee}),{mode:0o600});
     emit("WORKER_FUNDING_SUBMISSION_INTENT",{signature,lastValidBlockHeight:block.lastValidBlockHeight});
     assert.equal(await c.sendRawTransaction(tx.serialize(),{maxRetries:0,preflightCommitment:"finalized"}),signature,"signature-mismatch");
     let finalized=false;
     for(let i=0;i<60;i++){
       const status=(await c.getSignatureStatuses([signature],{searchTransactionHistory:true})).value[0];
       assert(!status?.err,"worker-funding-rejected");
       if(status?.confirmationStatus==="finalized"){finalized=true;break;}
       await pause(1000);
     }
     assert(finalized,"confirmation-pending-do-not-retry");
     const after=await c.getMultipleAccountsInfo([payer,...roles.map(r=>new PublicKey(APPROVED[r]))],"finalized");
     assert(after[0]?.lamports===p.lamports-total-fee&&roles.every((r,i)=>after[i+1]?.lamports===Math.max(targets[r],balances[r].lamports)),"worker-funding-readback");
     emit("WORKER_FUNDING_FINALIZED",{signature,payerLamports:after[0].lamports,oracleLamports:after[1].lamports,keeperLamports:after[2].lamports});
   }
   emit("WALLET_FIRST_WORKERS_FUNDED");
 }else assert(Object.values(balances).every(x=>x.shortfall===0),"worker-funding-required");
 if(mode==="ready"){
   const deadline=Date.now()+480000;
   const coder=dardoInstructions(rpc).program.coder.accounts;
   let lastSequence=null,lastCoverage=null;
   for(;;){
     const s=await readTerminal(c,null,context.slot);
     assert(s.active&&s.pilot&&s.walletClose&&s.cap>=1&&s.cap<=100&&s.capital>0n,"live-market-identity-or-state");
     assert(s.reserved===0n&&s.longOi===0n&&s.shortOi===0n,"acceptance-requires-flat-start");
     emit("WALLET_FIRST_RUNTIME_STATE",{market:s.market,mint:s.mint,active:s.active,pilot:s.pilot,walletClose:s.walletClose,cap:s.cap,oracle:s.oracle,capital:s.capital,reserved:s.reserved,longOi:s.longOi,shortOi:s.shortOi});
     if(s.oracle.status==="Active")break;
     const market=new PublicKey(s.market),feedKey=marketAccounts(market,"live").feed;
     const ring=await c.getMultipleAccountsInfoAndContext([feedKey,SYSVAR_CLOCK_PUBKEY],{commitment:"confirmed",minContextSlot:s.context});
     const [info,clock]=ring.value;
     assert(info?.owner.equals(DARDO_PROGRAM_ID)&&clock?.data.length===40,"oracle-ring-identity");
     const feed=coder.decode("priceFeed",info.data);
     assert(feed.market.equals(market)&&feed.len>=0&&feed.len<=64&&feed.head>=0&&feed.head<64,"oracle-ring-layout");
     const entries=Array.from({length:feed.len},(_,i)=>feed.history[(feed.head+64-feed.len+i)%64]);
     const times=entries.map(x=>BigInt(x.timestamp.toString())),now=clock.data.readBigInt64LE(32);
     const sequence=BigInt(feed.latest.sequence.toString()),latest=BigInt(feed.latest.timestamp.toString());
     const coverage=times.length?latest-times[0]:0n;
     const gaps=times.slice(1).map((t,i)=>Number(t-times[i]));
     emit("WALLET_FIRST_ORACLE_PROGRESS",{storedStatus:feed.status,coherent:feed.coherent,samples:times.length,coverageSeconds:coverage,sourceAgeSeconds:now-latest,maxRetainedGapSeconds:gaps.length?Math.max(...gaps):null,sequence,advanced:lastSequence===null?null:sequence>lastSequence,historyReset:lastCoverage===null?null:coverage<lastCoverage&&times.length<64,remainingSeconds:Math.max(0,Math.ceil((deadline-Date.now())/1000))});
     lastSequence=sequence;lastCoverage=coverage;
     assert(s.oracle.status==="Warmup"||s.oracle.status==="Stale","oracle-not-active-risk-state");
     assert(Date.now()<deadline,"oracle-warmup-timeout-review-relay-log");
     await pause(10000);
   }
 }
 if(mode!=="fund")emit(mode==="ready"?"WALLET_FIRST_RUNTIME_READY":"WALLET_FIRST_RUNTIME_PRESTART_PASS");
}catch(e){emit("WALLET_FIRST_RUNTIME_BLOCKED",{reason:e instanceof assert.AssertionError?String(e.message).split("\n")[0]:"rpc-or-runtime-check-failed"});process.exitCode=1;}
