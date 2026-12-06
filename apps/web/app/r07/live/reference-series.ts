"use client";
import {useEffect,useState} from "react";
import {addressPattern,referenceMark,type ReferenceCandle} from "../reference-data";
import type {Interval,Candle} from "./market-data";
export type DisplayCandle=Omit<Candle,"quote">&{quote?:string;providerVolume?:number};
export function useReferenceSeries(mint:string,pool:string|undefined,timeframe:Interval,active:boolean){
 const scope=mint+":"+pool+":"+timeframe;
 const [snapshot,setSnapshot]=useState<{scope:string;rows:DisplayCandle[];retrievedAt:string}|null>(null);
 useEffect(()=>{
  if(!active||!pool||!addressPattern.test(mint)||!addressPattern.test(pool))return;
  const controller=new AbortController();
  const read=async()=>{
   try{
    const r=await fetch("/api/reference/candles?"+new URLSearchParams({mint,pool,interval:timeframe}),{signal:AbortSignal.any([controller.signal,AbortSignal.timeout(10000)])});
    if(!r.ok)throw Error();
    const d=await r.json();
    if(d.source!=="GeckoTerminal"||d.mint!==mint||d.pool!==pool||d.interval!==timeframe||d.executionAuthorized!==false||!Array.isArray(d.rows))throw Error();
    const rows:DisplayCandle[]=[];
    for(const x of d.rows as ReferenceCandle[]){
     const o=referenceMark(x.open),h=referenceMark(x.high),l=referenceMark(x.low),v=referenceMark(x.close);
     if(o===null||h===null||l===null||v===null)continue;
     rows.push({time:x.time,open:String(o),high:String(h),low:String(l),close:String(v),trades:0,...(typeof x.volume==="number"&&Number.isFinite(x.volume)&&x.volume>=0?{providerVolume:x.volume}:{})});
    }
    if(!controller.signal.aborted)setSnapshot({scope,rows,retrievedAt:d.retrievedAt});
   }catch{/* keep the last verified reference for this scope, never synthetic data */}
  };
  void read();const timer=setInterval(()=>{if(!document.hidden)void read()},180000);
  return()=>{controller.abort();clearInterval(timer)};
 },[mint,pool,timeframe,active,scope]);
 return snapshot?.scope===scope?snapshot:null;
}
