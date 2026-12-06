// Durable one-shot governance submission and read-only finality reconciliation.
import {createHash} from 'node:crypto';
const req=(v,m)=>{if(!v)throw Error(m)},safe=n=>Number.isSafeInteger(n)&&n>0;
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x)&&!/^0+$/.test(x);
const sig=x=>typeof x==='string'&&/^[1-9A-HJ-NP-Za-km-z]{64,88}$/.test(x);
const json=JSON.stringify,sha=x=>createHash('sha256').update(x).digest('hex');
export function validateGovernanceIntent(i){
 req(i?.version===1&&hex(i.priorHash)&&hex(i.permitId)&&hex(i.messageSha)&&sig(i.signature)&&safe(i.context)&&safe(i.height)&&safe(i.fee)&&i.fee<=20000,'Invalid governance intent');
 const e=i.evidence;
 req(e?.kind==='DARDO_CLAUDIA_DEVNET_POLICY_RENEWAL_V1'&&e.mint==='2j5SaS7xy776qCBpyPQbZjyQSAtKiFgrwjfErthnW2ZM'&&e.devnetOnly===true&&e.economicPolicyApproved===false&&hex(e.previousDigest)&&hex(i.digest)&&i.digest!==e.previousDigest&&sha(json(e))===i.digest,'Invalid governance evidence');
 req(/^[1-9][0-9]{0,19}$/.test(e.previousExpiry)&&/^[1-9][0-9]{0,19}$/.test(e.newExpiry)&&BigInt(e.newExpiry)>BigInt(e.previousExpiry)&&safe(e.context)&&i.context>=e.context,'Invalid governance expiry or context');
 return i;
}
function ensureTable(db){db.exec('CREATE TABLE IF NOT EXISTS local_governance_renewals(prior_hash TEXT PRIMARY KEY, intent_json TEXT NOT NULL, receipt_json TEXT)');}
export function readGovernanceIntent(db,priorHash){
 if(!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='local_governance_renewals'").get())return null;
 const row=db.prepare('SELECT intent_json,receipt_json FROM local_governance_renewals WHERE prior_hash=?').get(priorHash);
 if(!row)return null;
 const intent=validateGovernanceIntent(JSON.parse(row.intent_json));req(intent.priorHash===priorHash,'Governance journal identity mismatch');
 return {intent,receipt:row.receipt_json===null?null:JSON.parse(row.receipt_json)};
}
export async function submitGovernanceOnce({db,intent,assertArmed,send}){
 validateGovernanceIntent(intent);req(assertArmed()===true,'Governance disarmed');
 db.exec('BEGIN IMMEDIATE');
 try{
  req(db.prepare('SELECT hash FROM config').get()?.hash===intent.priorHash,'Oracle config changed');
  const permit=db.prepare('SELECT permit_json FROM local_warmup_permits WHERE prior_hash=?').get(intent.priorHash);
  req(permit&&JSON.parse(permit.permit_json).id===intent.permitId,'Warmup permit mismatch');
  ensureTable(db);req(!readGovernanceIntent(db,intent.priorHash),'Governance intent already recorded; reconcile only');
  db.prepare('INSERT INTO local_governance_renewals VALUES(?,?,NULL)').run(intent.priorHash,json(intent));
  db.exec('COMMIT');
 }catch(e){db.exec('ROLLBACK');throw e;}
 // A crash, timeout, or disarm after recording is intentionally ambiguous.
 // Never retry this send; the recorded signature is the sole recovery identity.
 if(assertArmed()!==true)return {state:'recorded-not-sent',signature:intent.signature};
 try{const signature=await send();return {state:signature===intent.signature?'submitted':'submission-unknown',signature:intent.signature};}
 catch{return {state:'submission-unknown',signature:intent.signature};}
}
export async function reconcileGovernanceIntent({db,priorHash,connection,verifyPolicy}){
 const row=readGovernanceIntent(db,priorHash);req(row,'Governance intent missing');const i=row.intent;
 const r=await connection.getSignatureStatuses([i.signature],{searchTransactionHistory:true});
 req(safe(r?.context?.slot)&&r.context.slot>=i.context&&r.value?.length===1,'Governance receipt context');
 const s=r.value[0];
 if(!s||s.confirmationStatus!=='finalized'||s.confirmations!==null)return {state:'pending',signature:i.signature};
 req(safe(s.slot)&&s.slot>=i.context&&s.err===null,'Governance transaction failed; preserve intent');
 const tx=await connection.getTransaction(i.signature,{commitment:'finalized',maxSupportedTransactionVersion:0});
 req(tx?.slot===s.slot&&tx.meta?.err===null&&tx.meta.fee===i.fee&&tx.transaction?.signatures?.[0]===i.signature&&sha(Buffer.from(tx.transaction.message.serialize()))===i.messageSha,'Governance finalized receipt mismatch');
 const policy=await verifyPolicy(i,s.slot);
 req(safe(policy?.context)&&policy.context>=s.slot&&policy.evidenceHash===i.digest&&policy.expiresAtSlot===i.evidence.newExpiry&&policy.termsMatch===true,'Governance finalized policy mismatch');
 const receipt={signature:i.signature,slot:s.slot,fee:i.fee,messageSha:i.messageSha,digest:i.digest,expiresAtSlot:i.evidence.newExpiry,executionAuthorized:false};
 db.exec('BEGIN IMMEDIATE');
 try{
  const current=readGovernanceIntent(db,priorHash);req(current&&json(current.intent)===json(i),'Governance intent changed');
  if(current.receipt)req(json(current.receipt)===json(receipt),'Governance receipt changed');
  else req(db.prepare('UPDATE local_governance_renewals SET receipt_json=? WHERE prior_hash=? AND receipt_json IS NULL').run(json(receipt),priorHash).changes===1,'Governance receipt write failed');
  db.exec('COMMIT');
 }catch(e){db.exec('ROLLBACK');throw e;}
 return {state:'finalized',receipt};
}
