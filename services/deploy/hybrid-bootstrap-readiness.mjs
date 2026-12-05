// H5.3d1: bounded private pilot bootstrap quote and unsigned Devnet simulation.
// No signers, no send method, no actual initialization, no marker or pause.
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {Program,BN} from "@coral-xyz/anchor";
import {PublicKey,SystemProgram,SYSVAR_CLOCK_PUBKEY,Transaction,VersionedTransaction} from "@solana/web3.js";
import {APPROVED,CANDIDATE} from "./manifest.mjs";
import {configuredGovernor} from "../market-data/governor.mjs";
import {helius,requireCluster} from "../live/runtime.mjs";
import {verifyHybridDeployment,HYBRID_ELF_SHA} from "../hybrid/review-gateway.mjs";
import {candidateCoder,assessHybridFeed} from "../hybrid/snapshot.mjs";
import {HYBRID_PROGRAM_ID,hybridMarketAccounts} from "../../packages/sdk/hybrid.ts";
const deployment={slot:529699715,authority:APPROVED.upgrade,elfLength:1133984,capacity:1133984,elfSha:HYBRID_ELF_SHA};
const payer=new PublicKey(APPROVED.deployer),admin=new PublicKey(APPROVED.admin),risk=new PublicKey(APPROVED.risk),publisher=new PublicKey(APPROVED.oracle);
const mint=new PublicKey(CANDIDATE.mint),wsol=new PublicKey("So11111111111111111111111111111111111111112");
const pd=(name,...keys)=>PublicKey.findProgramAddressSync([Buffer.from(name),...keys.map(k=>k instanceof PublicKey?k.toBuffer():k)],HYBRID_PROGRAM_ID)[0];
const market=pd("market",mint,wsol,Buffer.from([1,0])),a=hybridMarketAccounts(market,"live"),source=pd("source-config",market);
const initialCapital=1000000000,protectedFloor=100000000,adminHeadroom=50000000,payerHeadroom=100000000;
const limits={maxPositionNotional:2000000000,maxPositionReserve:20000000,maxTotalReserved:200000000,maxGrossOi:4000000000,maxSkew:2000000000,maxLeverage:100};
const policy={...limits,minDepth:10000000000,minAge:2592000,maxVolatilityBps:25,utilizationBps:4000};
const bn=n=>new BN(String(n)),safe=n=>Number.isSafeInteger(n)&&n>=0,bi=n=>BigInt(n.toString()),json=x=>JSON.stringify(x,(_,v)=>typeof v==="bigint"?v.toString():v,2);
function sysBalance(info,allowAbsent=false){
 if(info===null&&allowAbsent)return 0;
 assert.ok(info&&info.owner.equals(SystemProgram.programId)&&!info.executable&&info.data.length===0&&safe(info.lamports),"Invalid role account");
 return info.lamports;
}
async function main(){
 assert.ok(configuredGovernor(),"Shared RPC governor required");
 const idl=readFileSync(".dardo-data/hybrid-h31-nonfixture/adaptive_perps.json"),coder=candidateCoder(idl),program=new Program(JSON.parse(idl.toString()),{});
 const rpc=helius("devnet");await requireCluster(rpc);const c=rpc.connection;
 const pin=await verifyHybridDeployment(c,deployment,529699721);
 const keys=[a.config,market,a.book,source,a.feed,a.master,a.treasury,a.marginVault,a.bucket,a.policy,payer,admin,risk,SYSVAR_CLOCK_PUBKEY];
 const {context,value}=await c.getMultipleAccountsInfoAndContext(keys,{commitment:"finalized",minContextSlot:pin.context});
 assert.ok(safe(context.slot)&&context.slot>=pin.context&&value.length===keys.length,"Invalid context");
 const decode=(name,index,size)=>{
  const row=value[index];assert.ok(row&&row.owner.equals(HYBRID_PROGRAM_ID)&&!row.executable&&row.data.length===size,"Invalid "+name);
  return coder.decode(name,Buffer.from(row.data));
 };
 const cfg=decode("globalConfig",0,74),m=decode("market",1,107),book=decode("marketBook",2,153),src=decode("sourceConfig",3,147),feed=decode("priceFeed",4,2256);
 assert.ok(cfg.admin.equals(admin)&&cfg.riskAuthority.equals(risk)&&cfg.maxLeverage===100,"Config mismatch");
 assert.ok(m.config.equals(a.config)&&m.baseMint.equals(mint)&&m.version===1&&book.market.equals(market)&&book.config.equals(a.config)&&book.maxLeverage===100&&book.terms.cap<=4,"Unexpected TROLL legacy market");
 assert.ok([book.reserved,book.totalLocked,book.longOi,book.shortOi].every(x=>bi(x)===0n),"Legacy exposure exists");
 assert.ok(src.market.equals(market)&&src.pool.toBase58()===CANDIDATE.pool&&src.sourceProgram.toBase58()==="pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA"&&src.publisher.equals(publisher)&&src.version===1&&"mainnet" in src.network,"Source identity mismatch");
 assert.ok(feed.market.equals(market)&&feed.source.equals(source)&&feed.publisher.equals(publisher)&&bi(feed.sourceCreatedAt)===bi(src.createdAt),"Feed identity mismatch");
 assert.ok(value.slice(5,10).every(x=>x===null),"Hybrid state already exists; reconcile");
 const balances={deployer:sysBalance(value[10]),admin:sysBalance(value[11]),risk:sysBalance(value[12],true)};
 const clock=value[13];assert.ok(clock&&clock.owner.toBase58()==="Sysvar1111111111111111111111111111111111111"&&!clock.executable&&clock.data.length===40,"Clock identity");
 const now=Buffer.from(clock.data).readBigInt64LE(32),clockSlot=Buffer.from(clock.data).readBigUInt64LE(0);
 assert.ok(now>0n&&clockSlot<=BigInt(context.slot)&&BigInt(context.slot)-clockSlot<=32n,"Clock context");
 const oracle=assessHybridFeed(feed,now);
 const rentSizes=[66,49,147,102],rents=Object.fromEntries(await Promise.all(rentSizes.map(async size=>[size,await c.getMinimumBalanceForRentExemption(size,"finalized")])));
 assert.ok(Object.values(rents).every(n=>safe(n)&&n>0),"Invalid rent quote");
 const bootstrapRent=rents[66]+2*rents[49]+rents[147],topup=Math.max(0,initialCapital+bootstrapRent+adminHeadroom-balances.admin);
 const gov={config:a.config,master:a.master,admin,riskAuthority:risk};
 const limitArgs=Object.fromEntries(Object.entries(limits).map(([k,v])=>[k,k==="maxLeverage"?v:bn(v)]));
 const instructions=[...(topup?[SystemProgram.transfer({fromPubkey:payer,toPubkey:admin,lamports:topup})]:[]),
  await program.methods.initializeHybridMaster(bn(initialCapital),bn(protectedFloor)).accountsStrict({...gov,treasury:a.treasury,marginVault:a.marginVault,systemProgram:SystemProgram.programId}).instruction(),
  await program.methods.initializeHybridBucket(limitArgs).accountsStrict({...gov,market,bucket:a.bucket,systemProgram:SystemProgram.programId}).instruction()];
 const block=await c.getLatestBlockhashAndContext({commitment:"finalized",minContextSlot:context.slot});
 assert.ok(block.context.slot>=context.slot,"Block context");
 const tx=new Transaction({feePayer:payer,recentBlockhash:block.value.blockhash}).add(...instructions);
 const feeQuote=await c.getFeeForMessage(tx.compileMessage(),{commitment:"finalized",minContextSlot:context.slot});
 const fee=feeQuote.value;
 assert.ok(feeQuote.context.slot>=context.slot&&safe(fee)&&fee>0&&fee<=20000,"Bootstrap fee bound");
 const estimatedPayer=balances.deployer-topup-fee;
 assert.ok(estimatedPayer>=payerHeadroom,"Insufficient test capital for proposed bootstrap");
 const wire=tx.serialize({requireAllSignatures:false,verifySignatures:false});assert.ok(wire.length<=1232,"Bootstrap packet exceeds size");
 const sim=await c.simulateTransaction(VersionedTransaction.deserialize(wire),{sigVerify:false,commitment:"finalized",minContextSlot:context.slot,accounts:{encoding:"base64",addresses:[a.master,a.treasury,a.marginVault,a.bucket,a.book].map(x=>x.toBase58())}});
 assert.ok(sim.context.slot>=context.slot&&sim.value.err===null&&safe(sim.value.unitsConsumed)&&sim.value.unitsConsumed>0,"Unsigned bootstrap simulation rejected");
 const post=sim.value.accounts;assert.ok(Array.isArray(post)&&post.length===5,"Missing simulation post-state");
 const postDecode=(name,i,size)=>{
  const row=post[i];assert.ok(row&&row.owner===HYBRID_PROGRAM_ID.toBase58()&&!row.executable&&row.data[1]==="base64"&&safe(row.lamports),"Invalid simulated account");
  const bytes=Buffer.from(row.data[0],"base64");assert.equal(bytes.length,size);return coder.decode(name,bytes);
 };
 const v=postDecode("hybridMasterVault",0,66),t=postDecode("hybridTreasury",1,49),margin=postDecode("hybridMarginVault",2,49),bucket=postDecode("hybridMarketBucket",3,147);
 assert.ok(v.config.equals(a.config)&&bi(v.capital)===BigInt(initialCapital)&&bi(v.protectedFloor)===BigInt(protectedFloor)&&bi(v.reserved)===0n&&v.version===1,"Master simulation mismatch");
 assert.ok(t.master.equals(a.master)&&margin.master.equals(a.master)&&bi(t.accrued)===0n&&bi(margin.locked)===0n,"Vault simulation mismatch");
 assert.ok(bucket.master.equals(a.master)&&bucket.market.equals(market)&&!bucket.active&&[bucket.reserved,bucket.longOi,bucket.shortOi,bucket.pairedNotional].every(x=>bi(x)===0n),"Bucket simulation mismatch");
 assert.ok(Object.entries(limits).every(([k,n])=>bi(bucket.limits[k])===BigInt(n)),"Bucket limits mismatch");
 assert.equal(post[0].lamports,rents[66]+initialCapital);assert.equal(post[1].lamports,rents[49]);assert.equal(post[2].lamports,rents[49]);assert.equal(post[3].lamports,rents[147]);
 assert.ok(post[4]?.owner===HYBRID_PROGRAM_ID.toBase58()&&Buffer.from(post[4].data[0],"base64").equals(value[2].data)&&post[4].lamports===value[2].lamports,"Legacy book changed during bootstrap");
 console.log(json({deployment,context:context.slot,market:market.toBase58(),book:a.book.toBase58(),legacyActive:book.active,legacyCap:book.terms.cap,source:{mint:CANDIDATE.mint,pool:CANDIDATE.pool,program:src.sourceProgram.toBase58(),publisher:publisher.toBase58(),createdAt:bi(src.createdAt),oracle},balances,proposal:{initialCapital,protectedFloor,freeCapacity:initialCapital-protectedFloor,adminTopup:topup,bootstrapRent,fee,estimatedPayer,adminHeadroom,payerHeadroom,limits,policy,policyRent:rents[102]},simulation:{context:sim.context.slot,unitsConsumed:sim.value.unitsConsumed,master:a.master.toBase58(),bucket:a.bucket.toBase58(),bucketActive:false,legacyBookUnchanged:true},activationRequiresContinuousWindow:true,executionAuthorized:false,hybridActivated:false}));
 console.log("HYBRID_H53D1_BOOTSTRAP_UNSIGNED_SIMULATION_PASS");
}
main().catch(e=>{console.error("H53D1 bootstrap blocked: "+(e instanceof assert.AssertionError?String(e.message).split("\n")[0]:"configuration, RPC or instruction mismatch"));process.exitCode=1;});
