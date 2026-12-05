"use client";
import {useEffect,useState} from "react";
export type CommercialCap={mint:string;pool:string;symbol:string;name:string;marketCapUsd:number;usdPerSolPrice:number|null;observedAt:number};
export function capText(n:number|null|undefined){
 if(n==null||!Number.isFinite(n)||n<=0)return "—";
 const fmt=(v:number)=>v.toFixed(v>=100?0: v>=10?1:2).replace(/(\.\d*?)0+$/,"$1").replace(/\.$/,"");
 return "$"+(n>=1e9?fmt(n/1e9)+"B":n>=1e6?fmt(n/1e6)+"M":n>=1e3?fmt(n/1e3)+"K":fmt(n));
}
export function markCap(mark:bigint|string,basis?:CommercialCap){
 const value=Number(mark)/1e18*(basis?.usdPerSolPrice??0);
 return Number.isFinite(value)&&value>0?value:null;
}
export function useCommercialCaps(){
 const [rows,setRows]=useState<CommercialCap[]>([]);
 useEffect(()=>{
  const c=new AbortController();let running=false;
  async function poll(){
   if(running||document.hidden)return;running=true;
   try{const res=await fetch("/api/commercial-caps",{cache:"no-store",signal:AbortSignal.any([c.signal,AbortSignal.timeout(8000)])});
    const body=await res.json();if(!res.ok||!Array.isArray(body.markets))throw Error("caps");
    if(!c.signal.aborted)setRows(body.markets.filter((r:CommercialCap)=>typeof r.mint==="string"&&typeof r.marketCapUsd==="number"&&r.marketCapUsd>0&&Number.isFinite(r.marketCapUsd)&&Date.now()-r.observedAt<=90000));
   }catch{if(!c.signal.aborted)setRows([]);}finally{running=false;}
  }
  void poll();const timer=setInterval(poll,30000);const wake=()=>{if(!document.hidden)void poll();};document.addEventListener("visibilitychange",wake);
  return()=>{c.abort();clearInterval(timer);document.removeEventListener("visibilitychange",wake);};
 },[]);
 return rows.filter(r=>Date.now()-r.observedAt<=90000);
}
