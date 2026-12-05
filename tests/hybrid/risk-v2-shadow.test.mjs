import test from "node:test";
import assert from "node:assert/strict";
import {shadowAdmissionV2} from "../../services/hybrid/risk-v2-shadow.mjs";
const SOL=1000000000n;
const s={healthy:true,capital:10n*SOL,reserved:0n,longOi:0n,shortOi:0n,depth:66n*SOL,age:2592000n,volatilityBps:47n,globalCap:100,marketCap:100,sourceCap:100};
const l={maxPositionNotional:SOL,maxPositionReserve:SOL,maxTotalReserved:3n*SOL,maxGrossOi:4n*SOL,maxSkew:2n*SOL,minDepth:10n*SOL,minAge:3600n,maxVolatilityBps:25n,maxLeverage:100,utilizationBps:4000n};
const e={markIntegrity:true,stressPositionNotional:SOL,stressGrossOi:2n*SOL};
const v={route:"vault",side:"long",notional:SOL,reserve:SOL,leverage:100};
const p={...v,route:"pair",makerLeverage:100,makerReserve:SOL};
test("ordinary variation is distinct from integrity for vault and paired candidate",()=>{
 for(const volatilityBps of [25n,32n,47n,75n,100n,300n,500n,1000n]){
  for(const request of [v,{...v,side:"short"},p]){
   const r=shadowAdmissionV2({...s,volatilityBps},l,request,e);
   assert.equal(r.eligible,true);assert.equal(r.executionAuthorized,false);
  }
 }
});
test("stress budget, integrity, source ceilings, depth and reserves remain mandatory",()=>{
 for(const request of [v,p]){
  for(const market of [{...s,healthy:false},{...s,sourceCap:10},{...s,depth:9n*SOL},{...s,age:3600n}])assert.equal(shadowAdmissionV2(market,l,request,e).eligible,false);
  assert.equal(shadowAdmissionV2(s,l,request,{...e,markIntegrity:false}).eligible,false);
  assert.equal(shadowAdmissionV2(s,l,{...request,notional:SOL+1n},e).eligible,false);
  assert.equal(shadowAdmissionV2(s,l,{...request,reserve:SOL+1n},e).eligible,false);
 }
 assert.equal(shadowAdmissionV2(s,l,p,{...e,stressGrossOi:2n*SOL-1n}).eligible,false);
 assert.equal(shadowAdmissionV2({...s,reserved:3n*SOL},l,v,e).eligible,false);
 assert.equal(shadowAdmissionV2(s,l,{...p,makerLeverage:101},e).eligible,false);
});
