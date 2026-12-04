// Read-only strict TROLL price-source check, separate from receipt history.
// Exact recently observed fingerprints; not a Mainnet risk approval.
import {readFileSync} from "node:fs";
import {PublicKey} from "@solana/web3.js";
import {configuredGovernor} from "./governor.mjs";
import {compatibility,mainnetRead} from "./source.mjs";
import {canonicalPool,observe,TOKEN} from "../live/pumpswap.mjs";
import {assert,migrationProof,TROLL} from "./wire.mjs";
let governor,calls=0;
try{
  governor=configuredGovernor();assert(governor&&process.env.HELIUS_API_KEY,"developer-mainnet-unconfigured");
  const rpc=mainnetRead(process.env.HELIUS_API_KEY,{take(method,params,priority){
    if(calls>=48)return "credit_budget";const denied=governor.take(method,params,priority);if(!denied)calls++;return denied;
  }});
  await rpc("getGenesisHash",[],1);
  const pins=JSON.parse(readFileSync(new URL("./census-observed-pins.json",import.meta.url),"utf8"));
  const guard=compatibility(rpc,pins),before=await guard.check();
  const pool=canonicalPool(new PublicKey(TROLL),TOKEN);
  const signature="3LcJn6WuBNwYHyjx6AzntY15q4gKd6ou8qdVRJGLRAhbr4Lrm8AkGJUKiB2hPXUwDNa7EcRuLQJLzn4izxy6H2kJ";
  const receipt=await rpc("getTransaction",[signature,{commitment:"finalized",encoding:"json",maxSupportedTransactionVersion:1}],2);
  const proof=migrationProof(receipt,signature).find(p=>p.mint===TROLL&&p.pool===String(pool.pool));
  assert(proof,"migration-proof-unavailable");
  const reader={snapshot:async(keys,minSlot)=>{const r=await rpc("getMultipleAccounts",[keys.map(String),{
    commitment:"finalized",encoding:"base64",minContextSlot:Math.max(before.context,minSlot??0)}],2);
    assert(r.context.slot>=Math.max(before.context,minSlot??0),"invalid-snapshot-context");
    return {context:r.context,value:r.value.map(a=>a&&a.data?.[1]==="base64"?{...a,owner:new PublicKey(a.owner),data:Buffer.from(a.data[0],"base64")}:null)};},
    blockTime:slot=>rpc("getBlockTime",[slot],2)};
  const sample=await observe(reader,pool,before.context,{standardOnly:true});
  await guard.check();
  assert(sample.depth>=10_000_000_000n&&sample.timestamp-BigInt(proof.time)>=2_592_000n,"pilot-source-risk-floor");
  console.log(JSON.stringify({kind:"TROLL_STRICT_SOURCE_PASS",mint:TROLL,pool:String(pool.pool),migration:signature,
    mark:String(sample.mark),depth:String(sample.depth),slot:String(sample.sourceSlot),timestamp:String(sample.timestamp),
    executionAuthorized:false,requiresLiveWarmup:true}));
}catch(e){console.log(JSON.stringify({kind:"PILOT_SOURCE_BLOCKED",reason:/^[a-z0-9-]{1,90}$/.test(e.message)?e.message:"source-validation-failed"}));process.exitCode=1;}
finally{if(governor){console.log(JSON.stringify({kind:"USAGE_ESTIMATE",calls,remaining:governor.status().remaining}));governor.close();}}
