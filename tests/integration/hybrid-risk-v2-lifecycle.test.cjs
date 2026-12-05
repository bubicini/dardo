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
test("H6.3 V2 lifecycle: fresh renewal, irreversible pause and prior ELF state compatibility",async()=>{
 assert.ok(process.env.DARDO_HYBRID_IDL&&process.env.DARDO_HYBRID_ELF);
 const program=new Program(JSON.parse(readFileSync(process.env.DARDO_HYBRID_IDL,"utf8")),{});
 let svm=createSvm();
 assert.ok(process.env.DARDO_HYBRID_PRIOR_ELF);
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
  const proposal=async(byte,n,g,expiry)=>{
   const d=Array(32).fill(byte),stage=derive("hybrid-risk-v2-stage",bucket,Buffer.from(d));
   const st={...gov,bucket,policy,book,stage,systemProgram};
   await call(admin,"stageHybridRiskV2",[d,bn(n),bn(g),bn(expiry)],st,[risk]);
   return {...st,feed};
  };
  const first=await proposal(42,S,2n*S,1000n);
  const early=await proposal(43,S,2n*S,2000n);
  await call(admin,"activateHybridRiskV2",[],first,[risk]);
  const policyBytes=()=>Buffer.from(svm.getAccount(policy).data);
  const initial=policyBytes(),policyRent=svm.getAccount(policy).lamports;
  const keys=[master,bucket,book,marginVault,treasury,trader,makerTrader,lpVault,legacyMargin];
  const snapshot=()=>keys.map(k=>{const a=svm.getAccount(k);return [a.lamports,Buffer.from(a.data).toString("hex")];});
  await reject(admin,"renewHybridRiskV2",[],early,/InvalidLimits/,[risk]);
  assert.deepEqual(policyBytes(),initial);
  svm.warpToSlot(1001n);clock();
  const expired=args(1,P);expired[3].expiresAtSlot=bn(2500);
  await reject(owner,"openHybridPosition",expired,accounts(),/InvalidLimits/);
  await reject(admin,"renewHybridRiskV2",[],early,/InvalidLimits/,[risk]);
  assert.deepEqual(policyBytes(),initial);
  const next=await proposal(44,S/2n,S,2500n);
  const flat=snapshot();
  await reject(admin,"renewHybridRiskV2",[],{...next,riskAuthority:other.publicKey},/ConstraintHasOne/,[other]);
  await reject(admin,"activateHybridRiskV2",[],next,/InvalidLimits/,[risk]);
  await call(admin,"renewHybridRiskV2",[],next,[risk]);
  const renewed=policyBytes(),prefix=renewed.length-64;
  assert.equal(renewed.length,initial.length);
  assert.deepEqual(renewed.subarray(0,prefix),initial.subarray(0,prefix));
  assert.equal(renewed.subarray(prefix,prefix+8).toString(),"DARDOV2!");
  assert.deepEqual(renewed.subarray(prefix+8,prefix+40),Buffer.alloc(32,44));
  assert.equal(renewed.readBigUInt64LE(prefix+40),S/2n);
  assert.equal(renewed.readBigUInt64LE(prefix+48),S);
  assert.equal(renewed.readBigUInt64LE(prefix+56),2500n);
  assert.equal(svm.getAccount(policy).lamports,policyRent);
  assert.deepEqual(snapshot(),flat);
  await reject(admin,"renewHybridRiskV2",[],next,/InvalidLimits/,[risk]);
  await reject(admin,"renewHybridRiskV2",[],first,/InvalidLimits/,[risk]);
  const over=args(10,P);over[3].expiresAtSlot=bn(2500);
  await reject(owner,"openHybridPosition",over,accounts(),/RiskLimit/);
  // Fund a resting order before exposure so its later cancellation is tested.
  const order=derive("hybrid-order",makerTrader,bn(0).toArrayLike(Buffer,"le",8));
  const terms={nonce:bn(0),makerSide:{short:{}},makerMargin:bn(S/10n),makerLeverage:5,takerMargin:bn(S/10n),takerLeverage:5,makerCap:bn(S/10n),takerCap:bn(S/10n),limitPrice:bn(P),expiresAtSlot:bn(2400),atomicCloseConsent:true};
  const place={config,master,bucket,policy,book,feed,trader:makerTrader,order,maker:lp.publicKey,systemProgram};
  await call(lp,"placeHybridOrder",[terms],place);
  const open=args(1,P);open[3].expiresAtSlot=bn(2500);open[4]=bn(S/10n);
  await call(owner,"openHybridPosition",open,accounts());
  const pause={config,master,bucket,authority:risk.publicKey};
  await reject(other,"pauseHybridBucket",[],{...pause,authority:other.publicKey},/WrongAuthority/);
  assert.equal(decode("hybridMarketBucket",bucket).active,true);
  await call(risk,"pauseHybridBucket",[],pause);
  assert.equal(decode("hybridMarketBucket",bucket).active,false);
  const close=closeArgs();close[1].expiresAtSlot=bn(2500);
  await call(owner,"closeHybridPosition",close,finish());nonce++;check();
  assert.equal(value("hybridMarginVault",marginVault,"locked"),0n);
  assert.equal(value("hybridMasterVault",master,"reserved"),0n);
  assert.equal(value("hybridMarketBucket",bucket,"longOi"),0n);
  assert.equal(value("hybridMarketBucket",bucket,"shortOi"),0n);
  await reject(admin,"renewHybridRiskV2",[],next,/InvalidLimits/,[risk]);
  const pair=derive("hybrid-pair",order,owner.publicKey,bn(nonce).toArrayLike(Buffer,"le",8));
  const fill={config,master,bucket,policy,book,feed,marginVault,treasury,trader,order,pair,maker:lp.publicKey,taker:owner.publicKey,systemProgram};
  const intent={nonce:bn(nonce),sequence:bn(seq),expiresAtSlot:bn(2500),limitPrice:bn(P),maxOpenFee:bn(S)};
  const newOrder=derive("hybrid-order",makerTrader,bn(1).toArrayLike(Buffer,"le",8));
  const assertPaused=async()=>{
   const attempt=args(1,P);attempt[3].expiresAtSlot=bn(2500);attempt[4]=bn(S/10n);
   const before=snapshot(),escrow=svm.getAccount(order);
   await reject(owner,"openHybridPosition",attempt,accounts(),/MarketPaused/);
   await reject(lp,"placeHybridOrder",[{...terms,nonce:bn(1)}],{...place,order:newOrder},/MarketPaused/);
   await reject(owner,"fillHybridOrder",[intent,bn(S/10n),true],fill,/MarketPaused/);
   await reject(owner,"fillHybridOrderPartial",[intent,bn(S/20n),true,bn(S/4n)],fill,/MarketPaused/);
   assert.deepEqual(snapshot(),before);assert.deepEqual(svm.getAccount(order),escrow);
   assert.equal(svm.getAccount(pair),null);assert.equal(svm.getAccount(newOrder),null);
   assert.equal(svm.getAccount(accounts().position),null);
   assert.deepEqual(policyBytes(),renewed);
  };
  await assertPaused();
  // Copy exact paused account state into a fresh VM with the previous verified
  // ELF. This is a state-compatibility test, NOT a loader upgrade simulation.
  const prior=createSvm(),savedClock=svm.getClock();
  prior.warpToSlot(1001n);prior.setClock(savedClock);
  prior.addProgramFromFile(program.programId,process.env.DARDO_HYBRID_PRIOR_ELF);
  for(const k of [config,master,bucket,policy,book,feed,source,market,marginVault,treasury,trader,makerTrader,order,lpVault,legacyMargin,feeVault,first.stage,early.stage,next.stage,...[admin,risk,owner,lp,oracle,second,other].map(x=>x.publicKey)]){
   const a=svm.getAccount(k);assert.ok(a,k.toBase58());prior.setAccount(k,a);
  }
  svm=prior;
  await assertPaused();
  // A stale resting order must not trap its owner's collateral on rollback.
  const escrow=svm.getAccount(order).lamports,makerBalance=svm.getAccount(lp.publicKey).lamports;
  await call(other,"cancelHybridOrder",[],{order,maker:lp.publicKey,actor:lp.publicKey},[lp]);
  assert.equal(svm.getAccount(order),null);
  assert.equal(svm.getAccount(lp.publicKey).lamports,makerBalance+escrow);
  assert.deepEqual(policyBytes(),renewed);check();
 }
 await setup("pilot");
});
