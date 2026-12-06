// Private owner submission composition. Never auto-mounted. No signer loader,
// no browser RPC, no sendAndSign, no default live approval. The gateway has
// already consumed a purpose-bound review, checked exact signature and simulated.
import {DatabaseSync} from "node:sqlite";
import {lstatSync,openSync,closeSync,constants} from "node:fs";
import {dirname,isAbsolute} from "node:path";
import {createHash} from "node:crypto";
import {utils} from "@coral-xyz/anchor";
import {verifyHybridDeployment,verifyHybridMultivenueDeployment,HYBRID_ELF_SHA} from "./review-gateway.mjs";
import {MULTIVENUE_ELF_SHA} from "../../packages/sdk/hybrid-risk-v2.ts";
import {isHybridMultivenueManifest} from "./manifest.mjs";
const req=(x,m)=>{if(!x)throw Error(m)};
const key=v=>typeof v==="string"&&/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(v);
const sig=v=>typeof v==="string"&&/^[1-9A-HJ-NP-Za-km-z]{64,88}$/.test(v);
const hex=(v,n)=>typeof v==="string"&&v.length===n&&/^[0-9a-f]+$/.test(v);
const safe=n=>Number.isSafeInteger(n)&&n>=0;
const GENESIS="EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG";
export function openOwnerSubmission(options){return openSubmission(options,false);}
export function openMultivenueOwnerSubmission(options){
 req(options&&isHybridMultivenueManifest(options.manifest)&&typeof options.assertOpeningReady==="function","Explicit multivenue submission manifest required");
 const {manifest,...rest}=options;
 return openSubmission({...rest,allowedOwners:manifest.allowedOwners,deploymentPin:manifest.deployment,marketMints:manifest.markets.map(m=>m.mint.toBase58()),marketPins:manifest.markets.map(m=>JSON.stringify(m,(_,v)=>typeof v==="bigint"?String(v):v)).sort()},true);
}
function openSubmission({path,create=false,approval,allowedOwners,deploymentPin,sendExact,assertArmed,assertOpeningReady,marketMints,marketPins,now=Date.now},multivenue){
 const verifyPin=multivenue?verifyHybridMultivenueDeployment:verifyHybridDeployment;
 const markets=multivenue?new Set(marketMints):null;
 req(approval&&hex(approval.id,64)&&safe(approval.expiresAt)&&approval.expiresAt<=now()+3600000&&Number.isInteger(approval.maxAttempts)&&approval.maxAttempts>=1&&approval.maxAttempts<=64,"Bounded owner submission approval required");
 req(Array.isArray(allowedOwners)&&allowedOwners.length>=1&&allowedOwners.length<=64&&allowedOwners.every(key)&&new Set(allowedOwners).size===allowedOwners.length,"Owner submission allowlist required");
 req(deploymentPin?.elfSha===(multivenue?MULTIVENUE_ELF_SHA:HYBRID_ELF_SHA)&&typeof sendExact==="function"&&typeof assertArmed==="function","Private submission dependencies required");
 const pin=Object.freeze({...deploymentPin}),lease=Object.freeze({...approval}),owners=new Set(allowedOwners);
 const policy=createHash("sha256").update(JSON.stringify({id:lease.id,expiresAt:lease.expiresAt,maxAttempts:lease.maxAttempts,owners:[...owners].sort(),pin,...(multivenue?{revision:4,markets:[...markets].sort(),marketPins}: {})})).digest("hex");
 const armed=()=>req(now()<lease.expiresAt&&assertArmed()===true,"Owner submission disarmed");
 req(typeof path==="string"&&isAbsolute(path),"Absolute private owner journal required");
 const dir=lstatSync(dirname(path)),uid=process.getuid?.();
 req(dir.isDirectory()&&(dir.mode&0o077)===0&&(uid===undefined||dir.uid===uid),"Private owner journal directory required");
 if(create){armed();const fd=openSync(path,constants.O_WRONLY|constants.O_CREAT|constants.O_EXCL|constants.O_NOFOLLOW,0o600);closeSync(fd);}
 const file=lstatSync(path);req(file.isFile()&&(file.mode&0o077)===0&&(uid===undefined||file.uid===uid),"Private owner journal file required");
 const db=new DatabaseSync(path);
 try{
  db.exec("PRAGMA busy_timeout=1000; PRAGMA journal_mode=DELETE; PRAGMA synchronous=FULL;");
  if(create){db.exec("CREATE TABLE policy (hash TEXT NOT NULL); CREATE TABLE receipts (review TEXT PRIMARY KEY, signature TEXT UNIQUE NOT NULL, owner TEXT NOT NULL, mint TEXT NOT NULL, digest TEXT NOT NULL, context INTEGER NOT NULL, height INTEGER NOT NULL, fee INTEGER NOT NULL, state TEXT NOT NULL CHECK(state IN ('PENDING','FINALIZED_OK','FINALIZED_ERR')), slot INTEGER); CREATE UNIQUE INDEX one_pending_owner ON receipts(owner) WHERE state='PENDING';");db.prepare("INSERT INTO policy VALUES(?)").run(policy);}
  req(db.prepare("SELECT hash FROM policy").get()?.hash===policy,"Owner journal policy mismatch");
 }catch(e){db.close();throw e;}
 const atomic=fn=>{db.exec("BEGIN IMMEDIATE");try{const r=fn();db.exec("COMMIT");return r;}catch(e){db.exec("ROLLBACK");throw e;}};
 const publicRow=r=>({reviewId:r.review,signature:r.signature,owner:r.owner,mint:r.mint,state:r.state,...(r.slot===null?{}:{slot:r.slot})});
 const pending=owner=>db.prepare("SELECT * FROM receipts WHERE owner=? AND state='PENDING'").get(owner);
 function assertReady(owner){armed();req(owners.has(owner),"Owner not approved");req(!pending(owner),"Owner transaction unresolved");req(db.prepare("SELECT count(*) AS n FROM receipts").get().n<lease.maxAttempts,"Owner submission attempt budget exhausted");}
 async function submitReviewed(e){
  e.signal?.throwIfAborted();assertReady(e.owner);
  req(key(e.mint)&&hex(e.reviewId,48)&&hex(e.digest,64)&&safe(e.context)&&safe(e.lastValidBlockHeight)&&safe(e.deadline)&&now()<e.deadline&&safe(e.networkFee)&&e.networkFee>0&&e.networkFee<=(multivenue?50000:20000)&&e.wire instanceof Uint8Array&&e.wire.length<=1232&&e.signature instanceof Uint8Array&&e.signature.length===64,"Invalid reviewed submission");
  req(!multivenue||markets.has(e.mint),"Owner market not approved");
  req(JSON.stringify(e.pin)===JSON.stringify(pin),"Owner deployment pin changed");
  const signature=utils.bytes.bs58.encode(e.signature);
  req(sig(signature),"Invalid reviewed signature");
  await verifyPin(e.connection,pin);
  const height=await e.connection.getBlockHeight({commitment:"confirmed",minContextSlot:e.context});
  req(safe(height)&&height<=e.lastValidBlockHeight&&now()<e.deadline,"Owner review expired before send");
  e.signal?.throwIfAborted();
  atomic(()=>{
   assertReady(e.owner);
   if(assertOpeningReady&&e.opensExposure===true){req((multivenue?assertOpeningReady(e.mint,e.evidenceHash):assertOpeningReady())===true,"Pilot workers not ready");req(db.prepare("SELECT count(*) AS n FROM receipts").get().n<lease.maxAttempts-4,"Keep four attempts available for exits");}
   db.prepare("INSERT INTO receipts VALUES(?,?,?,?,?,?,?,?,'PENDING',NULL)").run(e.reviewId,signature,e.owner,e.mint,e.digest,e.context,e.lastValidBlockHeight,e.networkFee);
  });
  // The intent is durable before the one allowed transport call. Lost
  // response, restart, and mismatched signature all remain unresolved.
  try{
   const returned=await sendExact(Uint8Array.from(e.wire),{skipPreflight:false,preflightCommitment:"confirmed",maxRetries:0,minContextSlot:e.context},e.signal);
   return {reviewId:e.reviewId,signature,owner:e.owner,mint:e.mint,state:returned===signature?"PENDING":"PENDING_UNKNOWN"};
  }catch{return {reviewId:e.reviewId,signature,owner:e.owner,mint:e.mint,state:"PENDING_UNKNOWN"};}
 }
 async function receipt(owner,reviewId,connection){
  req(owners.has(owner)&&hex(reviewId,48),"Owner receipt scope");
  const row=db.prepare("SELECT * FROM receipts WHERE review=? AND owner=?").get(reviewId,owner);
  req(row,"Owner receipt unavailable");
  if(row.state!=="PENDING")return publicRow(row);
  req(await connection.getGenesisHash()===GENESIS,"Receipt wrong cluster");
  const r=await connection.getSignatureStatuses([row.signature],{searchTransactionHistory:true});
  req(safe(r?.context?.slot)&&r.context.slot>=row.context&&Array.isArray(r.value)&&r.value.length===1,"Receipt context unavailable");
  const status=r.value[0];
  if(status?.confirmationStatus==="finalized"&&status.confirmations===null){
   req(safe(status.slot)&&status.slot>=row.context&&Object.hasOwn(status,"err")&&(status.err===null||typeof status.err==="object"||typeof status.err==="string"),"Invalid finalized receipt");
   atomic(()=>{db.prepare("UPDATE receipts SET state=?,slot=? WHERE review=? AND state='PENDING'").run(status.err===null?"FINALIZED_OK":"FINALIZED_ERR",status.slot,row.review);});
   return publicRow(db.prepare("SELECT * FROM receipts WHERE review=?").get(row.review));
  }
  if(status===null){
   const height=await connection.getBlockHeight({commitment:"finalized",minContextSlot:row.context});req(safe(height),"Receipt height unavailable");
   return {...publicRow(row),state:height>row.height?"EXPIRED_UNRESOLVED":"PENDING_UNKNOWN"};
  }
  return publicRow(row);
 }
 return Object.freeze({assertReady,submitReviewed,receipt,hasReceipt:(owner,id)=>{req(owners.has(owner)&&hex(id,48),"Owner receipt scope");return Boolean(db.prepare("SELECT 1 FROM receipts WHERE review=?").get(id));},pending:owner=>{req(owners.has(owner),"Owner receipt scope");const row=pending(owner);return row?publicRow(row):null;},close:()=>db.close()});
}
