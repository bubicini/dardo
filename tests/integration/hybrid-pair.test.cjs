// In-memory fixture prices only; no network, no deployment.
const assert=require("node:assert/strict");
const {test}=require("node:test");
const {Program,BN}=require("@coral-xyz/anchor");
const {Keypair,PublicKey,SystemProgram,Transaction}=require("@solana/web3.js");
const {TransactionMetadata,FailedTransactionMetadata}=require("litesvm");
const {createSvm}=require("../support/litesvm.cjs");
const {readFileSync}=require("node:fs");
const S=1000000000n,P=1000000000n,bn=n=>new BN(n.toString()),long={long:{}},short={short:{}};
test("H3.0 escrow, atomic paired/residual fill, consent, cancellation and zero-sum settlement",{skip:!process.env.DARDO_HYBRID_IDL||!process.env.DARDO_HYBRID_ELF},async()=>{
 const program=new Program(JSON.parse(readFileSync(process.env.DARDO_HYBRID_IDL,"utf8")),{}),svm=createSvm();
 svm.warpToSlot(1n);svm.addProgramFromFile(program.programId,process.env.DARDO_HYBRID_ELF);
 const admin=Keypair.generate(),risk=Keypair.generate(),a=Keypair.generate(),b=Keypair.generate(),keeper=Keypair.generate(),oracle=Keypair.generate();
 for(const x of [admin,risk,a,b,keeper,oracle])assert.ok(svm.airdrop(x.publicKey,1000n*S) instanceof TransactionMetadata);
 const [config,bump]=PublicKey.findProgramAddressSync([Buffer.from("config")],program.programId);
 const data=await program.coder.accounts.encode("globalConfig",{admin:admin.publicKey,riskAuthority:risk.publicKey,maxLeverage:100,bump});
 svm.setAccount(config,{lamports:Number(svm.minimumBalanceForRentExemption(BigInt(data.length))),data,owner:program.programId,executable:false,rentEpoch:0});
 const derive=(name,...keys)=>PublicKey.findProgramAddressSync([Buffer.from(name),...keys.map(x=>x instanceof PublicKey?x.toBuffer():x)],program.programId)[0];
 const master=derive("hybrid-master",config),treasury=derive("hybrid-treasury",master),marginVault=derive("hybrid-margin",master),systemProgram=SystemProgram.programId;
 const gov={config,master,admin:admin.publicKey,riskAuthority:risk.publicKey};
 const run=async(method,args,accounts,signer,extra=[])=>{
  const ix=await program.methods[method](...args).accountsStrict(accounts).instruction();
  svm.expireBlockhash();const tx=new Transaction({feePayer:signer.publicKey,recentBlockhash:svm.latestBlockhash()}).add(ix);tx.sign(signer,...extra);return svm.sendTransaction(tx);
 };
 const pass=async(method,args,accounts,signer=admin,extra=[])=>{const r=await run(method,args,accounts,signer,extra);assert.ok(r instanceof TransactionMetadata,r.meta?.().logs().join("\n"));return r;};
 const reject=async(method,args,accounts,signer=admin,extra=[],pattern)=>{const r=await run(method,args,accounts,signer,extra);assert.ok(r instanceof FailedTransactionMetadata);if(pattern)assert.match(r.meta().logs().join("\n"),pattern);return r;};
 const decode=(kind,key)=>program.coder.accounts.decode(kind,Buffer.from(svm.getAccount(key).data));
 const value=(kind,key,field)=>BigInt(decode(kind,key)[field].toString());
 const capital=()=>value("hybridMasterVault",master,"capital"),reserved=()=>value("hybridMasterVault",master,"reserved"),locked=()=>value("hybridMarginVault",marginVault,"locked"),accrued=()=>value("hybridTreasury",treasury,"accrued");
 const spendable=key=>{const x=svm.getAccount(key);return BigInt(x.lamports)-svm.minimumBalanceForRentExemption(BigInt(x.data.length));};
 const check=()=>{assert.equal(spendable(master),capital());assert.equal(spendable(marginVault),locked());assert.equal(spendable(treasury),accrued());};
 const wallet=key=>BigInt(svm.getAccount(key).lamports);
 await pass("initializeHybridMaster",[bn(100n*S),bn(10n*S)],{...gov,treasury,marginVault,systemProgram},admin,[risk]);
 const limits={maxPositionNotional:bn(500n*S),maxPositionReserve:bn(25n*S),maxTotalReserved:bn(40n*S),maxGrossOi:bn(1000n*S),maxSkew:bn(500n*S),maxLeverage:100};
 const policyLimits={...limits,minDepth:bn(S/4n),minAge:bn(3600),maxVolatilityBps:25,utilizationBps:4000};
 const markets=[];
 for(let i=0;i<2;i++){
  const base=Keypair.generate().publicKey,market=derive("market",base,new PublicKey("So11111111111111111111111111111111111111112"),Buffer.from([1,0]));
  const book=derive("market-book",market),lpVault=derive("lp-vault",market),legacyMargin=derive("margin-vault",market),feeVault=derive("fee-vault",market),feed=derive("fixture-feed",market),bucket=derive("hybrid-bucket",master,market),policy=derive("hybrid-policy",bucket);
  await pass("proposeMarket",[base,1],{config,market,proposer:admin.publicKey,systemProgram});
  await pass("initializeMarketVaults",[100,oracle.publicKey],{config,market,book,lpVault,marginVault:legacyMargin,feeVault,feed,admin:admin.publicKey,systemProgram});
  await pass("initializeHybridBucket",[limits],{...gov,market,bucket,systemProgram},admin,[risk]);
  await pass("publishFixturePrice",[bn(1),bn(P)],{feed,authority:oracle.publicKey},oracle);
  await pass("activateHybridBucket",[policyLimits],{...gov,bucket,book,feed,policy,systemProgram},admin,[risk]);
  markets.push({market,bucket,book,feed,policy,lpVault,legacyMargin,feeVault});
 }
 for(const u of [a,b]){
  const trader=derive("hybrid-trader",master,u.publicKey);
  await pass("initializeHybridTrader",[],{config,master,trader,owner:u.publicKey,systemProgram},u);
 }
 const accounts=(m,u,n)=>{
  const trader=derive("hybrid-trader",master,u.publicKey),position=derive("hybrid-position",trader,bn(n).toArrayLike(Buffer,"le",8));
  return {config,master,bucket:m.bucket,policy:m.policy,book:m.book,feed:m.feed,marginVault,treasury,trader,position,owner:u.publicKey,systemProgram};
 };
 const finish=(m,u,n,actor=u)=>{const {policy,systemProgram,...rest}=accounts(m,u,n);return {...rest,actor:actor.publicKey};};
 const intent=(n,sequence=1,limit=P)=>({nonce:bn(n),sequence:bn(sequence),expiresAtSlot:bn(1000),limitPrice:bn(limit),maxOpenFee:bn(S)});
 const args=(side,n,reserve=20n*S)=>[side,bn(S),100,intent(n),bn(reserve)];
 const [m1,m2]=markets;

 // a is maker (short), b is taker (long).
 const traderFor=u=>derive("hybrid-trader",master,u.publicKey);
 const orderAddress=n=>derive("hybrid-order",traderFor(a),bn(n).toArrayLike(Buffer,"le",8));
 const pairAddress=(n,u=b,tn=n===3?2:0)=>derive("hybrid-pair",orderAddress(n),u.publicKey,bn(tn).toArrayLike(Buffer,"le",8));
 const terms=(n,extra={})=>({nonce:bn(n),makerSide:short,makerMargin:bn(S),makerLeverage:100,takerMargin:bn(S),takerLeverage:100,makerCap:bn(S),takerCap:bn(S),limitPrice:bn(P),expiresAtSlot:bn(1000),atomicCloseConsent:true,...extra});
 const placeAccounts=(n,m=m1)=>({config,master,bucket:m.bucket,policy:m.policy,book:m.book,feed:m.feed,trader:traderFor(a),order:orderAddress(n),maker:a.publicKey,systemProgram});
 const cancelAccounts=(n,actor=a)=>({order:orderAddress(n),maker:a.publicKey,actor:actor.publicKey});
 const fillAccounts=(n,m=m1,u=b,tn=n===3?2:0)=>({config,master,bucket:m.bucket,policy:m.policy,book:m.book,feed:m.feed,marginVault,treasury,trader:traderFor(u),order:orderAddress(n),pair:pairAddress(n,u,tn),maker:a.publicKey,taker:u.publicKey,systemProgram});
 const finishPair=(n,actor=b)=>({config,master,bucket:m1.bucket,book:m1.book,feed:m1.feed,marginVault,treasury,pair:pairAddress(n),maker:a.publicKey,taker:b.publicKey,actor:actor.publicKey});
 const fillArgs=(n,consent=true,cap=S)=>[intent(n),bn(cap),consent];
 const txMany=async(signer,instructions)=>{
  const ixs=await Promise.all(instructions.map(([method,args,ac])=>program.methods[method](...args).accountsStrict(ac).instruction()));
  svm.expireBlockhash();const tx=new Transaction({feePayer:signer.publicKey,recentBlockhash:svm.latestBlockhash()}).add(...ixs);tx.sign(signer);return svm.sendTransaction(tx);
 };
 const nonce=u=>value("hybridTrader",traderFor(u),"nextNonce");
 const pairOi=()=>value("hybridMarketBucket",m1.bucket,"pairedNotional");
 await reject("placeHybridOrder",[terms(0,{makerCap:bn(S+1n)})],placeAccounts(0),a,[],/InvalidPair/);
 await reject("placeHybridOrder",[terms(0,{atomicCloseConsent:false})],placeAccounts(0),a,[],/InvalidPair/);
 assert.equal(nonce(a),0n);assert.equal(svm.getAccount(orderAddress(0)),null);
 await pass("placeHybridOrder",[terms(0)],placeAccounts(0),a);
 assert.equal(spendable(orderAddress(0)),1060000000n);assert.equal(nonce(a),1n);
 assert.equal(locked(),0n);assert.equal(reserved(),0n);assert.equal(capital(),100n*S);check();
 await reject("cancelHybridOrder",[],cancelAccounts(0,keeper),keeper,[],/WrongAuthority/);
 const a0=wallet(a.publicKey),escrow=wallet(orderAddress(0));
 await pass("cancelHybridOrder",[],cancelAccounts(0),a);
 assert.equal(wallet(a.publicKey)-a0,escrow-5000n);assert.equal(svm.getAccount(orderAddress(0)),null);
 await reject("placeHybridOrder",[terms(0)],placeAccounts(0),a,[],/WrongNonce/);
 // A permissionless expiry returns only to maker, not the caller.
 await pass("placeHybridOrder",[terms(1,{expiresAtSlot:bn(2)})],placeAccounts(1),a);
 svm.warpToSlot(2n);
 await reject("fillHybridOrder",fillArgs(0),fillAccounts(1),b,[],/QuoteExpired/);
 const beforeExpiry=wallet(a.publicKey),expiredEscrow=wallet(orderAddress(1));
 await pass("cancelHybridOrder",[],cancelAccounts(1,keeper),keeper);
 assert.equal(wallet(a.publicKey)-beforeExpiry,expiredEscrow);assert.equal(nonce(a),2n);
 // Re-establish fixture freshness after slot warp.
 await pass("publishFixturePrice",[bn(2),bn(P)],{feed:m1.feed,authority:oracle.publicKey},oracle);
 await pass("publishFixturePrice",[bn(2),bn(P)],{feed:m2.feed,authority:oracle.publicKey},oracle);
 const liveIntent=(n)=>({nonce:bn(n),sequence:bn(2),expiresAtSlot:bn(1000),limitPrice:bn(P),maxOpenFee:bn(S)});
 const liveArgs=(n,consent=true,cap=S)=>[liveIntent(n),bn(cap),consent];
 await pass("placeHybridOrder",[terms(2)],placeAccounts(2),a);
 await reject("fillHybridOrder",liveArgs(0,false),fillAccounts(2),b,[],/InvalidPair/);
 await reject("fillHybridOrder",liveArgs(0,true,S-1n),fillAccounts(2),b,[],/QuoteLimit/);
 await reject("fillHybridOrder",liveArgs(3),fillAccounts(2,m1,a,3),a,[],/InvalidPair/);
 await reject("fillHybridOrder",liveArgs(0),fillAccounts(2,m2),b);
 assert.equal(nonce(b),0n);assert.equal(pairOi(),0n);assert.equal(reserved(),0n);
 // Multi-instruction transaction: paired full fill + independent residual.
 // Failure in the residual must roll back the entire matched fill.
 const fill=["fillHybridOrder",liveArgs(0),fillAccounts(2)];
 const residual=(reserve)=>["openHybridPosition",[long,bn(S/2n),10,liveIntent(1),bn(reserve)],accounts(m1,b,1)];
 const before={capital:capital(),accrued:accrued(),escrow:wallet(orderAddress(2))};
 const bad=await txMany(b,[fill,residual(30n*S)]);
 assert.ok(bad instanceof FailedTransactionMetadata);assert.match(bad.meta().logs().join("\n"),/RiskLimit/);
 assert.equal(wallet(orderAddress(2)),before.escrow);assert.equal(svm.getAccount(pairAddress(2)),null);
 assert.equal(nonce(b),0n);assert.equal(capital(),before.capital);assert.equal(accrued(),before.accrued);assert.equal(pairOi(),0n);assert.equal(locked(),0n);check();
 // H3.0 regression: first instruction must actually complete; merely
 // matching a risk error in some earlier instruction is not sufficient.
 const badLogs=bad.meta().logs().join("\n");
 assert.match(badLogs,/Instruction: FillHybridOrder[\s\S]*Program GvLxkeuVj4ytT7YQEmRuAJqERcFqKmVWjiGKTk7oXEJM success[\s\S]*Instruction: OpenHybridPosition/);
 assert.doesNotMatch(badLogs,/sum of account balances before and after instruction do not match/);

 const good=await txMany(b,[fill,residual(S)]);
 assert.ok(good instanceof TransactionMetadata,good.meta?.().logs().join("\n"));
 assert.equal(svm.getAccount(orderAddress(2)),null);assert.equal(nonce(b),2n);
 assert.equal(pairOi(),100n*S);assert.equal(reserved(),S);assert.equal(locked(),2500000000n);
 assert.equal(value("hybridMarketBucket",m1.bucket,"longOi"),105n*S);
 assert.equal(value("hybridMarketBucket",m1.bucket,"shortOi"),100n*S);
 assert.equal(capital(),100061500000n);assert.equal(accrued(),61500000n);check();
 await reject("fillHybridOrder",liveArgs(2),fillAccounts(2),b);
 await reject("settleHybridPair",[],finishPair(2,keeper),keeper,[],/NoKnockout/);
 const closeIntent=(seq,min=0n)=>({sequence:bn(seq),expiresAtSlot:bn(1000),minPayout:bn(min)});
 await reject("closeHybridPair",[closeIntent(2)],finishPair(2,keeper),keeper,[],/WrongAuthority/);
 await reject("closeHybridPair",[closeIntent(2,2n*S)],finishPair(2),b,[],/QuoteLimit/);
 // +0.5% => taker +0.5 SOL, maker -0.5 SOL, no LP PnL.
 await pass("publishFixturePrice",[bn(3),bn(P*1005n/1000n)],{feed:m1.feed,authority:oracle.publicKey},oracle);
 const ma=wallet(a.publicKey),tb=wallet(b.publicKey),rent=wallet(pairAddress(2)),lpBefore=capital(),trBefore=accrued();
 await pass("closeHybridPair",[closeIntent(3,1440000000n)],finishPair(2),b);
 assert.equal(wallet(a.publicKey)-ma,440000000n);
 assert.equal(wallet(b.publicKey)-tb,1440000000n+rent-5000n);
 assert.equal(capital()-lpBefore,60000000n);assert.equal(accrued()-trBefore,60000000n);
 assert.equal(svm.getAccount(pairAddress(2)),null);assert.equal(pairOi(),0n);assert.equal(reserved(),S);assert.equal(locked(),S/2n);check();
 await pass("closeHybridPosition",[bn(1),closeIntent(3)],finish(m1,b,1),b);
 assert.equal(reserved(),0n);assert.equal(locked(),0n);check();
 // A gap transfers at most the opposing collateral. No reward or LP loss.
 await pass("publishFixturePrice",[bn(4),bn(P)],{feed:m1.feed,authority:oracle.publicKey},oracle);
 await pass("placeHybridOrder",[terms(3)],placeAccounts(3),a);
 await pass("fillHybridOrder",[{...liveIntent(2),sequence:bn(4)},bn(S),true],fillAccounts(3),b);
 await pass("publishFixturePrice",[bn(5),bn(P/2n)],{feed:m1.feed,authority:oracle.publicKey},oracle);
 const ba=wallet(a.publicKey),bb=wallet(b.publicKey),rent2=wallet(pairAddress(3)),capital2=capital(),treasury2=accrued();
 await pass("settleHybridPair",[],finishPair(3,keeper),keeper);
 assert.equal(wallet(a.publicKey)-ba,1940000000n);assert.equal(wallet(b.publicKey)-bb,rent2);
 assert.equal(capital()-capital2,30000000n);assert.equal(accrued()-treasury2,30000000n);
 assert.equal(pairOi(),0n);assert.equal(reserved(),0n);assert.equal(locked(),0n);check();
 assert.equal(value("hybridMarketBucket",m1.bucket,"longOi"),0n);assert.equal(value("hybridMarketBucket",m1.bucket,"shortOi"),0n);
});
