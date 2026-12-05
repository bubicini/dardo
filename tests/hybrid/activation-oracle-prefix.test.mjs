import test from "node:test";
import assert from "node:assert/strict";
import {parseOraclePrefix,checkOracleLiveTail,verifyOraclePrefix} from "../../services/hybrid/activation-oracle-prefix.mjs";
import {createHash} from "node:crypto";
const abc="123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz",sig=i=>"1".repeat(64)+abc[Math.floor(i/58)]+abc[i%58];
const msg=Buffer.from("fixture"),sha=createHash("sha256").update(msg).digest("hex");
function history(count=544){
 const rows=[];for(let i=0;i<count;i++){rows.push({kind:"intent",signature:sig(i),context:100+i,lastValidBlockHeight:9999,fee:5000,sequence:String(i+1),sourceSlot:String(i+1000),messageSha:sha});rows.push({kind:i<542?"finalized":"confirmed",signature:sig(i),slot:100+i});}return rows;
}
const raw=rows=>rows.map(x=>JSON.stringify(x)).join("\n")+"\n";
test("strict historical prefix and exact finalized anchor",async()=>{
 const p=parseOraclePrefix(raw(history())),anchor=p.ordered[542];
 const connection={getSignatureStatuses:async()=>({context:{slot:1000},value:[{confirmationStatus:"finalized",confirmations:null,err:null,slot:642}]}),getTransaction:async()=>({meta:{err:null,fee:5000},slot:642,transaction:{signatures:[anchor.signature],message:{serialize:()=>msg}}})};
 const result=await verifyOraclePrefix({prefix:p,anchor,connection,finalContext:642});assert.equal(result.finalized,543);assert.equal(result.verified,1);
 assert.deepEqual(checkOracleLiveTail(p,anchor,{latest:{sequence:544n},sourceSlot:1543n}),{attempts:544,liveTail:1,lastSequence:"544"});
});
test("reject malformed history, unresolved live intent, mismatch or too much lag",()=>{
 const rows=history();assert.throws(()=>parseOraclePrefix(raw(rows).trimEnd()));
 const p=parseOraclePrefix(raw(rows.slice(0,-1)));assert.throws(()=>checkOracleLiveTail(p,p.ordered[542],{latest:{sequence:544n},sourceSlot:1543n}),/Unresolved/);
 const full=parseOraclePrefix(raw(rows));assert.throws(()=>checkOracleLiveTail(full,full.ordered[542],{latest:{sequence:543n},sourceSlot:1542n}),/fence/);
 assert.throws(()=>checkOracleLiveTail(full,full.ordered[530],{latest:{sequence:544n},sourceSlot:1543n}),/bound/);
 const bad=history();bad[1084].sequence="1";assert.throws(()=>parseOraclePrefix(raw(bad)),/sequence/);
});
test("historical non-finalized status or wrong exact receipt blocks",async()=>{
 const p=parseOraclePrefix(raw(history())),anchor=p.ordered[542];
 const c={getSignatureStatuses:async()=>({context:{slot:1000},value:[{confirmationStatus:"confirmed",confirmations:1,err:null,slot:642}]}),getTransaction:async()=>assert.fail("should not fetch")};
 await assert.rejects(verifyOraclePrefix({prefix:p,anchor,connection:c,finalContext:642}),/not finalized/);
});

test("finalized anchor before local receipt append requires exact chain proof",async()=>{
 const rows=history(543).slice(0,-1),p=parseOraclePrefix(raw(rows)),anchor=p.ordered.at(-1);
 assert.equal(p.receipts.has(anchor.signature),false);
 const status={context:{slot:1000},value:[{confirmationStatus:"finalized",confirmations:null,err:null,slot:642}]};
 const c={getSignatureStatuses:async()=>status,getTransaction:async()=>({meta:{err:null,fee:5000},slot:642,transaction:{signatures:[anchor.signature],message:{serialize:()=>msg}}})};
 const proof=await verifyOraclePrefix({prefix:p,anchor,connection:c,finalContext:642});
 assert.equal(proof.anchorReceiptLocal,false);assert.equal(proof.finalized,543);
 await assert.rejects(verifyOraclePrefix({prefix:p,anchor,connection:{...c,getTransaction:async()=>null},finalContext:642}),/receipt mismatch/);
 await assert.rejects(verifyOraclePrefix({prefix:p,anchor,connection:{...c,getSignatureStatuses:async()=>({context:{slot:1000},value:[null]})},finalContext:642}),/not finalized/);
});

test("pilot journal cumulative limit preserves all 720 original attempts and caps at 1280",()=>{
 const before=parseOraclePrefix(raw(history(720)));
 const recovered=parseOraclePrefix(raw(history(1280)));
 assert.equal(recovered.ordered.length,1280);
 assert.deepEqual(recovered.ordered.slice(0,720),before.ordered);
 assert.throws(()=>parseOraclePrefix(raw(history(1281))),/cumulative attempt bound/);
});
