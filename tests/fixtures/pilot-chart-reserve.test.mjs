import test from "node:test";
import assert from "node:assert/strict";
import {pilotReserveTarget} from "../../apps/web/app/r07/live/pilot-reserve.ts";
import {oracleMarkSeries} from "../../apps/web/app/r07/live/oracle-mark-series.ts";
test("four 1 SOL nominal trades use 0.8 SOL aggregate reservation",()=>{
 const margin=10000000n,nominal=1000000000n;
 assert.equal(pilotReserveTarget(nominal,margin),200000000n);
 assert.equal(pilotReserveTarget(nominal,margin)*4n,800000000n);
 assert.equal(pilotReserveTarget(100n,10n),100n);
 assert.equal(pilotReserveTarget(101n,1n),21n);
});
function feed(){
 const s=(t,seq,p)=>({timestamp:BigInt(t),sequence:BigInt(seq),markHi:p>>64n,markLo:p&((1n<<64n)-1n)});
 const history=Array(64).fill(s(0,0,0n));
 history[62]=s(100,8,123n);history[63]=s(105,9,124n);history[0]=s(110,10,125n);
 return {sourceValid:1,len:3,head:1,history,latest:history[0]};
}
test("oracle chart reads wrapped authenticated observations, not fabricated bars",()=>{
 assert.deepEqual(oracleMarkSeries(feed(),115n,1000n),[
  {time:100,sequence:"8",price:"123"},{time:105,sequence:"9",price:"124"},{time:110,sequence:"10",price:"125"}]);
});
test("invalid source, future marks, out-of-range prices, conflicting latest fail closed",()=>{
 const f=feed();
 for(const invalid of [{...f,sourceValid:0},{...f,head:64},{...f,latest:f.history[63]}])assert.deepEqual(oracleMarkSeries(invalid,115n,1000n),[]);
 assert.deepEqual(oracleMarkSeries(f,109n,1000n),[]);
 assert.deepEqual(oracleMarkSeries(f,115n,124n),[]);
});
