"use client";

import { useEffect, useRef, useState } from "react";
import {
  CandlestickSeries, ColorType, HistogramSeries, createChart, type IChartApi, type IPriceLine,
  type ISeriesApi, type Time, type UTCTimestamp,
} from "lightweight-charts";
import { intervals, useNativeSeries, type Candle, type Interval } from "../../live/market-data";
import { OracleMarkChart } from "./oracle-mark-chart";
import type { MarkPoint } from "../../live/oracle-mark-series";
import { price, sol } from "../../live/admission";

type Overlay = { label: string; price: string; color: string };
const decimal = (value: string) => Number(value) / 1e18;
const timeFormat = new Intl.DateTimeFormat("en", { timeZone: "UTC", dateStyle: "short", timeStyle: "short" });
const validPrice = (value: string) => /^\d+$/.test(value) && Number.isFinite(decimal(value)) && decimal(value) > 0;
const candlestick = (row: Candle) => ({ time: row.time as UTCTimestamp, open: decimal(row.open), high: decimal(row.high),
  low: decimal(row.low), close: decimal(row.close) });
const volume = (row: Candle) => ({ time: row.time as UTCTimestamp, value: Number(row.quote) / 1e9,
  color: BigInt(row.close) >= BigInt(row.open) ? "#008a54" : "#983b47" });
const format = (value: number) => value.toFixed(18).replace(/0+$/, "").replace(/\.$/, "");

