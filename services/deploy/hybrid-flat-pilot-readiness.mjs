// H5.3g: post-activation flat-pilot capital and private frontend readiness.
// Never sign, fund, provision, renew, reset, or activate.
import assert from "node:assert/strict";
import {readFileSync,lstatSync,existsSync} from "node:fs";
import {homedir} from "node:os";
import {join} from "node:path";
import {createHash} from "node:crypto";
import {PublicKey,SystemProgram} from "@solana/web3.js";
import {APPROVED,CANDIDATE} from "./manifest.mjs";
import {configuredGovernor} from "../market-data/governor.mjs";
import {helius,requireCluster} from "../live/runtime.mjs";
import {verifyHybridDeployment,HYBRID_ELF_SHA} from "../hybrid/review-gateway.mjs";
import {candidateCoder} from "../hybrid/snapshot.mjs";
import {createOracleTransitionGuard} from "../hybrid/oracle-transition.mjs";
import {parseOraclePrefix} from "../hybrid/activation-oracle-prefix.mjs";
import {parseHybridManifest} from "../hybrid/manifest.mjs";
import {createHybridKeeperExecution} from "../hybrid/keeper-execution.mjs";
import {HYBRID_PROGRAM_ID,hybridMarketAccounts} from "../../packages/sdk/hybrid.ts";
const root=join(homedir(),".dardo-custody"),dir=join(root,"hybrid-candidate-stage-v1"),keeperDir=join(root,"hybrid-keeper-runtime-v1");
const pin={slot:529699715,authority:APPROVED.upgrade,elfLength:1133984,capacity:1133984,elfSha:HYBRID_ELF_SHA};
// Derive the same market PDA as the accepted activation rehearsal; never transcribe the address.
const mint=new PublicKey(CANDIDATE.mint),wsol=new PublicKey("So11111111111111111111111111111111111111112");
const market=PublicKey.findProgramAddressSync([Buffer.from("market"),mint.toBuffer(),wsol.toBuffer(),Buffer.from([1,0])],HYBRID_PROGRAM_ID)[0],a=hybridMarketAccounts(market,"live");
const safe=n=>Number.isSafeInteger(n)&&n>=0,hash=x=>createHash("sha256").update(x).digest("hex");
function privatePath(p,d=false){const s=lstatSync(p);assert.ok((d?s.isDirectory():s.isFile())&&s.uid===process.getuid()&&(s.mode&511)===(d?448:384),"Private custody permissions");}
function read(p){privatePath(p);return readFileSync(p,"utf8");}
function system(x){assert.ok(x&&x.owner.equals(SystemProgram.programId)&&!x.executable&&x.data.length===0&&safe(x.lamports),"Role account");return x.lamports;}
async function main(){
 assert.equal(process.argv.length,2);for(const d of [root,dir,keeperDir])privatePath(d,true);
 const boot=JSON.parse(read(join(dir,"bootstrap-finalized.json")));
 assert.equal(boot.finalizedSlot,529705115);assert.equal(boot.master,a.master.toBase58());assert.equal(boot.bucket,a.bucket.toBase58());assert.equal(boot.hybridActivated,false);
 const activation=JSON.parse(read(join(dir,"activation-finalized.json")));
 assert.ok(activation.kind==="HYBRID_H53F3_ACTIVATION_FINALIZED"&&activation.signature==="4dxaE91B7zUWC2MYyKUTrmDWsSUFxb7YK12vB8LfHF7WWiXL16M3aZULLT43tARNecwpLS42GBZyiYhCKDoY9YD1"&&activation.finalizedSlot===529746373&&activation.hybridActivated===true&&activation.ownerExecutionAuthorized===false&&activation.master===a.master.toBase58()&&activation.bucket===a.bucket.toBase58()&&activation.policy===a.policy.toBase58(),"Finalized activation pin");
 const journal=parseOraclePrefix(read(join(dir,"oracle-warmup-v1.jsonl")));
 assert.ok(journal.ordered.every(r=>["finalized","expired"].includes(journal.receipts.get(r.signature)?.kind)),"Oracle journal not fully reconciled");
 const count=journal.ordered.length;assert.ok(count>=909&&count<=960,"Unexpected reconciled attempt count");
 const session=JSON.parse(read(join(dir,"oracle-activation-session.json")));
 assert.ok(session.kind==="activation-window"&&session.historyFullyReconciled===true&&safe(session.startAttempts)&&safe(session.maxWrites)&&session.startAttempts<=count&&count<=session.maxWrites&&session.maxWrites===960,"Prior oracle session mismatch");
 const manifestText=read(join(keeperDir,"manifest.json")),raw=JSON.parse(read(join(keeperDir,"approval.json")));
 assert.equal(hash(manifestText),"38dcfd5d07e8cbfe48a5344e8476e60c9afa8fda90ffaeb4f7c60c081be19f1c");assert.equal(raw.manifestSha,hash(manifestText));assert.equal(raw.id,"17b5b2d026fa8d0701c6cc9d8f14a5f4544a14bd4579808a5fbafdda14fa9257");
 const manifest=parseHybridManifest(JSON.parse(manifestText));assert.deepEqual(manifest.deployment,pin);assert.equal(raw.budgetLamports,1000000);
 const idl=readFileSync(".dardo-data/hybrid-h31-nonfixture/adaptive_perps.json"),coder=candidateCoder(idl);
 const deny=()=>{throw Error("Read-only readiness");};
 const x=createHybridKeeperExecution({manifest,idlBytes:idl,actor:new PublicKey(APPROVED.keeper),signWire:deny,connectionFor:deny,sendExact:deny,assertArmed:()=>false,approval:{id:raw.id,expiresAt:raw.expiresAt,budgetLamports:raw.budgetLamports,mode:raw.mode},journalPath:join(keeperDir,"keeper.sqlite"),createJournal:false});
 let keeperJournal;try{keeperJournal=x.status();assert.ok(keeperJournal.attempts===0&&keeperJournal.reserved===0&&keeperJournal.pending===null,"Keeper journal not empty");}finally{x.close();}
 assert.ok(configuredGovernor(),"Shared RPC budget required");
 const target=helius("devnet");await requireCluster(target);const c=target.connection;
 const deployment=await verifyHybridDeployment(c,pin,529705120);
 const keys=[a.book,a.master,a.bucket,a.policy,a.feed,...["oracle","keeper","deployer","admin"].map(k=>new PublicKey(APPROVED[k]))];
 const {context,value}=await c.getMultipleAccountsInfoAndContext(keys,{commitment:"finalized",minContextSlot:deployment.context});
 assert.ok(context.slot>=deployment.context&&value.length===keys.length,"Readiness context");
 const decode=(name,i,size)=>{const v=value[i];assert.ok(v&&v.owner.equals(HYBRID_PROGRAM_ID)&&!v.executable&&v.data.length===size,"Account identity");return coder.decode(name,v.data);};
 const book=decode("marketBook",0,153),master=decode("hybridMasterVault",1,66),bucket=decode("hybridMarketBucket",2,147),feed=decode("priceFeed",4,2256);
 const policy=decode("hybridRiskPolicy",3,102);
 const route=createOracleTransitionGuard({allowTransition:true})({book,master,bucket,policy});
 assert.ok(route.hybridActivated&&route.bucketActive&&policy.bucket.equals(a.bucket)&&BigInt(master.capital.toString())===1000000000n&&[master.reserved,bucket.reserved,bucket.longOi,bucket.shortOi,bucket.pairedNotional].every(x=>BigInt(x.toString())===0n),"Flat active pilot required");
 assert.ok(book.market.equals(market)&&book.config.equals(a.config)&&master.config.equals(a.config)&&bucket.market.equals(market)&&bucket.master.equals(a.master)&&feed.market.equals(market)&&feed.publisher.toBase58()===APPROVED.oracle,"Readiness account linkage");
 const last=[...journal.ordered].reverse().find(r=>journal.receipts.get(r.signature)?.kind==="finalized");
 assert.ok(last&&String(feed.latest.sequence)===last.sequence&&String(feed.sourceSlot)===last.sourceSlot,"Finalized feed journal mismatch");
 const balances=Object.fromEntries(["oracle","keeper","deployer","admin"].map((k,i)=>[k,system(value[5+i])]));
 const reserve=20000000,maxFee=10000,affordable=Math.floor(Math.max(0,balances.oracle-reserve)/maxFee);
 // This is a proposal only; no authority to extend the cumulative cap or transfer funds.
 const targetAttempts=360,proposedHardCap=count+targetAttempts,topup=Math.max(0,reserve+targetAttempts*maxFee-balances.oracle);
 const remainingLeaseMs=Math.max(0,raw.expiresAt-Date.now());
 const out={kind:"HYBRID_H53G_FLAT_PILOT_READY",context:context.slot,hybridActivated:true,bucketActive:true,ownerExecutionAuthorized:false,oracle:{attempts:count,finalized:journal.ordered.filter(r=>journal.receipts.get(r.signature)?.kind==="finalized").length,expired:journal.ordered.filter(r=>journal.receipts.get(r.signature)?.kind==="expired").length,sequence:last.sequence,priorAuthorizedCap:session.maxWrites,priorRemaining:session.maxWrites-count,hardCap:960,hardCapRemaining:960-count,affordableAdditionalAttempts:affordable,reserveLamports:reserve,maxFeeLamports:maxFee},balances,keeper:{approvalExpiresAt:raw.expiresAt,remainingLeaseMs,needsRenewalForThirtyMinuteWindow:remainingLeaseMs<45*60000,journalAttempts:keeperJournal.attempts},proposal:{targetAdditionalAttempts:targetAttempts,proposedHardCap,requiredOracleTopupLamports:topup,maximumTopupNetworkFeeLamports:10000,deployerHeadroomAfterHypotheticalTopup:balances.deployer-topup-10000,authorizationRequired:true},executionAuthorized:false};
 const origin=process.env.DARDO_HYBRID_ORIGIN;
 assert.ok(process.env.CODESPACES==="true"&&/^[a-z0-9-]+$/.test(process.env.CODESPACE_NAME??"")&&process.env.GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN==="app.github.dev"&&origin==="https://"+process.env.CODESPACE_NAME+"-3000.app.github.dev","Private Codespaces origin required");
 assert.equal(hash(idl),"7fd1fbd75a58d0242017b70136778f0a7d4a49e2ef459997dca639172c9f8348");
 assert.deepEqual(manifest.allowedOwners,["6b9UdwXPpa8auaSkNJ9PLXirF5u1EVvMHs2e7AQpfdyi"]);
 assert.ok(!existsSync(join(root,"hybrid-owner-runtime-v1")),"Existing owner runtime; review, never recreate");
 console.log(JSON.stringify({...out,frontend:{origin,manifestSha:hash(manifestText),allowedOwners:manifest.allowedOwners,executionEnabled:false}}));
}
main().catch(e=>{console.log(JSON.stringify({kind:"H53G_FLAT_PILOT_BLOCKED",reason:e instanceof assert.AssertionError?String(e.message).split("\n")[0]:"RPC, artifact or custody mismatch",executionAuthorized:false}));process.exitCode=1;});
