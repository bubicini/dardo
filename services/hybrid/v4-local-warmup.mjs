// Separate oracle-only permit. The expired owner and keeper approvals remain unchanged.
import {createHash} from 'node:crypto';
import {CLAUDIA_PILOT_MINT} from './v4-single-market-scope.mjs';
export const WARMUP_MS=480000, WARMUP_WRITES=100, TRADING_RESERVE_WRITES=372;
const req=(x,m)=>{if(!x)throw Error(m)},safe=n=>Number.isSafeInteger(n)&&n>=0;
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x)&&!/^0+$/.test(x);
const json=JSON.stringify,hash=x=>createHash('sha256').update(json(x)).digest('hex');
export function warmupPermit({previous,priorHash,baseline,issuedAt,oracleBalance,creditBaseline,id}){
 req(previous?.mode==='devnet-test-sol-only'&&previous.acknowledgesUnverifiedEconomics===true&&previous.pilotMint===CLAUDIA_PILOT_MINT&&safe(previous.expiresAt)&&safe(issuedAt)&&previous.expiresAt<=issuedAt&&hex(previous.ownerApprovalId)&&hex(previous.manifestSha)&&hex(priorHash)&&hex(id),'Expired scoped approval required');
 req(safe(baseline?.attempts)&&baseline.fees===baseline.attempts*10000&&safe(previous.maxWrites)&&previous.maxWrites<=4000&&previous.budgetLamports===previous.maxWrites*10000&&baseline.attempts+WARMUP_WRITES+TRADING_RESERVE_WRITES<=previous.maxWrites,'Insufficient cumulative warmup and trading budget');
 req(safe(oracleBalance)&&oracleBalance>=20100000+WARMUP_WRITES*10000&&safe(creditBaseline)&&creditBaseline<=10000000,'Insufficient warmup balance or credit baseline');
 const approval={...previous,expiresAt:issuedAt+WARMUP_MS,maxWrites:baseline.attempts+WARMUP_WRITES,budgetLamports:baseline.fees+WARMUP_WRITES*10000,pilotCreditBaseline:creditBaseline};
 return {version:1,mode:'oracle-only',id,priorHash,issuedAt,baseline:{attempts:baseline.attempts,fees:baseline.fees},oracleBalance,creditBaseline,approval};
}
export function validateWarmupPermit(permit,previous,priorHash,now){
 req(permit?.priorHash===priorHash&&safe(now)&&safe(permit.issuedAt)&&now>=permit.issuedAt&&now<permit.issuedAt+WARMUP_MS,'Inactive warmup permit');
 const expected=warmupPermit({previous,priorHash,baseline:permit.baseline,issuedAt:permit.issuedAt,oracleBalance:permit.oracleBalance,creditBaseline:permit.creditBaseline,id:permit.id});
 req(json(expected)===json(permit),'Warmup permit substitution');
 return hash(permit);
}
export function oracleJournalStats(db){return db.prepare('SELECT count(*) attempts,coalesce(sum(fee),0) fees FROM attempts').get();}
function config(db,priorHash){req(db.prepare('SELECT hash FROM config').get()?.hash===priorHash,'Previous oracle journal identity mismatch');}
export function recordWarmupPermit(db,permit,previous,priorHash,now){
 const digest=validateWarmupPermit(permit,previous,priorHash,now);
 db.exec('BEGIN IMMEDIATE');
 try{
  config(db,priorHash);
  req(json(oracleJournalStats(db))===json(permit.baseline),'Oracle baseline changed');
  req(!db.prepare("SELECT 1 FROM attempts WHERE state IN ('PENDING','CONFIRMED','FAILED') AND signature NOT IN (SELECT signature FROM nonexecuted) LIMIT 1").get(),'Unresolved oracle intent');
  db.exec('CREATE TABLE IF NOT EXISTS local_warmup_permits(prior_hash TEXT PRIMARY KEY,permit_hash TEXT NOT NULL,permit_json TEXT NOT NULL)');
  req(!db.prepare('SELECT 1 FROM local_warmup_permits WHERE prior_hash=?').get(priorHash),'Warmup already authorized for this lease');
  db.prepare('INSERT INTO local_warmup_permits VALUES(?,?,?)').run(priorHash,digest,json(permit));
  db.exec('COMMIT');return digest;
 }catch(e){db.exec('ROLLBACK');throw e;}
}
export function assertWarmupPermit(db,permit,previous,priorHash,now){
 const digest=validateWarmupPermit(permit,previous,priorHash,now);config(db,priorHash);
 const r=db.prepare('SELECT permit_hash,permit_json FROM local_warmup_permits WHERE prior_hash=?').get(priorHash),s=oracleJournalStats(db);
 req(r?.permit_hash===digest&&r.permit_json===json(permit),'Warmup permit not durably authorized');
 req(s.attempts>=permit.baseline.attempts&&s.attempts<=permit.approval.maxWrites&&s.fees===s.attempts*10000,'Warmup journal budget mismatch');
 return true;
}
