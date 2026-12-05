// Read-only TROLL source evidence. A single snapshot cannot approve a live
// oracle window or generic 100x; never change pins on failure.
import {readFileSync} from "node:fs";
import {PublicKey} from "@solana/web3.js";
import {CANDIDATE} from "./manifest.mjs";
import {configuredGovernor} from "../market-data/governor.mjs";
import {mainnetRead,compatibility} from "../market-data/source.mjs";
import {helius,requireCluster,sourceReader} from "../live/runtime.mjs";
import {discover} from "../live/relay.mjs";
import {TOKEN} from "../live/pumpswap.mjs";
async function main(){
 const governor=configuredGovernor(),token=process.env.HELIUS_API_KEY;
 if(!governor||!token)throw Error("missing-source-config");
 const pins=JSON.parse(readFileSync("services/market-data/census-observed-pins.json","utf8"));
 const raw=mainnetRead(token,governor);let calls=0;
 const read=(method,params,priority)=>{if(++calls>24)throw Error("source-call-bound");return raw(method,params,priority);};
 await read("getGenesisHash",[],1);
 const guard=compatibility(read,pins);
 const before=await guard.check();
 const rpc=helius("mainnet",token);await requireCluster(rpc);
 const result=await discover(sourceReader(rpc.connection),new PublicKey(CANDIDATE.mint),CANDIDATE.migration,{standardOnly:true,baseProgram:TOKEN});
 if(result.expected.pool.toBase58()!==CANDIDATE.pool)throw Error("source-pool-mismatch");
 const after=await guard.check();
 if(JSON.stringify(before.revisions)!==JSON.stringify(after.revisions))throw Error("source-revision-changed");
 const {sample,createdAt}=result;
 const age=sample.timestamp-createdAt,depth=sample.depth;
 const observedAgo=BigInt(Math.floor(Date.now()/1000))-sample.timestamp;
 const initialPilotScreen=age>=2592000n&&depth>=10000000000n&&observedAgo>=0n&&observedAgo<=15n;
 console.log(JSON.stringify({mint:CANDIDATE.mint,pool:CANDIDATE.pool,createdAt:String(createdAt),mark:String(sample.mark),depth:String(depth),slot:String(sample.sourceSlot),timestamp:String(sample.timestamp),ageSeconds:String(age),observedAgoSeconds:String(observedAgo),revisions:after.revisions,initialPilotScreen,requiresContinuousWindow:true,executionAuthorized:false},null,2));
 console.log("HYBRID_H51_SOURCE_SNAPSHOT_COMPLETE");
}
main().catch(error=>{const m=String(error?.message??"");console.error("H5.1 source blocked: "+(/^[a-z0-9-]{1,80}$/.test(m)?m:"invalid source, configuration or RPC response"));process.exitCode=1;});
