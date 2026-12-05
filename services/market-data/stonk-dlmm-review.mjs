// Bounded finalized, read-only candidate evidence. No signed observations.
import {PublicKey} from "@solana/web3.js";
import {readFileSync,mkdtempSync,writeFileSync} from "node:fs";
import {join} from "node:path";
import {DLMM,STONK_POOL,readStonkPair,observeStonk} from "../live/meteora-observation.mjs";
import {configuredGovernor} from "./governor.mjs";
import {mainnetRead} from "./source.mjs";
const emit=(kind,data={})=>console.log(JSON.stringify({kind,...data},(_,v)=>typeof v==="bigint"?String(v):v));
let governor,calls=0;
try{
 governor=configuredGovernor();if(!governor||!process.env.HELIUS_API_KEY)throw Error("developer-mainnet-unconfigured");
 const rpc=mainnetRead(process.env.HELIUS_API_KEY,{take(method,params,priority){if(calls>=12)return "credit_budget";const denied=governor.take(method,params,priority);if(!denied)calls++;return denied;}});
 await rpc("getGenesisHash",[],1);
 const read=(v)=>v&&v.data?.[1]==="base64"?{...v,owner:new PublicKey(v.owner),data:Buffer.from(v.data[0],"base64")}:null;
 const first=await rpc("getAccountInfo",[String(STONK_POOL),{commitment:"finalized",encoding:"base64"}],2);
 const p=readStonkPair(read(first.value));
 const keys=[STONK_POOL,p.binArray,p.x,p.y,p.reserveX,p.reserveY];
 const snap=await rpc("getMultipleAccounts",[keys.map(String),{commitment:"finalized",encoding:"base64",minContextSlot:first.context.slot}],2);
 if(snap.context.slot<first.context.slot||snap.value.length!==keys.length)throw Error("dlmm-snapshot-context");
 const dir=mkdtempSync(".dardo-data/stonk-dlmm-review-");
 writeFileSync(join(dir,"snapshot.json"),JSON.stringify({keys:keys.map(String),snapshot:snap}));
 emit("STONK_DLMM_SNAPSHOT",{directory:dir,slot:snap.context.slot,program:String(DLMM)});
 const observation=observeStonk(p,snap.value.map(read));
 emit("STONK_DLMM_OBSERVATION",observation);
 emit("STONK_DLMM_REVIEW_COMPLETE",{directory:dir,executionAuthorized:false,depthVerified:false,revisionVerified:false});
}catch(e){emit("STONK_DLMM_REVIEW_BLOCKED",{reason:/^[a-z0-9-]{1,100}$/.test(e?.message??"")?e.message:"dlmm-rpc-or-layout-failed"});process.exitCode=1;}
finally{emit("USAGE_ESTIMATE",{calls,remaining:governor?.status().remaining});governor?.close();}
