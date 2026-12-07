import type {PreviewMarket} from "../preview/fixtures";
// One editorial configuration; catalog refresh automatically re-evaluates it.
// Match exact normalized symbol/name only. Never invent a mint or image.
export const sceneRules={maxCapUsd:15_000_000,minLiquidityUsd:10_000,preferred:["SI","CLAUDIA","AVA","MASK","SATINU","JOB","BUTTCOIN","BATON"],center:"SUPER INU",excluded:["MIHAO"],allowOtherMarkets:false} as const;
const norm=(s:string)=>s.toUpperCase().replace(/[^A-Z0-9]/g,"");
export function selectSceneMarkets(markets:readonly PreviewMarket[],central:boolean,offset=0,limit=8){
 const eligible=markets.filter(m=>m.mint&&m.imageUrl&&typeof m.marketCapUsd==="number"&&m.marketCapUsd>0&&m.marketCapUsd<=sceneRules.maxCapUsd&&typeof m.liquidityUsd==="number"&&m.liquidityUsd>=sceneRules.minLiquidityUsd&&!sceneRules.excluded.some(x=>norm(x)===norm(m.symbol)||norm(x)===norm(m.name)));
 const byPreference=(name:string)=>eligible.find(m=>norm(m.symbol)===norm(name)||norm(m.name)===norm(name));
 const center=byPreference(sceneRules.center)??byPreference("SI");
 const pool=[...new Map(sceneRules.preferred.map(byPreference).filter((m):m is PreviewMarket=>!!m).map(m=>[m.mint,m])).values()];
 const others=(sceneRules.allowOtherMarkets?eligible:[]).filter(m=>!pool.some(a=>a.mint===m.mint));
 const rest=[...pool,...others].filter(m=>!central||m.mint!==center?.mint);
 const start=rest.length?offset%rest.length:0;
 return {center:central?center:undefined,coins:[...rest.slice(start),...rest.slice(0,start)].slice(0,limit)};
}
