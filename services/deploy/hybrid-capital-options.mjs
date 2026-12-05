// Read-only capital alternatives; never close or create a buffer.
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {PublicKey,SystemProgram} from "@solana/web3.js";
import {helius,requireCluster} from "../live/runtime.mjs";
import {configuredGovernor} from "../market-data/governor.mjs";
import {APPROVED} from "./manifest.mjs";
import {program,programData,verifyDeployment,verifyBuffer,sha256} from "./gate5e-rehearsal.mjs";
async function main(){
 assert.ok(configuredGovernor(),"Shared governor required");
 const current=readFileSync(".dardo-data/wallet-first-pilot/adaptive_perps.so");
 const prior=readFileSync(".dardo-data/gate6f-devnet-pilot/adaptive_perps.so");
 const hybrid=readFileSync(".dardo-data/hybrid-h31-nonfixture/adaptive_perps.so");
 assert.equal(sha256(current),"7e02d9811a9ff6dc8a1b563359cdcb0269b6c60ded60b711397036c893774234");
 assert.equal(sha256(prior),"c7eeb44700fc4fc00d54e37a9bba7ef1f7a56ae06cb1c902a34a1e5f880c344b");
 assert.equal(sha256(hybrid),"ef34d7b211126a366d60c3dd0df8f62aeb4b6f82c7d658e82f93fd93ad6d1057");
 const rpc=helius("devnet");await requireCluster(rpc);
 const c=rpc.connection,authority=new PublicKey(APPROVED.upgrade);
 const recovery=new PublicKey("DqMsLKoPV77wQiYKAyh9c4AsrgN4H3dAmqsvdggQ19ot");
 const roles=["deployer","oracle","keeper","admin","risk"];
 const {context,value}=await c.getMultipleAccountsInfoAndContext([program,programData,recovery,...roles.map(r=>new PublicKey(APPROVED[r]))],"finalized");
 assert.equal(verifyDeployment(value[0],value[1],current,authority).slot,529549312,"Installed wallet-first changed");
 const buffer=value[2];
 verifyBuffer(buffer,prior,authority);
 assert.ok(Number.isSafeInteger(context.slot)&&context.slot>=529549312&&value.length===3+roles.length,"Invalid capital snapshot");
 const roleAccounts=Object.fromEntries(roles.map((role,i)=>{
  const a=value[i+3];
  if(a===null)return [role,{status:"ABSENT_UNFUNDED",lamports:0}];
  if(!a||!a.owner.equals(SystemProgram.programId)||a.executable||a.data.length!==0||!Number.isSafeInteger(a.lamports)||a.lamports<0)return [role,{status:"INVALID_SYSTEM_ACCOUNT",lamports:null}];
  return [role,{status:"SYSTEM_ACCOUNT",lamports:a.lamports}];
 }));
 console.log(JSON.stringify({context:context.slot,roleAccounts},null,2));
 assert.ok(roleAccounts.deployer.status==="SYSTEM_ACCOUNT","Deployer is not a funded system account");
 assert.ok(Object.values(roleAccounts).every(a=>a.status!=="INVALID_SYSTEM_ACCOUNT"),"Invalid operational system account; see roleAccounts");
 const balances=Object.fromEntries(roles.map(role=>[role,roleAccounts[role].lamports]));
 const [oldBufferRent,newBufferRent,currentRent,hybridRent,priorRent]=await Promise.all([37+current.length,37+hybrid.length,45+current.length,45+hybrid.length,37+prior.length].map(n=>c.getMinimumBalanceForRentExemption(n,"finalized")));
 assert.ok(buffer.lamports>=priorRent,"Prior recovery not rent backed");
 // Same conservative write/finalize estimate as H5.1, with additional
 // replacement-stage allowance and a conservative recycle fee.
 const feeQuote=10000,headroom=100000000;
 const peak=oldBufferRent+newBufferRent+Math.max(0,hybridRent-currentRent)+(Math.ceil(current.length/512)+Math.ceil(hybrid.length/512)+200)*feeQuote+80000;
 const replacementStage=oldBufferRent+(Math.ceil(current.length/512)+100)*feeQuote+40000+headroom;
 const replacementExtraAllowance=1040000,recycleFeeAllowance=20000;
 console.log(JSON.stringify({context:context.slot,balances,roleAccounts,recovery:{address:String(recovery),lamports:buffer.lamports,sha:sha256(prior),status:"VERIFIED_RETAIN"},quote:{feeAssumptionLamports:feeQuote,headroom,peak,replacementExtraAllowance,recycleFeeAllowance,retainBothShortfall:Math.max(0,peak+headroom-balances.deployer),stageExactReplacementFirstShortfall:Math.max(0,replacementStage-balances.deployer),hypotheticalShortfallAfterReplacementAndRecycle:Math.max(0,peak+headroom+recycleFeeAllowance+replacementExtraAllowance-balances.deployer-buffer.lamports)},recoveryReplacementAuthorized:false,executionAuthorized:false},null,2));
 console.log("HYBRID_H52_CAPITAL_OPTIONS_READ_ONLY_COMPLETE");
}
main().catch(e=>{console.error("Capital options blocked: "+(e instanceof assert.AssertionError?String(e.message).split("\n")[0]:"configuration, RPC or recovery mismatch"));process.exitCode=1;});
