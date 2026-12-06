// H4.4a private bounded keeper cycle. Signed simulation only, no RPC send,
// no wallet loader, no timer, no service startup, no execution authorization.
// Transport must be operator-owned and budgeted; never accept browser RPC.
import {PublicKey,Transaction,VersionedTransaction,ComputeBudgetProgram,PACKET_DATA_SIZE} from "@solana/web3.js";
import {HYBRID_PROGRAM_ID} from "../../packages/sdk/hybrid.ts";
import {keeperCandidates} from "./admission.mjs";
import {verifyHybridDeployment,verifyHybridV2Deployment,verifyHybridReleaseDeployment,verifyHybridSingleSourceDeployment,verifyHybridMultivenueDeployment} from "./review-gateway.mjs";
import {RELEASE_SCALING_IDL_SHA,SINGLE_SOURCE_IDL_SHA,MULTIVENUE_ELF_SHA} from "../../packages/sdk/hybrid-risk-v2.ts";
import {isHybridReleaseManifest,isHybridSingleSourceManifest,isHybridMultivenueManifest} from "./manifest.mjs";
import {candidateCoder,candidateReleaseCoder,candidateSingleSourceCoder,candidateMultivenueCoder,hybridRentSizes,discoverHybridCandidates,readHybridSnapshot} from "./snapshot.mjs";
import {createHash,createPublicKey,verify} from "node:crypto";
const req=(v,m)=>{if(!v)throw Error(m)};
const safe=n=>Number.isSafeInteger(n)&&n>=0;
const WSOL=new PublicKey("So11111111111111111111111111111111111111112");
const same=(a,b)=>a instanceof PublicKey&&a.equals(b);
const CU=400000,MAX_FEE=20000n,MAX_TASKS=4;
const canonical=ix=>JSON.stringify([ix.programId.toBase58(),ix.keys.map(k=>[k.pubkey.toBase58(),k.isSigner,k.isWritable]),Buffer.from(ix.data).toString("hex")]);
const digest=bytes=>createHash("sha256").update(bytes).digest("hex");
function verifySigned(wire,message,actor){
 req(wire instanceof Uint8Array&&wire.length<=PACKET_DATA_SIZE,"Invalid keeper packet");
 const tx=VersionedTransaction.deserialize(wire),m=tx.message;
 req(m.version==="legacy"&&m.header.numRequiredSignatures===1&&tx.signatures.length===1&&same(m.accountKeys[0],actor)&&Buffer.from(m.serialize()).equals(message)&&Buffer.from(tx.serialize()).equals(Buffer.from(wire)),"Keeper message changed");
 const pub=createPublicKey({key:Buffer.concat([Buffer.from("302a300506032b6570032100","hex"),actor.toBuffer()]),format:"der",type:"spki"});
 req(verify(null,message,pub,Buffer.from(tx.signatures[0])),"Invalid keeper signature");
 return tx;
}
// One market per cycle. Each candidate is reread independently. A failed
// simulation or uncertain read halts the cycle, not an automatic retry.
export function createHybridKeeper(options){return keeper(options,false);}
export function createHybridV2Keeper(options){
 req(options&&options.onSimulated===undefined,"V2 keeper submission disabled");
 return keeper(options,true);
}
export function createHybridReleaseKeeper(options){
 req(options&&options.onSimulated===undefined,"Release keeper submission disabled");
 return keeper(options,true,true);
}
export function createHybridSingleSourceKeeper(options){
 req(options&&options.onSimulated===undefined,"Single-source keeper submission disabled");
 return keeper(options,true,3);
}
export function createHybridMultivenueKeeper(options){
 req(options&&options.onSimulated===undefined,"Multivenue keeper submission disabled");
 return keeper(options,true,4);
}
const keeperCore=options=>keeper(options,true,4);
function keeper({connection,readSnapshot,deploymentPin,actor,signWire,maxTasks=MAX_TASKS,maxFeePerCycle=MAX_FEE*BigInt(MAX_TASKS),now=Date.now,onSimulated},v2,release=false){
 req(connection&&typeof readSnapshot==="function"&&actor instanceof PublicKey&&!actor.equals(PublicKey.default)&&typeof signWire==="function","Keeper dependencies required");
 req(Number.isInteger(maxTasks)&&maxTasks>=1&&maxTasks<=MAX_TASKS&&typeof maxFeePerCycle==="bigint"&&maxFeePerCycle>0n&&maxFeePerCycle<=MAX_FEE*BigInt(MAX_TASKS),"Keeper budget invalid");
 req(onSimulated===undefined||typeof onSimulated==="function","Invalid keeper execution hook");
 const pin=Object.freeze({...deploymentPin}),verifyPin=release===4?verifyHybridMultivenueDeployment:release===3?verifyHybridSingleSourceDeployment:release?verifyHybridReleaseDeployment:v2?verifyHybridV2Deployment:verifyHybridDeployment;
 const troll=new PublicKey("5UUH9RTDiSpq6HKS6bp4NdU9PNJpXRXuiw6ShBTBhgH2");
 let running=false,rotation=0;
 async function tick(mint,{signal=AbortSignal.timeout(18000)}={}){
  req(!running,"Keeper cycle already running");
  req(mint instanceof PublicKey&&!mint.equals(PublicKey.default)&&(!v2||release||mint.equals(troll)),"Keeper mint invalid");
  running=true;
  const deadline=now()+18000;
  const market=PublicKey.findProgramAddressSync([Buffer.from("market"),mint.toBytes(),WSOL.toBytes(),Buffer.from([1,0])],HYBRID_PROGRAM_ID)[0];
  const check=()=>{signal.throwIfAborted();req(now()<deadline,"Keeper deadline");};
  const read=async(floor,target)=>{
   check();const s=await readSnapshot({mint,owner:actor,minContextSlot:floor,target,signal});check();
   req(s&&same(s.market,market)&&same(s.owner,actor)&&safe(s.context)&&s.context>=floor&&s.executionAuthorized===false&&typeof s.walletSol==="bigint"&&(v2?s.riskV2?.version===2&&(release?s.releaseRevision===(release===4?MULTIVENUE_ELF_SHA:release===3?SINGLE_SOURCE_IDL_SHA:RELEASE_SCALING_IDL_SHA)&&(mint.equals(troll)?s.mode==="live"&&!s.riskV2.sourcePolicy:s.mode==="dual"&&!s.riskV2.sourcePolicy||(release===3||release===4)&&s.mode==="live"&&s.riskV2.sourcePolicy==="single"):!s.releaseRevision&&s.mode==="live"):!s.riskV2&&!s.releaseRevision&&["live","dual"].includes(s.mode)),"Keeper snapshot scope");
   return s;
  };
  const report={mint:mint.toBase58(),complete:false,executionAuthorized:false,simulated:[],skipped:[],candidateCount:0,quotedFees:"0"};
  let fees=0n,contextFloor=0;
  try{
   check();const deployment=await verifyPin(connection,pin);check();
   const first=await read(deployment.context);contextFloor=first.context;
   // Rotate the bounded candidate list across cycles, preserving all three
   // kinds; do not treat a partial scan as a complete market index.
   const tasks=keeperCandidates(first,actor,72);
   report.candidateCount=tasks.length;
   tasks.sort((a,b)=>a.kind.localeCompare(b.kind)||a.address.toBase58().localeCompare(b.address.toBase58()));
   const ordered=tasks.length?[...tasks.slice(rotation%tasks.length),...tasks.slice(0,rotation%tasks.length)]:[];
   rotation+=maxTasks;
   for(const task of ordered.slice(0,maxTasks)){
    check();
    const target={kind:task.kind,address:task.address};
    const fresh=await read(contextFloor,target);contextFloor=fresh.context;
    req(same(fresh.market,first.market)&&fresh.mode===first.mode,"Keeper market changed");
    const next=keeperCandidates(fresh,actor,72).find(x=>x.kind===task.kind&&same(x.address,task.address));
    const address=task.address.toBase58();
    if(!next||canonical(next.instruction)!==canonical(task.instruction)||next.reason!==task.reason){report.skipped.push({address,reason:"CANDIDATE_CHANGED"});continue;}
    if(fees+MAX_FEE>maxFeePerCycle||fresh.walletSol<fees+MAX_FEE){report.skipped.push({address,reason:"FEE_BUDGET"});break;}
    const block=await connection.getLatestBlockhashAndContext({commitment:"confirmed",minContextSlot:fresh.context});check();
    req(safe(block.context.slot)&&block.context.slot>=fresh.context&&safe(block.value.lastValidBlockHeight),"Keeper blockhash context");
    const transaction=new Transaction({feePayer:actor,recentBlockhash:block.value.blockhash}).add(ComputeBudgetProgram.setComputeUnitLimit({units:CU}),ComputeBudgetProgram.setComputeUnitPrice({microLamports:0}),next.instruction);
    const message=transaction.compileMessage(),bytes=Buffer.from(message.serialize());
    req(message.header.numRequiredSignatures===1&&same(message.accountKeys[0],actor),"Unexpected keeper signer");
    const fee=await connection.getFeeForMessage(message,"confirmed");check();
    req(safe(fee.context.slot)&&fee.context.slot>=block.context.slot&&safe(fee.value)&&fee.value>0&&BigInt(fee.value)<=MAX_FEE,"Keeper fee unavailable");
    const unsigned=new VersionedTransaction(message).serialize();
    req(unsigned.length<=PACKET_DATA_SIZE,"Keeper packet too large");
    // Reserve estimated expense before signing; even a failed simulation
    // consumes the cycle allocation. No fee credit from expected rewards.
    fees+=BigInt(fee.value);report.quotedFees=String(fees);
    const signed=verifySigned(await signWire(Uint8Array.from(unsigned)),bytes,actor);check();
    const reverified=await verifyPin(connection,pin);check();
    const final=await read(Math.max(block.context.slot,reverified.context),target);contextFloor=final.context;
    req(same(final.market,first.market)&&final.mode===first.mode&&final.walletSol>=fees,"Keeper funding or market changed");
    const last=keeperCandidates(final,actor,72).find(x=>x.kind===task.kind&&same(x.address,task.address));
    if(!last||last.reason!==next.reason||canonical(last.instruction)!==canonical(next.instruction)){report.skipped.push({address,reason:"CANDIDATE_CHANGED_AFTER_SIGN"});continue;}
    const height=await connection.getBlockHeight({commitment:"confirmed",minContextSlot:final.context});check();
    req(safe(height)&&height<=block.value.lastValidBlockHeight,"Keeper blockhash expired");
    const feeAgain=await connection.getFeeForMessage(message,"confirmed");check();
    req(safe(feeAgain.context.slot)&&feeAgain.context.slot>=final.context&&feeAgain.value===fee.value,"Keeper fee changed");
    const sim=await connection.simulateTransaction(signed,{sigVerify:true,replaceRecentBlockhash:false,commitment:"confirmed",minContextSlot:final.context});check();
    req(safe(sim.context.slot)&&sim.context.slot>=final.context&&sim.value.err===null&&safe(sim.value.unitsConsumed)&&sim.value.unitsConsumed>0&&sim.value.unitsConsumed<=CU,"Keeper signed simulation rejected");
    contextFloor=sim.context.slot;
    report.simulated.push({kind:task.kind,address,reason:task.reason??(task.kind==="expire"?"EXPIRED":"PAIR_TRIGGER"),context:sim.context.slot,fee:String(fee.value),unitsConsumed:sim.value.unitsConsumed,messageDigest:digest(bytes)});
    // Trusted in-process hook only; the normal review runtime never passes it.
    // The exact signed packet is not included in any public report.
    if(onSimulated){
     report.executionReceipt=await onSimulated({connection,wire:Uint8Array.from(signed.serialize()),signature:Uint8Array.from(signed.signatures[0]),mint:mint.toBase58(),target:address,kind:task.kind,digest:digest(bytes),context:sim.context.slot,height:block.value.lastValidBlockHeight,quote:fee.value,signal});
     break;
    }
   }
   return report;
  }finally{running=false;}
 }
 return Object.freeze({tick});
}
// Runtime factory accepts already reviewed registry/deployment and a bounded
// transport factory; no environment loading, no default registry or signer.
export function createHybridKeeperRuntime(options){return keeperRuntime(options,false);}
export function createHybridReleaseKeeperRuntime(options){
 req(options&&isHybridReleaseManifest(options.manifest)&&!isHybridSingleSourceManifest(options.manifest)&&!isHybridMultivenueManifest(options.manifest)&&options.onSimulated===undefined,"Release keeper review only");
 return keeperRuntime(options,true);
}
export function createHybridSingleSourceKeeperRuntime(options){
 req(options&&isHybridSingleSourceManifest(options.manifest)&&options.onSimulated===undefined,"Single-source keeper review only");
 return keeperRuntime(options,3);
}
export function createHybridMultivenueKeeperRuntime(options){
 req(options&&isHybridMultivenueManifest(options.manifest)&&options.onSimulated===undefined,"Multivenue keeper review only");
 return keeperRuntime(options,4);
}
// Trusted execution hook, never exposed by the normal review runtime.
export function createHybridMultivenueKeeperExecutionRuntime(options){
 req(options&&isHybridMultivenueManifest(options.manifest)&&typeof options.onSimulated==="function","Explicit multivenue keeper execution required");
 return keeperRuntime(options,4,true);
}
function keeperRuntime({manifest,idlBytes,actor,signWire,connectionFor,maxTasks,maxFeePerCycle,onSimulated},release,execute=false){
 req(release||!isHybridReleaseManifest(manifest),"Release manifest requires release keeper");
 req(manifest&&Array.isArray(manifest.markets)&&manifest.markets.length>=1&&manifest.markets.length<=(release?256:4)&&typeof connectionFor==="function","Explicit keeper configuration required");
 const coder=(release===4?candidateMultivenueCoder:release===3?candidateSingleSourceCoder:release?candidateReleaseCoder:candidateCoder)(idlBytes),registry=new Map(manifest.markets.map(m=>[m.mint.toBase58(),m]));
 req(registry.size===manifest.markets.length,"Duplicate keeper market");
 const methods=["getGenesisHash","getMultipleAccountsInfoAndContext","getProgramAccounts","getMinimumBalanceForRentExemption","getLatestBlockhashAndContext","getFeeForMessage","getBlockHeight","simulateTransaction"];
 let scope=null,index=0;
 const connection=Object.freeze(Object.fromEntries(methods.map(name=>[name,(...args)=>{
  req(scope,"Keeper outside cycle");scope.signal.throwIfAborted();return scope.connection[name](...args);
 }])));
 const keeper=(release===4?(execute?options=>keeperCore(options):createHybridMultivenueKeeper):release===3?createHybridSingleSourceKeeper:release?createHybridReleaseKeeper:createHybridKeeper)({connection,deploymentPin:manifest.deployment,actor,signWire,maxTasks,maxFeePerCycle,onSimulated,readSnapshot:async({mint,owner,minContextSlot,target})=>{
  const market=registry.get(mint.toBase58());req(market&&scope,"Unreviewed keeper market");
  scope.rents??=Promise.all(hybridRentSizes.map(async size=>{
   const rent=await connection.getMinimumBalanceForRentExemption(size,"confirmed");
   req(safe(rent)&&rent>0,"Keeper rent unavailable");return [size,BigInt(rent)];
  })).then(entries=>new Map(entries));
  const rents=await scope.rents;
  const discovered=target?{orders:target.kind==="expire"?[target.address]:[],positions:target.kind==="position"?[target.address]:[],pairs:target.kind==="pair"?[target.address]:[],minContextSlot}:await discoverHybridCandidates({connection,coder,registry:market,minContextSlot});
  return readHybridSnapshot({connection,coder,rents,registry:market,owner,...discovered,minContextSlot:Math.max(minContextSlot??0,discovered.minContextSlot??0)});
 }});
 return Object.freeze({async tick({signal=AbortSignal.timeout(18000)}={}){
  req(!scope,"Keeper runtime already running");
  const bounded=AbortSignal.any([signal,AbortSignal.timeout(18000)]);
  bounded.throwIfAborted();
  const market=manifest.markets[index++%manifest.markets.length];
  scope={signal:bounded,connection:connectionFor(bounded)};
  try{return await keeper.tick(market.mint,{signal:bounded});}finally{scope=null;}
 }});
}
