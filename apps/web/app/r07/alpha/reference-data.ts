// Public third-party reference data only; never an execution oracle.
export const WSOL='So11111111111111111111111111111111111111112';
export const addressPattern=/^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
export type ReferenceMarket={mint:string;pool:string;symbol:string;name:string;dex:string;mark:string;liquidityUsd:number;volumeUsd:number|null;changePct:number|null;marketCapUsd:number|null;marketCapSource?:"DEX Screener";poolCreatedAt?:string;imageUrl?:string};
export type ReferenceCandle={time:number;open:number;high:number;low:number;close:number;volume?:number};
function object(v:unknown):Record<string,unknown>{return v&&typeof v==='object'&&!Array.isArray(v)?v as Record<string,unknown>:{};}
function rows(v:unknown):unknown[]{return Array.isArray(v)?v:[];}
function string(v:unknown){return typeof v==='string'?v:'';}
function numeric(v:unknown){if(typeof v!=='number'&&!(typeof v==='string'&&v.trim()!==''))return null;const n=Number(v);return Number.isFinite(n)?n:null;}
function nonnegative(v:unknown){const n=numeric(v);return n!==null&&n>=0?n:null;}
function tokenId(v:unknown){const id=string(object(object(v).data).id);return id.startsWith('solana_')?id.slice(7):'';}
function label(v:unknown,max:number){return string(v).replace(/[\x00-\x1f\x7f]/g,'').trim().slice(0,max);}
// Only provider-owned image hosts; never fetch arbitrary token metadata on the server.
export const referenceImageHosts=["assets.coingecko.com","coin-images.coingecko.com","assets.geckoterminal.com","www.geckoterminal.com","geckoterminal.com","cdn.dexscreener.com","dd.dexscreener.com"] as const;
export function referenceImageUrl(value:unknown):string|undefined{
 if(typeof value!=="string"||value.length>2048)return undefined;
 try{const u=new URL(value);if(u.protocol==="https:"&&!u.username&&!u.password&&!u.port&&referenceImageHosts.some(host=>host===u.hostname))return u.href;}catch{}
 return undefined;
}
export function compareReferenceMarketCap(a:{marketCapUsd:number|null},b:{marketCapUsd:number|null}):number{
 if(a.marketCapUsd===null)return b.marketCapUsd===null?0:1;
 if(b.marketCapUsd===null)return -1;
 return b.marketCapUsd-a.marketCapUsd;
}
// Exact decimal/scientific conversion to the SDK's 10^18 fixed-point scale.
export function referenceMark(v:unknown):bigint|null{
 const s=typeof v==='number'?String(v):string(v),m=/^(\d{1,30})(?:\.(\d{1,40}))?(?:[eE]([+-]?\d{1,3}))?$/.exec(s);
 if(!m)return null;const fraction=m[2]??'',exponent=Number(m[3]??0),shift=18+exponent-fraction.length;
 if(Math.abs(shift)>80)return null;const n=BigInt(m[1]+fraction),result=shift>=0?n*10n**BigInt(shift):n/10n**BigInt(-shift);
 return result>0n&&result<=100_000_000_000_000_000_000_000n?result:null;
}
export function normalizeTrending(payload:unknown,minimumLiquidity=10000):ReferenceMarket[]{
 const p=object(payload),tokens=new Map(rows(p.included).map(x=>{const r=object(x);return [string(r.id),object(r.attributes)] as const;}));
 const byMint=new Map<string,ReferenceMarket>();
 for(const item of rows(p.data).slice(0,100)){
  const r=object(item),a=object(r.attributes),rel=object(r.relationships),pool=string(a.address),mint=tokenId(rel.base_token),quote=tokenId(rel.quote_token),dex=string(object(object(rel.dex).data).id);
  if(r.type!=='pool'||r.id!=='solana_'+pool||!addressPattern.test(pool)||!addressPattern.test(mint)||mint===WSOL||quote!==WSOL||! /^(pumpswap|pump_swap|raydium|meteora)(?:$|[_-])/i.test(dex))continue;
  const t=tokens.get('solana_'+mint),symbol=label(t?.symbol,24),name=label(t?.name,64),mark=referenceMark(a.base_token_price_quote_token),liquidity=nonnegative(a.reserve_in_usd);
  if(!symbol||mark===null||liquidity===null||liquidity<minimumLiquidity)continue;
  const imageUrl=referenceImageUrl(t?.image_url);
  const row={mint,pool,symbol,name:name||symbol,dex,mark:String(mark),...(imageUrl?{imageUrl}:{}),liquidityUsd:liquidity,volumeUsd:nonnegative(object(a.volume_usd).h24),changePct:numeric(object(a.price_change_percentage).h24),marketCapUsd:(nonnegative(a.market_cap_usd)||null),...(typeof a.pool_created_at==='string'&&Number.isFinite(Date.parse(a.pool_created_at))?{poolCreatedAt:a.pool_created_at}:{})};
  const old=byMint.get(mint);if(!old||old.liquidityUsd<liquidity)byMint.set(mint,row);
 }
 return [...byMint.values()];
}
export function mergeTrending(pages:ReferenceMarket[][]){const out=new Map<string,ReferenceMarket>();for(const page of pages)for(const m of page){const old=out.get(m.mint);if(!old||m.liquidityUsd>old.liquidityUsd)out.set(m.mint,m);}return [...out.values()].sort(compareReferenceMarketCap).slice(0,100);}
export function normalizeCandles(payload:unknown,mint:string,nowSeconds:number):ReferenceCandle[]{
 const p=object(payload),meta=object(p.meta),base=object(meta.base),quote=object(meta.quote);
 if(base.address!==mint||quote.address!==WSOL)throw Error('Pool token mismatch');
 const out=new Map<number,ReferenceCandle>();
 for(const row of rows(object(object(p.data).attributes).ohlcv_list).slice(0,300)){
  if(!Array.isArray(row)||row.length<5)continue;const [time,open,high,low,close]=row;
  if(!Number.isSafeInteger(time)||time<=0||time>nowSeconds+60||![open,high,low,close].every(n=>typeof n==='number'&&Number.isFinite(n)&&n>0)||high<Math.max(open,low,close)||low>Math.min(open,high,close))continue;
  const volume=nonnegative(row[5]);out.set(time,{time,open,high,low,close,...(volume===null?{}:{volume})});
 }
 return [...out.values()].sort((a,b)=>a.time-b.time);
}

