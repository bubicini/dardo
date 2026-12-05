import {privateRpcConfig,isPrivateRequest} from "../terminal/upstream";
import type {NextRequest} from "next/server";
export const runtime="nodejs";
export const dynamic="force-dynamic";
const MINT="5UUH9RTDiSpq6HKS6bp4NdU9PNJpXRXuiw6ShBTBhgH2",POOL="4w2cysotX6czaUGmmWg13hDpY4QEMG2CzeKYEQyK9Ama",WSOL="So11111111111111111111111111111111111111112";
const frames:Record<string,[string,number,number]>={"1m":["minute",1,60],"5m":["minute",5,300],"15m":["minute",15,900],"1h":["hour",1,3600],"4h":["hour",4,14400],"1D":["day",1,86400]};
type Candle={time:number;open:number;high:number;low:number;close:number};
type Result={mint:string;pool:string;interval:string;source:"GeckoTerminal";observedAt:number;candles:Candle[];executionAuthorized:false};
const cache=new Map<string,Result>(),pending=new Map<string,Promise<Result|null>>(),next=new Map<string,number>();
async function load(interval:string):Promise<Result|null>{
 try{
  const [unit,aggregate,seconds]=frames[interval],url=new URL("https://api.geckoterminal.com/api/v2/networks/solana/pools/"+POOL+"/ohlcv/"+unit);
  url.search=new URLSearchParams({aggregate:String(aggregate),limit:"300",currency:"token",token:"base",include_empty_intervals:"false"}).toString();
  const res=await fetch(url,{cache:"no-store",redirect:"error",signal:AbortSignal.timeout(7000),headers:{accept:"application/json;version=20230203"}});
  if(!res.ok)return null;
  const raw=await res.text();if(raw.length>500000)return null;
  const body=JSON.parse(raw),rows=body?.data?.attributes?.ohlcv_list;
  if(body?.meta?.base?.address!==MINT||body?.meta?.quote?.address!==WSOL||!Array.isArray(rows)||rows.length>300)return null;
  const observedAt=Date.now(),seen=new Set<number>(),candles:Candle[]=[];
  for(const row of rows){
   if(!Array.isArray(row)||row.length!==6)return null;
   const [time,open,high,low,close]=row;
   if(!Number.isSafeInteger(time)||time<=0||time>Math.floor(observedAt/1000)+60||time%seconds!==0||seen.has(time)||![open,high,low,close].every(v=>typeof v==="number"&&Number.isFinite(v)&&v>0&&v<=100000)||high<Math.max(open,close,low)||low>Math.min(open,close,high))return null;
   seen.add(time);candles.push({time,open,high,low,close});
  }
  candles.sort((a,b)=>a.time-b.time);
  if(candles.length<2)return null;
  const result:Result={mint:MINT,pool:POOL,interval,source:"GeckoTerminal",observedAt,candles,executionAuthorized:false};cache.set(interval,result);return result;
 }catch{return null;}
}
export async function GET(request:NextRequest){
 const cfg=privateRpcConfig(process.env),q=request.nextUrl.searchParams,interval=q.get("interval")??"";
 const headers={"Cache-Control":"no-store"};
 if(!cfg||!isPrivateRequest(request,cfg.codespace)||q.get("mint")!==MINT||!Object.hasOwn(frames,interval)||q.size!==2)return Response.json({ok:false},{status:403,headers});
 const now=Date.now();
 if(now>=(next.get(interval)??0)&&!pending.has(interval)){
  // Six fixed intervals, at most one public request per interval per minute.
  next.set(interval,now+60000);pending.set(interval,load(interval).finally(()=>pending.delete(interval)));
 }
 if(pending.has(interval))await pending.get(interval);
 const result=cache.get(interval);
 return result&&now-result.observedAt<180000?Response.json(result,{headers}):Response.json({ok:false},{status:503,headers});
}
