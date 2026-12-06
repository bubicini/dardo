// One fresh bracketed multi-source batch, no signing or transaction submission.
import {readFileSync,mkdtempSync,writeFileSync} from "node:fs";
import {join} from "node:path";
import {DLMM} from "../live/meteora-observation.mjs";
import {readReleaseSourceBatch} from "../live/release-source-batch.mjs";
import {configuredGovernor} from "./governor.mjs";
import {mainnetRead,compatibility} from "./source.mjs";
let governor,calls=0;
const emit=(kind,x={})=>console.log(JSON.stringify({kind,...x},(_,v)=>typeof v==="bigint"?String(v):v));
try{
 governor=configuredGovernor();if(!governor||!process.env.HELIUS_API_KEY)throw Error("developer-mainnet-unconfigured");
 const rpc=mainnetRead(process.env.HELIUS_API_KEY,{take(method,params){if(calls>=40)return "credit_budget";const deny=governor.take(method,params,3);if(!deny)calls++;return deny;}});
 await rpc("getGenesisHash",[],3);
 const pumpGuard=compatibility(rpc,JSON.parse(readFileSync(new URL("./census-observed-pins.json",import.meta.url),"utf8"))),dlmmCapture=compatibility(rpc,null,Date.now,[DLMM]);
 const result=await readReleaseSourceBatch({rpc,pumpGuard,dlmmCapture});
 const directory=mkdtempSync(".dardo-data/release-source-batch-");
 writeFileSync(join(directory,"summary.json"),JSON.stringify(result,(_,v)=>typeof v==="bigint"?String(v):v,2));
 emit("DARDO_RELEASE_SOURCE_BATCH",{...result,directory});
}catch(e){emit("DARDO_RELEASE_SOURCE_BATCH_BLOCKED",{reason:/^[a-z0-9-]{1,100}$/.test(e?.message??"")?e.message:"candidate-batch-failed"});process.exitCode=1;}
finally{emit("DARDO_RELEASE_SOURCE_BATCH_USAGE",{calls,remaining:governor?.status().remaining,chainWrites:0});governor?.close();}