export function NativeChart({ mint, active, overlays, marks, markStatus }: { mint: string; active: boolean; overlays: Overlay[]; marks?: MarkPoint[]; markStatus?: string }) {
  const [timeframe, setTimeframe] = useState<Interval>("5m");
  const { snapshot, connection } = useNativeSeries(mint, timeframe, active);
  const mount = useRef<HTMLDivElement>(null);
  const hover = useRef<HTMLOutputElement>(null);
  const current = useRef<{ chart: IChartApi; trades: ISeriesApi<"Candlestick">; volume: ISeriesApi<"Histogram">; lines: IPriceLine[] } | null>(null);
  const rendered = useRef<{ timeframe: Interval; rows: Candle[] } | null>(null);
  const hasData = Boolean(active && snapshot?.candles.length);
  const overlayKey = JSON.stringify(overlays);
  const markFallback = active && !hasData && Boolean(marks?.length);
  const partial = snapshot?.coverage?.partialCandidate === true;
  useEffect(() => {
    if (!hasData || !mount.current) return;
    const chart = createChart(mount.current, {
      autoSize: true, layout: { background: { type: ColorType.Solid, color: "#060607" }, textColor: "#a5aca8", attributionLogo: true },
      grid: { vertLines: { color: "#151719" }, horzLines: { color: "#151719" } },
      rightPriceScale: { borderColor: "#242426" }, timeScale: { timeVisible: true, borderColor: "#242426", rightOffset: 3 },
      localization: { locale: "en-GB", timeFormatter: (time: Time) => typeof time === "number" ? timeFormat.format(time * 1000) + " UTC" : String(time) },
    });
    const trades = chart.addSeries(CandlestickSeries, {
      upColor: "#00ff8d", downColor: "#ff676e", borderVisible: false, wickUpColor: "#00ff8d", wickDownColor: "#ff676e",
      priceFormat: { type: "custom", minMove: 1e-18, base: 1e18, formatter: format },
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
        `O ${format(row.open)}  H ${format(row.high)}  L ${format(row.low)}  C ${format(row.close)}  V ${format(bar.value)} SOL` : "";
    });
    return () => { chart.remove(); current.current = null; rendered.current = null; };
  }, [hasData, mint]);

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
        view.trades.update(candlestick(row));
        view.volume.update(volume(row));
      }
    } else {
      const range = previous?.timeframe === timeframe ? view.chart.timeScale().getVisibleRange() : null;
      view.trades.setData(rows.map(candlestick));
      view.volume.setData(rows.map(volume));
      if (range) view.chart.timeScale().setVisibleRange(range);
      else view.chart.timeScale().fitContent();
    }
    rendered.current = { timeframe, rows };
  }, [snapshot, timeframe, hasData]);

  useEffect(() => {
    const view = current.current;
    if (!view) return;
    for (const line of view.lines) view.trades.removePriceLine(line);
    view.lines = (JSON.parse(overlayKey) as Overlay[]).filter(row => validPrice(row.price)).map(row =>
      view.trades.createPriceLine({ price: decimal(row.price), color: row.color, title: row.label, lineWidth: 1, axisLabelVisible: true }));
  }, [overlayKey, hasData, mint]);

  const state = connection === "disconnected" || snapshot?.state === "stale" ? snapshot?.candles.length ? "Stale / disconnected" : "Source unavailable" :
    connection === "loading" ? "Loading" : snapshot?.state === "partial" ? "Recovering historical coverage" :
      snapshot?.state === "empty" ? "No verified swaps in coverage" : "Finalized";
  return (
    <section className="native-chart" aria-label="Spot chart">
      <div className="row between native-chart-header">
        <div className="tabs" role="group" aria-label="Candle interval">
          {intervals.map(value => <button key={value} type="button" aria-pressed={timeframe === value}
            className={timeframe === value ? "active" : undefined} onClick={() => setTimeframe(value)}>{value}</button>)}
        </div>
        <span className="tiny muted" role="region" aria-label="Market data connection" aria-live="polite">{markFallback ? `Oracle ${markStatus ?? "unverified"} · trade history unavailable` : partial ? `Partial trade sample · ${state === "Stale / disconnected" ? "stale" : "incomplete"}` : state}</span>
      </div>
      <div className="row between native-chart-summary">
        <b>{snapshot?.spot ? `${partial ? "Last matched trade" : "Spot"} ${price(BigInt(snapshot.spot.price))} SOL` : markFallback && marks?.length ? `Oracle mark ${price(BigInt(marks[marks.length-1].price))} SOL` : "Spot unavailable"}</b>
        <span className="muted">{markFallback ? "UTC · sampled oracle marks" : partial ? "UTC · matched volume only" : "UTC · Volume in SOL"}</span>
      </div>
      {hasData ? <><output className="native-ohlc" ref={hover}/><div ref={mount} className="native-chart-surface" data-interval={timeframe} /></> :
        markFallback ? <OracleMarkChart mint={mint} marks={marks!} status={markStatus} overlays={overlays} /> :
        <p className="native-chart-empty muted">Historical candles unavailable</p>}
      {snapshot?.coverage?.through && <p className="native-coverage muted">
        {snapshot.coverage.since ? timeFormat.format(snapshot.coverage.since * 1000) + " → " : ""}
        {timeFormat.format(snapshot.coverage.through * 1000)} UTC · {partial ? `Incomplete sample · ${snapshot.coverage.excluded ?? 0} excluded receipts` : `Verified coverage${snapshot.coverage.gap ? " · Gap pending" : ""}`}
      </p>}
      {snapshot?.market?.reference && <p className="native-coverage muted">
        Reserve reference {price(BigInt(snapshot.market.reference.price))} SOL · 1% depth floor {sol(BigInt(snapshot.market.reference.depth))}
      </p>}
      {snapshot?.metrics && <p className="native-coverage muted">24h verified volume {Number(snapshot.metrics.volume24h) / 1e9} SOL
        {snapshot.metrics.change24hBps != null ? ` · 24h ${Number(snapshot.metrics.change24hBps) / 100}%` : ""}</p>}
      {overlays.length > 0 && <details className="native-coverage muted">
        <summary>Position levels · SOL</summary>
        <ul>{overlays.map(level => <li key={level.label}>{level.label} · {price(BigInt(level.price))}</li>)}</ul>
      </details>}
      <a className="native-attribution" href="https://www.tradingview.com/lightweight-charts/" target="_blank" rel="noreferrer">Charts by TradingView ↗</a>
    </section>
  );
}
