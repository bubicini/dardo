import test from "node:test";
import assert from "node:assert/strict";
import {initialLedger,prepare,open,move,close,reserved,total,SOL,value} from "../../apps/web/app/r07/alpha/engine.ts";
import {groupPositions,closeGroup,groupKey} from "../../apps/web/app/r07/alpha/position-groups.ts";
const mark=1000000000000000n;
test("same side aggregates across prices and leverages, opposite side and other market remain independent",()=>{
 let s=initialLedger({A:mark,B:mark},50n*SOL);
 s=open(s,prepare(s,"A","long",SOL/20n,100));
 s=move(s,"A",10);
 s=open(s,prepare(s,"A","long",SOL/20n,50));
 s=open(s,prepare(s,"A","short",SOL/20n,10));
 s=open(s,prepare(s,"B","long",SOL/20n,10));
 const g=groupPositions(s),p=g.find(p=>p.id===groupKey("A","long"));
 assert.equal(g.length,3);assert.equal(p.ids.length,2);assert.equal(p.margin,SOL/10n);assert.equal(p.notional,7500000000n);assert.equal(p.leverage,"75×");
 const [a,b]=s.positions;
 assert.ok(p.entry>a.entry&&p.entry<b.entry);
 assert.equal(p.reserve,a.reserve+b.reserve);
 assert.equal(p.net,value(s,a).payout+value(s,b).payout-a.margin-b.margin-a.openFee-b.openFee);
 const before=total(s),r=reserved(s),next=closeGroup(s,p.id,p.ids,s.revision);
 assert.equal(total(next),before);assert.equal(reserved(next),r-p.reserve);assert.equal(next.positions.length,2);assert.equal(next.history.length,2);
 assert.throws(()=>closeGroup(s,p.id,p.ids,s.revision-1),/changed/);assert.throws(()=>closeGroup(s,p.id,[p.ids[0]],s.revision),/changed/);
});
test("individual automatic exit shrinks grouped exposure without merging reserves or resetting entry",()=>{
 let s=initialLedger({A:mark},50n*SOL);
 s=open(s,prepare(s,"A","long",SOL/20n,100));
 s=move(s,"A",40);
 s=open(s,prepare(s,"A","long",SOL/20n,100));
 const survivor=s.positions[0].id;
 s=move(s,"A",-90);
 assert.equal(s.positions.length,1);assert.equal(s.positions[0].id,survivor);assert.equal(groupPositions(s)[0].ids.length,1);
});

test("same-side short additions aggregate without netting against a long",()=>{
 let s=initialLedger({A:mark},50n*SOL);
 s=open(s,prepare(s,"A","short",SOL/20n,100));
 s=move(s,"A",-10);
 s=open(s,prepare(s,"A","short",SOL/20n,100));
 s=open(s,prepare(s,"A","long",SOL/20n,20));
 const g=groupPositions(s),short=g.find(p=>p.side==="short");
 assert.equal(g.length,2);assert.equal(short.ids.length,2);assert.equal(short.margin,SOL/10n);assert.equal(short.notional,10n*SOL);assert.equal(short.leverage,"100×");
 assert.ok(short.entry<s.positions[0].entry&&short.entry>s.positions[1].entry);
 const next=closeGroup(s,short.id,short.ids,s.revision);assert.equal(total(next),total(s));assert.equal(next.positions.length,1);assert.equal(next.positions[0].side,"long");
});
