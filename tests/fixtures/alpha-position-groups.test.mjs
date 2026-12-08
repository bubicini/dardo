import test from "node:test";
import assert from "node:assert/strict";
import {initialLedger,prepare,open,move,close,reserved,total,SOL,value} from "../../apps/web/app/r07/alpha/engine.ts";
import {groupPositions,closeGroup,groupKey,groupValue,moveGrouped,reduceGroup,reductionQuote} from "../../apps/web/app/r07/alpha/position-groups.ts";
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
test("pooled liquidation waits for combined threshold and then closes whole group",()=>{
 let s=initialLedger({A:mark},50n*SOL);
 s=open(s,prepare(s,"A","long",SOL/20n,100));
 s=move(s,"A",40);
 s=open(s,prepare(s,"A","long",SOL/20n,100));
 const before=total(s);
 s=moveGrouped(s,"A",-90);
 assert.equal(s.positions.length,2);assert.equal(groupPositions(s)[0].reason,"VOLUNTARY");
 s=moveGrouped(s,"A",-20);
 assert.equal(s.positions.length,0);assert.equal(s.history.length,2);assert.ok(s.history.every(h=>h.reason==="KO"));assert.equal(total(s),before);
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

test("partial close preserves total capital, proportional reserves, history and remaining exposure",()=>{let s=initialLedger({A:mark},50n*SOL);s=open(s,prepare(s,"A","long",SOL/20n,100));s=moveGrouped(s,"A",10);s=open(s,prepare(s,"A","long",SOL/20n,50));const g=groupPositions(s)[0],before=total(s),plan=reductionQuote(s,g.id,g.ids,s.revision,50);const next=reduceGroup(s,g.id,g.ids,s.revision,50);assert.equal(total(next),before);assert.equal(groupPositions(next)[0].margin,g.margin/2n);assert.equal(groupPositions(next)[0].notional,g.notional/2n);assert.equal(reserved(next)+plan.quote.reserve,g.reserve);assert.equal(new Set([...next.positions,...next.history.map(h=>h.position)].map(p=>p.id)).size,4);assert.throws(()=>reduceGroup(next,g.id,g.ids,s.revision,50),/changed/);});
test("single-entry group valuation matches SDK and pooled short liquidation closes entire direction",()=>{let s=initialLedger({A:mark},50n*SOL);s=open(s,prepare(s,"A","short",SOL/20n,100));const q=groupValue(s.positions,mark),v=value(s,s.positions[0]);assert.equal(q.payout,v.payout);assert.equal(q.reason,v.reason);s=moveGrouped(s,"A",-40);s=open(s,prepare(s,"A","short",SOL/20n,100));s=moveGrouped(s,"A",90);assert.equal(s.positions.length,2);s=moveGrouped(s,"A",20);assert.equal(s.positions.length,0);assert.ok(s.history.every(h=>h.reason==="KO"));});
