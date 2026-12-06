import assert from "node:assert/strict";
import {test} from "node:test";
import {assessReserveSeries} from "../../services/market-data/release-reserve-coherence.mjs";
const rows=Array.from({length:64},(_,i)=>({valid:true,time:1000+i*5,observedTime:1000+i*5,slot:100+i,mark:"1000000",depth:"1000000000"}));
test("300-second window and three coherent assessments",()=>{const r=assessReserveSeries(rows);assert.equal(r.evaluable,4);assert.equal(r.highCapSamples,2);assert.equal(r.latest.status,"Active");});
test("missing reserve sample resets warmup and never carries stale prices",()=>{const r=assessReserveSeries(rows.map((x,i)=>i===30?null:x));assert.equal(r.evaluable,0);assert.equal(r.unknown,1);});
test("divergence reduces high cap without treating ordinary volatility as veto",()=>{const r=assessReserveSeries(rows.map((x,i)=>i===63?{...x,mark:"1006000"}:x));assert.equal(r.latest.highCap,false);assert.equal(r.latest.status,"Active");});
test("duplicate slots and stale timestamps do not become observations",()=>{const r=assessReserveSeries(rows.map((x,i)=>i===20?{...x,slot:119}:i===30?{...x,observedTime:x.time+16}:x));assert.equal(r.evaluable,0);assert.equal(r.unknown,2);});
