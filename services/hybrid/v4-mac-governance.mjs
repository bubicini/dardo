// Mac stage governance: one simulated Devnet renewal, then finalized proof.
// Does not issue a trading lease or modify the expired approval files.
import {DatabaseSync} from 'node:sqlite';
import {lstatSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import {Keypair,PublicKey,SystemProgram,VersionedTransaction} from '@solana/web3.js';
import {utils} from '@coral-xyz/anchor';
import {APPROVED} from '../deploy/manifest.mjs';
import {marketAddresses} from '../deploy/multivenue-provision.mjs';
import {HYBRID_PROGRAM_ID} from '../../packages/sdk/hybrid.ts';
import {decodeSingleSourceTail} from '../../packages/sdk/hybrid-risk-v2.ts';
import {CLAUDIA_PILOT_MINT} from './v4-single-market-scope.mjs';
import {CLAUDIA_REVIEWED_LIMITS,CLAUDIA_STRESS_POSITION,CLAUDIA_STRESS_GROSS} from './v4-claudia-renewal-terms.mjs';
import {buildClaudiaPolicyRenewal} from './v4-claudia-renewal-instruction.mjs';
import {submitGovernanceOnce,reconcileGovernanceIntent,readGovernanceIntent} from './v4-governance-intent.mjs';
import {assertWarmupPermit} from './v4-local-warmup.mjs';
import {parseHybridMultivenueManifest} from './manifest.mjs';
import {parseMultivenueOracleApproval,sha256} from './multivenue-oracle-policy.mjs';
import {candidateMultivenueCoder,readHybridSnapshot,discoverHybridCandidates} from './snapshot.mjs';
import {verifyHybridMultivenueDeployment} from './review-gateway.mjs';
import {stageFence} from './v4-mac-warmup.mjs';
import {helius,requireCluster,pause} from '../live/runtime.mjs';
import {configuredGovernor} from '../market-data/governor.mjs';
const req=(x,m)=>{if(!x)throw Error(m)},safe=n=>Number.isSafeInteger(n)&&n>0;
const json=v=>JSON.stringify(v,(_,x)=>typeof x==='bigint'?String(x):x);
const emit=(kind,v)=>console.log(json({kind,...v}));
function privateFile(path){const s=lstatSync(path);req(s.isFile()&&s.uid===process.getuid()&&(s.mode&511)===384,'Private governance artifact required');return path;}
function openJournal(root){const db=new DatabaseSync(privateFile(join(root,'oracle.sqlite')));try{req(db.prepare('PRAGMA journal_mode').get().journal_mode==='delete','Rollback journal required');db.exec('PRAGMA busy_timeout=1000; PRAGMA synchronous=FULL;');return db;}catch(e){db.close();throw e;}}
export function governanceKeys(material){
 req(material&&Object.keys(material).sort().join(',')==='admin,risk','Two explicit governance keys required');
 const keys={};
 for(const role of ['admin','risk']){
  const raw=material[role];req(Array.isArray(raw)&&raw.length===64&&raw.every(x=>Number.isInteger(x)&&x>=0&&x<=255),'Invalid governance key encoding');
  try{keys[role]=Keypair.fromSecretKey(Uint8Array.from(raw));}catch{throw Error('Invalid governance key material');}
  raw.fill(0);req(String(keys[role].publicKey)===APPROVED[role],'Unexpected governance key identity');
 }
 return keys;
}
export async function checkGovernanceFunding(p,keys){
 req(p.unchanged()&&keys?.admin?.publicKey?.toBase58()===APPROVED.admin&&keys?.risk?.publicKey?.toBase58()===APPROVED.risk,'Governance identity mismatch');
 const c=p.connection,a=marketAddresses(CLAUDIA_PILOT_MINT),pin=await verifyHybridMultivenueDeployment(c,p.manifest.deployment);
 const r=await c.getMultipleAccountsInfoAndContext([a.config,keys.admin.publicKey,keys.risk.publicKey],{commitment:'finalized',minContextSlot:pin.context});
 req(safe(r.context.slot)&&r.context.slot>=pin.context&&r.value.length===3,'Governance balance context');
 const [cfg,admin,risk]=r.value;
 req(cfg?.owner.equals(HYBRID_PROGRAM_ID)&&!cfg.executable&&cfg.data.length===74,'Governance configuration identity');
 const config=p.coder.decode('globalConfig',cfg.data);
 req(config.admin.equals(keys.admin.publicKey)&&config.riskAuthority.equals(keys.risk.publicKey)&&config.maxLeverage===100,'Governance configuration mismatch');
 const accountStatus=x=>x===null?'missing':x?.owner.equals(SystemProgram.programId)&&!x.executable&&x.data.length===0&&Number.isSafeInteger(x.lamports)&&x.lamports>=0?'system-wallet':'unexpected-account';
 const adminStatus=accountStatus(admin),riskStatus=accountStatus(risk);
 const adminBalance=adminStatus==='system-wallet'?admin.lamports:adminStatus==='missing'?0:null;
 const riskBalance=riskStatus==='system-wallet'?risk.lamports:riskStatus==='missing'?0:null;
 emit('DARDO_V4_GOVERNANCE_FUNDING',{network:'devnet',context:r.context.slot,admin:{address:APPROVED.admin,status:adminStatus,lamports:adminBalance,requiredLamports:30020000,deficitLamports:adminBalance===null?null:Math.max(0,30020000-adminBalance)},risk:{address:APPROVED.risk,status:riskStatus,lamports:riskBalance,paysFee:false},chainWrites:0});
 req(adminStatus!=='unexpected-account'&&riskStatus!=='unexpected-account','Governance wallet identity invalid');
 req(adminStatus==='system-wallet'&&adminBalance>=30020000,'Admin Devnet fee headroom required');
 req(riskStatus==='system-wallet','Risk Devnet wallet account missing');
 return {adminBalance:admin.lamports,riskBalance:risk.lamports,maximumGovernanceFeeLamports:20000,executionAuthorized:false};
}
export function verifiedPolicyReader(connection,manifest,coder){
 return async (i,slot)=>{
  const pin=await verifyHybridMultivenueDeployment(connection,manifest.deployment,slot),a=marketAddresses(CLAUDIA_PILOT_MINT);
  const r=await connection.getMultipleAccountsInfoAndContext([a.policy,a.bucket],{commitment:'finalized',minContextSlot:pin.context});
  req(safe(r.context.slot)&&r.context.slot>=pin.context&&r.value.length===2,'Final policy context');
  const [p,b]=r.value;req(p?.owner.equals(HYBRID_PROGRAM_ID)&&!p.executable&&p.data.length===166&&b?.owner.equals(HYBRID_PROGRAM_ID)&&!b.executable&&b.data.length===147,'Final policy account identity');
  const policy=coder.decode('hybridRiskPolicy',Buffer.from(p.data).subarray(0,102)),bucket=coder.decode('hybridMarketBucket',b.data);
  const tail=decodeSingleSourceTail(p.data,CLAUDIA_REVIEWED_LIMITS,BigInt(r.context.slot));
  const termsMatch=policy.bucket.equals(a.bucket)&&bucket.market.equals(a.market)&&bucket.master.equals(a.master)&&bucket.active===true&&Object.entries(CLAUDIA_REVIEWED_LIMITS).every(([k,v])=>String(policy.limits[k])===String(v))&&tail.stressPositionNotional===CLAUDIA_STRESS_POSITION&&tail.stressGrossOi===CLAUDIA_STRESS_GROSS;
  return {context:r.context.slot,evidenceHash:tail.evidenceHash,expiresAtSlot:String(tail.expiresAtSlot),termsMatch};
 };
}
export async function renewClaudiaGovernance({prepared:p,permit,assertArmed},keys){
 const c=p.connection,db=openJournal(p.root),registry=p.manifest.markets.find(m=>String(m.mint)===CLAUDIA_PILOT_MINT),approved=p.previous.markets.find(m=>m.mint===CLAUDIA_PILOT_MINT);
 const armed=()=>assertArmed()===true&&p.unchanged()&&assertWarmupPermit(db,permit,p.previous,p.priorHash,Date.now())===true;
 try{
  req(!readGovernanceIntent(db,p.priorHash)&&armed(),'Governance intent already present or disarmed');
  const funding=await checkGovernanceFunding(p,keys);
  // Fresh reads may be retried before signing, never after a durable intent.
  let built,block;
  for(let n=0;n<6&&!built;n++){
   req(armed()&&permit.approval.expiresAt-Date.now()>=45000,'Insufficient remaining warmup time for governance');
   try{
    const pin=await verifyHybridMultivenueDeployment(c,p.manifest.deployment);
    const found=await discoverHybridCandidates({connection:c,coder:p.coder,registry,minContextSlot:pin.context});
    const snapshot=await readHybridSnapshot({connection:c,coder:p.coder,rents:p.rents,registry,...found,minContextSlot:Math.max(pin.context,found.minContextSlot??0)});
    block=await c.getLatestBlockhashAndContext({commitment:'confirmed',minContextSlot:snapshot.context});
    req(safe(block.context.slot)&&block.context.slot>=snapshot.context&&safe(block.value.lastValidBlockHeight),'Governance blockhash context');
    built=await buildClaudiaPolicyRenewal({idlBytes:p.idlBytes,snapshot,registry,approved,deploymentSha:p.manifest.deployment.elfSha,blockhash:block.value.blockhash});
   }catch(e){if(n===5)throw e;await pause(1000);}
  }
  req(built&&armed(),'Governance disarmed');
  const tx=built.tx,fee=await c.getFeeForMessage(tx.compileMessage(),'confirmed');
  req(safe(fee.context.slot)&&fee.context.slot>=block.context.slot&&safe(fee.value)&&fee.value<=20000&&funding.adminBalance>=30000000+fee.value,'Governance fee bound');
  req(armed(),'Governance disarmed');tx.sign(keys.admin,keys.risk);req(tx.verifySignatures()&&sha256(tx.serializeMessage())===built.messageSha,'Governance signature mismatch');
  const wire=tx.serialize(),signature=utils.bytes.bs58.encode(tx.signature),sim=await c.simulateTransaction(VersionedTransaction.deserialize(wire),{sigVerify:true,replaceRecentBlockhash:false,commitment:'confirmed',minContextSlot:fee.context.slot});
  req(safe(sim.context.slot)&&sim.context.slot>=fee.context.slot&&sim.value.err===null,'Governance simulation rejected');
  const height=await c.getBlockHeight({commitment:'confirmed',minContextSlot:sim.context.slot});
  req(safe(height)&&height<=block.value.lastValidBlockHeight&&armed(),'Governance packet expired or disarmed');
  const intent={version:1,priorHash:p.priorHash,permitId:permit.id,signature,messageSha:built.messageSha,digest:built.offer.digest,context:sim.context.slot,height:block.value.lastValidBlockHeight,fee:fee.value,evidence:JSON.parse(json(built.offer.evidence))};
  const sent=await submitGovernanceOnce({db,intent,assertArmed:armed,send:()=>c.sendRawTransaction(wire,{skipPreflight:false,maxRetries:0,preflightCommitment:'confirmed',minContextSlot:sim.context.slot})});
  emit('DARDO_V4_MAC_GOVERNANCE_INTENT',{...sent,digest:intent.digest,expiresAtSlot:intent.evidence.newExpiry,fee:intent.fee,executionAuthorized:false});
  const verifyPolicy=verifiedPolicyReader(c,p.manifest,p.coder);
  for(let n=0;n<20;n++){
   const r=await reconcileGovernanceIntent({db,priorHash:p.priorHash,connection:c,verifyPolicy});
   if(r.state==='finalized'){emit('DARDO_V4_MAC_GOVERNANCE_FINALIZED',r.receipt);return r.receipt;}
   if(n<19)await pause(1250);
  }
  throw Error('Governance receipt unresolved; reconcile only');
 }finally{db.close();}
}
// Restart-safe receipt recovery, no signer and no send. The old lease remains expired.
export async function reconcileMacGovernance(root){
 stageFence(root);const bytes=n=>readFileSync(privateFile(join(root,n))),mb=bytes('manifest.json'),manifestSha=sha256(mb),manifest=parseHybridMultivenueManifest(JSON.parse(mb)),coder=candidateMultivenueCoder(bytes('adaptive_perps.json'));
 const old=JSON.parse(bytes('operational-plan.json')),previous=parseMultivenueOracleApproval(old.oracle,manifest,manifestSha,old.owner.id,old.oracle.expiresAt-1);
 req(old.owner.expiresAt<=Date.now()&&['owner','keeper','oracle'].every(role=>bytes(role+'-approval.json').equals(Buffer.from(json(old[role])))),'Expired matching plan required');
 const priorHash=sha256(json({approval:previous,actor:APPROVED.oracle,deployment:manifest.deployment})),db=openJournal(root);
 let governor;
 try{
  req(db.prepare('SELECT hash FROM config').get()?.hash===priorHash,'Oracle journal identity mismatch');
  const row=readGovernanceIntent(db,priorHash),p=previous.markets.find(m=>m.mint===CLAUDIA_PILOT_MINT);
  req(row&&row.intent.evidence.previousDigest===p.evidenceHash&&row.intent.evidence.pool===p.pool&&row.intent.evidence.program===p.program&&row.intent.evidence.payloadSha===p.payloadSha&&row.intent.evidence.deploymentSha===manifest.deployment.elfSha,'Governance intent scope mismatch');
  governor=configuredGovernor();const b=governor?.status();req(b?.active&&b.remaining>=110000,'Governance reconciliation credit headroom required');
  const rpc=helius('devnet');await requireCluster(rpc);
  const r=await reconcileGovernanceIntent({db,priorHash,connection:rpc.connection,verifyPolicy:verifiedPolicyReader(rpc.connection,manifest,coder)});
  emit('DARDO_V4_MAC_GOVERNANCE_RECONCILED',{...r,executionAuthorized:false,chainWrites:0});
  return r;
 }finally{db.close();governor?.close();}
}
