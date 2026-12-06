import {readClockBatch} from "./clock-batch.mjs";
import {multivenueSourceAllowed} from "./multivenue-scope.mjs";
// H4.1 read-only candidate. A trusted Devnet RPC and reviewed source pins
// are prerequisites, not claims of economic independence or deployment approval.
import {createHash} from "node:crypto";
import {Program} from "@coral-xyz/anchor";
import {PublicKey,SystemProgram,SYSVAR_CLOCK_PUBKEY} from "@solana/web3.js";
import {HYBRID_PROGRAM_ID,hybridMarketAccounts,hybridTraderAddress,hybridPositionAddress,hybridOrderAddress,hybridPairAddress,decodeFundedOrder} from "../../packages/sdk/hybrid.ts";
import {HYBRID_TERMS,pairEconomics} from "../../packages/sdk/hybrid-math.ts";
import {quote,PRICE_MAX} from "../../packages/sdk/quote.ts";
import {decodeRiskV2Tail,decodeSingleSourceTail,RISK_V2_IDL_SHA,RELEASE_SCALING_IDL_SHA,SINGLE_SOURCE_IDL_SHA,MULTIVENUE_ELF_SHA,MULTIVENUE_IDL_SHA} from "../../packages/sdk/hybrid-risk-v2.ts";
export const CANDIDATE_IDL_SHA="7fd1fbd75a58d0242017b70136778f0a7d4a49e2ef459997dca639172c9f8348";
const GENESIS="EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG",WSOL=new PublicKey("So11111111111111111111111111111111111111112"),SYSVAR=new PublicKey("Sysvar1111111111111111111111111111111111111"),TROLL=new PublicKey("5UUH9RTDiSpq6HKS6bp4NdU9PNJpXRXuiw6ShBTBhgH2");
const req=(v,m)=>{if(!v)throw Error(m)},b=x=>BigInt(x.toString()),eq=(a,b)=>a instanceof PublicKey&&a.equals(b),validKey=x=>x instanceof PublicKey&&!x.equals(PublicKey.default),min=(a,b)=>a<b?a:b,max=(a,b)=>a>b?a:b,abs=x=>x<0n?-x:x;
const pd=(name,...keys)=>PublicKey.findProgramAddressSync([Buffer.from(name),...keys.map(k=>k instanceof PublicKey?k.toBuffer():k)],HYBRID_PROGRAM_ID);
const le=n=>{const d=Buffer.alloc(8);d.writeBigUInt64LE(n);return d;};
const sum=xs=>xs.reduce((a,x)=>a+x,0n);
const SIZE=Object.freeze({globalConfig:74,market:107,marketBook:153,hybridMasterVault:66,hybridMarginVault:49,hybridTreasury:49,hybridMarketBucket:147,hybridRiskPolicy:102,hybridTrader:81,sourceConfig:147,dualSourceConfig:211,priceFeed:2256,dualPriceFeed:2288,hybridOrder:189,hybridPosition:170,hybridPair:245});
export const hybridRentSizes=Object.freeze([66,49,81,189,170,245]);
export function candidateCoder(idlBytes){
 req(createHash("sha256").update(idlBytes).digest("hex")===CANDIDATE_IDL_SHA,"Unreviewed hybrid IDL");
 const program=new Program(JSON.parse(idlBytes.toString()),{});
 req(program.programId.equals(HYBRID_PROGRAM_ID),"Wrong IDL program");return program.coder.accounts;
}
// Separate coder identity; existing deployed V1 reader remains strict.
const v2Coders=new WeakSet(),releaseCoders=new WeakSet(),singleCoders=new WeakSet(),multivenueCoders=new WeakSet();
export function candidateV2Coder(idlBytes){
 req(createHash("sha256").update(idlBytes).digest("hex")===RISK_V2_IDL_SHA,"Unreviewed V2 IDL");
 const program=new Program(JSON.parse(idlBytes.toString()),{});
 req(program.programId.equals(HYBRID_PROGRAM_ID),"Wrong V2 IDL program");
 const coder=program.coder.accounts;v2Coders.add(coder);return coder;
}
export function candidateReleaseCoder(idlBytes){
 req(createHash("sha256").update(idlBytes).digest("hex")===RELEASE_SCALING_IDL_SHA,"Unreviewed release IDL");
 const program=new Program(JSON.parse(idlBytes.toString()),{});
 req(program.programId.equals(HYBRID_PROGRAM_ID),"Wrong release IDL program");
 const coder=program.coder.accounts;v2Coders.add(coder);releaseCoders.add(coder);return coder;
}
export function candidateSingleSourceCoder(idlBytes){
 req(createHash("sha256").update(idlBytes).digest("hex")===SINGLE_SOURCE_IDL_SHA,"Unreviewed single-source IDL");
 const program=new Program(JSON.parse(idlBytes.toString()),{});
 req(program.programId.equals(HYBRID_PROGRAM_ID),"Wrong single-source IDL program");
 const coder=program.coder.accounts;v2Coders.add(coder);releaseCoders.add(coder);singleCoders.add(coder);return coder;
}
export function candidateMultivenueCoder(idlBytes){
 req(createHash("sha256").update(idlBytes).digest("hex")===MULTIVENUE_IDL_SHA,"Unreviewed multivenue IDL");
 const coder=candidateSingleSourceCoder(idlBytes);multivenueCoders.add(coder);return coder;
}
const lamports=info=>{req(info&&Number.isSafeInteger(info.lamports)&&info.lamports>=0,"Unsafe lamports");return BigInt(info.lamports);};
function decode(coder,kind,info){
 req(info&&eq(info.owner,HYBRID_PROGRAM_ID)&&!info.executable&&info.data.length===SIZE[kind],"Invalid "+kind+" account");
 return coder.decode(kind,Buffer.from(info.data));
}
function backing(info,liability,rents){
 const rent=rents.get(info.data.length);
 req(typeof rent==="bigint"&&rent>0n&&lamports(info)>=rent+liability,"Unbacked account");
 return lamports(info)-rent;
}
function toLimits(x){
 return {maxPositionNotional:b(x.maxPositionNotional),maxPositionReserve:b(x.maxPositionReserve),maxTotalReserved:b(x.maxTotalReserved),maxGrossOi:b(x.maxGrossOi),maxSkew:b(x.maxSkew),maxLeverage:x.maxLeverage,
 ...(x.minDepth!==undefined?{minDepth:b(x.minDepth),minAge:b(x.minAge),maxVolatilityBps:x.maxVolatilityBps,utilizationBps:x.utilizationBps}:{})};
}
function validLimits(p){
 return p.maxPositionReserve>0n&&p.maxPositionReserve<=p.maxTotalReserved&&p.maxPositionNotional>0n&&p.maxPositionNotional<=1000000000000000n&&p.maxPositionNotional<=p.maxGrossOi&&p.maxSkew>0n&&p.maxSkew<=p.maxGrossOi&&Number.isInteger(p.maxLeverage)&&p.maxLeverage>=1&&p.maxLeverage<=100;
}
const markOf=x=>b(x.markLo)|(b(x.markHi)<<64n);
const deviation=(x,y)=>y>0n?min(65535n,(abs(x-y)*10000n+y-1n)/y):65535n;
export function assessHybridFeed(f,now){
 const mark=markOf(f.latest),sequence=b(f.latest.sequence),age=now-b(f.sourceCreatedAt),observed=b(f.latest.timestamp),depth=b(f.depth);
 const result={mark,sequence,age,depth,volatility:0n,spotFast:65535n,fastSlow:65535n,status:"Halted"};
 if(!sequence)return {...result,status:"Warmup"};
 if([observed,b(f.receivedAt)].some(t=>t>now||now-t>15n))return {...result,status:"Stale"};
 if(f.sourceValid!==1||f.status>2||age<0n||!depth||!b(f.sourceSlot)||mark<1n||mark>PRICE_MAX||f.len<1||f.len>64||f.head>=64)return result;
 const samples=Array.from({length:f.len},(_,i)=>f.history[(f.head+64-f.len+i)%64]);
 for(let i=0;i<samples.length;i++){
  const x=samples[i],t=b(x.timestamp),p=markOf(x);
  if(p<1n||p>PRICE_MAX||t>now||(i>0&&(t-b(samples[i-1].timestamp)<5n||t-b(samples[i-1].timestamp)>10n||b(x.sequence)!==b(samples[i-1].sequence)+1n)))return result;
 }
 const last=samples.at(-1);if(markOf(last)!==mark||b(last.sequence)!==sequence||b(last.timestamp)!==observed)return result;
 const slowStart=now-300n,fastStart=now-30n;
 if(f.status===0||b(samples[0].timestamp)>slowStart)return {...result,status:"Warmup"};
 let fast=0n,slow=0n,volatility=BigInt(f.reportedVolatilityBps);
 for(let i=0;i<samples.length;i++){
  const x=samples[i],start=b(x.timestamp),next=samples[i+1],end=next?b(next.timestamp):now,p=markOf(x);
  if(next&&end>=slowStart)volatility=max(volatility,deviation(markOf(next),p));
  fast+=p*max(0n,end-max(start,fastStart));slow+=p*max(0n,end-max(start,slowStart));
 }
 const spotFast=deviation(mark,fast/30n),fastSlow=deviation(fast/30n,slow/300n);
 const status=spotFast>300n||fastSlow>400n?"Halted":spotFast>100n||fastSlow>200n||f.status===2?"Reduce only":"Active";
 return {...result,volatility,spotFast,fastSlow,status};
}
function pinSource(x,pin,market){
 req(pin&&eq(x.market,market)&&eq(x.pool,pin.pool)&&eq(x.sourceProgram,pin.program)&&eq(x.publisher,pin.publisher)&&b(x.createdAt)===pin.createdAt&&validKey(pin.pool)&&validKey(pin.program)&&validKey(pin.publisher),"Source pin mismatch");
}
function pairTerms(t){
 req(t.makerSide&&("long" in t.makerSide||"short" in t.makerSide),"Invalid pair side");
 return {nonce:b(t.nonce),makerSide:"long" in t.makerSide?"long":"short",makerMargin:b(t.makerMargin),makerLeverage:t.makerLeverage,takerMargin:b(t.takerMargin),takerLeverage:t.takerLeverage,makerCap:b(t.makerCap),takerCap:b(t.takerCap),limitPrice:b(t.limitPrice),expiresAtSlot:b(t.expiresAtSlot),atomicCloseConsent:t.atomicCloseConsent};
}
// Caller supplies discovered addresses. Every record is reread in the SAME
// batch as the clock, market, oracle, vaults and owner nonce.
export async function readHybridSnapshot({connection,coder,rents,registry,owner=null,orders=[],positions=[],pairs=[],minContextSlot}){
 req(await connection.getGenesisHash()===GENESIS,"Not Devnet");
 req(registry&&["live","dual"].includes(registry.mode)&&validKey(registry.mint)&&!registry.mint.equals(WSOL),"Unreviewed market");
 const [market,marketBump]=pd("market",registry.mint,WSOL,Buffer.from([1,0])),mode=registry.mode,a=hybridMarketAccounts(market,mode);
 const [sourceKey]=pd("source-config",market),[secondKey]=pd("dual-source",market);
 const requests=[["market",market],["config",a.config],["book",a.book],["master",a.master],["margin",a.marginVault],["treasury",a.treasury],["bucket",a.bucket],["policy",a.policy],["source",sourceKey],["feed",a.feed],["clock",SYSVAR_CLOCK_PUBKEY]];
 if(mode==="dual")requests.push(["secondary",secondKey]);
 if(owner){req(validKey(owner),"Invalid owner");requests.push(["wallet",owner],["trader",hybridTraderAddress(owner)]);}
 for(const [kind,keys] of [["order",orders],["position",positions],["pair",pairs]]){
  req(Array.isArray(keys)&&keys.length<=24,"Candidate scan bound");
  for(const key of keys){req(validKey(key),"Invalid candidate address");requests.push([kind+":"+key.toBase58(),key]);}
 }
 req(requests.length<=90&&new Set(requests.map(x=>x[1].toBase58())).size===requests.length,"Duplicate or excessive snapshot accounts");
 const keys=requests.map(x=>x[1]);
 const {context,value}=multivenueCoders.has(coder)?await readClockBatch(connection,keys,{commitment:"confirmed",minContextSlot,clockIndex:requests.findIndex(x=>x[0]==="clock")}):await connection.getMultipleAccountsInfoAndContext(keys,{commitment:"confirmed",minContextSlot});
 req(Number.isSafeInteger(context.slot)&&context.slot>=0&&(minContextSlot===undefined||context.slot>=minContextSlot)&&value.length===requests.length,"Inconsistent RPC context");
 const rows=new Map(requests.map(([name],i)=>[name,value[i]])),get=(name,kind)=>decode(coder,kind,rows.get(name));
 const config=get("config","globalConfig"),m=get("market","market"),book=get("book","marketBook"),v=get("master","hybridMasterVault"),margin=get("margin","hybridMarginVault"),treasury=get("treasury","hybridTreasury"),bucket=get("bucket","hybridMarketBucket");
 const v2=v2Coders.has(coder),release=releaseCoders.has(coder),singleRevision=singleCoders.has(coder),multivenue=multivenueCoders.has(coder),policyInfo=rows.get("policy");
 const single=singleRevision&&registry.singleSource===true;
 req(!registry.singleSource||single,"Single-source revision required");
 if(v2)req(policyInfo&&eq(policyInfo.owner,HYBRID_PROGRAM_ID)&&!policyInfo.executable&&policyInfo.data.length===166,"Invalid V2 policy account");
 const policy=v2?coder.decode("hybridRiskPolicy",Buffer.from(policyInfo.data).subarray(0,102)):get("policy","hybridRiskPolicy");
 req(config.bump===pd("config")[1]&&config.maxLeverage>=1&&config.maxLeverage<=100&&m.bump===marketBump&&m.version===1&&eq(m.config,a.config)&&eq(m.baseMint,registry.mint)&&eq(book.market,market)&&eq(book.config,a.config)&&book.terms.cap===255&&!book.active&&[book.reserved,book.totalLocked,book.longOi,book.shortOi].every(x=>b(x)===0n),"Legacy route not exclusively retired");
 req(v.version===1&&v.bump===pd("hybrid-master",a.config)[1]&&eq(v.config,a.config)&&eq(margin.master,a.master)&&margin.bump===pd("hybrid-margin",a.master)[1]&&eq(treasury.master,a.master)&&treasury.bump===pd("hybrid-treasury",a.master)[1]&&eq(bucket.master,a.master)&&eq(bucket.market,market)&&bucket.bump===pd("hybrid-bucket",a.master,market)[1]&&eq(policy.bucket,a.bucket)&&policy.bump===pd("hybrid-policy",a.bucket)[1],"Wrong hybrid identity");
 const capital=b(v.capital),reserved=b(v.reserved),floor=b(v.protectedFloor),bucketReserved=b(bucket.reserved),longOi=b(bucket.longOi),shortOi=b(bucket.shortOi),paired=b(bucket.pairedNotional),locked=b(margin.locked);
 req(floor>0n&&capital>=reserved+floor&&bucketReserved<=reserved&&paired<=longOi&&paired<=shortOi,"Invalid vault counters");
 backing(rows.get("master"),capital,rents);backing(rows.get("margin"),locked,rents);backing(rows.get("treasury"),b(treasury.accrued),rents);
 const limits=toLimits(policy.limits),ceilings=toLimits(bucket.limits);
 req(validLimits(limits)&&validLimits(ceilings)&&Object.keys(ceilings).every(k=>limits[k]<=ceilings[k])&&limits.minDepth>0n&&limits.minAge>=3600n&&limits.maxVolatilityBps>=0&&limits.maxVolatilityBps<=500&&limits.utilizationBps>=1&&limits.utilizationBps<=6000&&limits.maxLeverage<=Math.min(config.maxLeverage,single?ceilings.maxLeverage:book.maxLeverage),"Invalid hybrid policy");
 const clock=rows.get("clock");req(clock&&eq(clock.owner,SYSVAR)&&!clock.executable&&clock.data.length===40,"Invalid Clock");
 const slot=Buffer.from(clock.data).readBigUInt64LE(0),now=Buffer.from(clock.data).readBigInt64LE(32);
 req(slot<=BigInt(context.slot)&&BigInt(context.slot)-slot<=32n&&now>0n,"Invalid clock context");
 const source=get("source","sourceConfig");pinSource(source,registry.primary,market);
 req(source.version===1&&"mainnet" in source.network,"Wrong source network/version");
 const pilot=registry.pilot===true;
 req(!v2||(pilot&&registry.mint.equals(TROLL)&&mode==="live")||(release&&!pilot&&!registry.mint.equals(TROLL)&&(mode==="dual"&&!single||mode==="live"&&single)),"V2 source scope");
 const rawRisk=v2?(single?decodeSingleSourceTail:decodeRiskV2Tail)(policyInfo.data,limits,slot):null;
 if(single){
  const pump=new PublicKey("6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P"),amm=new PublicKey("pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA");
  const creator=PublicKey.findProgramAddressSync([Buffer.from("pool-authority"),registry.mint.toBuffer()],pump)[0];
  const pool=PublicKey.findProgramAddressSync([Buffer.from("pool"),Buffer.alloc(2),creator.toBuffer(),registry.mint.toBuffer(),WSOL.toBuffer()],amm)[0];
  req(!pilot&&mode==="live"&&!registry.mint.equals(TROLL)&&(multivenue?multivenueSourceAllowed(registry.mint,source.pool,source.sourceProgram):eq(source.pool,pool)&&eq(source.sourceProgram,amm))&&[25,50,100].includes(limits.maxLeverage),"Single-source policy identity");
 }
 req(pilot?(registry.mint.equals(TROLL)&&mode==="live"&&book.maxLeverage===100):mode==="dual"?book.maxLeverage>10:book.maxLeverage<=10,"Wrong source mode");
 if(pilot)req(limits.maxPositionNotional<=100000000000n&&limits.maxGrossOi<=100000000000n&&limits.maxSkew<=100000000000n&&limits.maxTotalReserved<=10000000000n&&limits.minDepth>=10000000000n&&limits.minAge>=2592000n&&limits.maxVolatilityBps<=25&&limits.utilizationBps<=4000,"Pilot limits");
 let feed,created=b(source.createdAt),publishers=[source.publisher];
 if(mode==="dual"){
  const dual=get("feed","dualPriceFeed"),secondary=get("secondary","dualSourceConfig");feed=dual.inner;
  pinSource(secondary,registry.secondary,market);
  req(eq(secondary.primary,sourceKey)&&eq(dual.secondaryPublisher,secondary.publisher)&&!eq(secondary.publisher,source.publisher)&&!eq(secondary.pool,source.pool)&&!eq(secondary.sourceProgram,source.sourceProgram)&&secondary.maxLeverage===book.maxLeverage&&secondary.maxDisagreementBps>=1&&secondary.maxDisagreementBps<=10&&Buffer.from(secondary.evidenceHash).toString("hex")===registry.secondary.evidenceHash&&/^[0-9a-f]{64}$/.test(registry.secondary.evidenceHash)&&!/^0+$/.test(registry.secondary.evidenceHash),"Dual source pin mismatch");
  created=max(created,b(secondary.createdAt));publishers.push(secondary.publisher);
 }else feed=get("feed","priceFeed");
 req(eq(feed.market,market)&&eq(feed.source,sourceKey)&&eq(feed.publisher,source.publisher)&&b(feed.sourceCreatedAt)===created,"Wrong feed identity");
 const oracle=assessHybridFeed(feed,now);
 // Diagnostic only: do not change feed assessment or economic admission.
 const history=multivenue&&Number.isInteger(feed.len)&&feed.len>=1&&feed.len<=64&&Number.isInteger(feed.head)&&feed.head>=0&&feed.head<64?Array.from({length:feed.len},(_,i)=>feed.history[(feed.head+64-feed.len+i)%64]):null;
 const feedHistory=history?{samples:history.length,spanSeconds:String(b(history.at(-1).timestamp)-b(history[0].timestamp)),oldestAgeSeconds:String(now-b(history[0].timestamp)),latestAgeSeconds:String(now-b(history.at(-1).timestamp)),maxGapSeconds:String(history.slice(1).reduce((largest,x,i)=>max(largest,b(x.timestamp)-b(history[i].timestamp)),0n)),feedStatus:feed.status}:null;
 const sourceCap=mode==="dual"?book.maxLeverage:single?oracle.status==="Active"&&oracle.spotFast<=25n&&oracle.fastSlow<=40n?100:10:pilot&&oracle.status==="Active"&&oracle.volatility<=25n&&oracle.spotFast<=10n&&oracle.fastSlow<=20n?100:10;
 const riskV2=single?Object.freeze({...rawRisk,approvedStressPositionNotional:rawRisk.stressPositionNotional,approvedStressGrossOi:rawRisk.stressGrossOi,stressPositionNotional:min(rawRisk.stressPositionNotional,oracle.depth),stressGrossOi:min(rawRisk.stressGrossOi,2n*oracle.depth)}):rawRisk;
 let walletSol=null,traderNonce=null;
 if(owner){
  const wallet=rows.get("wallet"),trader=rows.get("trader");
  if(wallet)req(eq(wallet.owner,SystemProgram.programId)&&!wallet.executable&&wallet.data.length===0,"Invalid wallet");
  walletSol=wallet?lamports(wallet):0n;
  if(trader){const t=decode(coder,"hybridTrader",trader);req(eq(t.owner,owner)&&eq(t.master,a.master)&&t.bump===pd("hybrid-trader",a.master,owner)[1],"Wrong trader identity");traderNonce=b(t.nextNonce);backing(trader,0n,rents);}
 }
 const readRows=(kind,keys,fn)=>keys.flatMap(address=>{const info=rows.get(kind+":"+address.toBase58());return info?[fn(address,info)]:[];});
 const funded=readRows("order",orders,(address,info)=>decodeFundedOrder(market,address,info,rents.get(SIZE.hybridOrder)));
 const open=readRows("position",positions,(address,info)=>{
  const p=decode(coder,"hybridPosition",info),nonce=b(p.nonce),side=p.side&&"long" in p.side?"long":p.side&&"short" in p.side?"short":null;
  const terms={cap:b(p.terms.cap),openBps:b(p.terms.openBps),closeBps:b(p.terms.closeBps),koBps:b(p.terms.koBps),rewardCap:b(p.terms.rewardCap)};
  req(eq(p.bucket,a.bucket)&&eq(p.trader,hybridTraderAddress(p.owner))&&eq(address,hybridPositionAddress(p.owner,nonce))&&p.bump===pd("hybrid-position",p.trader,le(nonce))[1]&&Object.keys(HYBRID_TERMS).every(k=>terms[k]===HYBRID_TERMS[k]),"Invalid position identity/terms");
  const result={address,owner:p.owner,nonce,side,margin:b(p.margin),leverage:p.leverage,entry:b(p.entry),notional:b(p.notional),reserve:b(p.reserve)};
  const q=quote({...result,leverage:BigInt(result.leverage),mark:result.entry,terms,permissionless:false,profitReserve:result.reserve});
  req(q.notional===result.notional&&result.margin>=10000000n,"Invalid position economics");backing(info,0n,rents);return result;
 });
 const matched=readRows("pair",pairs,(address,info)=>{
  const p=decode(coder,"hybridPair",info),nonce=b(p.takerNonce),terms=pairTerms(p.terms),entry=b(p.entry),q=pairEconomics(terms,entry);
  req(eq(p.bucket,a.bucket)&&!eq(p.maker,p.taker)&&eq(p.order,hybridOrderAddress(p.maker,terms.nonce))&&eq(address,hybridPairAddress(p.order,p.taker,nonce))&&p.bump===pd("hybrid-pair",p.order,p.taker,le(nonce))[1]&&b(p.notional)===q.notional&&b(p.fee)===q.fee,"Invalid pair identity/economics");backing(info,0n,rents);
  return {address,order:p.order,maker:p.maker,taker:p.taker,nonce,terms,entry,notional:q.notional};
 });
 req(sum(open.map(p=>p.reserve))<=bucketReserved&&sum(matched.map(p=>p.notional))<=paired&&sum(open.map(p=>p.margin))+sum(matched.map(p=>p.terms.makerMargin+p.terms.takerMargin))<=locked,"Candidate liabilities exceed ledger");
 for(const side of ["long","short"])req(sum(open.filter(p=>p.side===side).map(p=>p.notional))+sum(matched.map(p=>p.notional))<=(side==="long"?longOi:shortOi),"Candidate OI exceeds ledger");
 return {market,mode,owner,context:context.slot,slot,now,active:bucket.active,oracle,...(multivenue?{feedHistory}:{}),sourceCap,publishers,...(v2?{riskV2}:{}),...(release?{releaseRevision:multivenue?MULTIVENUE_ELF_SHA:singleRevision?SINGLE_SOURCE_IDL_SHA:RELEASE_SCALING_IDL_SHA}:{}),...(single?{legacyBookCap:book.maxLeverage}:{}),globalCap:config.maxLeverage,bookCap:single?ceilings.maxLeverage:book.maxLeverage,limits,capital,reserved,floor,bucketReserved,longOi,shortOi,paired,locked,walletSol,traderNonce,orders:funded,positions:open,pairs:matched,rents,executionAuthorized:false};
}

