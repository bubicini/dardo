#!/usr/bin/env bash
# Stopped-runtime inspection only (exclusive custody locks required).
# No signers, chain writes, journal changes or renewal authorization.
set -euo pipefail
set +x
umask 077
cd "$(git rev-parse --show-toplevel)"
[[ "${CODESPACES:-}" == true && ( $# -eq 0 || ( $# -eq 1 && "${1:-}" == --recovery-read-only ) ) ]]
RECOVERY_ONLY="${1:-}"
test -z "${VERCEL:-}"
export NODE_USE_ENV_PROXY=1 DARDO_HELIUS_BUDGET_DB="/workspaces/dardo-gate5e/.dardo-data/helius.sqlite"
test -f "$DARDO_HELIUS_BUDGET_DB"
: "${HELIUS_API_KEY:?Existing Helius configuration required}"
CUSTODY="$HOME/.dardo-custody"
RELEASE="$CUSTODY/hybrid-multivenue-release-v1"
ROOT="$RELEASE/runtime-v4"
for d in "$CUSTODY/hybrid-candidate-stage-v1" "$CUSTODY/hybrid-keeper-runtime-v1" "$CUSTODY/hybrid-owner-runtime-v1" "$RELEASE" "$ROOT"; do
 test -d "$d" && test ! -L "$d"
 test "$(stat -c '%a:%u' "$d")" = "700:$(id -u)"
done
exec 9< "$CUSTODY/hybrid-candidate-stage-v1"; flock -n 9
exec 8< "$CUSTODY/hybrid-keeper-runtime-v1"; flock -n 8
exec 6< "$CUSTODY/hybrid-owner-runtime-v1"; flock -n 6
exec 7< "$RELEASE"; flock -n 7
exec 5< "$ROOT"; flock -n 5
node --experimental-strip-types --input-type=module - "$ROOT" "$RECOVERY_ONLY" <<'NODE'
import {DatabaseSync} from "node:sqlite";
import {lstatSync,readFileSync} from "node:fs";
import {join} from "node:path";
import {PublicKey} from "@solana/web3.js";
import {parseHybridMultivenueManifest} from "./services/hybrid/manifest.mjs";
import {parseMultivenueOracleApproval,sha256} from "./services/hybrid/multivenue-oracle-policy.mjs";
import {verifyHybridMultivenueDeployment} from "./services/hybrid/review-gateway.mjs";
import {candidateMultivenueCoder,readHybridSnapshot,hybridRentSizes,discoverHybridCandidates} from "./services/hybrid/snapshot.mjs";
import {helius,requireCluster} from "./services/live/runtime.mjs";
import {configuredGovernor} from "./services/market-data/governor.mjs";
import {planV4SingleMarket} from "./services/market-data/v4-pilot-budget.mjs";
import {finitePilotAdmission,FINITE_OPENING_CREDITS,FINITE_ADMISSION_HEADROOM} from "./services/market-data/v4-finite-credit.mjs";
import {APPROVED} from "./services/deploy/manifest.mjs";
const root=process.argv[2],req=(v,m)=>{if(!v)throw Error(m)},emit=(kind,o)=>console.log(JSON.stringify({kind,...o},(_,v)=>typeof v==="bigint"?String(v):v));
const file=n=>{const p=join(root,n),s=lstatSync(p);req(s.isFile()&&s.uid===process.getuid()&&(s.mode&511)===384,"Private artifact required");return p;};
const bytes=n=>readFileSync(file(n)),read=n=>JSON.parse(bytes(n));
const dbs=[];let governor,phase="artifacts";
const db=n=>{const d=new DatabaseSync(file(n),{readOnly:true});dbs.push(d);return d;};
try{
 const mb=bytes("manifest.json"),manifest=parseHybridMultivenueManifest(JSON.parse(mb)),manifestSha=sha256(mb),coder=candidateMultivenueCoder(bytes("adaptive_perps.json"));
 const plan=read("operational-plan.json"),oracle=read("oracle-approval.json"),owner=read("owner-approval.json"),keeper=read("keeper-approval.json");
 req(plan.version===1&&[["oracle-approval.json",plan.oracle],["owner-approval.json",plan.owner],["keeper-approval.json",plan.keeper]].every(([n,v])=>bytes(n).equals(Buffer.from(JSON.stringify(v)))),"Prior plan mismatch");
 req(oracle.expiresAt===owner.expiresAt&&owner.expiresAt===keeper.expiresAt&&owner.manifestSha===manifestSha&&keeper.manifestSha===manifestSha&&keeper.ownerApprovalId===owner.id,"Matching lease required");
 parseMultivenueOracleApproval(oracle,manifest,manifestSha,owner.id,oracle.expiresAt-1);
 phase="journals";
 const o=db("oracle.sqlite"),w=db("owner.sqlite"),k=db("keeper.sqlite");
 const oracleStats=o.prepare("SELECT count(*) attempts,coalesce(sum(fee),0) fees FROM attempts").get();
 const ownerStats=w.prepare("SELECT count(*) attempts,coalesce(sum(fee),0) fees FROM receipts").get();
 const keeperStats=k.prepare("SELECT count(*) attempts,coalesce(sum(reserved),0) reserved FROM attempts").get();
 req(oracleStats.fees===oracleStats.attempts*10000&&oracleStats.attempts<=oracle.maxWrites&&oracleStats.fees<=oracle.budgetLamports&&ownerStats.attempts<=owner.maxAttempts&&keeperStats.reserved<=keeper.budgetLamports,"Journal budget mismatch");
 const groups=[
  {role:"oracle",rows:o.prepare("SELECT signature,context,height,state FROM attempts WHERE state IN ('PENDING','CONFIRMED','FAILED') AND signature NOT IN (SELECT signature FROM nonexecuted)").all()},
  {role:"owner",rows:w.prepare("SELECT signature,context,height,state FROM receipts WHERE state='PENDING'").all()},
  {role:"keeper",rows:k.prepare("SELECT signature,context,height,state FROM attempts WHERE state='PENDING'").all()}
 ];
 emit("DARDO_V4_RENEWAL_JOURNALS",{expiredAt:owner.expiresAt,leaseExpired:owner.expiresAt<=Date.now(),oracle:oracleStats,owner:ownerStats,keeper:keeperStats,unresolved:Object.fromEntries(groups.map(g=>[g.role,g.rows.length])),chainWrites:0,journalWrites:0});
 phase="devnet";
 governor=configuredGovernor();const budget=governor?.status();
 req(budget,"Shared Helius governor unavailable");
 const recovery=process.argv[3]==="--recovery-read-only";
 emit("DARDO_V4_HELIUS_BUDGET",{...budget,recoveryReadOnly:recovery,executionAuthorized:false});
 // A forecast block must not prevent bounded critical safety reads when
 // actual credits remain. Keep the ordinary execution/renewal gate intact.
 req(budget.open||(recovery&&budget.active&&budget.remaining>=110000),"Shared Helius budget required");
 const rpc=helius("devnet");await requireCluster(rpc);
 const methods=new Set(["getAccountInfoAndContext","getAccountInfo","getMultipleAccountsInfoAndContext","getProgramAccounts","getMinimumBalanceForRentExemption","getSlot","getBlockHeight","getSignatureStatuses","getTransaction","getGenesisHash"]);
 let calls=0;
 const c=recovery?new Proxy(rpc.connection,{get(target,key){
  if(typeof key!=="string"||!methods.has(key))throw Error("Recovery read method not allowed");
  return (...args)=>{req(++calls<=128&&governor.status().remaining>=101000,"Recovery read budget exhausted");return target[key](...args);};
 }}):rpc.connection;
 const pin=await verifyHybridMultivenueDeployment(c,manifest.deployment);
 const rents=new Map();for(const n of hybridRentSizes)rents.set(n,BigInt(await c.getMinimumBalanceForRentExemption(n,"confirmed")));
 const markets=[];
 for(const m of manifest.markets){
  const candidates=await discoverHybridCandidates({connection:c,coder,registry:m,minContextSlot:pin.context});
  const s=await readHybridSnapshot({connection:c,coder,rents,registry:m,...candidates,minContextSlot:Math.max(pin.context,candidates.minContextSlot??0)});
  const p=oracle.markets.find(x=>x.mint===String(m.mint));
  markets.push({mint:String(m.mint),context:s.context,slot:s.slot,status:s.oracle.status,feedHistory:s.feedHistory??null,sourceCap:s.sourceCap,entryAllowed:s.riskV2.entryAllowed,policyMatches:s.riskV2.evidenceHash===p.evidenceHash,policyExpiresAtSlot:s.riskV2.expiresAtSlot,capital:s.capital,reserved:s.reserved,locked:s.locked,longOi:s.longOi,shortOi:s.shortOi,orders:s.orders.length,positions:s.positions.length,pairs:s.pairs.length,flat:[s.reserved,s.locked,s.longOi,s.shortOi].every(x=>x===0n)&&!s.orders.length&&!s.positions.length&&!s.pairs.length});
 }
 const balances=await c.getMultipleAccountsInfoAndContext([new PublicKey(APPROVED.oracle),new PublicKey(APPROVED.keeper)],{commitment:"finalized",minContextSlot:pin.context});
 req(balances.context.slot>=pin.context&&balances.value.length===2&&balances.value.every(x=>Number.isSafeInteger(x?.lamports)),"Worker balances unavailable");
 const [oracleBalance,keeperBalance]=balances.value.map(x=>x.lamports);
 const remainingOracleWrites=Math.max(0,Math.min(4000-oracleStats.attempts,Math.floor((oracleBalance-20000000)/10000)));
 emit("DARDO_V4_RENEWAL_MARKETS",{markets,oracleBalance,keeperBalance,remainingOracleWrites,commitment:"confirmed market snapshots; finalized balances",chainWrites:0,journalWrites:0});
 phase="receipts";
 const height=await c.getBlockHeight("finalized");
 for(const g of groups){
  req(g.rows.length<=128,"Unresolved receipt bound");
  const counts={finalizedOK:0,finalizedError:0,expiredUnresolved:0,pending:0};
  if(g.rows.length){
   const r=await c.getSignatureStatuses(g.rows.map(x=>x.signature),{searchTransactionHistory:true});
   req(r.value.length===g.rows.length,"Receipt count mismatch");
   for(const [i,row] of g.rows.entries()){
    const x=r.value[i];req(r.context.slot>=row.context,"Receipt context unavailable");
    let outcome="pending";
    if(x?.confirmationStatus==="finalized"&&x.confirmations===null&&x.slot>=row.context&&Object.hasOwn(x,"err"))outcome=x.err===null?"finalizedOK":"finalizedError";
    else if(x===null&&height>row.height)outcome="expiredUnresolved";
    counts[outcome]++;
    if(recovery)emit("DARDO_V4_RECOVERY_RECEIPT_DETAIL",{role:g.role,signature:row.signature,journalState:row.state,outcome,receiptSlot:x?.slot??null,context:r.context.slot,lastValidBlockHeight:row.height,finalizedHeight:height,readOnly:true});
   }
  }
  emit("DARDO_V4_RENEWAL_RECEIPTS",{role:g.role,...counts,readOnly:true});
 }
 const minimumWrites=1116,targetWrites=1656,remainingCumulative=4000-oracleStats.attempts;
 emit("DARDO_V4_LONG_WINDOW_PREFLIGHT",{remainingCumulative,minimumWrites,targetWrites,minimumAdditionalLamports:Math.max(0,20100000+minimumWrites*10000-oracleBalance),targetAdditionalLamports:Math.max(0,20100000+targetWrites*10000-oracleBalance),minimumFeasible:remainingCumulative>=minimumWrites&&keeperBalance>=12000000,targetFeasible:remainingCumulative>=targetWrites&&keeperBalance>=12000000,chainWrites:0});
 const pilotBudget=governor.status();
 emit("DARDO_V4_SINGLE_MARKET_PREFLIGHT",{...planV4SingleMarket({attempts:oracleStats.attempts,fees:oracleStats.fees,oracleBalance,keeperBalance,budget:pilotBudget}),finiteCreditGate:finitePilotAdmission(pilotBudget),finiteOpeningCredits:FINITE_OPENING_CREDITS,finiteRequiredHeadroom:FINITE_ADMISSION_HEADROOM});
 emit("DARDO_V4_RENEWAL_CHECK",{flat:markets.every(m=>m.flat),policiesCurrent:markets.every(m=>m.entryAllowed&&m.policyMatches&&m.slot<m.policyExpiresAtSlot),remainingOracleWrites,ownerAttemptsRemaining:owner.maxAttempts-ownerStats.attempts,keeperBudgetRemaining:keeper.budgetLamports-keeperStats.reserved,unresolvedJournalRows:groups.reduce((n,g)=>n+g.rows.length,0),renewalAuthorized:false,chainWrites:0,journalWrites:0});
}catch(e){emit("DARDO_V4_RENEWAL_CHECK_BLOCKED",{phase,reason:/^[A-Za-z0-9 :_-]{1,120}$/.test(e?.message??"")?e.message:"rpc-or-artifact-unavailable",renewalAuthorized:false});process.exitCode=1;}
finally{for(const d of dbs)d.close();governor?.close();}
NODE
