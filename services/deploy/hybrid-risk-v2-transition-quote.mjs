// Read-only upgrade quote: no signer, stage, transfer, renewal or transaction.
import assert from "node:assert/strict";
import {readFileSync,lstatSync} from "node:fs";
import {join} from "node:path";
import {homedir} from "node:os";
import {createHash} from "node:crypto";
import {DatabaseSync} from "node:sqlite";
import {PublicKey,SystemProgram} from "@solana/web3.js";
import {APPROVED,CANDIDATE} from "./manifest.mjs";
import {METADATA,MINIMUM_EXTEND_BYTES,programData} from "./gate5e-rehearsal.mjs";
import {configuredGovernor} from "../market-data/governor.mjs";
import {helius} from "../live/runtime.mjs";
import {AMM} from "../live/pumpswap.mjs";
import {verifyHybridDeployment,HYBRID_ELF_SHA} from "../hybrid/review-gateway.mjs";
import {candidateCoder,hybridRentSizes,readHybridSnapshot} from "../hybrid/snapshot.mjs";
import {parseOraclePrefix} from "../hybrid/activation-oracle-prefix.mjs";
import {RISK_V2_ELF_SHA,RISK_V2_IDL_SHA} from "../../packages/sdk/hybrid-risk-v2.ts";
import {HYBRID_PROGRAM_ID,hybridMarketAccounts} from "../../packages/sdk/hybrid.ts";
const sha=x=>createHash("sha256").update(x).digest("hex"),safe=x=>Number.isSafeInteger(x)&&x>=0;
const json=x=>JSON.stringify(x,(_,v)=>typeof v==="bigint"?String(v):v);
const root=join(homedir(),".dardo-custody"),pin={slot:529699715,authority:APPROVED.upgrade,elfLength:1133984,capacity:1133984,elfSha:HYBRID_ELF_SHA};
const loader=new PublicKey("BPFLoaderUpgradeab1e11111111111111111111111");
const registry={mint:new PublicKey(CANDIDATE.mint),mode:"live",pilot:true,primary:{pool:new PublicKey(CANDIDATE.pool),program:AMM,publisher:new PublicKey(APPROVED.oracle),createdAt:1745173826n}};
let phase="artifacts",governor;
function privateFile(p){const s=lstatSync(p);assert.ok(s.isFile()&&s.uid===process.getuid()&&(s.mode&511)===384,"Private custody file");return p;}
function journal(path,table){
 const db=new DatabaseSync(privateFile(path),{readOnly:true});
 try{const row=db.prepare("SELECT count(*) AS attempts, sum(CASE WHEN state='PENDING' THEN 1 ELSE 0 END) AS pending FROM "+table).get();
 assert.ok(safe(row.attempts)&&Number(row.pending??0)===0,"Unresolved old execution journal");
 return {attempts:row.attempts,pending:0};}finally{db.close();}
}
try{
 assert.equal(process.argv.length,6,"Explicit artifact paths required");
 const [oldElf,oldIdl,newElf,newIdl]=process.argv.slice(2).map(p=>readFileSync(p));
 assert.equal(sha(oldElf),HYBRID_ELF_SHA);assert.equal(oldElf.length,pin.elfLength);
 assert.equal(sha(newElf),RISK_V2_ELF_SHA);assert.equal(sha(newIdl),RISK_V2_IDL_SHA);
 assert.ok(newElf.length>=64&&newElf.length<=2000000&&newElf.subarray(0,6).toString("hex")==="7f454c460201"&&newElf.readUInt16LE(18)===247&&newElf.readUInt32LE(48)===3,"Candidate SBPF");
 const coder=candidateCoder(oldIdl);
 phase="old-journals";
 const keeper=journal(join(root,"hybrid-keeper-runtime-v1","keeper.sqlite"),"attempts"),owner=journal(join(root,"hybrid-owner-runtime-v1","owner.sqlite"),"receipts");
 const prefix=parseOraclePrefix(readFileSync(privateFile(join(root,"hybrid-candidate-stage-v1","oracle-warmup-v1.jsonl")),"utf8"));
 assert.ok(prefix.ordered.every(r=>["finalized","expired"].includes(prefix.receipts.get(r.signature)?.kind)),"Oracle journal not fully reconciled");
 const last=[...prefix.ordered].reverse().find(r=>prefix.receipts.get(r.signature)?.kind==="finalized");assert.ok(last,"Missing finalized oracle receipt");
 phase="deployment";
 governor=configuredGovernor();assert.ok(governor,"Shared governor required");
 const c=helius("devnet").connection,d=await verifyHybridDeployment(c,pin,529705120);
 const rent=async n=>{const v=await c.getMinimumBalanceForRentExemption(n,"finalized");assert.ok(safe(v)&&v>0,"Rent unavailable");return BigInt(v);};
 const rents=new Map(await Promise.all(hybridRentSizes.map(async n=>[n,await rent(n)])));
 phase="flat-inventory";
 let floor=d.context;
 for(const [kind,size] of [["hybridOrder",189],["hybridPosition",170],["hybridPair",245]]){
  const q=await c.getProgramAccounts(HYBRID_PROGRAM_ID,{commitment:"finalized",withContext:true,minContextSlot:floor,dataSlice:{offset:0,length:0},filters:[{dataSize:size},{memcmp:coder.memcmp(kind)}]});
  assert.ok(safe(q.context.slot)&&q.context.slot>=floor&&Array.isArray(q.value)&&q.value.length===0,"Existing hybrid order or position");floor=q.context.slot;
 }
 const connection={getGenesisHash:()=>c.getGenesisHash(),getMultipleAccountsInfoAndContext:(keys,opts)=>c.getMultipleAccountsInfoAndContext(keys,{...opts,commitment:"finalized"})};
 const s=await readHybridSnapshot({connection,coder,rents,registry,minContextSlot:floor});
 assert.ok(s.active&&s.capital===1000000000n&&s.floor===100000000n&&[s.reserved,s.bucketReserved,s.longOi,s.shortOi,s.paired,s.locked].every(v=>v===0n),"Pilot not flat at approved capital");
 assert.equal(String(s.oracle.sequence),last.sequence,"Oracle journal sequence mismatch");
 const a=hybridMarketAccounts(s.market,"live");
 phase="loader-rent-and-funding";
 const roles=["deployer","upgrade","admin","risk","oracle","keeper"],keys=[programData,a.policy,a.feed,...roles.map(k=>new PublicKey(APPROVED[k]))];
 const {context,value}=await c.getMultipleAccountsInfoAndContext(keys,{commitment:"finalized",minContextSlot:s.context});
 assert.ok(safe(context.slot)&&context.slot>=s.context&&value.length===keys.length,"Quote context");
 const [pd,policy,feed,...wallets]=value;
 assert.ok(pd&&pd.owner.equals(loader)&&!pd.executable&&pd.data.length===45+pin.capacity&&pd.data.readUInt32LE(0)===3&&pd.data.readBigUInt64LE(4)===BigInt(pin.slot)&&pd.data[12]===1&&new PublicKey(pd.data.subarray(13,45)).toBase58()===pin.authority&&sha(pd.data.subarray(45))===HYBRID_ELF_SHA&&safe(pd.lamports),"Loader revision changed");
 assert.ok(policy&&policy.owner.equals(HYBRID_PROGRAM_ID)&&!policy.executable&&policy.data.length===102&&safe(policy.lamports),"V1 policy changed");
 assert.ok(feed&&feed.owner.equals(HYBRID_PROGRAM_ID)&&!feed.executable&&feed.data.length===2256,"Feed identity");
 const decodedFeed=coder.decode("priceFeed",feed.data);
 assert.equal(String(decodedFeed.latest.sequence),last.sequence);assert.equal(String(decodedFeed.sourceSlot),last.sourceSlot);
 // A finalized null account is an unfunded address, not a malformed
 // system account. This is a quote only: zero does not authorize a signer.
 const missingRoles=[];
 const balances=Object.fromEntries(roles.map((k,i)=>{
  const x=wallets[i];
  if(x===null){missingRoles.push(k);return [k,0n];}
  assert.ok(x&&x.owner.equals(SystemProgram.programId)&&!x.executable&&x.data.length===0&&safe(x.lamports),"Invalid role account: "+k);
  return [k,BigInt(x.lamports)];
 }));
 const capacity=newElf.length<=pin.capacity?pin.capacity:Math.max(newElf.length,pin.capacity+MINIMUM_EXTEND_BYTES);
 const [oldBufferRent,newBufferRent,programRent,policyRent]=await Promise.all([rent(METADATA.buffer+oldElf.length),rent(METADATA.buffer+newElf.length),rent(METADATA.programData+capacity),rent(166)]);
 const extensionRent=programRent>BigInt(pd.lamports)?programRent-BigInt(pd.lamports):0n;
 const policyRentDelta=policyRent>BigInt(policy.lamports)?policyRent-BigInt(policy.lamports):0n;
 const feeEstimate=(BigInt(Math.ceil(oldElf.length/512)+Math.ceil(newElf.length/512)+200)*10000n)+80000n;
 const peak=oldBufferRent+newBufferRent+extensionRent+feeEstimate,headroom=100000000n;
 const shortfall=peak+headroom>balances.deployer?peak+headroom-balances.deployer:0n;
 console.log(json({kind:"DARDO_RISK_V2_TRANSITION_QUOTE",context:context.slot,oldDeployment:pin,candidate:{elfSha:RISK_V2_ELF_SHA,idlSha:RISK_V2_IDL_SHA,bytes:newElf.length,proposedCapacity:capacity},flat:true,journals:{owner,keeper,oracleAttempts:prefix.ordered.length,oracleDigest:prefix.digest},source:{sequence:last.sequence,status:s.oracle.status},balances,missingRoles,quote:{oldBufferRent,newBufferRent,extensionRent,policyRentDelta,feeEstimate,peak,headroom,shortfall,feesAreEstimate:true,excludesStageRentAndWorkerRenewal:true},proposal:{scope:"devnet-only-technical-pilot",stressPositionNotional:"1000000000",stressGrossOi:"2000000000",maxPositionReserve:String(s.limits.maxPositionReserve),sourceCapRule:"existing-coherent-window-only",independentSourceProven:false,sourceErrorCalibrated:false,approved:false},executionAuthorized:false}));
}catch(e){console.log(json({kind:"DARDO_RISK_V2_TRANSITION_BLOCKED",phase,reason:e instanceof assert.AssertionError?String(e.message).split("\n")[0]:"read-or-custody-unavailable",executionAuthorized:false}));process.exitCode=1;}
finally{governor?.close();}
