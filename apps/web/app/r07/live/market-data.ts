"use client";

import { useEffect, useState } from "react";
import { DEFAULT_MINT } from "./devnet";
import { createNativeSeriesCache, mergeNativeSnapshot } from "./native-series-cache.mjs";

export type Interval = "1m" | "5m" | "15m" | "1h" | "4h" | "1D";
export type NativeUsdCap = {marketCapUsd:number;usdPerSolPrice:number;solUsd:number;publishTime:number;supply:string;supplyDecimals:number;supplySlot:number;basis:"current-total-supply-and-sol-usd";executionAuthorized:false};
export type Token = {
  mint: string; pool: string; symbol: string; name: string;
  time?:number; decimals?:number; metadataUri?:string|null;
  indexedVolume24h?:{lamports:string|null;complete:boolean}|null;
  change24hBps?:string|null;
  reference?: { price: string; depth: string; slot: number; base?:string; quote?:string; observedAt?:number };
  usdCap?:NativeUsdCap|null;
};
export type UsdCandle = {time:number;open:number;high:number;low:number;close:number;quote:string;trades:number};
export type Candle = { time: number; open: string; high: string; low: string; close: string; quote: string; trades: number };
type Snapshot = {
  mint: string; timeframe: Interval; market?: Token; state: "live" | "partial" | "stale" | "empty";
  candles: Candle[];
  usdCandles?:UsdCandle[];
  usdHistory?:{basis:"historical-receiver-cpi-and-mint-supply";complete:boolean;matched:number;total:number;executionAuthorized:false}; spot: { price: string; time: number } | null;
  coverage: { since: number; through: number | null; gap: boolean; partialCandidate?: boolean; excluded?: number; audit?:{pages:number;done:boolean;headSeen:boolean;excluded:number;indexed:number;oldestSlot:number|null;migrationSeen?:boolean;endReason?:string|null} } | null;
  metrics: { volume24h: string; change24hBps: string | null; from: number; through: number } | null;
};
const nativeDisplayCache = createNativeSeriesCache<Snapshot>(12);
export const intervals: Interval[] = ["1m", "5m", "15m", "1h", "4h", "1D"];
export const mintPattern = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

export function useCatalog(mint: string) {
  const [markets, setMarkets] = useState<Token[]>([]);
  const [lookup, setLookup] = useState("");
  const [readiness, setReadiness] = useState<{ mint: string; open: boolean } | null>(null);
  const [configured, setConfigured] = useState<string[]>([DEFAULT_MINT]);
  // The shared catalog and configured mint list do not depend on the selected mint.
  useEffect(() => {
    const controller = new AbortController();
    let inFlight = false;
    const request = (path:string) => fetch(path, {
      cache:"no-store", signal:AbortSignal.any([controller.signal,AbortSignal.timeout(4000)])
    }).then(r=>r.ok?r.json():null);
    async function read() {
      if(inFlight||controller.signal.aborted)return;
      inFlight=true;
      try{
        await Promise.allSettled([
          request("/api/market-data?q=").then(data=>{
            if(!controller.signal.aborted&&Array.isArray(data?.markets))setMarkets(data.markets);
          }),
          request("/api/terminal?markets=1").then(data=>{
            if(!controller.signal.aborted&&Array.isArray(data?.mints))
              setConfigured(data.mints.filter((item:string)=>typeof item==="string"&&mintPattern.test(item)));
          })
        ]);
      }finally{inFlight=false;}
    }
    void read();
    const interval=setInterval(()=>{if(!document.hidden)void read();},12000);
    return()=>{controller.abort();clearInterval(interval);};
  },[]);
  useEffect(()=>{
    const controller=new AbortController();
    let inFlight=false;
    async function read(){
      if(inFlight||controller.signal.aborted)return;
      inFlight=true;
      try{
        const query=mint===DEFAULT_MINT?"?status=1":"?status=1&mint="+encodeURIComponent(mint);
        const response=await fetch("/api/market-data"+query,{cache:"no-store",signal:AbortSignal.any([controller.signal,AbortSignal.timeout(4000)])});
        const data=response.ok?await response.json():null;
        if(!controller.signal.aborted)setReadiness({mint,open:data?.open===true});
      }catch{if(!controller.signal.aborted)setReadiness({mint,open:false});}
      finally{inFlight=false;}
    }
    void read();
    const interval=setInterval(()=>{if(!document.hidden)void read();},12000);
    return()=>{controller.abort();clearInterval(interval);};
  },[mint]);
  async function resolve(mint: string) {
    if (!mintPattern.test(mint)) return;
    setLookup("Verifying on-chain pool…");
    try {
      const q = new URLSearchParams({ q: mint, resolve: "1" });
      const response = await fetch("/api/market-data?" + q, { cache: "no-store", signal: AbortSignal.timeout(12_000) });
      if (!response.ok) throw new Error();
      const data = await response.json();
      const match = (data.markets as Token[]).find(token => token.mint === mint);
      if (!match) { setLookup("Mint was outside the verified discovery window."); return; }
      setMarkets(rows => [...rows.filter(token => token.mint !== mint), match]);
      setLookup("");
    } catch { setLookup("On-chain lookup unavailable."); }
  }
  return { markets, resolve, lookup, configured, openingAllowed: readiness?.mint === mint ? readiness.open : null };
}

