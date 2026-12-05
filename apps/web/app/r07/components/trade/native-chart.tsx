"use client";

import { useEffect, useRef, useState } from "react";
import {
  CandlestickSeries, ColorType, HistogramSeries, PriceScaleMode, createChart, type IChartApi, type IPriceLine,
  type ISeriesApi, type Time, type UTCTimestamp,
} from "lightweight-charts";
import { intervals, useNativeSeries, type Candle, type UsdCandle, type Interval } from "../../live/market-data";
import { OracleMarkChart } from "./oracle-mark-chart";
import type { MarkPoint } from "../../live/oracle-mark-series";
import { compactSol } from "../../live/admission";
import { tokenPriceText, usdCapText, validUsdCap } from "../../live/commercial-caps";

type Overlay = { label: string; price: string; color: string };
// Display-only decimal tick size: reciprocal must be an exact safe integer.
// Do not change the 1e18 fixed-point price inputs or settlement arithmetic.
const SOL_MIN_MOVE = 1e-12;
const decimal = (value: string) => Number(value) / 1e18;
const timeFormat = new Intl.DateTimeFormat("en", { timeZone: "UTC", dateStyle: "short", timeStyle: "short" });
const validPrice = (value: string) => /^\d+$/.test(value) && Number.isFinite(decimal(value)) && decimal(value) > 0;
const candlestick = (row: Candle) => ({ time: row.time as UTCTimestamp, open: decimal(row.open), high: decimal(row.high),
  low: decimal(row.low), close: decimal(row.close) });
const validUsdRow=(row:UsdCandle)=>Number.isSafeInteger(row.time)&&row.time>0&&[row.open,row.high,row.low,row.close].every(n=>Number.isFinite(n)&&n>0)&&row.high>=Math.max(row.open,row.close,row.low)&&row.low<=Math.min(row.open,row.close,row.high);
const volume = (row: Candle) => ({ time: row.time as UTCTimestamp, value: Number(row.quote) / 1e9,
  color: BigInt(row.close) >= BigInt(row.open) ? "#008a54" : "#983b47" });

