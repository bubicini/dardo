// Read-only upgrade quote: no signer, stage, transfer, renewal or transaction.
import assert from "node:assert/strict";
import {readFileSync,lstatSync,existsSync,mkdtempSync,writeFileSync} from "node:fs";
import {join} from "node:path";
import {homedir} from "node:os";
import {createHash} from "node:crypto";
import {DatabaseSync} from "node:sqlite";
import {PublicKey,SystemProgram} from "@solana/web3.js";
import {Program} from "@coral-xyz/anchor";
import {FEATURES} from "./gate5e-rehearsal.mjs";
import {candidateScope} from "../hybrid/multivenue-oracle-policy.mjs";
import {marketAddresses,proposeTestLimits,buildMarketProvision} from "./multivenue-provision.mjs";
import {migrationProof} from "../market-data/wire.mjs";
import {APPROVED,CANDIDATE} from "./manifest.mjs";
import {METADATA,MINIMUM_EXTEND_BYTES,programData} from "./gate5e-rehearsal.mjs";
import {configuredGovernor} from "../market-data/governor.mjs";
import {helius} from "../live/runtime.mjs";
import {AMM} from "../live/pumpswap.mjs";
import {verifyHybridDeployment,HYBRID_ELF_SHA} from "../hybrid/review-gateway.mjs";
import {candidateCoder,hybridRentSizes,readHybridSnapshot} from "../hybrid/snapshot.mjs";
import {parseOraclePrefix} from "../hybrid/activation-oracle-prefix.mjs";
import {MULTIVENUE_ELF_SHA,MULTIVENUE_IDL_SHA} from "../../packages/sdk/hybrid-risk-v2.ts";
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
 assert.equal(sha(newElf),MULTIVENUE_ELF_SHA);assert.equal(sha(newIdl),MULTIVENUE_IDL_SHA);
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
 const full=await c.getProgramAccounts(HYBRID_PROGRAM_ID,{commitment:"finalized",withContext:true,minContextSlot:d.context});
 assert.ok(safe(full.context.slot)&&full.context.slot>=d.context&&Array.isArray(full.value)&&full.value.length<=512,"Full inventory unavailable");
 const oldProgram=new Program(JSON.parse(oldIdl.toString()),{}),names=new Map(oldProgram.idl.accounts.map(a=>[Buffer.from(a.discriminator).toString("hex"),a.name]));
 const forbidden=new Set(["hybridOrder","hybridPosition","hybridPair","tradePosition"]),seen=new Set();
 for(const {pubkey,account} of full.value){
  assert.ok(account?.owner.equals(HYBRID_PROGRAM_ID)&&!account.executable&&account.data.length>=8&&!seen.has(String(pubkey)),"Inventory identity");seen.add(String(pubkey));
  const tag=Buffer.from(account.data.subarray(0,8)).toString("hex"),kind=names.get(tag);
  assert.ok(kind||["dbe7b287d19352e5","328c7c8e1abe92ff"].includes(tag),"Unknown account discriminator");
  assert.ok(!forbidden.has(kind),"Existing open order or position");
  if(["marketBook","hybridMarketBucket","hybridMasterVault","hybridMarginVault","userMargin"].includes(kind)){
   const row=coder.decode(kind,account.data);
   for(const field of ["reserved","totalLocked","longOi","shortOi","pairedNotional","locked"])if(row[field]!==undefined)assert.equal(String(row[field]),"0","Existing exposure: "+kind);
  }
 }
 const inventoryDigest=sha(JSON.stringify(full.value.map(({pubkey,account})=>[String(pubkey),account.lamports,Buffer.from(account.data).toString("base64")]).sort((a,b)=>a[0].localeCompare(b[0]))));
 const floor=full.context.slot;
 const connection={getGenesisHash:()=>c.getGenesisHash(),getMultipleAccountsInfoAndContext:(keys,opts)=>c.getMultipleAccountsInfoAndContext(keys,{...opts,commitment:"finalized"})};
 const s=await readHybridSnapshot({connection,coder,rents,registry,minContextSlot:floor});
 assert.ok(s.active&&s.capital>s.floor&&s.floor>0n&&[s.reserved,s.bucketReserved,s.longOi,s.shortOi,s.paired,s.locked].every(v=>v===0n),"Pilot not flat at approved capital");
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
 phase="loader-features";
 const featureKeys=Object.values(FEATURES).map(x=>new PublicKey(x));
 const f=await c.getMultipleAccountsInfoAndContext(featureKeys,{commitment:"finalized",minContextSlot:context.slot});
 const active=Object.fromEntries(Object.keys(FEATURES).map((k,i)=>{const x=f.value[i];return [k,!!x&&x.owner.toBase58()==="Feature111111111111111111111111111111111111"&&x.data.length===9&&x.data[0]===1&&x.data.readBigUInt64LE(1)<=BigInt(f.context.slot)];}));
 assert.ok(active.sbpfV3&&active.rejectLegacy&&active.autoResize,"Loader features changed");
 const capacity=Math.max(newElf.length,pin.capacity);
 const [oldBufferRent,newBufferRent,programRent,...accountRents]=await Promise.all([rent(METADATA.buffer+oldElf.length),rent(METADATA.buffer+newElf.length),rent(METADATA.programData+capacity),...[107,153,40,147,2256,166].map(rent)]);
 const [marketRent,bookRent,vaultRent,sourceRent,feedRent,policyV4Rent]=accountRents;
 const extensionRent=programRent>BigInt(pd.lamports)?programRent-BigInt(pd.lamports):0n,perMarketRent=marketRent+bookRent+3n*vaultRent+2n*sourceRent+feedRent+policyV4Rent;
 const uploadFeeEstimate=BigInt(Math.ceil(newElf.length/512)+200)*10000n+80000n,stagePeak=newBufferRent+extensionRent+uploadFeeEstimate,headroom=100000000n;
 const recoveryPeak=oldBufferRent+BigInt(Math.ceil(oldElf.length/512)+200)*10000n,shortfall=stagePeak+headroom>balances.deployer?stagePeak+headroom-balances.deployer:0n;
 phase="market-provision-plan";
 const targets=candidateScope.map(x=>({symbol:x.symbol??"STONK",...x,accounts:marketAddresses(x.mint)}));
 const targetKeys=targets.flatMap(t=>["market","book","lpVault","legacyMargin","feeVault","source","feed","bucket","policy"].map(k=>t.accounts[k]));
 assert.ok(new Set(targetKeys.map(String)).size===targetKeys.length,"Market PDA collision");
 const targetState=await c.getMultipleAccountsInfoAndContext(targetKeys,{commitment:"finalized",minContextSlot:f.context.slot});
 assert.ok(safe(targetState.context.slot)&&targetState.context.slot>=f.context.slot&&targetState.value.length===targetKeys.length,"Market inventory context");
 const roots=[process.cwd(),"/workspaces/dardo-gate5e","/workspaces/dardo"],locate=relative=>roots.map(r=>join(r,".dardo-data",relative)).find(existsSync);
 const evidencePins={CLAUDIA:{sha:"4d17885e40de4dcc63d8a6513f02dec1be96b4717beee99ef13d979c0fbbf6bf",depth:19405056378n},mihao:{sha:"3e9bd2af7f1be777f1ef7197c0fbd01da3d0cc0045c2f531e013c173a6d2c0a5",depth:8187823174n},NIO:{sha:"28e61cfa613158753f2fba191ed7c0a2dd9e329caffac3ead3e4d1d7f1899590",depth:4740956338n}};
 const block=await c.getLatestBlockhashAndContext({commitment:"finalized",minContextSlot:targetState.context.slot});
 const rows=[];
 for(const [i,t] of targets.entries()){
  const existing=targetState.value.slice(i*9,i*9+9).map((x,j)=>x?String(targetKeys[i*9+j]):null).filter(Boolean);
  const {accounts,...scope}=t;
  const rowBase={...scope,accounts:Object.fromEntries(Object.entries(accounts).map(([k,v])=>[k,String(v)])),existing,estimatedRentLamports:perMarketRent};
  if(existing.length){rows.push({...rowBase,blocked:"existing-target-accounts-require-reconciliation"});continue;}
  if(t.symbol==="STONK"){rows.push({...rowBase,blocked:"native-pool-age-evidence-required",historicalCandidateDepth:"27790580615"});continue;}
  const evidence=evidencePins[t.symbol],path=locate("pump-mode-review-T4zIhg/"+t.mint+".json");
  if(!path){rows.push({...rowBase,blocked:"cached-source-proof-unavailable"});continue;}
  const bytes=readFileSync(path);assert.equal(sha(bytes),evidence.sha,"Historical snapshot hash changed");
  const {proof:p}=JSON.parse(bytes),receipt=locate("pump-migration-review-3s8lZf/"+p.signature+".json");
  if(!receipt){rows.push({...rowBase,blocked:"cached-migration-unavailable"});continue;}
  const raw=JSON.parse(readFileSync(receipt)),proof=migrationProof(raw,p.signature).find(x=>x.mint===t.mint&&x.pool===t.pool&&x.slot===p.slot&&x.time===p.time);
  assert.ok(proof&&raw.meta?.err===null&&safe(proof.time)&&proof.time>0,"Historical migration proof mismatch");
  const limits=proposeTestLimits(s.capital,s.floor,evidence.depth),age=Math.floor(Date.now()/1000)-proof.time;
  const proposedEvidenceHash=sha(json({scope:"devnet-test-sol-only-proposal",mint:t.mint,pool:t.pool,program:t.program,payloadSha:t.payloadSha,createdAt:proof.time,limits,sourceSnapshot:evidence.sha,inventoryDigest}));
  const groups=await buildMarketProvision({idlBytes:newIdl,mint:t.mint,createdAt:BigInt(proof.time),limits,evidenceHash:proposedEvidenceHash,expiresAtSlot:BigInt(targetState.context.slot+100000),blockhash:block.value.blockhash});
  rows.push({...rowBase,createdAt:proof.time,ageSeconds:age,age100xEligible:age>=2592000,historicalCandidateDepth:evidence.depth,limits,proposedEvidenceHash,exampleExpirySlot:targetState.context.slot+100000,groups,approved:false});
 }
 const marketRentTotal=perMarketRent*BigInt(targets.length),adminFees=60000n*BigInt(targets.length),workerBudget={oracleWrites:1200,oracleLamports:12000000n,keeperLamports:1000000n};
 const lack=(need,balance)=>need>balance?need-balance:0n;
 const report={kind:"DARDO_V4_RELEASE_PLAN",context:targetState.context.slot,oldDeployment:pin,candidate:{elfSha:MULTIVENUE_ELF_SHA,idlSha:MULTIVENUE_IDL_SHA,bytes:newElf.length,estimatedCapacity:capacity},flat:true,inventoryDigest,inventoryAccounts:full.value.length,journals:{owner,keeper,oracleAttempts:prefix.ordered.length,oracleDigest:prefix.digest},vault:{capital:s.capital,floor:s.floor,free:s.capital-s.floor},balances,missingRoles,loaderFeatures:active,
 quote:{newBufferRent,extensionRent,uploadFeeEstimate,stagePeak,headroom,stageShortfall:shortfall,separateRecoveryBufferEstimate:recoveryPeak,marketRentTotal,adminFees,workerBudget,roleShortfalls:{admin:lack(marketRentTotal+adminFees+30000000n,balances.admin),oracle:lack(workerBudget.oracleLamports+20000000n,balances.oracle),keeper:lack(workerBudget.keeperLamports+10000000n,balances.keeper)},feesAreEstimate:true,includesNoNewMasterCapital:true},
 markets:rows,executionAuthorized:false,sourceIntegrityProven:false,economicPolicyApproved:false};
 const directory=mkdtempSync(".dardo-data/v4-release-plan-");
 writeFileSync(join(directory,"plan.json"),json(report),{mode:0o600,flag:"wx"});
 console.log(json({...report,markets:rows.map(({groups,accounts,...x})=>({...x,groups:groups?.map(({instructions,...g})=>g)})),directory}));
 console.log("DARDO_V4_RELEASE_PLAN_COMPLETE");
}catch(e){console.log(json({kind:"DARDO_V4_RELEASE_PLAN_BLOCKED",phase,reason:e instanceof assert.AssertionError?String(e.message).split("\n")[0]:/^[A-Za-z0-9 :_-]{1,120}$/.test(e?.message??"")?e.message:"read-or-custody-unavailable",executionAuthorized:false}));process.exitCode=1;}
finally{governor?.close();}
