// Public documented DEX Screener endpoint; commercial metadata only, no signing or oracle.
import {mkdirSync,mkdtempSync,writeFileSync} from "node:fs";
import {join} from "node:path";
import {MARKET_SEEDS,COMMERCIAL_FLOORS,screenCommercial} from "./commercial-rank.mjs";
try{
 const seeds=MARKET_SEEDS;
 const url="https://api.dexscreener.com/tokens/v1/solana/"+seeds.map(s=>s.mint).join(",");
 const response=await fetch(url,{redirect:"error",signal:AbortSignal.timeout(15000),headers:{accept:"application/json"}});
 if(!response.ok)throw Error("commercial-http-"+response.status);
 const body=await response.text();if(body.length>4000000)throw Error("commercial-response-size");
 const pairs=JSON.parse(body),observedAt=Date.now();
 const rows=screenCommercial(seeds,pairs,observedAt);
 mkdirSync(".dardo-data",{recursive:true});
 const dir=mkdtempSync(".dardo-data/commercial-shortlist-");
 const result={source:"DEX Screener public token-pair endpoint",observedAt,floors:COMMERCIAL_FLOORS,rows,
  pumpCandidates:rows.filter(r=>r.launchpad==="pump.fun"&&r.commercialPass).map(r=>r.mint),
  stonkCandidates:rows.filter(r=>r.launchpad==="stonkFUN"&&r.commercialPass).map(r=>r.mint),
  executionAuthorized:false,scope:"curated-mints-only; reported per-pool metrics; not canonical proof, sustained historical volume or verified effective depth"};
 writeFileSync(join(dir,"pairs.json"),body);writeFileSync(join(dir,"commercial.json"),JSON.stringify(result,null,2));
 console.log(JSON.stringify({kind:"COMMERCIAL_SHORTLIST_COMPLETE",directory:dir,...result}));
}catch(e){console.log(JSON.stringify({kind:"COMMERCIAL_SHORTLIST_BLOCKED",reason:/^commercial-[a-z0-9-]+$/.test(e?.message??"")?e.message:"public-data-unavailable"}));process.exitCode=1;}
