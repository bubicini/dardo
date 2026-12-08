import test from 'node:test';
import assert from 'node:assert/strict';
import {replayStep,replayCandle} from '../../apps/web/app/r07/alpha/realistic-replay.ts';
import {selectSceneMarkets} from '../../apps/web/app/r07/alpha/scene-selection.ts';
test('bounded varied market tape, reproducible, independent of trade side',()=>{const a=Array.from({length:1000},(_,i)=>replayStep('CLAUDIA',i));assert.ok(a.every(x=>x!==0&&Math.abs(x)<=110));assert.ok(a.some(x=>x>0)&&a.some(x=>x<0));assert.notDeepEqual(a.slice(0,72),a.slice(72,144));assert.notEqual(a.join(),Array.from({length:1000},(_,i)=>replayStep('JOB',i)).join());for(let i=0;i<1000;i++){const c=replayCandle('CLAUDIA',i,1,1+a[i]/10000);assert.ok(c[1]>=Math.max(c[0],c[3])&&c[2]<=Math.min(c[0],c[3])&&c[2]>0);}});
test('automatic descending cap order and bounded eligibility',()=>{const m=(symbol,cap=1e6,liquidity=2e4)=>({symbol,name:symbol,mint:symbol,imageUrl:'image',marketCapUsd:cap,liquidityUsd:liquidity});const rows=[m('A',1e6),m('B',15e6),m('C',5e5),m('D',16e6),m('E',499999),m('F',1e6,9000)];const r=selectSceneMarkets(rows,true);assert.equal(r.center.symbol,'B');assert.deepEqual(r.coins.map(x=>x.symbol),['A','C']);});
import {appendReplayTick,REPLAY_BARS,REPLAY_TICKS_PER_BAR} from '../../apps/web/app/r07/alpha/replay-chart.ts';
test('intrabar ticks update last candle and only append at boundary',()=>{let a=[[1,1.1,.9,1.05,1]];a=appendReplayTick(a,[1.05,1.2,1,1.1,.5],false);assert.deepEqual(a,[[1,1.2,.9,1.1,1.5]]);a=appendReplayTick(a,[1.1,1.2,1,1.05,.5],true);assert.equal(a.length,2);assert.equal(REPLAY_TICKS_PER_BAR,6);});

import {communityScale} from '../../apps/web/app/r07/alpha/community-scale.ts';
test('community pool blocks correspond to labeled token amounts, not arbitrary fill',()=>{const one=communityScale(100_000_000n);assert.equal(one.units,100_000_000n);assert.deepEqual(one.fills,[100,0,0,0,0,0,0,0,0,0]);assert.equal(communityScale(50_000_000n).fills[0],50);assert.equal(communityScale(0n).fills.every(x=>x===0),true);assert.equal(communityScale(1_000_000_001n).units,1_000_000_000n);});

test('editorial scenes exclude nihao and mihao by normalized symbol or name',()=>{const m=(symbol,name=symbol)=>({symbol,name,mint:symbol,imageUrl:'image',marketCapUsd:10e6,liquidityUsd:20e3});const result=selectSceneMarkets([m('NIHAO'),m('mihao'),m('other','Ni Hao'),m('CLAUDIA')],true);assert.equal(result.center.symbol,'CLAUDIA');assert.deepEqual(result.coins,[]);});
