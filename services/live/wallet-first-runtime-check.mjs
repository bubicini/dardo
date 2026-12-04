// Private Devnet wallet-first acceptance, read-only deployment and worker readiness.
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {PublicKey,SystemProgram} from "@solana/web3.js";
import {helius,requireCluster,signer} from "./runtime.mjs";
import {APPROVED,ROLE_FLOORS} from "../deploy/manifest.mjs";
import {program,programData,sha256,verifyDeployment,verifyBuffer} from "../deploy/gate5e-rehearsal.mjs";
import {readTerminal} from "../../apps/web/app/r07/live/state.ts";
const emit=(kind,data={})=>console.log(JSON.stringify({kind,...data},(_,v)=>typeof v==="bigint"?String(v):v));
try{
 const mode=process.argv[2]??"prestart";assert(["prestart","ready"].includes(mode),"invalid-mode");
 assert(process.env.DARDO_PRIVATE_RPC==="1"&&process.env.DARDO_DEVNET_100X_PILOT==="1"&&process.env.DARDO_EXPLICIT_PROFIT_REVIEW==="1","private-pilot-required");
 const old=readFileSync(".dardo-data/gate6f-devnet-pilot/adaptive_perps.so"),next=readFileSync(".dardo-data/wallet-first-pilot/adaptive_perps.so");
 assert(old.length===776400&&sha256(old)==="c7eeb44700fc4fc00d54e37a9bba7ef1f7a56ae06cb1c902a34a1e5f880c344b","recovery-artifact");
 assert(next.length===777920&&sha256(next)==="7e02d9811a9ff6dc8a1b563359cdcb0269b6c60ded60b711397036c893774234","candidate-artifact");
 const rpc=helius("devnet");await requireCluster(rpc);const c=rpc.connection;
 const recovery=new PublicKey("DqMsLKoPV77wQiYKAyh9c4AsrgN4H3dAmqsvdggQ19ot"),authority=new PublicKey(APPROVED.upgrade);
 const roles=["oracle","keeper"];
 const keys=[program,programData,recovery,...roles.map(r=>new PublicKey(APPROVED[r]))];
 const {context,value}=await c.getMultipleAccountsInfoAndContext(keys,"finalized");
 const current=verifyDeployment(value[0],value[1],next,authority);
 assert.equal(current.slot,529549312,"unexpected-deployment-slot");
 verifyBuffer(value[2],old,authority);
 assert(value[2].lamports>=await c.getMinimumBalanceForRentExemption(37+old.length,"finalized"),"recovery-buffer-rent");
 const balances={};
 for(let i=0;i<roles.length;i++){
   const role=roles[i],a=value[i+3],k=await signer(role);
   assert(k.publicKey.equals(keys[i+3]),"worker-signer");
   assert(a&&a.owner.equals(SystemProgram.programId)&&!a.executable&&a.data.length===0&&Number.isSafeInteger(a.lamports),"worker-system-account");
   balances[role]={address:String(k.publicKey),lamports:a.lamports,floor:ROLE_FLOORS[role],shortfall:Math.max(0,ROLE_FLOORS[role]-a.lamports)};
 }
 emit("WALLET_FIRST_RUNTIME_BALANCES",{current,context:context.slot,recovery:String(recovery),balances});
 assert(Object.values(balances).every(x=>x.shortfall===0),"worker-funding-required");
 if(mode==="ready"){
   const s=await readTerminal(c,null,context.slot);
   emit("WALLET_FIRST_RUNTIME_STATE",{market:s.market,mint:s.mint,active:s.active,pilot:s.pilot,walletClose:s.walletClose,cap:s.cap,oracle:s.oracle,capital:s.capital,reserved:s.reserved,longOi:s.longOi,shortOi:s.shortOi});
   assert(s.active&&s.pilot&&s.walletClose&&s.oracle.status==="Active"&&s.cap>=1&&s.cap<=100&&s.capital>0n,"live-warmup-or-state-not-ready");
   assert(s.reserved===0n&&s.longOi===0n&&s.shortOi===0n,"acceptance-requires-flat-start");
 }
 emit(mode==="ready"?"WALLET_FIRST_RUNTIME_READY":"WALLET_FIRST_RUNTIME_PRESTART_PASS");
}catch(e){emit("WALLET_FIRST_RUNTIME_BLOCKED",{reason:e instanceof assert.AssertionError?String(e.message).split("\n")[0]:"rpc-or-runtime-check-failed"});process.exitCode=1;}
