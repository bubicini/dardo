import test from "node:test";
import assert from "node:assert/strict";
import {initialLedger,prepare,open,close,move,total,reserved,gross,maxMargin,SOL,MAX_DEMO_CAPITAL,SDK_MAX_NOTIONAL,SANDBOX_MIN_MARGIN} from "../../apps/web/app/r07/alpha/engine.ts";
import {normalizeSelectedReference,normalizeTrending,savedReferenceMints,WSOL} from "../../apps/web/app/r07/alpha/reference-data.ts";
const marks={CLAUDIA:185087159047210n};
test("custom 250 SOL balance opens and settles 100 SOL at 37x",()=>{
 const a=initialLedger(marks,250n*SOL),p=prepare(a,"CLAUDIA","long",100n*SOL,37);
 assert.equal(p.notional,3700n*SOL);assert.equal(p.reserve,296n*SOL);
 const b=open(a,p),c=close(move(b,"CLAUDIA",40),b.positions[0].id);
 assert.equal(total(c),total(a));assert.equal(reserved(c),0n);assert.equal(gross(c),0n);
});
test("sandbox allows SDK minimum, arbitrary integer leverage and bounded notional",()=>{
 const a=initialLedger(marks,MAX_DEMO_CAPITAL);
 assert.equal(prepare(a,"CLAUDIA","short",SANDBOX_MIN_MARGIN,1).notional,SANDBOX_MIN_MARGIN);
 assert.equal(maxMargin(a,"CLAUDIA",100),SDK_MAX_NOTIONAL/100n);
 assert.equal(prepare(a,"CLAUDIA","long",SDK_MAX_NOTIONAL/100n,100).notional,SDK_MAX_NOTIONAL);
 assert.throws(()=>prepare(a,"CLAUDIA","long",SDK_MAX_NOTIONAL/100n+1n,100));
 assert.throws(()=>prepare(a,"CLAUDIA","long",SOL,101));
 assert.throws(()=>initialLedger(marks,MAX_DEMO_CAPITAL+1n));
 assert.throws(()=>initialLedger(marks,0n));
});
test("sandbox reserve and loss settlement conserve virtual ledger",()=>{
 const a=initialLedger(marks,500n*SOL);
 for(const [side,bps,reason] of [["long",-100,"KO"],["short",100,"KO"],["long",1000,"CAP"],["short",-1000,"CAP"]]){
  const b=open(a,prepare(a,"CLAUDIA",side,20n*SOL,100)),c=move(b,"CLAUDIA",bps);
  assert.equal(c.history[0].reason,reason);assert.equal(total(c),total(a));assert.equal(reserved(c),0n);
 }
});
const mint=savedReferenceMints[0],other=savedReferenceMints[1],pool=savedReferenceMints[2];
const row=(mint,liquidity=9000)=>({id:"solana_"+pool,type:"pool",attributes:{address:pool,base_token_price_quote_token:"0.0002",reserve_in_usd:String(liquidity),market_cap_usd:"123456",volume_usd:{h24:"50000"},price_change_percentage:{h24:"1"}},relationships:{base_token:{data:{id:"solana_"+mint}},quote_token:{data:{id:"solana_"+WSOL}},dex:{data:{id:"pumpswap"}}}});
const token=mint=>({id:"solana_"+mint,attributes:{symbol:"FIXTURE",name:"Fixture",image_url:"https://coin-images.coingecko.com/test.png"}});
test("saved reference can restore reported data below trending threshold without admitting another mint",()=>{
 const payload={data:[row(other,50000),row(mint)],included:[token(other),token(mint)]};
 assert.equal(normalizeTrending(payload).some(r=>r.mint===mint),false);
 const r=normalizeSelectedReference(payload,mint);assert.equal(r.mint,mint);assert.equal(r.marketCapUsd,123456);assert.equal(r.liquidityUsd,9000);assert.equal(r.imageUrl,"https://coin-images.coingecko.com/test.png");
 assert.equal(normalizeSelectedReference({data:[row(other)],included:[token(other)]},mint),null);
 assert.equal(normalizeSelectedReference(payload,"unknown"),null);
});
