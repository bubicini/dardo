import test from "node:test";
import assert from "node:assert/strict";
import {CLAUDIA_PILOT_MINT,oracleMarketScope,scopeOracleHealth} from "../../services/hybrid/v4-single-market-scope.mjs";
const markets=[CLAUDIA_PILOT_MINT,"mihao","NIO"].map(mint=>({mint}));
const manifest={markets},legacy={markets:markets.map((m,i)=>({mint:m.mint,evidenceHash:"e"+i}))},pilot={...legacy,pilotMint:CLAUDIA_PILOT_MINT};
test("legacy scopes remain unchanged; pilot selects only CLAUDIA",()=>{
 assert.equal(oracleMarketScope(manifest,legacy),markets);
 assert.deepEqual(oracleMarketScope(manifest,pilot),[markets[0]]);
 assert.throws(()=>oracleMarketScope(manifest,{...legacy,pilotMint:"NIO"}),/Unapproved/);
 assert.throws(()=>oracleMarketScope({markets:markets.slice(1)},pilot),/Unapproved/);
 assert.throws(()=>oracleMarketScope({markets:[markets[0],markets[0]]},pilot),/Unapproved/);
});
test("nonpilot readiness cannot leak even with ready input",()=>{
 const rows=legacy.markets.map(m=>({...m,ready:true}));
 assert.deepEqual(scopeOracleHealth(manifest,pilot,rows).map(x=>x.ready),[true,false,false]);
 assert.deepEqual(scopeOracleHealth(manifest,pilot,[]).map(x=>x.ready),[false,false,false]);
 assert.deepEqual(scopeOracleHealth(manifest,pilot,[rows[0],rows[0]]).map(x=>x.ready),[false,false,false]);
 assert.deepEqual(scopeOracleHealth(manifest,pilot,[{...rows[0],evidenceHash:"bad"}]).map(x=>x.ready),[false,false,false]);
 assert.deepEqual(scopeOracleHealth(manifest,legacy,rows).map(x=>x.ready),[true,true,true]);
});
