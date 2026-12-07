import {NextResponse,type NextRequest} from "next/server";
import {savedReferenceMints,normalizeSelectedReference,normalizeDexReferences,enrichMarketCaps,enrichReferenceImages} from "../../../r07/alpha/reference-data";
export const runtime="nodejs";
export const dynamic="force-dynamic";
export async function GET(request:NextRequest){
 const params=request.nextUrl.searchParams,mint=params.get("mint")??"";
 if(params.size!==1||!savedReferenceMints.some(m=>m===mint))return NextResponse.json({error:"Unsupported saved reference",executionAuthorized:false},{status:400});
 let market=null;
 try{
  const url="https://api.geckoterminal.com/api/v2/networks/solana/tokens/"+mint+"/pools?include=base_token%2Cquote_token%2Cdex&page=1";
  const response=await fetch(url,{next:{revalidate:180},signal:AbortSignal.timeout(5000)});
  if(response.ok)market=normalizeSelectedReference(await response.json(),mint);
 }catch{}
 if(!market||!market.imageUrl||market.marketCapUsd===null){
  try{
   const response=await fetch("https://api.dexscreener.com/tokens/v1/solana/"+mint,{next:{revalidate:180},signal:AbortSignal.timeout(5000)});
   if(response.ok){const payload:unknown=await response.json();market=market?enrichReferenceImages(enrichMarketCaps([market],payload),payload)[0]:normalizeDexReferences(payload,[mint],0)[0]??null;}
  }catch{}
 }
 if(!market)return NextResponse.json({mint,error:"Reference temporarily unavailable",executionAuthorized:false},{status:503,headers:{"Cache-Control":"no-store"}});
 return NextResponse.json({source:"GeckoTerminal",mint,market,retrievedAt:new Date().toISOString(),executionAuthorized:false},{headers:{"Cache-Control":"public, s-maxage=180, stale-while-revalidate=60"}});
}
