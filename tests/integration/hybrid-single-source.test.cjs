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
test("R3B: canonical single-source authorization, long and short 100x, fallback and renewal",async()=>{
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
  const mint=Keypair.generate().publicKey,pump=new PublicKey("6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P");
  const creator=PublicKey.findProgramAddressSync([Buffer.from("pool-authority"),mint.toBuffer()],pump)[0];
  const pool=PublicKey.findProgramAddressSync([Buffer.from("pool"),Buffer.alloc(2),creator.toBuffer(),mint.toBuffer(),WSOL.toBuffer()],AMM)[0];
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
  const open=(side,lev,margin,mark=P,reserve=S/20n,n=nonce)=>[{[side]:{}},bn(margin),lev,{nonce:bn(n),sequence:bn(seq),expiresAtSlot:bn(svm.getClock().slot+100n),limitPrice:bn(mark),maxOpenFee:bn(S)},bn(reserve)];
  await reject(owner,"openHybridPosition",open("long",100,S/100n),accounts(),/RiskLimit/);
  await reject(owner,"openHybridPosition",open("short",100,S/100n),accounts(),/RiskLimit/);
  await reject(admin,"authorizeHybridSingleSource",approve(),{...auth,riskAuthority:other.publicKey},/ConstraintHasOne/,[other]);
  await reject(admin,"authorizeHybridSingleSource",approve(0,0,42,66n*S,100n*S),auth,/InvalidLimits/,[risk]);
  await call(admin,"authorizeHybridSingleSource",approve(),auth,[risk]);
  assert.equal(decode("marketBook",book).maxLeverage,10); // no legacy or dual-mode cap bypass
  assert.equal(decode("hybridRiskPolicy",policy).limits.maxLeverage,100);
  const bytes=Buffer.from(svm.getAccount(policy).data);
  assert.equal(bytes.length,166);assert.equal(bytes.subarray(102,110).toString(),"DARDOS1!");
  assert.equal(bytes.readBigUInt64LE(142),10n*S);assert.equal(bytes.readBigUInt64LE(150),20n*S);
  await reject(admin,"authorizeHybridSingleSource",approve(),auth,/InvalidLimits/,[risk]);
  // Ordinary reported volatility is above the previous 25 bps ceiling,
  // but the observed price remains coherent with both time windows.
  await publish(P,P,65n*S,47);
  const long=accounts();await call(owner,"openHybridPosition",open("long",100,S/100n),long);nonce++;
  const short=accounts();await call(owner,"openHybridPosition",open("short",100,2n*S/100n),short);nonce++;
  assert.equal(value("hybridPosition",long.position,"notional"),S);
  assert.equal(value("hybridPosition",short.position,"notional"),2n*S);
  assert.equal(value("hybridMarketBucket",bucket,"longOi"),S);
  assert.equal(value("hybridMarketBucket",bucket,"shortOi"),2n*S);
  // A usable but divergent spot reduces the high-leverage cap to 10.
  const moved=P+P*60n/10000n;await publish(moved,moved,65n*S,60);
  await reject(owner,"openHybridPosition",open("long",100,S/100n,moved),accounts(),/RiskLimit/);
  await reject(owner,"openHybridPosition",open("short",100,S/100n,moved),accounts(),/RiskLimit/);
  const low=accounts();await call(owner,"openHybridPosition",open("short",10,S/100n,moved),low);nonce++;
  // Restore price coherence, but reduced live depth limits new size even
  // with a larger signed stress allowance.
  for(let i=0;i<64;i++)await publish(P,P,2n*S,47);
  await reject(owner,"openHybridPosition",open("long",100,3n*S/100n),accounts(),/RiskLimit/);
  await publish(P,P,65n*S,47);
  svm.warpToSlot(1001n);clock();
  await reject(owner,"openHybridPosition",open("long",100,S/100n),accounts(),/InvalidLimits/);
  await reject(owner,"openHybridPosition",open("short",100,S/100n),accounts(),/InvalidLimits/);
  const close=(n)=>[bn(n),{sequence:bn(seq),expiresAtSlot:bn(svm.getClock().slot+100n),minPayout:bn(0)}];
  await call(owner,"closeHybridPosition",close(0n),finish(owner,0n));assert.equal(svm.getAccount(long.position),null);
  // New dual approval renews a live-obligation market without rewriting positions.
  const before=Buffer.from(svm.getAccount(short.position).data);
  await call(admin,"authorizeHybridSingleSource",approve(42,1000,43,10n*S,20n*S,2000n),auth,[risk]);
  assert.deepEqual(Buffer.from(svm.getAccount(short.position).data),before);
  await reject(admin,"authorizeHybridSingleSource",approve(42,1000,44,10n*S,20n*S,2100n),auth,/InvalidLimits/,[risk]);
  const renewed=accounts();await call(owner,"openHybridPosition",open("short",100,S/100n),renewed);nonce++;
  for(const n of [1n,2n,3n])await call(owner,"closeHybridPosition",close(n),finish(owner,n));
  assert.equal(value("hybridMasterVault",master,"reserved"),0n);assert.equal(value("hybridMarginVault",marginVault,"locked"),0n);
  assert.equal(value("hybridMarketBucket",bucket,"longOi"),0n);assert.equal(value("hybridMarketBucket",bucket,"shortOi"),0n);check();
  await call(risk,"pauseHybridBucket",[],{config,master,bucket,authority:risk.publicKey});
  await reject(admin,"authorizeHybridSingleSource",approve(43,2000,44,10n*S,20n*S,3000n),auth,/InvalidLimits/,[risk]);
  console.log("DARDO_SINGLE_SOURCE_LONG_SHORT_PASS",JSON.stringify({market:mint.toBase58(),longLeverage:100,shortLeverage:100,reportedVolatilityBps:47,divergentCap:10,legacyBookCap:10,synthetic:true,executionAuthorized:false}));
 }
 await setup("single");
});
