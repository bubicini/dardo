import test from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync,rmSync,symlinkSync,chmodSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {openKeeperJournal} from "../../services/hybrid/keeper-journal.mjs";
const entry=(n)=>({signature:"2".repeat(86)+String(n),target:"3".repeat(43)+String(n),mint:"4".repeat(44),kind:"position",digest:"a".repeat(64),context:100,height:150,quote:5000});
function fixture(t){
 const dir=mkdtempSync(join(tmpdir(),"dardo-journal-"));
 t.after(()=>rmSync(dir,{recursive:true,force:true}));
 return {dir,options:{path:join(dir,"keeper.sqlite"),approvalHash:"b".repeat(64),budgetLamports:40000}};
}
test("durable reserve prevents duplicate targets and competing workers, even after reopen",t=>{
 const {options}=fixture(t),first=openKeeperJournal({...options,create:true}),second=openKeeperJournal(options);
 try{
  first.reserve(entry(1));
  assert.equal(second.status().reserved,20000);
  assert.throws(()=>second.reserve(entry(2)),/Unresolved keeper transaction/);
  assert.throws(()=>second.finalize(entry(1).signature,{slot:99,failed:false}),/Invalid journal reconciliation/);
  second.finalize(entry(1).signature,{slot:101,failed:true});
  assert.equal(first.status().pending,null);
  assert.throws(()=>first.reserve(entry(1)),/already attempted/);
  first.reserve(entry(2));
  assert.equal(second.status().reserved,40000);
  first.finalize(entry(2).signature,{slot:102,failed:false});
  assert.throws(()=>second.reserve(entry(3)),/budget exhausted/);
 }finally{second.close();first.close();}
 const reopened=openKeeperJournal(options);
 try{assert.equal(reopened.status().reserved,40000);assert.equal(reopened.status().attempts,2);assert.equal(reopened.status().pending,null);}finally{reopened.close();}
});
test("approval and filesystem binding reject reset, different policy and symbolic journal",t=>{
 const {dir,options}=fixture(t);
 assert.throws(()=>openKeeperJournal(options),/ENOENT/);
 const j=openKeeperJournal({...options,create:true});j.close();
 assert.throws(()=>openKeeperJournal({...options,create:true}),/EEXIST/);
 assert.throws(()=>openKeeperJournal({...options,approvalHash:"c".repeat(64)}),/approval mismatch/);
 assert.throws(()=>openKeeperJournal({...options,budgetLamports:60000}),/approval mismatch/);
 const link=join(dir,"link.sqlite");symlinkSync(options.path,link);
 assert.throws(()=>openKeeperJournal({...options,path:link}),/Private journal file required/);
 chmodSync(options.path,0o644);
 assert.throws(()=>openKeeperJournal(options),/Private journal file required/);
});
test("malformed metadata cannot reserve or finalize a keeper attempt",t=>{
 const {options}=fixture(t),j=openKeeperJournal({...options,create:true});
 try{
  assert.throws(()=>j.reserve({...entry(1),quote:20001}),/Invalid journal entry/);
  assert.throws(()=>j.reserve({...entry(1),kind:"open"}),/Invalid journal entry/);
  assert.throws(()=>j.finalize(entry(1).signature,{slot:101,failed:false}),/Invalid journal reconciliation/);
  assert.equal(j.status().reserved,0);
 }finally{j.close();}
});