// Discovery is advisory, never the source of financial account data. Bound
// the private-pilot market set. A larger market needs a paginated/event index,
// not silent truncation that could starve keeper settlements.
export async function discoverHybridCandidates({connection,coder,registry,minContextSlot}){
 req(await connection.getGenesisHash()===GENESIS,"Not Devnet");
 req(registry&&["live","dual"].includes(registry.mode)&&validKey(registry.mint)&&!registry.mint.equals(WSOL),"Unreviewed market");
 const [market]=pd("market",registry.mint,WSOL,Buffer.from([1,0])),{bucket}=hybridMarketAccounts(market,registry.mode);
 const kinds=[["orders","hybridOrder"],["positions","hybridPosition"],["pairs","hybridPair"]];
 const scans=await Promise.all(kinds.map(async ([key,kind])=>{
  const result=await connection.getProgramAccounts(HYBRID_PROGRAM_ID,{commitment:"confirmed",withContext:true,minContextSlot,
    dataSlice:{offset:0,length:0},filters:[{dataSize:SIZE[kind]},{memcmp:coder.memcmp(kind)},{memcmp:{offset:8,bytes:bucket.toBase58()}}]});
  req(Number.isSafeInteger(result.context.slot)&&result.context.slot>=0&&(minContextSlot===undefined||result.context.slot>=minContextSlot)&&Array.isArray(result.value)&&result.value.length<=24,"Candidate scan bound");
  const keys=result.value.map(x=>x.pubkey);
  req(keys.every(validKey)&&new Set(keys.map(x=>x.toBase58())).size===keys.length,"Invalid discovery");
  return {key,keys,slot:result.context.slot};
 }));
 return {...Object.fromEntries(scans.map(x=>[x.key,x.keys])),minContextSlot:Math.max(...scans.map(x=>x.slot)),complete:false};
}
