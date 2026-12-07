"use client";
import {useEffect,useId,useRef,useState,type CSSProperties,type FormEvent} from "react";
import {TokenIcon} from "./brand/token-icon";
import type {PreviewMarket} from "../preview/fixtures";
import {selectSceneMarkets} from "../alpha/scene-selection";
type SceneKind="discovery"|"lp"|"makers"|"funding"|"ecosystem"|"community";
const layouts:Record<SceneKind,readonly [number,number,number][]>={
 discovery:[[10,23,.9],[31,15,.75],[72,15,.85],[90,37,.68],[84,76,1.05],[59,85,.75],[19,79,.88],[11,53,.65]],
 lp:[[16,28,.9],[30,65,.72],[12,83,.65],[70,29,.9],[85,63,.75],[91,18,.6]],
 makers:[[13,27,.95],[32,43,1.1],[12,73,.68],[69,37,1.05],[86,70,.9],[86,15,.7]],
 funding:[[14,25,.75],[28,71,1],[42,26,.95],[58,73,.95],[72,25,1],[87,71,.75]],
 community:[[9,40,.65],[25,20,.95],[44,15,.75],[76,20,1],[90,43,.65],[80,78,.9],[24,80,.8],[50,64,1.45]],
 ecosystem:[]
};
const sceneCopy={discovery:"Token discovery",lp:"Proposed 50/50 fee split",makers:"Collateralized maker quotes",funding:"Dynamic funding",ecosystem:"DARDO concept token",community:"Community liquidity"};
export function TokenScene({markets=[],kind="discovery",active=true,variant=0}:{markets?:readonly PreviewMarket[];kind?:SceneKind;active?:boolean;variant?:number}){
 const id=useId(),[visible,setVisible]=useState(false),[foreground,setForeground]=useState(true);
 useEffect(()=>{const sync=()=>setForeground(!document.hidden);sync();document.addEventListener("visibilitychange",sync);return()=>document.removeEventListener("visibilitychange",sync);},[]);
 useEffect(()=>{const root=document.getElementById(id);if(!active||!root){setVisible(false);return;}if(!("IntersectionObserver" in window)){setVisible(true);return;}const io=new IntersectionObserver(([e])=>setVisible(e.isIntersecting),{threshold:.12});io.observe(root);return()=>io.disconnect();},[active,id]);
 const selected=selectSceneMarkets(markets,kind==="discovery",({discovery:0,lp:2,makers:4,funding:6,community:8,ecosystem:0}[kind]+variant),layouts[kind].length);
 const coins=kind==="ecosystem"?[]:selected.coins;
 return <figure id={id} className={"r17-token-scene r18-scene r17-scene-"+kind} data-motion={active&&visible&&foreground} aria-label={sceneCopy[kind]}>
  <div className="r17-scene-grid" aria-hidden="true"/>
  {kind!=="ecosystem"&&<div className="r17-scene-orbit" aria-hidden="true"/>}
  <div className="r17-token-field" aria-hidden="true">{selected.center&&<div className="r17-float-coin r19-center-coin" style={{"--i":0,"--x":"50%","--y":"50%","--coin-size":1.65} as CSSProperties}><TokenIcon market={selected.center}/></div>}{coins.map((m,i)=>{const [x,y,size]=layouts[kind][i];return <div className="r17-float-coin" key={m.mint} style={{"--i":i,"--x":x+"%","--y":y+"%","--coin-size":size} as CSSProperties}><TokenIcon market={m}/></div>;})}</div>
  {kind==="ecosystem"?<div className="r18-dardo-only"><div className="r17-dardo-coin"><img src="/r07/dardo-isotipo.svg" alt=""/></div></div>:kind==="lp"||kind==="makers"||kind==="funding"?<svg className={"r19-scene-vector r19-vector-"+kind} viewBox="0 0 160 140" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">{kind==="lp"?<><rect x="58" y="13" width="44" height="34" rx="7"/><path d="M80 47v23M36 92V70h88v22"/><rect x="13" y="92" width="46" height="34" rx="6"/><rect x="101" y="92" width="46" height="34" rx="6"/><path d="M24 108h24m64 0h24"/><circle className="r19-flow-dot" cx="80" cy="70" r="4" fill="currentColor"/></>:kind==="makers"?<><rect x="8" y="25" width="44" height="34" rx="7"/><rect x="108" y="81" width="44" height="34" rx="7"/><path d="M52 42h28v56h28M108 42H91m17 0-8-8m8 8-8 8M52 98h17m-17 0 8-8m-8 8 8 8"/><circle cx="80" cy="70" r="12"/><path d="m75 70 4 4 7-8"/></>:<><path d="M80 31v91m-27 0h54"/><circle cx="80" cy="31" r="5"/><g className="r19-scale-beam"><path d="M30 43h100M30 43 11 85h38L30 43Zm100 0-19 42h38l-19-42ZM11 85q19 25 38 0m62 0q19 25 38 0"/></g></>}</svg>:null}
 </figure>;
}
export function Waitlist({compact=false}:{compact?:boolean}){
 const [email,setEmail]=useState(""),[status,setStatus]=useState<"idle"|"busy"|"success"|"error">("idle"),[error,setError]=useState("");
 async function submit(e:FormEvent<HTMLFormElement>){e.preventDefault();if(status==="busy")return;setError("");setStatus("busy");try{
  const response=await fetch("/api/waitlist",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({email:email.trim(),source:compact?"account":"landing",consent:true}),signal:AbortSignal.timeout(12000)});
  if(!response.ok){setError(response.status===429?"Too many attempts. Try again later.":response.status===400?"Enter a valid email.":"Sign-up unavailable. Please try again.");setStatus("error");return;}
  const data=await response.json();if(data.ok!==true)throw Error("Invalid response");setEmail("");setStatus("success");
 }catch{setError("Sign-up unavailable. Please try again.");setStatus("error");}}
 return <div className={"r17-waitlist"+(compact?" r17-waitlist-compact r18-signup-form":"")}><div>{!compact&&<><span className="r17-kicker">EARLY ACCESS</span><h2>Get in early.</h2></>}<p>Be part of the next chapter of Dardo.</p></div><form onSubmit={submit}><label className="r17-email"><span>Email address</span><input type="email" required maxLength={254} autoComplete="email" placeholder="you@example.com" value={email} disabled={status==="busy"} onChange={e=>{setEmail(e.target.value);setStatus("idle");}}/></label><button type="submit" className="primary" disabled={status==="busy"}>{status==="busy"?"Joining…":"Join waitlist"}</button>{status==="success"&&<div className="r17-waitlist-result" role="status">You're on the list.</div>}{status==="error"&&<p role="alert">{error}</p>}<small>By joining, you agree to receive Dardo early-access updates by email. No trading account is created.</small></form></div>;
}
export function CommunityPools({markets,active}:{markets:readonly PreviewMarket[];active:boolean}){

 const eligible=markets.filter(m=>m.mint&&m.unitPrice&&m.unitPrice!=="—");
 const [mint,setMint]=useState(""),[amount,setAmount]=useState(""),[receipt,setReceipt]=useState<{symbol:string;amount:string}|null>(null);
 const [virtualTotals,setVirtualTotals]=useState<Record<string,string>>({});
 const [error,setError]=useState("");
 const [pickerOpen,setPickerOpen]=useState(false),[query,setQuery]=useState("");
 const picker=useRef<HTMLDivElement>(null);
 useEffect(()=>{if(!active){setPickerOpen(false);return;}const close=(e:PointerEvent)=>{if(e.target instanceof Node&&!picker.current?.contains(e.target))setPickerOpen(false);};const escape=(e:KeyboardEvent)=>{if(e.key==="Escape")setPickerOpen(false);};document.addEventListener("pointerdown",close);document.addEventListener("keydown",escape);return()=>{document.removeEventListener("pointerdown",close);document.removeEventListener("keydown",escape);};},[active]);
 const storageKey="dardo.alpha.community.virtual.v1";
 useEffect(()=>{try{const raw=JSON.parse(localStorage.getItem(storageKey)??"{}");if(raw&&typeof raw==="object"&&!Array.isArray(raw)){setVirtualTotals(Object.fromEntries(Object.entries(raw).filter(([k,v])=>/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(k)&&typeof v==="string"&&/^\d{1,30}$/.test(v)) as [string,string][]));}}catch{}},[]);
 const token=eligible.find(m=>m.mint===mint)??eligible[0];
 const valid=/^\d{1,12}(\.\d{1,6})?$/.test(amount)&&Number(amount)>0;
 const sol=token&&valid?Number(token.unitPrice)*Number(amount):NaN;
 const selectedUnits=BigInt(token?.mint?virtualTotals[token.mint]??"0":"0");
 const tokenTotal=(selectedUnits/1000000n).toString()+(selectedUnits%1000000n?"."+String(selectedUnits%1000000n).padStart(6,"0").replace(/0+$/,""):"");
 function contribute(){if(!token?.mint||!valid)return;try{const [whole,frac=""]=amount.split(".");const units=BigInt(whole)*1000000n+BigInt(frac.padEnd(6,"0"));const next={...virtualTotals,[token.mint]:String(selectedUnits+units)};localStorage.setItem(storageKey,JSON.stringify(next));setVirtualTotals(next);setReceipt({symbol:token.symbol,amount});setAmount("");setError("");}catch{setError("Could not save the simulated contribution.");}}
 return <section className="r17-community" id="r17-community-pools"><div data-story-reveal=""><span className="r17-kicker">COMMUNITY LIQUIDITY · PLANNED</span><h2>Your token.<br/>Your community.</h2><p>Explore how community contributions could help grow token-specific liquidity, subject to valuation, custody and risk review.</p><TokenScene markets={markets} kind="community" active={active}/></div><div className="r17-community-form" data-story-reveal=""><span className="r17-kicker">CONTRIBUTION PREVIEW</span><div className="r18-community-picker" ref={picker}><span className="r18-field-label">Market</span><button type="button" className="r18-picker-trigger" aria-label="Community token" aria-expanded={pickerOpen} onClick={()=>{setPickerOpen(v=>!v);setQuery("");}}>{token?<><TokenIcon market={token}/><b>{token.symbol}</b></>:"No markets available"}<svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><path d="m4 6 4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round"/></svg></button>{pickerOpen&&<div className="r18-picker-menu"><input aria-label="Search community tokens" placeholder="Search tokens" autoFocus value={query} onChange={e=>setQuery(e.target.value)}/><div className="r18-picker-results">{eligible.filter(m=>(m.symbol+" "+m.name).toLowerCase().includes(query.toLowerCase())).map(m=><button type="button" key={m.mint} aria-label={"Select "+m.symbol} onClick={()=>{setMint(m.mint!);setReceipt(null);setPickerOpen(false);}}><TokenIcon market={m}/><span>{m.symbol}</span></button>)}</div></div>}</div><label>Amount<div className="r17-community-amount"><input aria-label="Community token amount" inputMode="decimal" placeholder="0.00" value={amount} onChange={e=>{setAmount(e.target.value);setReceipt(null);}}/>{token&&<><TokenIcon market={token}/><b>{token.symbol}</b></>}</div></label><div className="r17-community-value"><span>Reference value</span><b>{Number.isFinite(sol)?(sol>0&&sol<.001?"<0.001":new Intl.NumberFormat("en-US",{maximumFractionDigits:3}).format(sol))+" SOL":"—"}</b></div><button className="primary" type="button" disabled={!token||!valid} onClick={contribute}>Preview contribution {token?.symbol??""}</button><div className="r17-community-value"><span>Virtual community pool</span><b>{token?tokenTotal+" "+token.symbol:"—"}</b></div>{receipt&&<p role="status">Simulated contribution: {receipt.amount} {receipt.symbol}. No tokens transferred.</p>}{error&&<p role="alert">{error}</p>}<small>Simulation only. No wallet balance, deposit, conversion or share issuance. Token contributions do not increase the SOL-backed Master Pool or trading capacity.</small></div></section>;
}