export function NativeChart({ mint, active, overlays, marks, markStatus }: { mint: string; active: boolean; overlays: Overlay[]; marks?: MarkPoint[]; markStatus?: string }) {
  const [timeframe, setTimeframe] = useState<Interval>("5m");
  const [autoScale,setAutoScale]=useState(true);
  const [logScale,setLogScale]=useState(false);
  const scaleRef=useRef({autoScale,logScale});scaleRef.current={autoScale,logScale};
  const { snapshot, connection } = useNativeSeries(mint, timeframe, active);
  const mount = useRef<HTMLDivElement>(null);
  const hover = useRef<HTMLOutputElement>(null);
  const current = useRef<{ chart: IChartApi; trades: ISeriesApi<"Candlestick">; volume: ISeriesApi<"Histogram">; lines: IPriceLine[] } | null>(null);
  const rendered = useRef<{ timeframe: Interval; rows: Candle[]; count:number; usd:boolean } | null>(null);
  const usdCap=snapshot?.market?.usdCap;
  const historical=snapshot?.usdHistory?.executionAuthorized===false&&snapshot.usdHistory.basis==="historical-receiver-cpi-and-mint-supply"&&Array.isArray(snapshot.usdCandles)?snapshot.usdCandles.filter(validUsdRow):[];
  const [denomination,setDenomination]=useState<"USD"|"SOL">("USD");
  const usd=denomination==="USD"&&historical.length>0;
  const factor=usd&&validUsdCap(usdCap)?usdCap.usdPerSolPrice:1;
  const formatter=usd?usdCapText:tokenPriceText;
  const formatRef=useRef(formatter);formatRef.current=formatter;
  const hasData=Boolean(active&&snapshot?.candles.length);
  const overlayKey = JSON.stringify(overlays);
  const markFallback = active && factor > 0 && !hasData && Boolean(marks?.length);
  const partial = snapshot?.coverage?.partialCandidate === true;
  useEffect(() => {
    if (!hasData || !mount.current) return;
    const chart = createChart(mount.current, {
      autoSize: true, layout: { background: { type: ColorType.Solid, color: "#060607" }, textColor: "#a5aca8", attributionLogo: true },
      grid: { vertLines: { color: "#151719" }, horzLines: { color: "#151719" } },
      rightPriceScale: { borderColor: "#242426", autoScale:scaleRef.current.autoScale, mode:scaleRef.current.logScale?PriceScaleMode.Logarithmic:PriceScaleMode.Normal, scaleMargins:{top:0.14,bottom:0.14} }, timeScale: { timeVisible: true, borderColor: "#242426", rightOffset: 4, barSpacing:7, minBarSpacing:2 },
      localization: { locale: "en-GB", timeFormatter: (time: Time) => typeof time === "number" ? timeFormat.format(time * 1000) + " UTC" : String(time) },
    });
    const trades = chart.addSeries(CandlestickSeries, {
      upColor: "#00ff8d", downColor: "#ff676e", borderVisible: false, wickUpColor: "#00ff8d", wickDownColor: "#ff676e",
      priceFormat: { type: "custom", minMove: SOL_MIN_MOVE, formatter: (value:number)=>formatRef.current(value) },
    });
    const histogram = chart.addSeries(HistogramSeries, { priceFormat: { type: "volume" }, lastValueVisible: false, priceLineVisible: false }, 1);
    chart.panes()[1]?.setHeight(62);
    const view = { chart, trades, volume: histogram, lines: [] };
    current.current = view;
    chart.subscribeCrosshairMove(event => {
      const row = event.seriesData.get(trades);
      const bar = event.seriesData.get(histogram);
      if (!hover.current) return;
      hover.current.textContent = row && "open" in row ?
        `O ${formatRef.current(row.open)}  H ${formatRef.current(row.high)}  L ${formatRef.current(row.low)}  C ${formatRef.current(row.close)}  V ${bar && "value" in bar && Number.isSafeInteger(Math.round(bar.value*1e9)) ? compactSol(BigInt(Math.round(bar.value*1e9))) : "—"}` : "";
    });
    return () => { chart.remove(); current.current = null; rendered.current = null; };
  }, [hasData, mint]);

  useEffect(() => {
    const view = current.current;
    const rows = snapshot?.candles;
    if(!view||!rows?.length||rows.some(row=>![row.open,row.high,row.low,row.close].every(validPrice)))return;
    const previous=rendered.current;
    if(!previous||previous.usd!==usd){
      if(hover.current)hover.current.textContent="";
      view.trades.applyOptions({priceFormat:{type:"custom",minMove:usd?0.01:SOL_MIN_MOVE,formatter:(value:number)=>formatRef.current(value)}});
    }
    // Missing historical conversions remain blank. Never substitute today's
    // multiplier or mix SOL and USD points on the same axis.
    const byTime=new Map(historical.map(row=>[row.time,row]));
    const series=usd?rows.map(row=>{
      const h=byTime.get(row.time);
      return h?{time:h.time as UTCTimestamp,open:h.open,high:h.high,low:h.low,close:h.close}:{time:row.time as UTCTimestamp};
    }):rows.map(candlestick);
    const range=previous?.timeframe===timeframe&&previous.usd===usd?view.chart.timeScale().getVisibleRange():null;
    view.trades.setData(series);
    view.volume.setData(rows.map(volume));
    if(range&&(previous?.count??0)>=40)view.chart.timeScale().setVisibleRange(range);
    else view.chart.timeScale().setVisibleLogicalRange({from:rows.length-65,to:rows.length+4});
    rendered.current={timeframe,rows,count:rows.length,usd};
  },[snapshot,timeframe,hasData,usd]);

  useEffect(() => {
    const view = current.current;
    if (!view) return;
    for (const line of view.lines) view.trades.removePriceLine(line);
    view.lines = (JSON.parse(overlayKey) as Overlay[]).filter(row => validPrice(row.price)&&(!usd||validUsdCap(usdCap))).map(row =>
      view.trades.createPriceLine({ price: decimal(row.price)*factor, color: row.color, title: row.label, lineWidth: 1, axisLabelVisible: true }));
  }, [overlayKey, hasData, mint, factor, usd, usdCap]);

  useEffect(()=>{current.current?.trades.priceScale().applyOptions({autoScale,mode:logScale?PriceScaleMode.Logarithmic:PriceScaleMode.Normal});},[autoScale,logScale,hasData]);
  function resetView(){const view=current.current,count=rendered.current?.count;if(!view||!count)return;setAutoScale(true);view.trades.priceScale().applyOptions({autoScale:true});view.chart.timeScale().setVisibleLogicalRange({from:count-65,to:count+4});}
  const state = connection === "disconnected" || snapshot?.state === "stale" ? snapshot?.candles.length ? "Stale / disconnected" : "Source unavailable" :
    connection === "loading" ? "Loading" : snapshot?.state === "partial" ? "Recovering historical coverage" :
      snapshot?.state === "empty" ? "No verified swaps in coverage" : "Finalized";
  return (
    <section className="native-chart" aria-label={usd?"USD market cap chart":"SOL price chart"}>
      <div className="row between native-chart-header">
        <div className="tabs" role="group" aria-label="Candle interval">
          {intervals.map(value => <button key={value} type="button" aria-pressed={timeframe === value}
            className={timeframe === value ? "active" : undefined} onClick={() => setTimeframe(value)}>{value}</button>)}
        </div>
        <span className="tiny muted" role="region" aria-label="Market data connection" aria-live="polite">{markFallback ? `Oracle ${markStatus ?? "unverified"} · trade history unavailable` : partial ? `Partial trade sample · ${state === "Stale / disconnected" ? "stale" : "incomplete"}` : state}</span>
      </div>
      <div className="row between native-chart-summary">
        <b>{usd?(validUsdCap(usdCap)?`Market cap ${usdCapText(usdCap.marketCapUsd)}`:`Last reconstructed cap ${usdCapText(historical.at(-1)?.close)}`):snapshot?.spot?`Price ${tokenPriceText(decimal(snapshot.spot.price))} SOL`:"Price unavailable"}</b>
        <div className="row"><button type="button" aria-pressed={denomination==="USD"} onClick={()=>setDenomination("USD")}>USD</button><button type="button" aria-pressed={denomination==="SOL"} onClick={()=>setDenomination("SOL")}>SOL</button><span className="muted">{usd?"Historical USD cap":"SOL / token"}</span></div>
      </div>
      {hasData ? <><output className="native-ohlc" ref={hover}/><div ref={mount} className="native-chart-surface" data-interval={timeframe} /><div className="row native-scale-controls"><button type="button" onClick={resetView} title="Reset to latest candles">Reset</button><button type="button" aria-pressed={logScale} onClick={()=>setLogScale(v=>!v)}>Log</button><button type="button" aria-pressed={autoScale} onClick={()=>setAutoScale(v=>!v)}>Auto</button></div></> :
        markFallback ? <OracleMarkChart mint={mint} marks={marks!} status={markStatus} overlays={overlays} factor={1} /> :
        <p className="native-chart-empty muted">Historical candles unavailable</p>}
      {denomination==="USD"&&snapshot?.usdHistory&&<p className="native-coverage muted">Historical USD: {snapshot.usdHistory.matched}/{snapshot.usdHistory.total} candles reconstructed{!usd?" · showing native SOL while historical conversion is unavailable":""}.</p>}
      {snapshot?.coverage?.through && <p className="native-coverage muted">
        {snapshot.coverage.since ? timeFormat.format(snapshot.coverage.since * 1000) + " → " : ""}
        {timeFormat.format(snapshot.coverage.through * 1000)} UTC · {partial ? snapshot.coverage.audit?.pages?`Partial · ${snapshot.coverage.audit.indexed} indexed · ${snapshot.coverage.audit.excluded} unresolved in audited receipts`:`Incomplete sample · ${snapshot.coverage.excluded ?? 0} prior exclusions` : `Verified coverage${snapshot.coverage.gap ? " · Gap pending" : ""}`}
      </p>}
      {snapshot?.market?.reference && <p className="native-coverage muted">
        Reserve reference {tokenPriceText(decimal(snapshot.market.reference.price))+" SOL"} · 1% depth floor {compactSol(BigInt(snapshot.market.reference.depth))}
      </p>}
      {snapshot?.metrics && <p className="native-coverage muted">24h verified volume {compactSol(BigInt(snapshot.metrics.volume24h))}
        {snapshot.metrics.change24hBps != null ? ` · 24h ${Number(snapshot.metrics.change24hBps) / 100}%` : ""}</p>}
      {overlays.length > 0 && <details className="native-coverage muted">
        <summary>Position levels · {usd?"USD market cap":"SOL / token"}</summary>
        <ul>{overlays.map(level => <li key={level.label}>{level.label} · {usd&&!validUsdCap(usdCap)?"—":formatter(decimal(level.price)*factor)+(usd?"":" SOL")}</li>)}</ul>
      </details>}
      <a className="native-attribution" href="https://www.tradingview.com/lightweight-charts/" target="_blank" rel="noreferrer">Charts by TradingView ↗</a>
    </section>
  );
}
