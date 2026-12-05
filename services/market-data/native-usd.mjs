// Display-only SOL/USD derived from a finalized, sponsored Pyth account.
// No HTTP requests to Pyth/Hermes, no execution or oracle admission authority.
import {createHash} from "node:crypto";
import {assert} from "./wire.mjs";
export const SOL_USD_ACCOUNT="7UVimffxr9ow1uXYxsr4LHAcV58mLzhmwaeKvJ1pjLiE";
export const RECEIVER="rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ";
export const FEED=Buffer.from("ef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d","hex");
const discriminator=createHash("sha256").update("account:PriceUpdateV2").digest().subarray(0,8);
export function decodeSolUsd(account,context,clock){
 assert(Number.isSafeInteger(context)&&context>0&&Number.isSafeInteger(clock)&&clock>0,"usd-context");
 assert(account?.owner===RECEIVER&&account.executable===false&&Array.isArray(account.data)&&account.data[1]==="base64","usd-account-identity");
 const b=Buffer.from(account.data[0],"base64");
 assert(b.length===134&&b.subarray(0,8).equals(discriminator)&&b[40]===1&&b.subarray(41,73).equals(FEED),"usd-feed-verification");
 const p=b.readBigInt64LE(73),conf=b.readBigUInt64LE(81),expo=b.readInt32LE(89),published=b.readBigInt64LE(93),slot=b.readBigUInt64LE(125);
 assert(p>0n&&conf*100n<=p*2n&&expo>=-12&&expo<=0&&published>=BigInt(clock-120)&&published<=BigInt(clock+5)&&slot>0n&&slot<=BigInt(context),"usd-price-bound");
 const usd=Number(p)*10**expo;
 assert(Number.isFinite(usd)&&usd>=0.01&&usd<=100000,"usd-price-bound");
 return {usd,publishTime:Number(published),context,observedTime:clock,source:"pyth-solana-account",executionAuthorized:false};
}
export async function readSolUsd(rpc){
 const r=await rpc("getAccountInfo",[SOL_USD_ACCOUNT,{commitment:"finalized",encoding:"base64"}],3);
 const clock=await rpc("getBlockTime",[r.context.slot],3);
 return decodeSolUsd(r.value,r.context.slot,clock);
}
export function displayCap(market,fx,now=Date.now()){
 if(!market?.reference||!fx||fx.source!=="pyth-solana-account"||fx.executionAuthorized!==false||!Number.isSafeInteger(fx.publishTime)||Math.abs(now/1000-fx.publishTime)>125||!Number.isFinite(fx.usd)||fx.usd<=0||!/^\d{1,20}$/.test(market.supply??"")||!Number.isInteger(market.decimals)||market.decimals<0||market.decimals>9||!Number.isSafeInteger(market.reference.observedAt)||now-market.reference.observedAt>90000||market.reference.observedAt>now+5000)return null;
 const tokens=Number(market.supply)/10**market.decimals, factor=tokens*fx.usd,marketCapUsd=Number(market.reference.price)/1e18*factor;
 if(!Number.isFinite(factor)||factor<=0||!Number.isFinite(marketCapUsd)||marketCapUsd<=0)return null;
 return {marketCapUsd,usdPerSolPrice:factor,solUsd:fx.usd,publishTime:fx.publishTime,supply:market.supply,supplyDecimals:market.decimals,supplySlot:market.reference.slot,basis:"current-total-supply-and-sol-usd",executionAuthorized:false};
}
