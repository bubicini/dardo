// Persistent single-flight keeper journal. Only local private operator storage.
// Never store private keys or signed packets. Unknown outcomes block all sends.
// A fresh journal or deleted database is NOT a valid recovery mechanism.
import {DatabaseSync} from "node:sqlite";
import {lstatSync,openSync,closeSync,constants} from "node:fs";
import {dirname,isAbsolute} from "node:path";
const req=(v,m)=>{if(!v)throw Error(m)};
const hex=v=>typeof v==="string"&&/^[0-9a-f]{64}$/.test(v);
const key=v=>typeof v==="string"&&/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(v);
const sig=v=>typeof v==="string"&&/^[1-9A-HJ-NP-Za-km-z]{64,88}$/.test(v);
const safe=v=>Number.isSafeInteger(v)&&v>=0;
function privatePath(path,create){
 req(typeof path==="string"&&isAbsolute(path),"Absolute keeper journal required");
 const uid=process.getuid?.(),dir=lstatSync(dirname(path));
 req(dir.isDirectory()&&(dir.mode&0o077)===0&&(uid===undefined||dir.uid===uid),"Private journal directory required");
 if(create){const fd=openSync(path,constants.O_WRONLY|constants.O_CREAT|constants.O_EXCL|constants.O_NOFOLLOW,0o600);closeSync(fd);}
 const f=lstatSync(path);
 req(f.isFile()&&(f.mode&0o077)===0&&(uid===undefined||f.uid===uid),"Private journal file required");
}
export function openKeeperJournal({path,approvalHash,budgetLamports,create=false}){
 req(hex(approvalHash)&&safe(budgetLamports)&&budgetLamports>=20000&&budgetLamports<=10000000,"Invalid journal approval");
 privatePath(path,create);
 const db=new DatabaseSync(path);
 try{
  db.exec("PRAGMA busy_timeout=1000; PRAGMA journal_mode=DELETE; PRAGMA synchronous=FULL;");
  if(create)db.exec("BEGIN IMMEDIATE; CREATE TABLE approval (id INTEGER PRIMARY KEY CHECK(id=1), hash TEXT NOT NULL, budget INTEGER NOT NULL); CREATE TABLE attempts (signature TEXT PRIMARY KEY, target TEXT NOT NULL UNIQUE, mint TEXT NOT NULL, kind TEXT NOT NULL, digest TEXT NOT NULL, context INTEGER NOT NULL, height INTEGER NOT NULL, quote INTEGER NOT NULL, reserved INTEGER NOT NULL, state TEXT NOT NULL CHECK(state IN ('PENDING','FINALIZED_OK','FINALIZED_ERR')), finalized_slot INTEGER); COMMIT;");
  if(create)db.prepare("INSERT INTO approval VALUES(1,?,?)").run(approvalHash,budgetLamports);
  const config=db.prepare("SELECT hash,budget FROM approval WHERE id=1").get();
  req(config&&config.hash===approvalHash&&config.budget===budgetLamports,"Keeper journal approval mismatch");
 }catch(error){db.close();throw error;}
 const atomic=fn=>{db.exec("BEGIN IMMEDIATE");try{const result=fn();db.exec("COMMIT");return result;}catch(e){db.exec("ROLLBACK");throw e;}};
 const pending=()=>db.prepare("SELECT * FROM attempts WHERE state='PENDING'").all();
 const totals=()=>db.prepare("SELECT count(*) AS attempts,coalesce(sum(reserved),0) AS reserved FROM attempts").get();
 return Object.freeze({
  status(){const rows=pending();req(rows.length<=1,"Journal invariant");return {...totals(),pending:rows[0]??null,budgetLamports};},
  reserve(entry){
   req(entry&&sig(entry.signature)&&key(entry.target)&&key(entry.mint)&&["expire","position","pair"].includes(entry.kind)&&hex(entry.digest)&&safe(entry.context)&&safe(entry.height)&&safe(entry.quote)&&entry.quote>0&&entry.quote<=20000,"Invalid journal entry");
   return atomic(()=>{
    req(pending().length===0,"Unresolved keeper transaction");
    req(!db.prepare("SELECT 1 FROM attempts WHERE target=? OR signature=?").get(entry.target,entry.signature),"Keeper target already attempted");
    const reserved=20000; // Charge worst case forever for this approval; no refund/reward credit.
    req(totals().reserved+reserved<=budgetLamports,"Persistent keeper budget exhausted");
    db.prepare("INSERT INTO attempts VALUES(?,?,?,?,?,?,?,?,?,'PENDING',NULL)").run(entry.signature,entry.target,entry.mint,entry.kind,entry.digest,entry.context,entry.height,entry.quote,reserved);
    return {signature:entry.signature,reserved};
   });
  },
  finalize(signature,{slot,failed}){
   req(sig(signature)&&safe(slot)&&typeof failed==="boolean","Invalid finalized receipt");
   return atomic(()=>{
    const row=db.prepare("SELECT * FROM attempts WHERE signature=?").get(signature);
    req(row&&row.state==="PENDING"&&slot>=row.context,"Invalid journal reconciliation");
    db.prepare("UPDATE attempts SET state=?,finalized_slot=? WHERE signature=?").run(failed?"FINALIZED_ERR":"FINALIZED_OK",slot,signature);
    return {signature,state:failed?"FINALIZED_ERR":"FINALIZED_OK",slot};
   });
  },
  close(){db.close();}
 });
}
