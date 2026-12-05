"use client";

import { useEffect, useRef, useState } from "react";
import {
  CandlestickSeries, ColorType, HistogramSeries, PriceScaleMode, createChart, type IChartApi, type IPriceLine,
  type ISeriesApi, type Time, type UTCTimestamp,
} from "lightweight-charts";
import { intervals, useNativeSeries, type Candle, type Interval } from "../../live/market-data";
import { OracleMarkChart } from "./oracle-mark-chart";
import type { MarkPoint } from "../../live/oracle-mark-series";
import { compactSol } from "../../live/admission";
import { capText, markCap, type CommercialCap } from "../../live/commercial-caps";

type Overlay = { label: string; price: string; color: string };
const decimal = (value: string) => Number(value) / 1e18;
const timeFormat = new Intl.DateTimeFormat("en", { timeZone: "UTC", dateStyle: "short", timeStyle: "short" });
const validPrice = (value: string) => /^\d+$/.test(value) && Number.isFinite(decimal(value)) && decimal(value) > 0;
const candlestick = (row: Candle, factor: number) => ({ time: row.time as UTCTimestamp, open: decimal(row.open)*factor, high: decimal(row.high)*factor,
  low: decimal(row.low)*factor, close: decimal(row.close)*factor });
const volume = (row: Candle) => ({ time: row.time as UTCTimestamp, value: Number(row.quote) / 1e9,
  color: BigInt(row.close) >= BigInt(row.open) ? "#008a54" : "#983b47" });

