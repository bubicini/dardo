"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { CandlestickSeries, ColorType, createChart, type UTCTimestamp } from "lightweight-charts";
import { addressPattern, type ReferenceMarket, type ReferenceCandle } from "./reference-data";
const usd=(n:number|null)=>n===null?"—":new Intl.NumberFormat("en-US",{style:"currency",currency:"USD",notation:"compact",maximumFractionDigits:2}).format(n);
const sol=(n:number)=>n===0?"0":n>=1?n.toFixed(6):n.toPrecision(6);
const intervals=["5m","15m","1h","4h"] as const;
type Catalog={source:string;markets:ReferenceMarket[];retrievedAt:string;pages:number;requestedPages:number};
export function ReferenceCatalog({active,onSimulate}:{active:boolean;onSimulate:(row:ReferenceMarket)=>void}){
 const [catalog,setCatalog]=useState<Catalog|null>(null),[status,setStatus]=useState(""),[query,setQuery]=useState(""),[refresh,setRefresh]=useState(0);
 useEffect(()=>{
  if(!active)return;const controller=new AbortController();
  setStatus("Loading market references…");
  fetch("/api/alpha/catalog",{signal:controller.signal,cache:"no-store"}).then(async r=>{if(!r.ok)throw Error();const data=await r.json() as Catalog;if(!Array.isArray(data.markets)||data.source!=="GeckoTerminal")throw Error();return data;}).then(data=>{if(!controller.signal.aborted){setCatalog(data);setStatus(data.markets.length?"":"No qualifying SOL pools returned.");}}).catch(()=>{if(!controller.signal.aborted){setCatalog(null);setStatus("Market references unavailable. Scenario markets remain available below.");}});
  return()=>controller.abort();
 },[active,refresh]);
 const filtered=useMemo(()=>catalog?.markets.filter(m=>[m.symbol,m.name,m.mint].join(" ").toLowerCase().includes(query.trim().toLowerCase()))??[],[catalog,query]);
 return <div className="alpha-reference">
  <div className="section-line row between"><div><span className="index">MARKET DISCOVERY</span><h2>Trending SOL pools</h2></div><div className="row"><input aria-label="Search reference markets" placeholder="Search symbol or mint" value={query} onChange={e=>setQuery(e.target.value)}/><button onClick={()=>setRefresh(v=>v+1)}>Refresh</button></div></div>
  <p className="tiny muted">GeckoTerminal · 1h trending · Reported pool liquidity ≥ $10k · Not Dardo trading eligibility or Pump.fun's official ranking.</p>
  <p className="tiny muted" role="status">{status||((catalog?.markets.length??0)+" unique tokens · "+(catalog?.pages??0)+"/"+(catalog?.requestedPages??3)+" pages returned · Response "+(catalog?new Date(catalog.retrievedAt).toLocaleTimeString():"—"))}</p>
  {filtered.length>0&&<div className="panel scroll"><table className="table"><thead><tr><th>Market / SOL</th><th>Price · SOL</th><th>Market cap</th><th>24h volume</th><th>Liquidity</th><th>24h</th><th></th></tr></thead><tbody>{filtered.map(m=><tr key={m.mint}><td><b>{m.symbol}</b><div className="tiny muted" title={m.mint}>{m.dex} · {m.mint.slice(0,4)}…{m.mint.slice(-4)}</div></td><td className="mono">{sol(Number(m.mark)/1e18)}</td><td>{usd(m.marketCapUsd)}</td><td>{usd(m.volumeUsd)}</td><td>{usd(m.liquidityUsd)}</td><td className={m.changePct===null?"muted":m.changePct>=0?"green":"red"}>{m.changePct===null?"—":(m.changePct>0?"+":"")+m.changePct.toFixed(2)+"%"}</td><td><button className="trade-link" onClick={()=>onSimulate(m)}>Simulate →</button></td></tr>)}</tbody></table></div>}
 </div>;
}
export function ReferenceChart({market,active}:{market:ReferenceMarket;active:boolean}){
 const [interval,setInterval]=useState<typeof intervals[number]>("5m"),[rows,setRows]=useState<ReferenceCandle[]>([]),[status,setStatus]=useState(""),[received,setReceived]=useState("");
 const mount=useRef<HTMLDivElement>(null);
 useEffect(()=>{
  if(!active)return;
  const controller=new AbortController();setRows([]);setReceived("");setStatus("Loading historical candles…");
  if(!addressPattern.test(market.mint)||!addressPattern.test(market.pool)){setStatus("Invalid pool reference");return;}
  const params=new URLSearchParams({mint:market.mint,pool:market.pool,interval});
  fetch("/api/alpha/candles?"+params,{signal:controller.signal,cache:"no-store"}).then(async r=>{if(!r.ok)throw Error();const d=await r.json();if(d.mint!==market.mint||d.pool!==market.pool||d.interval!==interval||!Array.isArray(d.rows))throw Error();return d;}).then(d=>{if(!controller.signal.aborted){setRows(d.rows);setReceived(d.retrievedAt);setStatus(d.rows.length?"":"No historical candles available.");}}).catch(()=>{if(!controller.signal.aborted)setStatus("Historical candles unavailable. Switch to scenario to trade.");});
  return()=>controller.abort();
 },[active,market.mint,market.pool,interval]);
 useEffect(()=>{
  if(!active||!mount.current||!rows.length)return;
  const chart=createChart(mount.current,{autoSize:true,layout:{background:{type:ColorType.Solid,color:"#060607"},textColor:"#a5aca8",attributionLogo:true},grid:{vertLines:{color:"#151719"},horzLines:{color:"#151719"}},rightPriceScale:{borderColor:"#242426"},timeScale:{timeVisible:true,borderColor:"#242426"}});
  const series=chart.addSeries(CandlestickSeries,{upColor:"#00ff8d",downColor:"#ff766c",borderVisible:false,wickUpColor:"#00ff8d",wickDownColor:"#ff766c",priceFormat:{type:"custom",minMove:1e-12,formatter:sol}});
  series.setData(rows.map(row=>({...row,time:row.time as UTCTimestamp})));chart.timeScale().fitContent();
  return()=>chart.remove();
 },[active,rows]);
 return <section className="alpha-reference-chart" aria-label="Historical reference chart">
  <div className="row between alpha-chart-tools"><div className="tabs">{intervals.map(i=><button key={i} aria-pressed={i===interval} onClick={()=>setInterval(i)}>{i}</button>)}</div><span className="muted tiny">GeckoTerminal · SOL</span></div>
  {status?<p className="alpha-reference-empty" role="status">{status}</p>:<div ref={mount} className="alpha-reference-surface"/>}
  <div className="alpha-chart-tools tiny muted">{received?"Historical pool candles · Response "+new Date(received).toLocaleTimeString():"Reference data only"} · Not the simulated execution price</div>
 </section>;
}
