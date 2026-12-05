// In-memory fixture prices only; no network, no deployment.
const assert=require("node:assert/strict");
const {test}=require("node:test");
const {Program,BN}=require("@coral-xyz/anchor");
const {Keypair,PublicKey,SystemProgram,Transaction}=require("@solana/web3.js");
const {TransactionMetadata,FailedTransactionMetadata}=require("litesvm");
const {createSvm}=require("../support/litesvm.cjs");
const {readFileSync}=require("node:fs");
const S=1000000000n,P=1000000000n,bn=n=>new BN(n.toString()),long={long:{}},short={short:{}};
test("H4.0 SDK wire parity and real mixed route against accepted H3.1 ELF",async()=>{
 assert.ok(process.env.DARDO_HYBRID_IDL&&process.env.DARDO_HYBRID_ELF);
 const sdk=await import("../../packages/sdk/hybrid.ts"),math=await import("../../packages/sdk/hybrid-math.ts");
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


 const mode="fixture",m=m1.market,ai={nonce:0n,sequence:1n,expiresAtSlot:1000n,limitPrice:P,maxOpenFee:S};
 const ci={sequence:1n,expiresAtSlot:1000n,minPayout:0n},aci={sequence:bn(1),expiresAtSlot:bn(1000),minPayout:bn(0)};
 const t={nonce:0n,makerSide:"short",makerMargin:400000000n,makerLeverage:100,takerMargin:400000000n,takerLeverage:100,makerCap:400000000n,takerCap:400000000n,limitPrice:P,expiresAtSlot:1000n,atomicCloseConsent:true};
 const anchorT=terms(0,{makerMargin:bn(t.makerMargin),takerMargin:bn(t.takerMargin),makerCap:bn(t.makerCap),takerCap:bn(t.takerCap)});
 const same=async(ix,name,args,ac)=>{
  const expected=await program.methods[name](...args).accountsStrict(ac).instruction();
  assert.ok(ix.programId.equals(expected.programId),name);assert.deepEqual(ix.data,expected.data,name);
  assert.deepEqual(ix.keys.map(k=>[k.pubkey.toBase58(),k.isSigner,k.isWritable]),expected.keys.map(k=>[k.pubkey.toBase58(),k.isSigner,k.isWritable]),name);
 };
 const send=async(u,ixs)=>{
  svm.expireBlockhash();const tx=new Transaction({feePayer:u.publicKey,recentBlockhash:svm.latestBlockhash()}).add(...ixs);
  tx.sign(u);assert.ok(tx.serialize().length<=1232);
  const result=svm.sendTransaction(tx);assert.ok(result instanceof TransactionMetadata,result.meta?.().logs().join("\n"));return result;
 };
 await same(sdk.initializeHybridTrader(c.publicKey),"initializeHybridTrader",[],{config,master,trader:traderFor(c),owner:c.publicKey,systemProgram});
 await same(sdk.placeHybridOrder(m,mode,a.publicKey,t),"placeHybridOrder",[anchorT],placeAccounts(0));
 await send(a,[sdk.placeHybridOrder(m,mode,a.publicKey,t)]);
 const info=svm.getAccount(orderAddress(0)),rent=svm.minimumBalanceForRentExemption(BigInt(info.data.length));
 const account={...info,lamports:Number(info.lamports),data:Buffer.from(info.data)};
 const order=sdk.decodeFundedOrder(m,orderAddress(0),account,rent);
 assert.deepEqual(order.terms,t);assert.equal(order.escrow,424000000n);
 assert.throws(()=>sdk.decodeFundedOrder(m2.market,orderAddress(0),account,rent),/Wrong order identity/);
 assert.throws(()=>sdk.decodeFundedOrder(m,orderAddress(0),{...account,lamports:Number(rent)+1},rent),/Unfunded order/);
 await same(sdk.cancelHybridOrder(order,a.publicKey),"cancelHybridOrder",[],cancelAccounts(0));
 await same(sdk.fillHybridOrder(order,mode,b.publicKey,ai,40n*S,t.takerCap,true),"fillHybridOrderPartial",[intent(0),bn(t.takerCap),true,bn(40n*S)],fillAccounts(0));
 const split=math.splitPair(t,20n*S);
 assert.equal(split.filled.takerMargin,200000000n);assert.equal(split.fee,12000000n);
 assert.equal(math.largestPairFill(t,20n*S+1n),20n*S);
 assert.throws(()=>math.splitPair(t,20n*S+1n));
 const q=math.pairSettlement(split.filled,P,P*1005n/1000n);
 assert.equal(q.makerPnl,-100000000n);assert.equal(q.takerPayout,288000000n);
 assert.equal(q.makerPayout+q.takerPayout+q.makerFee+q.takerFee,400000000n);
 const request={market:m,mode,owner:b.publicKey,side:"long",margin:S,leverage:100,mark:P,slot:1n,intent:ai,orders:[order,order],allowPair:true,allowVault:true,minProfitCap:12400000000n,minMatchedNotional:40n*S,maxTotalOpenFee:60000000n,vaultProfitCap:margin=>20n*margin,initializeTrader:false};
 const plan=sdk.planHybridRoute(request);
 assert.equal(plan.executionAuthorized,false);assert.equal(plan.fills.length,2);assert.equal(plan.matchedNotional,40n*S);assert.equal(plan.vaultNotional,60n*S);assert.equal(plan.profitCap,12400000000n);assert.equal(plan.walletDebit,1060000000n);assert.equal(plan.nextNonce,2n);
 assert.throws(()=>sdk.planHybridRoute({...request,maxTotalOpenFee:59999999n}),/Route limits/);
 assert.throws(()=>sdk.planHybridRoute({...request,allowPair:false}),/Route limits/);
 assert.throws(()=>sdk.planHybridRoute({...request,allowVault:false}),/Unfilled route/);
 await same(plan.instructions[1],"openHybridPosition",[long,bn(600000000n),100,intent(1),bn(12n*S)],accounts(m1,b,1));
 await send(b,plan.instructions);
 assert.equal(svm.getAccount(orderAddress(0)),null);assert.equal(nonce(b),2n);assert.equal(pairOi(),40n*S);assert.equal(reserved(),12n*S);assert.equal(locked(),1400000000n);assert.equal(accrued(),42000000n);check();
 await same(sdk.finishHybridPair(m,mode,order.address,a.publicKey,b.publicKey,0n,b.publicKey,ci),"closeHybridPair",[aci],finishPair(0));
 await same(sdk.finishHybridPair(m,mode,order.address,a.publicKey,b.publicKey,0n,keeper.publicKey),"settleHybridPair",[],finishPair(0,keeper));
 await same(sdk.finishHybridPosition(m,mode,b.publicKey,1n,b.publicKey,ci),"closeHybridPosition",[bn(1),aci],finish(m1,b,1));
 await same(sdk.finishHybridPosition(m,mode,b.publicKey,1n,keeper.publicKey),"settleHybridPosition",[bn(1)],finish(m1,b,1,keeper));
 await send(b,[sdk.finishHybridPair(m,mode,order.address,a.publicKey,b.publicKey,0n,b.publicKey,ci),sdk.finishHybridPosition(m,mode,b.publicKey,1n,b.publicKey,ci)]);
 assert.equal(reserved(),0n);assert.equal(locked(),0n);assert.equal(pairOi(),0n);assert.equal(accrued(),84000000n);check();
});
