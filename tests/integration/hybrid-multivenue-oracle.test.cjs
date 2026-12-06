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
test("R4C: exact V4 signed price update and durable worker readiness against LiteSVM",async()=>{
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
 const registryFor=x=>({mint:x.mint.toBase58(),mode:"live",pilot:false,singleSource:true,primary:{pool:x.pool.toBase58(),program:AMM.toBase58(),publisher:oracle.publicKey.toBase58(),createdAt:String(x.created)}});
 const loader=new PublicKey("BPFLoaderUpgradeab1e11111111111111111111111"),pd=PublicKey.findProgramAddressSync([program.programId.toBytes()],loader)[0];
 const programBytes=Buffer.alloc(36),deploymentBytes=Buffer.alloc(45+elf.length);
 programBytes.writeUInt32LE(2);pd.toBuffer().copy(programBytes,4);
 deploymentBytes.writeUInt32LE(3);deploymentBytes.writeBigUInt64LE(1n,4);deploymentBytes[12]=1;admin.publicKey.toBuffer().copy(deploymentBytes,13);elf.copy(deploymentBytes,45);
 const pin={slot:1,authority:admin.publicKey.toBase58(),elfLength:elf.length,capacity:elf.length,elfSha:pins.MULTIVENUE_ELF_SHA};
 const raw={version:4,network:"devnet",deployment:pin,allowedOwners:[owner.publicKey.toBase58()],markets:[registryFor(A)]};
 const manifest=man.parseHybridMultivenueManifest(raw);assert.ok(man.isHybridMultivenueManifest(manifest));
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


 const {mkdtempSync,rmSync,chmodSync}=require("node:fs"),{tmpdir}=require("node:os"),{join}=require("node:path");
 const {VersionedTransaction}=require("@solana/web3.js"),{utils}=require("@coral-xyz/anchor");
 const {createMultivenueOracle}=await import("../../services/hybrid/multivenue-oracle.mjs");
 const {candidateScope}=await import("../../services/hybrid/multivenue-oracle-policy.mjs");
 const scope=candidateScope.find(x=>x.mint===String(A.mint)),manifestSha="a".repeat(64),ownerApprovalId="b".repeat(64),evidenceHash="2a".repeat(32);
 const folder=mkdtempSync(join(tmpdir(),"dardo-r4c-"));chmodSync(folder,0o700);
 let sends=0,armed=true,revision=scope.payloadSha;
 const statuses=new Map(),clockMs=()=>Number(now)*1000;
 connection.getSignatureStatuses=async signatures=>({context:ctx(),value:signatures.map(s=>statuses.get(s)??null)});
 const sendExact=async(wire,options)=>{
  assert.equal(options.maxRetries,0);assert.equal(options.skipPreflight,false);
  const tx=VersionedTransaction.deserialize(wire),signature=utils.bytes.bs58.encode(tx.signatures[0]);
  const result=svm.sendTransaction(Transaction.from(Buffer.from(wire)));
  assert.ok(result instanceof TransactionMetadata,result instanceof FailedTransactionMetadata?result.meta().logs().join("\n"):"");
  sends++;statuses.set(signature,{slot:ctx().slot,confirmationStatus:"finalized",confirmations:null,err:null});return signature;
 };
 const approval={mode:"devnet-test-sol-only",manifestSha,ownerApprovalId,expiresAt:clockMs()+600000,maxWrites:30,budgetLamports:300000,acknowledgesUnverifiedEconomics:true,
  markets:[{mint:scope.mint,pool:scope.pool,program:scope.program,payloadSha:scope.payloadSha,maxDepthLamports:String(65n*S),evidenceHash}]};
 let sourceSlot=2000;
 const readSources=async()=>({slot:sourceSlot,time:Number(now),sourceRevisionMatched:true,executionAuthorized:false,rows:[{mint:scope.mint,pool:scope.pool,program:scope.program,sourceRevision:{program:scope.program,payloadSha:revision},sourceSlot,timestamp:Number(now),mark:P,candidateDepth:70n*S,sourceIntegrityProven:false,economicPolicyApproved:false,executionAuthorized:false}]});
 const opts={manifest,idlBytes:idl,manifestSha,ownerApprovalId,approval,actor:oracle,connection,readSources,sendExact,assertArmed:()=>armed,journalPath:join(folder,"oracle.sqlite"),now:clockMs};
 let worker=createMultivenueOracle({...opts,createJournal:true});
 try{
  const prior=value("priceFeed",A.feed,"sourceSlot");
  const priorSequence=BigInt(decode("priceFeed",A.feed).latest.sequence.toString());
  now+=5n;clock();svm.expireBlockhash();
  const first=await worker.tick();
  assert.equal(first.results[0].state,"submitted");assert.equal(first.markets[0].ready,true);assert.equal(sends,1);
  assert.equal(value("priceFeed",A.feed,"sourceSlot"),2000n);assert.ok(prior<2000n);
  assert.equal(BigInt(decode("priceFeed",A.feed).latest.sequence.toString()),priorSequence+1n);assert.equal(value("priceFeed",A.feed,"depth"),65n*S);
  worker.close();worker=createMultivenueOracle(opts);
  const same=await worker.tick();assert.equal(same.results[0].state,"cadence");assert.equal(same.markets[0].ready,true);assert.equal(sends,1);
  now+=5n;clock();sourceSlot++;revision="f".repeat(64);svm.expireBlockhash();
  const denied=await worker.tick();assert.equal(denied.results[0].state,"blocked");assert.equal(denied.markets[0].ready,false);assert.equal(sends,1);
  revision=scope.payloadSha;const next=await worker.tick();assert.equal(next.results[0].state,"submitted");assert.equal(next.markets[0].ready,true);assert.equal(sends,2);
  armed=false;await assert.rejects(worker.tick(),/Oracle disarmed/);assert.equal(sends,2);check();
  console.log("DARDO_MULTIVENUE_ORACLE_SVM_PASS",JSON.stringify({localPriceWrites:sends,restartReconciled:true,wrongRevisionRejected:true,depthClamped:true,readiness:true,synthetic:true,actualDevnetWrites:0}));
 }finally{worker.close();rmSync(folder,{recursive:true,force:true});}
});
