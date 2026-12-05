// In-memory fixture prices only; no network, no deployment.
const assert=require("node:assert/strict");
const {test}=require("node:test");
const {Program,BN}=require("@coral-xyz/anchor");
const {Keypair,PublicKey,SystemProgram,Transaction}=require("@solana/web3.js");
const {TransactionMetadata,FailedTransactionMetadata}=require("litesvm");
const {createSvm}=require("../support/litesvm.cjs");
const {readFileSync}=require("node:fs");
const S=1000000000n,P=1000000000n,bn=n=>new BN(n.toString()),long={long:{}},short={short:{}};
test("H2.1 native shared vault: two 100x markets, global reserve contention, direct payout and fee conservation",{skip:!process.env.DARDO_HYBRID_IDL||!process.env.DARDO_HYBRID_ELF},async()=>{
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
 const x=accounts(m1,a,0),y=accounts(m2,b,0);
 await reject("openHybridPosition",args(long,0),{...x,feed:m2.feed},a);
 assert.equal(svm.getAccount(x.position),null);assert.equal(reserved(),0n);
 await pass("openHybridPosition",args(long,0),x,a);
 await pass("openHybridPosition",args(short,0),y,b);
 assert.equal(reserved(),40n*S);assert.equal(locked(),2n*S);assert.equal(capital(),100060000000n);assert.equal(accrued(),60000000n);check();
 assert.equal(value("hybridMarketBucket",m1.bucket,"longOi"),100n*S);
 assert.equal(value("hybridMarketBucket",m2.bucket,"shortOi"),100n*S);
 const z=accounts(m1,a,1);
 await reject("openHybridPosition",args(long,1,S),z,a,[],/RiskLimit/);
 assert.equal(svm.getAccount(z.position),null);assert.equal(value("hybridTrader",x.trader,"nextNonce"),1n);assert.equal(reserved(),40n*S);check();
 await reject("withdrawHybridMaster",[bn(capital()-reserved()-10n*S+1n)],gov,admin,[risk]);
 await reject("settleHybridPosition",[bn(0)],finish(m1,a,0,keeper),keeper);
 await reject("closeHybridPosition",[bn(0),{sequence:bn(1),expiresAtSlot:bn(1000),minPayout:bn(0)}],finish(m1,a,0,keeper),keeper);
 await pass("pauseHybridBucket",[],{config,master,bucket:m1.bucket,authority:risk.publicKey},risk);
 await reject("openHybridPosition",args(long,1,S),z,a,[],/MarketPaused/);
 // +20% caps long at 20 SOL. Permissionless payout still goes directly to owner.
 await pass("publishFixturePrice",[bn(2),bn(P*12n/10n)],{feed:m1.feed,authority:oracle.publicKey},oracle);
 const beforeA=wallet(a.publicKey),rentA=BigInt(svm.getAccount(x.position).lamports);
 await reject("closeHybridPosition",[bn(0),{sequence:bn(2),expiresAtSlot:bn(1000),minPayout:bn(22n*S)}],finish(m1,a,0),a);
 // Measure again after failed transaction fee.
 const a0=wallet(a.publicKey);
 await pass("settleHybridPosition",[bn(0)],finish(m1,a,0,keeper),keeper);
 assert.equal(wallet(a.publicKey)-a0,20940000000n+rentA);
 assert.equal(svm.getAccount(x.position),null);assert.equal(reserved(),20n*S);assert.equal(locked(),S);
 assert.equal(capital(),80090000000n);assert.equal(accrued(),90000000n);check();
 assert.ok(beforeA>=a0);
 // Short loses the entire margin in a price gap; zero payout and close fee.
 await pass("publishFixturePrice",[bn(2),bn(P*2n)],{feed:m2.feed,authority:oracle.publicKey},oracle);
 const b0=wallet(b.publicKey),rentB=BigInt(svm.getAccount(y.position).lamports);
 await pass("settleHybridPosition",[bn(0)],finish(m2,b,0,keeper),keeper);
 assert.equal(wallet(b.publicKey)-b0,rentB);
 assert.equal(capital(),81090000000n);assert.equal(accrued(),90000000n);assert.equal(reserved(),0n);assert.equal(locked(),0n);check();
 assert.equal(svm.getAccount(y.position),null);
 for(const m of markets){
  assert.equal(value("hybridMarketBucket",m.bucket,"reserved"),0n);
  assert.equal(value("hybridMarketBucket",m.bucket,"longOi"),0n);assert.equal(value("hybridMarketBucket",m.bucket,"shortOi"),0n);
  for(const v of [m.lpVault,m.legacyMargin,m.feeVault])assert.equal(spendable(v),0n);
 }
 // Reuse of a settled nonce rejected even though position rent was returned.
 await reject("openHybridPosition",args(short,0,S),y,b,[],/WrongNonce/);
 // Direct owner close with min payout and exact current price, no separate withdrawal.
 const next=accounts(m2,b,1);
 await pass("openHybridPosition",[short,bn(S),10,intent(1,2,P*2n),bn(S)],next,b);
 await pass("closeHybridPosition",[bn(1),{sequence:bn(2),expiresAtSlot:bn(1000),minPayout:bn(994000000n)}],finish(m2,b,1),b);
 assert.equal(reserved(),0n);assert.equal(locked(),0n);check();
});
