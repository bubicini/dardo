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
test("H4.4b owner lifecycle and durable keeper execution against three source modes",async()=>{
 assert.ok(process.env.DARDO_HYBRID_IDL&&process.env.DARDO_HYBRID_ELF);
 const gatewayModule=await import("../../services/hybrid/review-gateway.mjs");
 const reader=await import("../../services/hybrid/snapshot.mjs"),admission=await import("../../services/hybrid/admission.mjs"),sdk=await import("../../packages/sdk/hybrid.ts");
 const idl=readFileSync(process.env.DARDO_HYBRID_IDL),coder=reader.candidateCoder(idl);
 assert.throws(()=>reader.candidateCoder(Buffer.concat([idl,Buffer.from(" ")])),/Unreviewed hybrid IDL/);
 const program=new Program(JSON.parse(idl.toString()),{}),svm=createSvm();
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
  assert.ok(Array.isArray(extra),name+": additional signers must be an array");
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

  const registry={mint,mode:mode==="dual"?"dual":"live",pilot:mode==="pilot",
   primary:{pool,program:AMM,publisher:oracle.publicKey,createdAt:created},
   ...(mode==="dual"?{secondary:{pool:poolB,program:CLMM,publisher:second.publicKey,createdAt:created,evidenceHash:"01".repeat(32)}}:{})};
  const {SYSVAR_CLOCK_PUBKEY}=require("@solana/web3.js");
  const rents=new Map(reader.hybridRentSizes.map(size=>[size,svm.minimumBalanceForRentExemption(BigInt(size))]));
  let transform=(key,info)=>info,batches=0;
  // Local transport uses exact program-owned account bytes from LiteSVM;
  // Clock is encoded from the same SVM clock, never an external timestamp.
  const connection={getGenesisHash:async()=>"EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG",
   getMultipleAccountsInfoAndContext:async keys=>{
    batches++;
    const c=svm.getClock();
    const clockData=Buffer.alloc(40);clockData.writeBigUInt64LE(c.slot,0);clockData.writeBigInt64LE(c.unixTimestamp,32);
    return {context:{slot:Number(c.slot)},value:keys.map(key=>{
     const info=key.equals(SYSVAR_CLOCK_PUBKEY)?{data:clockData,lamports:1,owner:new PublicKey("Sysvar1111111111111111111111111111111111111"),executable:false,rentEpoch:0}:svm.getAccount(key);
     return transform(key,info?{...info,data:Buffer.from(info.data),lamports:Number(info.lamports)}:null);
    })};
   }};
  const get=(extra={})=>reader.readHybridSnapshot({connection,coder,rents,registry,owner:owner.publicKey,...extra});
  const send=async(who,ixs)=>{
   svm.expireBlockhash();const tx=new Transaction({feePayer:who.publicKey,recentBlockhash:svm.latestBlockhash()}).add(...ixs);
   tx.sign(who);assert.ok(tx.serialize().length<=1232);const r=svm.sendTransaction(tx);
   assert.ok(r instanceof TransactionMetadata,r.meta?.().logs().join("\n"));
  };
  const before=batches,s=await get();assert.equal(batches,before+1);
  assert.equal(s.oracle.status,"Active");assert.equal(s.sourceCap,cap);assert.equal(s.traderNonce,nonce);assert.equal(s.executionAuthorized,false);
  await assert.rejects(get({registry:{...registry,primary:{...registry.primary,pool:Keypair.generate().publicKey}}}),/Source pin mismatch/);
  await assert.rejects(get({minContextSlot:Number(s.slot)+1}),/Inconsistent RPC context/);
  transform=(key,info)=>key.equals(master)?{...info,lamports:Number(rents.get(66))}:info;
  await assert.rejects(get(),/Unbacked account/);transform=(key,info)=>info;
  const order=sdk.hybridOrderAddress(lp.publicKey,makerNonce);
  const terms={nonce:makerNonce,makerSide:"short",makerMargin:S/10n,makerLeverage:cap,takerMargin:S/10n,takerLeverage:cap,
   makerCap:1000n,takerCap:1000n,limitPrice:P,expiresAtSlot:s.slot+100n,atomicCloseConsent:true};
  await send(lp,[sdk.placeHybridOrder(market,registry.mode,lp.publicKey,terms)]);
  const withOrder=await get({orders:[order]});
  assert.equal(withOrder.orders.length,1);assert.equal(withOrder.orders[0].escrow,S/10n+withOrder.orders[0].fee);
  const request={side:"long",margin:S/5n,leverage:cap,intent:{nonce,sequence:withOrder.oracle.sequence,expiresAtSlot:withOrder.slot+64n,limitPrice:P,maxOpenFee:S},
   allowPair:true,allowVault:true,minProfitCap:2000n,minMatchedNotional:S*BigInt(cap)/10n,maxTotalOpenFee:S,vaultProfitCap:()=>1000n};
  const review=r=>admission.reviewHybridOpening(withOrder,r,{networkFeeBudget:1000000n});
  if(mode==="single")assert.throws(()=>review({...request,leverage:100}),/RiskLimit: leverage tier/);
  assert.throws(()=>review({...request,intent:{...request.intent,nonce:nonce+1n}}),/Stale intent/);
  assert.throws(()=>review({...request,vaultProfitCap:()=>3n*S}),/RiskLimit: position/);
  assert.throws(()=>admission.reviewHybridOpening({...withOrder,walletSol:1n},request,{networkFeeBudget:1000000n}),/Insufficient wallet/);
  assert.throws(()=>admission.reviewHybridOpening({...withOrder,capital:withOrder.floor+999n},request,{networkFeeBudget:1000000n}),/RiskLimit: shared reserve/);
  assert.throws(()=>admission.reviewHybridOpening({...withOrder,longOi:withOrder.limits.maxGrossOi},request,{networkFeeBudget:1000000n}),/RiskLimit: exposure/);
  const plan=review(request);
  assert.equal(plan.executionAuthorized,false);assert.equal(plan.fills.length,2);assert.equal(plan.projected.reserved,1000n);
  assert.equal(plan.projected.long,request.margin*BigInt(cap));assert.equal(plan.projected.short,S*BigInt(cap)/10n);
  assert.equal(plan.rent,rents.get(245)+rents.get(170));
  // Simulated loader accounts contain the exact accepted non-fixture ELF.
  // No actual Devnet deployment exists and no RPC is used.
  const elf=readFileSync(process.env.DARDO_HYBRID_ELF),loader=new PublicKey("BPFLoaderUpgradeab1e11111111111111111111111");
  const pd=PublicKey.findProgramAddressSync([program.programId.toBytes()],loader)[0];
  const programBytes=Buffer.alloc(36),deploymentBytes=Buffer.alloc(45+elf.length);
  programBytes.writeUInt32LE(2);pd.toBuffer().copy(programBytes,4);
  deploymentBytes.writeUInt32LE(3);deploymentBytes.writeBigUInt64LE(1n,4);deploymentBytes[12]=1;admin.publicKey.toBuffer().copy(deploymentBytes,13);elf.copy(deploymentBytes,45);
  const pin={slot:1,authority:admin.publicKey.toBase58(),elfLength:elf.length,capacity:elf.length,elfSha:gatewayModule.HYBRID_ELF_SHA};
  const batch=connection.getMultipleAccountsInfoAndContext;
  connection.getMultipleAccountsInfoAndContext=async(keys,opts)=>{
   if(keys.length===2&&keys[0].equals(program.programId)){
    assert.ok(keys[1].equals(pd));assert.equal(opts.commitment,"finalized");
    return {context:{slot:Number(svm.getClock().slot)},value:[{owner:loader,executable:true,data:programBytes},{owner:loader,executable:false,data:deploymentBytes}]};
   }
   return batch(keys,opts);
  };
  let feeValue=5000,simReject=false,simCount=0,nowMs=1000,omitOrder=false;
  connection.getLatestBlockhashAndContext=async()=>({context:{slot:Number(svm.getClock().slot)},value:{blockhash:svm.latestBlockhash(),lastValidBlockHeight:1000}});
  connection.getFeeForMessage=async()=>({context:{slot:Number(svm.getClock().slot)},value:feeValue});
  connection.getBlockHeight=async()=>1;
  connection.simulateTransaction=async(tx,options)=>{
   assert.equal(options.sigVerify,true);assert.equal(options.replaceRecentBlockhash,false);simCount++;
   const result=svm.simulateTransaction(Transaction.from(Buffer.from(tx.serialize())));
   const failure=result instanceof FailedTransactionMetadata;
   assert.equal(failure,false,failure?result.meta().logs().join("\n"):"");
   return {context:{slot:Number(svm.getClock().slot)},value:{err:simReject?{custom:"test"}:null,unitsConsumed:Number(result.meta().computeUnitsConsumed())}};
  };
  const gateway=gatewayModule.createHybridReviewGateway({connection,deploymentPin:pin,now:()=>nowMs,
   readSnapshot:({owner:who,mint:requested,minContextSlot})=>{
    assert.ok(requested.equals(mint));return get({owner:who,orders:omitOrder?[]:[order],minContextSlot});
   }});
  const body={owner:owner.publicKey.toBase58(),mint:mint.toBase58(),side:"long",margin:String(S/5n),leverage:cap,limitPrice:String(P),
   allowPair:true,allowVault:true,vaultProfitBps:"1",minProfitCap:"2000",minMatchedNotional:String(S*BigInt(cap)/10n),maxTotalOpenFee:String(S)};
  // The gateway uses one basis point of residual nominal, unlike the
  // fixed 1000-lamport H4.1 reference plan. Compute the expected executed
  // reserve independently from the request, not from the returned review.
  const executedVaultCap=(S/10n)*BigInt(cap)/10000n;
  const pairOnly={...body,margin:String(S/10n),allowVault:false,minProfitCap:"1000"};
  const sign=r=>{const tx=Transaction.from(Buffer.from(r.unsignedWire,"base64"));tx.sign(owner);return tx;};
  const payload=(r,tx=sign(r))=>({id:r.id,digest:r.digest,signedWire:tx.serialize().toString("base64")});
  await assert.rejects(gatewayModule.verifyHybridDeployment(connection,{...pin,slot:2}),/Deployment context|Deployment revision/);
  deploymentBytes[45]^=1;
  await assert.rejects(gateway.prepare(pairOnly),/Deployment ELF mismatch/);
  deploymentBytes[45]^=1;
  await assert.rejects(gateway.prepare({...pairOnly,unreviewed:true}),/Invalid request fields/);
  const r=await gateway.prepare(pairOnly);
  assert.equal(r.executionAuthorized,false);assert.equal(r.review.legs.length,1);
  assert.equal(r.review.legs[0].coClose,true);assert.equal(r.review.legs[0].profitCap,"1000");
  assert.equal(r.review.legs[0].maker,lp.publicKey.toBase58());assert.equal(r.networkFee,"5000");
  const signed=sign(r);
  const validated=await gateway.validate(payload(r,signed));
  assert.equal(validated.validated,true);assert.equal(validated.executionAuthorized,false);assert.equal(simCount,1);
  assert.ok(svm.getAccount(order));assert.equal(value("hybridMasterVault",master,"reserved"),0n);
  await assert.rejects(gateway.validate(payload(r,signed)),/Review missing or expired/);
  const r2=await gateway.prepare(pairOnly),changed=sign(r2);
  changed.recentBlockhash=Keypair.generate().publicKey.toBase58();changed.sign(owner);
  await assert.rejects(gateway.validate(payload(r2,changed)),/Reviewed message changed/);
  const r3=await gateway.prepare(pairOnly),wrong=payload(r3),raw=Buffer.from(wrong.signedWire,"base64");raw[1]^=1;
  await assert.rejects(gateway.validate({...wrong,signedWire:raw.toString("base64")}),/Invalid wallet signature/);
  const r4=await gateway.prepare(pairOnly);feeValue=5001;
  await assert.rejects(gateway.validate(payload(r4)),/Network fee changed/);feeValue=5000;
  const r5=await gateway.prepare(pairOnly);nowMs+=20001;
  await assert.rejects(gateway.validate(payload(r5)),/Review missing or expired/);
  const r6=await gateway.prepare(pairOnly);simReject=true;
  await assert.rejects(gateway.validate(payload(r6)),/Signed simulation rejected/);simReject=false;
  const r7=await gateway.prepare(pairOnly);deploymentBytes[45]^=1;
  await assert.rejects(gateway.validate(payload(r7)),/Deployment ELF mismatch/);deploymentBytes[45]^=1;
  const r8=await gateway.prepare(pairOnly);
  await assert.rejects(gateway.validate({...payload(r8),digest:"0".repeat(64)}),/Review digest mismatch/);
  const r9=await gateway.prepare(pairOnly);omitOrder=true;
  await assert.rejects(gateway.validate(payload(r9)),/Unfilled route|Route limits/);omitOrder=false;
  // H4.2c2: use cryptographic wallet authentication and cookie-bound
  // sessions through the actual private host, not a fixture session resolver.
  // The two local Wallet Standard fixtures sign with the SVM owner key.
  const {createHybridPrivateHost}=await import("../../services/hybrid/private-host.mjs");
  const {createHybridWalletAdapter}=await import("../../apps/web/app/r07/hybrid-wallet-adapter.mjs");
  const {createHybridReviewClient}=await import("../../apps/web/app/r07/hybrid-review-client.mjs");
  const {createPrivateKey,sign:signMessage}=require("node:crypto");
  const origin="https://private.dardo.test",ownerAddress=owner.publicKey.toBase58();
  const handle=createHybridPrivateHost({gateway,origin,allowedOwners:[ownerAddress],now:()=>nowMs});
  const key=createPrivateKey({key:Buffer.concat([Buffer.from("302e020100300506032b657004220420","hex"),Buffer.from(owner.secretKey.subarray(0,32))]),format:"der",type:"pkcs8"});
  function browser(host=handle,allowExecution=false){
   const jar=new Map();
   const fetcher=async(path,opts)=>{
    const response=await host(new Request(origin+path,{...opts,headers:{...opts.headers,origin,cookie:[...jar].map(([k,v])=>k+"="+v).join("; ")}}));
    for(const cookie of response.headers.getSetCookie()){
     const [name,value]=cookie.split(";")[0].split("=");if(value)jar.set(name,value);else jar.delete(name);
    }
    return response;
   };
   let prompts=0,loginPrompts=0;
   const account={address:ownerAddress,publicKey:owner.publicKey.toBytes(),chains:["solana:devnet"],features:["solana:signMessage","solana:signTransaction"]};
   const wallet={features:{
    "solana:signMessage":{signMessage:async({message})=>{loginPrompts++;return [{signedMessage:message,signature:new Uint8Array(signMessage(null,message,key))}];}},
    "solana:signTransaction":{supportedTransactionVersions:["legacy"],signTransaction:async({transaction,chain})=>{
     assert.equal(chain,"solana:devnet");prompts++;const tx=Transaction.from(Buffer.from(transaction));tx.sign(owner);return [{signedTransaction:new Uint8Array(tx.serialize())}];
    }},
    "solana:signAndSendTransaction":{signAndSendTransaction:()=>{throw Error("No broadcast allowed");}}
   }};
   const adapter=createHybridWalletAdapter({session:{account,wallet,owner:ownerAddress},assertCurrent:()=>{},origin,fetcher,now:()=>nowMs,allowExecution});
   return {fetcher,adapter,counts:()=>({prompts,loginPrompts})};
  }
  const first=browser(),secondBrowser=browser();
  const post=(browser,path,body)=>browser.fetcher(path,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body)});
  assert.equal((await post(first,"/api/hybrid/review/prepare",body)).status,401);
  await first.adapter.authenticate();await secondBrowser.adapter.authenticate();
  const client=createHybridReviewClient({fetcher:first.fetcher,now:()=>nowMs,connectedOwner:()=>ownerAddress});
  const mixed=await client.prepare(body);
  assert.deepEqual(mixed.review.legs.map(x=>x.kind),["pair","vault"]);
  assert.equal(mixed.review.legs[0].coClose,true);assert.equal(mixed.review.legs[1].coClose,false);
  assert.equal(mixed.review.legs[1].profitCap,String(executedVaultCap));
  assert.equal(mixed.review.matchedNotional,String(S*BigInt(cap)/10n));
  assert.equal((await post(secondBrowser,"/api/hybrid/review/validate",payload(mixed))).status,404);
  const signWire=first.adapter.signWire;
  await assert.rejects(client.signAndValidate({review:mixed,acceptedDigest:mixed.digest,acceptCoClose:false,signWire}),/explicit consent/);
  assert.deepEqual(first.counts(),{prompts:0,loginPrompts:1});
  const priorSim=simCount;
  const integrated=await client.signAndValidate({review:mixed,acceptedDigest:mixed.digest,acceptCoClose:true,signWire});
  assert.equal(integrated.validated,true);assert.equal(integrated.executionAuthorized,false);assert.deepEqual(first.counts(),{prompts:1,loginPrompts:1});assert.equal(simCount,priorSim+1);
  assert.equal((await post(first,"/api/hybrid/review/validate",payload(mixed))).status,404);
  await first.adapter.logout();await secondBrowser.adapter.logout();
  assert.equal((await post(first,"/api/hybrid/review/prepare",body)).status,401);
  // Both signed simulations must leave the actual balances and accounts unchanged.
  assert.ok(svm.getAccount(order));
  assert.equal(value("hybridTrader",trader,"nextNonce"),nonce);assert.equal(value("hybridMasterVault",master,"reserved"),0n);check();
  // H5.2a: actual exact mixed route through private authenticated submit,
  // using an injected LiteSVM sender and persistent owner receipt.
  const {openOwnerSubmission}=await import("../../services/hybrid/owner-submission.mjs");
  const fs=require("node:fs"),path=require("node:path"),os=require("node:os");
  const ownerDir=fs.mkdtempSync(path.join(os.tmpdir(),"dardo-owner-submit-"));
  let submission,ownerSends=0,ownerFinalized=false,ownerSentWire,ownerSettlement,ownerSendOptions,expectedOwnerWire;
  const ownerOptions={path:path.join(ownerDir,"owner.sqlite"),approval:{id:"ac".repeat(32),expiresAt:nowMs+60000,maxAttempts:4},allowedOwners:[ownerAddress],deploymentPin:pin,assertArmed:()=>true,now:()=>nowMs,
   sendExact:async(wire,opts)=>{
    ownerSends++;ownerSentWire=Buffer.from(wire);ownerSendOptions=opts;
    const tx=Transaction.from(ownerSentWire);
    ownerSettlement=svm.sendTransaction(tx);
    throw Error("Fixture lost response after local owner settlement");
   }};
  try{
   submission=openOwnerSubmission({...ownerOptions,create:true});
   const {createHybridRuntime}=await import("../../services/hybrid/runtime.mjs");
   connection.getMinimumBalanceForRentExemption=async size=>Number(rents.get(size));
   connection.getProgramAccounts=async(programId,opts)=>{
    assert.ok(programId.equals(program.programId));assert.equal(opts.withContext,true);assert.equal(opts.filters[2].memcmp.bytes,bucket.toBase58());
    return {context:{slot:Number(svm.getClock().slot)},value:opts.filters[0].dataSize===189&&svm.getAccount(order)?[{pubkey:order}]:[]};
   };
   const manifest={deployment:pin,markets:[registry],allowedOwners:[ownerAddress]};
   connection.getSignatureStatuses=async signatures=>({context:{slot:Number(svm.getClock().slot)},value:[ownerFinalized?{slot:Number(svm.getClock().slot),confirmationStatus:"finalized",confirmations:null,err:null}:null]});
   const execHost=createHybridRuntime({manifest,origin,idlBytes:idl,connectionFor:()=>connection,now:()=>nowMs,ownerSubmission:{assertReady:who=>submission.assertReady(who),submitReviewed:e=>submission.submitReviewed(e),pending:who=>submission.pending(who),receipt:(who,id,c)=>submission.receipt(who,id,c)}});
   const wallet=browser(execHost,true),foreign=browser(execHost,true);
   await wallet.adapter.authenticate();await foreign.adapter.authenticate();
   assert.equal((await post(wallet,"/api/hybrid/review/submit",payload(mixed))).status,400);
   const prepared=await post(wallet,"/api/hybrid/review/prepare-execution",body);assert.equal(prepared.status,200);
   const reviewed=(await prepared.json()).result;assert.equal(reviewed.submissionRequested,true);
   assert.deepEqual(reviewed.review.legs.map(l=>[l.kind,l.profitCap]),[["pair","1000"],["vault",String(executedVaultCap)]]);
   const ownerPayload={id:reviewed.id,digest:reviewed.digest,signedWire:await wallet.adapter.signWire(reviewed.unsignedWire),acceptExecution:true,acceptCoClose:true};
   expectedOwnerWire=Buffer.from(ownerPayload.signedWire,"base64");
   assert.equal((await post(foreign,"/api/hybrid/review/submit",ownerPayload)).status,404);
   assert.equal((await post(wallet,"/api/hybrid/review/validate",payload(reviewed))).status,404);
   assert.equal((await post(wallet,"/api/hybrid/review/submit",{...ownerPayload,acceptExecution:false})).status,400);
   assert.equal((await post(wallet,"/api/hybrid/review/submit",{...ownerPayload,acceptCoClose:false})).status,400);
   const response=await post(wallet,"/api/hybrid/review/submit",ownerPayload);assert.equal(response.status,200);
   const receipt=(await response.json()).result.receipt;assert.equal(receipt.state,"PENDING_UNKNOWN");assert.equal(ownerSends,1);
   // Assert outside the transport callback: the submission boundary catches
   // transport exceptions, so assertions within it can be swallowed.
   assert.ok(ownerSettlement instanceof TransactionMetadata,ownerSettlement?.meta?.().logs().join("\\n"));
   assert.deepEqual(ownerSentWire,expectedOwnerWire);
   assert.equal(ownerSendOptions.maxRetries,0);assert.equal(ownerSendOptions.skipPreflight,false);
   assert.equal(receipt.signature,require("@coral-xyz/anchor").utils.bytes.bs58.encode(Transaction.from(expectedOwnerWire).signature));
   assert.equal((await post(wallet,"/api/hybrid/review/submit",ownerPayload)).status,404);
   assert.equal((await post(wallet,"/api/hybrid/review/prepare-execution",body)).status,409);
   submission.close();submission=null;
   submission=openOwnerSubmission(ownerOptions);
   assert.equal(submission.pending(ownerAddress).signature,receipt.signature);
   ownerFinalized=true;
   const confirmed=await post(wallet,"/api/hybrid/review/receipt",{owner:ownerAddress,reviewId:reviewed.id});
   assert.equal(confirmed.status,200);assert.equal((await confirmed.json()).result.receipt.state,"FINALIZED_OK");
   assert.equal(submission.pending(ownerAddress),null);assert.equal(ownerSends,1);
   console.log("H52C_SCOPED_RUNTIME_OWNER_RECONCILED "+mode);
  }finally{submission?.close();fs.rmSync(ownerDir,{recursive:true,force:true});}

  const pair=plan.fills[0].address,position=plan.fills[1].address;
  let after=await get({orders:[order],positions:[position],pairs:[pair]});
  assert.equal(after.orders.length,0);assert.equal(after.positions.length,1);assert.equal(after.pairs.length,1);
  assert.equal(after.reserved,executedVaultCap);assert.equal(after.positions[0].reserve,executedVaultCap);assert.equal(after.traderNonce,nonce+2n);
  assert.equal(value("hybridMasterVault",master,"reserved"),executedVaultCap);
  console.log("H52A_OWNER_EXACT_SUBMISSION_LOCAL_PASS "+mode+" RESERVE "+executedVaultCap);
  assert.equal(admission.keeperCandidates(after,other.publicKey).length,0);check();
  // H4.3a: lifecycle review shares the same exact packet, fee, deployment
  // and one-shot signed simulation boundary, but uses actual owner accounts.
  const exp=sdk.hybridOrderAddress(lp.publicKey,makerNonce+1n);
  const lifecycle=gatewayModule.createHybridReviewGateway({connection,deploymentPin:pin,now:()=>nowMs,
   readSnapshot:({owner:who,mint:requested,minContextSlot})=>{
    assert.ok(requested.equals(mint));return get({owner:who,orders:[exp],positions:[position],pairs:[pair],minContextSlot});
   }});
  const lifecycleBody=(action,who,extra)=>({action,owner:who.publicKey.toBase58(),mint:mint.toBase58(),...extra});
  const signedAction=(r,who)=>{const tx=Transaction.from(Buffer.from(r.unsignedWire,"base64"));tx.sign(who);return {id:r.id,digest:r.digest,signedWire:tx.serialize().toString("base64")};};
  const unchanged=()=>{assert.ok(svm.getAccount(position));assert.ok(svm.getAccount(pair));assert.equal(value("hybridMasterVault",master,"reserved"),executedVaultCap);assert.equal(value("hybridTrader",makerTrader,"nextNonce"),makerNonce+1n);check();};
  const place=lifecycleBody("place-order",lp,{side:"short",makerMargin:String(terms.makerMargin),makerLeverage:cap,takerMargin:String(terms.takerMargin),takerLeverage:cap,makerCap:"1000",takerCap:"1000",limitPrice:String(P),validForSlots:64,maxOpenFee:String(S),acceptCoClose:true});
  await assert.rejects(lifecycle.prepare({...place,acceptCoClose:false}),/Invalid maker terms/);
  await assert.rejects(lifecycle.prepare({...place,takerMargin:String(S)}),/InvalidPair/);
  await assert.rejects(lifecycle.prepare({...place,maxOpenFee:"0"}),/RiskLimit: order terms/);
  const placeReview=await lifecycle.prepare(place);
  assert.equal(placeReview.review.address,exp.toBase58());
  assert.equal(placeReview.review.terms.nonce,String(makerNonce+1n));
  assert.equal(placeReview.review.escrow,String(terms.makerMargin+withOrder.orders[0].fee));
  assert.equal(placeReview.review.coClose,true);
  const placedSim=await lifecycle.validate(signedAction(placeReview,lp));
  assert.equal(placedSim.validated,true);assert.equal(placedSim.executionAuthorized,false);
  assert.equal(svm.getAccount(exp),null);unchanged();
  await assert.rejects(lifecycle.validate(signedAction(placeReview,lp)),/Review missing or expired/);
  const cp=lifecycleBody("close-position",owner,{address:position.toBase58(),minPayout:"0"});
  await assert.rejects(lifecycle.prepare(lifecycleBody("close-position",other,{address:position.toBase58(),minPayout:"0"})),/Owner position unavailable/);
  await assert.rejects(lifecycle.prepare({...cp,minPayout:String(1000n*S)}),/Minimum payout/);
  const positionReview=await lifecycle.prepare(cp);
  assert.equal(positionReview.review.profitCap,String(executedVaultCap));assert.equal(positionReview.review.coClose,false);
  assert.equal(positionReview.review.reason,"VOLUNTARY");
  assert.ok((await lifecycle.validate(signedAction(positionReview,owner))).validated);unchanged();
  const pairBody=lifecycleBody("close-pair",owner,{address:pair.toBase58(),minPayout:"0",acceptCoClose:true});
  await assert.rejects(lifecycle.prepare({...pairBody,acceptCoClose:false}),/Explicit atomic co-close consent/);
  await assert.rejects(lifecycle.prepare(lifecycleBody("close-pair",other,{address:pair.toBase58(),minPayout:"0",acceptCoClose:true})),/Owner pair unavailable/);
  const pairReview=await lifecycle.prepare(pairBody);
  assert.equal(pairReview.review.coClose,true);assert.equal(pairReview.review.maker,lp.publicKey.toBase58());
  assert.equal(pairReview.review.payout,pairReview.review.takerPayout);
  assert.ok((await lifecycle.validate(signedAction(pairReview,owner))).validated);unchanged();
  const makerReview=await lifecycle.prepare({...pairBody,owner:lp.publicKey.toBase58()});
  assert.equal(makerReview.review.payout,makerReview.review.makerPayout);
  assert.ok((await lifecycle.validate(signedAction(makerReview,lp))).validated);unchanged();
  await send(lp,[sdk.placeHybridOrder(market,registry.mode,lp.publicKey,{...terms,nonce:makerNonce+1n,expiresAtSlot:after.slot+1n})]);
  const cancel=lifecycleBody("cancel-order",lp,{address:exp.toBase58()});
  await assert.rejects(lifecycle.prepare({...cancel,owner:owner.publicKey.toBase58()}),/Owner order unavailable/);
  const inventoryOwner=await lifecycle.inventory({owner:owner.publicKey.toBase58(),mint:mint.toBase58()});
  assert.equal(inventoryOwner.complete,false);assert.equal(inventoryOwner.executionAuthorized,false);
  assert.deepEqual(inventoryOwner.rows.map(r=>[r.kind,r.address,r.side]),[["position",position.toBase58(),"long"],["pair",pair.toBase58(),"long"]]);
  const inventoryMaker=await lifecycle.inventory({owner:lp.publicKey.toBase58(),mint:mint.toBase58()});
  assert.deepEqual(inventoryMaker.rows.map(r=>[r.kind,r.address,r.side]),[["pair",pair.toBase58(),"short"],["order",exp.toBase58(),"short"]]);
  assert.equal(inventoryMaker.rows[1].escrow,String(terms.makerMargin+withOrder.orders[0].fee));
  assert.equal((await lifecycle.inventory({owner:other.publicKey.toBase58(),mint:mint.toBase58()})).rows.length,0);
  await assert.rejects(lifecycle.inventory({owner:owner.publicKey.toBase58(),mint:mint.toBase58(),extra:true}),/Invalid request fields/);
  const inventoryHost=createHybridPrivateHost({gateway:lifecycle,origin,allowedOwners:[ownerAddress],now:()=>nowMs});
  assert.equal((await inventoryHost(new Request(origin+"/api/hybrid/review/inventory",{method:"POST",headers:{origin,"content-type":"application/json"},body:JSON.stringify({owner:ownerAddress,mint:mint.toBase58()})}))).status,401);
  console.log("H43B_OWNER_INVENTORY_PASS "+mode);
  const cancelReview=await lifecycle.prepare(cancel);
  assert.equal(cancelReview.review.minimumReviewedRefund,String(svm.getAccount(exp).lamports));
  assert.ok((await lifecycle.validate(signedAction(cancelReview,lp))).validated);
  assert.ok(svm.getAccount(exp));check();
  console.log("H43A_OWNER_LIFECYCLE_SIGNED_SIMULATION_PASS "+mode);
  // Third independent short, specifically to exercise a real KO in the
  // same oracle recovery cycle; existing long and pair reach CAP.
  const koNonce=nonce+2n,koPosition=sdk.hybridPositionAddress(owner.publicKey,koNonce);
  await send(owner,[sdk.openHybridPosition(market,registry.mode,owner.publicKey,"short",S/10n,cap,{nonce:koNonce,sequence:after.oracle.sequence,expiresAtSlot:after.slot+64n,limitPrice:P,maxOpenFee:S},1000n)]);
  assert.equal(value("hybridMasterVault",master,"reserved"),executedVaultCap+1000n);
  // Discovery scans are mock transport over known SVM accounts; assert
  // filters and bounded context, then reread actual full account bytes.
  const lists=new Map([[189,[exp]],[170,[position,koPosition]],[245,[pair]]]);
  connection.getProgramAccounts=async(programId,opts)=>{
   assert.ok(programId.equals(program.programId));assert.equal(opts.withContext,true);
   assert.equal(opts.filters[2].memcmp.bytes,bucket.toBase58());
   return {context:{slot:Number(svm.getClock().slot)},value:lists.get(opts.filters[0].dataSize).map(pubkey=>({pubkey}))};
  };
  const discovered=await reader.discoverHybridCandidates({connection,coder,registry});
  assert.equal(discovered.complete,false);assert.equal(discovered.orders.length,1);
  now+=16n;svm.warpToSlot(after.slot+1n);clock();
  const stale=await get(discovered);assert.equal(stale.oracle.status,"Stale");assert.equal(stale.reserved,executedVaultCap+1000n);
  assert.throws(()=>admission.reviewHybridOpening(stale,request,{networkFeeBudget:1000000n}),/RiskLimit: oracle/);
  await assert.rejects(lifecycle.prepare(cp),/Close oracle unavailable/);
  await assert.rejects(lifecycle.prepare(place),/RiskLimit: oracle or market/);
  const staleCancel=await lifecycle.prepare(cancel);
  assert.ok((await lifecycle.validate(signedAction(staleCancel,lp))).validated);
  assert.ok(svm.getAccount(exp));check();
  const expired=admission.keeperCandidates(stale,other.publicKey);
  assert.deepEqual(expired.map(x=>x.kind),["expire"]);
  const {createHybridKeeperRuntime,createHybridKeeper}=await import("../../services/hybrid/keeper.mjs");
  connection.getMinimumBalanceForRentExemption=async size=>Number(rents.get(size));
  let keeperSigns=0,mutateKeeper=false,changedCandidate=false,simulateWires=[];
  const actualSim=connection.simulateTransaction;
  connection.simulateTransaction=async(tx,opts)=>{
   const out=await actualSim(tx,opts);
   simulateWires.push(Buffer.from(tx.serialize()));
   return out;
  };
  const keeperSign=async bytes=>{
   keeperSigns++;
   const tx=Transaction.from(Buffer.from(bytes));tx.sign(other);
   const wire=Uint8Array.from(tx.serialize());
   if(mutateKeeper)wire[1]^=1;
   return wire;
  };
  const keeper=createHybridKeeperRuntime({manifest:{deployment:pin,markets:[registry]},idlBytes:idl,actor:other.publicKey,signWire:keeperSign,connectionFor:()=>connection,maxTasks:4});
  const expiredReport=await keeper.tick();
  assert.equal(expiredReport.executionAuthorized,false);assert.equal(expiredReport.complete,false);
  assert.deepEqual(expiredReport.simulated.map(x=>x.kind),["expire"]);
  assert.equal(expiredReport.quotedFees,"5000");
  assert.ok(expiredReport.simulated[0].unitsConsumed>0);
  assert.ok(svm.getAccount(exp));check();
  // Execute exact signed packet only against the local SVM to verify actual
  // lamport costs and settlement. No network transport has a send method.
  const keeperBefore=BigInt(svm.getAccount(other.publicKey).lamports);
  // H4.4b: route the real locally simulated expiry packet through the
  // persistent execution boundary. Sender is LiteSVM only; simulate an RPC
  // response loss after successful local execution, then restart/reconcile.
  const {createHybridKeeperExecution}=await import("../../services/hybrid/keeper-execution.mjs");
  const {mkdtempSync,rmSync}=require("node:fs"),{tmpdir}=require("node:os"),{join}=require("node:path");
  const journalDir=mkdtempSync(join(tmpdir(),"dardo-keeper-"));
  let armed=true,sends=0,finalized=false,expiredHeight=false,execution;
  const origHeight=connection.getBlockHeight;
  connection.getBlockHeight=async opts=>opts?.commitment==="finalized"&&expiredHeight?1001:origHeight(opts);
  connection.getSignatureStatuses=async signatures=>{
   assert.equal(signatures.length,1);
   return {context:{slot:Number(svm.getClock().slot)},value:[finalized?{slot:Number(svm.getClock().slot),confirmationStatus:"finalized",confirmations:null,err:null}:null]};
  };
  const executionOptions={manifest:{deployment:pin,markets:[registry],allowedOwners:[owner.publicKey.toBase58()]},idlBytes:idl,actor:other.publicKey,signWire:keeperSign,connectionFor:()=>connection,assertArmed:()=>armed,
   approval:{mode:"devnet-keeper-execution",id:"ab".repeat(32),expiresAt:nowMs+60000,budgetLamports:40000},journalPath:join(journalDir,"keeper.sqlite"),now:()=>nowMs,
   sendExact:async(wire,options)=>{
    sends++;assert.equal(options.maxRetries,0);assert.equal(options.skipPreflight,false);
    assert.ok(Buffer.from(wire).equals(simulateWires.at(-1)));
    assert.ok(svm.sendTransaction(Transaction.from(Buffer.from(wire))) instanceof TransactionMetadata);
    throw Error("Fixture response lost after local settlement");
   }};
  try{
   execution=createHybridKeeperExecution({...executionOptions,createJournal:true});
   const sent=await execution.tick();
   assert.equal(sent.executionReceipt.state,"PENDING_UNKNOWN");
   const signature=sent.executionReceipt.signature;
   assert.equal(execution.status().pending.signature,signature);
   assert.equal(execution.status().reserved,20000);assert.equal(sends,1);
   assert.equal(svm.getAccount(exp),null);check();
   execution.close();execution=null;
   armed=false;expiredHeight=true;
   execution=createHybridKeeperExecution(executionOptions);
   const uncertain=await execution.tick();
   assert.equal(uncertain.reconciliation.state,"EXPIRED_UNRESOLVED");
   assert.equal(execution.status().pending.signature,signature);assert.equal(sends,1);
   finalized=true;
   const confirmed=await execution.tick();
   assert.equal(confirmed.reconciliation.state,"FINALIZED_OK");
   assert.equal(confirmed.reconciliation.signature,signature);
   assert.equal(execution.status().pending,null);assert.equal(execution.status().reserved,20000);
   await assert.rejects(execution.tick(),/Keeper execution disarmed/);
   assert.equal(sends,1);
   console.log("H44B_DURABLE_KEEPER_RECONCILIATION_PASS "+mode);
  }finally{
   execution?.close();rmSync(journalDir,{recursive:true,force:true});
   connection.getBlockHeight=origHeight;
  }
  const expiryFee=keeperBefore-BigInt(svm.getAccount(other.publicKey).lamports);
  assert.equal(expiryFee,BigInt(expiredReport.simulated[0].fee));
  console.log("H44A_EXPIRE_CU "+mode+" "+expiredReport.simulated[0].unitsConsumed+" LOCAL_FEE "+expiryFee);
  assert.equal(svm.getAccount(exp),null);assert.ok(svm.getAccount(pair));assert.ok(svm.getAccount(position));
  // Recover the signed oracle at a new stable price: long and pair
  // hit their tiny caps, and the independent short reaches KO.
  for(let i=0;i<63;i++)await publish(P+P/10n);
  after=await get({positions:[position,koPosition],pairs:[pair]});
  assert.equal(after.oracle.status,"Active");
  assert.equal(admission.keeperCandidates(after,oracle.publicKey).length,0);
  await call(risk,"pauseHybridBucket",[],{config,master,bucket,authority:risk.publicKey});
  after=await get({positions:[position,koPosition],pairs:[pair]});
  assert.equal(after.active,false);
  const pausedOwnerClose=await lifecycle.prepare(cp);
  assert.equal(pausedOwnerClose.review.reason,"CAP");
  assert.ok((await lifecycle.validate(signedAction(pausedOwnerClose,owner))).validated);
  assert.ok(svm.getAccount(position));check();
  const tasks=admission.keeperCandidates(after,other.publicKey);
  assert.deepEqual(tasks.map(x=>x.kind),["position","position","pair"]);
  assert.equal(tasks.find(x=>x.address.equals(koPosition)).reason,"KO");
  const guarded=createHybridKeeper({connection,deploymentPin:pin,actor:other.publicKey,signWire:keeperSign,maxTasks:1,
   readSnapshot:({owner:who,minContextSlot,target})=>get({owner:who,minContextSlot,positions:changedCandidate&&target?[]:[position,koPosition],pairs:changedCandidate&&target?[]:[pair]})});
  changedCandidate=true;const noPrompt=keeperSigns;
  const changedReport=await guarded.tick(mint);
  assert.equal(changedReport.simulated.length,0);assert.equal(changedReport.skipped[0].reason,"CANDIDATE_CHANGED");assert.equal(keeperSigns,noPrompt);
  changedCandidate=false;mutateKeeper=true;
  await assert.rejects(guarded.tick(mint),/Invalid keeper signature/);
  mutateKeeper=false;
  const budgeted=createHybridKeeperRuntime({manifest:{deployment:pin,markets:[registry]},idlBytes:idl,actor:other.publicKey,signWire:keeperSign,connectionFor:()=>connection,maxFeePerCycle:1n});
  const feeLimited=await budgeted.tick();assert.equal(feeLimited.simulated.length,0);assert.equal(feeLimited.skipped[0].reason,"FEE_BUDGET");
  deploymentBytes[45]^=1;
  await assert.rejects(keeper.tick(),/Deployment ELF mismatch/);deploymentBytes[45]^=1;
  // Distinct exact packets may share the same valid blockhash. Do not
  // expire it between signed simulation and fixture execution.
  simulateWires=[];
  const report=await keeper.tick();
  assert.equal(report.simulated.length,3);assert.equal(report.quotedFees,"15000");
  assert.deepEqual(new Set(report.simulated.map(x=>x.reason)),new Set(["CAP","KO","PAIR_TRIGGER"]));
  assert.ok(svm.getAccount(position)&&svm.getAccount(koPosition)&&svm.getAccount(pair));check();
  for(let i=0;i<simulateWires.length;i++){
   const settled=svm.sendTransaction(Transaction.from(simulateWires[i]));
   assert.ok(settled instanceof TransactionMetadata,settled.meta?.().logs().join("\\n"));
   const item=report.simulated[i];
   console.log("H44A_SETTLE_CU "+mode+" "+item.reason+" "+item.unitsConsumed+" QUOTED_FEE "+item.fee);
  }
  console.log("H44A_KEEPER_SIGNED_SIMULATION_AND_LOCAL_SETTLEMENT_PASS "+mode);
  const closed=await get({positions:[position,koPosition],pairs:[pair],orders:[exp]});
  assert.equal(closed.positions.length,0);assert.equal(closed.pairs.length,0);assert.equal(closed.reserved,0n);assert.equal(closed.locked,0n);check();
  // H5.3d1: same installed-compatible ELF, never downgrade after marker.
  // Legacy claimants retain their original withdrawals; hybrid reserves
  // and paired settlement are already zero, even with bucket paused.
  const legacyFree=value("userMargin",userMargin,"free"),legacyShares=value("lpPosition",lpPosition,"shares");
  const legacyAssets=value("marketBook",book,"lpCapital"),legacyTotalShares=value("marketBook",book,"totalShares");
  assert.equal(legacyFree,S);assert.equal(legacyShares,legacyTotalShares);assert.equal(legacyAssets,10n*S);
  const oldMarginBalance=BigInt(svm.getAccount(legacyMargin).lamports),oldLpBalance=BigInt(svm.getAccount(lpVault).lamports);
  const ownerBefore=BigInt(svm.getAccount(owner.publicKey).lamports),lpBefore=BigInt(svm.getAccount(lp.publicKey).lamports);
  await call(owner,"withdrawMargin",[bn(legacyFree)],marginAccounts);
  await call(lp,"withdrawLp",[bn(legacyShares),bn(legacyAssets)],lpAccounts);
  assert.equal(value("userMargin",userMargin,"free"),0n);assert.equal(value("marketBook",book,"totalFree"),0n);
  assert.equal(value("lpPosition",lpPosition,"shares"),0n);assert.equal(value("marketBook",book,"totalShares"),0n);assert.equal(value("marketBook",book,"lpCapital"),0n);
  assert.equal(oldMarginBalance-BigInt(svm.getAccount(legacyMargin).lamports),legacyFree);
  assert.equal(oldLpBalance-BigInt(svm.getAccount(lpVault).lamports),legacyAssets);
  assert.equal(BigInt(svm.getAccount(owner.publicKey).lamports)-ownerBefore,legacyFree-5000n);
  assert.equal(BigInt(svm.getAccount(lp.publicKey).lamports)-lpBefore,legacyAssets-5000n);
  assert.equal(decode("marketBook",book).terms.cap,255);assert.equal(decode("hybridMarketBucket",bucket).active,false);
  await reject(admin,"activateMarket",[],legacyAct,/RiskLimit/);
  await reject(admin,"activateHybridBucket",[policyFor(cap)],act,/already in use|already initialized|RiskLimit/i,[risk]);
  check();console.log("H53D1_POST_MARKER_LEGACY_EXIT_PASS "+mode);
  nonce+=3n;makerNonce+=2n;
 }
 for(const mode of ["single","pilot","dual"])await setup(mode);
 assert.equal(value("hybridTrader",trader,"nextNonce"),9n);
 // All three buckets paused and flat; admin+risk may recover only the
 // unreserved capital above the immutable protected floor. No treasury sweep.
 const capital=value("hybridMasterVault",master,"capital"),floor=value("hybridMasterVault",master,"protectedFloor");
 assert.equal(value("hybridMasterVault",master,"reserved"),0n);assert.equal(value("hybridMarginVault",marginVault,"locked"),0n);
 const available=capital-floor;assert.ok(available>0n);
 await reject(admin,"withdrawHybridMaster",[bn(available+1n)],gov,/ProtectedCapacity/,[risk]);
 const vaultBefore=BigInt(svm.getAccount(master).lamports),adminBefore=BigInt(svm.getAccount(admin.publicKey).lamports);
 await call(admin,"withdrawHybridMaster",[bn(available)],gov,[risk]);
 assert.equal(value("hybridMasterVault",master,"capital"),floor);
 assert.equal(vaultBefore-BigInt(svm.getAccount(master).lamports),available);
 assert.equal(BigInt(svm.getAccount(admin.publicKey).lamports)-adminBefore,available-10000n);
 await reject(admin,"withdrawHybridMaster",[bn(1)],gov,/ProtectedCapacity/,[risk]);check();
 console.log("H53D1_POST_MARKER_MASTER_UNWIND_PASS");
});
