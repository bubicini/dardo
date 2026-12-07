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
test("legacy pilot uses the same explicitly enabled opening guard for review and submission",()=>{
 const route=read("apps/web/app/api/hybrid/[...action]/route.ts");
 assert.match(route,/const pilotReady\s*=\s*process\.env\.DARDO_HYBRID_PILOT_EXECUTION\s*===\s*"1"\s*\?\s*pilotOpeningReady\s*:\s*undefined;/);
 assert.match(route,/openOwnerSubmission\(\{[^}\n]*assertOpeningReady:\s*pilotReady\s*,\s*sendExact\}\)/);
 assert.match(route,/createHybridRuntime\(\{\.\.\.common,ownerSubmission,pilotOpeningReady:\s*pilotReady\}\)/);
});
test("V4 requires a shared scoped opening guard at review and durable submission",()=>{
 const route=read("apps/web/app/api/hybrid/[...action]/route.ts");
 const config=read("apps/web/app/api/hybrid/config.ts");
 const runtime=read("services/hybrid/runtime.mjs");
 const gateway=read("services/hybrid/review-gateway.mjs");
 const submission=read("services/hybrid/owner-submission.mjs");
 assert.match(route,/if\(config\.revision===4\)\{\s*if\(execution\)\{\s*const openingReady=execution\.openingReady;\s*if\(!openingReady\)throw Error\("Multivenue opening readiness missing"\);/);
 assert.match(route,/openMultivenueOwnerSubmission\(\{[^}\n]*assertOpeningReady:openingReady,sendExact\}\)/);
 assert.match(route,/createHybridMultivenueExecutionRuntime\(\{\.\.\.common,ownerSubmission,executionOpeningReady:openingReady\}\)/);
 assert.match(route,/\}else handle=createHybridMultivenueReviewRuntime\(common\);/);
 assert.match(config,/const healthReady=createMultivenueReadiness\(\{root:readyRoot!,manifestSha:sha\(manifestBytes\),approvalId:approval\.id,deploymentSha:manifest\.deployment\.elfSha\}\);/);
 assert.match(config,/try\{return sha\(localFile\(oraclePath,32768\)\)===oracleDigest&&\(!finite\|\|\(mint===CLAUDIA_PILOT_MINT&&finitePilotOpeningReady\(configuredGovernor\(\)\?\.status\(\),oracle\.pilotCreditBaseline\)\)\)&&healthReady\(mint,evidenceHash\);\}catch\{return false;\}/);
 assert.match(runtime,/typeof options\.executionOpeningReady!=="function"/);
 assert.match(runtime,/pilotOpeningReady,executionOpeningReady,\.\.\.\(ownerSubmission\?/);
 assert.match(gateway,/if\(release===4\)\{req\(executionOpeningReady\?\.\(r\.mint\.toBase58\(\),s\.riskV2\.evidenceHash\)===true,/);
 assert.match(gateway,/checkOpening\(s,r,execute\);/);
 assert.match(gateway,/checkOpening\(s,x\.r,execute\);\s*const receipt=await submitReviewed\(/);
 assert.match(submission,/typeof options\.assertOpeningReady==="function"/);
 assert.match(submission,/if\(assertOpeningReady&&e\.opensExposure===true\)\{req\(\(multivenue\?assertOpeningReady\(e\.mint,e\.evidenceHash\):assertOpeningReady\(\)\)===true,/);
});
