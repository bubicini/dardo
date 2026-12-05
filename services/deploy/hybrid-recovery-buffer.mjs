// Read-only guard for the exact wallet-first replacement buffer.
// No signer loading or writes. Output is JSON only; never print RPC URLs.
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {PublicKey,SystemProgram} from "@solana/web3.js";
import {configuredGovernor} from "../market-data/governor.mjs";
import {helius,requireCluster} from "../live/runtime.mjs";
import {APPROVED} from "./manifest.mjs";
import {program,programData,verifyDeployment,verifyBuffer,sha256} from "./gate5e-rehearsal.mjs";
import {writeTransaction} from "./upload-plan.mjs";
const priorKey=new PublicKey("DqMsLKoPV77wQiYKAyh9c4AsrgN4H3dAmqsvdggQ19ot");
const payer=new PublicKey(APPROVED.deployer),authority=new PublicKey(APPROVED.upgrade);
const currentSha="7e02d9811a9ff6dc8a1b563359cdcb0269b6c60ded60b711397036c893774234";
const priorSha="c7eeb44700fc4fc00d54e37a9bba7ef1f7a56ae06cb1c902a34a1e5f880c344b";
async function main(){
 assert.ok(configuredGovernor(),"Shared RPC budget required");
 const [mode,address]=process.argv.slice(2);
 assert.ok((mode==="before"&&!address)||(mode==="absent"&&address)||(mode==="verified"&&address),"Invalid read-only mode");
 const replacement=address?new PublicKey(address):null;
 assert.ok(!replacement||![program,programData,payer,authority,priorKey,PublicKey.default].some(k=>k.equals(replacement)),"Replacement address collision");
 const current=readFileSync(".dardo-data/wallet-first-pilot/adaptive_perps.so"),prior=readFileSync(".dardo-data/gate6f-devnet-pilot/adaptive_perps.so");
 assert.equal(sha256(current),currentSha);assert.equal(current.length,777920);
 assert.equal(sha256(prior),priorSha);
 const rpc=helius("devnet");await requireCluster(rpc);const c=rpc.connection;
 const keys=[program,programData,payer,priorKey,...(replacement?[replacement]:[])];
 const {context,value}=await c.getMultipleAccountsInfoAndContext(keys,"finalized");
 assert.ok(Number.isSafeInteger(context.slot)&&context.slot>=529549312&&value.length===keys.length,"Invalid finalized snapshot");
 const installed=verifyDeployment(value[0],value[1],current,authority);
 assert.equal(installed.slot,529549312,"Installed deployment changed");
 const wallet=value[2];assert.ok(wallet&&wallet.owner.equals(SystemProgram.programId)&&!wallet.executable&&wallet.data.length===0&&Number.isSafeInteger(wallet.lamports)&&wallet.lamports>=0,"Invalid deployer");
 const old=value[3];verifyBuffer(old,prior,authority);
 const [priorRent,replacementRent,block]=await Promise.all([c.getMinimumBalanceForRentExemption(37+prior.length,"finalized"),c.getMinimumBalanceForRentExemption(37+current.length,"finalized"),c.getLatestBlockhashAndContext({commitment:"finalized",minContextSlot:context.slot})]);
 assert.ok(Number.isSafeInteger(priorRent)&&priorRent>0&&Number.isSafeInteger(replacementRent)&&replacementRent>0&&old.lamports>=priorRent&&block.context.slot>=context.slot,"Invalid rent/context");
 const write=writeTransaction({payer,authority,buffer:replacement??priorKey,blockhash:block.value.blockhash},0,Buffer.of(0),false);
 const fee=(await c.getFeeForMessage(write.compileMessage(),{commitment:"finalized",minContextSlot:context.slot})).value;
 assert.ok(Number.isSafeInteger(fee)&&fee>0&&fee<=20000,"Unexpected write fee");
 const estimate=replacementRent+(Math.ceil(current.length/512)+104)*fee;
 let verified=null;
 if(mode==="absent")assert.equal(value[4],null,"Replacement already exists; reconcile, never retry blindly");
 if(mode==="verified"){
  const a=value[4];verifyBuffer(a,current,authority);
  assert.ok(Number.isSafeInteger(a.lamports)&&a.lamports>=replacementRent,"Replacement rent shortfall");
  verified={address:replacement.toBase58(),sha:currentSha,lamports:a.lamports,capacity:current.length,authority:authority.toBase58()};
 }
 console.log(JSON.stringify({context:context.slot,installed,payerLamports:wallet.lamports,prior:{address:priorKey.toBase58(),sha:priorSha,lamports:old.lamports,authority:authority.toBase58()},replacementRent,writeFee:fee,estimatedStageLamports:estimate,headroom:100000000,verified,executionAuthorized:false},null,2));
}
main().catch(e=>{console.error("Recovery buffer inspection blocked: "+(e instanceof assert.AssertionError?String(e.message).split("\n")[0]:"configuration, transport or invalid RPC response"));process.exitCode=1;});
