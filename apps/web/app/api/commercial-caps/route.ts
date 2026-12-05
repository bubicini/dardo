import {PublicKey} from "@solana/web3.js";
import {marketIdentity} from "@adaptive-perps/sdk/market";
import {privateRpcConfig,isPrivateRequest} from "../terminal/upstream";
import type {NextRequest} from "next/server";
export const runtime="nodejs";
export const dynamic="force-dynamic";
const seeds=[["TROLL","Troll","5UUH9RTDiSpq6HKS6bp4NdU9PNJpXRXuiw6ShBTBhgH2",null],["CLAUDIA","CLAUDIA","2j5SaS7xy776qCBpyPQbZjyQSAtKiFgrwjfErthnW2ZM","Fe7bpDYCs74GqiCUF14HwgUMToPKV1d9mDYVX5BTohFr"],["mihao","mihao","4CxjZyMNoF1p6eXHXHv1TWpS2X47CuUmLwtGe18spump","Ho1aSG6WGH1FfXdEHrK2f4Ggt1Hoxo9s5jcLMDqeyeBz"],["NIO","NIO","7SL2VnfYsChvog5oQY9Nmtqu1wceaMiQzWoqoLQpump","B4Wmjc6PvjCtU3qSVS3eTT9Mr4M5V5jBkRQctWANTc71"],["STONK","STONK","6GmAFSYs4gk3FDao5FzzySQpPZaWsa4rUJHacpMpUNgx","zxTpi4BtaWX3mgdAPoezkMD1hxx8CdeCfrqXMWvSCLX"],["ZCAT","ZCAT","HcRLc9VDgjLeK154xDawfb1dmVJ98DoSqcwTHGqiDeJR","BTccxxTFi7a9xJTE1exKn38Jgie35s6gNeRxd8DM61Rc"],["SI","SI","DEW9dSN6QpWyNthphCpMmAbZP1Q4cEKR9xQXAri98WDP","B4VFURUHHzyt8YzBGBV9jiarBvjh1EbMAbRNBnNqaxUD"],["MASK","MASK","HuAXPyDWDaMYFKuwQHpqL1oPnj93zdzWmtvFGzCeCUa7","4GWh5saKgzoukhhj4Rh3p5FmPU6yPuAexV6FaH5JQYfm"]] as const;
const WSOL="So11111111111111111111111111111111111111112";
type Row={mint:string;pool:string;symbol:string;name:string;marketCapUsd:number;usdPerSolPrice:number|null;observedAt:number};
type Pair={chainId?:string;pairAddress?:string;baseToken?:{address?:string};quoteToken?:{address?:string};priceNative?:string;marketCap?:number;liquidity?:{usd?:number}};
let cache:Row[]=[];let nextRead=0;let inflight:Promise<void>|null=null;
async function refresh(){
  try{
    const r=await fetch("https://api.dexscreener.com/tokens/v1/solana/"+seeds.map(s=>s[2]).join(","),{redirect:"error",cache:"no-store",signal:AbortSignal.timeout(6000)});
    if(!r.ok)throw Error("source");
    const raw=await r.text();if(raw.length>4_000_000)throw Error("size");
    const pairs=JSON.parse(raw) as Pair[];if(!Array.isArray(pairs)||pairs.length>3000)throw Error("shape");
    const observedAt=Date.now();
    cache=seeds.flatMap(([symbol,name,mint,known])=>{
      const pool=known??marketIdentity(new PublicKey(mint)).pool.toBase58();
      const p=pairs.find(x=>x.chainId==="solana"&&x.pairAddress===pool&&x.baseToken?.address===mint);
      const cap=p?.marketCap,native=Number(p?.priceNative);
      if(typeof cap!=="number"||!Number.isFinite(cap)||cap<=0||cap>1e15||!(Number(p?.liquidity?.usd)>0))return [];
      const factor=p?.quoteToken?.address===WSOL&&native>0&&Number.isFinite(native)?cap/native:null;
      return [{mint,pool,symbol,name,marketCapUsd:cap,usdPerSolPrice:factor!==null&&Number.isFinite(factor)&&factor>0?factor:null,observedAt}];
    });
  }catch{ /* no fabricated FDV or stale indefinitely */ }
}
export async function GET(request:NextRequest){
  const cfg=privateRpcConfig(process.env);
  if(!cfg||!isPrivateRequest(request,cfg.codespace))return Response.json({markets:[]},{status:403});
  if(request.nextUrl.searchParams.size)return Response.json({markets:[]},{status:400});
  if(Date.now()>=nextRead&&!inflight){nextRead=Date.now()+30000;inflight=refresh().finally(()=>{inflight=null;});}
  if(inflight)await inflight;
  return Response.json({markets:cache.filter(r=>Date.now()-r.observedAt<=90000),source:"DEX Screener",executionAuthorized:false},{headers:{"Cache-Control":"no-store"}});
}
