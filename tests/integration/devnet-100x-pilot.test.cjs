// Test the exact NON-FIXTURE production/pilot ELF, same live ABI.
const assert=require("node:assert/strict");
const {test}=require("node:test");
const {Program,BN}=require("@coral-xyz/anchor");
const {Keypair,PublicKey,SystemProgram,Transaction}=require("@solana/web3.js");
const {TransactionMetadata,FailedTransactionMetadata}=require("litesvm");
const {createSvm}=require("../support/litesvm.cjs");
const {readFileSync}=require("node:fs");
const SOL=1000000000n,bn=n=>new BN(String(n));
test("single-source TROLL 100x opt-in is confined to the explicit nonproduction build",async()=>{
  assert.ok(process.env.DARDO_PILOT_IDL&&process.env.DARDO_PILOT_ELF);
  assert.ok(["0","1"].includes(process.env.DARDO_PILOT_EXPECT));
  const pilot=process.env.DARDO_PILOT_EXPECT==="1";
  const program=new Program(JSON.parse(readFileSync(process.env.DARDO_PILOT_IDL,"utf8")),{});
  const svm=createSvm();svm.warpToSlot(1n);
  svm.addProgramFromFile(program.programId,process.env.DARDO_PILOT_ELF);
  const admin=Keypair.generate(),risk=Keypair.generate(),lp=Keypair.generate(),owner=Keypair.generate(),oracle=Keypair.generate();
  for(const x of [admin,risk,lp,owner,oracle])assert.ok(svm.airdrop(x.publicKey,100n*SOL) instanceof TransactionMetadata);
  const [config,bump]=PublicKey.findProgramAddressSync([Buffer.from("config")],program.programId);
  const data=await program.coder.accounts.encode("globalConfig",{admin:admin.publicKey,riskAuthority:risk.publicKey,maxLeverage:100,bump});
  svm.setAccount(config,{lamports:Number(svm.minimumBalanceForRentExemption(BigInt(data.length))),data,owner:program.programId,executable:false,rentEpoch:0});
  const {marketIdentity,DEFAULT_MINT,PUMPSWAP_PROGRAM}=await import("../../packages/sdk/market.ts");
  const {marketAccounts,marginAddress,lpAddress,traderAccounts,profitPolicyAddress,dardoInstructions}=await import("../../packages/sdk/instructions.ts");
  const sdk=dardoInstructions(program.provider),systemProgram=SystemProgram.programId;
  const decode=(name,key)=>program.coder.accounts.decode(name,Buffer.from(svm.getAccount(key).data));
  const ix=(name,args,accounts)=>program.methods[name](...args).accountsStrict(accounts).instruction();
  const tx=(payer,instruction,extras=[])=>{svm.expireBlockhash();const t=new Transaction({feePayer:payer.publicKey,recentBlockhash:svm.latestBlockhash()}).add(instruction);t.sign(payer,...extras);return svm.sendTransaction(t);};
  const call=async(payer,name,args,accounts,extras=[])=>{const r=tx(payer,await ix(name,args,accounts),extras);assert.ok(r instanceof TransactionMetadata,r.meta?.().logs().join("\n"));return r;};
  const reject=async(payer,name,args,accounts,pattern,extras=[])=>{const r=tx(payer,await ix(name,args,accounts),extras);assert.ok(r instanceof FailedTransactionMetadata);assert.match(r.meta().logs().join("\n"),pattern);};
  let now=2000000000n;const created=now-3000000n;
  function clock(){const c=svm.getClock();c.unixTimestamp=now;svm.setClock(c);}
  clock();
  async function setup(mint){
    const {market,pool,source}=marketIdentity(mint);
    const a=marketAccounts(market,"live"),{book,feed,lpVault,marginVault}=a;
    const userMargin=marginAddress(market,owner.publicKey),lpPosition=lpAddress(market,lp.publicKey);
    const policy=profitPolicyAddress(market);
    await call(lp,"proposeMarket",[mint,1],{config,market,proposer:lp.publicKey,systemProgram});
    await call(admin,"initializeLiveMarket",[10,pool,PUMPSWAP_PROGRAM,oracle.publicKey,bn(created),{mainnet:{}}],
      {config,market,...a,source,admin:admin.publicKey,riskAuthority:risk.publicKey,systemProgram},[risk]);
    await call(lp,"initializeLpPosition",[],{book,lpPosition,owner:lp.publicKey,systemProgram});
    await call(lp,"depositLp",[bn(10n*SOL),bn(1)],{book,lpPosition,lpVault,owner:lp.publicKey,systemProgram});
    await call(owner,"initializeUserMargin",[],{book,userMargin,owner:owner.publicKey,systemProgram});
    await call(owner,"depositMargin",[bn(2n*SOL)],{book,userMargin,marginVault,owner:owner.publicKey,systemProgram});
    return {market,pool,source,...a,userMargin,policy,policyAccounts:{config,book,policy,admin:admin.publicKey,riskAuthority:risk.publicKey,systemProgram}};
  }
  const limits={maxPositionReserve:bn(2n*SOL),maxTotalReserved:bn(3n*SOL),maxPositionNotional:bn(100n*SOL),
    maxGrossOi:bn(100n*SOL),maxSkew:bn(100n*SOL),minDepth:bn(10n*SOL),minAge:bn(2592000),
    maxVolatilityBps:25,maxLeverage:100,utilizationBps:4000};
  const other=await setup(Keypair.generate().publicKey);
  await reject(admin,"initializeProfitPolicy",[limits],other.policyAccounts,/RiskLimit/,[risk]);
  const t=await setup(new PublicKey(DEFAULT_MINT));
  await reject(admin,"initializeProfitPolicy",[{...limits,maxGrossOi:bn(101n*SOL)}],t.policyAccounts,/RiskLimit/,[risk]);
  if(!pilot){
    await reject(admin,"initializeProfitPolicy",[limits],t.policyAccounts,/RiskLimit/,[risk]);
    assert.equal(decode("marketBook",t.book).maxLeverage,10);return;
  }
  await call(admin,"initializeProfitPolicy",[limits],t.policyAccounts,[risk]);
  assert.equal(decode("marketBook",t.book).maxLeverage,100);
  assert.equal(decode("marketBook",t.book).terms.cap,0);
  const act={config,book:t.book,lpVault:t.lpVault,feed:t.feed,admin:admin.publicKey};
  await reject(admin,"activateMarket",[],act,/Warmup/);
  let seq=0n;const mark=1000000000n;
  async function publish(price=mark,depth=65n*SOL){
    now+=5n;clock();seq++;
    await call(oracle,"updatePrice",[{pool:t.pool,sourceProgram:PUMPSWAP_PROGRAM,version:1,network:{mainnet:{}},
      sourceSlot:bn(1000n+seq),timestamp:bn(now),sequence:bn(seq),mark:bn(price),depth:bn(depth),volatilityBps:0,sourceValid:true}],
      {feed:t.feed,source:t.source,publisher:oracle.publicKey});
  }
  for(let i=0;i<63;i++)await publish();
  await call(admin,"activateMarket",[],act);
  const position=n=>traderAccounts(t.market,owner.publicKey,BigInt(n)).position;
  const trade=n=>({config,book:t.book,lpVault:t.lpVault,marginVault:t.marginVault,feeVault:t.feeVault,feed:t.feed,userMargin:t.userMargin,position:position(n),owner:owner.publicKey,rentPayer:owner.publicKey,systemProgram});
  const openArgs=(nonce,margin,reserve,price=mark)=>[{long:{}},bn(margin),100,
    {nonce:bn(nonce),sequence:bn(seq),expiresAtSlot:bn("18446744073709551615"),limitPrice:bn(price),maxOpenFee:bn(SOL)},bn(reserve)];
  const open=(n,m,r,p)=>call(owner,"openReservedPosition",openArgs(n,m,r,p),{trade:trade(n),policy:t.policy});
  const bad=(n,m,r,p)=>reject(owner,"openReservedPosition",openArgs(n,m,r,p),{trade:trade(n),policy:t.policy},/RiskLimit/);
  await bad(0,2n*SOL,SOL,mark);
  const margin=SOL/10n;
  const wire=await sdk.openReserved(t.market,owner.publicKey,"long",margin,100,
    {nonce:0n,sequence:seq,expiresAtSlot:18446744073709551615n,limitPrice:mark,maxOpenFee:SOL},SOL,"live");
  const opened=tx(owner,wire);assert.ok(opened instanceof TransactionMetadata,opened.meta?.().logs().join("\n"));
  assert.equal(decode("tradePosition",position(0)).notional.toString(),String(10n*SOL));
  assert.equal(decode("tradePosition",position(0)).reserve.toString(),String(SOL));
  await publish(mark,5n*SOL);await bad(1,margin,SOL,mark);
  await publish(mark*1002n/1000n);
  await bad(1,margin,SOL,mark*1002n/1000n);
  // A transient price disagreement must not block an otherwise valid close.
  const walletClose=process.env.DARDO_PILOT_WALLET_CLOSE==="1";
  const balance=k=>BigInt(svm.getAccount(k).lamports);
  const before={wallet:balance(owner.publicKey),lp:balance(t.lpVault),margin:balance(t.marginVault),
    fee:balance(t.feeVault),rent:balance(position(0)),free:decode("userMargin",t.userMargin).free.toString()};
  const closed=tx(owner,await (walletClose?sdk.closeToWallet:sdk.close)(t.market,owner.publicKey,0n,{sequence:seq,expiresAtSlot:18446744073709551615n,minPayout:0n},"live"));
  assert.ok(closed instanceof TransactionMetadata,closed.meta?.().logs().join("\n"));
  if(walletClose){
    const pnl=before.lp-balance(t.lpVault),fee=balance(t.feeVault)-before.fee,payout=margin+pnl-fee;
    assert.ok(payout>=0n);
    assert.equal(balance(owner.publicKey)-before.wallet,payout+before.rent-5000n);
    assert.equal(balance(t.marginVault)-before.margin,pnl-fee-payout);
    assert.equal(decode("userMargin",t.userMargin).free.toString(),before.free);
  }
  assert.equal(decode("marketBook",t.book).reserved.toString(),"0");
  assert.equal(svm.getAccount(position(0)),null);
  // User cannot replace the canonical live feed with an arbitrary one.
  await reject(owner,"openReservedPosition",openArgs(1,margin,SOL,mark*1002n/1000n),
    {trade:{...trade(1),feed:other.feed},policy:t.policy},/InvalidFeed/);
});
