"use client";
import {useEffect,useMemo,useRef,useState} from "react";
import {CandlestickSeries,HistogramSeries,ColorType,PriceScaleMode,LineStyle,createChart,type IPriceLine,type IChartApi,type ISeriesApi,type UTCTimestamp} from "lightweight-charts";
import {addressPattern,savedReferenceMints,type ReferenceMarket} from "./reference-data";
import {aggregateReplay,replayIntervals,REPLAY_BASE_SECONDS,type ReplayInterval} from "./replay-chart";
import {preserveReplayRange,type ReplayWindow} from "./chart-viewport";
import type {Candle} from "../preview/fixtures";

export const referenceUsd=(n:number|null|undefined)=>n==null||!Number.isFinite(n)?"—":new Intl.NumberFormat("en-US",{style:"currency",currency:"USD",notation:"compact",maximumFractionDigits:2}).format(n);
export function referenceAge(created:string|undefined,observed:string|undefined){
 if(!created||!observed)return "—";
 const n=Math.floor((Date.parse(observed)-Date.parse(created))/1000);
 return !Number.isFinite(n)||n<0?"—":n>=86400?Math.floor(n/86400)+"d":n>=3600?Math.floor(n/3600)+"h":Math.floor(n/60)+"m";
}
const sol=(n:number)=>n===0?"0":n>=1?n.toFixed(6):n.toPrecision(6);
type Catalog={source:string;markets:ReferenceMarket[];retrievedAt:string;pages:number;requestedPages:number};
const CATALOG_KEY="dardo.alpha.references.v1";
function validCatalog(d:Catalog){return d?.source==="GeckoTerminal"&&Array.isArray(d.markets)&&d.markets.length<=100&&Number.isFinite(Date.parse(d.retrievedAt))&&d.markets.every(m=>addressPattern.test(m.mint)&&addressPattern.test(m.pool)&&typeof m.mark==="string"&&/^\d{1,24}$/.test(m.mark)&&BigInt(m.mark)>0n);}
export function useReferenceCatalog(active:boolean){
 const [catalog,setCatalog]=useState<Catalog|null>(null),[status,setStatus]=useState(""),[revision,setRevision]=useState(0);
 const latest=useRef<Catalog|null>(null);
 useEffect(()=>{if(!active)return;const refresh=()=>{if(!document.hidden&&(!latest.current||Date.now()-Date.parse(latest.current.retrievedAt)>=180000))setRevision(n=>n+1);};const timer=window.setInterval(refresh,195000+Math.floor(Math.random()*15000));document.addEventListener("visibilitychange",refresh);return()=>{window.clearInterval(timer);document.removeEventListener("visibilitychange",refresh);};},[active]);
 useEffect(()=>{
  if(!active)return;
  try{if(!latest.current){const raw=localStorage.getItem(CATALOG_KEY);if(raw){const d=JSON.parse(raw) as Catalog;if(validCatalog(d)&&Date.now()-Date.parse(d.retrievedAt)<86400000){latest.current=d;setCatalog(d);}}}}catch{}
  if(latest.current&&Date.now()-Date.parse(latest.current.retrievedAt)<180000&&revision===0){setStatus("");return;}
  const controller=new AbortController();setStatus(latest.current?"Cached references · refreshing":"Loading market references…");
  fetch("/api/alpha/catalog",{signal:controller.signal,cache:"no-store"}).then(async r=>{if(!r.ok)throw Error();const d=await r.json() as Catalog;if(!validCatalog(d))throw Error();return d;}).then(d=>{
    if(controller.signal.aborted)return;
    if(!d.markets.length&&latest.current?.markets.length){setStatus("Cached references · update unavailable");return;}
    latest.current=d;setCatalog(d);setStatus(d.markets.length?"":"No qualifying SOL pools returned.");
    try{localStorage.setItem(CATALOG_KEY,JSON.stringify(d));}catch{}
  }).catch(()=>{if(!controller.signal.aborted)setStatus(latest.current?"Cached references · update unavailable":"Market references unavailable");});
  return()=>controller.abort();
 },[active,revision]);
 return {catalog,status,refresh:()=>setRevision(n=>n+1)};
}
type View={chart:IChartApi;series:ISeriesApi<"Candlestick">;volume:ISeriesApi<"Histogram">};
type Entry={id:string;side:"long"|"short";price:number};
export function ReferenceChart({active,scenario,clock,running,reviewing,onToggle,onRisk,entries,referenceCap,referencePrice}:{referenceCap?:number|null;referencePrice?:number;entries:readonly Entry[];active:boolean;scenario:readonly Candle[];clock:number;running:boolean;reviewing:boolean;onToggle:()=>void;onRisk:()=>void}){
 const [auto,setAuto]=useState(true),[log,setLog]=useState(false),[interval,setInterval]=useState<ReplayInterval>("1m");
 const [capMode,setCapMode]=useState(true);
 const factor=useRef<number|null>(null);
 if(factor.current===null&&typeof referenceCap==="number"&&Number.isFinite(referenceCap)&&referenceCap>0&&typeof referencePrice==="number"&&Number.isFinite(referencePrice)&&referencePrice>0){const f=referenceCap/referencePrice;if(Number.isFinite(f)&&f>0)factor.current=f;}
 const displayFactor=capMode?factor.current:null;
 const formatter=useRef<(n:number)=>string>(sol);
 formatter.current=displayFactor?(n=>referenceUsd(n*displayFactor)):sol;
 const mount=useRef<HTMLDivElement>(null),hover=useRef<HTMLOutputElement>(null),view=useRef<View|null>(null);
 const scale=useRef({auto,log});scale.current={auto,log};
 const following=useRef(true),dragging=useRef(false);
 const [gestureRevision,setGestureRevision]=useState(0);
 const lines=useRef(new Map<string,{line:IPriceLine;price:number;side:Entry["side"]}>());
 const rows=useMemo(()=>aggregateReplay(scenario,clock,interval),[scenario,clock,interval]);
 const hasData=active&&rows.length>0,seriesScope=interval;
 useEffect(()=>{
  if(!active||!mount.current)return;
  const chart=createChart(mount.current,{autoSize:true,layout:{background:{type:ColorType.Solid,color:"#060607"},textColor:"#a5aca8",attributionLogo:true,panes:{separatorColor:"#202224",separatorHoverColor:"#202224",enableResize:false}},grid:{vertLines:{color:"#151719"},horzLines:{color:"#151719"}},rightPriceScale:{minimumWidth:84,borderColor:"#242426",autoScale:scale.current.auto,mode:scale.current.log?PriceScaleMode.Logarithmic:PriceScaleMode.Normal,scaleMargins:{top:0.10,bottom:0.23}},timeScale:{minimumHeight:26,timeVisible:true,borderColor:"#242426",rightOffset:4,barSpacing:7,minBarSpacing:2,shiftVisibleRangeOnNewBar:false},localization:{locale:"en-GB"}});
  const series=chart.addSeries(CandlestickSeries,{upColor:"#00ff8d",downColor:"#ff676e",borderVisible:false,wickUpColor:"#00ff8d",wickDownColor:"#ff676e",priceFormat:{type:"custom",minMove:1e-12,formatter:n=>formatter.current(n)}});
  const volume=chart.addSeries(HistogramSeries,{priceFormat:{type:"volume"},lastValueVisible:false,priceLineVisible:false,priceScaleId:"replay-volume"});volume.priceScale().applyOptions({scaleMargins:{top:0.82,bottom:0.025}});
  view.current={chart,series,volume};
  chart.subscribeCrosshairMove(e=>{const r=e.seriesData.get(series);if(hover.current)hover.current.textContent=r&&"open" in r?"O "+formatter.current(r.open)+"  H "+formatter.current(r.high)+"  L "+formatter.current(r.low)+"  C "+formatter.current(r.close):"";});
  const release=()=>{if(dragging.current){dragging.current=false;setGestureRevision(n=>n+1);}};
  window.addEventListener("pointerup",release);window.addEventListener("pointercancel",release);
  return()=>{window.removeEventListener("pointerup",release);window.removeEventListener("pointercancel",release);dragging.current=false;lines.current.clear();chart.remove();view.current=null;lastScope.current="";lastRows.current=null;};
 },[active]);
 useEffect(()=>{view.current?.series.applyOptions({priceFormat:{type:"custom",minMove:1e-12,formatter:n=>formatter.current(n)}});if(hover.current)hover.current.textContent="";},[displayFactor,active]);
 const lastScope=useRef("");
 const lastRows=useRef<ReplayWindow|null>(null);
 useEffect(()=>{
  const v=view.current;if(!v||dragging.current)return;
  if(!hasData){v.series.setData([]);v.volume.setData([]);lastScope.current="";if(hover.current)hover.current.textContent="";return;}
  if(lastScope.current!==seriesScope&&hover.current)hover.current.textContent="";
  const timeScale=v.chart.timeScale(),priceScale=v.series.priceScale();
  const range=timeScale.getVisibleLogicalRange(),previous=lastRows.current;
  const manualPrice=priceScale.options().autoScale?null:priceScale.getVisibleRange();
  const next={first:rows[0].time,last:rows[rows.length-1].time,count:rows.length,unit:replayIntervals[interval]*REPLAY_BASE_SECONDS};
  const candle=({time,open,high,low,close}:(typeof rows)[number])=>({time:time as UTCTimestamp,open,high,low,close});
  const bar=(r:(typeof rows)[number])=>({time:r.time as UTCTimestamp,value:r.volume,color:r.close>=r.open?"#008a5466":"#983b4766"});
  // The bounded replay drops its oldest sample and may change the first aggregate bucket.
  // Reconcile the full window, then restore native viewports instead of re-fitting the chart.
  if(previous&&lastScope.current===seriesScope&&previous.first===next.first&&previous.last===next.last&&previous.count===next.count){v.series.update(candle(rows[rows.length-1]));v.volume.update(bar(rows[rows.length-1]));}else{v.series.setData(rows.map(candle));v.volume.setData(rows.map(bar));}
  if(!range||!previous){
    const end=next.count-1+4;timeScale.setVisibleLogicalRange({from:Math.max(-3,end-69),to:end});
  }else{
    timeScale.setVisibleLogicalRange(preserveReplayRange(range,previous,next,following.current));
  }
  if(manualPrice&&Number.isFinite(manualPrice.from)&&Number.isFinite(manualPrice.to)&&manualPrice.to>manualPrice.from){
    priceScale.setVisibleRange(manualPrice);
  }
  lastScope.current=seriesScope;lastRows.current=next;
  if(mount.current){const actual=timeScale.getVisibleLogicalRange(),vertical=priceScale.getVisibleRange();mount.current.dataset.following=String(following.current);if(actual){mount.current.dataset.timeFrom=String(next.first+actual.from*next.unit);mount.current.dataset.timeTo=String(next.first+actual.to*next.unit);}if(vertical){mount.current.dataset.priceFrom=String(vertical.from);mount.current.dataset.priceTo=String(vertical.to);}}
 },[rows,hasData,seriesScope,active,gestureRevision]);
 useEffect(()=>{
  const v=view.current;if(!v)return;
  const wanted=new Map(entries.filter(e=>Number.isFinite(e.price)&&e.price>0).map(e=>[e.id,e]));
  for(const [id,old] of lines.current){const e=wanted.get(id);if(!e||e.price!==old.price||e.side!==old.side){v.series.removePriceLine(old.line);lines.current.delete(id);}}
  for(const [id,e] of wanted)if(!lines.current.has(id)){const color=e.side==="long"?"#00ff8d":"#ff676e";const line=v.series.createPriceLine({price:e.price,color,lineWidth:1,lineStyle:LineStyle.Dashed,axisLabelVisible:true,title:"Entry"});lines.current.set(id,{line,price:e.price,side:e.side});}
  if(mount.current)mount.current.dataset.entryCount=String(lines.current.size);
 },[active,entries]);
 function syncScale(){const options=view.current?.series.priceScale().options();if(!options)return;setAuto(options.autoScale);setLog(options.mode===PriceScaleMode.Logarithmic);}
 function toggleAuto(){const p=view.current?.series.priceScale();if(!p)return;p.applyOptions({autoScale:!p.options().autoScale});syncScale();}
 function toggleLog(){const p=view.current?.series.priceScale();if(!p)return;p.applyOptions({mode:p.options().mode===PriceScaleMode.Logarithmic?PriceScaleMode.Normal:PriceScaleMode.Logarithmic});syncScale();}
 return <section className="native-chart" aria-label="Animated simulated market chart" title="Simulated historical replay · 5× time acceleration">
  <div className="row between native-chart-header"><div className="r21-timeframe"><select aria-label="Replay timeframe" value={interval} onChange={e=>setInterval(e.target.value as ReplayInterval)}>{(["1m","3m","5m","15m","30m","1h","4h","1d"] as const).map(i=><option key={i} value={i}>{i}</option>)}</select><svg width="12" height="12" viewBox="0 0 16 16" aria-hidden="true"><path d="m4 6 4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/></svg></div><div className="row native-denomination"><button type="button" className="r22-chart-unit" disabled={!factor.current} aria-pressed={!!displayFactor} title={displayFactor?"Estimated simulated market cap using a fixed reference ratio; click for SOL price":"SOL price; click for estimated market cap"} onClick={()=>setCapMode(v=>!v)}>{displayFactor?"MCap · USD":"Price · SOL"}</button><button type="button" aria-pressed={!running} onClick={onToggle}>{running?"Pause":"Resume"}</button><button type="button" onClick={()=>{following.current=true;view.current?.chart.timeScale().scrollToRealTime();if(mount.current)mount.current.dataset.following="true";}}>Latest</button><button type="button" onClick={onRisk}>Risk ↗</button></div></div>
  <output className="native-ohlc" ref={hover}/><div className="native-chart-body"><div ref={mount} className="native-chart-surface" data-candle-count={hasData?rows.length:0} data-replay-tick={clock} data-interval={interval} data-scale-mode={log?"log":"linear"} data-auto-scale={auto} onPointerDown={event=>{dragging.current=true;const rect=event.currentTarget.getBoundingClientRect();if(event.clientX<rect.right-(view.current?.series.priceScale().width()??84))following.current=false;}} onWheel={event=>{const rect=event.currentTarget.getBoundingClientRect();if(event.clientX<rect.right-(view.current?.series.priceScale().width()??84))following.current=false;}} onPointerUp={()=>{if(dragging.current){dragging.current=false;setGestureRevision(n=>n+1);}requestAnimationFrame(syncScale);}} onDoubleClick={()=>requestAnimationFrame(syncScale)}/>{!hasData&&<div className="alpha-chart-overlay muted" role="status">Chart unavailable</div>}<div className="row native-scale-controls native-scale-corner"><button type="button" aria-pressed={log} onClick={toggleLog}>Log</button><button type="button" aria-pressed={auto} onClick={toggleAuto}>Auto</button></div></div>
 </section>;
}

