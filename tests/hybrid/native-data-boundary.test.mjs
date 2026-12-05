import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync,existsSync} from "node:fs";
const root=new URL("../../",import.meta.url);
const read=p=>readFileSync(new URL(p,root),"utf8");
test("native chart has no commercial candle or cap endpoints",()=>{
 for(const p of ["apps/web/app/api/display-candles/route.ts","apps/web/app/api/commercial-caps/route.ts"])assert.equal(existsSync(new URL(p,root)),false);
 for(const p of ["apps/web/app/r07/components/trade/native-chart.tsx","apps/web/app/r07/components/trade/oracle-mark-chart.tsx","apps/web/app/r07/live-shell.tsx","apps/web/app/r07/live/commercial-caps.ts"])assert.doesNotMatch(read(p),/api\.geckoterminal|api\.dexscreener|\/api\/display-candles|\/api\/commercial-caps/i);
 assert.match(read("apps/web/app/r07/components/trade/native-chart.tsx"),/useNativeSeries\(mint, timeframe, active\)/);
 assert.match(read("apps/web/app/r07/components/trade/native-chart.tsx"),/PriceScaleMode\.Logarithmic/);
});
test("pilot route explicitly preserves both opening health guards",()=>{
 const route=read("apps/web/app/api/hybrid/[...action]/route.ts");
 assert.match(route,/assertOpeningReady:process\.env\.DARDO_HYBRID_PILOT_EXECUTION==="1"\?pilotOpeningReady:undefined/);
 assert.match(route,/pilotOpeningReady:process\.env\.DARDO_HYBRID_PILOT_EXECUTION==="1"\?pilotOpeningReady:undefined/);
});
