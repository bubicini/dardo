// Reuse completed evidence, no RPC or public API call. No source promotion.
import {readFileSync,writeFileSync,mkdirSync} from "node:fs";
import {buildReleaseCommercialQueue} from "./release-commercial-queue.mjs";
const commercial=JSON.parse(readFileSync(process.argv[2],"utf8")),reserve=JSON.parse(readFileSync(process.argv[3],"utf8"));
if(process.argv.length!==4)throw Error("commercial-queue-arguments");
const rows=buildReleaseCommercialQueue(commercial,reserve);
const report={kind:"DARDO_RELEASE_COMMERCIAL_QUEUE",scope:"existing-curated-mints-not-global-ranking",orderedBy:["marketCapUsd","poolLiquidityUsd","volume24hUsd"],rows,commercialObservedAt:commercial.observedAt,executionAuthorized:false};
mkdirSync(".dardo-data",{recursive:true});writeFileSync(".dardo-data/release-commercial-queue.json",JSON.stringify(report,null,2),{mode:0o600});
console.log(JSON.stringify(report));
