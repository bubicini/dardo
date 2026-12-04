// Build candidate fixture ELF and generated IDL into isolated paths first.
// Never use the already-deployed artifact for this new instruction test.
const assert=require("node:assert/strict");
const {test}=require("node:test");
const {Program,BN}=require("@coral-xyz/anchor");
const {Keypair,PublicKey,SystemProgram,Transaction}=require("@solana/web3.js");
const {TransactionMetadata,FailedTransactionMetadata}=require("litesvm");
const {createSvm}=require("../support/litesvm.cjs");
const {readFileSync}=require("node:fs");
const SOL=1000000000n,bn=n=>new BN(n.toString());
test("explicit SOL reserve: dual authorization, >4x payoff, gap cap and isolated vault conservation", {skip:!process.env.DARDO_PROFIT_IDL||!process.env.DARDO_PROFIT_FIXTURE_ELF}, async()=>{
  const idl=JSON.parse(readFileSync(process.env.DARDO_PROFIT_IDL??"target/profit-review/adaptive_perps.json","utf8"));
  const svm=createSvm();svm.warpToSlot(1n);
  const program=new Program(idl,{});
  svm.addProgramFromFile(program.programId,process.env.DARDO_PROFIT_FIXTURE_ELF??"target/profit-review/adaptive_perps.so");
  const admin=Keypair.generate(),risk=Keypair.generate(),lp=Keypair.generate(),owner=Keypair.generate(),oracle=Keypair.generate(),keeper=Keypair.generate();
  for(const x of [admin,risk,lp,owner,oracle,keeper])assert.ok(svm.airdrop(x.publicKey,700n*SOL) instanceof TransactionMetadata);
  const derive=(name,...keys)=>PublicKey.findProgramAddressSync([Buffer.from(name),...keys.map(x=>x instanceof PublicKey?x.toBuffer():x)],program.programId)[0];
  const [config,bump]=PublicKey.findProgramAddressSync([Buffer.from("config")],program.programId);
  const data=await program.coder.accounts.encode("globalConfig",{admin:admin.publicKey,riskAuthority:risk.publicKey,maxLeverage:100,bump});
  svm.setAccount(config,{lamports:Number(svm.minimumBalanceForRentExemption(BigInt(data.length))),data,owner:program.programId,executable:false,rentEpoch:0});
  const systemProgram=SystemProgram.programId,base=Keypair.generate().publicKey;
  const market=derive("market",base,new PublicKey("So11111111111111111111111111111111111111112"),Buffer.from([1,0]));
  const book=derive("market-book",market),lpVault=derive("lp-vault",market),marginVault=derive("margin-vault",market),feeVault=derive("fee-vault",market),feed=derive("fixture-feed",market);
  const policy=derive("profit-policy",market),userMargin=derive("user-margin",market,owner.publicKey),lpPosition=derive("lp-position",market,lp.publicKey);
  const primary={book,lpVault,marginVault,feeVault,feed};
  const ix=(method,args,accounts)=>program.methods[method](...args).accountsStrict(accounts).instruction();
  const tx=(signer,instruction,extra=[])=>{svm.expireBlockhash();const t=new Transaction({feePayer:signer.publicKey,recentBlockhash:svm.latestBlockhash()}).add(instruction);t.sign(signer,...extra);return svm.sendTransaction(t);};
  const call=async(signer,method,args,accounts,extra=[])=>{const r=tx(signer,await ix(method,args,accounts),extra);assert.ok(r instanceof TransactionMetadata,r.meta?.().logs().join("\n"));return r;};
  const reject=async(signer,method,args,accounts,pattern,extra=[])=>{const r=tx(signer,await ix(method,args,accounts),extra);assert.ok(r instanceof FailedTransactionMetadata);assert.match(r.meta().logs().join("\n"),pattern);};
  const decode=(name,key)=>program.coder.accounts.decode(name,Buffer.from(svm.getAccount(key).data));
  const readBook=()=>decode("marketBook",book);
  const position=nonce=>derive("position",userMargin,bn(nonce).toArrayLike(Buffer,"le",8));
  const policyAccounts={config,book,policy,admin:admin.publicKey,riskAuthority:risk.publicKey,systemProgram};
  await call(lp,"proposeMarket",[base,1],{config,market,proposer:lp.publicKey,systemProgram});
  await call(admin,"initializeMarketVaults",[100,oracle.publicKey],{config,market,...primary,admin:admin.publicKey,systemProgram});
  await call(lp,"initializeLpPosition",[],{book,lpPosition,owner:lp.publicKey,systemProgram});
  await call(owner,"initializeUserMargin",[],{book,userMargin,owner:owner.publicKey,systemProgram});
  await call(lp,"depositLp",[bn(500n*SOL),bn(500n*SOL)],{book,lpPosition,lpVault,owner:lp.publicKey,systemProgram});
  await call(owner,"depositMargin",[bn(10n*SOL)],{book,userMargin,marginVault,owner:owner.publicKey,systemProgram});
  const limits={maxPositionReserve:bn(200n*SOL),maxTotalReserved:bn(250n*SOL),maxPositionNotional:bn(100n*SOL),
    maxGrossOi:bn(200n*SOL),maxSkew:bn(100n*SOL),minDepth:bn(SOL/4n),minAge:bn(3600),
    maxVolatilityBps:25,maxLeverage:100,utilizationBps:6000};
  await reject(admin,"initializeProfitPolicy",[limits],{...policyAccounts,riskAuthority:owner.publicKey},/ConstraintHasOne/,[owner]);
  assert.equal(svm.getAccount(policy),null);
  await reject(admin,"initializeProfitPolicy",[{...limits,maxPositionReserve:bn(201n*SOL),maxTotalReserved:bn(200n*SOL)}],policyAccounts,/RiskLimit/,[risk]);
  assert.equal(svm.getAccount(policy),null);
  const {dardoInstructions,decodeProfitPolicy,decodeReservedOpen}=await import("../../packages/sdk/instructions.ts");
  const sdk=dardoInstructions(program.provider);
  const sdkLimits={maxPositionReserve:200n*SOL,maxTotalReserved:250n*SOL,maxPositionNotional:100n*SOL,
    maxGrossOi:200n*SOL,maxSkew:100n*SOL,minDepth:SOL/4n,minAge:3600n,maxVolatility:25n,maxLeverage:100,utilization:6000n};
  const assertWire=(a,b)=>{
    assert.ok(a.programId.equals(b.programId));assert.deepEqual(a.data,b.data);
    assert.deepEqual(a.keys.map(k=>[k.pubkey.toBase58(),k.isSigner,k.isWritable]),b.keys.map(k=>[k.pubkey.toBase58(),k.isSigner,k.isWritable]));
  };
  assertWire(sdk.initializeProfitPolicy(market,admin.publicKey,risk.publicKey,sdkLimits),
    await ix("initializeProfitPolicy",[limits],policyAccounts));
  await call(admin,"initializeProfitPolicy",[limits],policyAccounts,[risk]);
  assert.deepEqual(decodeProfitPolicy(market,svm.getAccount(policy)),sdkLimits);
  const entry=1000000000n,deadline=bn("18446744073709551615"),long={long:{}},short={short:{}};
  const publish=(sequence,price)=>call(oracle,"publishFixturePrice",[bn(sequence),bn(price)],{feed,authority:oracle.publicKey});
  assert.equal(readBook().terms.cap,0);
  await publish(1,entry);
  await call(admin,"activateMarket",[],{config,book,lpVault,feed,admin:admin.publicKey});
  const openAccounts=nonce=>({trade:{...primary,config,userMargin,position:position(nonce),owner:owner.publicKey,rentPayer:owner.publicKey,systemProgram},policy});
  const finish=(nonce,actor)=>({...primary,userMargin,position:position(nonce),owner:owner.publicKey,actor:actor.publicKey});
  const intent=(nonce,sequence,mark)=>({nonce:bn(nonce),sequence:bn(sequence),expiresAtSlot:deadline,limitPrice:bn(mark),maxOpenFee:bn(SOL)});
  await reject(owner,"openPosition",[long,bn(SOL),100,intent(0,1,entry)],openAccounts(0).trade,/InvalidAmount/);
  await reject(owner,"openReservedPosition",[long,bn(SOL),100,intent(0,1,entry),bn(201n*SOL)],openAccounts(0),/RiskLimit/);
  await reject(owner,"openReservedPosition",[short,bn(SOL),100,intent(0,1,entry),bn(101n*SOL)],openAccounts(0),/Invalid/);
  assert.equal(svm.getAccount(position(0)),null);
  assert.equal(readBook().reserved.toString(),"0");
  const sdkOpen=await sdk.openReserved(market,owner.publicKey,"long",SOL,100,
    {nonce:0n,sequence:1n,expiresAtSlot:18446744073709551615n,limitPrice:entry,maxOpenFee:SOL},200n*SOL,"fixture");
  assertWire(sdkOpen,await ix("openReservedPosition",[long,bn(SOL),100,intent(0,1,entry),bn(200n*SOL)],openAccounts(0)));
  assert.equal(decodeReservedOpen(sdkOpen.data).data.profitReserve,200n*SOL);
  assert.ok(tx(owner,sdkOpen) instanceof TransactionMetadata);
  assert.equal(readBook().reserved.toString(),String(200n*SOL));
  assert.equal(decode("tradePosition",position(0)).terms.cap,0);
  assert.equal(decode("tradePosition",position(0)).reserve.toString(),String(200n*SOL));
  await reject(owner,"openReservedPosition",[long,bn(SOL),100,intent(1,1,entry),bn(100n*SOL)],openAccounts(1),/RiskLimit/);
  await publish(2,entry*2n);
  const closed=await call(owner,"closePosition",[bn(0),{sequence:bn(2),expiresAtSlot:deadline,minPayout:bn(100n*SOL)}],finish(0,owner));
  assert.equal(readBook().lpCapital.toString(),String(400n*SOL));assert.equal(readBook().reserved.toString(),"0");
  assert.equal(svm.getAccount(position(0)),null);
  await call(owner,"openReservedPosition",[long,bn(SOL),100,intent(1,2,entry*2n),bn(200n*SOL)],openAccounts(1));
  await publish(3,entry*20n);
  await call(keeper,"settlePosition",[bn(1)],finish(1,keeper));
  const state=readBook(),margin=decode("userMargin",userMargin);
  assert.equal(state.lpCapital.toString(),String(200n*SOL));assert.equal(state.reserved.toString(),"0");
  assert.equal(state.longOi.toString(),"0");assert.equal(margin.locked.toString(),"0");
  assert.equal(margin.free.toString(),"309760000000");assert.equal(state.protocolFees.toString(),"240000000");
  const vaultRent=svm.minimumBalanceForRentExemption(40n);
  const spendable=key=>BigInt(svm.getAccount(key).lamports)-vaultRent;
  assert.equal(spendable(lpVault)+spendable(marginVault)+spendable(feeVault),510n*SOL);
  assert.equal(svm.getAccount(position(1)),null);

  // Update while active only in the restrictive direction. Existing positions
  // will retain their own reserve, and owner authorization is per generation.
  const next={...limits,maxPositionReserve:bn(100n*SOL),maxTotalReserved:bn(150n*SOL),maxPositionNotional:bn(50n*SOL),
    maxGrossOi:bn(100n*SOL),maxSkew:bn(50n*SOL)};
  const nextSdk={...sdkLimits,maxPositionReserve:100n*SOL,maxTotalReserved:150n*SOL,maxPositionNotional:50n*SOL,
    maxGrossOi:100n*SOL,maxSkew:50n*SOL};
  const {systemProgram:_,...updateAccounts}=policyAccounts;
  assertWire(await sdk.updateProfitPolicy(market,admin.publicKey,risk.publicKey,sdkLimits,nextSdk),
    await ix("updateProfitPolicy",[limits,next],updateAccounts));
  await call(admin,"updateProfitPolicy",[limits,next],updateAccounts,[risk]);
  assert.deepEqual(decodeProfitPolicy(market,svm.getAccount(policy)),nextSdk);
  await reject(admin,"updateProfitPolicy",[limits,next],updateAccounts,/RiskLimit/,[risk]);
  await reject(admin,"updateProfitPolicy",[next,{...next,maxPositionNotional:bn(60n*SOL)}],updateAccounts,/RiskLimit/,[risk]);

  const session=derive("session",userMargin),delegate=keeper;
  const permit=derive("reserved-session",userMargin,bn(1).toArrayLike(Buffer,"le",8));
  await call(owner,"initializeSession",[],{userMargin,session,owner:owner.publicKey,systemProgram});
  await call(owner,"authorizeSession",[bn(0),delegate.publicKey,{expiresAtSlot:bn(1000),maxMargin:bn(SOL),maxNotional:bn(10n*SOL),
    maxLeverage:10,budget:bn(3n*SOL),maxOrders:3,allowOpen:true,allowClose:true}],{userMargin,session,owner:owner.publicKey});
  const permitAccounts={userMargin,session,permit,owner:owner.publicKey,systemProgram};
  assertWire(sdk.authorizeReservedSession(market,owner.publicKey,1n,20n*SOL,20n*SOL),
    await ix("authorizeReservedSession",[bn(1),bn(20n*SOL),bn(20n*SOL)],permitAccounts));
  const delegatedAccounts=n=>({trade:{...openAccounts(n).trade,rentPayer:delegate.publicKey},policy,session,permit,actor:delegate.publicKey});
  const mark=entry*20n;
  await call(owner,"authorizeReservedSession",[bn(1),bn(20n*SOL),bn(20n*SOL)],permitAccounts);
  const args=[long,bn(SOL),10,intent(2,3,mark),bn(20n*SOL),bn(1)];
  const delegatedIx=await sdk.openReservedDelegated(market,owner.publicKey,delegate.publicKey,delegate.publicKey,1n,"long",SOL,10,
    {nonce:2n,sequence:3n,expiresAtSlot:18446744073709551615n,limitPrice:mark,maxOpenFee:SOL},20n*SOL,"fixture");
  assertWire(delegatedIx,await ix("openReservedDelegated",args,delegatedAccounts(2)));
  await reject(delegate,"openReservedDelegated",[long,bn(SOL),10,intent(2,3,mark),bn(21n*SOL),bn(1)],delegatedAccounts(2),/Limit/);
  assert.equal(decode("reservedSession",permit).spent.toString(),"0");
  const opened=tx(delegate,delegatedIx);assert.ok(opened instanceof TransactionMetadata,opened.meta?.().logs().join("\n"));
  assert.equal(decode("reservedSession",permit).spent.toString(),String(20n*SOL));
  await call(admin,"updateProfitPolicy",[next,{...next,maxPositionReserve:bn(10n*SOL)}],updateAccounts,[risk]);
  assert.equal(decode("tradePosition",position(2)).reserve.toString(),String(20n*SOL));
  await reject(delegate,"openReservedDelegated",[long,bn(SOL),10,intent(3,3,mark),bn(SOL),bn(1)],delegatedAccounts(3),/Budget/);
  await call(owner,"revokeSession",[bn(1)],{userMargin,session,owner:owner.publicKey});
  await reject(delegate,"openReservedDelegated",[long,bn(SOL),10,intent(3,3,mark),bn(SOL),bn(1)],delegatedAccounts(3),/WrongGeneration/);
  const closePermit={userMargin,session,permit,owner:owner.publicKey};
  assertWire(sdk.closeReservedSession(market,owner.publicKey,1n),await ix("closeReservedSession",[bn(1)],closePermit));
  await call(owner,"closeReservedSession",[bn(1)],closePermit);assert.equal(svm.getAccount(permit),null);
  assert.equal(decode("tradePosition",position(2)).reserve.toString(),String(20n*SOL));
  await call(owner,"closePosition",[bn(2),{sequence:bn(3),expiresAtSlot:deadline,minPayout:bn(0)}],finish(2,owner));
  assert.equal(readBook().reserved.toString(),"0");

  // Independent *synthetic* publishers exercise the candidate execution
  // feed, not a claim that Mainnet economic independence is verified.
  const secondaryOracle=Keypair.generate();assert.ok(svm.airdrop(secondaryOracle.publicKey,700n*SOL) instanceof TransactionMetadata);
  assert.ok(svm.airdrop(lp.publicKey,500n*SOL) instanceof TransactionMetadata);
  const base2=Keypair.generate().publicKey;
  const m2=derive("market",base2,new PublicKey("So11111111111111111111111111111111111111112"),Buffer.from([1,0]));
  const b2=derive("market-book",m2),l2=derive("lp-vault",m2),v2=derive("margin-vault",m2),f2=derive("fee-vault",m2);
  const primary2=derive("source-config",m2),legacyFeed=derive("price-feed",m2),dualFeed=derive("dual-price-feed",m2),
    secondary=derive("dual-source",m2),policy2=derive("profit-policy",m2);
  const poolA=Keypair.generate().publicKey,poolB=Keypair.generate().publicKey;
  const sourceA=new PublicKey("pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA"),
    sourceB=new PublicKey("CAMMCzo5YL8w4VFF8KVHrK22GGUsp5VTaW7grrKgrWqK");
  let now=2000000000n;
  function clock(){const c=svm.getClock();c.unixTimestamp=now;svm.setClock(c);}
  clock();
  const created=now-2600000n;
  await call(lp,"proposeMarket",[base2,1],{config,market:m2,proposer:lp.publicKey,systemProgram});
  await call(admin,"initializeLiveMarket",[10,poolA,sourceA,oracle.publicKey,bn(created),{mainnet:{}}],
    {config,market:m2,book:b2,lpVault:l2,marginVault:v2,feeVault:f2,source:primary2,feed:legacyFeed,
      admin:admin.publicKey,riskAuthority:risk.publicKey,systemProgram},[risk]);
  const lp2=derive("lp-position",m2,lp.publicKey),u2=derive("user-margin",m2,owner.publicKey);
  await call(lp,"initializeLpPosition",[],{book:b2,lpPosition:lp2,owner:lp.publicKey,systemProgram});
  await call(lp,"depositLp",[bn(500n*SOL),bn(500n*SOL)],{book:b2,lpPosition:lp2,lpVault:l2,owner:lp.publicKey,systemProgram});
  await call(owner,"initializeUserMargin",[],{book:b2,userMargin:u2,owner:owner.publicKey,systemProgram});
  await call(owner,"depositMargin",[bn(10n*SOL)],{book:b2,userMargin:u2,marginVault:v2,owner:owner.publicKey,systemProgram});
  const pc2={config,book:b2,policy:policy2,admin:admin.publicKey,riskAuthority:risk.publicKey,systemProgram};
  const lowLimits={...limits,maxLeverage:10};
  await call(admin,"initializeProfitPolicy",[lowLimits],pc2,[risk]);
  const dualInit={config,book:b2,primary:primary2,secondary,feed:dualFeed,admin:admin.publicKey,riskAuthority:risk.publicKey,systemProgram};
  const proof=Array.from({length:32},()=>1);
  await reject(admin,"initializeDualSource",[poolB,sourceA,secondaryOracle.publicKey,bn(created),100,10,proof],dualInit,/WrongSource/,[risk]);
  await call(admin,"initializeDualSource",[poolB,sourceB,secondaryOracle.publicKey,bn(created),100,10,proof],dualInit,[risk]);
  const {systemProgram:unused,...update2}=pc2;
  await call(admin,"updateProfitPolicy",[lowLimits,limits],update2,[risk]);
  const active2={config,book:b2,lpVault:l2,feed:dualFeed,admin:admin.publicKey};
  await reject(admin,"activateMarket",[],{...active2,feed:legacyFeed},/InvalidFeed/);
  await reject(admin,"activateMarket",[],active2,/Warmup/);
  const publishers={primary:primary2,secondary,feed:dualFeed,primaryPublisher:oracle.publicKey,secondaryPublisher:secondaryOracle.publicKey};
  let seq=0n;const mark2=1000000000n;
  const observation=(pool,sourceProgram,mark)=>({pool,sourceProgram,version:1,network:{mainnet:{}},sourceSlot:bn(1000n+seq),
    timestamp:bn(now),sequence:bn(seq),mark:bn(mark),depth:bn(50n*SOL),volatilityBps:0,sourceValid:true});
  const publishDual=async(secondMark=mark2)=>{
    seq++;now+=5n;clock();
    await call(oracle,"updateDualPrice",[observation(poolA,sourceA,mark2),observation(poolB,sourceB,secondMark)],publishers,[secondaryOracle]);
  };
  seq++;now+=5n;clock();
  await reject(oracle,"updateDualPrice",[observation(poolA,sourceA,mark2),observation(poolB,sourceB,mark2)],
    {...publishers,secondaryPublisher:keeper.publicKey},/ConstraintRaw/,[keeper]);seq--;
  for(let n=0;n<63;n++)await publishDual();
  await call(admin,"activateMarket",[],active2);
  const pos2=derive("position",u2,bn(0).toArrayLike(Buffer,"le",8));
  const trade2={config,book:b2,lpVault:l2,marginVault:v2,feeVault:f2,feed:dualFeed,userMargin:u2,position:pos2,
    owner:owner.publicKey,rentPayer:owner.publicKey,systemProgram};
  const args2=[long,bn(SOL),100,intent(0,seq,mark2),bn(200n*SOL)];
  await reject(owner,"openReservedPosition",args2,{trade:{...trade2,feed:legacyFeed},policy:policy2},/InvalidFeed/);
  const dualOpen=await sdk.openReserved(m2,owner.publicKey,"long",SOL,100,
    {nonce:0n,sequence:seq,expiresAtSlot:18446744073709551615n,limitPrice:mark2,maxOpenFee:SOL},200n*SOL,"dual");
  assertWire(dualOpen,await ix("openReservedPosition",args2,{trade:trade2,policy:policy2}));
  const opened2=tx(owner,dualOpen);assert.ok(opened2 instanceof TransactionMetadata,opened2.meta?.().logs().join("\n"));
  const finish2={book:b2,lpVault:l2,marginVault:v2,feeVault:f2,feed:dualFeed,userMargin:u2,position:pos2,owner:owner.publicKey,actor:keeper.publicKey};
  await publishDual(mark2*102n/100n);
  await reject(keeper,"settlePosition",[bn(0)],{...finish2,feed:legacyFeed},/InvalidFeed/);
  await reject(keeper,"settlePosition",[bn(0)],finish2,/Halted/);
  assert.equal(decode("tradePosition",pos2).reserve.toString(),String(200n*SOL));
  for(let n=0;n<63;n++)await publishDual();
  const closeIx=await sdk.close(m2,owner.publicKey,0n,{sequence:seq,expiresAtSlot:18446744073709551615n,minPayout:0n},"dual");
  const closed2=tx(owner,closeIx);assert.ok(closed2 instanceof TransactionMetadata,closed2.meta?.().logs().join("\n"));
  assert.equal(decode("marketBook",b2).reserved.toString(),"0");
});
