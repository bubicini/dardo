"use client";
import {useEffect,useRef} from "react";
import {createChart,ColorType,LineSeries,type IChartApi,type ISeriesApi,type IPriceLine,type UTCTimestamp,type Time} from "lightweight-charts";
import {tokenPriceText} from "../../live/commercial-caps";
import type {MarkPoint} from "../../live/oracle-mark-series";
type Overlay={label:string;price:string;color:string};
const decimal=(s:string)=>Number(s)/1e18;
const valid=(s:string)=>/^\d{1,39}$/.test(s)&&Number.isFinite(decimal(s))&&decimal(s)>0;
export function OracleMarkChart({mint,marks,status,overlays,factor}:{mint:string;marks:MarkPoint[];status?:string;overlays:Overlay[];factor:number}){
 const host=useRef<HTMLDivElement>(null);
 const view=useRef<{chart:IChartApi;line:ISeriesApi<"Line">;lines:IPriceLine[]}|null>(null);
 const history=useRef<MarkPoint[]>([]);
 useEffect(()=>{
   if(!host.current)return;
   history.current=[];
   const chart=createChart(host.current,{autoSize:true,layout:{background:{type:ColorType.Solid,color:"#060607"},textColor:"#a5aca8",attributionLogo:true},
    grid:{vertLines:{color:"#151719"},horzLines:{color:"#151719"}},rightPriceScale:{borderColor:"#242426"},
    timeScale:{timeVisible:true,secondsVisible:true,borderColor:"#242426",rightOffset:3},
    localization:{timeFormatter:(time:Time)=>typeof time==="number"?new Date(time*1000).toISOString().slice(11,19)+" UTC":String(time)}});
   const line=chart.addSeries(LineSeries,{color:"#00FF8D",lineWidth:2,priceFormat:{type:"custom",minMove:0.000000000000000001,formatter:tokenPriceText}});
   view.current={chart,line,lines:[]};
   return()=>{chart.remove();view.current=null;history.current=[];};
 },[mint,factor]);
 useEffect(()=>{
   const v=view.current;if(!v||!marks.length)return;
   if(marks.some((p,i)=>!Number.isSafeInteger(p.time)||p.time<=0||!valid(p.price)||!/^\d{1,20}$/.test(p.sequence)||(i>0&&(p.time<=marks[i-1].time||BigInt(p.sequence)<=BigInt(marks[i-1].sequence)))))return;
   const first=history.current.length===0;
   const last=history.current.at(-1);
   // Reject regressions and conflicting duplicate observations. No invented
   // points or volume. Keep the latest hour of actual received observations.
   if(last&&BigInt(marks.at(-1)!.sequence)<BigInt(last.sequence))return;
   const byTime=new Map(history.current.map(p=>[p.time,p]));
   for(const p of marks){
     const old=byTime.get(p.time);
     if(old&&(old.price!==p.price||old.sequence!==p.sequence))return;
     byTime.set(p.time,p);
   }
   const cutoff=marks.at(-1)!.time-3600;
   history.current=[...byTime.values()].sort((a,b)=>a.time-b.time).filter(p=>p.time>=cutoff).slice(-720);
   const data:({time:UTCTimestamp;value:number}|{time:UTCTimestamp})[]=[];
   for(let i=0;i<history.current.length;i++){
     const p=history.current[i],prev=history.current[i-1];
     if(prev&&p.time-prev.time>15)data.push({time:(prev.time+1) as UTCTimestamp});
     data.push({time:p.time as UTCTimestamp,value:decimal(p.price)*factor});
   }
   v.line.setData(data);
   if(first)v.chart.timeScale().fitContent();
 },[marks,mint,factor]);
 const overlayKey=JSON.stringify(overlays);
 useEffect(()=>{
   const v=view.current;if(!v)return;
   for(const line of v.lines)v.line.removePriceLine(line);
   v.lines=(JSON.parse(overlayKey) as Overlay[]).filter(o=>valid(o.price)).map(o=>v.line.createPriceLine({price:decimal(o.price)*factor,title:o.label,color:o.color,lineWidth:1,axisLabelVisible:true}));
 },[mint,overlayKey,factor]);
 return <><p className="native-coverage muted">Oracle price · SOL / token · {status??"Unverified"} · trade candles and volume unavailable</p><div ref={host} className="native-chart-surface" data-series="oracle-marks" /></>;
}
