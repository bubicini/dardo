// One-shot historical chart repair; never enables execution.
import { readFileSync, existsSync } from "node:fs";
import { configuredGovernor } from "./governor.mjs";
import { compatibility, mainnetRead, sourceEngine } from "./source.mjs";
import { storeAt } from "./store.mjs";
import { assert, TROLL } from "./wire.mjs";
let governor, store, reads=0;
try {
  assert(process.env.DARDO_PRIVATE_RPC==="1" && process.env.DARDO_PARTIAL_RECEIPT_CHART==="1","private-rpc-required");
  const path=".dardo-data/gate6g-partial-477469907.sqlite";
  assert(existsSync(path),"historical-replay-unavailable");
  governor=configuredGovernor();
  assert(governor?.status().open,"credit_budget");
  const bounded={take(...args){if(reads>=96)return "credit_budget";const denied=governor.take(...args);if(!denied)reads++;return denied;}};
  const rpc=mainnetRead(process.env.HELIUS_API_KEY,bounded);
  await rpc("getGenesisHash",[],4);
  const pins=JSON.parse(readFileSync(process.env.DARDO_SOURCE_PINS,"utf8"));
  store=storeAt(path);
  const source=sourceEngine(rpc,store,compatibility(rpc,pins),()=>{},{partialCandidate:true});
  const mode=process.argv[2]??"arguments";
  const result=await source.replayHistoricalArguments(TROLL,mode);
  console.log(JSON.stringify({kind:mode.startsWith("amount")?"H53H_HISTORY_AMOUNT_REPLAY":"H53H_HISTORY_ARGUMENT_REPLAY",...result,rpcRequests:reads}));
} catch(error) {
  const reason=/^[a-z0-9_-]{1,100}$/.test(error?.message??"")?error.message:"historical-replay-failed";
  console.log(JSON.stringify({kind:"H53H_HISTORY_ARGUMENT_REPLAY_BLOCKED",reason,rpcRequests:reads,executionAuthorized:false}));
  process.exitCode=1;
} finally {store?.close();governor?.close();}
