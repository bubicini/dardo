// Capture finalized DLMM ProgramData identity; never source approval.
import {mkdtempSync,writeFileSync} from "node:fs";
import {join} from "node:path";
import {DLMM} from "../live/meteora-observation.mjs";
import {configuredGovernor} from "./governor.mjs";
import {mainnetRead,compatibility} from "./source.mjs";
let governor,calls=0;
try{
 governor=configuredGovernor();if(!governor||!process.env.HELIUS_API_KEY)throw Error("developer-mainnet-unconfigured");
 const rpc=mainnetRead(process.env.HELIUS_API_KEY,{take(method,params,priority){if(calls>=24)return "credit_budget";const deny=governor.take(method,params,3);if(!deny)calls++;return deny;}});
 await rpc("getGenesisHash",[],3);
 const result=await compatibility(rpc,null,Date.now,[DLMM]).fingerprint();
 if(result.revisions.length!==1||result.revisions[0].program!==String(DLMM))throw Error("dlmm-fingerprint-identity");
 const evidence={kind:"DARDO_DLMM_DEPLOYED_FINGERPRINT",...result,upstreamIdlCandidate:"1532e540db41ac405dbf4c5bb2ddfceaa1f98ff1",idlCorrespondenceProven:false,executionAuthorized:false};
 const directory=mkdtempSync(".dardo-data/release-dlmm-fingerprint-");writeFileSync(join(directory,"fingerprint.json"),JSON.stringify(evidence,null,2));
 console.log(JSON.stringify({...evidence,directory}));
}catch(e){console.log(JSON.stringify({kind:"DARDO_DLMM_FINGERPRINT_BLOCKED",reason:/^[a-z0-9-]{1,100}$/.test(e?.message??"")?e.message:"fingerprint-failed"}));process.exitCode=1;}
finally{console.log(JSON.stringify({kind:"DARDO_DLMM_FINGERPRINT_USAGE",calls,remaining:governor?.status().remaining,chainWrites:0}));governor?.close();}
