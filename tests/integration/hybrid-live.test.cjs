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
const AMM=new PublicKey("pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA");
const CLMM=new PublicKey("CAMMCzo5YL8w4VFF8KVHrK22GGUsp5VTaW7grrKgrWqK");
const TROLL=new PublicKey("5UUH9RTDiSpq6HKS6bp4NdU9PNJpXRXuiw6ShBTBhgH2");
const TROLL_POOL=new PublicKey("4w2cysotX6czaUGmmWg13hDpY4QEMG2CzeKYEQyK9Ama");
test("H2.2 fixture-free ELF: exclusive routing, authenticated single/pilot/dual feeds and recovery",async()=>{
 assert.ok(process.env.DARDO_HYBRID_IDL&&process.env.DARDO_HYBRID_ELF);
 const program=new Program(JSON.parse(readFileSync(process.env.DARDO_HYBRID_IDL,"utf8")),{}),svm=createSvm();
 svm.warpToSlot(1n);svm.addProgramFromFile(program.programId,process.env.DARDO_HYBRID_ELF);
 const admin=Keypair.generate(),risk=Keypair.generate(),owner=Keypair.generate(),lp=Keypair.generate(),oracle=Keypair.generate(),second=Keypair.generate(),other=Keypair.generate();
 for(const k of [admin,risk,owner,lp,oracle,second,other])assert.ok(svm.airdrop(k.publicKey,1000n*S) instanceof TransactionMetadata);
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
  const mint=mode==="pilot"?TROLL:Keypair.generate().publicKey,pool=mode==="pilot"?TROLL_POOL:Keypair.generate().publicKey;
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
  async function publish(mark=P,secondMark=mark,depth=65n*S){
   now+=5n;clock();seq++;
   const obs=(p,program,price)=>({pool:p,sourceProgram:program,version:1,network:{mainnet:{}},sourceSlot:bn(1000n+seq),timestamp:bn(now),sequence:bn(seq),mark:bn(price),depth:bn(depth),volatilityBps:0,sourceValid:true});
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
  if(mode==="single")await reject(owner,"openHybridPosition",args(100),accounts(),/RiskLimit/);
  if(mode==="dual")await reject(owner,"openHybridPosition",args(),{...accounts(),feed:primaryFeed},/InvalidFeed/);
  await reject(owner,"openHybridPosition",args(),{...accounts(),feed:fixture},/InvalidFeed|AccountNotInitialized/);
  await reject(oracle,"openHybridPosition",args(cap,P,0n),accounts(oracle,0n),/PublisherConflict/);
  assert.equal(value("hybridTrader",trader,"nextNonce"),nonce);
  await call(owner,"openHybridPosition",args(),accounts());
  assert.equal(value("hybridMasterVault",master,"reserved"),S);
  assert.equal(value("hybridPosition",accounts().position,"notional"),S*BigInt(cap)/10n);
  check();
  // Old collateral remains separately owned and can be withdrawn while
  // the new hybrid trade is active. It is never added to shared backing.
  await call(lp,"withdrawLp",[bn(S),bn(S)],lpAccounts);
  await call(owner,"withdrawMargin",[bn(S)],marginAccounts);
  assert.equal(spendable(lpVault),9n*S);assert.equal(spendable(legacyMargin),0n);
  assert.equal(value("hybridMasterVault",master,"reserved"),S);
  let beforePosition=accounts().position;
  if(mode==="single"){
   // 1.5% price move -> reduce-only; close remains authorized.
   await publish(P*1015n/1000n);
   await reject(owner,"openHybridPosition",args(10,P*1015n/1000n,nonce+1n),accounts(owner,nonce+1n),/ReduceOnly/);
  }else if(mode==="pilot"){
   await publish(P*1002n/1000n);
   await reject(owner,"openHybridPosition",args(100,P*1002n/1000n,nonce+1n),accounts(owner,nonce+1n),/RiskLimit/);
  }else{
   await publish(P,P*102n/100n);
   await reject(owner,"closeHybridPosition",closeArgs(),finish(),/Halted/);
   assert.equal(value("hybridMasterVault",master,"reserved"),S);
   for(let i=0;i<63;i++)await publish();
  }
  if(mode!=="dual"){
   // A usable reduce-only or coherence-limited mark can still settle an
   // existing position. Restore full oracle health before the next entry.
   await call(owner,"closeHybridPosition",closeArgs(),finish());
   assert.equal(svm.getAccount(beforePosition),null);
   assert.equal(value("hybridMasterVault",master,"reserved"),0n);check();
   nonce++;
   for(let i=0;i<63;i++)await publish();
   await call(owner,"openHybridPosition",args(),accounts());
   beforePosition=accounts().position;
   assert.equal(value("hybridMasterVault",master,"reserved"),S);check();
  }
  // H3.1: exercise the real signed-feed route while an independent
  // position is live. A partially filled maker order remains collateralized.
  const order=derive("hybrid-order",makerTrader,bn(makerNonce).toArrayLike(Buffer,"le",8));
  const pairNonce=nonce+1n, pair=derive("hybrid-pair",order,owner.publicKey,bn(pairNonce).toArrayLike(Buffer,"le",8));
  const terms={nonce:bn(makerNonce),makerSide:{short:{}},makerMargin:bn(S/10n),makerLeverage:cap,
    takerMargin:bn(S/10n),takerLeverage:cap,makerCap:bn(S/10n),takerCap:bn(S/10n),
    limitPrice:bn(P),expiresAtSlot:bn(1000),atomicCloseConsent:true};
  const place={config,master,bucket,policy,book,feed,trader:makerTrader,order,maker:lp.publicKey,systemProgram};
  await call(lp,"placeHybridOrder",[terms],place);
  const fill={config,master,bucket,policy,book,feed,marginVault,treasury,trader,order,pair,maker:lp.publicKey,taker:owner.publicKey,systemProgram};
  const pairIntent={nonce:bn(pairNonce),sequence:bn(seq),expiresAtSlot:bn(1000),limitPrice:bn(P),maxOpenFee:bn(S)};
  await call(owner,"fillHybridOrderPartial",[pairIntent,bn(S/20n),true,bn(S*BigInt(cap)/20n)],fill);
  assert.equal(value("hybridOrder",order,"notional"),S*BigInt(cap)/20n);
  assert.equal(value("hybridMarketBucket",bucket,"pairedNotional"),S*BigInt(cap)/20n);
  assert.equal(value("hybridMarginVault",marginVault,"locked"),S/5n);
  assert.equal(value("hybridMasterVault",master,"reserved"),S);check();
  const pairFinish={config,master,bucket,book,feed,marginVault,treasury,pair,maker:lp.publicKey,taker:owner.publicKey,actor:owner.publicKey};
  const pairClose=()=>[{sequence:bn(seq),expiresAtSlot:bn(1000),minPayout:bn(0)}];
  // Stale feed cannot settle, but the full reservation survives.
  now+=16n;clock();
  await reject(owner,"closeHybridPosition",closeArgs(),finish(),/Halted/);
  await reject(owner,"closeHybridPair",pairClose(),pairFinish,/Halted/);
  // Resting collateral can still be cancelled without a functioning oracle.
  await call(lp,"cancelHybridOrder",[],{order,maker:lp.publicKey,actor:lp.publicKey});
  assert.equal(svm.getAccount(order),null);assert.ok(svm.getAccount(pair));
  assert.ok(svm.getAccount(beforePosition));assert.equal(value("hybridMasterVault",master,"reserved"),S);
  for(let i=0;i<63;i++)await publish();
  await call(risk,"pauseHybridBucket",[],{config,master,bucket,authority:risk.publicKey});
  await reject(admin,"activateMarket",[],legacyAct,/RiskLimit/);
  await call(owner,"closeHybridPair",pairClose(),pairFinish);
  assert.equal(svm.getAccount(pair),null);
  assert.equal(value("hybridMarketBucket",bucket,"pairedNotional"),0n);
  await call(owner,"closeHybridPosition",closeArgs(),finish());
  assert.equal(svm.getAccount(beforePosition),null);
  assert.equal(value("hybridMasterVault",master,"reserved"),0n);assert.equal(value("hybridMarginVault",marginVault,"locked"),0n);
  assert.equal(value("hybridMarketBucket",bucket,"longOi"),0n);assert.equal(decode("marketBook",book).terms.cap,255);
  check();nonce+=2n;makerNonce++;
 }
 for(const mode of ["single","pilot","dual"])await setup(mode);
 assert.equal(value("hybridTrader",trader,"nextNonce"),8n);
 assert.equal(value("hybridTrader",makerTrader,"nextNonce"),3n);
});
