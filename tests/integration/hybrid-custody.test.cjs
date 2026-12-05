// Candidate-only, in-memory LiteSVM. No network calls or real keypairs.
const assert=require("node:assert/strict");
const {test}=require("node:test");
const {Program,BN}=require("@coral-xyz/anchor");
const {Keypair,PublicKey,SystemProgram,Transaction}=require("@solana/web3.js");
const {TransactionMetadata,FailedTransactionMetadata}=require("litesvm");
const {createSvm}=require("../support/litesvm.cjs");
const {readFileSync}=require("node:fs");
const S=1000000000n,bn=n=>new BN(n.toString());
test("H2 master custody: real lamports, dual authority, separate balances, market buckets and floor",{skip:!process.env.DARDO_HYBRID_IDL||!process.env.DARDO_HYBRID_ELF},async()=>{
 const idl=JSON.parse(readFileSync(process.env.DARDO_HYBRID_IDL,"utf8")),program=new Program(idl,{}),svm=createSvm();
 svm.warpToSlot(1n);svm.addProgramFromFile(program.programId,process.env.DARDO_HYBRID_ELF);
 const admin=Keypair.generate(),risk=Keypair.generate(),other=Keypair.generate();
 for(const x of [admin,risk,other])assert.ok(svm.airdrop(x.publicKey,1000n*S) instanceof TransactionMetadata);
 const [config,bump]=PublicKey.findProgramAddressSync([Buffer.from("config")],program.programId);
 const data=await program.coder.accounts.encode("globalConfig",{admin:admin.publicKey,riskAuthority:risk.publicKey,maxLeverage:100,bump});
 svm.setAccount(config,{lamports:Number(svm.minimumBalanceForRentExemption(BigInt(data.length))),data,owner:program.programId,executable:false,rentEpoch:0});
 const derive=(name,...keys)=>PublicKey.findProgramAddressSync([Buffer.from(name),...keys.map(x=>x instanceof PublicKey?x.toBuffer():x)],program.programId)[0];
 const master=derive("hybrid-master",config),treasury=derive("hybrid-treasury",master),marginVault=derive("hybrid-margin",master),systemProgram=SystemProgram.programId;
 const init={config,master,treasury,marginVault,admin:admin.publicKey,riskAuthority:risk.publicKey,systemProgram};
 const fund={config,master,admin:admin.publicKey,systemProgram},withdraw={config,master,admin:admin.publicKey,riskAuthority:risk.publicKey};
 const run=async(method,args,accounts,signer,extra=[])=>{
  const ix=await program.methods[method](...args).accountsStrict(accounts).instruction();
  svm.expireBlockhash();const tx=new Transaction({feePayer:signer.publicKey,recentBlockhash:svm.latestBlockhash()}).add(ix);tx.sign(signer,...extra);return svm.sendTransaction(tx);
 };
 const pass=async(method,args,accounts,signer=admin,extra=[])=>{const r=await run(method,args,accounts,signer,extra);assert.ok(r instanceof TransactionMetadata,r.meta?.().logs().join("\n"));};
 const reject=async(method,args,accounts,signer=admin,extra=[])=>{const r=await run(method,args,accounts,signer,extra);assert.ok(r instanceof FailedTransactionMetadata);return r;};
 const decode=(kind,key)=>program.coder.accounts.decode(kind,Buffer.from(svm.getAccount(key).data));
 const capital=()=>BigInt(decode("hybridMasterVault",master).capital.toString());
 const balance=key=>{const a=svm.getAccount(key);return BigInt(a.lamports)-svm.minimumBalanceForRentExemption(BigInt(a.data.length));};
 await reject("initializeHybridMaster",[bn(100n*S),bn(10n*S)],{...init,riskAuthority:other.publicKey},admin,[other]);
 assert.equal(svm.getAccount(master),null);assert.equal(svm.getAccount(treasury),null);
 await reject("initializeHybridMaster",[bn(1n*S),bn(2n*S)],init,admin,[risk]);
 assert.equal(svm.getAccount(master),null);
 await pass("initializeHybridMaster",[bn(100n*S),bn(10n*S)],init,admin,[risk]);
 assert.equal(capital(),100n*S);assert.equal(balance(master),100n*S);assert.equal(balance(treasury),0n);assert.equal(balance(marginVault),0n);
 assert.equal(decode("hybridMasterVault",master).reserved.toString(),"0");
 await reject("fundHybridMaster",[bn(S)],{...fund,admin:other.publicKey},other);
 await pass("fundHybridMaster",[bn(5n*S)],fund);assert.equal(capital(),105n*S);assert.equal(balance(master),105n*S);
 const mint=()=>Keypair.generate().publicKey,quote=new PublicKey("So11111111111111111111111111111111111111112");
 const limits={maxPositionNotional:bn(500n*S),maxPositionReserve:bn(20n*S),maxTotalReserved:bn(90n*S),maxGrossOi:bn(1000n*S),maxSkew:bn(500n*S),maxLeverage:100};
 for(const base of [mint(),mint()]){
  const market=derive("market",base,quote,Buffer.from([1,0])),bucket=derive("hybrid-bucket",master,market);
  await pass("proposeMarket",[base,1],{config,market,proposer:other.publicKey,systemProgram},other);
  const accounts={config,master,market,bucket,admin:admin.publicKey,riskAuthority:risk.publicKey,systemProgram};
  await reject("initializeHybridBucket",[{...limits,maxTotalReserved:bn(96n*S)}],accounts,admin,[risk]);assert.equal(svm.getAccount(bucket),null);
  await pass("initializeHybridBucket",[limits],accounts,admin,[risk]);
  const b=decode("hybridMarketBucket",bucket);assert.equal(b.active,false);assert.equal(b.reserved.toString(),"0");assert.ok(b.master.equals(master));assert.ok(b.market.equals(market));
 }
 // Two market ceilings do not represent committed reserves or multiply cash.
 assert.equal(capital(),105n*S);assert.equal(decode("hybridMasterVault",master).reserved.toString(),"0");
 await reject("withdrawHybridMaster",[bn(S)],{...withdraw,riskAuthority:other.publicKey},admin,[other]);
 await reject("withdrawHybridMaster",[bn(95n*S+1n)],withdraw,admin,[risk]);
 // Test-only injected reservation to prove withdrawals cannot debit backed
 // liabilities. No trade or public reservation instruction exists yet.
 const account=svm.getAccount(master),original=Buffer.from(account.data),reserved=decode("hybridMasterVault",master);
 const simulated=await program.coder.accounts.encode("hybridMasterVault",{...reserved,reserved:bn(40n*S)});
 svm.setAccount(master,{...account,data:simulated});
 await reject("withdrawHybridMaster",[bn(55n*S+1n)],withdraw,admin,[risk]);
 assert.equal(capital(),105n*S);assert.equal(balance(master),105n*S);
 await pass("withdrawHybridMaster",[bn(55n*S)],withdraw,admin,[risk]);assert.equal(capital(),50n*S);assert.equal(balance(master),50n*S);
 // Release the test-only reservation without changing lamports.
 const after=svm.getAccount(master),decoded=decode("hybridMasterVault",master);
 svm.setAccount(master,{...after,data:await program.coder.accounts.encode("hybridMasterVault",{...decoded,reserved:bn(0)})});
 await pass("withdrawHybridMaster",[bn(40n*S)],withdraw,admin,[risk]);assert.equal(capital(),10n*S);assert.equal(balance(master),10n*S);
 await reject("withdrawHybridMaster",[bn(1)],withdraw,admin,[risk]);
 assert.equal(balance(treasury),0n);assert.equal(balance(marginVault),0n);
 assert.ok(original.length===simulated.length);
});
