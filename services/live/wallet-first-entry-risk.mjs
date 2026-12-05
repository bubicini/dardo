// Read-only diagnostic for the live private Devnet admission policy.
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {PublicKey} from "@solana/web3.js";
import {helius,requireCluster} from "./runtime.mjs";
import {program,programData,sha256,verifyDeployment} from "../deploy/gate5e-rehearsal.mjs";
import {APPROVED} from "../deploy/manifest.mjs";
import {readTerminal} from "../../apps/web/app/r07/live/state.ts";
import {availableLeverage,openingBlocker} from "../../apps/web/app/r07/live/admission.ts";
const emit=(kind,data={})=>console.log(JSON.stringify({kind,...data},(_,v)=>typeof v==="bigint"?String(v):v));
try{
 assert(process.env.DARDO_PRIVATE_RPC==="1"&&process.env.DARDO_EXPLICIT_PROFIT_REVIEW==="1"&&process.env.DARDO_DEVNET_100X_PILOT==="1","private-pilot-required");
 const rpc=helius("devnet");await requireCluster(rpc);const c=rpc.connection;
 const elf=readFileSync(".dardo-data/wallet-first-pilot/adaptive_perps.so");
 assert(elf.length===777920&&sha256(elf)==="7e02d9811a9ff6dc8a1b563359cdcb0269b6c60ded60b711397036c893774234","candidate-artifact");
 const deployed=await c.getMultipleAccountsInfoAndContext([program,programData],"finalized");
 const current=verifyDeployment(deployed.value[0],deployed.value[1],elf,new PublicKey(APPROVED.upgrade));
 assert.equal(current.slot,529549312,"unexpected-deployment-slot");
 const s=await readTerminal(c,null,deployed.context.slot);
 assert(s.pilot&&s.profitPolicy&&s.terms.cap===0n,"pilot-policy-missing");
 // Capacity projection only; no invented wallet balance shown or used for signing.
 const projection={...s,margin:{free:(1n<<64n)-1n,locked:0n,nonce:0n}};
 const margin=10000000n;
 const long=availableLeverage(projection,"long",margin),short=availableLeverage(projection,"short",margin);
 emit("WALLET_FIRST_ENTRY_RISK",{market:s.market,active:s.active,oracle:s.oracle,policy:s.profitPolicy,capital:s.capital,reserved:s.reserved,longOi:s.longOi,shortOi:s.shortOi,sourceCap:s.cap,testMarginLamports:margin,longMaxLeverage:long,shortMaxLeverage:short,blocker:long||short?null:openingBlocker(s,1),volatilityLimitExceeded:s.oracle.volatility>s.profitPolicy.maxVolatility,executionAuthorized:false});
}catch(e){emit("WALLET_FIRST_ENTRY_RISK_BLOCKED",{reason:e instanceof assert.AssertionError?String(e.message).split("\n")[0]:"rpc-or-runtime-check-failed"});process.exitCode=1;}
