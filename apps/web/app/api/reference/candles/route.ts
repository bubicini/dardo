import { NextResponse, type NextRequest } from "next/server";
import { addressPattern, normalizeCandles } from "../../../r07/reference-data";
export const runtime="nodejs";
export const dynamic="force-dynamic";
const intervals={"1m":["minute",1],"1D":["day",1],"5m":["minute",5],"15m":["minute",15],"1h":["hour",1],"4h":["hour",4]} as const;
export async function GET(request:NextRequest){
 const mint=request.nextUrl.searchParams.get("mint")??"",pool=request.nextUrl.searchParams.get("pool")??"",interval=request.nextUrl.searchParams.get("interval")??"";
 if(!addressPattern.test(mint)||!addressPattern.test(pool)||!Object.hasOwn(intervals,interval))return NextResponse.json({error:"Invalid reference query"},{status:400});
 const [frame,aggregate]=intervals[interval as keyof typeof intervals];
 try{
  const response=await fetch("https://api.geckoterminal.com/api/v2/networks/solana/pools/"+pool+"/ohlcv/"+frame+"?aggregate="+aggregate+"&limit=200&currency=token&token=base&include_empty_intervals=false",{next:{revalidate:180},signal:AbortSignal.timeout(8000)});
  if(!response.ok)throw Error("Reference unavailable");
  const rows=normalizeCandles(await response.json(),mint,Math.floor(Date.now()/1000));
  return NextResponse.json({source:"GeckoTerminal",mint,pool,interval,rows,retrievedAt:new Date().toISOString(),executionAuthorized:false},{headers:{"Cache-Control":"public, s-maxage=120, stale-while-revalidate=60"}});
 }catch{return NextResponse.json({error:"Reference candles unavailable",rows:[],executionAuthorized:false},{status:503,headers:{"Cache-Control":"no-store"}});}
}
