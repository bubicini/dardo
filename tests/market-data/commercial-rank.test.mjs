import test from "node:test";
import assert from "node:assert/strict";
import {MARKET_SEEDS,RETIRED_MINTS,screenCommercial} from "../../services/market-data/commercial-rank.mjs";
const now=1796425676000,mint=MARKET_SEEDS[0].mint,quote="So11111111111111111111111111111111111111112";
const pool={chainId:"solana",baseToken:{address:mint},quoteToken:{address:quote},pairAddress:MARKET_SEEDS[1].mint,dexId:"pumpswap",
 marketCap:5000000,liquidity:{usd:200000},volume:{h24:1000000,h6:90000},txns:{h6:{buys:100,sells:100}},pairCreatedAt:now-172800000};
test("large liquid active exact-mint pair passes commercial filter but never execution",()=>{
 const r=screenCommercial(MARKET_SEEDS,[pool,pool],now)[0];assert.equal(r.mint,mint);assert.equal(r.commercialPass,true);assert.equal(r.executionAuthorized,false);assert.equal(r.pools.length,1);
});
test("microcap, thin liquidity, low recent activity, new pair and missing market cap fail",()=>{
 for(const patch of [{marketCap:999999},{liquidity:{usd:99999}},{volume:{h24:1000000,h6:1}},{txns:{h6:{buys:99,sells:0}}},{pairCreatedAt:now-1000},{marketCap:null,fdv:100000000}]){
 assert.equal(screenCommercial([MARKET_SEEDS[0]],[{...pool,...patch}],now)[0].commercialPass,false);
 }
});
test("retired mints excluded; reversed pool and wrong network cannot authorize commercial pass",()=>{
 assert.equal(screenCommercial([{mint:[...RETIRED_MINTS][0]}],[],now).length,0);
 for(const p of [{...pool,chainId:"ethereum"},{...pool,baseToken:{address:quote},quoteToken:{address:mint}}])assert.equal(screenCommercial([MARKET_SEEDS[0]],[p],now)[0].best,null);
});
test("Stonk candidate remains separate from PumpSwap proof and cannot execute",()=>{
 const seed=MARKET_SEEDS[4],r=screenCommercial([seed],[{...pool,baseToken:{address:seed.mint},dexId:"raydium",quoteToken:{address:MARKET_SEEDS[3].mint}}],now)[0];
 assert.equal(r.commercialPass,true);assert.equal(r.best.solQuoted,false);assert.equal(r.nativeAdapter,"raydium-or-other-venue-proof-required");assert.equal(r.executionAuthorized,false);
});

test("50k discovery band is not execution authorization",async()=>{const {discoveryBand}=await import("../../services/market-data/commercial-rank.mjs");assert.equal(discoveryBand(50000,false),"exploratory");assert.equal(discoveryBand(49999,false),"unranked");assert.equal(discoveryBand(null,false),"unranked");assert.equal(discoveryBand(1000000,true),"priority");});
