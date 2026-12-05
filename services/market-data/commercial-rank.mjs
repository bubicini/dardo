// Commercial discovery hints only. Not an oracle, source pin or execution allowlist.
// Identity sources observed Dec 4 2026: Pump Explore, Codex Scan token pages.
export const MARKET_SEEDS=Object.freeze([
 {mint:"2j5SaS7xy776qCBpyPQbZjyQSAtKiFgrwjfErthnW2ZM",symbol:"CLAUDIA",launchpad:"pump.fun"},
 {mint:"4CxjZyMNoF1p6eXHXHv1TWpS2X47CuUmLwtGe18spump",symbol:"mihao",launchpad:"pump.fun"},
 {mint:"7SL2VnfYsChvog5oQY9Nmtqu1wceaMiQzWoqoLQpump",symbol:"NIO",launchpad:"pump.fun"},
 {mint:"6GmAFSYs4gk3FDao5FzzySQpPZaWsa4rUJHacpMpUNgx",symbol:"STONK",launchpad:"stonkFUN"},
 {mint:"DEW9dSN6QpWyNthphCpMmAbZP1Q4cEKR9xQXAri98WDP",symbol:"SI",launchpad:"stonkFUN"},
 {mint:"HcRLc9VDgjLeK154xDawfb1dmVJ98DoSqcwTHGqiDeJR",symbol:"ZCAT",launchpad:"stonkFUN"},
 {mint:"HuAXPyDWDaMYFKuwQHpqL1oPnj93zdzWmtvFGzCeCUa7",symbol:"MASK",launchpad:"stonkFUN"},
]);
export const RETIRED_MINTS=new Set([
 "DLGRpmkMGr7J4KD1xR5x2XjaGeQH64PLFQkyxNNSpump",
 "F5tfztTnE4sYsMhZT5KrFpWvHmYSfJZoRjCuxKPbpump",
 "8oosbx7jJrZxm5m4ThKhBpvwwG4QpoAe6i4GiG19pump",
]);
export const EXPLORATORY_MARKET_CAP_USD=50_000;
// Discovery band only. Never used as an oracle/risk admission predicate.
export function discoveryBand(cap,priority){return priority?"priority":typeof cap==="number"&&Number.isFinite(cap)&&cap>=EXPLORATORY_MARKET_CAP_USD?"exploratory":"unranked";}
export const COMMERCIAL_FLOORS=Object.freeze({
 marketCapUsd:1_000_000, poolLiquidityUsd:100_000, volume24hUsd:250_000,
 volume6hUsd:25_000, trades6h:100, ageMs:86400000
});
const address=s=>typeof s==="string"&&/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(s);
const positive=n=>typeof n==="number"&&Number.isFinite(n)&&n>0;
const count=n=>Number.isSafeInteger(n)&&n>=0;
const WSOL="So11111111111111111111111111111111111111112";
export function screenCommercial(seeds,pairs,now=Date.now()){
 if(!Array.isArray(seeds)||seeds.length>30||!Array.isArray(pairs)||pairs.length>3000||!Number.isSafeInteger(now))throw Error("commercial-input-bounds");
 const rows=[];
 for(const seed of seeds){
  if(!address(seed.mint)||RETIRED_MINTS.has(seed.mint))continue;
  // Only exact base mint; do not treat market cap of the other side as its own.
  const seen=new Set();
  const pools=pairs.filter(p=>p?.chainId==="solana"&&p.baseToken?.address===seed.mint&&address(p.pairAddress)&&address(p.quoteToken?.address))
   .filter(p=>{if(seen.has(p.pairAddress))return false;seen.add(p.pairAddress);return true;})
   .map(p=>{
    const cap=positive(p.marketCap)?p.marketCap:null;
    const liquidity=positive(p.liquidity?.usd)?p.liquidity.usd:null;
    const v24=positive(p.volume?.h24)?p.volume.h24:null,v6=positive(p.volume?.h6)?p.volume.h6:null;
    const h6=p.txns?.h6;
    const trades=count(h6?.buys)&&count(h6?.sells)?h6.buys+h6.sells:null;
    const age=Number.isSafeInteger(p.pairCreatedAt)&&p.pairCreatedAt<=now?now-p.pairCreatedAt:null;
    const reasons=[];
    for(const [key,value] of Object.entries({marketCapUsd:cap,poolLiquidityUsd:liquidity,volume24hUsd:v24,volume6hUsd:v6,trades6h:trades,ageMs:age}))
      if(value===null||value<COMMERCIAL_FLOORS[key])reasons.push(key);
    return {pair:p.pairAddress,dex:typeof p.dexId==="string"?p.dexId:null,quoteMint:p.quoteToken.address,quoteSymbol:p.quoteToken.symbol,
      marketCapUsd:cap,poolLiquidityUsd:liquidity,volume24hUsd:v24,volume6hUsd:v6,trades6h:trades,ageMs:age,
      commercialPass:reasons.length===0,reasons,solQuoted:p.quoteToken.address===WSOL,executionAuthorized:false};
   }).sort((a,b)=>Number(b.commercialPass)-Number(a.commercialPass)||(b.poolLiquidityUsd??0)-(a.poolLiquidityUsd??0)||a.pair.localeCompare(b.pair));
  const best=pools[0]??null;
  rows.push({...seed,best,pools:pools.slice(0,12),commercialPass:best?.commercialPass===true,discoveryBand:discoveryBand(best?.marketCapUsd,best?.commercialPass===true),executionAuthorized:false,
    nativeAdapter:seed.launchpad==="pump.fun"?"pumpswap-proof-required":"raydium-or-other-venue-proof-required"});
 }
 return rows.sort((a,b)=>Number(b.commercialPass)-Number(a.commercialPass)||(b.best?.marketCapUsd??0)-(a.best?.marketCapUsd??0)||a.mint.localeCompare(b.mint));
}
