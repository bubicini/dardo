import { NextResponse } from "next/server";
import { mergeTrending, normalizeTrending } from "../../../r07/alpha/reference-data";
export const runtime="nodejs";
export const dynamic="force-dynamic";
const headers={"Cache-Control":"public, s-maxage=90, stale-while-revalidate=60"};
export async function GET(){
 try{
  const pages=await Promise.allSettled([1,2,3].map(async page=>{
   const response=await fetch("https://api.geckoterminal.com/api/v2/networks/solana/trending_pools?include=base_token%2Cquote_token%2Cdex&duration=1h&page="+page,{next:{revalidate:120},signal:AbortSignal.timeout(8000)});
   if(!response.ok)throw Error("Reference provider unavailable");
   const payload:unknown=await response.json();
   if(!payload||typeof payload!=="object"||!("data" in payload)||!Array.isArray(payload.data))throw Error("Unexpected reference response");
   return normalizeTrending(payload);
  }));
  const valid=pages.flatMap(p=>p.status==="fulfilled"?[p.value]:[]);
  if(!valid.length)throw Error("No source response");
  return NextResponse.json({source:"GeckoTerminal",markets:mergeTrending(valid),retrievedAt:new Date().toISOString(),pages:valid.length,requestedPages:3,executionAuthorized:false},{headers});
 }catch{return NextResponse.json({source:"GeckoTerminal",error:"Market reference temporarily unavailable",markets:[],executionAuthorized:false},{status:503,headers:{"Cache-Control":"no-store"}});}
}
