// Read-only current pool evidence, reuses three previously verified migration receipts.
import {readFileSync,mkdtempSync,writeFileSync} from "node:fs";
import {join} from "node:path";
import {PublicKey} from "@solana/web3.js";
import {AMM,WSOL,TOKEN,TOKEN_2022,canonicalPool,decodeExecutionSnapshot,decodeObservationSnapshot} from "../live/pumpswap.mjs";
import {mainnetRead,compatibility} from "./source.mjs";
import {configuredGovernor} from "./governor.mjs";
import {assert,migrationProof} from "./wire.mjs";
const input=".dardo-data/pump-migration-review-3s8lZf";
const targets=[
 ["CLAUDIA","2j5SaS7xy776qCBpyPQbZjyQSAtKiFgrwjfErthnW2ZM","2gzXesHDnraUbvf84sYD5AcZSq8kN7oF4d3E2rStEBsSNRLmNzudszaswx7giun7qHxrLWMJG1tn88X5BnR7Jk8X"],
 ["mihao","4CxjZyMNoF1p6eXHXHv1TWpS2X47CuUmLwtGe18spump","C1A9TU1DwLJdRfpYhcuc9R8PuCD6LbNfJeV2pdK75hWjQz4LiM7tYtG9yqP4Cy5akpVSWik6yQR9UwpMqpd3rmw"],
 ["NIO","7SL2VnfYsChvog5oQY9Nmtqu1wceaMiQzWoqoLQpump","21TaVwa3XV4WkTKZ11vDorvzhDrHS5Mfy9MHh75deJ4AYCeyebFfHc5eE8BT5ZHoxSkwJyb8jLqouxVdTvS3xgXi"]
];
const emit=(kind,x={})=>console.log(JSON.stringify({kind,...x},(_,v)=>typeof v==="bigint"?String(v):v));
const safe=e=>/^[a-z0-9-]{1,100}$/.test(e?.message??"")?e.message:"pool-mode-review-failed";
let governor,calls=0;
try{
 governor=configuredGovernor();assert(governor&&process.env.HELIUS_API_KEY,"developer-mainnet-unconfigured");
 const rpc=mainnetRead(process.env.HELIUS_API_KEY,{take(method,params,priority){if(calls>=40)return "credit_budget";const denied=governor.take(method,params,priority);if(!denied)calls++;return denied;}});
 await rpc("getGenesisHash",[],1);
 const guard=compatibility(rpc,JSON.parse(readFileSync(new URL("./census-observed-pins.json",import.meta.url),"utf8")));
 const before=await guard.check(),dir=mkdtempSync(".dardo-data/pump-mode-review-"),rows=[];
 for(const [symbol,mint,sig] of targets){
  const base=new PublicKey(mint),proof=migrationProof(JSON.parse(readFileSync(join(input,sig+".json"),"utf8")),sig).find(p=>p.mint===mint);
  assert(proof&&proof.pool===String(canonicalPool(base).pool),"migration-cache-mismatch");
  const m=await rpc("getAccountInfo",[mint,{commitment:"finalized",encoding:"base64",minContextSlot:before.context}],2);
  const owner=new PublicKey(m.value.owner);assert(owner.equals(TOKEN)||owner.equals(TOKEN_2022),"mint-program");
  const p=canonicalPool(base,owner),keys=[p.pool,p.base,WSOL,p.baseVault,p.quoteVault,p.global];
  const snap=await rpc("getMultipleAccounts",[keys.map(String),{commitment:"finalized",encoding:"base64",minContextSlot:Math.max(before.context,m.context.slot)}],2);
  assert(snap.context.slot>=before.context&&snap.value.length===6,"invalid-pool-snapshot");
  writeFileSync(join(dir,mint+".json"),JSON.stringify({keys:keys.map(String),snapshot:snap,proof}));
  const values=snap.value.map(v=>v&&v.data?.[1]==="base64"?{...v,owner:new PublicKey(v.owner),data:Buffer.from(v.data[0],"base64")}:null);
  const pool=values[0];assert(pool?.owner.equals(AMM)&&pool.data.length>=243,"pool-layout");
  const d=Buffer.alloc(287);pool.data.copy(d,0,0,287);
  const read=fn=>{try{const x=fn(p,values);return {mark:x.mark,depth:x.depth,base:x.base,sol:x.sol,poolMode:x.poolMode};}catch(e){return {blocked:safe(e)};}};
  const row={symbol,mint,pool:proof.pool,slot:snap.context.slot,migration:sig,length:pool.data.length,modeBytes243to245:d.subarray(243,245).toString("hex"),signedVirtualQuote:(d.readBigInt64LE(253)<<64n)|d.readBigUInt64LE(245),modeBytes261to271:d.subarray(261,271).toString("hex"),accruedProtocol:d.readBigUInt64LE(271),accruedCreator:d.readBigUInt64LE(279),strict:read(decodeExecutionSnapshot),observation:read(decodeObservationSnapshot),executionAuthorized:false};
  rows.push(row);emit("PUMP_POOL_MODE",row);
 }
 const after=await guard.check();assert(JSON.stringify(before.revisions)===JSON.stringify(after.revisions),"source-revision-changed");
 writeFileSync(join(dir,"summary.json"),JSON.stringify(rows,(_,v)=>typeof v==="bigint"?String(v):v,2));
 emit("PUMP_POOL_MODE_REVIEW_COMPLETE",{directory:dir,markets:rows.length,executionAuthorized:false});
}catch(e){emit("PUMP_POOL_MODE_REVIEW_BLOCKED",{reason:safe(e)});process.exitCode=1;}
finally{emit("USAGE_ESTIMATE",{calls,remaining:governor?.status().remaining});governor?.close();}
