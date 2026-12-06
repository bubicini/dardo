#!/usr/bin/env bash
# Stopped expired oracle recovery only. No signer, chain writes or renewal.
set -euo pipefail
set +x
umask 077
cd "$(git rev-parse --show-toplevel)"
[[ "${CODESPACES:-}" == true && ( $# -eq 0 || ( $# -eq 1 && "${1:-}" == --apply ) ) ]]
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
import {HYBRID_PROGRAM_ID,hybridMarketAccounts} from "./packages/sdk/hybrid.ts";
import {parseHybridMultivenueManifest} from "./services/hybrid/manifest.mjs";
import {parseMultivenueOracleApproval,sha256} from "./services/hybrid/multivenue-oracle-policy.mjs";
import {verifyHybridMultivenueDeployment} from "./services/hybrid/review-gateway.mjs";
import {candidateMultivenueCoder} from "./services/hybrid/snapshot.mjs";
import {recoverExpiredOracle} from "./services/hybrid/expired-oracle-recovery.mjs";
import {helius,requireCluster} from "./services/live/runtime.mjs";
import {configuredGovernor} from "./services/market-data/governor.mjs";
import {APPROVED} from "./services/deploy/manifest.mjs";
const root=process.argv[2],apply=process.argv[3]==="--apply",req=(v,m)=>{if(!v)throw Error(m)};
const file=n=>{const p=join(root,n),s=lstatSync(p);req(s.isFile()&&s.uid===process.getuid()&&(s.mode&511)===384,"Private artifact required");return p;};
const bytes=n=>readFileSync(file(n)),read=n=>JSON.parse(bytes(n)),emit=(kind,v)=>console.log(JSON.stringify({kind,...v}));
const dbs=[];let governor;
try{
 const mb=bytes("manifest.json"),manifestSha=sha256(mb),manifest=parseHybridMultivenueManifest(JSON.parse(mb)),coder=candidateMultivenueCoder(bytes("adaptive_perps.json"));
 const plan=read("operational-plan.json"),owner=read("owner-approval.json"),keeper=read("keeper-approval.json"),raw=read("oracle-approval.json");
 req(plan.version===1&&[["owner-approval.json",plan.owner],["keeper-approval.json",plan.keeper],["oracle-approval.json",plan.oracle]].every(([n,v])=>bytes(n).equals(Buffer.from(JSON.stringify(v)))),"Prior approval mismatch");
 req(raw.expiresAt===owner.expiresAt&&owner.expiresAt===keeper.expiresAt&&owner.expiresAt<=Date.now()&&owner.manifestSha===manifestSha&&keeper.manifestSha===manifestSha&&keeper.ownerApprovalId===owner.id,"Expired matching approval required");
 const approval=parseMultivenueOracleApproval(raw,manifest,manifestSha,owner.id,raw.expiresAt-1),publisher=new PublicKey(APPROVED.oracle);
 req(manifest.markets.every(m=>m.primary.publisher.equals(publisher)),"Oracle publisher mismatch");
 const db=new DatabaseSync(file("oracle.sqlite"),{readOnly:!apply});dbs.push(db);
 const w=new DatabaseSync(file("owner.sqlite"),{readOnly:true});dbs.push(w);
 const k=new DatabaseSync(file("keeper.sqlite"),{readOnly:true});dbs.push(k);
 req(w.prepare("SELECT count(*) n FROM receipts").get().n===0&&k.prepare("SELECT count(*) n FROM attempts").get().n===0,"No-trade recovery only");
 const configHash=sha256(JSON.stringify({approval,actor:String(publisher),deployment:manifest.deployment}));
 req(db.prepare("SELECT hash FROM config").get()?.hash===configHash,"Oracle journal approval mismatch");
 const st=db.prepare("SELECT count(*) attempts,coalesce(sum(fee),0) fees FROM attempts").get();
 req(st.attempts<=approval.maxWrites&&st.fees<=approval.budgetLamports,"Oracle approval budget mismatch");
 if(apply){req(db.prepare("PRAGMA journal_mode").get().journal_mode==="delete","Rollback journal mode required");db.exec("PRAGMA busy_timeout=1000; PRAGMA synchronous=FULL;");}
 governor=configuredGovernor();const budget=governor?.status();req(budget?.active&&budget.remaining>=110000,"Recovery credit headroom required");
 const rpc=helius("devnet");await requireCluster(rpc);
 const methods=new Set(["getGenesisHash","getMultipleAccountsInfoAndContext","getSlot","getBlockHeight","getSignatureStatuses","getTransaction"]);
 let calls=0;const connection=new Proxy(rpc.connection,{get(target,key){req(methods.has(key),"Recovery read method not allowed");return (...args)=>{req(++calls<=128&&governor.status().remaining>=101000,"Recovery read budget exhausted");return target[key](...args);};}});
 const pin=await verifyHybridMultivenueDeployment(connection,manifest.deployment);
 const WSOL=new PublicKey("So11111111111111111111111111111111111111112");
 const pd=(name,...keys)=>PublicKey.findProgramAddressSync([Buffer.from(name),...keys.map(k=>k instanceof PublicKey?k.toBuffer():k)],HYBRID_PROGRAM_ID)[0];
 async function readFeed(mint,floor){
  const m=manifest.markets.find(x=>String(x.mint)===mint);req(m,"Unapproved market");
  const market=pd("market",m.mint,WSOL,Buffer.from([1,0])),source=pd("source-config",market),a=hybridMarketAccounts(market,"live");
  const {context,value}=await connection.getMultipleAccountsInfoAndContext([source,a.feed],{commitment:"finalized",minContextSlot:floor});
  req(Number.isSafeInteger(context.slot)&&context.slot>=floor&&value.length===2,"Oracle state context");
  const decode=(name,i,size)=>{const x=value[i];req(x&&x.owner.equals(HYBRID_PROGRAM_ID)&&!x.executable&&x.data.length===size,"Oracle account identity");return coder.decode(name,Buffer.from(x.data));};
  const src=decode("sourceConfig",0,147),feed=decode("priceFeed",1,2256);
  req(src.market.equals(market)&&src.pool.equals(m.primary.pool)&&src.sourceProgram.equals(m.primary.program)&&src.publisher.equals(publisher)&&BigInt(src.createdAt.toString())===m.primary.createdAt&&src.version===1&&"mainnet" in src.network&&feed.market.equals(market)&&feed.source.equals(source)&&feed.publisher.equals(publisher)&&BigInt(feed.sourceCreatedAt.toString())===m.primary.createdAt,"Oracle source mismatch");
  return {context:context.slot,sequence:feed.latest.sequence.toString(),sourceSlot:feed.sourceSlot.toString()};
 }
 const result=await recoverExpiredOracle({db,connection,readFeed,allowedMints:manifest.markets.map(m=>String(m.mint)),configHash,minContextSlot:pin.context,apply});
 emit("DARDO_V4_EXPIRED_ORACLE_RECOVERY",{...result,apply,readCalls:calls});
}catch(e){emit("DARDO_V4_EXPIRED_ORACLE_BLOCKED",{reason:/^[A-Za-z0-9 :_-]{1,120}$/.test(e?.message??"")?e.message:"rpc-or-artifact-unavailable",executionAuthorized:false});process.exitCode=1;}
finally{for(const db of dbs)db.close();governor?.close();}
NODE
