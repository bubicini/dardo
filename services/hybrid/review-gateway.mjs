// H4.2a server-side review boundary. Deliberately no submission method,
// no public HTTP endpoint, no private keys, no environment-based auto-enable.
import {createHash,createPublicKey,randomBytes,verify} from "node:crypto";
import {matchesReviewedWalletMessage} from "./v4-wallet-message.mjs";
import {PublicKey,ComputeBudgetProgram,Transaction,VersionedTransaction,PACKET_DATA_SIZE} from "@solana/web3.js";
import {HYBRID_PROGRAM_ID,hybridPairAddress} from "../../packages/sdk/hybrid.ts";
import {splitPair} from "../../packages/sdk/hybrid-math.ts";
import {U64_MAX,PRICE_MAX} from "../../packages/sdk/quote.ts";
import {reviewHybridOpening,reviewHybridLifecycle,reviewHybridOpeningV2,reviewHybridLifecycleV2} from "./admission.mjs";
import {RISK_V2_ELF_SHA,RISK_V2_IDL_SHA,RELEASE_SCALING_ELF_SHA,RELEASE_SCALING_IDL_SHA,SINGLE_SOURCE_ELF_SHA,SINGLE_SOURCE_IDL_SHA,MULTIVENUE_ELF_SHA,MULTIVENUE_IDL_SHA} from "../../packages/sdk/hybrid-risk-v2.ts";
export const HYBRID_ELF_SHA="ef34d7b211126a366d60c3dd0df8f62aeb4b6f82c7d658e82f93fd93ad6d1057";
const GENESIS="EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG";
const WSOL=new PublicKey("So11111111111111111111111111111111111111112");
const LOADER=new PublicKey("BPFLoaderUpgradeab1e11111111111111111111111");
const PROGRAM_DATA=PublicKey.findProgramAddressSync([HYBRID_PROGRAM_ID.toBytes()],LOADER)[0];
const req=(x,m)=>{if(!x)throw Error(m);};
const hash=d=>createHash("sha256").update(d).digest("hex");
const json=x=>JSON.stringify(x,(_,v)=>typeof v==="bigint"?v.toString():v);
const eq=(a,b)=>a instanceof PublicKey&&a.equals(b);
const safeSlot=n=>Number.isSafeInteger(n)&&n>=0;
const int=(v,max=U64_MAX)=>{req(typeof v==="string"&&/^(0|[1-9][0-9]{0,38})$/.test(v),"Invalid integer");const n=BigInt(v);req(n<=max,"Integer range");return n;};
const key=v=>{req(typeof v==="string"&&v.length>=32&&v.length<=44,"Invalid key");const k=new PublicKey(v);req(k.toBase58()===v&&!k.equals(PublicKey.default),"Invalid key");return k;};
const fields=(o,names)=>req(o&&typeof o==="object"&&!Array.isArray(o)&&Object.keys(o).length===names.length&&names.every(k=>Object.hasOwn(o,k)),"Invalid request fields");
const TTL=20_000,MAX_REVIEWS=64,COMPUTE_UNITS=400_000,FEE_BUDGET=20_000n;
const V4_WALLET_FEE_BUDGET=50_000n,V4_PRIORITY_MICROLAMPORTS=100_000;
// A future owner-approved manifest must pin the exact finalized deployment
// slot, authority, length and allocation capacity. No pin exists by default.
export async function verifyHybridDeployment(connection,pin,minContextSlot=0){return verifyDeployment(connection,pin,minContextSlot,HYBRID_ELF_SHA);}
export async function verifyHybridV2Deployment(connection,pin,minContextSlot=0){return verifyDeployment(connection,pin,minContextSlot,RISK_V2_ELF_SHA);}
export async function verifyHybridReleaseDeployment(connection,pin,minContextSlot=0){return verifyDeployment(connection,pin,minContextSlot,RELEASE_SCALING_ELF_SHA);}
export async function verifyHybridMultivenueDeployment(connection,pin,minContextSlot=0){return verifyDeployment(connection,pin,minContextSlot,MULTIVENUE_ELF_SHA);}
export async function verifyHybridSingleSourceDeployment(connection,pin,minContextSlot=0){return verifyDeployment(connection,pin,minContextSlot,SINGLE_SOURCE_ELF_SHA);}
async function verifyDeployment(connection,pin,minContextSlot,expectedElf){
 req(pin&&safeSlot(pin.slot)&&pin.slot>0&&safeSlot(pin.elfLength)&&pin.elfLength>0&&safeSlot(pin.capacity)&&pin.capacity>=pin.elfLength&&pin.capacity<=pin.elfLength+1048576&&pin.elfSha===expectedElf,"Unapproved deployment pin");
 const authority=key(pin.authority);
 req(await connection.getGenesisHash()===GENESIS,"Not Devnet");
 const {context,value}=await connection.getMultipleAccountsInfoAndContext([HYBRID_PROGRAM_ID,PROGRAM_DATA],{commitment:"finalized",minContextSlot});
 req(safeSlot(context.slot)&&context.slot>=minContextSlot&&context.slot>=pin.slot&&Array.isArray(value)&&value.length===2,"Deployment context");
 const [program,data]=value;
 req(program&&data&&eq(program.owner,LOADER)&&program.executable===true&&eq(data.owner,LOADER)&&data.executable===false,"Deployment loader");
 const p=Buffer.from(program.data),d=Buffer.from(data.data);
 req(p.length===36&&p.readUInt32LE(0)===2&&eq(new PublicKey(p.subarray(4)),PROGRAM_DATA),"ProgramData identity");
 req(d.length===45+pin.capacity&&d.readUInt32LE(0)===3&&d.readBigUInt64LE(4)===BigInt(pin.slot)&&d[12]===1&&eq(new PublicKey(d.subarray(13,45)),authority),"Deployment revision");
 req(hash(d.subarray(45,45+pin.elfLength))===expectedElf&&d.subarray(45+pin.elfLength).every(x=>x===0),"Deployment ELF mismatch");
 return {slot:pin.slot,context:context.slot,elfSha:expectedElf};
}
function normalize(body,release=false){
 const absolute=release&&Object.hasOwn(body,"vaultProfitReserve");
 fields(body,["owner","mint","side","margin","leverage","limitPrice","allowPair","allowVault",absolute?"vaultProfitReserve":"vaultProfitBps","minProfitCap","minMatchedNotional","maxTotalOpenFee"]);
 if(absolute)req(body.allowVault===true&&body.allowPair===false,"Absolute reserve requires vault-only route");
 req(["long","short"].includes(body.side)&&Number.isInteger(body.leverage)&&body.leverage>=1&&body.leverage<=100&&typeof body.allowPair==="boolean"&&typeof body.allowVault==="boolean"&&(body.allowPair||body.allowVault),"Invalid route terms");
 const margin=int(body.margin),limitPrice=int(body.limitPrice,PRICE_MAX),vaultProfitBps=absolute?null:int(body.vaultProfitBps,10000n),vaultProfitReserve=absolute?int(body.vaultProfitReserve):null;
 req(margin>=10000000n&&limitPrice>0n&&(!body.allowVault||(absolute?vaultProfitReserve>0n:vaultProfitBps>0n)),"Invalid route size");
 return Object.freeze({owner:key(body.owner),mint:key(body.mint),side:body.side,margin,leverage:body.leverage,limitPrice,
  allowPair:body.allowPair,allowVault:body.allowVault,vaultProfitBps,vaultProfitReserve,minProfitCap:int(body.minProfitCap),minMatchedNotional:int(body.minMatchedNotional),maxTotalOpenFee:int(body.maxTotalOpenFee)});
}
function normalizeLifecycle(body){
 const base=["action","owner","mint"];
 const owner=key(body.owner),mint=key(body.mint),action=body.action;
 if(action==="cancel-order"){
  fields(body,[...base,"address"]);
  return Object.freeze({action,owner,mint,address:key(body.address)});
 }
 if(action==="close-position"||action==="close-pair"){
  fields(body,[...base,"address","minPayout",...(action==="close-pair"?["acceptCoClose"]:[])]);
  req(action!=="close-pair"||body.acceptCoClose===true,"Explicit atomic co-close consent");
  return Object.freeze({action,owner,mint,address:key(body.address),minPayout:int(body.minPayout),acceptCoClose:body.acceptCoClose===true});
 }
 req(action==="place-order","Unknown lifecycle action");
 fields(body,[...base,"side","makerMargin","makerLeverage","takerMargin","takerLeverage","makerCap","takerCap","limitPrice","validForSlots","maxOpenFee","acceptCoClose"]);
 req(body.acceptCoClose===true&&["long","short"].includes(body.side)&&[body.makerLeverage,body.takerLeverage].every(v=>Number.isInteger(v)&&v>=1&&v<=100)&&Number.isInteger(body.validForSlots)&&body.validForSlots>=1&&body.validForSlots<=128,"Invalid maker terms");
 return Object.freeze({action,owner,mint,side:body.side,makerMargin:int(body.makerMargin),makerLeverage:body.makerLeverage,takerMargin:int(body.takerMargin),takerLeverage:body.takerLeverage,makerCap:int(body.makerCap),takerCap:int(body.takerCap),limitPrice:int(body.limitPrice,PRICE_MAX),validForSlots:body.validForSlots,maxOpenFee:int(body.maxOpenFee)});
}
function intentFor(s,r){
 if(r.action==="cancel-order")return {};
 if(r.action==="place-order")return {nonce:s.traderNonce??0n,expiresAtSlot:s.slot+BigInt(r.validForSlots)};
 if(r.action)return {sequence:s.oracle.sequence,expiresAtSlot:s.slot+64n};
 return {nonce:s.traderNonce??0n,sequence:s.oracle.sequence,expiresAtSlot:s.slot+64n,limitPrice:r.limitPrice,maxOpenFee:r.maxTotalOpenFee};
}
function planFor(s,r,intent,v2,feeBudget=FEE_BUDGET){
 const lifecycle=v2?reviewHybridLifecycleV2:reviewHybridLifecycle,opening=v2?reviewHybridOpeningV2:reviewHybridOpening;
 return r.action?lifecycle(s,r,intent,{networkFeeBudget:feeBudget}):opening(s,requestFor(r,intent),{networkFeeBudget:feeBudget});
}
function descriptionFor(s,r,plan,intent,v2,release=false){
 const description=r.action?plan.description:describe(s,r,plan,intent);
 if(!v2)return description;
 // Bind exact policy identity and economic ceilings on admissions, never
 // mistake a locally reviewed digest for source independence or approval.
 const opens=!r.action||r.action==="place-order";
 return {...description,policyVersion:2,elfSha:release===4?MULTIVENUE_ELF_SHA:release===3?SINGLE_SOURCE_ELF_SHA:release?RELEASE_SCALING_ELF_SHA:RISK_V2_ELF_SHA,idlSha:release===4?MULTIVENUE_IDL_SHA:release===3?SINGLE_SOURCE_IDL_SHA:release?RELEASE_SCALING_IDL_SHA:RISK_V2_IDL_SHA,
  ...((release===3||release===4)?{sourcePolicy:s.riskV2.sourcePolicy??"original"}:{}),
  ...(opens?{riskPolicy:{evidenceHash:s.riskV2.evidenceHash,stressPositionNotional:s.riskV2.stressPositionNotional,stressGrossOi:s.riskV2.stressGrossOi,expiresAtSlot:s.riskV2.expiresAtSlot,limits:s.limits,sourceCap:s.sourceCap,...(s.riskV2.sourcePolicy==="single"?{approvedStressPositionNotional:s.riskV2.approvedStressPositionNotional,approvedStressGrossOi:s.riskV2.approvedStressGrossOi}: {})}}:{}),
  executionAuthorized:false};
}
function requestFor(r,intent){
 return {side:r.side,margin:r.margin,leverage:r.leverage,intent,allowPair:r.allowPair,allowVault:r.allowVault,minProfitCap:r.minProfitCap,minMatchedNotional:r.minMatchedNotional,maxTotalOpenFee:r.maxTotalOpenFee,
 vaultProfitCap:margin=>r.vaultProfitReserve??margin*BigInt(r.leverage)*r.vaultProfitBps/10000n};
}
function describe(s,r,plan,intent){
 let nonce=intent.nonce;
 const legs=plan.fills.map(f=>{
  const leg={kind:f.kind,address:f.address.toBase58(),side:r.side,leverage:r.leverage,margin:f.margin,notional:f.notional,profitCap:f.profitCap,openingFee:f.fee,coClose:f.coClose,nonce};
  if(f.kind==="pair"){
   const order=s.orders.find(o=>hybridPairAddress(o.address,r.owner,nonce).equals(f.address));req(order,"Missing reviewed order");
   const t=splitPair(order.terms,f.notional,s.oracle.mark).filled;
   Object.assign(leg,{order:order.address.toBase58(),maker:order.maker.toBase58(),makerMargin:t.makerMargin,makerLeverage:t.makerLeverage,makerCap:t.makerCap,makerLimitPrice:t.limitPrice,makerExpiry:t.expiresAtSlot});
  }
  nonce++;return leg;
 });
 return {owner:r.owner.toBase58(),mint:r.mint.toBase58(),market:s.market.toBase58(),mode:s.mode,side:r.side,margin:r.margin,leverage:r.leverage,limitPrice:intent.limitPrice,sequence:intent.sequence,expiresAtSlot:intent.expiresAtSlot,legs,matchedNotional:plan.matchedNotional,vaultNotional:plan.vaultNotional,profitCap:plan.profitCap,openingFees:plan.openingFees,rent:plan.rent,networkFeeBudget:plan.networkFeeBudget,maxWalletDebit:plan.maxWalletDebit};
}
function compile(owner,blockhash,plan,priority=0){
 const tx=new Transaction({feePayer:owner,recentBlockhash:blockhash}).add(
  ComputeBudgetProgram.setComputeUnitLimit({units:COMPUTE_UNITS}),ComputeBudgetProgram.setComputeUnitPrice({microLamports:priority}),...plan.instructions);
 const msg=tx.compileMessage(),unsigned=new VersionedTransaction(msg).serialize();
 req(msg.header.numRequiredSignatures===1&&eq(msg.accountKeys[0],owner)&&unsigned.length<=PACKET_DATA_SIZE,"Invalid reviewed packet");
 return {message:msg,unsigned:Buffer.from(unsigned),bytes:Buffer.from(msg.serialize())};
}
function decodeSigned(wire,expected,owner,priority=0){
 req(typeof wire==="string"&&wire.length<=4*Math.ceil(PACKET_DATA_SIZE/3),"Invalid signed packet");
 const bytes=Buffer.from(wire,"base64");
 req(bytes.length>0&&bytes.length<=PACKET_DATA_SIZE&&bytes.toString("base64")===wire,"Invalid signed packet");
 const tx=VersionedTransaction.deserialize(bytes),message=tx.message;
 req(message.version==="legacy"&&Buffer.from(tx.serialize()).equals(bytes)&&message.header.numRequiredSignatures===1&&tx.signatures.length===1&&eq(message.accountKeys[0],owner),"Invalid signed packet");
 const actual=Buffer.from(message.serialize());
 req(matchesReviewedWalletMessage(expected,actual,priority),"Reviewed message changed");
 const pub=createPublicKey({key:Buffer.concat([Buffer.from("302a300506032b6570032100","hex"),owner.toBuffer()]),format:"der",type:"spki"});
 req(verify(null,actual,pub,Buffer.from(tx.signatures[0])),"Invalid wallet signature");
 return tx;
}
async function fee(connection,message,context,budget=FEE_BUDGET){
 const r=await connection.getFeeForMessage(message,"confirmed");
 req(safeSlot(r.context.slot)&&r.context.slot>=context&&Number.isSafeInteger(r.value)&&r.value>0&&BigInt(r.value)<=budget,"Network fee unavailable");
 return BigInt(r.value);
}
// readSnapshot is a server-owned callback: it must enforce the reviewed
// registry and discover/reread actual accounts; it is never supplied by a client.
export function createHybridReviewGateway(options){return gateway(options,false);}
// Explicit review-only factory: no submit capability even if a callback is passed.
export function createHybridV2ReviewGateway(options){
 req(options&&options.submitReviewed===undefined&&options.pilotOpeningReady===undefined,"V2 submission disabled");
 return gateway(options,true);
}
export function createHybridReleaseReviewGateway(options){
 req(options&&options.submitReviewed===undefined&&options.pilotOpeningReady===undefined,"Release submission disabled");
 return gateway(options,true,true);
}
export function createHybridSingleSourceReviewGateway(options){
 req(options&&options.submitReviewed===undefined&&options.pilotOpeningReady===undefined,"Single-source submission disabled");
 return gateway(options,true,3);
}
export function createHybridMultivenueReviewGateway(options){
 req(options&&options.submitReviewed===undefined&&options.pilotOpeningReady===undefined&&options.executionOpeningReady===undefined,"Multivenue submission disabled");
 return gateway(options,true,4);
}
// Explicit Devnet execution composition. No default submitter; review-only V4 remains unchanged.
export function createHybridMultivenueExecutionGateway(options){
 req(options&&typeof options.submitReviewed==="function"&&typeof options.executionOpeningReady==="function"&&options.pilotOpeningReady===undefined,"Explicit multivenue execution dependencies required");
 return gateway(options,true,4);
}
function gateway({connection,readSnapshot,deploymentPin,now=Date.now,submitReviewed,pilotOpeningReady,executionOpeningReady},v2,release=false){
 req(connection&&typeof readSnapshot==="function","Missing trusted transport");
 req(submitReviewed===undefined||typeof submitReviewed==="function","Invalid private submission dependency");
 const pin=Object.freeze({...deploymentPin}),reviews=new Map();
 const verifyPin=release===4?verifyHybridMultivenueDeployment:release===3?verifyHybridSingleSourceDeployment:release?verifyHybridReleaseDeployment:v2?verifyHybridV2Deployment:verifyHybridDeployment;
 const troll=new PublicKey("5UUH9RTDiSpq6HKS6bp4NdU9PNJpXRXuiw6ShBTBhgH2");
 const clean=()=>{for(const [id,x] of reviews)if(x.deadline<=now())reviews.delete(id);};
 const snapshot=async(r,floor)=>{
  const market=PublicKey.findProgramAddressSync([Buffer.from("market"),r.mint.toBytes(),WSOL.toBytes(),Buffer.from([1,0])],HYBRID_PROGRAM_ID)[0];
  if(v2&&!release)req(eq(r.mint,troll),"V2 pilot only");
  const s=await readSnapshot({owner:r.owner,mint:r.mint,minContextSlot:floor});
  req(s&&eq(s.market,market)&&eq(s.owner,r.owner)&&safeSlot(s.context)&&s.context>=floor&&s.executionAuthorized===false&&(v2?s.riskV2?.version===2&&(release?s.releaseRevision===(release===4?MULTIVENUE_ELF_SHA:release===3?SINGLE_SOURCE_IDL_SHA:RELEASE_SCALING_IDL_SHA)&&(eq(r.mint,troll)?s.mode==="live"&&!s.riskV2.sourcePolicy:s.mode==="dual"&&!s.riskV2.sourcePolicy||(release===3||release===4)&&s.mode==="live"&&s.riskV2.sourcePolicy==="single"):!s.releaseRevision&&s.mode==="live"):!s.riskV2&&!s.releaseRevision&&["live","dual"].includes(s.mode)),"Snapshot scope");
  return s;
 };
 async function inventory(body){
  fields(body,["owner","mint"]);
  const r={owner:key(body.owner),mint:key(body.mint)};
  const deployment=await verifyPin(connection,pin);
  const s=await snapshot(r,deployment.context);
  const positions=s.positions.filter(p=>eq(p.owner,r.owner)).map(p=>({kind:"position",address:p.address.toBase58(),side:p.side,margin:p.margin,leverage:p.leverage,notional:p.notional,profitCap:p.reserve,entry:p.entry}));
  const pairs=s.pairs.filter(p=>eq(p.maker,r.owner)||eq(p.taker,r.owner)).map(p=>{
   const maker=eq(p.maker,r.owner),t=p.terms;
   return {kind:"pair",address:p.address.toBase58(),side:maker?t.makerSide:t.makerSide==="long"?"short":"long",margin:maker?t.makerMargin:t.takerMargin,leverage:maker?t.makerLeverage:t.takerLeverage,notional:p.notional,profitCap:maker?t.makerCap:t.takerCap,entry:p.entry};
  });
  const orders=s.orders.filter(o=>eq(o.maker,r.owner)).map(o=>({kind:"order",address:o.address.toBase58(),side:o.terms.makerSide,margin:o.terms.makerMargin,leverage:o.terms.makerLeverage,notional:o.notional,profitCap:o.terms.makerCap,escrow:o.escrow,limitPrice:o.terms.limitPrice,expiresAtSlot:o.terms.expiresAtSlot}));
  const l=s.limits,oracle=s.oracle;
  const tiers=[[5,3600n,500n],[10,21600n,300n],[25,86400n,150n],[50,604800n,75n],[100,2592000n,25n]];
  const base=Math.min(s.sourceCap,s.globalCap,s.bookCap,l.maxLeverage);
  const opening=s.active&&oracle.status==="Active"&&oracle.depth>=l.minDepth&&oracle.age>=l.minAge&&(v2?s.riskV2.entryAllowed===true&&s.slot<s.riskV2.expiresAtSlot:oracle.volatility<=BigInt(l.maxVolatilityBps))&&!s.publishers.some(p=>eq(p,r.owner));
  let riskCap=0;
  if(opening&&!(release===4&&submitReviewed&&executionOpeningReady?.(r.mint.toBase58(),s.riskV2.evidenceHash)!==true))for(let i=1;i<=base;i++){const t=tiers.find(t=>i<=t[0]);if(t&&oracle.age>=t[1]&&(v2||oracle.volatility<=t[2]))riskCap=i;}
  const free=s.capital>s.floor+s.reserved?s.capital-s.floor-s.reserved:0n;
  const bucketFree=l.maxTotalReserved>s.bucketReserved?l.maxTotalReserved-s.bucketReserved:0n;
  const maxReserve=[l.maxPositionReserve,free,bucketFree].reduce((a,b)=>a<b?a:b);
  const reserveByTier=Object.fromEntries([[5,3000],[10,4000],[25,5000],[50,5500],[100,6000]].map(([tier,bps])=>{
   const ceiling=s.capital*BigInt(Math.min(bps,l.utilizationBps))/10000n;
   const available=ceiling>s.reserved?ceiling-s.reserved:0n;
   return [tier,available<maxReserve?available:maxReserve];
  }));
  return JSON.parse(json({owner:body.owner,mint:body.mint,context:s.context,slot:s.slot,oracleStatus:oracle.status,active:s.active,complete:false,rows:[...positions,...pairs,...orders],market:{mark:oracle.mark,volatility:oracle.volatility,riskCap,maxReserve,...(release===4?{absoluteReserve:true,reserveByTier}:{}),maxNotional:v2?[l.maxPositionNotional,s.riskV2.stressPositionNotional,s.riskV2.stressGrossOi>s.longOi+s.shortOi?s.riskV2.stressGrossOi-s.longOi-s.shortOi:0n].reduce((a,b)=>a<b?a:b):l.maxPositionNotional,openInterest:s.longOi+s.shortOi,...(v2?{policyVersion:2,stressGrossOi:s.riskV2.stressGrossOi,policyExpiresAtSlot:s.riskV2.expiresAtSlot}: {})},executionAuthorized:false}));
 }
 function checkOpening(s,r,execute){
  if(!execute||r.action&&r.action!=="place-order")return;
  if(release===4){req(executionOpeningReady?.(r.mint.toBase58(),s.riskV2.evidenceHash)===true,"Multivenue market not armed for openings");return;}
  if(!pilotOpeningReady)return;
  req(pilotOpeningReady()===true,"Pilot workers not ready for new exposure");
  req(!s.positions.some(p=>eq(p.owner,r.owner))&&!s.pairs.some(p=>eq(p.maker,r.owner)||eq(p.taker,r.owner))&&!s.orders.some(o=>eq(o.maker,r.owner)),"Close or cancel existing pilot exposure first");
 }
 async function prepare(body,execute=false){
  req(!execute||submitReviewed,"Submission disabled");
  const r=body&&Object.hasOwn(body,"action")?normalizeLifecycle(body):normalize(body,release);
  if(release===4&&execute)req(r.action?r.action==="close-position":r.allowPair===false&&r.allowVault===true&&r.vaultProfitReserve!==null,"V4 terminal supports independent Long, Short and Close only");
  clean();req(reviews.size<MAX_REVIEWS,"Review capacity");
  const deployment=await verifyPin(connection,pin);
  const s=await snapshot(r,deployment.context);
  checkOpening(s,r,execute);
  const intent=intentFor(s,r);
  const walletV4=release===4&&execute,feeBudget=walletV4?V4_WALLET_FEE_BUDGET:FEE_BUDGET,priority=walletV4?V4_PRIORITY_MICROLAMPORTS:0;
  const plan=planFor(s,r,intent,v2,feeBudget);
  const block=await connection.getLatestBlockhashAndContext({commitment:"confirmed",minContextSlot:s.context});
  req(safeSlot(block.context.slot)&&block.context.slot>=s.context&&safeSlot(block.value.lastValidBlockHeight),"Invalid blockhash context");
  const packet=compile(r.owner,block.value.blockhash,plan,priority);
  const networkFee=await fee(connection,packet.message,block.context.slot,feeBudget);
  const review=descriptionFor(s,r,plan,intent,v2,release),description=json(review),digest=hash(Buffer.concat([Buffer.from(release===4?(execute?"DARDO_HYBRID_MULTIVENUE_EXECUTION_V2\0":"DARDO_HYBRID_MULTIVENUE_REVIEW_V2\0"):release===3?"DARDO_HYBRID_SINGLE_SOURCE_REVIEW_V2\0":release?"DARDO_HYBRID_RELEASE_REVIEW_V2\0":v2?"DARDO_HYBRID_REVIEW_V2\0":execute?"DARDO_HYBRID_EXECUTION_V1\0":"DARDO_HYBRID_REVIEW_V1\0"),Buffer.from(description),packet.bytes]));
  clean();req(reviews.size<MAX_REVIEWS,"Review capacity");
  const id=randomBytes(24).toString("hex"),deadline=now()+TTL;
  reviews.set(id,{r,intent,description,digest,bytes:packet.bytes,blockhash:block.value.blockhash,lastValidBlockHeight:block.value.lastValidBlockHeight,context:block.context.slot,deadline,networkFee,execute,feeBudget,priority});
  return {id,digest,expiresAt:deadline,quoteMark:String(s.oracle.mark),review:JSON.parse(description),networkFee:String(networkFee),unsignedWire:packet.unsigned.toString("base64"),executionAuthorized:false,...(execute?{submissionRequested:true}:{})};
 }
 async function validate(body,execute=false){
  fields(body,["id","digest","signedWire"]);
  req(typeof body.id==="string"&&/^[0-9a-f]{48}$/.test(body.id),"Invalid review ID");
  clean();const x=reviews.get(body.id);req(x,"Review missing or expired");
  // Consume before the first await, including on failure. No replay, no
  // automatic retry, and no simultaneous use of a review.
  reviews.delete(body.id);
  req(x.execute===execute,"Review purpose mismatch");
  req(body.digest===x.digest,"Review digest mismatch");
  const tx=decodeSigned(body.signedWire,x.bytes,x.r.owner,release===4&&execute?x.priority:0);
  // Finalized deployment read need not be ahead of a confirmed quote;
  // the confirmed financial snapshot must be at or beyond both contexts.
  const deployment=await verifyPin(connection,pin);
  const s=await snapshot(x.r,Math.max(x.context,deployment.context));
  checkOpening(s,x.r,execute);
  const height=await connection.getBlockHeight({commitment:"confirmed",minContextSlot:s.context});
  req(safeSlot(height)&&height<=x.lastValidBlockHeight&&now()<x.deadline,"Review expired");
  const plan=planFor(s,x.r,x.intent,v2,x.feeBudget);
  const rebuilt=compile(x.r.owner,x.blockhash,plan,x.priority);
  const freshDescription=descriptionFor(s,x.r,plan,x.intent,v2,release);
  // A V4 independent close authorizes an exact minimum payout and signed
  // instruction, not a frozen indicative PnL. Re-admission above still checks
  // oracle, sequence, price-dependent minimum payout and owner.
  const settlementEstimate=({mark,pnl,closeFee,payout,reason,...fixed})=>fixed;
  const sameDescription=release===4&&execute&&x.r.action==="close-position"?json(settlementEstimate(freshDescription))===json(settlementEstimate(JSON.parse(x.description))):json(freshDescription)===x.description;
  req(rebuilt.bytes.equals(x.bytes)&&sameDescription,"Route changed: review again");
  const signedFee=await fee(connection,tx.message,s.context,x.feeBudget);
 const exactMessage=Buffer.from(tx.message.serialize()).equals(x.bytes);
 req(exactMessage?signedFee===x.networkFee:release===4&&execute&&signedFee<=x.networkFee,"Network fee changed");
  const sim=await connection.simulateTransaction(tx,{sigVerify:true,replaceRecentBlockhash:false,commitment:"confirmed",minContextSlot:s.context});
  req(safeSlot(sim.context.slot)&&sim.context.slot>=s.context&&sim.value.err===null&&safeSlot(sim.value.unitsConsumed)&&sim.value.unitsConsumed>0&&sim.value.unitsConsumed<=COMPUTE_UNITS,"Signed simulation rejected");
  req(now()<x.deadline,"Review expired");
  if(execute){
   req(submitReviewed,"Submission disabled");
   checkOpening(s,x.r,execute);
   const receipt=await submitReviewed({opensExposure:!x.r.action||x.r.action==="place-order",...(release===4?{evidenceHash:s.riskV2.evidenceHash}:{}),owner:x.r.owner.toBase58(),mint:x.r.mint.toBase58(),reviewId:body.id,digest:x.digest,wire:Uint8Array.from(tx.serialize()),signature:Uint8Array.from(tx.signatures[0]),context:sim.context.slot,lastValidBlockHeight:x.lastValidBlockHeight,deadline:x.deadline,networkFee:Number(signedFee),connection,pin});
   return {validated:true,reviewId:body.id,context:sim.context.slot,unitsConsumed:sim.value.unitsConsumed,executionAuthorized:false,receipt};
  }
  return {validated:true,reviewId:body.id,context:sim.context.slot,unitsConsumed:sim.value.unitsConsumed,executionAuthorized:false};
 }
 return Object.freeze({prepare:body=>prepare(body),validate:body=>validate(body),inventory,...(submitReviewed?{prepareExecution:body=>prepare(body,true),submit:body=>validate(body,true)}:{})});
}
