import test from "node:test";
import assert from "node:assert/strict";
import {createNativeSeriesCache,mergeNativeSnapshot,createNativeSeriesReceiver} from "../../apps/web/app/r07/live/native-series-cache.mjs";
const snap=(mint,timeframe,times)=>({mint,timeframe,state:"partial",coverage:{gap:true},candles:times.map(time=>({time,close:String(time)}))});
test("cache isolates mint and interval, preserves source coverage",()=>{
  const cache=createNativeSeriesCache(3),a=snap("a","5m",[1,2]);
  cache.put(a);
  assert.equal(cache.get("a","5m"),a);
  assert.equal(cache.get("a","1m"),null);
  assert.equal(cache.get("b","5m"),null);
  assert.equal(cache.get("a","5m").coverage.gap,true);
});
test("cache is bounded and newest update replaces its own entry",()=>{
  const cache=createNativeSeriesCache(2);
  cache.put(snap("a","5m",[1]));cache.put(snap("b","5m",[2]));
  cache.put(snap("a","5m",[3]));cache.put(snap("c","5m",[4]));
  assert.equal(cache.get("b","5m"),null);
  assert.equal(cache.get("a","5m").candles[0].time,3);
  assert.ok(cache.get("c","5m"));
});
test("stream tail requires a matching full baseline",()=>{
  const tail=snap("a","5m",[2,3]);
  assert.equal(mergeNativeSnapshot(null,tail,true),null);
  assert.equal(mergeNativeSnapshot(snap("b","5m",[1]),tail,true),null);
  assert.equal(mergeNativeSnapshot(snap("a","1m",[1]),tail,true),null);
  assert.equal(mergeNativeSnapshot(null,tail,false),tail);
});
test("tail replaces overlapping candles without synthesizing gaps",()=>{
  const baseline=snap("a","5m",[1,2,3]),tail=snap("a","5m",[3,5]);
  const merged=mergeNativeSnapshot(baseline,tail,true);
  assert.deepEqual(merged.candles.map(row=>row.time),[1,2,3,5]);
  assert.equal(merged.coverage.gap,true);
  assert.deepEqual(baseline.candles.map(row=>row.time),[1,2,3]);
});
test("tail retention is capped at 420 and invalid cache limit rejected",()=>{
  const baseline=snap("a","5m",Array.from({length:420},(_,i)=>i));
  const merged=mergeNativeSnapshot(baseline,snap("a","5m",[420,421]),true);
  assert.equal(merged.candles.length,420);
  assert.equal(merged.candles[0].time,2);
  assert.throws(()=>createNativeSeriesCache(0));
});

test("HTTP snapshot survives an SSE failure before the next paint",()=>{
  const out=[],receiver=createNativeSeriesReceiver("a","5m",(part,tail)=>out.push({part,tail}));
  const started=receiver.revision(),http=snap("a","5m",[1,2]);
  assert.equal(receiver.receiveHttp(http,started),true);
  receiver.resetStream();
  assert.deepEqual(out,[{part:http,tail:false}]);
  assert.equal(receiver.connected(),false);
  assert.equal(receiver.receiveStream(snap("a","5m",[3]),true),false);
});
test("SSE failure before HTTP completion still permits the matching full response",()=>{
  const out=[],receiver=createNativeSeriesReceiver("a","5m",part=>out.push(part));
  const started=receiver.revision();receiver.resetStream();
  assert.equal(receiver.receiveHttp(snap("b","5m",[1]),started),false);
  assert.equal(receiver.receiveHttp(snap("a","1m",[1]),started),false);
  const http=snap("a","5m",[1,2]);assert.equal(receiver.receiveHttp(http,started),true);
  assert.deepEqual(out,[http]);
});
test("late HTTP cannot replace newer SSE evidence even after a disconnect",()=>{
  const out=[],receiver=createNativeSeriesReceiver("a","5m",part=>out.push(part));
  const started=receiver.revision(),full=snap("a","5m",[2,3]);
  assert.equal(receiver.receiveStream(full,false),true);
  assert.equal(receiver.receiveHttp(snap("a","5m",[1]),started),true);
  receiver.resetStream();
  assert.equal(receiver.receiveHttp(snap("a","5m",[1]),started),true);
  assert.deepEqual(out,[full]);
  const recovered=snap("a","5m",[2,3,4]);
  assert.equal(receiver.receiveHttp(recovered,receiver.revision()),true);
  assert.deepEqual(out,[full,recovered]);
});
test("each stream connection needs its own full snapshot before tails",()=>{
  const out=[],receiver=createNativeSeriesReceiver("a","5m",part=>out.push(part));
  receiver.receiveHttp(snap("a","5m",[1,2]),receiver.revision());
  assert.equal(receiver.receiveStream(snap("a","5m",[3]),true),false);
  assert.equal(receiver.receiveStream(snap("a","5m",[2,3]),false),true);
  assert.equal(receiver.receiveStream(snap("a","5m",[3,5]),true),true);
  assert.deepEqual(out.at(-1).candles.map(row=>row.time),[2,3,5]);
  receiver.resetStream();
  assert.equal(receiver.receiveStream(snap("a","5m",[6]),true),false);
  assert.equal(receiver.receiveStream(snap("b","5m",[6]),false),false);
  assert.equal(receiver.connected(),false);
});