export function NativeChart({ mint, active, overlays, marks, markStatus, capBasis }: { mint: string; active: boolean; overlays: Overlay[]; marks?: MarkPoint[]; markStatus?: string; capBasis?: CommercialCap }) {
  const [timeframe, setTimeframe] = useState<Interval>("5m");
  const [autoScale,setAutoScale]=useState(true);
  const [logScale,setLogScale]=useState(false);
  const scaleRef=useRef({autoScale,logScale});scaleRef.current={autoScale,logScale};
  const { snapshot, connection } = useNativeSeries(mint, timeframe, active);
  const mount = useRef<HTMLDivElement>(null);
  const hover = useRef<HTMLOutputElement>(null);
  const current = useRef<{ chart: IChartApi; trades: ISeriesApi<"Candlestick">; volume: ISeriesApi<"Histogram">; lines: IPriceLine[] } | null>(null);
  const rendered = useRef<{ timeframe: Interval; rows: Candle[] } | null>(null);
  const factor = capBasis?.mint === mint ? capBasis.usdPerSolPrice ?? 0 : 0;
  const hasData = Boolean(active && factor > 0 && snapshot?.candles.length);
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
      priceFormat: { type: "custom", minMove: 0.01, formatter: capText },
    });
    const histogram = chart.addSeries(HistogramSeries, { priceFormat: { type: "volume" }, lastValueVisible: false, priceLineVisible: false }, 1);
    chart.panes()[1]?.setHeight(62);
    const view = { chart, trades, volume: histogram, lines: [] };
    current.current = view;
    chart.subscribeCrosshairMove(event => {
      const row = event.seriesData.get(trades);
      const bar = event.seriesData.get(histogram);
      if (!hover.current) return;
      hover.current.textContent = row && "open" in row && bar && "value" in bar ?
        `O ${capText(row.open)}  H ${capText(row.high)}  L ${capText(row.low)}  C ${capText(row.close)}  V ${Number.isSafeInteger(Math.round(bar.value*1e9)) ? compactSol(BigInt(Math.round(bar.value*1e9))) : "—"}` : "";
    });
    return () => { chart.remove(); current.current = null; rendered.current = null; };
  }, [hasData, mint, factor]);

  useEffect(() => {
    const view = current.current;
    const rows = snapshot?.candles;
    if (!view || !rows?.length || rows.some(row => ![row.open, row.high, row.low, row.close].every(validPrice))) return;
    const previous = rendered.current;
    const old = previous?.rows;
    const incremental = previous?.timeframe === timeframe && old?.length && rows.length >= old.length &&
      rows[old.length - 1]?.time === old.at(-1)?.time &&
      old.slice(0, -1).every((row, index) => JSON.stringify(row) === JSON.stringify(rows[index]));
    if (incremental && old) {
      for (const row of rows.slice(old.length - 1)) {
        view.trades.update(candlestick(row, factor));
        view.volume.update(volume(row));
      }
    } else {
      const range = previous?.timeframe === timeframe ? view.chart.timeScale().getVisibleRange() : null;
      view.trades.setData(rows.map(row=>candlestick(row, factor)));
      view.volume.setData(rows.map(volume));
      if (range && (old?.length??0)>=40) view.chart.timeScale().setVisibleRange(range);
      else view.chart.timeScale().setVisibleLogicalRange({from:rows.length-65,to:rows.length+4});
    }
    rendered.current = { timeframe, rows };
  }, [snapshot, timeframe, hasData, factor]);

  useEffect(() => {
    const view = current.current;
    if (!view) return;
    for (const line of view.lines) view.trades.removePriceLine(line);
    view.lines = (JSON.parse(overlayKey) as Overlay[]).filter(row => validPrice(row.price)).map(row =>
      view.trades.createPriceLine({ price: decimal(row.price)*factor, color: row.color, title: row.label, lineWidth: 1, axisLabelVisible: true }));
  }, [overlayKey, hasData, mint, factor]);

  useEffect(()=>{current.current?.trades.priceScale().applyOptions({autoScale,mode:logScale?PriceScaleMode.Logarithmic:PriceScaleMode.Normal});},[autoScale,logScale,hasData]);
  function resetView(){const view=current.current,rows=rendered.current?.rows;if(!view||!rows?.length)return;setAutoScale(true);view.trades.priceScale().applyOptions({autoScale:true});view.chart.timeScale().setVisibleLogicalRange({from:rows.length-65,to:rows.length+4});}
  const state = connection === "disconnected" || snapshot?.state === "stale" ? snapshot?.candles.length ? "Stale / disconnected" : "Source unavailable" :
    connection === "loading" ? "Loading" : snapshot?.state === "partial" ? "Recovering historical coverage" :
      snapshot?.state === "empty" ? "No verified swaps in coverage" : "Finalized";
  return (
    <section className="native-chart" aria-label="Market cap chart">
      <div className="row between native-chart-header">
        <div className="tabs" role="group" aria-label="Candle interval">
          {intervals.map(value => <button key={value} type="button" aria-pressed={timeframe === value}
            className={timeframe === value ? "active" : undefined} onClick={() => setTimeframe(value)}>{value}</button>)}
        </div>
        <span className="tiny muted" role="region" aria-label="Market data connection" aria-live="polite">{markFallback ? `Oracle ${markStatus ?? "unverified"} · trade history unavailable` : partial ? `Partial trade sample · ${state === "Stale / disconnected" ? "stale" : "incomplete"}` : state}</span>
      </div>
      <div className="row between native-chart-summary">
        <b>{capBasis ? `Market cap ${capText(capBasis.marketCapUsd)}` : "Market cap unavailable"}</b>
        <span className="muted">{factor > 0 ? "USD · current conversion basis" : "USD conversion unavailable"}</span>
      </div>
      {hasData ? <><output className="native-ohlc" ref={hover}/><div ref={mount} className="native-chart-surface" data-interval={timeframe} /><div className="row native-scale-controls"><button type="button" onClick={resetView} title="Reset to latest candles">Reset</button><button type="button" aria-pressed={logScale} onClick={()=>setLogScale(v=>!v)}>Log</button><button type="button" aria-pressed={autoScale} onClick={()=>setAutoScale(v=>!v)}>Auto</button></div></> :
        markFallback ? <OracleMarkChart mint={mint} marks={marks!} status={markStatus} overlays={overlays} factor={factor} /> :
        <p className="native-chart-empty muted">{factor > 0 ? "Historical candles unavailable" : "Market cap chart unavailable · no verified USD conversion"}</p>}
      {snapshot?.coverage?.through && <p className="native-coverage muted">
        {snapshot.coverage.since ? timeFormat.format(snapshot.coverage.since * 1000) + " → " : ""}
        {timeFormat.format(snapshot.coverage.through * 1000)} UTC · {partial ? `Incomplete sample · ${snapshot.coverage.excluded ?? 0} excluded receipts` : `Verified coverage${snapshot.coverage.gap ? " · Gap pending" : ""}`}
      </p>}
      {snapshot?.market?.reference && <p className="native-coverage muted">
        Reserve reference {capText(markCap(snapshot.market.reference.price, capBasis))} · 1% depth floor {compactSol(BigInt(snapshot.market.reference.depth))}
      </p>}
      {snapshot?.metrics && <p className="native-coverage muted">24h verified volume {compactSol(BigInt(snapshot.metrics.volume24h))}
        {snapshot.metrics.change24hBps != null ? ` · 24h ${Number(snapshot.metrics.change24hBps) / 100}%` : ""}</p>}
      {overlays.length > 0 && <details className="native-coverage muted">
        <summary>Position levels · USD market cap</summary>
        <ul>{overlays.map(level => <li key={level.label}>{level.label} · {capText(markCap(level.price, capBasis))}</li>)}</ul>
      </details>}
      <a className="native-attribution" href="https://www.tradingview.com/lightweight-charts/" target="_blank" rel="noreferrer">Charts by TradingView ↗</a>
    </section>
  );
}
