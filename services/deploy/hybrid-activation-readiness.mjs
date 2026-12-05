// H5.3f2: read-only activation rehearsal. No signer load or send.
import assert from "node:assert/strict";
import {readFileSync,lstatSync} from "node:fs";
import {homedir} from "node:os";
import {join} from "node:path";
import {execFileSync} from "node:child_process";
import {createHash} from "node:crypto";
import {BN,Program} from "@coral-xyz/anchor";
import {PublicKey,SystemProgram,SYSVAR_CLOCK_PUBKEY,Transaction,VersionedTransaction} from "@solana/web3.js";
import {APPROVED,CANDIDATE} from "./manifest.mjs";
import {configuredGovernor} from "../market-data/governor.mjs";
import {helius,requireCluster,pause} from "../live/runtime.mjs";
import {AMM} from "../live/pumpswap.mjs";
import {verifyHybridDeployment,HYBRID_ELF_SHA} from "../hybrid/review-gateway.mjs";
import {candidateCoder,assessHybridFeed,discoverHybridCandidates} from "../hybrid/snapshot.mjs";
import {readCoherentOracleBatch} from "../hybrid/oracle-clock.mjs";
import {createOracleTransitionGuard} from "../hybrid/oracle-transition.mjs";
import {HYBRID_PROGRAM_ID,hybridMarketAccounts} from "../../packages/sdk/hybrid.ts";
const deployment=Object.freeze({slot:529699715,authority:APPROVED.upgrade,elfLength:1133984,capacity:1133984,elfSha:HYBRID_ELF_SHA});
const payer=new PublicKey(APPROVED.deployer),admin=new PublicKey(APPROVED.admin),risk=new PublicKey(APPROVED.risk),publisher=new PublicKey(APPROVED.oracle),keeper=new PublicKey(APPROVED.keeper);
const mint=new PublicKey(CANDIDATE.mint),wsol=new PublicKey("So11111111111111111111111111111111111111112");
const pd=(name,...keys)=>PublicKey.findProgramAddressSync([Buffer.from(name),...keys.map(k=>k instanceof PublicKey?k.toBuffer():k)],HYBRID_PROGRAM_ID)[0];
const market=pd("market",mint,wsol,Buffer.from([1,0])),a=hybridMarketAccounts(market,"live"),source=pd("source-config",market);
const limits=Object.freeze({maxPositionNotional:2000000000,maxPositionReserve:20000000,maxTotalReserved:200000000,maxGrossOi:4000000000,maxSkew:2000000000,maxLeverage:100});
const policy=Object.freeze({...limits,minDepth:10000000000,minAge:2592000,maxVolatilityBps:25,utilizationBps:4000});
const root=join(homedir(),".dardo-custody"),dir=join(root,"hybrid-candidate-stage-v1");
const hash=x=>createHash("sha256").update(x).digest("hex"),bi=x=>BigInt(x.toString()),safe=n=>Number.isSafeInteger(n)&&n>=0;
const log=(kind,x)=>console.log(JSON.stringify({...x,kind},(_,v)=>typeof v==="bigint"?v.toString():v));
function privatePath(path,directory=false){const s=lstatSync(path);assert.ok((directory?s.isDirectory():s.isFile())&&s.uid===process.getuid()&&(s.mode&511)===(directory?448:384),"Private custody permissions");}
function readPrivate(path){privatePath(path);return readFileSync(path,"utf8");}
function system(info,absent=false){if(absent&&info===null)return 0;assert.ok(info&&info.owner.equals(SystemProgram.programId)&&!info.executable&&info.data.length===0&&safe(info.lamports),"Role balance");return info.lamports;}
function equalLimits(actual,expected){return Object.entries(expected).every(([k,v])=>bi(actual[k])===BigInt(v));}
function eligible(q){return q.status==="Active"&&q.depth>=10000000000n&&q.age>=2592000n&&q.volatility<=25n&&q.spotFast<=10n&&q.fastSlow<=20n;}
let phase="startup";
async function main(){
 assert.equal(process.argv.length,2);privatePath(root,true);privatePath(dir,true);
 const boot=JSON.parse(readPrivate(join(dir,"bootstrap-finalized.json")));
 assert.equal(boot.finalizedSlot,529705115);assert.equal(boot.master,a.master.toBase58());assert.equal(boot.bucket,a.bucket.toBase58());assert.equal(boot.hybridActivated,false);
 assert.equal(boot.initialCapital,1000000000);assert.equal(boot.protectedFloor,100000000);assert.deepEqual(boot.limits,limits);assert.deepEqual(boot.policyProposal,policy);
 assert.ok(configuredGovernor(),"Shared governor required");
 const idl=readFileSync(".dardo-data/hybrid-h31-nonfixture/adaptive_perps.json"),coder=candidateCoder(idl),program=new Program(JSON.parse(idl.toString()),{});
 const rpc=helius("devnet");await requireCluster(rpc);const c=rpc.connection;
 phase="fresh-inventory";
 // The historical digest contains mutable oracle bytes. Do not compare it
 // to the old bootstrap digest or pretend they must be identical.
 const env={...process.env,DARDO_FINALIZED_UPGRADE_SLOT:String(deployment.slot)};delete env.DARDO_EXPECTED_INVENTORY;
 const inventory=JSON.parse(execFileSync(process.execPath,["services/deploy/hybrid-candidate-preflight.mjs",".dardo-data/wallet-first-pilot/adaptive_perps.so",".dardo-data/hybrid-h31-nonfixture/adaptive_perps.so","bootstrapped","GLGgys6swGc72Qa6cBbn3y774CRzCDiDRUrjXPvjyqtL"],{env,encoding:"utf8",timeout:90000,maxBuffer:256000,stdio:["ignore","pipe","pipe"]}));
 assert.equal(inventory.inventory.accounts,27);assert.equal(inventory.inventory.openPositions,0);assert.equal(inventory.recovery.address,"BrNhqJaxXVWg36d64TFFtB1XLgFRcmNTMYyARnFe7ZEj");
 const legacy=inventory.books.find(b=>b.address===a.book.toBase58());assert.ok(legacy&&legacy.active===true&&legacy.cap===0&&["reserved","totalLocked","longOi","shortOi"].every(k=>legacy[k]==="0"),"Legacy inventory not flat");
 phase="deployment";
 const pin=await verifyHybridDeployment(c,deployment,inventory.inventorySlot);
 const registry={mint,mode:"live",pilot:true,primary:{pool:new PublicKey(CANDIDATE.pool),program:AMM,publisher,createdAt:1745173826n}};
 const scans=await discoverHybridCandidates({connection:c,coder,registry,minContextSlot:pin.context});assert.ok([scans.orders,scans.positions,scans.pairs].every(x=>x.length===0),"Unexpected hybrid exposure");
 const keys=[a.config,market,a.book,source,a.feed,a.master,a.treasury,a.marginVault,a.bucket,a.policy,payer,admin,risk,keeper,publisher,SYSVAR_CLOCK_PUBKEY];
 const guard=createOracleTransitionGuard();
 async function state(commitment,minimum){
  const {result:{context,value},now}=await readCoherentOracleBatch({minimum,read:floor=>c.getMultipleAccountsInfoAndContext(keys,{commitment,minContextSlot:floor}),decodeClock:rows=>{
   assert.ok(Array.isArray(rows)&&rows.length===keys.length,"Activation batch");
   const clock=rows[15];assert.ok(clock&&clock.owner.toBase58()==="Sysvar1111111111111111111111111111111111111"&&!clock.executable&&clock.data.length===40,"Clock identity");
   return {slot:clock.data.readBigUInt64LE(0),now:clock.data.readBigInt64LE(32)};
  },sleep:pause});
  const decode=(name,i,size)=>{const x=value[i];assert.ok(x&&x.owner.equals(HYBRID_PROGRAM_ID)&&!x.executable&&x.data.length===size&&safe(x.lamports),"Account "+name);return coder.decode(name,x.data);};
  const cfg=decode("globalConfig",0,74),m=decode("market",1,107),book=decode("marketBook",2,153),src=decode("sourceConfig",3,147),feed=decode("priceFeed",4,2256),master=decode("hybridMasterVault",5,66),treasury=decode("hybridTreasury",6,49),margin=decode("hybridMarginVault",7,49),bucket=decode("hybridMarketBucket",8,147);
  assert.ok(cfg.admin.equals(admin)&&cfg.riskAuthority.equals(risk)&&cfg.maxLeverage===100&&m.config.equals(a.config)&&m.baseMint.equals(mint)&&m.version===1&&book.market.equals(market)&&book.config.equals(a.config)&&master.config.equals(a.config)&&treasury.master.equals(a.master)&&margin.master.equals(a.master)&&bucket.market.equals(market)&&bucket.master.equals(a.master),"Activation identity");
  assert.equal(value[9],null);assert.equal(guard({book,master,bucket,policy:null}).hybridActivated,false);
  assert.ok(equalLimits(bucket.limits,limits)&&bi(treasury.accrued)===0n&&bi(margin.locked)===0n,"Bootstrap limits or vault");
  assert.ok(src.market.equals(market)&&src.pool.equals(registry.primary.pool)&&src.sourceProgram.equals(AMM)&&src.publisher.equals(publisher)&&src.version===1&&"mainnet" in src.network&&bi(src.createdAt)===1745173826n&&feed.market.equals(market)&&feed.source.equals(source)&&feed.publisher.equals(publisher)&&bi(feed.sourceCreatedAt)===1745173826n,"Source identity");
  return {context:context.slot,value,book,bucket,feed,assessment:assessHybridFeed(feed,now),balances:{payer:system(value[10]),admin:system(value[11]),risk:system(value[12],true),keeper:system(value[13]),oracle:system(value[14])}};
 }
 phase="finalized-oracle-anchor";
 const final=await state("finalized",pin.context);
 // Read only a complete journal prefix while the single publisher is running.
 // This does not finalize the mutable journal or prove every outstanding row.
 const raw=readPrivate(join(dir,"oracle-warmup-v1.jsonl"));
 const lastNewline=raw.lastIndexOf("\n");assert.ok(lastNewline>=0,"Empty oracle journal");
 const rows=raw.slice(0,lastNewline).split("\n").filter(Boolean).map(JSON.parse);
 const intents=rows.filter(x=>x.kind==="intent");assert.ok(intents.length>=360&&intents.length<=600,"Oracle attempt bound");
 const candidates=intents.filter(x=>x.sequence===String(final.feed.latest.sequence)&&x.sourceSlot===String(final.feed.sourceSlot));
 assert.equal(candidates.length,1,"Finalized feed has no exact journal anchor");
 const anchor=candidates[0];assert.ok(/^[1-9A-HJ-NP-Za-km-z]{64,88}$/.test(anchor.signature)&&/^[0-9a-f]{64}$/.test(anchor.messageSha)&&safe(anchor.context)&&safe(anchor.fee)&&anchor.fee>0&&anchor.fee<=10000,"Invalid anchor intent");
 const status=await c.getSignatureStatuses([anchor.signature],{searchTransactionHistory:true});
 const st=status.value[0];assert.ok(status.context.slot>=anchor.context&&st?.confirmationStatus==="finalized"&&st.confirmations===null&&st.err===null&&safe(st.slot)&&st.slot>=anchor.context&&st.slot<=final.context,"Oracle anchor not finalized");
 const receipt=await c.getTransaction(anchor.signature,{commitment:"finalized",maxSupportedTransactionVersion:0});
 assert.ok(receipt?.meta&&receipt.meta.err===null&&receipt.meta.fee===anchor.fee&&receipt.slot===st.slot&&receipt.transaction.signatures[0]===anchor.signature&&hash(Buffer.from(receipt.transaction.message.serialize()))===anchor.messageSha,"Oracle anchor receipt mismatch");
 phase="confirmed-activation-state";
 // Wait for a genuinely eligible fresh state, not a cached PASS. Bound read
 // attempts and elapsed time; no relaxation of risk or freshness.
 let floor=Math.max(pin.context,scans.minContextSlot,final.context),s;
 const deadline=Date.now()+45000;
 for(let attempt=1;attempt<=12;attempt++){
  s=await state("confirmed",floor);floor=s.context;
  log("H53F2_ORACLE_READINESS_CHECK",{attempt,context:s.context,assessment:s.assessment,eligible:eligible(s.assessment),executionAuthorized:false});
  if(eligible(s.assessment)||Date.now()>=deadline||attempt===12)break;
  await pause(Math.min(3000,Math.max(0,deadline-Date.now())));
 }
 assert.ok(eligible(s.assessment),"Fresh 100x oracle window not eligible");
 const rentSizes=[66,49,147,102],rents=Object.fromEntries(await Promise.all(rentSizes.map(async n=>[n,await c.getMinimumBalanceForRentExemption(n,"finalized")])));
 assert.ok(Object.values(rents).every(n=>safe(n)&&n>0),"Rent quote");
 assert.equal(s.value[5].lamports,rents[66]+1000000000);assert.equal(s.value[6].lamports,rents[49]);assert.equal(s.value[7].lamports,rents[49]);assert.equal(s.value[8].lamports,rents[147]);
 assert.ok(s.balances.admin>=rents[102]&&s.balances.payer>=100000000+20000&&s.balances.keeper>=11000000&&s.balances.oracle>=20000000+10000,"Operational funding floor");
 const bn=x=>new BN(String(x)),args=Object.fromEntries(Object.entries(policy).map(([k,v])=>[k,["maxLeverage","maxVolatilityBps","utilizationBps"].includes(k)?v:bn(v)]));
 const ix1=await program.methods.pauseMarket().accountsStrict({config:a.config,book:a.book,authority:risk}).instruction();
 const ix2=await program.methods.activateHybridBucket(args).accountsStrict({config:a.config,master:a.master,bucket:a.bucket,book:a.book,feed:a.feed,policy:a.policy,admin,riskAuthority:risk,systemProgram:SystemProgram.programId}).instruction();
 const writable=new Set([a.book,a.bucket,a.policy,admin].map(k=>k.toBase58()));
 assert.ok([ix1,ix2].every(ix=>ix.programId.equals(HYBRID_PROGRAM_ID)&&ix.keys.filter(x=>x.isWritable).every(x=>writable.has(x.pubkey.toBase58()))),"Unexpected activation writable account");
 const block=await c.getLatestBlockhashAndContext({commitment:"confirmed",minContextSlot:s.context});
 assert.ok(block.context.slot>=s.context,"Block context");
 const tx=new Transaction({feePayer:payer,recentBlockhash:block.value.blockhash}).add(ix1,ix2);
 const msg=tx.compileMessage();assert.equal(msg.header.numRequiredSignatures,3);
 const fee=await c.getFeeForMessage(msg,{commitment:"confirmed",minContextSlot:block.context.slot});
 assert.ok(fee.context.slot>=block.context.slot&&safe(fee.value)&&fee.value>0&&fee.value<=20000,"Activation fee");
 phase="unsigned-simulation";
 const wire=tx.serialize({requireAllSignatures:false,verifySignatures:false});
 assert.ok(wire.length<=1232,"Activation packet bound");
 const sim=await c.simulateTransaction(VersionedTransaction.deserialize(wire),{sigVerify:false,commitment:"confirmed",minContextSlot:s.context,accounts:{encoding:"base64",addresses:[a.book,a.bucket,a.policy,a.master,a.treasury,a.marginVault].map(k=>k.toBase58())}});
 assert.ok(sim.context.slot>=s.context&&sim.value.err===null&&safe(sim.value.unitsConsumed)&&sim.value.unitsConsumed>0&&sim.value.unitsConsumed<=400000,"Unsigned activation simulation rejected");
 const post=sim.value.accounts;assert.ok(Array.isArray(post)&&post.length===6,"Simulated accounts");
 const decoded=(name,i,size)=>{const r=post[i];assert.ok(r&&r.owner===HYBRID_PROGRAM_ID.toBase58()&&!r.executable&&r.data[1]==="base64"&&safe(r.lamports),"Simulated account");const b=Buffer.from(r.data[0],"base64");assert.equal(b.length,size);return coder.decode(name,b);};
 const book=decoded("marketBook",0,153),bucket=decoded("hybridMarketBucket",1,147),p=decoded("hybridRiskPolicy",2,102),master=decoded("hybridMasterVault",3,66);
 assert.ok(book.terms.cap===255&&!book.active&&book.market.equals(market)&&["reserved","totalLocked","longOi","shortOi"].every(k=>bi(book[k])===0n)&&bucket.active&&bucket.market.equals(market)&&bucket.master.equals(a.master)&&["reserved","longOi","shortOi","pairedNotional"].every(k=>bi(bucket[k])===0n)&&equalLimits(bucket.limits,limits)&&p.bucket.equals(a.bucket)&&equalLimits(p.limits,policy),"Activation simulated state");
 // Only expected flag/marker and policy creation; untouched vaults exact bytes.
 for(const [i,j] of [[3,5],[4,6],[5,7]]){assert.equal(post[i].lamports,s.value[j].lamports);assert.ok(Buffer.from(post[i].data[0],"base64").equals(s.value[j].data),"Vault simulation changed");}
 assert.ok(bi(master.capital)===1000000000n&&post[2].lamports===rents[102]&&post[0].lamports===s.value[2].lamports&&post[1].lamports===s.value[8].lamports,"Activation balance change");
 const retired=createOracleTransitionGuard({allowTransition:true});assert.equal(retired({book,master,bucket,policy:p}).hybridActivated,true);
 log("HYBRID_H53F2_ACTIVATION_UNSIGNED_SIMULATION_PASS",{deployment:pin,inventory:{context:inventory.inventorySlot,accounts:27,digest:inventory.inventory.digest,oldDigestCompared:false,openPositions:0,recovery:inventory.recovery},oracleAnchor:{sequence:anchor.sequence,sourceSlot:anchor.sourceSlot,slot:receipt.slot,context:final.context,journalIntents:intents.length,fullJournalFinalized:false},oracle:s.assessment,balances:s.balances,policy,policyRent:rents[102],networkFee:fee.value,simulation:{context:sim.context.slot,unitsConsumed:sim.value.unitsConsumed,legacyCap:255,bucketActive:true,masterCapital:1000000000},hybridActivated:false,executionAuthorized:false});
}
main().catch(e=>{log("H53F2_ACTIVATION_PREFLIGHT_BLOCKED",{phase,reason:e instanceof assert.AssertionError?String(e.message).split("\n")[0]:"RPC, artifact or instruction mismatch",executionAuthorized:false});process.exitCode=1;});