export function useNativeSeries(mint: string, timeframe: Interval, active: boolean) {
  const [series, setSeries] = useState<Snapshot | null>(()=>nativeDisplayCache.get(mint,timeframe));
  const [connection, setConnection] = useState<{ key: string; state: "loading" | "connected" | "disconnected" } | null>(null);
  const key = `${mint}:${timeframe}`;
  useEffect(() => {
    if (!active) return;
    const controller = new AbortController();
    let received = false, frame = 0, initialPending=false;
    // Display cache is not a stream baseline. A new connection must obtain its own full snapshot.
    let baseline:Snapshot|null=null;
    const queued: { part: Snapshot; tail: boolean }[] = [];
    setConnection({ key, state: "loading" });
    function resetBaseline(){
      baseline=null;queued.length=0;cancelAnimationFrame(frame);frame=0;
    }
    function accept(part: Snapshot, tail = false) {
      if (controller.signal.aborted || part?.mint !== mint || part?.timeframe !== timeframe || !Array.isArray(part.candles)) return false;
      if (queued.length >= 16) {resetBaseline();return false;}
      if(tail&&!baseline&&!queued.some(update=>!update.tail))return false;
      queued.push({ part, tail });
      if (!frame) frame = requestAnimationFrame(() => {
        frame = 0;
        if(controller.signal.aborted)return;
        for(const update of queued.splice(0))baseline=mergeNativeSnapshot(baseline,update.part,update.tail);
        if(baseline){nativeDisplayCache.put(baseline);setSeries(baseline);}
      });
      return true;
    }
    function initial() {
      if(initialPending||controller.signal.aborted)return;
      initialPending=true;
      const params = new URLSearchParams({ mint, interval: timeframe });
      void fetch("/api/market-data?" + params, { cache: "no-store", signal: AbortSignal.any([controller.signal, AbortSignal.timeout(4000)]) })
        .then(async response => {
          if (!response.ok) throw new Error();
          const data = await response.json();
          if (!received && !controller.signal.aborted && !accept(data))throw Error("Invalid chart snapshot");
        }).catch(() => {
          if (!received && !controller.signal.aborted) setConnection({ key, state: "disconnected" });
        }).finally(()=>{initialPending=false;});
    }
    const source = new EventSource("/api/market-data?" + new URLSearchParams({ mint, interval: timeframe, stream: "1" }));
    for (const type of ["snapshot", "tail"]) {
      source.addEventListener(type, (event: MessageEvent<string>) => {
        if(controller.signal.aborted)return;
        try {
          if (!accept(JSON.parse(event.data), type === "tail")) {
            received = false;resetBaseline();setConnection({key,state:"disconnected"});initial();
            return;
          }
          if (!received) {
            received = true;
            setConnection({ key, state: "connected" });
          }
        } catch {
          received = false;resetBaseline();setConnection({key,state:"disconnected"});initial();
        }
      });
    }
    source.onerror = () => {if(!controller.signal.aborted){received=false;resetBaseline();setConnection({key,state:"disconnected"});}};
    initial();
    // A 404 before the first indexed swap can permanently close EventSource.
    // Poll snapshots until actual receipts arrive; no synthetic candles.
    const recovery=setInterval(()=>{if(!received&&!document.hidden)initial();},12000);
    return () => { clearInterval(recovery);controller.abort(); source.close(); resetBaseline(); };
  }, [mint, timeframe, active, key]);
  return { snapshot: series?.mint === mint && series.timeframe === timeframe ? series : nativeDisplayCache.get(mint,timeframe),
    connection: connection?.key === key ? connection.state : "loading" };
}
