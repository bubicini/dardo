// Real signed live-feed instructions in LiteSVM, synthetic observations only.
// NEVER a proof of live Mainnet source quality or permission to deploy.
const assert=require("node:assert/strict");
const {test}=require("node:test");
const {Program,BN}=require("@coral-xyz/anchor");
const {Keypair,PublicKey,SystemProgram,Transaction}=require("@solana/web3.js");
const {TransactionMetadata,FailedTransactionMetadata}=require("litesvm");
const {createSvm}=require("../support/litesvm.cjs");
const {readFileSync}=require("node:fs");
const S=1000000000n,P=1000000000n,bn=n=>new BN(String(n));
const WSOL=new PublicKey("So11111111111111111111111111111111111111112");
const AMM=new PublicKey("LBUZKhRxPF3XUpBCjp4YzTKgLccjZhTSDM9YuVaPwxo");
const CLMM=new PublicKey("CAMMCzo5YL8w4VFF8KVHrK22GGUsp5VTaW7grrKgrWqK");
const TROLL=new PublicKey("5UUH9RTDiSpq6HKS6bp4NdU9PNJpXRXuiw6ShBTBhgH2");
const TROLL_POOL=new PublicKey("4w2cysotX6czaUGmmWg13hDpY4QEMG2CzeKYEQyK9Ama");
test("R3H: exact STONK multivenue signed review, both directions and keeper",async()=>{
 assert.ok(process.env.DARDO_HYBRID_IDL&&process.env.DARDO_HYBRID_ELF);
 const program=new Program(JSON.parse(readFileSync(process.env.DARDO_HYBRID_IDL,"utf8")),{});
 let svm=createSvm();
 svm.warpToSlot(1n);svm.addProgramFromFile(program.programId,process.env.DARDO_HYBRID_ELF);
 const admin=Keypair.generate(),risk=Keypair.generate(),owner=Keypair.generate(),lp=Keypair.generate(),oracle=Keypair.generate(),second=Keypair.generate(),other=Keypair.generate();
 for(const k of [admin,risk,owner,lp,oracle,second,other])assert.ok(svm.airdrop(k.publicKey,10000n*S) instanceof TransactionMetadata);
 const [config,bump]=PublicKey.findProgramAddressSync([Buffer.from("config")],program.programId);
 const data=await program.coder.accounts.encode("globalConfig",{admin:admin.publicKey,riskAuthority:risk.publicKey,maxLeverage:100,bump});
 svm.setAccount(config,{lamports:Number(svm.minimumBalanceForRentExemption(BigInt(data.length))),data,owner:program.programId,executable:false,rentEpoch:0});
 const derive=(name,...keys)=>PublicKey.findProgramAddressSync([Buffer.from(name),...keys.map(x=>x instanceof PublicKey?x.toBuffer():x)],program.programId)[0];
 const master=derive("hybrid-master",config),treasury=derive("hybrid-treasury",master),marginVault=derive("hybrid-margin",master),systemProgram=SystemProgram.programId;
 const gov={config,master,admin:admin.publicKey,riskAuthority:risk.publicKey};
 const run=async(payer,name,args,accounts,extra=[])=>{
  const ix=await program.methods[name](...args).accountsStrict(accounts).instruction();
  svm.expireBlockhash();const tx=new Transaction({feePayer:payer.publicKey,recentBlockhash:svm.latestBlockhash()}).add(ix);tx.sign(payer,...extra);return svm.sendTransaction(tx);
 };
 const call=async(payer,name,args,accounts,extra=[])=>{const r=await run(payer,name,args,accounts,extra);assert.ok(r instanceof TransactionMetadata,r.meta?.().logs().join("\n"));return r;};
 const reject=async(payer,name,args,accounts,pattern,extra=[])=>{const r=await run(payer,name,args,accounts,extra);assert.ok(r instanceof FailedTransactionMetadata);assert.match(r.meta().logs().join("\n"),pattern);};
 const decode=(name,key)=>program.coder.accounts.decode(name,Buffer.from(svm.getAccount(key).data));
 const value=(name,key,field)=>BigInt(decode(name,key)[field].toString());
 const spendable=key=>{const a=svm.getAccount(key);return BigInt(a.lamports)-svm.minimumBalanceForRentExemption(BigInt(a.data.length));};
 const check=()=>{
  const capital=value("hybridMasterVault",master,"capital"),reserved=value("hybridMasterVault",master,"reserved");
  assert.equal(spendable(master),capital);assert.equal(spendable(marginVault),value("hybridMarginVault",marginVault,"locked"));
  assert.equal(spendable(treasury),value("hybridTreasury",treasury,"accrued"));assert.ok(capital>=reserved+10n*S);
 };
 let now=2000000000n;
 const clock=()=>{const c=svm.getClock();c.unixTimestamp=now;svm.setClock(c);};
 clock();
 await call(admin,"initializeHybridMaster",[bn(100n*S),bn(10n*S)],{...gov,treasury,marginVault,systemProgram},[risk]);
 const trader=derive("hybrid-trader",master,owner.publicKey);
 await call(owner,"initializeHybridTrader",[],{config,master,trader,owner:owner.publicKey,systemProgram});
 const oracleTrader=derive("hybrid-trader",master,oracle.publicKey);
 await call(oracle,"initializeHybridTrader",[],{config,master,trader:oracleTrader,owner:oracle.publicKey,systemProgram});
 const limits={maxPositionNotional:bn(100n*S),maxPositionReserve:bn(2n*S),maxTotalReserved:bn(3n*S),maxGrossOi:bn(100n*S),maxSkew:bn(100n*S),maxLeverage:100};
 const policyFor=(cap)=>({...limits,maxLeverage:cap,minDepth:bn(cap===100?10n*S:S/4n),minAge:bn(cap===100?2592000:3600),maxVolatilityBps:cap===100?25:300,utilizationBps:4000});
 const makerTrader=derive("hybrid-trader",master,lp.publicKey);
 await call(lp,"initializeHybridTrader",[],{config,master,trader:makerTrader,owner:lp.publicKey,systemProgram});
 let nonce=0n,makerNonce=0n;
 async function setup(mode){
  const mint=new PublicKey("6GmAFSYs4gk3FDao5FzzySQpPZaWsa4rUJHacpMpUNgx"),pool=new PublicKey("zxTpi4BtaWX3mgdAPoezkMD1hxx8CdeCfrqXMWvSCLX");
  const market=derive("market",mint,WSOL,Buffer.from([1,0])),book=derive("market-book",market),lpVault=derive("lp-vault",market),legacyMargin=derive("margin-vault",market),feeVault=derive("fee-vault",market),source=derive("source-config",market),primaryFeed=derive("price-feed",market),dualFeed=derive("dual-price-feed",market),secondary=derive("dual-source",market),legacyPolicy=derive("profit-policy",market),bucket=derive("hybrid-bucket",master,market),policy=derive("hybrid-policy",bucket);
  const poolB=Keypair.generate().publicKey,created=now-3000000n;
  const lpPosition=derive("lp-position",market,lp.publicKey),userMargin=derive("user-margin",market,owner.publicKey);
  const lpAccounts={book,lpPosition,lpVault,owner:lp.publicKey,systemProgram},marginAccounts={book,userMargin,marginVault:legacyMargin,owner:owner.publicKey,systemProgram};
  const legacyPolicyAccounts={config,book,policy:legacyPolicy,admin:admin.publicKey,riskAuthority:risk.publicKey,systemProgram};
  const dualAccounts={config,book,primary:source,secondary,feed:dualFeed,admin:admin.publicKey,riskAuthority:risk.publicKey,systemProgram};
  const dualArgs=[poolB,CLMM,second.publicKey,bn(created),100,10,Array(32).fill(1)];
  await call(lp,"proposeMarket",[mint,1],{config,market,proposer:lp.publicKey,systemProgram});
  // The executable must be fixture-free: initialization of the same market
  // via the fixture ABI fails atomically before live account creation.
  const fixture=derive("fixture-feed",market);
  await reject(admin,"initializeMarketVaults",[100,oracle.publicKey],{config,market,book,lpVault,marginVault:legacyMargin,feeVault,feed:fixture,admin:admin.publicKey,systemProgram},/FixturesDisabled/);
  assert.equal(svm.getAccount(book),null);
  await call(admin,"initializeLiveMarket",[10,pool,AMM,oracle.publicKey,bn(created),{mainnet:{}}],{config,market,book,lpVault,marginVault:legacyMargin,feeVault,source,feed:primaryFeed,admin:admin.publicKey,riskAuthority:risk.publicKey,systemProgram},[risk]);
  await call(lp,"initializeLpPosition",[],{book,lpPosition,owner:lp.publicKey,systemProgram});
  await call(lp,"depositLp",[bn(10n*S),bn(1)],lpAccounts);
  await call(owner,"initializeUserMargin",[],{book,userMargin,owner:owner.publicKey,systemProgram});
  await call(owner,"depositMargin",[bn(S)],marginAccounts);
  if(mode==="pilot")await call(admin,"initializeProfitPolicy",[policyFor(100)],legacyPolicyAccounts,[risk]);
  if(mode==="dual"){
   await call(admin,"initializeProfitPolicy",[policyFor(10)],legacyPolicyAccounts,[risk]);
   await call(admin,"initializeDualSource",dualArgs,dualAccounts,[risk]);
  }
  const feed=mode==="dual"?dualFeed:primaryFeed;
  const cap=mode==="single"?10:100;
  const act={...gov,bucket,book,feed,policy,systemProgram},legacyAct={config,book,lpVault,feed,admin:admin.publicKey};
  await call(admin,"initializeHybridBucket",[limits],{...gov,market,bucket,systemProgram},[risk]);
  await reject(admin,"activateHybridBucket",[policyFor(cap)],act,/Warmup/,[risk]);
  assert.equal(svm.getAccount(policy),null);assert.notEqual(decode("marketBook",book).terms.cap,255);
  let seq=0n;
  async function publish(mark=P,secondMark=mark,depth=65n*S,volatility=0){
   now+=5n;clock();seq++;
   const obs=(p,program,price)=>({pool:p,sourceProgram:program,version:1,network:{mainnet:{}},sourceSlot:bn(1000n+seq),timestamp:bn(now),sequence:bn(seq),mark:bn(price),depth:bn(depth),volatilityBps:volatility,sourceValid:true});
   if(mode==="dual")await call(oracle,"updateDualPrice",[obs(pool,AMM,mark),obs(poolB,CLMM,secondMark)],{primary:source,secondary,feed,primaryPublisher:oracle.publicKey,secondaryPublisher:second.publicKey},[second]);
   else await call(oracle,"updatePrice",[obs(pool,AMM,mark)],{source,feed,publisher:oracle.publicKey});
  }
  for(let i=0;i<63;i++)await publish();
  if(mode==="single"){
   // Single source cannot be turned into a 100x oracle by the shared vault.
   await reject(admin,"activateHybridBucket",[policyFor(100)],act,/InvalidLimits/,[risk]);
   // Even a fully funded, healthy legacy book must first be paused.
   await call(admin,"activateMarket",[],legacyAct);
   await reject(admin,"activateHybridBucket",[policyFor(cap)],act,/RiskLimit/,[risk]);
   await call(risk,"pauseMarket",[],{config,book,authority:risk.publicKey});
  }
  if(mode==="dual")await reject(admin,"activateHybridBucket",[policyFor(cap)],{...act,feed:primaryFeed},/InvalidFeed/,[risk]);
  await call(admin,"activateHybridBucket",[policyFor(cap)],act,[risk]);
  assert.equal(decode("marketBook",book).terms.cap,255);
  assert.equal(decode("marketBook",book).active,false);
  assert.equal(decode("hybridMarketBucket",bucket).active,true);
  await reject(admin,"activateMarket",[],legacyAct,/RiskLimit/);
  await reject(lp,"depositLp",[bn(S),bn(1)],lpAccounts,/RiskLimit/);
  await reject(owner,"depositMargin",[bn(S)],marginAccounts,/RiskLimit/);
  if(mode==="single"){
   await reject(admin,"initializeProfitPolicy",[policyFor(10)],legacyPolicyAccounts,/RiskLimit/,[risk]);
   await reject(admin,"initializeDualSource",dualArgs,dualAccounts,/RiskLimit/,[risk]);
   assert.equal(svm.getAccount(legacyPolicy),null);
   assert.equal(svm.getAccount(dualFeed),null);
  }
  const accounts=(who=owner,n=nonce)=>{
   const t=who===owner?trader:oracleTrader,position=derive("hybrid-position",t,bn(n).toArrayLike(Buffer,"le",8));
   return {config,master,bucket,policy,book,feed,marginVault,treasury,trader:t,position,owner:who.publicKey,systemProgram};
  };
  const args=(lev=cap,limit=P,n=nonce)=>[{long:{}},bn(S/10n),lev,{nonce:bn(n),sequence:bn(seq),expiresAtSlot:bn(1000),limitPrice:bn(limit),maxOpenFee:bn(S)},bn(S)];
  const finish=(actor=owner,n=nonce)=>{
   const {policy,systemProgram,...rest}=accounts(owner,n);return {...rest,actor:actor.publicKey};
  };
  const closeArgs=()=>[bn(nonce),{sequence:bn(seq),expiresAtSlot:bn(1000),minPayout:bn(0)}];
  const proposal=async(byte,n,g,expiry)=>{
   const d=Array(32).fill(byte),stage=derive("hybrid-risk-v2-stage",bucket,Buffer.from(d));
   const st={...gov,bucket,policy,book,stage,systemProgram};
   await call(admin,"stageHybridRiskV2",[d,bn(n),bn(g),bn(expiry)],st,[risk]);
   return {...st,feed};
  };
  const policyLimits={...policyFor(100),minDepth:bn(S)};
  const auth={...gov,bucket,policy,market,book,source,feed,systemProgram};
  const approve=(old=0,expiry=0,next=42,n=10n*S,g=20n*S,end=1000n)=>[Array(32).fill(old),bn(expiry),Array(32).fill(next),policyLimits,bn(n),bn(g),bn(end)];
  await call(admin,"authorizeHybridSingleSource",approve(),auth,[risk]);
  await publish(P,P,65n*S,47);
  return {mint,market,book,bucket,policy,feed,pool,created,publish,approve,auth};
 }
 const A=await setup("single");
 const reader=await import("../../services/hybrid/snapshot.mjs"),gw=await import("../../services/hybrid/review-gateway.mjs"),sdk=await import("../../packages/sdk/hybrid.ts"),pins=await import("../../packages/sdk/hybrid-risk-v2.ts"),man=await import("../../services/hybrid/manifest.mjs"),runtime=await import("../../services/hybrid/runtime.mjs"),keepers=await import("../../services/hybrid/keeper.mjs");
 const idl=readFileSync(process.env.DARDO_HYBRID_IDL),elf=readFileSync(process.env.DARDO_HYBRID_ELF);
 const coder=reader.candidateMultivenueCoder(idl);
 assert.throws(()=>reader.candidateV2Coder(idl),/Unreviewed V2 IDL/);assert.throws(()=>reader.candidateCoder(idl),/Unreviewed hybrid IDL/);
 const registryFor=x=>({mint:x.mint.toBase58(),mode:"live",pilot:false,singleSource:true,primary:{pool:x.pool.toBase58(),program:AMM.toBase58(),publisher:oracle.publicKey.toBase58(),createdAt:String(x.created)}});
 const loader=new PublicKey("BPFLoaderUpgradeab1e11111111111111111111111"),pd=PublicKey.findProgramAddressSync([program.programId.toBytes()],loader)[0];
 const programBytes=Buffer.alloc(36),deploymentBytes=Buffer.alloc(45+elf.length);
 programBytes.writeUInt32LE(2);pd.toBuffer().copy(programBytes,4);
 deploymentBytes.writeUInt32LE(3);deploymentBytes.writeBigUInt64LE(1n,4);deploymentBytes[12]=1;admin.publicKey.toBuffer().copy(deploymentBytes,13);elf.copy(deploymentBytes,45);
 const pin={slot:1,authority:admin.publicKey.toBase58(),elfLength:elf.length,capacity:elf.length,elfSha:pins.MULTIVENUE_ELF_SHA};
 const raw={version:4,network:"devnet",deployment:pin,allowedOwners:[owner.publicKey.toBase58()],markets:[registryFor(A)]};
 const manifest=man.parseHybridMultivenueManifest(raw);assert.ok(man.isHybridMultivenueManifest(manifest));
 assert.throws(()=>man.parseHybridSingleSourceManifest(raw),/Invalid hybrid manifest/);
 assert.throws(()=>man.parseHybridMultivenueManifest({...raw,deployment:{...pin,elfSha:pins.SINGLE_SOURCE_ELF_SHA}}),/Unapproved deployment revision/);
 for(const market of [{...raw.markets[0],mint:Keypair.generate().publicKey.toBase58()},{...raw.markets[0],primary:{...raw.markets[0].primary,pool:Keypair.generate().publicKey.toBase58()}},{...raw.markets[0],primary:{...raw.markets[0].primary,program:Keypair.generate().publicKey.toBase58()}}])assert.throws(()=>man.parseHybridMultivenueManifest({...raw,markets:[market]}),/Multivenue source scope/);
 assert.throws(()=>man.parseHybridReleaseManifest(raw),/Invalid hybrid manifest/);
 assert.throws(()=>reader.candidateReleaseCoder(idl),/Unreviewed release IDL/);
 const {singleSource:_,...untagged}=raw.markets[0];assert.throws(()=>man.parseHybridMultivenueManifest({...raw,markets:[untagged]}),/Release source scope/);
 const rents=new Map(reader.hybridRentSizes.map(size=>[size,svm.minimumBalanceForRentExemption(BigInt(size))]));
 const {SYSVAR_CLOCK_PUBKEY}=require("@solana/web3.js");
 const positions=new Map([[A.mint.toBase58(),[]]]);
 let simCount=0;
 const ctx=()=>({slot:Number(svm.getClock().slot)});
 const connection={getGenesisHash:async()=>"EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG",
  getMultipleAccountsInfoAndContext:async(keys,opts)=>{
   if(keys.length===2&&keys[0].equals(program.programId)){
    assert.ok(keys[1].equals(pd));assert.equal(opts.commitment,"finalized");
    return {context:ctx(),value:[{owner:loader,executable:true,data:programBytes},{owner:loader,executable:false,data:deploymentBytes}]};
   }
   const c=svm.getClock(),clockData=Buffer.alloc(40);clockData.writeBigUInt64LE(c.slot,0);clockData.writeBigInt64LE(c.unixTimestamp,32);
   return {context:ctx(),value:keys.map(key=>{
    const info=key.equals(SYSVAR_CLOCK_PUBKEY)?{data:clockData,lamports:1,owner:new PublicKey("Sysvar1111111111111111111111111111111111111"),executable:false}:svm.getAccount(key);
    return info?{...info,data:Buffer.from(info.data),lamports:Number(info.lamports)}:null;
   })};
  },
  getLatestBlockhashAndContext:async()=>({context:ctx(),value:{blockhash:svm.latestBlockhash(),lastValidBlockHeight:2000}}),
  getFeeForMessage:async()=>({context:ctx(),value:5000}),
  getBlockHeight:async()=>1,
  getMinimumBalanceForRentExemption:async n=>Number(svm.minimumBalanceForRentExemption(BigInt(n))),
  simulateTransaction:async(tx,opts)=>{
   assert.equal(opts.sigVerify,true);assert.equal(opts.replaceRecentBlockhash,false);simCount++;
   const result=svm.simulateTransaction(Transaction.from(Buffer.from(tx.serialize())));
   assert.ok(!(result instanceof FailedTransactionMetadata),result instanceof FailedTransactionMetadata?result.meta().logs().join("\n"):"");
   return {context:ctx(),value:{err:null,unitsConsumed:Number(result.meta().computeUnitsConsumed())}};
  }
 };
 // Both markets use the same global master, but market accounts and policy
 // identities are distinct; a requested mint can never select another bucket.
 const get=({mint,owner:who,minContextSlot,target})=>{
  const registry=manifest.markets.find(m=>m.mint.equals(mint));assert.ok(registry);
  return reader.readHybridSnapshot({connection,coder,rents,registry,owner:who,positions:target?[target.address]:positions.get(registry.mint.toBase58()),minContextSlot});
 };
 assert.throws(()=>runtime.createHybridRuntime({manifest}),/Release manifest requires release runtime/);
 assert.throws(()=>runtime.createHybridReleaseReviewRuntime({manifest}),/Release review only/);
 assert.throws(()=>runtime.createHybridMultivenueReviewRuntime({manifest,ownerSubmission:{}}),/Multivenue review only/);
 assert.equal(typeof runtime.createHybridMultivenueReviewRuntime({manifest,origin:"http://127.0.0.1:3000",idlBytes:idl,connectionFor:()=>connection}),"function");
 assert.throws(()=>keepers.createHybridMultivenueKeeperRuntime({manifest,onSimulated:()=>{}}),/Multivenue keeper review only/);
 const gateway=gw.createHybridMultivenueReviewGateway({connection,readSnapshot:get,deploymentPin:pin});
 assert.equal(gateway.submit,undefined);assert.throws(()=>gw.createHybridMultivenueReviewGateway({submitReviewed:()=>{}}),/Multivenue submission disabled/);
 await assert.rejects(gw.verifyHybridReleaseDeployment(connection,pin),/Unapproved deployment pin/);
 await assert.rejects(gw.verifyHybridSingleSourceDeployment(connection,pin),/Unapproved deployment pin/);
 await assert.rejects(reader.readHybridSnapshot({connection,coder:reader.candidateSingleSourceCoder(idl),rents,registry:manifest.markets[0],owner:owner.publicKey}),/Single-source policy identity/);
 const body=(x,margin=S/100n)=>({owner:owner.publicKey.toBase58(),mint:x.mint.toBase58(),side:"long",margin:String(margin),leverage:100,limitPrice:String(P),allowPair:false,allowVault:true,vaultProfitBps:"500",minProfitCap:"1",minMatchedNotional:"0",maxTotalOpenFee:String(10n*S)});
 const sign=r=>{const tx=Transaction.from(Buffer.from(r.unsignedWire,"base64"));tx.sign(owner);assert.equal(tx.signatures.length,1);return tx;};
 const payload=(r,tx=sign(r))=>({id:r.id,digest:r.digest,signedWire:tx.serialize().toString("base64")});
 const identity={owner:owner.publicKey.toBase58(),mint:A.mint.toBase58()};
 const snapshot=()=>get({mint:A.mint,owner:owner.publicKey,minContextSlot:1});
 let snap=await snapshot();assert.equal(snap.releaseRevision,pins.MULTIVENUE_ELF_SHA);assert.equal(snap.bookCap,100);assert.equal(snap.legacyBookCap,10);assert.equal(snap.sourceCap,100);assert.equal(snap.oracle.volatility,47n);
 assert.equal(snap.riskV2.sourcePolicy,"single");assert.equal(snap.riskV2.approvedStressPositionNotional,10n*S);
 assert.throws(()=>pins.decodeRiskV2Tail(svm.getAccount(A.policy).data,snap.limits,snap.slot),/Invalid V2 policy magic/);
 assert.equal((await gateway.inventory(identity)).market.riskCap,100);
 const executeLocal=async r=>{
  const tx=sign(r);assert.equal(r.review.sourcePolicy,"single");assert.equal(r.review.elfSha,pins.MULTIVENUE_ELF_SHA);assert.equal(r.review.idlSha,pins.MULTIVENUE_IDL_SHA);assert.equal(r.review.executionAuthorized,false);
  const v=await gateway.validate(payload(r,tx));assert.equal(v.validated,true);assert.equal(v.executionAuthorized,false);
  const sent=svm.sendTransaction(tx);assert.ok(sent instanceof TransactionMetadata,sent instanceof FailedTransactionMetadata?sent.meta().logs().join("\n"):"");
 };
 const long=await gateway.prepare(body(A));await executeLocal(long);
 const posL=sdk.hybridPositionAddress(owner.publicKey,0n);positions.get(identity.mint).push(posL);
 const short=await gateway.prepare({...body(A,2n*S/100n),side:"short"});await executeLocal(short);
 const posS=sdk.hybridPositionAddress(owner.publicKey,1n);positions.get(identity.mint).push(posS);
 assert.equal(value("hybridPosition",posL,"notional"),S);assert.equal(value("hybridPosition",posS,"notional"),2n*S);
 const old=await gateway.prepare(body(A));
 await call(admin,"authorizeHybridSingleSource",A.approve(42,1000,43,10n*S,20n*S,2000n),A.auth,[risk]);
 await assert.rejects(gateway.validate(payload(old)),/Route changed/);
 const moved=P+P*60n/10000n;await A.publish(moved,moved,65n*S,60);
 assert.equal((await gateway.inventory(identity)).market.riskCap,10);
 await assert.rejects(gateway.prepare({...body(A),limitPrice:String(moved)}),/RiskLimit: leverage tier/);
 await assert.rejects(gateway.prepare({...body(A),side:"short",limitPrice:String(moved)}),/RiskLimit: leverage tier/);
 for(let i=0;i<64;i++)await A.publish(P,P,2n*S,47);
 snap=await snapshot();assert.equal(snap.riskV2.stressPositionNotional,2n*S);assert.equal(snap.riskV2.stressGrossOi,4n*S);
 await assert.rejects(gateway.prepare(body(A,3n*S/100n)),/RiskLimit: position/);
 await A.publish(P-P*90n/10000n,P-P*90n/10000n,65n*S,90);
 const keeper=keepers.createHybridMultivenueKeeper({connection,readSnapshot:get,deploymentPin:pin,actor:other.publicKey,signWire:async wire=>{const tx=Transaction.from(Buffer.from(wire));tx.sign(other);return Uint8Array.from(tx.serialize());}});
 const report=await keeper.tick(A.mint);assert.equal(report.executionAuthorized,false);assert.ok(report.simulated.some(x=>x.kind==="position"&&x.address===posL.toBase58()));
 svm.warpToSlot(2001n);clock();
 assert.equal((await gateway.inventory(identity)).market.riskCap,0);
 const close=await gateway.prepare({action:"close-position",...identity,address:posS.toBase58(),minPayout:"0"});await executeLocal(close);
 assert.equal(svm.getAccount(posS),null);check();
 console.log("DARDO_MULTIVENUE_REVIEW_PASS",JSON.stringify({longLeverage:100,shortLeverage:100,fallback:10,expired:0,simCount,ownerSignatures:1,executionAuthorized:false,synthetic:true}));
});
