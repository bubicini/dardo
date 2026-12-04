// Owner-operated isolated TCG 10x registration on the exact Devnet pilot deployment.
// No upgrade, no Mainnet writes, no fake data, no automatic retries.
import assert from "node:assert/strict";
import {readFileSync,lstatSync} from "node:fs";
import {homedir} from "node:os";
import {join} from "node:path";
import {createInterface} from "node:readline/promises";
import anchor from "@coral-xyz/anchor";
import {Keypair,PublicKey,SystemProgram,TransactionMessage,VersionedTransaction} from "@solana/web3.js";
import {helius,requireCluster,pause} from "../live/runtime.mjs";
import {configuredGovernor} from "../market-data/governor.mjs";
import {APPROVED} from "./manifest.mjs";
import {TCG_MINT,TCG_POOL,TCG_MIGRATION,TCG_CREATED_AT,TCG_CAPITAL,TCG_LIMITS,isTcgPolicy} from "../../apps/web/app/r07/live/tcg-pilot.ts";
import {AMM,TOKEN_2022,canonicalPool,observe} from "../live/pumpswap.mjs";
import {discover} from "../live/relay.mjs";
import {sourceReader} from "../live/runtime.mjs";
import {compatibility,mainnetRead} from "../market-data/source.mjs";
import {program,programData,verifyDeployment,sha256} from "./gate5e-rehearsal.mjs";
import {dardoInstructions,marketAccounts,lpAddress,profitPolicyAddress,decodeProfitPolicy} from "../../packages/sdk/instructions.ts";
import {marketIdentity} from "../../packages/sdk/market.ts";
import {readTerminal} from "../../apps/web/app/r07/live/state.ts";
const SOL=1000000000n,bn=n=>new anchor.BN(String(n)),u=n=>BigInt(n.toString());
const emit=(kind,x={})=>console.log(JSON.stringify({kind,...x},(_,v)=>typeof v==="bigint"?String(v):v));
const mint=new PublicKey(TCG_MINT),{market,source,pool}=marketIdentity(mint);
assert.equal(String(market),"7HkKjWV4AbjZyy4cUAeZz39Z1i4MxZh23ht59AMZBKiG");assert.equal(String(pool),TCG_POOL);
const a=marketAccounts(market,"live"),config=PublicKey.findProgramAddressSync([Buffer.from("config")],program)[0];
const policy=profitPolicyAddress(market),owner=new PublicKey(APPROVED.deployer),admin=new PublicKey(APPROVED.admin),riskAuthority=new PublicKey(APPROVED.risk);
const lpPosition=lpAddress(market,owner);
const limits=TCG_LIMITS,target=TCG_CAPITAL;
const expectedHash="c7eeb44700fc4fc00d54e37a9bba7ef1f7a56ae06cb1c902a34a1e5f880c344b";
let phase="configuration",governor,readStage="none";
function category(e){
  const m=String(e?.message??"");
  if(/minimum context slot|minContextSlot|context slot/i.test(m))return "rpc-context";
  if(/429|rate.limit|too many requests/i.test(m))return "rpc-rate-limit";
  if(/timeout|timed out|abort|fetch failed|socket|ECONNRESET|ETIMEDOUT|502|503|504/i.test(m))return "rpc-transient";
  if(/The Devnet market or account identity could not be verified/i.test(m))return "terminal-identity-check";
  if(/credit_budget|cycle_budget|budget|rate_limit/i.test(m))return "rpc-budget";
  if(/Unexpected genesis hash|not connected to Solana Devnet/i.test(m))return "wrong-genesis";
  return /^[a-zA-Z0-9 -]{1,100}$/.test(m)?m:"read-or-activation-check-failed";
}
function rpcCode(e){return Number.isSafeInteger(e?.code)?e.code:null;}
// Retry reads only; never retry a transaction, failed simulation, governance
// assertion or policy change. A terminal identity failure remains fail-closed.
async function stableSnapshot(read){
  let last;
  for(let attempt=1;attempt<=6;attempt++){
    try{return await read();}
    catch(e){
      last=e;const reason=category(e);
      const retryable=["rpc-context","rpc-rate-limit","rpc-transient","terminal-identity-check"].includes(reason);
      emit("PILOT_READ_BLOCKED",{stage:readStage,reason,rpcCode:rpcCode(e),attempt,retryable});
      if(!retryable||attempt===6)throw e;
      await pause(Math.min(10000,2000*attempt));
    }
  }
  throw last;
}
const samePolicy=isTcgPolicy;
function key(role){
  const dir=join(homedir(),".dardo-custody"),d=lstatSync(dir),file=join(dir,"dardo-"+role+"-keypair.json"),s=lstatSync(file);
  assert(d.isDirectory()&&d.uid===process.getuid()&&(d.mode&511)===448,"custody-directory");
  assert(s.isFile()&&s.uid===process.getuid()&&(s.mode&511)===384,"custody-file");
  const k=Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(file,"utf8"))));
  assert.equal(k.publicKey.toBase58(),APPROVED[role],"wrong-role");return k;
}
async function consent(text){
  assert(process.stdin.isTTY,"interactive-owner-approval-required");
  const rl=createInterface({input:process.stdin,output:process.stdout});
  try{assert.equal(await rl.question("Type "+text+" to authorize: "),text,"owner-did-not-authorize");}finally{rl.close();}
}
try{
  const mode=process.argv[2];assert(["prepare","activate","status"].includes(mode),"invalid-mode");
  assert(process.env.DARDO_DEVNET_TCG_PILOT==="1"&&process.env.DARDO_EXPLICIT_PROFIT_REVIEW==="1"&&process.env.DARDO_PRIVATE_RPC==="1","pilot-flags-required");
  governor=configuredGovernor();assert(governor,"shared-budget-required");
  const rpc=helius("devnet");await requireCluster(rpc);const c=rpc.connection;
  const sdk=dardoInstructions(rpc),coder=sdk.program.coder.accounts,ix=(name,args,accounts)=>sdk.program.methods[name](...args).accountsStrict(accounts).instruction();
  phase="deployed-artifact";
  const elf=readFileSync(".dardo-data/gate6f-devnet-pilot/adaptive_perps.so");assert.equal(sha256(elf),expectedHash);
  const [exec,data]=await c.getMultipleAccountsInfo([program,programData],"finalized");
  const deployed=verifyDeployment(exec,data,elf,new PublicKey(APPROVED.upgrade));assert.equal(deployed.slot,529520419);
  async function snapshot(){
    readStage="finalized-market-accounts";
    const {context,value}=await c.getMultipleAccountsInfoAndContext([config,a.book,source,policy,lpPosition,owner,admin,new PublicKey(APPROVED.oracle),new PublicKey(APPROVED.keeper)],"finalized");
    readStage="finalized-market-validation";
    const decode=(name,i)=>{assert(value[i]?.owner.equals(program),"wrong-account-owner");return coder.decode(name,value[i].data);};
    const cfg=decode("globalConfig",0),book=decode("marketBook",1),src=decode("sourceConfig",2);
    assert(cfg.admin.equals(admin)&&cfg.riskAuthority.equals(riskAuthority)&&cfg.maxLeverage===100,"governance-mismatch");
    assert(book.market.equals(market)&&src.market.equals(market)&&src.pool.equals(pool)&&src.publisher.toBase58()===APPROVED.oracle&&src.version===1&&"mainnet" in src.network&&u(src.createdAt)===TCG_CREATED_AT&&src.sourceProgram.equals(AMM),"registration-mismatch");
    const lp=value[4]?decode("lpPosition",4):null;
    if(lp)assert(lp.owner.equals(owner)&&lp.market.equals(market),"lp-identity");
    for(const w of value.slice(5))assert(!w||(!w.executable&&w.owner.equals(SystemProgram.programId)&&w.data.length===0),"role-not-system-wallet");
    const p=decodeProfitPolicy(market,value[3]);
    readStage="confirmed-terminal-snapshot";
    const terminal=await readTerminal(c,null,context.slot,mint);
    readStage="cross-context-validation";
    assert.equal(terminal.market,market.toBase58());
    assert(terminal.capital===u(book.lpCapital)&&terminal.reserved===u(book.reserved)&&terminal.longOi===u(book.longOi)&&terminal.shortOi===u(book.shortOi)&&terminal.active===book.active,"market-state-changed");
    assert((!p&&!terminal.profitPolicy)||(p&&terminal.profitPolicy&&Object.keys(limits).every(k=>p[k]===terminal.profitPolicy[k])),"policy-state-changed");
    return {book,p,lp,terminal,balances:{deployer:value[5]?.lamports??0,admin:value[6]?.lamports??0,oracle:value[7]?.lamports??0,keeper:value[8]?.lamports??0}};
  }
  const flat=s=>assert(u(s.book.reserved)===0n&&u(s.book.totalLocked)===0n&&u(s.book.longOi)===0n&&u(s.book.shortOi)===0n,"market-not-flat");
  const report=s=>emit("TCG_STATE",{market:market.toBase58(),policy:s.p,capital:s.terminal.capital,active:s.terminal.active,cap:s.terminal.cap,oracle:s.terminal.oracle,balances:s.balances});
  async function send(label,instructions,roles){
    await requireCluster(rpc);
    const keys=roles.map(key),payer=keys[0];
    assert(payer.publicKey.equals(owner),"wrong-payer");
    const block=await c.getLatestBlockhash("confirmed");
    const tx=new VersionedTransaction(new TransactionMessage({payerKey:owner,recentBlockhash:block.blockhash,instructions}).compileToV0Message());
    const fee=(await c.getFeeForMessage(tx.message,"confirmed")).value;assert(fee!==null&&fee<=100000,"fee-limit");
    tx.sign(keys);
    assert(tx.serialize().length<=1232,"transaction-size-limit");
    const simulated=await c.simulateTransaction(tx,{sigVerify:true,commitment:"confirmed"});
    if(simulated.value.err){emit("SIMULATION_REJECTED",{label,error:simulated.value.err,logs:simulated.value.logs?.slice(-12)});throw Error("simulation-rejected");}
    const signature=anchor.utils.bytes.bs58.encode(tx.signatures[0]);
    emit("SUBMISSION_INTENT",{label,signature,lastValidBlockHeight:block.lastValidBlockHeight});
    const submitted=await c.sendRawTransaction(tx.serialize(),{maxRetries:0,preflightCommitment:"confirmed"});
    assert.equal(submitted,signature);
    for(let i=0;i<50;i++){
      const status=(await c.getSignatureStatuses([signature],{searchTransactionHistory:true})).value[0];
      assert(!status?.err,"transaction-rejected");
      if(status?.confirmationStatus==="finalized"){emit("FINALIZED",{label,signature,slot:status.slot});return;}
      await pause(1000);
    }
    throw Error("confirmation-pending-do-not-retry");
  }
  if(mode==="prepare"){
    phase="source-recheck";
    readStage="mainnet-web3-genesis";
    const main=helius("mainnet");await requireCluster(main);
    // mainnetRead has its own per-client genesis guard; the web3 check does not initialize it.
    readStage="mainnet-metered-genesis";
    const sourceRpc=mainnetRead(process.env.HELIUS_API_KEY,governor);
    await sourceRpc("getGenesisHash",[],1);
    readStage="source-fingerprint-before";
    const guard=compatibility(sourceRpc,JSON.parse(readFileSync(process.env.DARDO_SOURCE_PINS,"utf8")));
    await guard.check();
    readStage="canonical-mint-and-migration";
    const ownerInfo=await main.connection.getAccountInfo(mint,"finalized");
    assert(ownerInfo?.owner.equals(TOKEN_2022),"wrong-mint-program");
    const {expected,createdAt,sample}=await discover(sourceReader(main.connection),mint,TCG_MIGRATION,{standardOnly:true,baseProgram:TOKEN_2022});
    assert(expected.pool.equals(pool)&&createdAt===TCG_CREATED_AT&&sample.depth>=limits.minDepth&&sample.timestamp-createdAt>=limits.minAge,"source-screen");
    readStage="source-fingerprint-after";
    await guard.check();
    phase="fresh-registration-quote";readStage="market-absence-and-budget";
    const keys=[market,source,...Object.values(a),lpPosition,policy];
    const values=await c.getMultipleAccountsInfo(keys,"finalized");assert(values.every(x=>!x),"market-accounts-exist-use-status");
    const cfg=await c.getAccountInfo(config,"finalized");assert(cfg?.owner.equals(program),"config-owner");
    const governance=coder.decode("globalConfig",cfg.data);assert(governance.admin.equals(admin)&&governance.riskAuthority.equals(riskAuthority)&&governance.maxLeverage>=10,"governance-mismatch");
    const [adminBalance,payerBalance,oracleBalance,keeperBalance]=await Promise.all([admin,owner,new PublicKey(APPROVED.oracle),new PublicKey(APPROVED.keeper)].map(k=>c.getBalance(k,"finalized")));
    const adminRents=await Promise.all(["sourceConfig","marketBook","nativeVault","nativeVault","nativeVault","priceFeed"].map(n=>c.getMinimumBalanceForRentExemption(coder.size(n))));
    const adminRent=adminRents.reduce((sum,n)=>sum+n,await c.getMinimumBalanceForRentExemption(101));
    const payerRents=await Promise.all(["market","lpPosition"].map(n=>c.getMinimumBalanceForRentExemption(coder.size(n))));
    const payerRent=payerRents.reduce((sum,n)=>sum+n,0);
    const topups=[["oracle",Math.max(0,20000000-oracleBalance)],["keeper",Math.max(0,10000000-keeperBalance)]].filter(([,n])=>n>0);
    const topup=topups.reduce((sum,[,n])=>sum+n,0);
    assert(adminBalance>=adminRent+5000000&&payerBalance>=Number(target)+payerRent+topup+1000000+100000000,"insufficient-operating-headroom");
    const instructions=[
      ...topups.map(([role,lamports])=>SystemProgram.transfer({fromPubkey:owner,toPubkey:new PublicKey(APPROVED[role]),lamports})),
      await ix("proposeMarket",[mint,1],{config,market,proposer:owner,systemProgram:SystemProgram.programId}),
      await sdk.initializeLiveMarket(market,admin,riskAuthority,{maxLeverage:10,pool,sourceProgram:AMM,publisher:new PublicKey(APPROVED.oracle),createdAt,network:"mainnet"}),
      await sdk.initializeLp(market,owner),await sdk.changeLp(market,owner,"deposit",target,target),
      sdk.initializeProfitPolicy(market,admin,riskAuthority,limits)
    ];
    emit("TCG_PREPARE_QUOTE",{market:String(market),depth:sample.depth,capital:target,payerRent,adminRent,topups,limits,payerRemaining:payerBalance-Number(target)-payerRent-topup-1000000});
    await consent("PREPARE_TCG_DEVNET");
    phase="prepare";await send("register-fund-tcg",instructions,["deployer","admin","risk"]);
    const s=await stableSnapshot(snapshot);report(s);
    assert(samePolicy(s.p)&&!s.book.active&&s.book.terms.cap===0&&s.book.maxLeverage===10&&s.terminal.capital===target,"conversion-readback");
    emit("GATE6G_TCG_PREPARED");
  }else if(mode==="status"){report(await stableSnapshot(snapshot));
  }else{
    let s=await stableSnapshot(snapshot);report(s);
    flat(s);assert(samePolicy(s.p)&&s.terminal.secondaryPilot&&s.terminal.capital>=target&&!s.book.active,"unexpected-activation-state");
    await consent("ACTIVATE_TCG_DEVNET");
    phase="live-warmup";
    const deadline=Date.now()+900000;
    for(;;){
      s=await stableSnapshot(snapshot);report(s);
      assert(samePolicy(s.p)&&!s.book.active&&s.terminal.capital>=target,"activation-state-changed");flat(s);
      if(s.terminal.oracle.status==="Active"&&s.terminal.cap===10&&s.terminal.oracle.depth>=limits.minDepth&&s.terminal.oracle.age>=limits.minAge&&s.terminal.oracle.volatility<=limits.maxVolatility)break;
      assert(Date.now()<deadline,"warmup-or-10x-coherence-not-reached");
      emit("WARMUP_WAIT",{status:s.terminal.oracle.status,cap:s.terminal.cap,sequence:s.terminal.oracle.sequence,observed:s.terminal.oracle.observed,remainingSeconds:Math.max(0,Math.floor((deadline-Date.now())/1000))});
      await pause(10000);
    }
    phase="activate";await send("activate-tcg", [await ix("activateMarket",[],{config,book:a.book,lpVault:a.lpVault,feed:a.feed,admin})],["deployer","admin"]);
    s=await stableSnapshot(snapshot);report(s);assert(s.book.active&&samePolicy(s.p),"activation-readback");
    emit("GATE6G_TCG_MARKET_ACTIVE",{currentCap:s.terminal.cap,oracleStatus:s.terminal.oracle.status,requiresWalletRoundTrip:true});
  }
}catch(e){emit("ACTIVATION_BLOCKED",{phase,stage:readStage,reason:category(e),rpcCode:rpcCode(e)});process.exitCode=1;}
finally{if(governor){emit("USAGE_ESTIMATE",{remaining:governor.status().remaining});governor.close();}}
