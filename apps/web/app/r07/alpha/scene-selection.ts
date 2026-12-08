import type {PreviewMarket} from "../preview/fixtures";
// Editorial scenes share the catalog; no individual API requests or manual favorites.
export const sceneRules={minCapUsd:500_000,maxCapUsd:15_000_000,minLiquidityUsd:10_000} as const;
export const NIO_MINT="7SL2VnfYsChvog5oQY9Nmtqu1wceaMiQzWoqoLQpump";
export function editorialTokenAllowed(m:{mint?:string;symbol?:string;name?:string}){return m.mint!==NIO_MINT&&![m.symbol,m.name].some(s=>s?.trim().toLowerCase()==="nio");}
export function selectSceneMarkets(markets:readonly PreviewMarket[],central:boolean,offset=0,limit=8){
 const excluded=(value:string)=>/^(nihao|mihao)$/.test(value.toLowerCase().replace(/[^a-z]/g,""));
 const eligible=markets.filter(m=>editorialTokenAllowed(m)&&!excluded(m.symbol)&&!excluded(m.name)&&m.mint&&m.imageUrl&&typeof m.marketCapUsd==="number"&&Number.isFinite(m.marketCapUsd)&&m.marketCapUsd>=sceneRules.minCapUsd&&m.marketCapUsd<=sceneRules.maxCapUsd&&typeof m.liquidityUsd==="number"&&m.liquidityUsd>=sceneRules.minLiquidityUsd).sort((a,b)=>b.marketCapUsd!-a.marketCapUsd!||(a.mint??"").localeCompare(b.mint??""));
 const unique=[...new Map(eligible.map(m=>[m.mint,m])).values()];
 const center=central?unique[0]:undefined;
 const pool=unique.slice(central?1:0,central?limit+1:limit);
 // Rotate the placement, not the priority of admitted tokens.
 const start=pool.length?offset%pool.length:0;
 return {center,coins:[...pool.slice(start),...pool.slice(0,start)]};
}
