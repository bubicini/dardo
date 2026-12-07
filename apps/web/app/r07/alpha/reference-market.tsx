"use client";
import {useEffect,useMemo,useRef,useState} from "react";
import {CandlestickSeries,HistogramSeries,ColorType,PriceScaleMode,createChart,type IChartApi,type ISeriesApi,type UTCTimestamp,type Time} from "lightweight-charts";
import {addressPattern,savedReferenceMints,type ReferenceMarket} from "./reference-data";
import type {Candle} from "../preview/fixtures";

export const referenceUsd=(n:number|null|undefined)=>n==null||!Number.isFinite(n)?"—":new Intl.NumberFormat("en-US",{style:"currency",currency:"USD",notation:"compact",maximumFractionDigits:2}).format(n);
export function referenceAge(created:string|undefined,observed:string|undefined){
 if(!created||!observed)return "—";
 const n=Math.floor((Date.parse(observed)-Date.parse(created))/1000);
 return !Number.isFinite(n)||n<0?"—":n>=86400?Math.floor(n/86400)+"d":n>=3600?Math.floor(n/3600)+"h":Math.floor(n/60)+"m";
}
const sol=(n:number)=>n===0?"0":n>=1?n.toFixed(6):n.toPrecision(6);
type Catalog={source:string;markets:ReferenceMarket[];retrievedAt:string;pages:number;requestedPages:number};
export function useReferenceCatalog(active:boolean){
 const [catalog,setCatalog]=useState<Catalog|null>(null),[status,setStatus]=useState(""),[revision,setRevision]=useState(0);
 useEffect(()=>{
  if(!active)return;const controller=new AbortController();setStatus("Loading market references…");
  fetch("/api/alpha/catalog",{signal:controller.signal,cache:"no-store"}).then(async r=>{if(!r.ok)throw Error();const d=await r.json() as Catalog;if(d.source!=="GeckoTerminal"||!Array.isArray(d.markets))throw Error();return d;}).then(d=>{if(!controller.signal.aborted){setCatalog(d);setStatus(d.markets.length?"":"No qualifying SOL pools returned.");}}).catch(()=>{if(!controller.signal.aborted){setCatalog(null);setStatus("Market references unavailable · saved scenarios remain available");}});
  return()=>controller.abort();
 },[active,revision]);
 return {catalog,status,refresh:()=>setRevision(n=>n+1)};
}
type View={chart:IChartApi;series:ISeriesApi<"Candlestick">;volume:ISeriesApi<"Histogram">};
const syntheticTime=1700000000;
export function ReferenceChart({active,scenario,simulatedMark,clock,running,reviewing,onToggle,onRisk}:{active:boolean;scenario:readonly Candle[];simulatedMark:string;clock:number;running:boolean;reviewing:boolean;onToggle:()=>void;onRisk:()=>void}){
 const [auto,setAuto]=useState(true),[log,setLog]=useState(false);
 const mount=useRef<HTMLDivElement>(null),hover=useRef<HTMLOutputElement>(null),view=useRef<View|null>(null);
 const scale=useRef({auto,log});scale.current={auto,log};
 const rows=useMemo(()=>scenario.map(([open,high,low,close,volume],i)=>({time:syntheticTime+(clock+i)*300,open,high,low,close,volume})).filter(r=>[r.open,r.high,r.low,r.close].every(n=>Number.isFinite(n)&&n>0)),[scenario,clock]);
 const hasData=active&&rows.length>0,seriesScope="scenario";
 useEffect(()=>{
  if(!active||!mount.current)return;
  const chart=createChart(mount.current,{autoSize:true,layout:{background:{type:ColorType.Solid,color:"#060607"},textColor:"#a5aca8",attributionLogo:true,panes:{separatorColor:"#202224",separatorHoverColor:"#202224",enableResize:false}},grid:{vertLines:{color:"#151719"},horzLines:{color:"#151719"}},rightPriceScale:{minimumWidth:84,borderColor:"#242426",autoScale:scale.current.auto,mode:scale.current.log?PriceScaleMode.Logarithmic:PriceScaleMode.Normal,scaleMargins:{top:0.14,bottom:0.14}},timeScale:{minimumHeight:26,timeVisible:true,borderColor:"#242426",rightOffset:4,barSpacing:7,minBarSpacing:2,shiftVisibleRangeOnNewBar:true,tickMarkFormatter:(t:Time)=>typeof t==="number"?("#"+(Math.round((t-syntheticTime)/300)+1)):""},localization:{locale:"en-GB",timeFormatter:(t:Time)=>typeof t==="number"?("Scenario step "+(Math.round((t-syntheticTime)/300)+1)):String(t)}});
  const series=chart.addSeries(CandlestickSeries,{upColor:"#00ff8d",downColor:"#ff676e",borderVisible:false,wickUpColor:"#00ff8d",wickDownColor:"#ff676e",priceFormat:{type:"custom",minMove:1e-12,formatter:sol}});
  const volume=chart.addSeries(HistogramSeries,{priceFormat:{type:"volume"},lastValueVisible:false,priceLineVisible:false},1);volume.priceScale().applyOptions({minimumWidth:84});chart.panes()[1]?.setHeight(62);
  view.current={chart,series,volume};
  chart.subscribeCrosshairMove(e=>{const r=e.seriesData.get(series);if(hover.current)hover.current.textContent=r&&"open" in r?"O "+sol(r.open)+"  H "+sol(r.high)+"  L "+sol(r.low)+"  C "+sol(r.close):"";});
  return()=>{chart.remove();view.current=null;lastScope.current="";};
 },[active]);
 const lastScope=useRef("");
 useEffect(()=>{
  const v=view.current;if(!v)return;
  if(!hasData){v.series.setData([]);v.volume.setData([]);lastScope.current="";if(hover.current)hover.current.textContent="";return;}
  if(lastScope.current!==seriesScope&&hover.current)hover.current.textContent="";
  const range=v.chart.timeScale().getVisibleLogicalRange();
  v.series.setData(rows.map(({time,open,high,low,close})=>({time:time as UTCTimestamp,open,high,low,close})));
  v.volume.setData(rows.map(r=>r.volume===undefined?{time:r.time as UTCTimestamp}:{time:r.time as UTCTimestamp,value:r.volume,color:r.close>=r.open?"#008a54":"#983b47"}));
  if(lastScope.current!==seriesScope||!range){const end=rows.length+4;v.chart.timeScale().setVisibleLogicalRange({from:end-69,to:end});lastScope.current=seriesScope;}else v.chart.timeScale().setVisibleLogicalRange(range);
 },[rows,hasData,seriesScope,active]);
 useEffect(()=>{view.current?.series.priceScale().applyOptions({autoScale:auto,mode:log?PriceScaleMode.Logarithmic:PriceScaleMode.Normal});},[auto,log,hasData,seriesScope,active]);
 return <section className="native-chart" aria-label="Animated simulated market chart">
  <div className="row between native-chart-header"><div className="alpha-market-motion" data-running={running&&!reviewing}><i className="dot"/><span>{reviewing?"Review paused":running?"Market replay":"Paused"}</span></div><div className="row native-denomination"><button type="button" aria-pressed={!running} onClick={onToggle}>{running?"Pause":"Resume"}</button><button type="button" onClick={()=>view.current?.chart.timeScale().scrollToRealTime()}>Latest</button><button type="button" onClick={onRisk}>Risk ↗</button></div></div>
  <output className="native-ohlc" ref={hover}/><div className="native-chart-body"><div ref={mount} className="native-chart-surface" data-candle-count={hasData?rows.length:0} data-replay-tick={clock}/>{!hasData&&<div className="alpha-chart-overlay muted" role="status">Chart unavailable</div>}<div className="row native-scale-controls native-scale-corner"><button type="button" aria-pressed={log} onClick={()=>setLog(v=>!v)}>Log</button><button type="button" aria-pressed={auto} onClick={()=>setAuto(v=>!v)}>Auto</button></div></div>
  <div className="chart-footer alpha-chart-caption"><span className="muted">Simulated prices · Virtual SOL</span><span className="green">{simulatedMark} SOL</span></div>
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
   if(d.source!=="GeckoTerminal"||d.mint!==mint||d.market?.mint!==mint||!addressPattern.test(d.market.pool)||d.executionAuthorized!==false||!Number.isFinite(Date.parse(d.retrievedAt)))throw Error("Invalid reference");
   const value={market:d.market as ReferenceMarket,retrievedAt:d.retrievedAt as string,fetchedAt:Date.now()};
   if(!controller.signal.aborted){savedReferenceCache.set(mint,value);setEntry(value);}
  }).catch(()=>{if(!controller.signal.aborted)setEntry(null);});
  return()=>controller.abort();
 },[mint,enabled]);
 return entry?.market.mint===mint&&Date.now()-entry.fetchedAt<120000?entry:null;
}
