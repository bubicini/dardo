// Offline replay of saved raw native account snapshots, no market-data API.
import {readFileSync,existsSync} from "node:fs";
import {join} from "node:path";
import {createHash} from "node:crypto";
import {decodeReleaseDlmmCandidate,decodeReleasePumpCandidate} from "../live/release-source-candidate.mjs";
import {MARKET_SEEDS} from "./commercial-rank.mjs";
import {migrationProof} from "./wire.mjs";
import {STONK,STONK_POOL} from "../live/meteora-observation.mjs";
const roots=[process.cwd(),"/workspaces/dardo-gate5e","/workspaces/dardo"];
const locate=(relative)=>roots.map(r=>join(r,".dardo-data",relative)).find(existsSync);
const read=path=>{const bytes=readFileSync(path);return {sha:createHash("sha256").update(bytes).digest("hex"),data:JSON.parse(bytes.toString())};};
const rows=[];
const task=(symbol,fn)=>{try{rows.push({symbol,...fn()});}catch(e){rows.push({symbol,blocked:/^[a-z0-9-]{1,100}$/.test(e.message)?e.message:"candidate-replay-failed",executionAuthorized:false});}};
task("STONK",()=>{
 const path=locate("stonk-dlmm-review-oIgtYm/snapshot.json");if(!path)throw Error("cached-snapshot-unavailable");
 const {sha,data}=read(path);
 if(data.snapshot?.context?.slot!==477592608)throw Error("cached-snapshot-slot");
 return {...decodeReleaseDlmmCandidate({mint:String(STONK),pool:String(STONK_POOL),...data}),snapshotSha256:sha,historical:true};
});
for(const seed of MARKET_SEEDS.filter(x=>x.launchpad==="pump.fun")){
 task(seed.symbol,()=>{
  const path=locate("pump-mode-review-T4zIhg/"+seed.mint+".json");if(!path)throw Error("cached-snapshot-unavailable");
  const {sha,data}=read(path),p=data.proof;
  if(p?.mint!==seed.mint||!p.signature||!Number.isSafeInteger(p.slot)||p.slot>=data.snapshot?.context?.slot)throw Error("cached-proof-identity");
  const receipt=locate("pump-migration-review-3s8lZf/"+p.signature+".json");if(!receipt)throw Error("cached-migration-unavailable");
  const raw=read(receipt),proof=migrationProof(raw.data,p.signature).find(x=>x.mint===p.mint&&x.pool===p.pool&&x.slot===p.slot&&x.time===p.time);
  if(!proof||raw.data.meta?.err!==null)throw Error("cached-migration-invalid");
  return {...decodeReleasePumpCandidate({mint:seed.mint,pool:p.pool,keys:data.keys,snapshot:data.snapshot}),snapshotSha256:sha,migrationSha256:raw.sha,historical:true};
 });
}
console.log(JSON.stringify({kind:"DARDO_RELEASE_SOURCE_CANDIDATES",scope:"historical-raw-account-replay-candidate-only",rows,rpcRequests:0,executionAuthorized:false},(_,v)=>typeof v==="bigint"?String(v):v));
if(rows.some(x=>x.blocked))process.exitCode=1;
