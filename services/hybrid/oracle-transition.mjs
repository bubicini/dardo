// H5.3e2: bounded transition guard for the same authenticated price publisher.
import assert from "node:assert/strict";
const bi=x=>BigInt(x.toString());
const upper=Object.freeze({maxPositionNotional:2000000000n,maxPositionReserve:20000000n,maxTotalReserved:200000000n,maxGrossOi:4000000000n,maxSkew:2000000000n,maxLeverage:100n});
const zero=xs=>xs.every(x=>bi(x)===0n);
export function createOracleTransitionGuard({allowTransition=false}={}){
 let retired=false;
 return ({book,master,bucket,policy})=>{
  assert.ok(book&&master&&bucket&&master.version===1&&book.maxLeverage===100,"Unexpected pilot state");
  assert.ok(zero([book.reserved,book.totalLocked,book.longOi,book.shortOi]),"Legacy inventory not flat");
  const capital=bi(master.capital),floor=bi(master.protectedFloor),reserved=bi(master.reserved);
  if(book.terms.cap===0&&book.active===true){
   assert.ok(!retired&&!policy&&bucket.active===false&&capital===1000000000n&&floor===100000000n&&reserved===0n&&zero([bucket.reserved,bucket.longOi,bucket.shortOi,bucket.pairedNotional]),"Inactive bootstrap changed");
   return {hybridActivated:false,bucketActive:false};
  }
  assert.ok(allowTransition&&book.terms.cap===255&&book.active===false&&policy,"Unapproved hybrid transition");
  assert.ok(floor>=100000000n&&reserved>=0n&&capital>=floor+reserved&&bi(bucket.reserved)>=0n&&bi(bucket.reserved)<=reserved&&bi(bucket.pairedNotional)>=0n&&bi(bucket.pairedNotional)<=bi(bucket.longOi)&&bi(bucket.pairedNotional)<=bi(bucket.shortOi),"Hybrid vault counters");
  for(const [k,ceiling] of Object.entries(upper)){
   const b=bi(bucket.limits[k]),p=bi(policy.limits[k]);
   assert.ok(p>0n&&p<=b&&b<=ceiling,"Hybrid pilot ceiling: "+k);
  }
  const l=policy.limits;
  assert.ok(bi(l.minDepth)>=10000000000n&&bi(l.minAge)>=2592000n&&bi(l.maxVolatilityBps)>=0n&&bi(l.maxVolatilityBps)<=25n&&bi(l.utilizationBps)>0n&&bi(l.utilizationBps)<=4000n,"Hybrid pilot policy");
  retired=true;
  // A paused bucket still needs authentic marks for compatible exits.
  return {hybridActivated:true,bucketActive:bucket.active===true};
 };
}
