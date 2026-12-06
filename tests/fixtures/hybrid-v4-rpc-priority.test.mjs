import test from "node:test";
import assert from "node:assert/strict";
import {governorAt} from "../../services/market-data/governor.mjs";
test("V4 data cap leaves critical RPC headroom without bypassing shared send and total limits",()=>{
 const start=1700000000000;let now=start+1000;
 const g=governorAt(":memory:",{start,end:start+86400000,baseline:0,ceiling:1000000},()=>now);
 try{
  for(let i=0;i<12;i++)assert.equal(g.take("getAccountInfo",[],2,12),null);
  assert.equal(g.take("getAccountInfo",[],2,12),"rate_budget");
  for(let i=0;i<4;i++)assert.equal(g.take("sendTransaction",[],0),null);
  assert.equal(g.take("sendTransaction",[],0),"rate_budget");
  for(let i=0;i<24;i++)assert.equal(g.take("getAccountInfo",[],0),null);
  assert.equal(g.take("getAccountInfo",[],0),"rate_budget");
  assert.equal(g.status().calls,40);
  now+=1001;
  assert.equal(g.take("getAccountInfo",[],2,12),null);
  assert.equal(g.status().calls,41);
  assert.throws(()=>g.take("getAccountInfo",[],2,41),/Invalid RPC rate ceiling/);
 }finally{g.close();}
});
