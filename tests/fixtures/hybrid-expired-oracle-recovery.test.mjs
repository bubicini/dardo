import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {recoverExpiredOracle} from "../../services/hybrid/expired-oracle-recovery.mjs";
function fixture(t){
 const db=new DatabaseSync(":memory:");t.after(()=>db.close());
 db.exec("CREATE TABLE config(hash TEXT); INSERT INTO config VALUES('hash'); CREATE TABLE attempts(signature TEXT PRIMARY KEY,mint TEXT,sequence TEXT,sourceSlot TEXT,context INTEGER,height INTEGER,fee INTEGER,state TEXT); CREATE TABLE nonexecuted(signature TEXT PRIMARY KEY,reason TEXT,finalized_slot INTEGER,finalized_height INTEGER);");
 const add=db.prepare("INSERT INTO attempts VALUES(?,?,?,?,?,?,?,?)");
 for(const mint of ["a","b"]){add.run(mint+"0",mint,"7","90",100,200,10000,"FINALIZED");add.run(mint+"1",mint,"8","91",101,201,10000,"PENDING");}
 const connection={getSlot:async()=>110,getBlockHeight:async()=>220,getSignatureStatuses:async()=>({context:{slot:110},value:[null]}),getTransaction:async()=>null};
 return {db,connection,readFeed:async()=>({context:111,sequence:7n,sourceSlot:90n}),allowedMints:["a","b"],configHash:"hash",minContextSlot:105};
}
test("dry run and apply preserve fees and attempts",async t=>{
 const f=fixture(t);const dry=await recoverExpiredOracle(f);assert.equal(dry.unresolved,2);assert.equal(dry.journalWrites,0);assert.equal(dry.proofs.length,2);
 const applied=await recoverExpiredOracle({...f,apply:true});assert.equal(applied.unresolved,0);assert.deepEqual({...applied.baseline},{attempts:4,fees:40000});assert.equal(applied.journalWrites,4);assert.equal((await recoverExpiredOracle({...f,apply:true})).journalWrites,0);
});
test("second feed mismatch leaves both pending",async t=>{
 const f=fixture(t);f.readFeed=async mint=>({context:111,sequence:mint==="b"?8n:7n,sourceSlot:90n});
 await assert.rejects(recoverExpiredOracle({...f,apply:true}),/no state effect/);assert.equal(f.db.prepare("SELECT count(*) n FROM nonexecuted").get().n,0);
});
test("expiry, history, receipt, context and config fail closed",async t=>{
 const f=fixture(t);for(const [key,value,pattern] of [["getBlockHeight",201,/not expired/],["getSignatureStatuses",{context:{slot:109},value:[null]},/separate review/],["getSignatureStatuses",{context:{slot:110},value:[{slot:101}]},/separate review/],["getTransaction",{slot:101},/receipt exists/]]){
  await assert.rejects(recoverExpiredOracle({...f,connection:{...f.connection,[key]:async()=>value},apply:true}),pattern);
 }
 await assert.rejects(recoverExpiredOracle({...f,configHash:"other",apply:true}),/approval mismatch/);
 assert.equal(f.db.prepare("SELECT count(*) n FROM nonexecuted").get().n,0);
});
test("atomic rollback on second journal write failure",async t=>{
 const f=fixture(t);f.db.exec("CREATE TRIGGER fail_b BEFORE INSERT ON nonexecuted WHEN new.signature='b1' BEGIN SELECT RAISE(ABORT,'fixture abort'); END;");
 await assert.rejects(recoverExpiredOracle({...f,apply:true}),/fixture abort/);
 assert.equal(f.db.prepare("SELECT count(*) n FROM nonexecuted").get().n,0);assert.equal(f.db.prepare("SELECT count(*) n FROM attempts WHERE state='PENDING'").get().n,2);
});
