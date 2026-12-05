import assert from "node:assert/strict";
import {test} from "node:test";
import {screenReleaseMarket,rankReleaseMarkets} from "../../services/market-data/release-market-screen.mjs";
const now=2000000000000,mint="5UUH9RTDiSpq6HKS6bp4NdU9PNJpXRXuiw6ShBTBhgH2",pool="4w2cysotX6czaUGmmWg13hDpY4QEMG2CzeKYEQyK9Ama";
const market={mint,pool,symbol:"TEST",poolMode:"standard-observation",mintAuthorityRevoked:true,reference:{quote:"50000000000",depth:"245000000",base:"1000000",slot:100,observedAt:now}};
const proof={mint,pool,slot:50,time:now/1000-3000000,signature:"2".repeat(88)};
const fx={source:"pyth-solana-account",executionAuthorized:false,publishTime:now/1000,observedTime:now/1000,context:100,usd:100};
const activity={indexedVolume1hLamports:"1000000000",indexedTrades1h:5,complete:false};
const args={market,proof,fx,activity,now};
test("commercial screen separates exact $10k estimate, depth and incomplete activity from execution",()=>{
 const row=screenReleaseMarket(args);assert.equal(row.estimatedSpotLiquidityUsd,10000);assert.equal(row.commercialScreenPass,true);
 assert.equal(row.conservativeDepthLamports,"245000000");assert.equal(row.activityComplete,false);assert.equal(row.executionAuthorized,false);
 assert.equal(row.economicPolicyApproved,false);
 const below=screenReleaseMarket({...args,market:{...market,reference:{...market.reference,quote:"49999999999"}}});assert.equal(below.commercialScreenPass,false);
 assert.ok(below.reasons.includes("spot-liquidity-below-10000"));
 assert.equal(rankReleaseMarkets([below,row])[0],row);
});
test("unknown or boosted pools, stale FX, migration mismatch and no recent activity fail closed",()=>{
 for(const x of [{...args,market:{...market,poolMode:"boosted-observation"}},{...args,fx:{...fx,publishTime:fx.publishTime-126}},{...args,proof:{...proof,pool:mint}},{...args,market:{...market,reference:{...market.reference,observedAt:now-90001}}},{...args,activity:{indexedTrades1h:0,indexedVolume1hLamports:"0",complete:true}}]){
  const row=screenReleaseMarket(x);assert.equal(row.commercialScreenPass,false);assert.equal(row.executionAuthorized,false);
 }
});
