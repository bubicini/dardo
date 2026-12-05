"use client";

import { useEffect, useRef, useState } from "react";
import {
  CandlestickSeries, ColorType, HistogramSeries, LineSeries, PriceScaleMode, createChart, type IChartApi, type IPriceLine,
  type ISeriesApi, type Time, type UTCTimestamp, type Logical, type CandlestickData, type WhitespaceData, type HistogramData,
} from "lightweight-charts";
import { intervals, useNativeSeries, type Candle, type UsdCandle, type Interval } from "../../live/market-data";
import { OracleMarkChart } from "./oracle-mark-chart";
import type { MarkPoint } from "../../live/oracle-mark-series";
import { compactSol } from "../../live/admission";
import { tokenPriceText, usdCapText, validUsdCap } from "../../live/commercial-caps";

type Overlay = { label: string; price: string; color: string };
type Bar = CandlestickData<UTCTimestamp> | WhitespaceData<UTCTimestamp>;
type Vol = HistogramData<UTCTimestamp>;
type DrawTool = "none"|"level"|"trend";
type Anchor = {time:UTCTimestamp;value:number};
type Drawing = {line:IPriceLine}|{series:ISeriesApi<"Line">};
type View = {chart:IChartApi;trades:ISeriesApi<"Candlestick">;volume:ISeriesApi<"Histogram">;lines:IPriceLine[];sma:ISeriesApi<"Line">;ema:ISeriesApi<"Line">;drawings:Drawing[]};
type Rendered = {timeframe:Interval;rows:Candle[];count:number;usd:boolean;bars:Bar[];volumes:Vol[]};
const same = (a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
// Avoid resetting the price/time scales on status-only or unchanged snapshots.
// The common live tail path uses update, historical changes use setData.
function syncRows<T extends {time:UTCTimestamp}>(old:T[]|undefined,next:T[],set:(rows:T[])=>void,update:(row:T)=>void){
  if(old&&same(old,next))return false;
  if(old?.length&&next.length>=old.length&&old.slice(0,-1).every((row,i)=>same(row,next[i]))&&old.at(-1)?.time===next[old.length-1]?.time){
    for(const row of next.slice(old.length-1))update(row);
  }else set(next);
  return true;
}
function averages(bars:Bar[]){
  const sma:({time:UTCTimestamp;value:number}|{time:UTCTimestamp})[]=[],ema:typeof sma=[];
  let window:number[]=[],mean:number|undefined;
  for(const bar of bars){
    if(!("close" in bar)){window=[];mean=undefined;sma.push({time:bar.time});ema.push({time:bar.time});continue;}
    window.push(bar.close);if(window.length>20)window.shift();
    if(window.length<20){sma.push({time:bar.time});ema.push({time:bar.time});continue;}
    const average=window.reduce((a,b)=>a+b,0)/20;
    mean=mean===undefined?average:mean+(bar.close-mean)*2/21;
    sma.push({time:bar.time,value:average});ema.push({time:bar.time,value:mean});
  }
  return {sma,ema};
}
function eraseDrawing(view:View,drawing:Drawing){
  if("line" in drawing)view.trades.removePriceLine(drawing.line);else view.chart.removeSeries(drawing.series);
}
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
  const current = useRef<View|null>(null);
  const rendered = useRef<Rendered|null>(null);
  const [smaEnabled,setSmaEnabled]=useState(false),[emaEnabled,setEmaEnabled]=useState(false);
  const [tool,setTool]=useState<DrawTool>("none"),[drawingCount,setDrawingCount]=useState(0),[pendingPoint,setPendingPoint]=useState(false);
  const toolRef=useRef<DrawTool>("none"),anchorRef=useRef<Anchor|null>(null);
  const cancelTool=()=>{toolRef.current="none";anchorRef.current=null;setTool("none");setPendingPoint(false);};
  function chooseTool(next:DrawTool){const chosen=toolRef.current===next?"none":next;toolRef.current=chosen;anchorRef.current=null;setTool(chosen);setPendingPoint(false);}
  function undoDrawing(){const view=current.current,d=view?.drawings.pop();if(view&&d)eraseDrawing(view,d);setDrawingCount(view?.drawings.length??0);cancelTool();}
  function clearDrawings(){const view=current.current;if(view){for(const d of view.drawings)eraseDrawing(view,d);view.drawings=[];}setDrawingCount(0);cancelTool();}
  const usdCap=snapshot?.market?.usdCap;
  const historical=snapshot?.usdHistory?.executionAuthorized===false&&snapshot.usdHistory.basis==="historical-receiver-cpi-and-mint-supply"&&Array.isArray(snapshot.usdCandles)?snapshot.usdCandles.filter(validUsdRow):[];
  const [selection,setDenomination]=useState<"USD"|"SOL"|null>(null);
  const denomination=selection??(historical.length?"USD":"SOL");
  // Latch the initial available denomination; later receipt backfill must
  // not change the user's chart units or reset their viewport.
  useEffect(()=>{if(snapshot&&selection===null)setDenomination(denomination);},[snapshot,selection,denomination]);
  const usd=denomination==="USD";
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
      autoSize: true, layout: { background: { type: ColorType.Solid, color: "#060607" }, textColor: "#a5aca8", attributionLogo: true, panes:{separatorColor:"#1b1d20",separatorHoverColor:"#343b37",enableResize:true} },
      grid: { vertLines: { color: "#151719" }, horzLines: { color: "#151719" } },
      rightPriceScale: { borderColor: "#242426", autoScale:scaleRef.current.autoScale, mode:scaleRef.current.logScale?PriceScaleMode.Logarithmic:PriceScaleMode.Normal, scaleMargins:{top:0.14,bottom:0.14} }, timeScale: { timeVisible: true, borderColor: "#242426", rightOffset: 4, barSpacing:7, minBarSpacing:2, shiftVisibleRangeOnNewBar:false },
      localization: { locale: "en-GB", timeFormatter: (time: Time) => typeof time === "number" ? timeFormat.format(time * 1000) + " UTC" : String(time) },
    });
    const trades = chart.addSeries(CandlestickSeries, {
      upColor: "#00ff8d", downColor: "#ff676e", borderVisible: false, wickUpColor: "#00ff8d", wickDownColor: "#ff676e",
      priceFormat: { type: "custom", minMove: SOL_MIN_MOVE, formatter: (value:number)=>formatRef.current(value) },
    });
    const histogram = chart.addSeries(HistogramSeries, { priceFormat: { type: "volume" }, lastValueVisible: false, priceLineVisible: false }, 1);
    chart.panes()[1]?.setHeight(62);
    const indicatorOptions={lineWidth:1 as const,visible:false,lastValueVisible:false,priceLineVisible:false,crosshairMarkerVisible:false,autoscaleInfoProvider:()=>null,priceFormat:{type:"custom" as const,minMove:SOL_MIN_MOVE,formatter:(value:number)=>formatRef.current(value)}};
    const sma=chart.addSeries(LineSeries,{...indicatorOptions,color:"#e2b967"});
    const ema=chart.addSeries(LineSeries,{...indicatorOptions,color:"#71a7ff"});
    const view:View = { chart, trades, volume: histogram, lines: [],sma,ema,drawings:[] };
    current.current = view;
    chart.timeScale().subscribeVisibleLogicalRangeChange(range=>{
      if(range&&mount.current){mount.current.dataset.visibleFrom=String(range.from);mount.current.dataset.visibleTo=String(range.to);}
    });
    chart.subscribeCrosshairMove(event => {
      const row = event.seriesData.get(trades);
      const bar = event.seriesData.get(histogram);
      if (!hover.current) return;
      hover.current.textContent = row && "open" in row ?
        `O ${formatRef.current(row.open)}  H ${formatRef.current(row.high)}  L ${formatRef.current(row.low)}  C ${formatRef.current(row.close)}  V ${bar && "value" in bar && Number.isSafeInteger(Math.round(bar.value*1e9)) ? compactSol(BigInt(Math.round(bar.value*1e9))) : "—"}` : "";
    });
    chart.subscribeClick(event=>{
      const mode=toolRef.current;
      if(mode==="none"||event.paneIndex!==0||!event.point||typeof event.time!=="number"||view.drawings.length>=32)return;
      const value=trades.coordinateToPrice(event.point.y);
      if(value===null||!Number.isFinite(value)||value<=0)return;
      const row=event.seriesData.get(trades);
      if(!row||!("close" in row))return; // no drawings on unknown USD candles
      const point={time:event.time as UTCTimestamp,value};
      if(mode==="level"){
        view.drawings.push({line:trades.createPriceLine({price:value,color:"#d9b76a",lineWidth:1,title:"Level",axisLabelVisible:true})});
      }else if(!anchorRef.current){anchorRef.current=point;setPendingPoint(true);return;}
      else {
        const first=anchorRef.current;if(first.time===point.time)return;
        const line=chart.addSeries(LineSeries,{color:"#d9b76a",lineWidth:2,lastValueVisible:false,priceLineVisible:false,crosshairMarkerVisible:false,autoscaleInfoProvider:()=>null,priceFormat:{type:"custom",minMove:rendered.current?.usd?0.01:SOL_MIN_MOVE,formatter:(n:number)=>formatRef.current(n)}});
        line.setData([first,point].sort((a,b)=>a.time-b.time));view.drawings.push({series:line});
      }
      setDrawingCount(view.drawings.length);cancelTool();
    });
    return () => { chart.remove(); current.current = null; rendered.current = null; anchorRef.current=null;toolRef.current="none"; };
  }, [hasData, mint]);

  // Drawings are local to the selected market, timeframe and units.
  useEffect(()=>{clearDrawings();},[mint,timeframe,usd,hasData]);
  useEffect(()=>{current.current?.sma.applyOptions({visible:smaEnabled});current.current?.ema.applyOptions({visible:emaEnabled});},[smaEnabled,emaEnabled,hasData,mint]);

  useEffect(() => {
    const view = current.current;
    const rows = snapshot?.candles;
    if(!view||!rows?.length||rows.some(row=>![row.open,row.high,row.low,row.close].every(validPrice)))return;
    const previous=rendered.current;
    const sameScope=previous?.timeframe===timeframe&&previous.usd===usd;
    if(!previous||previous.usd!==usd){
      if(hover.current)hover.current.textContent="";
      const priceFormat={type:"custom" as const,minMove:usd?0.01:SOL_MIN_MOVE,formatter:(value:number)=>formatRef.current(value)};
      view.trades.applyOptions({priceFormat});view.sma.applyOptions({priceFormat});view.ema.applyOptions({priceFormat});
      view.trades.priceScale().applyOptions({autoScale:true});setAutoScale(true);
    }
    // Missing historical conversions remain blank. Never substitute today's
    // multiplier or mix SOL and USD points on the same axis.
    const byTime=new Map(historical.map(row=>[row.time,row]));
    const series:Bar[]=usd?rows.map(row=>{
      const h=byTime.get(row.time);
      return h?{time:h.time as UTCTimestamp,open:h.open,high:h.high,low:h.low,close:h.close}:{time:row.time as UTCTimestamp};
    }):rows.map(candlestick);
    const timeScale=view.chart.timeScale(),range=sameScope?timeScale.getVisibleLogicalRange():null;
    const volumes=rows.map(volume);
    const changed=syncRows(sameScope?previous?.bars:undefined,series,d=>view.trades.setData(d),d=>view.trades.update(d));
    const volumeChanged=syncRows(sameScope?previous?.volumes:undefined,volumes,d=>view.volume.setData(d),d=>view.volume.update(d));
    if(changed){const study=averages(series);view.sma.setData(study.sma);view.ema.setData(study.ema);}
    if(!sameScope)timeScale.setVisibleLogicalRange({from:Math.max(0,rows.length-65),to:rows.length+4});
    else if(range&&(changed||volumeChanged)&&previous){
      // Preserve the user's logical zoom and pan even if older candles
      // were prepended or the capped history discarded its earliest bar.
      const byTime=new Map(rows.map((row,i)=>[row.time,i]));
      const oldIndex=previous.rows.findIndex(row=>byTime.has(row.time));
      const shift=oldIndex<0?0:byTime.get(previous.rows[oldIndex].time)!-oldIndex;
      const wanted={from:(range.from+shift) as Logical,to:(range.to+shift) as Logical};
      const actual=timeScale.getVisibleLogicalRange();
      if(!actual||Math.abs(actual.from-wanted.from)>0.001||Math.abs(actual.to-wanted.to)>0.001)timeScale.setVisibleLogicalRange(wanted);
    }
    rendered.current={timeframe,rows,count:rows.length,usd,bars:series,volumes};
    if(mount.current&&(changed||volumeChanged))mount.current.dataset.dataRevision=String(Number(mount.current.dataset.dataRevision??0)+1);
  },[snapshot,timeframe,hasData,usd]);

  useEffect(() => {
    const view = current.current;
    if (!view) return;
    for (const line of view.lines) view.trades.removePriceLine(line);
    view.lines = (JSON.parse(overlayKey) as Overlay[]).filter(row => validPrice(row.price)&&(!usd||validUsdCap(usdCap))).map(row =>
      view.trades.createPriceLine({ price: decimal(row.price)*factor, color: row.color, title: row.label, lineWidth: 1, axisLabelVisible: true }));
  }, [overlayKey, hasData, mint, factor, usd, usdCap]);

  useEffect(()=>{
    const scale=current.current?.trades.priceScale();
    if(!scale)return;
    const mode=logScale?PriceScaleMode.Logarithmic:PriceScaleMode.Normal;
    if(scale.options().mode!==mode)scale.applyOptions({mode});
    if(scale.options().autoScale!==autoScale)scale.applyOptions({autoScale});
  },[autoScale,logScale,hasData]);
  function resetView(){const view=current.current,count=rendered.current?.count;if(!view||!count)return;setAutoScale(true);view.trades.priceScale().applyOptions({autoScale:true});view.chart.timeScale().setVisibleLogicalRange({from:Math.max(0,count-65),to:count+4});}
  function toggleAuto(){const scale=current.current?.trades.priceScale();if(!scale)return;const next=!scale.options().autoScale;scale.applyOptions({autoScale:next});setAutoScale(next);}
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
      {hasData ? <>
        <div className="row native-chart-tools" role="group" aria-label="Chart tools">
          <button type="button" aria-pressed={smaEnabled} onClick={()=>setSmaEnabled(v=>!v)} title="20-bar simple moving average">SMA 20</button>
          <button type="button" aria-pressed={emaEnabled} onClick={()=>setEmaEnabled(v=>!v)} title="20-bar exponential moving average">EMA 20</button>
          <span className="chart-tool-separator"/>
          <button type="button" aria-pressed={tool==="level"} onClick={()=>chooseTool("level")} title="Horizontal price line">Level</button>
          <button type="button" aria-pressed={tool==="trend"} onClick={()=>chooseTool("trend")} title="Two-point trend line">Trend</button>
          <button type="button" disabled={!drawingCount} onClick={undoDrawing} title="Undo last drawing">Undo</button>
          <button type="button" disabled={!drawingCount} onClick={clearDrawings} title="Clear drawings">Clear</button>
          <span className="tiny muted" aria-live="polite">{tool==="level"?"Click a price":tool==="trend"?(pendingPoint?"Choose end point":"Choose start point"):"Volume · SOL"}</span>
        </div>
        {usd&&!historical.length&&<p className="native-usd-empty muted">USD history not verified yet. Select SOL for available native candles.</p>}
        <output className="native-ohlc" ref={hover}/><div ref={mount} className={"native-chart-surface"+(tool!=="none"?" drawing":"")} data-interval={timeframe} onPointerUp={()=>{const scale=current.current?.trades.priceScale();if(scale)setAutoScale(scale.options().autoScale);}}/>
        <div className="row native-scale-controls"><button type="button" onClick={resetView} title="Reset to latest candles">Reset</button><button type="button" aria-pressed={logScale} onClick={()=>setLogScale(v=>!v)}>Log</button><button type="button" aria-pressed={autoScale} onClick={toggleAuto}>Auto</button></div></> :
        markFallback&&!usd ? <OracleMarkChart mint={mint} marks={marks!} status={markStatus} overlays={overlays} factor={1} /> :
        <p className="native-chart-empty muted">Historical candles unavailable</p>}
      {denomination==="USD"&&snapshot?.usdHistory&&<p className="native-coverage muted">Historical USD: {snapshot.usdHistory.matched}/{snapshot.usdHistory.total} candles reconstructed{snapshot.usdHistory.complete?"":" · missing conversions are not estimated"}.</p>}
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
