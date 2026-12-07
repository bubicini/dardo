import { NextResponse } from "next/server";
import { mergeTrending, normalizeTrending, enrichMarketCaps, compareReferenceMarketCap, type ReferenceMarket } from "../../../r07/alpha/reference-data";
export const runtime="nodejs";
export const dynamic="force-dynamic";
const headers={"Cache-Control":"public, s-maxage=180, stale-while-revalidate=60"};
const pageCount=5,ttl=180000;
type Catalog={source:"GeckoTerminal";markets:ReferenceMarket[];retrievedAt:string;pages:number;requestedPages:number;executionAuthorized:false};
let cached:Catalog|undefined,until=0,flight:Promise<Catalog>|undefined,backoffUntil=0;
async function load():Promise<Catalog>{
 const pages:ReferenceMarket[][]=[];
 for(let page=1;page<=pageCount;page++){
  try{
   const response=await fetch("https://api.geckoterminal.com/api/v2/networks/solana/trending_pools?include=base_token%2Cquote_token%2Cdex&duration=1h&page="+page,{next:{revalidate:180},signal:AbortSignal.timeout(5000)});
   if(!response.ok)break;
   const payload:unknown=await response.json();
   if(!payload||typeof payload!=="object"||!("data" in payload)||!Array.isArray(payload.data))break;
   if(!payload.data.length)break;
   pages.push(normalizeTrending(payload));
  }catch{break;}
 }
 if(!pages.length)throw Error("No source response");
 let markets=mergeTrending(pages);
 const missing=markets.filter(m=>m.marketCapUsd===null).map(m=>m.mint);
 for(let i=0;i<missing.length;i+=30){
  try{
   const batch=missing.slice(i,i+30);
   const response=await fetch("https://api.dexscreener.com/tokens/v1/solana/"+batch.join(","),{next:{revalidate:180},signal:AbortSignal.timeout(5000)});
   if(!response.ok)break;
   const data:unknown=await response.json();
   if(!Array.isArray(data))break;
   markets=enrichMarketCaps(markets,data);
  }catch{break;}
 }
 return {source:"GeckoTerminal",markets:markets.sort(compareReferenceMarketCap),retrievedAt:new Date().toISOString(),pages:pages.length,requestedPages:pageCount,executionAuthorized:false};
}
export async function GET(){
 try{
  const now=Date.now();
  if(cached&&now<until)return NextResponse.json(cached,{headers});
  if(now<backoffUntil){if(cached&&now-Date.parse(cached.retrievedAt)<600000)return NextResponse.json(cached,{headers});throw Error("Reference cooling down");}
  if(!flight)flight=load().then(d=>{cached=d;until=Date.now()+ttl;return d;}).catch(e=>{backoffUntil=Date.now()+60000;throw e;}).finally(()=>{flight=undefined;});
  return NextResponse.json(await flight,{headers});
 }catch{return NextResponse.json({source:"GeckoTerminal",error:"Market reference temporarily unavailable",markets:[],executionAuthorized:false},{status:503,headers:{"Cache-Control":"no-store"}});}
}