export const savedReferenceMints=[
 "Dz9mQ9NzkBcCsuGPFJ3r1bS4wgqKMHBPiVuniW8Mbonk",
 "2j5SaS7xy776qCBpyPQbZjyQSAtKiFgrwjfErthnW2ZM",
 "6GmAFSYs4gk3FDao5FzzySQpPZaWsa4rUJHacpMpUNgx",
 "4CxjZyMNoF1p6eXHXHv1TWpS2X47CuUmLwtGe18spump",
 "7SL2VnfYsChvog5oQY9Nmtqu1wceaMiQzWoqoLQpump",
 "5UUH9RTDiSpq6HKS6bp4NdU9PNJpXRXuiw6ShBTBhgH2"
] as const;
export function normalizeSelectedReference(payload:unknown,mint:string):ReferenceMarket|null{
 if(!savedReferenceMints.some(m=>m===mint))return null;
 return normalizeTrending(payload,0).find(row=>row.mint===mint)??null;
}

// Only fill missing reported market cap. FDV is not market cap, and a different
// token, chain or non-SOL pool is never used as a substitute.
export function enrichMarketCaps(markets:ReferenceMarket[],payload:unknown):ReferenceMarket[]{
 const wanted=new Set(markets.filter(m=>m.marketCapUsd===null).map(m=>m.mint));
 const best=new Map<string,{cap:number;liquidity:number;mark:string;pool:string}>();
 for(const item of rows(payload).slice(0,2000)){
  const p=object(item),mint=string(object(p.baseToken).address),quote=string(object(p.quoteToken).address);
  if(p.chainId!=="solana"||!wanted.has(mint)||quote!==WSOL||!addressPattern.test(string(p.pairAddress))||! /^(pumpswap|pump_swap|raydium|meteora)(?:$|[_-])/i.test(string(p.dexId)))continue;
  const cap=nonnegative(p.marketCap),liquidity=nonnegative(object(p.liquidity).usd),mark=referenceMark(p.priceNative);
  if(cap===null||cap<=0||liquidity===null||liquidity<10000||mark===null||markets.find(m=>m.mint===mint)?.pool!==p.pairAddress)continue;
  const prev=best.get(mint);if(!prev||liquidity>prev.liquidity)best.set(mint,{cap,liquidity,mark:String(mark),pool:string(p.pairAddress)});
 }
 return markets.map(m=>{const x=best.get(m.mint);return m.marketCapUsd===null&&x?{...m,marketCapUsd:x.cap,mark:x.mark,marketCapSource:"DEX Screener" as const}:m;});
}

export function normalizeDexReferences(payload:unknown,mints:readonly string[],minimumLiquidity=10000):ReferenceMarket[]{
 const wanted=new Set(mints),best=new Map<string,ReferenceMarket>();
 for(const item of rows(payload).slice(0,2000)){
  const p=object(item),base=object(p.baseToken),mint=string(base.address),pool=string(p.pairAddress),dex=string(p.dexId);
  if(p.chainId!=="solana"||!wanted.has(mint)||!addressPattern.test(mint)||!addressPattern.test(pool)||object(p.quoteToken).address!==WSOL||! /^(pumpswap|pump_swap|raydium|meteora)(?:$|[_-])/i.test(dex))continue;
  const mark=referenceMark(p.priceNative),liquidity=nonnegative(object(p.liquidity).usd),symbol=label(base.symbol,24),imageUrl=referenceImageUrl(object(p.info).imageUrl);
  if(!mark||liquidity===null||liquidity<minimumLiquidity||!symbol)continue;
  const cap=nonnegative(p.marketCap)||null,created=numeric(p.pairCreatedAt);
  const row:ReferenceMarket={mint,pool,dex,mark:String(mark),symbol,name:label(base.name,64)||symbol,liquidityUsd:liquidity,volumeUsd:nonnegative(object(p.volume).h24),changePct:numeric(object(p.priceChange).h24),marketCapUsd:cap,...(cap?{marketCapSource:"DEX Screener" as const}:{}),...(imageUrl?{imageUrl}:{}),...(created!==null&&created>0&&created<8640000000000000?{poolCreatedAt:new Date(created).toISOString()}: {})};
  const old=best.get(mint);if(!old||liquidity>old.liquidityUsd)best.set(mint,row);
 }
 return [...best.values()];
}
export function enrichReferenceImages(markets:ReferenceMarket[],payload:unknown){
 const byMint=new Map(normalizeDexReferences(payload,markets.map(m=>m.mint),0).map(m=>[m.mint,m]));
 return markets.map(m=>m.imageUrl?m:{...m,imageUrl:byMint.get(m.mint)?.imageUrl});
}
