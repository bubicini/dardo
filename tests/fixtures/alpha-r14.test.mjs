import test from 'node:test';
import assert from 'node:assert/strict';
import {initialLedger,prepare,open,close,move,advanceDemo,total,reserved,liquidity,fundPool,withdrawPool,SOL} from '../../apps/web/app/r07/alpha/engine.ts';
import {encodeSession,decodeSession} from '../../apps/web/app/r07/alpha/session.ts';
import {seedReplay,aggregateReplay,REPLAY_BARS} from '../../apps/web/app/r07/alpha/replay-chart.ts';
import {normalizeDexReferences,enrichReferenceImages,enrichMarketCaps,WSOL,savedReferenceMints} from '../../apps/web/app/r07/alpha/reference-data.ts';
const marks={CLAUDIA:185087159047210n,STONK:732693110132349n,mihao:47760443030516n,NIO:22397389882551n,TROLL:335766736423829n};
const fresh=()=>initialLedger(marks,250n*SOL);
const enter=(s,side='long',leverage=100)=>open(s,prepare(s,'CLAUDIA',side,SOL,leverage));
test('LP deposits and full amount redemption conserve the local ledger',()=>{
 const a=fresh(),b=fundPool(a,10n*SOL);assert.equal(b.balance,a.balance-10n*SOL);assert.equal(b.vault,a.vault+10n*SOL);assert.equal(liquidity(b).equity,10n*SOL);assert.equal(total(b),total(a));
 const c=withdrawPool(b,3n*SOL),d=withdrawPool(c,liquidity(c).available);assert.equal(d.balance,a.balance);assert.equal(d.vault,a.vault);assert.equal(liquidity(d).shares,0n);assert.equal(total(d),total(a));
});
test('open positions lock LP changes; LP equity follows realized trader PnL',()=>{
 const a=fundPool(fresh(),100n*SOL),b=enter(a);assert.equal(liquidity(b).available,0n);assert.throws(()=>fundPool(b,SOL));assert.throws(()=>withdrawPool(b,SOL));
 const c=close(move(b,'CLAUDIA',40),b.positions[0].id);assert.ok(liquidity(c).equity<liquidity(a).equity);assert.equal(reserved(c),0n);assert.equal(total(c),total(a));
 const d=withdrawPool(c,liquidity(c).available);assert.equal(liquidity(d).shares,0n);assert.equal(total(d),total(a));
});
test('session round trip retains open positions, automatic KO, history, LP shares, ticks and next ID',()=>{
 const a=fundPool(fresh(),10n*SOL);const b=move(enter(a,'short'),'CLAUDIA',100);const c=enter(b,'long',10);
 const session={ledger:c,external:{},ticks:{CLAUDIA:41},symbol:'CLAUDIA'};
 assert.deepEqual(decodeSession(encodeSession(session)),session);assert.equal(c.history[0].reason,'KO');assert.equal(c.positions[0].id,'DEMO-2');assert.equal(total(c),total(a));
 const restored=decodeSession(encodeSession(session));const d=close(restored.ledger,restored.ledger.positions[0].id);assert.equal(d.history.length,2);assert.equal(d.nextId,3);
});
test('saved-account decoder rejects truncated marks, invalid versions and duplicated position IDs',()=>{
 const a=enter(fresh()),s={ledger:a,external:{},ticks:{},symbol:'CLAUDIA'};
 assert.throws(()=>decodeSession('not-json'));assert.throws(()=>decodeSession(encodeSession(s).replace('"version":1','"version":2')));
 const bad={...a,marks:{...a.marks}};delete bad.marks.NIO;assert.throws(()=>decodeSession(encodeSession({...s,ledger:bad})));
 assert.throws(()=>decodeSession(encodeSession({...s,ledger:{...a,positions:[a.positions[0],a.positions[0]]}})));
});
test('replay aggregation preserves open/high/low/close, volume and aligned time buckets',()=>{
 const sample=[[1,3,.5,2,4],[2,4,1,3,5],[3,3.5,2,2.5,6],[2.5,5,2,4,7]];
 const result=aggregateReplay(sample,0,'3m');assert.deepEqual(result,[{time:1440000000,open:1,high:4,low:.5,close:2.5,volume:15},{time:1440000180,open:2.5,high:5,low:2,close:4,volume:7}]);
 const seeded=seedReplay(.0002);assert.equal(seeded.length,REPLAY_BARS);assert.equal(seeded.at(-1)[3],.0002);
 for(const [interval,count] of [['5m',1440],['15m',480],['1h',120],['4h',30]]){const rows=aggregateReplay(seeded,0,interval);assert.equal(rows.length,count);assert.equal(rows.at(-1).close,.0002);assert.ok(rows.every(r=>r.low>0&&r.high>=Math.max(r.open,r.close)));}
 const shifted=aggregateReplay(seeded,240,'4h');assert.equal(shifted[0].time,1440014400);
});
test('reference fallback accepts exact SOL pair, rejects unrelated pair and does not use FDV as cap',()=>{
 const mint=savedReferenceMints[0],pool=savedReferenceMints[1],base={chainId:'solana',dexId:'pumpswap',pairAddress:pool,baseToken:{address:mint,symbol:'CLAUDIA',name:'Claudia'},quoteToken:{address:WSOL},priceNative:'0.0002',liquidity:{usd:50000},fdv:900000,info:{imageUrl:'https://cdn.dexscreener.com/test.png'}};
 const [r]=normalizeDexReferences([base],[mint]);assert.equal(r.marketCapUsd,null);assert.equal(r.mark,'200000000000000');assert.equal(r.imageUrl,base.info.imageUrl);
 assert.deepEqual(normalizeDexReferences([{...base,quoteToken:{address:pool}}],[mint]),[]);
 assert.equal(enrichMarketCaps([r],[{...base,marketCap:12345}])[0].marketCapUsd,12345);assert.equal(enrichReferenceImages([{...r,imageUrl:undefined}],[base])[0].imageUrl,base.info.imageUrl);
 const [invalid]=normalizeDexReferences([{...base,info:{imageUrl:'https://untrusted.example/image.png'}}],[mint]);assert.equal(invalid.imageUrl,undefined);
});
test('existing side-independent replay and automatic settlement still conserve total capital',()=>{
 const a=fresh();let long=enter(a),short=enter(a,'short');for(let i=0;i<30;i++){long=advanceDemo(long,[{market:'CLAUDIA',tick:i}]);short=advanceDemo(short,[{market:'CLAUDIA',tick:i}]);assert.equal(long.marks.CLAUDIA,short.marks.CLAUDIA);assert.equal(total(long),total(a));assert.equal(total(short),total(a));}assert.equal(long.history[0].reason,'CAP');assert.equal(short.history[0].reason,'KO');assert.equal(reserved(long),0n);assert.equal(reserved(short),0n);
});

