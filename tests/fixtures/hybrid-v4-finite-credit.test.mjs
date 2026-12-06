import test from "node:test";
import assert from "node:assert/strict";
import {finitePilotAdmission,finitePilotOpeningReady,finitePilotCatalogAllowed,FINITE_ADMISSION_HEADROOM,FINITE_OPENING_CREDITS,FINITE_PROTECTIVE_HEADROOM} from "../../services/market-data/v4-finite-credit.mjs";
const budget={active:true,open:false,consumed:507595,remaining:9492405,connections:0,subscriptions:0};
test("finite admission is independent of forecast and preserves headroom",()=>{
 assert.equal(finitePilotAdmission(budget),true);
 assert.equal(finitePilotAdmission({...budget,remaining:FINITE_ADMISSION_HEADROOM-1}),false);
 assert.equal(finitePilotAdmission({...budget,remaining:FINITE_ADMISSION_HEADROOM}),true);
 for(const patch of [{active:false},{connections:1},{subscriptions:1},{consumed:NaN},{remaining:Infinity}])assert.equal(finitePilotAdmission({...budget,...patch}),false);
});
test("new openings close at finite credit boundary and reserve floor",()=>{
 const baseline=budget.consumed;
 assert.equal(finitePilotOpeningReady(budget,baseline),true);
 assert.equal(finitePilotOpeningReady({...budget,consumed:baseline+FINITE_OPENING_CREDITS-1},baseline),true);
 assert.equal(finitePilotOpeningReady({...budget,consumed:baseline+FINITE_OPENING_CREDITS},baseline),false);
 assert.equal(finitePilotOpeningReady({...budget,remaining:FINITE_PROTECTIVE_HEADROOM-1},baseline),false);
 assert.equal(finitePilotOpeningReady({...budget,remaining:FINITE_PROTECTIVE_HEADROOM},baseline),true);
 assert.equal(finitePilotOpeningReady(budget,baseline+1),false);
 assert.equal(finitePilotOpeningReady(budget,undefined),false);
 assert.equal(finitePilotOpeningReady({...budget,active:false},baseline),false);
});
test("finite catalog excludes enhanced history and unknown methods",()=>{
 assert.equal(finitePilotCatalogAllowed("getMultipleAccounts"),true);
 assert.equal(finitePilotCatalogAllowed("getTransactionsForAddress"),false);
 assert.equal(finitePilotCatalogAllowed("sendTransaction"),false);
});
