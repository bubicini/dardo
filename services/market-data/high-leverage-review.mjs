// Pure planning: no RPC and no actual market approval. Use the same reserve
// target as the existing TROLL pilot to expose the true funding requirement.
import {orderTarget} from "./high-leverage-plan.mjs";
const S=1000000000n,emit=x=>console.log(JSON.stringify(x,(_,v)=>typeof v==="bigint"?String(v):v));
for(const margin of [S/100n,S/10n,S/2n,S]){
 emit({kind:"HIGH_LEVERAGE_FUNDING_TARGET",...orderTarget({margin,leverage:100}),assumedFlatBook:true});
}
emit({kind:"HIGH_LEVERAGE_PLAN_COMPLETE",target:100,sourceCapCurrentlyAvailableForNewMarkets:10,executionAuthorized:false,chainWrites:0});
