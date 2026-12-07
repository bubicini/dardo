import { NextResponse } from "next/server";
import { mergeTrending, normalizeTrending, enrichMarketCaps, enrichReferenceImages, compareReferenceMarketCap, type ReferenceMarket } from "../../../r07/alpha/reference-data";
export const runtime="nodejs";
export const dynamic="force-dynamic";
const headers={"Cache-Control":"public, s-maxage=180, stale-while-revalidate=60"};
const pageCount=5,ttl=180000;
type Catalog={source:"GeckoTerminal";markets:ReferenceMarket[];retrievedAt:string;pages:number;requestedPages:number;executionAuthorized:false};
let cached:Catalog|undefined,until=0,flight:Promise<Catalog>|undefined,backoffUntil=0;
async function load():Promise<Catalog>{
 const pages:ReferenceMarket[][]=[];
 async function readPage(page:number){
  const response=await fetch("https://api.geckoterminal.com/api/v2/networks/solana/trending_pools?include=base_token%2Cquote_token%2Cdex&duration=1h&page="+page,{next:{revalidate:180},signal:AbortSignal.timeout(5000)});
  if(!response.ok)throw Error("Reference provider unavailable");
  const payload:unknown=await response.json();
  if(!payload||typeof payload!=="object"||!("data" in payload)||!Array.isArray(payload.data))throw Error("Unexpected reference response");
  return {rows:normalizeTrending(payload),empty:!payload.data.length};
 }
 // At most three concurrent calls first; don't extend the batch after a failed page.
 for(const batch of [[1,2,3],[4,5]]){
  const results=await Promise.allSettled(batch.map(readPage));
  for(const result of results)if(result.status==="fulfilled"&&!result.value.empty)pages.push(result.value.rows);
  if(results.some(r=>r.status==="rejected"||r.value.empty))break;
 }
 if(!pages.length)throw Error("No source response");
 let markets=mergeTrending(pages);
 const missing=markets.filter(m=>m.marketCapUsd===null||!m.imageUrl).map(m=>m.mint);
 const batches=Array.from({length:Math.ceil(missing.length/30)},(_,i)=>missing.slice(i*30,i*30+30));
 const enrichments=await Promise.allSettled(batches.map(async batch=>{
   const response=await fetch("https://api.dexscreener.com/tokens/v1/solana/"+batch.join(","),{next:{revalidate:180},signal:AbortSignal.timeout(5000)});
   if(!response.ok)throw Error("Market cap provider unavailable");
   const data:unknown=await response.json();
   if(!Array.isArray(data))throw Error("Invalid cap response");
   return data;
 }));
 for(const result of enrichments)if(result.status==="fulfilled")markets=enrichReferenceImages(enrichMarketCaps(markets,result.value),result.value);
 return {source:"GeckoTerminal",markets:markets.sort(compareReferenceMarketCap),retrievedAt:new Date().toISOString(),pages:pages.length,requestedPages:pageCount,executionAuthorized:false};
}
export async function GET(){
 try{
  const now=Date.now();
  if(cached&&now<until)return NextResponse.json(cached,{headers});
  if(now<backoffUntil){if(cached&&now-Date.parse(cached.retrievedAt)<600000)return NextResponse.json(cached,{headers});throw Error("Reference cooling down");}
  if(!flight)flight=load().then(d=>{cached=d;until=Date.now()+ttl;return d;}).catch(e=>{backoffUntil=Date.now()+60000;throw e;}).finally(()=>{flight=undefined;});
  return NextResponse.json(await flight,{headers});
 }catch{if(cached&&Date.now()-Date.parse(cached.retrievedAt)<600000)return NextResponse.json(cached,{headers:{"Cache-Control":"public, s-maxage=60"}});return NextResponse.json({source:"GeckoTerminal",error:"Market reference temporarily unavailable",markets:[],executionAuthorized:false},{status:503,headers:{"Cache-Control":"no-store"}});}
}
