"use client";

import { useEffect, useState } from "react";
import { DEFAULT_MINT } from "./devnet";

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
export const intervals: Interval[] = ["1m", "5m", "15m", "1h", "4h", "1D"];
export const mintPattern = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

export function useCatalog(mint: string) {
  const [markets, setMarkets] = useState<Token[]>([]);
  const [lookup, setLookup] = useState("");
  const [readiness, setReadiness] = useState<{ mint: string; open: boolean } | null>(null);
  const [configured, setConfigured] = useState<string[]>([DEFAULT_MINT]);
  useEffect(() => {
    const controller = new AbortController();
    async function read() {
      const statusQuery = mint === DEFAULT_MINT ? "?status=1" : `?status=1&mint=${encodeURIComponent(mint)}`;
      const responses = await Promise.allSettled(["/api/market-data?q=", "/api/market-data" + statusQuery, "/api/terminal?markets=1"].map(path => fetch(path,
        { cache: "no-store", signal: AbortSignal.any([controller.signal, AbortSignal.timeout(4000)]) }).then(r => r.ok ? r.json() : null)));
      if (controller.signal.aborted) return;
      const [catalog, status, execution] = responses;
      if (catalog.status === "fulfilled" && Array.isArray(catalog.value?.markets)) setMarkets(catalog.value.markets);
      setReadiness({ mint, open: status.status === "fulfilled" && status.value?.open === true });
      if (execution.status === "fulfilled" && Array.isArray(execution.value?.mints)) {
        setConfigured(execution.value.mints.filter((item: string) => typeof item === "string" && mintPattern.test(item)));
      }
    }
    void read();
    const interval = setInterval(() => { if (!document.hidden) void read(); }, 12_000);
    return () => { controller.abort(); clearInterval(interval); };
  }, [mint]);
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
  const [series, setSeries] = useState<Snapshot | null>(null);
  const [connection, setConnection] = useState<{ key: string; state: "loading" | "connected" | "disconnected" } | null>(null);
  const key = `${mint}:${timeframe}`;
  useEffect(() => {
    if (!active) return;
    const controller = new AbortController();
    let received = false, frame = 0;
    const queued: { part: Snapshot; tail: boolean }[] = [];
    setConnection({ key, state: "loading" });
    function accept(part: Snapshot, tail = false) {
      if (part?.mint !== mint || part?.timeframe !== timeframe || !Array.isArray(part.candles)) return;
      if (queued.length >= 16) {
        queued.length = 0;
        return false;
      }
      queued.push({ part, tail });
      if (!frame) frame = requestAnimationFrame(() => {
        frame = 0;
        const batch = queued.splice(0);
        setSeries(previous => batch.reduce<Snapshot | null>((current, update) => {
          const item = update.part;
          if (!update.tail) return item;
          if (current?.mint !== mint || current.timeframe !== timeframe) return current;
          const start = item.candles[0]?.time ?? Infinity;
          return { ...item, candles: [...current.candles.filter(row => row.time < start), ...item.candles].slice(-420) };
        }, previous));
      });
      return true;
    }
    function initial() {
      const params = new URLSearchParams({ mint, interval: timeframe });
      void fetch("/api/market-data?" + params, { cache: "no-store", signal: AbortSignal.any([controller.signal, AbortSignal.timeout(4000)]) })
        .then(async response => {
          if (!response.ok) throw new Error();
          const data = await response.json();
          if (!received && !controller.signal.aborted) accept(data);
        }).catch(() => {
          if (!received && !controller.signal.aborted) setConnection({ key, state: "disconnected" });
        });
    }
    const source = new EventSource("/api/market-data?" + new URLSearchParams({ mint, interval: timeframe, stream: "1" }));
    for (const type of ["snapshot", "tail"]) {
      source.addEventListener(type, (event: MessageEvent<string>) => {
        try {
          if (!accept(JSON.parse(event.data), type === "tail")) {
            received = false;
            initial();
            return;
          }
          if (!received) {
            received = true;
            setConnection({ key, state: "connected" });
          }
        } catch {
          received = false;
          initial();
        }
      });
    }
    source.onerror = () => { received = false; setConnection({ key, state: "disconnected" }); };
    initial();
    // A 404 before the first indexed swap can permanently close EventSource.
    // Poll snapshots until actual receipts arrive; no synthetic candles.
    const recovery=setInterval(()=>{if(!received&&!document.hidden)initial();},12000);
    return () => { clearInterval(recovery);controller.abort(); source.close(); cancelAnimationFrame(frame); };
  }, [mint, timeframe, active, key]);
  return { snapshot: series?.mint === mint && series.timeframe === timeframe ? series : null,
    connection: connection?.key === key ? connection.state : "loading" };
}