import {displayMoney} from '../../apps/web/app/r07/alpha/display-money.ts';
test('SOL display truncates to three decimals without changing exact transaction units',()=>{
 assert.equal(displayMoney(184857809203n),'184.857 SOL');assert.equal(displayMoney(0n),'0 SOL');assert.equal(displayMoney(1000000000n),'1 SOL');assert.equal(displayMoney(1234567n),'0.001 SOL');assert.equal(displayMoney(999999n),'<0.001 SOL');assert.equal(displayMoney(-999999n),'−<0.001 SOL');
 const a=fresh(),b=fundPool(a,1234567890n);assert.equal(b.balance,a.balance-1234567890n);assert.equal(total(b),total(a));
});

import {preserveReplayRange} from '../../apps/web/app/r07/alpha/chart-viewport.ts';
test('replay preserves historical time and follows live tail without resetting zoom',()=>{
 const old={first:0,last:431700,count:1440,unit:300},next={first:300,last:432000,count:1440,unit:300};
 assert.deepEqual(preserveReplayRange({from:100,to:175},old,next,false),{from:99,to:174});
 assert.deepEqual(preserveReplayRange({from:1380,to:1443},old,next,true),{from:1380,to:1443});
 assert.deepEqual(preserveReplayRange({from:1300,to:1400},old,{first:0,last:432000,count:481,unit:900},false),{from:1300/3,to:1400/3});
 assert.deepEqual(preserveReplayRange({from:-4,to:-1},old,next,false),{from:0,to:3});
});

test('post-PnL LP deposits conserve lamports with bounded share quantization and truncated display',()=>{
 for(const bps of [-40,40]){
  const a=fresh(),seed=fundPool(a,SOL),empty=withdrawPool(seed,liquidity(seed).available);
  const opened=enter(empty,'long',10),settled=close(move(opened,'CLAUDIA',bps),opened.positions[0].id);
  const before=liquidity(settled),deposit=100000000n;
  assert.equal(before.shares,0n);assert.notEqual(settled.vault,empty.vault);
  const funded=fundPool(settled,deposit),after=liquidity(funded);
  assert.equal(funded.balance,settled.balance-deposit);assert.equal(funded.vault,settled.vault+deposit);
  assert.equal(after.shares,deposit*before.supply/settled.vault);
  assert.equal(after.supply,before.supply+after.shares);
  assert.ok(after.equity<=deposit);
  assert.ok(deposit-after.equity<=(settled.vault+before.supply-1n)/before.supply+1n);
  assert.equal(displayMoney(after.equity),after.equity===deposit?'0.1 SOL':'0.099 SOL');
  assert.equal(total(funded),total(settled));
  const restored=decodeSession(encodeSession({ledger:funded,external:{},ticks:{},symbol:'CLAUDIA'})).ledger;
  assert.deepEqual(liquidity(restored),after);
  const redeemed=withdrawPool(restored,after.available);
  assert.equal(liquidity(redeemed).shares,0n);assert.equal(total(redeemed),total(a));
 }
});
