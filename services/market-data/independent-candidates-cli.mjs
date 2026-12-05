// One public batch and bounded finalized read; no transactions or historical scans.
import {mkdirSync,mkdtempSync,writeFileSync} from "node:fs";
import {join} from "node:path";
import {MARKET_SEEDS} from "./commercial-rank.mjs";
import {selectIndependentHints,verifyIndependentHint} from "./independent-candidates.mjs";
import {mainnetRead} from "./source.mjs";
import {configuredGovernor} from "./governor.mjs";
const emit=(kind,x)=>console.log(JSON.stringify({kind,...x}));
let gov,calls=0;
try{
 const seeds=MARKET_SEEDS.filter(s=>["CLAUDIA","mihao","NIO","STONK"].includes(s.symbol));
 const r=await fetch("https://api.dexscreener.com/tokens/v1/solana/"+seeds.map(s=>s.mint).join(","),{redirect:"error",signal:AbortSignal.timeout(15000)});
 if(!r.ok)throw Error("public-pair-source-unavailable");
 const body=await r.text();if(body.length>4000000)throw Error("public-pair-response-size");
 const hints=selectIndependentHints(JSON.parse(body),seeds);
 gov=configuredGovernor();if(!gov||!process.env.HELIUS_API_KEY)throw Error("developer-mainnet-unconfigured");
 const rpc=mainnetRead(process.env.HELIUS_API_KEY,{take(m,p,q){if(calls>=8)return "credit_budget";const denied=gov.take(m,p,q);if(!denied)calls++;return denied;}});
 await rpc("getGenesisHash",[],1);
 const snapshot=hints.length?await rpc("getMultipleAccounts",[hints.map(h=>h.pool),{commitment:"finalized",encoding:"base64"}],2):null;
 if(snapshot&&snapshot.value.length!==hints.length)throw Error("pool-snapshot-length");
 const rows=hints.map((h,i)=>{try{return verifyIndependentHint(h,snapshot.value[i]);}catch(e){return {...h,identityVerified:false,reason:/^[a-z0-9-]{1,80}$/.test(e.message)?e.message:"pool-layout-unverified",executionAuthorized:false};}});
 mkdirSync(".dardo-data",{recursive:true});const directory=mkdtempSync(".dardo-data/independent-candidates-");
 writeFileSync(join(directory,"pairs.json"),body);
 writeFileSync(join(directory,"summary.json"),JSON.stringify({context:snapshot?.context.slot??null,rows,executionAuthorized:false},null,2));
 for(const s of seeds)emit("INDEPENDENT_POOL_CANDIDATES",{symbol:s.symbol,rows:rows.filter(r=>r.mint===s.mint)});
 emit("INDEPENDENT_CANDIDATE_REVIEW_COMPLETE",{directory,context:snapshot?.context.slot??null,verified:rows.filter(r=>r.identityVerified).length,executionAuthorized:false});
}catch(e){emit("INDEPENDENT_CANDIDATE_REVIEW_BLOCKED",{reason:/^[a-z0-9-]{1,80}$/.test(e.message)?e.message:"candidate-review-failed",executionAuthorized:false});process.exitCode=1;}
finally{emit("USAGE_ESTIMATE",{calls,remaining:gov?.status().remaining});gov?.close();}
