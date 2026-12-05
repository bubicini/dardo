// In-memory fixture prices only; no network, no deployment.
const assert=require("node:assert/strict");
const {test}=require("node:test");
const {Program,BN}=require("@coral-xyz/anchor");
const {Keypair,PublicKey,SystemProgram,Transaction}=require("@solana/web3.js");
const {TransactionMetadata,FailedTransactionMetadata}=require("litesvm");
const {createSvm}=require("../support/litesvm.cjs");
const {readFileSync}=require("node:fs");
const S=1000000000n,P=1000000000n,bn=n=>new BN(n.toString()),long={long:{}},short={short:{}};
test("H3.1 partial fills, exact escrow, independent taker identities and cancel remainder",{skip:!process.env.DARDO_HYBRID_IDL||!process.env.DARDO_HYBRID_ELF},async()=>{
 const program=new Program(JSON.parse(readFileSync(process.env.DARDO_HYBRID_IDL,"utf8")),{}),svm=createSvm();
 svm.warpToSlot(1n);svm.addProgramFromFile(program.programId,process.env.DARDO_HYBRID_ELF);
 const admin=Keypair.generate(),risk=Keypair.generate(),a=Keypair.generate(),b=Keypair.generate(),c=Keypair.generate(),keeper=Keypair.generate(),oracle=Keypair.generate();
 for(const x of [admin,risk,a,b,c,keeper,oracle])assert.ok(svm.airdrop(x.publicKey,1000n*S) instanceof TransactionMetadata);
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
 for(const u of [a,b,c]){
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

 await pass("placeHybridOrder",[terms(0)],placeAccounts(0),a);
 const part=(n,amount,cap)=>[intent(n),bn(cap),true,bn(amount)];
 await reject("fillHybridOrderPartial",part(0,40n*S+1n,400000000n),fillAccounts(0,m1,b,0),b,[],/InvalidPair/);
 await reject("fillHybridOrderPartial",part(0,100n*S-100n,S-1n),fillAccounts(0,m1,b,0),b,[],/InvalidPair/);
 await reject("fillHybridOrderPartial",part(0,40n*S,400000001n),fillAccounts(0,m1,b,0),b,[],/QuoteLimit/);
 assert.equal(spendable(orderAddress(0)),1060000000n);assert.equal(nonce(b),0n);
 await pass("fillHybridOrderPartial",part(0,40n*S,400000000n),fillAccounts(0,m1,b,0),b);
 assert.equal(value("hybridOrder",orderAddress(0),"notional"),60n*S);
 assert.equal(spendable(orderAddress(0)),636000000n);assert.equal(pairOi(),40n*S);assert.equal(locked(),800000000n);assert.equal(reserved(),0n);check();
 await reject("fillHybridOrderPartial",part(0,40n*S,400000000n),fillAccounts(0,m1,b,0),b);
 await reject("fillHybridOrder",fillArgs(0,true,S),fillAccounts(0,m1,c,0),c,[],/QuoteLimit/);
 await pass("fillHybridOrderPartial",part(0,20n*S,200000000n),fillAccounts(0,m1,c,0),c);
 assert.equal(value("hybridOrder",orderAddress(0),"notional"),40n*S);
 assert.equal(spendable(orderAddress(0)),424000000n);assert.equal(pairOi(),60n*S);assert.equal(locked(),1200000000n);assert.equal(reserved(),0n);check();
 assert.ok(svm.getAccount(pairAddress(0,b,0)));assert.ok(svm.getAccount(pairAddress(0,c,0)));
 const before=wallet(a.publicKey),escrow=wallet(orderAddress(0));
 await pass("cancelHybridOrder",[],cancelAccounts(0),a);
 assert.equal(wallet(a.publicKey)-before,escrow-5000n);assert.equal(svm.getAccount(orderAddress(0)),null);assert.equal(locked(),1200000000n);
 const finishFor=(u)=>({...finishPair(0,u),pair:pairAddress(0,u,0),taker:u.publicKey});
 await pass("closeHybridPair",[{sequence:bn(1),expiresAtSlot:bn(1000),minPayout:bn(0)}],finishFor(b),b);
 assert.equal(pairOi(),20n*S);assert.equal(locked(),400000000n);assert.equal(reserved(),0n);check();
 await pass("closeHybridPair",[{sequence:bn(1),expiresAtSlot:bn(1000),minPayout:bn(0)}],finishFor(c),c);
 assert.equal(pairOi(),0n);assert.equal(locked(),0n);assert.equal(reserved(),0n);check();
 // Full consumption of a previously partially filled order refunds rent
 // only after the last fill. Two successive fills by the same taker have
 // distinct nonce-derived pair PDAs.
 await pass("placeHybridOrder",[terms(1)],placeAccounts(1),a);
 await pass("fillHybridOrderPartial",part(1,50n*S,500000000n),fillAccounts(1,m1,b,1),b);
 await pass("fillHybridOrder",fillArgs(2,true,500000000n),fillAccounts(1,m1,b,2),b);
 assert.equal(svm.getAccount(orderAddress(1)),null);
 for(const n of [1,2])assert.ok(svm.getAccount(pairAddress(1,b,n)));
 assert.equal(pairOi(),100n*S);assert.equal(locked(),2n*S);assert.equal(reserved(),0n);check();
 for(const n of [1,2])await pass("closeHybridPair",[{sequence:bn(1),expiresAtSlot:bn(1000),minPayout:bn(0)}],{...finishPair(1,b),pair:pairAddress(1,b,n)},b);
 assert.equal(pairOi(),0n);assert.equal(locked(),0n);check();
});
