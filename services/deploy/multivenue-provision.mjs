// Exact unsigned V4 provisioning instructions; no signer or submission.
import {BN,Program} from "@coral-xyz/anchor";
import {PublicKey,SystemProgram,Transaction,VersionedTransaction,PACKET_DATA_SIZE} from "@solana/web3.js";
import {candidateMultivenueCoder} from "../hybrid/snapshot.mjs";
import {candidateScope,sha256} from "../hybrid/multivenue-oracle-policy.mjs";
import {HYBRID_PROGRAM_ID,hybridMarketAccounts} from "../../packages/sdk/hybrid.ts";
import {APPROVED} from "./manifest.mjs";
const req=(x,m)=>{if(!x)throw Error(m)},bn=x=>new BN(String(x));
const WSOL=new PublicKey("So11111111111111111111111111111111111111112"),admin=new PublicKey(APPROVED.admin),riskAuthority=new PublicKey(APPROVED.risk),publisher=new PublicKey(APPROVED.oracle);
const pd=(name,...keys)=>PublicKey.findProgramAddressSync([Buffer.from(name),...keys.map(k=>k instanceof PublicKey?k.toBuffer():k)],HYBRID_PROGRAM_ID)[0];
export function marketAddresses(mint){
 const market=pd("market",new PublicKey(mint),WSOL,Buffer.from([1,0])),a=hybridMarketAccounts(market,"live");
 return {market,...a,source:pd("source-config",market),lpVault:pd("lp-vault",market),legacyMargin:pd("margin-vault",market),feeVault:pd("fee-vault",market)};
}
export function proposeTestLimits(capital,floor,observedDepth){
 req(typeof capital==="bigint"&&typeof floor==="bigint"&&typeof observedDepth==="bigint"&&capital>floor&&observedDepth>=1000000000n,"Insufficient test capacity");
 const min=(a,b)=>a<b?a:b,reserve=min(min((capital-floor)/2n,capital*4000n/10000n),500000000n),notional=min(observedDepth/2n,5000000000n);
 req(reserve>0n&&notional>=1000000000n,"Insufficient proposed capacity");
 return {maxPositionNotional:notional,maxPositionReserve:reserve,maxTotalReserved:reserve,maxGrossOi:notional*2n,maxSkew:notional*2n,maxLeverage:100,minDepth:1000000000n,minAge:2592000n,maxVolatilityBps:25,utilizationBps:4000,stressPositionNotional:notional,stressGrossOi:notional*2n};
}
export async function buildMarketProvision({idlBytes,mint,createdAt,limits,evidenceHash,expiresAtSlot,blockhash}){
 candidateMultivenueCoder(idlBytes);
 const known=candidateScope.find(x=>x.mint===mint);
 req(known&&typeof createdAt==="bigint"&&createdAt>0n&&/^[a-f0-9]{64}$/.test(evidenceHash)&&!/^0+$/.test(evidenceHash)&&typeof expiresAtSlot==="bigint"&&expiresAtSlot>0n,"Explicit market policy identity required");
 const program=new Program(JSON.parse(idlBytes.toString()),{}),a=marketAddresses(mint),{market,config,master,bucket,book,feed,policy,source,lpVault,legacyMargin,feeVault}=a;
 const pool=new PublicKey(known.pool),sourceProgram=new PublicKey(known.program),systemProgram=SystemProgram.programId,gov={config,master,admin,riskAuthority,systemProgram};
 const ceilings=Object.fromEntries(["maxPositionNotional","maxPositionReserve","maxTotalReserved","maxGrossOi","maxSkew"].map(k=>[k,bn(limits[k])]));
 ceilings.maxLeverage=100;
 const initial={...ceilings,maxLeverage:10,minDepth:bn(limits.minDepth),minAge:bn(21600),maxVolatilityBps:300,utilizationBps:limits.utilizationBps};
 const final={...ceilings,minDepth:bn(limits.minDepth),minAge:bn(limits.minAge),maxVolatilityBps:limits.maxVolatilityBps,utilizationBps:limits.utilizationBps};
 const propose=await program.methods.proposeMarket(new PublicKey(mint),1).accountsStrict({config,market,proposer:admin,systemProgram}).instruction();
 const initialize=await program.methods.initializeLiveMarket(10,pool,sourceProgram,publisher,bn(createdAt),{mainnet:{}}).accountsStrict({config,market,book,lpVault,marginVault:legacyMargin,feeVault,source,feed,admin,riskAuthority,systemProgram}).instruction();
 const initBucket=await program.methods.initializeHybridBucket(ceilings).accountsStrict({...gov,market,bucket}).instruction();
 const activate=await program.methods.activateHybridBucket(initial).accountsStrict({...gov,bucket,book,feed,policy}).instruction();
 const authorize=await program.methods.authorizeHybridSingleSource(Array(32).fill(0),bn(0),Array.from(Buffer.from(evidenceHash,"hex")),final,bn(limits.stressPositionNotional),bn(limits.stressGrossOi),bn(expiresAtSlot)).accountsStrict({...gov,bucket,policy,market,book,source,feed}).instruction();
 return [{phase:"initialize-inactive-market",ix:[propose,initialize,initBucket]},{phase:"activate-after-authenticated-warmup",ix:[activate]},{phase:"authorize-100x-after-explicit-risk-approval",ix:[authorize]}].map(g=>{
  const tx=new Transaction({feePayer:admin,recentBlockhash:blockhash}).add(...g.ix),message=tx.compileMessage(),wire=new VersionedTransaction(message).serialize();
  req(message.header.numRequiredSignatures===2&&message.accountKeys[0].equals(admin)&&message.accountKeys[1].equals(riskAuthority)&&wire.length<=PACKET_DATA_SIZE,"Provision packet or signer mismatch");
  const instructions=g.ix.map(i=>({program:String(i.programId),data:Buffer.from(i.data).toString("base64"),keys:i.keys.map(k=>({pubkey:String(k.pubkey),isSigner:k.isSigner,isWritable:k.isWritable}))}));
  return {phase:g.phase,packetBytes:wire.length,signers:[String(admin),String(riskAuthority)],instructionSha:sha256(JSON.stringify(instructions)),instructions,executionAuthorized:false};
 });
}