type SelectedReference={market:ReferenceMarket;retrievedAt:string;fetchedAt:number};
const savedReferenceCache=new Map<string,SelectedReference>();
export function useSelectedReference(mint:string,enabled:boolean){
 const [entry,setEntry]=useState<SelectedReference|null>(null);
 useEffect(()=>{
  if(!enabled||!savedReferenceMints.some(m=>m===mint))return;
  const cached=savedReferenceCache.get(mint);
  if(cached&&Date.now()-cached.fetchedAt<120000){setEntry(cached);return;}
  const controller=new AbortController();
  const signal=AbortSignal.any([controller.signal,AbortSignal.timeout(10000)]);
  fetch("/api/alpha/reference?mint="+encodeURIComponent(mint),{signal,cache:"no-store"}).then(async response=>{
   if(!response.ok)throw Error("Reference unavailable");
   const d=await response.json();
   if(!["GeckoTerminal","DEX Screener"].includes(d.source)||d.mint!==mint||d.market?.mint!==mint||!addressPattern.test(d.market.pool)||d.executionAuthorized!==false||!Number.isFinite(Date.parse(d.retrievedAt)))throw Error("Invalid reference");
   const value={market:d.market as ReferenceMarket,retrievedAt:d.retrievedAt as string,fetchedAt:Date.now()};
   if(!controller.signal.aborted){savedReferenceCache.set(mint,value);setEntry(value);}
  }).catch(()=>{if(!controller.signal.aborted)setEntry(null);});
  return()=>controller.abort();
 },[mint,enabled]);
 return entry?.market.mint===mint&&Date.now()-entry.fetchedAt<120000?entry:null;
}
