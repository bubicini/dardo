// Candidate ABI H3.1 only. No RPC, signing, deployment or legacy IDL replacement.
import {PublicKey,SystemProgram,Transaction,TransactionInstruction,type AccountMeta,type AccountInfo} from "@solana/web3.js";
import {quote,PRICE_MAX,U64_MAX,type Side} from "./quote.ts";
import {HYBRID_MIN_MARGIN,HYBRID_TERMS,pairEconomics,splitPair,largestPairFill,opposite,type PairTerms} from "./hybrid-math.ts";
export const HYBRID_PROGRAM_ID=new PublicKey("GvLxkeuVj4ytT7YQEmRuAJqERcFqKmVWjiGKTk7oXEJM");
export type HybridMode="live"|"dual"|"fixture";
export type HybridOpenIntent={nonce:bigint;sequence:bigint;expiresAtSlot:bigint;limitPrice:bigint;maxOpenFee:bigint};
export type HybridCloseIntent={sequence:bigint;expiresAtSlot:bigint;minPayout:bigint};
function check(x:unknown,message:string):asserts x{if(!x)throw new Error(message);}
function u64(n:bigint){check(typeof n==="bigint"&&n>=0n&&n<=U64_MAX,"Invalid u64");const b=Buffer.alloc(8);b.writeBigUInt64LE(n);return b;}
function price(n:bigint){check(n>0n&&n<=PRICE_MAX,"Invalid price");return Buffer.concat([u64(n&U64_MAX),u64(n>>64n)]);}
function byte(n:number){check(Number.isInteger(n)&&n>=0&&n<=255,"Invalid byte");return Buffer.from([n]);}
function side(s:Side){check(s==="long"||s==="short","Invalid side");return byte(s==="long"?0:1);}
function pd(prefix:string,...seeds:Uint8Array[]){return PublicKey.findProgramAddressSync([Buffer.from(prefix),...seeds],HYBRID_PROGRAM_ID);}
const config=pd("config")[0],master=pd("hybrid-master",config.toBytes())[0],marginVault=pd("hybrid-margin",master.toBytes())[0],treasury=pd("hybrid-treasury",master.toBytes())[0];
export const hybridMasterAccounts=()=>({config,master,marginVault,treasury});
export function hybridMarketAccounts(market:PublicKey,mode:HybridMode){
 check(["live","dual","fixture"].includes(mode),"Explicit oracle mode required");
 const bucket=pd("hybrid-bucket",master.toBytes(),market.toBytes())[0];
 return {...hybridMasterAccounts(),bucket,policy:pd("hybrid-policy",bucket.toBytes())[0],
  book:pd("market-book",market.toBytes())[0],feed:pd(mode==="dual"?"dual-price-feed":mode==="live"?"price-feed":"fixture-feed",market.toBytes())[0]};
}
export const hybridTraderAddress=(owner:PublicKey)=>pd("hybrid-trader",master.toBytes(),owner.toBytes())[0];
export const hybridPositionAddress=(owner:PublicKey,nonce:bigint)=>pd("hybrid-position",hybridTraderAddress(owner).toBytes(),u64(nonce))[0];
export const hybridOrderAddress=(maker:PublicKey,nonce:bigint)=>pd("hybrid-order",hybridTraderAddress(maker).toBytes(),u64(nonce))[0];
export const hybridPairAddress=(order:PublicKey,taker:PublicKey,nonce:bigint)=>pd("hybrid-pair",order.toBytes(),taker.toBytes(),u64(nonce))[0];
const r=(pubkey:PublicKey):AccountMeta=>({pubkey,isSigner:false,isWritable:false});
const w=(pubkey:PublicKey):AccountMeta=>({...r(pubkey),isWritable:true});
const s=(pubkey:PublicKey,write=false):AccountMeta=>({...r(pubkey),isSigner:true,isWritable:write});
const sys=r(SystemProgram.programId);
function ix(tag:string,keys:AccountMeta[],...data:Buffer[]){return new TransactionInstruction({programId:HYBRID_PROGRAM_ID,keys,data:Buffer.concat([Buffer.from(tag,"hex"),...data])});}
function openIntent(i:HybridOpenIntent){return Buffer.concat([u64(i.nonce),u64(i.sequence),u64(i.expiresAtSlot),price(i.limitPrice),u64(i.maxOpenFee)]);}
function closeIntent(i:HybridCloseIntent){return Buffer.concat([u64(i.sequence),u64(i.expiresAtSlot),u64(i.minPayout)]);}
function orderBytes(t:PairTerms){pairEconomics(t);return Buffer.concat([u64(t.nonce),side(t.makerSide),u64(t.makerMargin),byte(t.makerLeverage),u64(t.takerMargin),byte(t.takerLeverage),u64(t.makerCap),u64(t.takerCap),price(t.limitPrice),u64(t.expiresAtSlot),byte(1)]);}
function tradeAccounts(market:PublicKey,mode:HybridMode,opening:boolean){
 const a=hybridMarketAccounts(market,mode);
 return [r(config),w(master),w(a.bucket),...(opening?[r(a.policy)]:[]),r(a.book),r(a.feed),w(marginVault),w(treasury)];
}
export function initializeHybridTrader(owner:PublicKey){return ix("9ddf38a9b9008155",[r(config),r(master),w(hybridTraderAddress(owner)),s(owner,true),sys]);}
export function openHybridPosition(market:PublicKey,mode:HybridMode,owner:PublicKey,direction:Side,margin:bigint,leverage:number,intent:HybridOpenIntent,reserve:bigint){
 check(margin>=HYBRID_MIN_MARGIN&&Number.isInteger(leverage),"Invalid margin/leverage");
 const q=quote({margin,leverage:BigInt(leverage),entry:intent.limitPrice,mark:intent.limitPrice,side:direction,permissionless:false,terms:HYBRID_TERMS,profitReserve:reserve});
 check(q.openFee<=intent.maxOpenFee,"Fee limit");
 return ix("bf37d5e3cb8bf77b",[...tradeAccounts(market,mode,true),w(hybridTraderAddress(owner)),w(hybridPositionAddress(owner,intent.nonce)),s(owner,true),sys],side(direction),u64(margin),byte(leverage),openIntent(intent),u64(reserve));
}
export function finishHybridPosition(market:PublicKey,mode:HybridMode,owner:PublicKey,nonce:bigint,actor:PublicKey,intent?:HybridCloseIntent){
 if(intent)check(owner.equals(actor),"Owner close required");
 return ix(intent?"c973f7fac92f143d":"ac8e59455d8b644e",[...tradeAccounts(market,mode,false),r(hybridTraderAddress(owner)),w(hybridPositionAddress(owner,nonce)),w(owner),s(actor)],u64(nonce),...(intent?[closeIntent(intent)]:[]));
}
export function placeHybridOrder(market:PublicKey,mode:HybridMode,maker:PublicKey,t:PairTerms){
 const a=hybridMarketAccounts(market,mode);
 return ix("a122649523fc8230",[r(config),r(master),r(a.bucket),r(a.policy),r(a.book),r(a.feed),w(hybridTraderAddress(maker)),w(hybridOrderAddress(maker,t.nonce)),s(maker,true),sys],orderBytes(t));
}
export type FundedOrder={address:PublicKey;market:PublicKey;maker:PublicKey;terms:PairTerms;notional:bigint;fee:bigint;escrow:bigint};
function readAccount(info:AccountInfo<Buffer>,tag:string,size:number){
 const d=Buffer.from(info.data);
 check(info.owner.equals(HYBRID_PROGRAM_ID)&&!info.executable&&d.length===size&&d.subarray(0,8).equals(Buffer.from(tag,"hex")),"Invalid hybrid account");
 check(Number.isSafeInteger(info.lamports)&&info.lamports>=0,"Unsafe lamport balance");return d;
}
function decodeTerms(d:Buffer,o:number):PairTerms{
 const v=(i:number)=>d.readBigUInt64LE(o+i);
 check(d[o+8]<=1&&d[o+67]===1,"Invalid order flags");
 return {nonce:v(0),makerSide:d[o+8]===0?"long":"short",makerMargin:v(9),makerLeverage:d[o+17],takerMargin:v(18),takerLeverage:d[o+26],makerCap:v(27),takerCap:v(35),limitPrice:v(43)|(v(51)<<64n),expiresAtSlot:v(59),atomicCloseConsent:true};
}
export function decodeFundedOrder(market:PublicKey,address:PublicKey,info:AccountInfo<Buffer>,rent:bigint):FundedOrder{
 const d=readAccount(info,"d6e1ef259f20b3d6",189),maker=new PublicKey(d.subarray(72,104)),trader=hybridTraderAddress(maker),terms=decodeTerms(d,104);
 const [expected,bump]=pd("hybrid-order",trader.toBytes(),u64(terms.nonce));
 check(address.equals(expected)&&d[188]===bump&&new PublicKey(d.subarray(8,40)).equals(hybridMarketAccounts(market,"live").bucket)&&new PublicKey(d.subarray(40,72)).equals(trader),"Wrong order identity");
 const notional=d.readBigUInt64LE(172),fee=d.readBigUInt64LE(180),q=pairEconomics(terms);
 check(notional===q.notional&&fee===q.fee&&typeof rent==="bigint"&&rent>0n,"Wrong order economics");
 const escrow=BigInt(info.lamports)-rent;
 check(escrow>=terms.makerMargin+fee,"Unfunded order");
 return {address,market,maker,terms,notional,fee,escrow};
}
export function cancelHybridOrder(order:FundedOrder,actor:PublicKey){return ix("be0416b016a904ce",[w(order.address),w(order.maker),s(actor)]);}
export function fillHybridOrder(order:FundedOrder,mode:HybridMode,taker:PublicKey,intent:HybridOpenIntent,fill:bigint,expectedCap:bigint,acceptCoClose:boolean){
 check(acceptCoClose===true&&!order.maker.equals(taker)&&order.address.equals(hybridOrderAddress(order.maker,order.terms.nonce)),"Invalid pair consent");
 const full=pairEconomics(order.terms);
 check(full.notional===order.notional&&full.fee===order.fee&&order.escrow>=order.terms.makerMargin+order.fee,"Invalid funded order");
 const q=splitPair(order.terms,fill);
 check(q.filled.takerCap===expectedCap&&q.fee<=intent.maxOpenFee,"Pair fee/cap changed");
 return ix("a4de0faac144865d",[...tradeAccounts(order.market,mode,true),w(hybridTraderAddress(taker)),w(order.address),w(hybridPairAddress(order.address,taker,intent.nonce)),w(order.maker),s(taker,true),sys],openIntent(intent),u64(expectedCap),byte(1),u64(fill));
}
export function finishHybridPair(market:PublicKey,mode:HybridMode,order:PublicKey,maker:PublicKey,taker:PublicKey,nonce:bigint,actor:PublicKey,intent?:HybridCloseIntent){
 if(intent)check(actor.equals(maker)||actor.equals(taker),"Pair owner close required");
 check(!maker.equals(taker),"Invalid pair");
 return ix(intent?"062f556aaecfad57":"8eeaef114ef9a238",[...tradeAccounts(market,mode,false),w(hybridPairAddress(order,taker,nonce)),w(maker),w(taker),s(actor)],...(intent?[closeIntent(intent)]:[]));
}
// Read-only, deterministic candidate selection. Never signs, never substitutes
// a different profit cap or leverage, and never marks execution authorized.
export function planHybridRoute(input:{market:PublicKey;mode:HybridMode;owner:PublicKey;side:Side;margin:bigint;leverage:number;mark:bigint;slot:bigint;intent:HybridOpenIntent;orders:FundedOrder[];allowPair:boolean;allowVault:boolean;minProfitCap:bigint;minMatchedNotional:bigint;maxTotalOpenFee:bigint;vaultProfitCap:(margin:bigint)=>bigint;initializeTrader:boolean}){
 const {market,mode,owner,side:direction,leverage,mark,slot,intent}=input;
 check(Number.isInteger(leverage)&&leverage>=1&&leverage<=100&&input.margin>=HYBRID_MIN_MARGIN&&input.margin<=U64_MAX&&mark>0n&&mark<=PRICE_MAX&&slot<=intent.expiresAtSlot&&
 (direction==="long"?mark<=intent.limitPrice:direction==="short"&&mark>=intent.limitPrice),"Invalid route");
 check(!input.initializeTrader||intent.nonce===0n,"Trader initialization nonce");
 check(input.minProfitCap>=0n&&input.minMatchedNotional>=0n&&input.maxTotalOpenFee>=0n&&intent.nonce>=0n&&intent.nonce<U64_MAX,"Invalid route limits");
 const lev=BigInt(leverage),requested=input.margin*lev;
 let remaining=input.margin,matched=0n,fees=0n,profitCap=0n,nonce=intent.nonce;
 const instructions:TransactionInstruction[]=input.initializeTrader?[initializeHybridTrader(owner)]:[];
 const fills:{kind:"pair"|"vault";margin:bigint;notional:bigint;profitCap:bigint;fee:bigint;address:PublicKey;coClose:boolean}[]=[];
 const seen=new Set<string>();
 const orders=[...input.orders].sort((a,b)=>a.terms.limitPrice===b.terms.limitPrice?a.address.toBase58().localeCompare(b.address.toBase58()):direction==="long"?(a.terms.limitPrice<b.terms.limitPrice?-1:1):(a.terms.limitPrice>b.terms.limitPrice?-1:1));
 for(const order of orders){
  if(!input.allowPair||remaining===0n||fills.length>=3)break;
  const key=order.address.toBase58(),t=order.terms;
  if(seen.has(key)||!order.market.equals(market)||order.maker.equals(owner)||t.makerSide!==opposite(direction)||t.takerLeverage!==leverage||slot>=t.expiresAtSlot||
   (t.makerSide==="short"?mark<t.limitPrice:mark>t.limitPrice))continue;
  seen.add(key);
  const validated=pairEconomics(t);
  check(validated.notional===order.notional&&validated.fee===order.fee&&order.escrow>=t.makerMargin+order.fee,"Invalid funded order");
  let n=largestPairFill(t,remaining*lev);
  if(n>0n&&remaining-n/lev>0n&&remaining-n/lev<HYBRID_MIN_MARGIN)n=largestPairFill(t,(remaining-HYBRID_MIN_MARGIN)*lev);
  if(n===0n)continue;
  const q=splitPair(t,n,mark),m=q.filled.takerMargin;
  instructions.push(fillHybridOrder(order,mode,owner,{...intent,nonce},n,q.filled.takerCap,true));
  fills.push({kind:"pair",margin:m,notional:n,profitCap:q.filled.takerCap,fee:q.fee,address:hybridPairAddress(order.address,owner,nonce),coClose:true});
  nonce++;remaining-=m;matched+=n;fees+=q.fee;profitCap+=q.filled.takerCap;
 }
 if(remaining>0n){
  check(input.allowVault&&remaining>=HYBRID_MIN_MARGIN,"Unfilled route");
  const cap=input.vaultProfitCap(remaining);
  const q=quote({margin:remaining,leverage:lev,entry:mark,mark,side:direction,terms:HYBRID_TERMS,permissionless:false,profitReserve:cap});
  instructions.push(openHybridPosition(market,mode,owner,direction,remaining,leverage,{...intent,nonce},cap));
  fills.push({kind:"vault",margin:remaining,notional:q.notional,profitCap:cap,fee:q.openFee,address:hybridPositionAddress(owner,nonce),coClose:false});
  fees+=q.openFee;profitCap+=cap;nonce++;
 }
 check(matched>=input.minMatchedNotional&&fees<=input.maxTotalOpenFee&&profitCap>=input.minProfitCap,"Route limits");
 check(fills.reduce((a,x)=>a+x.notional,0n)===requested,"Route size mismatch");
 // Legacy message packet limit. Never silently split a user's atomic route.
 const tx=new Transaction({feePayer:owner,recentBlockhash:PublicKey.default.toBase58()}).add(...instructions);
 const message=tx.serializeMessage();
 // Leave room for two compute-budget instructions and their program key.
 // Final exact serialized packet and network fee must still be checked.
 check(message.length+65+64<=1232,"Route packet too large");
 check(nonce<=U64_MAX,"Nonce overflow");
 return {instructions,fills,matchedNotional:matched,vaultNotional:requested-matched,profitCap,openingFees:fees,walletDebit:input.margin+fees,nextNonce:nonce,executionAuthorized:false as const};
}
