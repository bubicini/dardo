// Focused candidate exact payout test. Never use the deployed ELF.
// Never use the already-deployed artifact for this new instruction test.
const assert=require("node:assert/strict");
const {test}=require("node:test");
const {Program,BN}=require("@coral-xyz/anchor");
const {Keypair,PublicKey,SystemProgram,Transaction}=require("@solana/web3.js");
const {TransactionMetadata,FailedTransactionMetadata}=require("litesvm");
const {createSvm}=require("../support/litesvm.cjs");
const {readFileSync}=require("node:fs");
const SOL=1000000000n,bn=n=>new BN(n.toString());
test("owner close sends exact realized payout to wallet and preserves other positions and free margin", {skip:!process.env.DARDO_PROFIT_IDL||!process.env.DARDO_PROFIT_FIXTURE_ELF}, async()=>{
  assert.ok(process.env.DARDO_PROFIT_IDL&&process.env.DARDO_PROFIT_FIXTURE_ELF);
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
  const closeArgs=(sequence,minPayout)=>({sequence:bn(sequence),expiresAtSlot:deadline,minPayout:bn(minPayout)});
  const lamports=key=>BigInt(svm.getAccount(key).lamports);
  const value=(data,field)=>BigInt(data[field].toString());
  const open=(nonce,side,sequence,mark)=>call(owner,"openReservedPosition",
    [side,bn(SOL),10,intent(nonce,sequence,mark),bn(2n*SOL)],openAccounts(nonce));
  await open(0,long,1,entry);
  await open(1,short,1,entry);
  await publish(2,entry*105n/100n);
  const good=await sdk.closeToWallet(market,owner.publicKey,0n,
    {sequence:2n,expiresAtSlot:18446744073709551615n,minPayout:SOL},"fixture");
  assertWire(good,await ix("closePositionToWallet",[bn(0),closeArgs(2,SOL)],finish(0,owner)));
  const freeBefore=value(decode("userMargin",userMargin),"free");
  const reserveBefore=value(readBook(),"reserved");
  await reject(keeper,"closePositionToWallet",[bn(0),closeArgs(2,0)],finish(0,keeper),/WrongAuthority/);
  await reject(owner,"closePositionToWallet",[bn(0),closeArgs(2,2n*SOL)],finish(0,owner),/QuoteLimit/);
  assert.equal(value(decode("userMargin",userMargin),"free"),freeBefore);
  assert.equal(value(readBook(),"reserved"),reserveBefore);
  assert.ok(svm.getAccount(position(0)));
  assert.ok(svm.getAccount(position(1)));
  async function settleWallet(nonce,pnl,payout,fee,sequence){
    const oldBook=readBook(),oldMargin=decode("userMargin",userMargin);
    const before={wallet:lamports(owner.publicKey),lp:lamports(lpVault),margin:lamports(marginVault),fees:lamports(feeVault),rent:lamports(position(nonce))};
    const wire=await sdk.closeToWallet(market,owner.publicKey,BigInt(nonce),
      {sequence:BigInt(sequence),expiresAtSlot:18446744073709551615n,minPayout:payout},"fixture");
    const result=tx(owner,wire);
    assert.ok(result instanceof TransactionMetadata,result.meta?.().logs().join("\n"));
    assert.equal(lamports(owner.publicKey)-before.wallet,payout+before.rent-5000n);
    assert.equal(lamports(lpVault)-before.lp,-pnl);
    assert.equal(lamports(marginVault)-before.margin,pnl-fee-payout);
    assert.equal(lamports(feeVault)-before.fees,fee);
    assert.equal(value(readBook(),"totalFree"),value(oldBook,"totalFree"));
    assert.equal(value(decode("userMargin",userMargin),"free"),value(oldMargin,"free"));
    assert.equal(value(decode("userMargin",userMargin),"locked"),value(oldMargin,"locked")-SOL);
    assert.equal(value(readBook(),"reserved"),value(oldBook,"reserved")-2n*SOL);
    assert.equal(svm.getAccount(position(nonce)),null);
  }
  await settleWallet(0,500000000n,1494000000n,6000000n,2);
  assert.ok(svm.getAccount(position(1)));
  await settleWallet(1,-500000000n,494000000n,6000000n,2);
  assert.equal(value(readBook(),"reserved"),0n);
  await open(2,short,2,entry*105n/100n);
  await publish(3,entry*120n/100n);
  await settleWallet(2,-SOL,0n,0n,3);
  assert.equal(value(readBook(),"reserved"),0n);
  assert.equal(value(readBook(),"totalLocked"),0n);
  assert.equal(value(decode("userMargin",userMargin),"nextNonce"),3n);
  const rent=svm.minimumBalanceForRentExemption(40n);
  assert.equal(lamports(lpVault)-rent,value(readBook(),"lpCapital"));
  assert.equal(lamports(marginVault)-rent,value(readBook(),"totalFree"));
  assert.equal(lamports(feeVault)-rent,value(readBook(),"protocolFees"));
});
