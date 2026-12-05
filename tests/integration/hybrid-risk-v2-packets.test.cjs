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
test("H6.6 V2 canonical snapshot, signed gateway packets and keeper simulation",async()=>{
 assert.ok(process.env.DARDO_HYBRID_IDL&&process.env.DARDO_HYBRID_ELF);
 const program=new Program(JSON.parse(readFileSync(process.env.DARDO_HYBRID_IDL,"utf8")),{});
 let svm=createSvm();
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
  await call(admin,"activateHybridRiskV2",[],first,[risk]);
  const reader=await import("../../services/hybrid/snapshot.mjs"),gw=await import("../../services/hybrid/review-gateway.mjs"),sdk=await import("../../packages/sdk/hybrid.ts"),v2=await import("../../packages/sdk/hybrid-risk-v2.ts"),{createHybridV2Keeper}=await import("../../services/hybrid/keeper.mjs");
  const coder=reader.candidateV2Coder(readFileSync(process.env.DARDO_HYBRID_IDL));
  const registry={mint,mode:"live",pilot:true,primary:{pool,program:AMM,publisher:oracle.publicKey,createdAt:created}};
  const rents=new Map(reader.hybridRentSizes.map(size=>[size,svm.minimumBalanceForRentExemption(BigInt(size))]));
  const {SYSVAR_CLOCK_PUBKEY}=require("@solana/web3.js");
  // Simulated loader envelope and RPC, actual SVM account bytes and signed simulation.
  const elf=readFileSync(process.env.DARDO_HYBRID_ELF),loader=new PublicKey("BPFLoaderUpgradeab1e11111111111111111111111");
  const pd=PublicKey.findProgramAddressSync([program.programId.toBytes()],loader)[0];
  const programBytes=Buffer.alloc(36),deploymentBytes=Buffer.alloc(45+elf.length);
  programBytes.writeUInt32LE(2);pd.toBuffer().copy(programBytes,4);
  deploymentBytes.writeUInt32LE(3);deploymentBytes.writeBigUInt64LE(1n,4);deploymentBytes[12]=1;admin.publicKey.toBuffer().copy(deploymentBytes,13);elf.copy(deploymentBytes,45);
  const pin={slot:1,authority:admin.publicKey.toBase58(),elfLength:elf.length,capacity:elf.length,elfSha:v2.RISK_V2_ELF_SHA};
  let transform=(key,info)=>info,simCount=0;
  const ctx=()=>({slot:Number(svm.getClock().slot)});
  const connection={
   getGenesisHash:async()=>"EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG",
   getMultipleAccountsInfoAndContext:async(keys,opts)=>{
    if(keys.length===2&&keys[0].equals(program.programId)){
     assert.ok(keys[1].equals(pd));assert.equal(opts.commitment,"finalized");
     return {context:ctx(),value:[{owner:loader,executable:true,data:programBytes},{owner:loader,executable:false,data:deploymentBytes}]};
    }
    const c=svm.getClock(),clockData=Buffer.alloc(40);clockData.writeBigUInt64LE(c.slot,0);clockData.writeBigInt64LE(c.unixTimestamp,32);
    return {context:ctx(),value:keys.map(key=>{
     const info=key.equals(SYSVAR_CLOCK_PUBKEY)?{data:clockData,lamports:1,owner:new PublicKey("Sysvar1111111111111111111111111111111111111111"),executable:false}:svm.getAccount(key);
     return transform(key,info?{...info,data:Buffer.from(info.data),lamports:Number(info.lamports)}:null);
    })};
   },
   getLatestBlockhashAndContext:async()=>({context:ctx(),value:{blockhash:svm.latestBlockhash(),lastValidBlockHeight:2000}}),
   getFeeForMessage:async()=>({context:ctx(),value:5000}),
   getBlockHeight:async()=>1,
   simulateTransaction:async(tx,options)=>{
    assert.equal(options.sigVerify,true);assert.equal(options.replaceRecentBlockhash,false);simCount++;
    const result=svm.simulateTransaction(Transaction.from(Buffer.from(tx.serialize())));
    assert.ok(!(result instanceof FailedTransactionMetadata),result instanceof FailedTransactionMetadata?result.meta().logs().join("\n"):"");
    return {context:ctx(),value:{err:null,unitsConsumed:Number(result.meta().computeUnitsConsumed())}};
   }
  };
  const positions=[],orders=[];
  const get=({owner:who=owner.publicKey,minContextSlot,mint:requested=mint}={})=>{
   assert.ok(requested.equals(mint));
   return reader.readHybridSnapshot({connection,coder,rents,registry,owner:who,positions,orders,minContextSlot});
  };
  const fresh=await get();assert.equal(fresh.riskV2.version,2);assert.equal(fresh.riskV2.entryAllowed,true);assert.equal(fresh.sourceCap,100);
  await assert.rejects(gw.verifyHybridDeployment(connection,pin),/Unapproved deployment pin/);
  assert.throws(()=>gw.createHybridV2ReviewGateway({connection,readSnapshot:get,deploymentPin:pin,submitReviewed:()=>{throw Error("never");}}),/submission disabled/);
  const gateway=gw.createHybridV2ReviewGateway({connection,readSnapshot:get,deploymentPin:pin});
  assert.equal(gateway.submit,undefined);assert.equal(gateway.prepareExecution,undefined);
  const body={owner:owner.publicKey.toBase58(),mint:mint.toBase58(),side:"long",margin:String(S/100n),leverage:100,limitPrice:String(P),allowPair:false,allowVault:true,vaultProfitBps:"100",minProfitCap:"1",minMatchedNotional:"0",maxTotalOpenFee:String(S)};
  const sign=(review,who=owner)=>{const tx=Transaction.from(Buffer.from(review.unsignedWire,"base64"));tx.sign(who);assert.equal(tx.signatures.length,1);return tx;};
  const payload=(review,tx=sign(review))=>({id:review.id,digest:review.digest,signedWire:tx.serialize().toString("base64")});
  const before=()=>[master,bucket,marginVault,treasury,trader,...positions,...orders].map(key=>{const a=svm.getAccount(key);return a?[a.lamports,Buffer.from(a.data).toString("hex")]:null;});
  deploymentBytes[45]^=1;
  await assert.rejects(gateway.prepare(body),/Deployment ELF mismatch/);deploymentBytes[45]^=1;
  const changed=await gateway.prepare(body);
  transform=(key,info)=>{if(key.equals(policy))info.data[110]^=1;return info;};
  await assert.rejects(gateway.validate(payload(changed)),/Route changed/);transform=(key,info)=>info;
  const bad=await gateway.prepare(body),badTx=sign(bad);badTx.recentBlockhash=Keypair.generate().publicKey.toBase58();badTx.sign(owner);
  await assert.rejects(gateway.validate(payload(bad,badTx)),/Reviewed message changed/);
  const review=await gateway.prepare(body),signed=sign(review);
  assert.equal(review.review.policyVersion,2);assert.equal(review.review.elfSha,v2.RISK_V2_ELF_SHA);assert.equal(review.review.riskPolicy.evidenceHash,"2a".repeat(32));assert.equal(review.review.legs[0].notional,String(S));
  const prior=before(),verified=await gateway.validate(payload(review,signed));assert.equal(verified.validated,true);assert.equal(verified.executionAuthorized,false);assert.ok(verified.unitsConsumed>0);assert.deepEqual(before(),prior);
  await assert.rejects(gateway.validate(payload(review,signed)),/Review missing or expired/);
  const sent=svm.sendTransaction(signed);assert.ok(sent instanceof TransactionMetadata,sent instanceof FailedTransactionMetadata?sent.meta().logs().join("\n"):"");positions.push(sdk.hybridPositionAddress(owner.publicKey,0n));
  assert.equal(value("hybridMarketBucket",bucket,"longOi"),S);
  await publish(P-P*47n/10000n);
  const moving=await get();assert.equal(moving.oracle.status,"Active");assert.equal(moving.sourceCap,10);assert.ok(moving.oracle.volatility>25n);
  await assert.rejects(gateway.prepare(body),/leverage tier/);
  const secondBody={...body,margin:String(S/20n),leverage:10};
  const secondReview=await gateway.prepare(secondBody),secondSigned=sign(secondReview);
  assert.equal(secondReview.review.legs[0].notional,String(S/2n));
  assert.equal((await gateway.validate(payload(secondReview,secondSigned))).validated,true);
  const sent2=svm.sendTransaction(secondSigned);assert.ok(sent2 instanceof TransactionMetadata,sent2 instanceof FailedTransactionMetadata?sent2.meta().logs().join("\n"):"");positions.push(sdk.hybridPositionAddress(owner.publicKey,1n));
  assert.equal(value("hybridMarketBucket",bucket,"longOi"),3n*S/2n);
  const makerBody={action:"place-order",owner:lp.publicKey.toBase58(),mint:mint.toBase58(),side:"short",makerMargin:String(S/20n),makerLeverage:5,takerMargin:String(S/20n),takerLeverage:5,makerCap:String(S/100n),takerCap:String(S/100n),limitPrice:String(P),validForSlots:100,maxOpenFee:String(S),acceptCoClose:true};
  const makerReview=await gateway.prepare(makerBody),makerSigned=sign(makerReview,lp);
  assert.equal((await gateway.validate(payload(makerReview,makerSigned))).validated,true);
  const sent3=svm.sendTransaction(makerSigned);assert.ok(sent3 instanceof TransactionMetadata,sent3 instanceof FailedTransactionMetadata?sent3.meta().logs().join("\n"):"");orders.push(sdk.hybridOrderAddress(lp.publicKey,0n));
  svm.warpToSlot(1001n);clock();await publish(P-P*90n/10000n);
  const expired=await get();assert.equal(expired.riskV2.entryAllowed,false);assert.ok(["Active","Reduce only"].includes(expired.oracle.status));
  await assert.rejects(gateway.prepare(secondBody),/expired V2 policy/);
  const inv=await gateway.inventory({owner:body.owner,mint:body.mint});assert.equal(inv.market.riskCap,0);assert.equal(inv.rows.length,2);
  assert.throws(()=>createHybridV2Keeper({onSimulated:()=>{}}),/submission disabled/);
  const keeper=createHybridV2Keeper({connection,deploymentPin:pin,actor:other.publicKey,signWire:async wire=>{const tx=Transaction.from(Buffer.from(wire));tx.sign(other);return Uint8Array.from(tx.serialize());},readSnapshot:get});
  const settledBefore=before(),report=await keeper.tick(mint);
  assert.equal(report.executionAuthorized,false);assert.ok(report.simulated.some(x=>x.kind==="expire"));assert.ok(report.simulated.some(x=>x.kind==="position"&&x.address===positions[0].toBase58()));
  assert.deepEqual(before(),settledBefore);
  const closeReview=await gateway.prepare({action:"close-position",owner:body.owner,mint:body.mint,address:positions[1].toBase58(),minPayout:"0"}),closeSigned=sign(closeReview);
  assert.equal((await gateway.validate(payload(closeReview,closeSigned))).validated,true);
  const closed=svm.sendTransaction(closeSigned);assert.ok(closed instanceof TransactionMetadata,closed instanceof FailedTransactionMetadata?closed.meta().logs().join("\n"):"");
  assert.equal(svm.getAccount(positions[1]),null);assert.ok(simCount>=6);check();
  console.log("DARDO_RISK_V2_PACKET_AND_KEEPER_LOCAL_PASS",JSON.stringify({simCount,keeper:report.simulated.map(x=>({kind:x.kind,unitsConsumed:x.unitsConsumed})),ownerSignatures:1,executionAuthorized:false}));
 }
 await setup("pilot");
});
