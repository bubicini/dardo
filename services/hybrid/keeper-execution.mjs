// Explicit operator-only execution composition. No CLI, scheduler, RPC URL,
// signer loading, public route or default approval. Only trusted callers may
// provide the transport and arming check; tests supply local transports.
import {PublicKey} from "@solana/web3.js";
import {createHash} from "node:crypto";
import {createHybridKeeperRuntime,createHybridMultivenueKeeperExecutionRuntime} from "./keeper.mjs";
import {openKeeperJournal} from "./keeper-journal.mjs";
import {verifyHybridDeployment,verifyHybridMultivenueDeployment,HYBRID_ELF_SHA} from "./review-gateway.mjs";
import {MULTIVENUE_ELF_SHA} from "../../packages/sdk/hybrid-risk-v2.ts";
import {isHybridMultivenueManifest} from "./manifest.mjs";
const req=(v,m)=>{if(!v)throw Error(m)};
const GENESIS="EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG";
const safe=n=>Number.isSafeInteger(n)&&n>=0;
const ALPHABET="123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
function base58(bytes){
 let n=BigInt("0x"+Buffer.from(bytes).toString("hex")),out="";
 while(n){out=ALPHABET[Number(n%58n)]+out;n/=58n;}
 for(const b of bytes){if(b!==0)break;out="1"+out;}
 return out;
}
export function configHash(manifest,actor,approval){
 const source=s=>({pool:s.pool.toBase58(),program:s.program.toBase58(),publisher:s.publisher.toBase58(),createdAt:String(s.createdAt),...(s.evidenceHash?{evidenceHash:s.evidenceHash}:{})});
 const deployment=manifest.deployment;
 const config={approval:{id:approval.id,expiresAt:approval.expiresAt,budgetLamports:approval.budgetLamports,mode:approval.mode},actor:actor.toBase58(),deployment:{slot:deployment.slot,authority:deployment.authority,elfLength:deployment.elfLength,capacity:deployment.capacity,elfSha:deployment.elfSha},markets:manifest.markets.map(m=>({mint:m.mint.toBase58(),mode:m.mode,pilot:m.pilot,...(m.singleSource?{singleSource:true}:{}),primary:source(m.primary),...(m.secondary?{secondary:source(m.secondary)}:{})})),allowedOwners:[...manifest.allowedOwners].sort()};
 return createHash("sha256").update(JSON.stringify(config)).digest("hex");
}
export function createHybridKeeperExecution(options){return execution(options,false);}
export function createHybridMultivenueKeeperExecution(options){
 req(options&&isHybridMultivenueManifest(options.manifest),"Explicit V4 keeper manifest required");
 return execution(options,true);
}
function execution({manifest,idlBytes,actor,signWire,connectionFor,sendExact,assertArmed,approval,journalPath,createJournal=false,now=Date.now},multivenue){
 const verifyPin=multivenue?verifyHybridMultivenueDeployment:verifyHybridDeployment;
 req(approval&&Object.keys(approval).length===4&&approval.mode===(multivenue?"devnet-multivenue-keeper-execution":"devnet-keeper-execution")&&typeof approval.id==="string"&&/^[0-9a-f]{64}$/.test(approval.id)&&safe(approval.expiresAt)&&approval.expiresAt<=now()+3600000&&safe(approval.budgetLamports)&&approval.budgetLamports>=20000&&approval.budgetLamports<=10000000,"Explicit bounded keeper approval required");
 req(actor instanceof PublicKey&&!actor.equals(PublicKey.default)&&manifest?.deployment?.elfSha===(multivenue?MULTIVENUE_ELF_SHA:HYBRID_ELF_SHA)&&Array.isArray(manifest.allowedOwners)&&Array.isArray(manifest.markets)&&manifest.markets.length>=1&&manifest.markets.length<=(multivenue?256:4),"Reviewed keeper configuration required");
 req(actor.toBase58()!==manifest.deployment.authority&&!manifest.allowedOwners.includes(actor.toBase58())&&manifest.markets.every(m=>!actor.equals(m.primary.publisher)&&(!m.secondary||!actor.equals(m.secondary.publisher))),"Dedicated keeper signer required");
 req(typeof sendExact==="function"&&typeof connectionFor==="function"&&typeof assertArmed==="function"&&typeof signWire==="function","Trusted execution dependencies required");
 const approvedHash=configHash(manifest,actor,approval),lease=Object.freeze({...approval});
 const pin=Object.freeze({...manifest.deployment});
 const armed=()=>{req(now()<lease.expiresAt&&assertArmed()===true&&configHash(manifest,actor,lease)===approvedHash,"Keeper execution disarmed");};
 if(createJournal)armed();
 const journal=openKeeperJournal({path:journalPath,approvalHash:approvedHash,budgetLamports:lease.budgetLamports,create:createJournal});
 let busy=false,closed=false;
 const ensureOpen=()=>req(!closed,"Keeper execution closed");
 async function onSimulated(entry){
  entry.signal.throwIfAborted();armed();
  req(entry.wire instanceof Uint8Array&&entry.signature instanceof Uint8Array&&entry.signature.length===64,"Exact signed packet required");
  const signature=base58(entry.signature);
  // Verify again AFTER simulation. Upgrade freeze must hold throughout the
  // approved window; this read alone cannot prevent an authority race.
  await verifyPin(entry.connection,pin);
  const height=await entry.connection.getBlockHeight({commitment:"confirmed",minContextSlot:entry.context});
  req(safe(height)&&height<=entry.height,"Keeper packet expired before send");
  entry.signal.throwIfAborted();armed();
  journal.reserve({...entry,signature});
  // Durable PENDING is committed before entering the sender. Never resend,
  // even if the process exits before the RPC response is received.
  try{
   const returned=await sendExact(Uint8Array.from(entry.wire),{skipPreflight:false,preflightCommitment:"confirmed",maxRetries:0,minContextSlot:entry.context},entry.signal);
   return {signature,state:returned===signature?"PENDING":"PENDING_UNKNOWN"};
  }catch{return {signature,state:"PENDING_UNKNOWN"};}
 }
 let keeper;
 try{keeper=(multivenue?createHybridMultivenueKeeperExecutionRuntime:createHybridKeeperRuntime)({manifest,idlBytes,actor,signWire,connectionFor,maxTasks:1,onSimulated});}
 catch(e){journal.close();throw e;}
 async function reconcile(row,signal){
  const connection=connectionFor(signal);
  req(await connection.getGenesisHash()===GENESIS,"Keeper reconciliation wrong cluster");
  signal.throwIfAborted();
  const result=await connection.getSignatureStatuses([row.signature],{searchTransactionHistory:true});
  signal.throwIfAborted();
  req(safe(result?.context?.slot)&&result.context.slot>=row.context&&Array.isArray(result.value)&&result.value.length===1,"Invalid reconciliation context");
  const status=result.value[0];
  if(status!==null){
   req(status&&safe(status.slot)&&status.slot>=row.context&&Object.hasOwn(status,"err")&&(status.err===null||typeof status.err==="object"||typeof status.err==="string"),"Invalid transaction status");
   if(status.confirmationStatus==="finalized"&&status.confirmations===null)return journal.finalize(row.signature,{slot:status.slot,failed:status.err!==null});
   return {signature:row.signature,state:"PENDING"};
  }
  const height=await connection.getBlockHeight({commitment:"finalized",minContextSlot:row.context});signal.throwIfAborted();
  req(safe(height),"Invalid finalized block height");
  // Null history is not proof of nonexecution, even after blockhash expiry.
  // Preserve reservation and block new sends until a trusted finalized receipt
  // is available or a separately reviewed manual recovery is carried out.
  return {signature:row.signature,state:height>row.height?"EXPIRED_UNRESOLVED":"PENDING_UNKNOWN"};
 }
 return Object.freeze({
  status(){ensureOpen();return journal.status();},
  async tick({signal=AbortSignal.timeout(18000)}={}){
   ensureOpen();req(!busy,"Keeper execution busy");busy=true;
   const bounded=AbortSignal.any([signal,AbortSignal.timeout(18000)]);
   try{
    bounded.throwIfAborted();
    const state=journal.status();
    // Reconcile even after expiry or disarming; never send in this tick.
    if(state.pending)return {reconciliation:await reconcile(state.pending,bounded),executionAuthorized:false};
    armed();
    req(state.reserved+20000<=lease.budgetLamports,"Persistent keeper budget exhausted");
    const report=await keeper.tick({signal:bounded});
    return {...report,executionAuthorized:false};
   }finally{busy=false;}
  },
  close(){ensureOpen();req(!busy,"Keeper execution busy");closed=true;journal.close();}
 });
}
