"use client";
import {useEffect,useId,useRef,useState,type CSSProperties,type FormEvent} from "react";
import {TokenIcon} from "./brand/token-icon";
import type {PreviewMarket} from "../preview/fixtures";
import {selectSceneMarkets} from "../alpha/scene-selection";
import {communityScale} from "../alpha/community-scale";
import {useSelectedReference} from "../alpha/reference-market";
import {COMMUNITY_KEY,LEGACY_MINT,readCommunityRecords,saveCommunityRecords,mergeCommunityIdentity,captureCommunityThumbnail,type CommunityRecords} from "../alpha/community-records";
type SceneKind="discovery"|"lp"|"makers"|"funding"|"ecosystem"|"community";
const layouts:Record<SceneKind,readonly [number,number,number][]>={
 discovery:[[10,23,.9],[31,15,.75],[72,15,.85],[90,37,.68],[84,76,1.05],[59,85,.75],[19,79,.88],[11,53,.65]],
 lp:[[16,28,.9],[30,65,.72],[12,83,.65],[70,29,.9],[85,63,.75],[91,18,.6]],
 makers:[[13,27,.95],[32,43,1.1],[12,73,.68],[69,37,1.05],[86,70,.9],[86,15,.7]],
 funding:[[14,25,.75],[28,71,1],[42,26,.95],[58,73,.95],[72,25,1],[87,71,.75]],
 community:[[9,40,.65],[25,20,.95],[44,15,.75],[76,20,1],[90,43,.65],[80,78,.9],[24,80,.8]],
 ecosystem:[]
};
const sceneCopy={discovery:"Token discovery",lp:"Shared capital and planned fee participation",makers:"Collateralized maker quotes",funding:"Dynamic funding",ecosystem:"DARDO concept token",community:"Community liquidity"};
export function TokenScene({markets=[],kind="discovery",active=true,variant=0}:{markets?:readonly PreviewMarket[];kind?:SceneKind;active?:boolean;variant?:number}){
 const id=useId(),[visible,setVisible]=useState(false),[foreground,setForeground]=useState(true);
 useEffect(()=>{const sync=()=>setForeground(!document.hidden);sync();document.addEventListener("visibilitychange",sync);return()=>document.removeEventListener("visibilitychange",sync);},[]);
 useEffect(()=>{const root=document.getElementById(id);if(!active||!root){setVisible(false);return;}if(!("IntersectionObserver" in window)){setVisible(true);return;}const io=new IntersectionObserver(([e])=>setVisible(e.isIntersecting),{threshold:.12});io.observe(root);return()=>io.disconnect();},[active,id]);
 const selected=selectSceneMarkets(markets,kind==="discovery"||kind==="community",({discovery:0,lp:2,makers:4,funding:6,community:8,ecosystem:0}[kind]+variant),layouts[kind].length);
 const coins=kind==="ecosystem"?[]:selected.coins;
 const placement=(center:PreviewMarket|undefined,list:readonly PreviewMarket[])=>{
  const result:{market:PreviewMarket;x:number;y:number;size:number;index:number;center:boolean}[]=[];
  if(center)result.push({market:center,x:50,y:50,size:1.65,index:0,center:true});
  for(const [i,m] of list.entries()){const slots=layouts[kind];const slot=list.length<slots.length?Math.floor(i*slots.length/list.length):i;const [x,y,size]=slots[slot];result.push({market:m,x,y,size,index:i+1,center:false});}
  return result;
 };
 const next=placement(selected.center,coins);
 const signature=next.map(c=>[c.market.mint,c.market.imageUrl,c.x,c.y,c.size].join(":")).join("|");
 const [scene,setScene]=useState({signature,coins:next});
 const [departing,setDeparting]=useState<typeof next>([]);
 useEffect(()=>{if(scene.signature===signature)return;const moving=active&&visible&&foreground&&!window.matchMedia("(prefers-reduced-motion: reduce)").matches;setDeparting(moving?scene.coins.filter(c=>!next.some(n=>n.market.mint===c.market.mint)):[]);setScene({signature,coins:next});},[signature,active,visible,foreground,scene]);
 useEffect(()=>{if(!departing.length)return;const timer=window.setTimeout(()=>setDeparting([]),240);return()=>window.clearTimeout(timer);},[departing]);
 const centerOccupied=[...scene.coins,...departing].some(c=>c.center);
 const displayed=[...departing.filter(c=>!scene.coins.some(n=>n.market.mint===c.market.mint)).map(c=>({...c,leaving:true})),...scene.coins.map(c=>({...c,leaving:false}))];
 return <figure id={id} className={"r17-token-scene r18-scene r17-scene-"+kind} data-motion={active&&visible&&foreground} aria-label={sceneCopy[kind]}>
  <div className="r17-scene-grid" aria-hidden="true"/>
  {kind!=="ecosystem"&&<div className="r17-scene-orbit" aria-hidden="true"/>}
  <div className="r17-token-field r23-token-field" aria-hidden="true">{displayed.map(c=><div key={c.market.mint} className={"r17-float-coin r23-coin"+(c.center?" r19-center-coin":"")+(c.leaving?" r23-coin-leaving":"")} style={{"--i":c.index,"--x":c.x+"%","--y":c.y+"%","--coin-size":c.size} as CSSProperties}><div className="r23-coin-motion" key={c.market.imageUrl??c.market.mint}><TokenIcon market={c.market}/></div></div>)}</div>
  {kind==="ecosystem"?<div className="r18-dardo-only"><div className="r17-dardo-coin"><img src="/r07/dardo-isotipo.svg" alt=""/></div></div>:(kind==="lp"||kind==="makers"||kind==="funding"||kind==="community")&&!centerOccupied?<svg className={"r19-scene-vector r19-vector-"+kind} viewBox="0 0 120 120" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">{kind==="lp"?<><rect x="25" y="74" width="70" height="13" rx="4"/><rect x="32" y="57" width="56" height="13" rx="4"/><rect x="39" y="40" width="42" height="13" rx="4"/><path d="M60 34V14m-9 9 9-9 9 9"/></>:kind==="community"?<><circle cx="60" cy="38" r="13"/><path d="M35 86v-9a25 25 0 0 1 50 0v9Z"/><circle cx="26" cy="46" r="10"/><circle cx="94" cy="46" r="10"/><path d="M32 64a20 20 0 0 0-24 19v6h19m61-25a20 20 0 0 1 24 19v6H93"/></>:kind==="makers"?<><path d="M24 32h30M24 46h22M24 60h14M96 60H82M96 74H74M96 88H66"/><rect x="50" y="50" width="20" height="20" rx="5"/><path d="m55 60 4 4 6-8"/></>:<><path d="M60 27v76m-20 0h40"/><g className="r19-scale-beam" style={{transformOrigin:"60px 37px"}}><path d="M20 37h80M20 37 7 68h26L20 37Zm80 0L87 68h26l-13-31ZM7 68q13 17 26 0m54 0q13 17 26 0"/></g><circle cx="60" cy="37" r="4" fill="currentColor"/></>}</svg>:null}
 </figure>;
}
const WAITLIST_JOINED="dardo.alpha.waitlist.joined.v1";
let joinedThisTab=false;
export function Waitlist({compact=false}:{compact?:boolean}){
 const [email,setEmail]=useState(""),[status,setStatus]=useState<"idle"|"busy"|"success"|"error">("idle"),[error,setError]=useState("");
 useEffect(()=>{const sync=()=>{try{if(joinedThisTab||localStorage.getItem(WAITLIST_JOINED)==="1")setStatus("success");}catch{if(joinedThisTab)setStatus("success");}};sync();window.addEventListener("storage",sync);window.addEventListener("dardo-waitlist-joined",sync);return()=>{window.removeEventListener("storage",sync);window.removeEventListener("dardo-waitlist-joined",sync);};},[]);
 async function submit(e:FormEvent<HTMLFormElement>){e.preventDefault();if(status==="busy"||status==="success"||joinedThisTab)return;setError("");setStatus("busy");try{
  const response=await fetch("/api/waitlist",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({email:email.trim(),source:compact?"account":"landing",consent:true}),signal:AbortSignal.timeout(12000)});
  if(!response.ok){const failure=await response.json().catch(()=>null);setError(failure?.code==="local_waitlist_not_configured"?"Local preview: waitlist connection not configured.":response.status===429?"Too many attempts. Try again later.":response.status===400?"Enter a valid email.":"Sign-up unavailable. Please try again.");setStatus("error");return;}
  const data=await response.json();if(data.ok!==true)throw Error("Invalid response");setEmail("");joinedThisTab=true;try{localStorage.setItem(WAITLIST_JOINED,"1");}catch{}setStatus("success");window.dispatchEvent(new Event("dardo-waitlist-joined"));
 }catch{setError("Sign-up unavailable. Please try again.");setStatus("error");}}
 return <div className={"r17-waitlist"+(compact?" r17-waitlist-compact r18-signup-form":"")}><div>{!compact&&<><span className="r17-kicker">EARLY ACCESS</span><h2>Get in early.</h2></>}<p>Be part of the next chapter of Dardo.</p></div><form onSubmit={submit} className={status==="success"?"r22-waitlist-confirmed":undefined}>{status!=="success"&&<label className="r17-email"><span>Email address</span><input type="email" required maxLength={254} autoComplete="email" placeholder="you@example.com" value={email} disabled={status==="busy"||status==="success"} onChange={e=>{setEmail(e.target.value);setStatus("idle");}}/></label>}<button type="submit" className="primary r21-join-button" data-joined={status==="success"} disabled={status==="busy"||status==="success"}>{status==="success"?<><span className="r21-joined-check" aria-hidden="true">✓</span><span role="status">You're on the list.</span></>:status==="busy"?"Joining…":"Join waitlist"}</button>{status==="error"&&<p role="alert">{error}</p>}{status!=="success"&&<small>By joining, you agree to receive Dardo early-access updates by email. No trading account is created.</small>}</form></div>;
}
export function CommunityPools({markets,active}:{markets:readonly PreviewMarket[];active:boolean}){

 const [mint,setMint]=useState(""),[amount,setAmount]=useState(""),[receipt,setReceipt]=useState<{symbol:string;amount:string}|null>(null);
 const [records,setRecords]=useState<CommunityRecords>({});
 const [loaded,setLoaded]=useState(false);
 const attemptedImages=useRef(new Set<string>()),imageBusy=useRef(false);
 const [imageRevision,setImageRevision]=useState(0);
 const [error,setError]=useState("");
 const [poolRevision,setPoolRevision]=useState(0);
 useEffect(()=>{if(!receipt)return;const timeout=window.setTimeout(()=>setReceipt(null),2200);return()=>window.clearTimeout(timeout);},[receipt]);
 const [pickerOpen,setPickerOpen]=useState(false),[query,setQuery]=useState("");
 const picker=useRef<HTMLDivElement>(null);
 useEffect(()=>{if(!active){setPickerOpen(false);return;}const close=(e:PointerEvent)=>{if(e.target instanceof Node&&!picker.current?.contains(e.target))setPickerOpen(false);};const escape=(e:KeyboardEvent)=>{if(e.key==="Escape")setPickerOpen(false);};document.addEventListener("pointerdown",close);document.addEventListener("keydown",escape);return()=>{document.removeEventListener("pointerdown",close);document.removeEventListener("keydown",escape);};},[active]);
 const legacyReference=useSelectedReference(LEGACY_MINT,active&&!!records[LEGACY_MINT]&&!records[LEGACY_MINT]?.imageUrl&&!markets.some(m=>m.mint===LEGACY_MINT&&m.imageUrl));
 useEffect(()=>{const sync=()=>{try{const current=readCommunityRecords(localStorage);if(localStorage.getItem(COMMUNITY_KEY)===null)saveCommunityRecords(localStorage,current);setRecords(current);setLoaded(true);}catch{setError("Could not load saved community pools.");}};sync();const change=(e:StorageEvent)=>{if(e.key===COMMUNITY_KEY)sync();};window.addEventListener("storage",change);return()=>window.removeEventListener("storage",change);},[]);
 useEffect(()=>{if(!loaded)return;try{const current=readCommunityRecords(localStorage);let changed=false;for(const m of [...markets,...(legacyReference?[legacyReference.market]:[])]){if(!m.mint||!current[m.mint])continue;const next=mergeCommunityIdentity(current[m.mint],m);if(JSON.stringify(next)!==JSON.stringify(current[m.mint])){current[m.mint]=next;changed=true;}}if(changed){saveCommunityRecords(localStorage,current);setRecords(current);}}catch{}},[markets,legacyReference,loaded,records]);
 useEffect(()=>{if(!active||!loaded||imageBusy.current)return;const candidate=Object.entries(records).find(([mint,row])=>row.imageUrl&&!row.thumbnail&&!attemptedImages.current.has(mint+":"+row.imageUrl));if(!candidate)return;const [key,row]=candidate,url=row.imageUrl!;attemptedImages.current.add(key+":"+url);imageBusy.current=true;void captureCommunityThumbnail(url).then(thumb=>{if(!thumb)return;try{const current=readCommunityRecords(localStorage);if(!current[key]||current[key].imageUrl!==url||current[key].thumbnail)return;current[key]={...current[key],thumbnail:thumb};saveCommunityRecords(localStorage,current);setRecords(current);}catch{}}).finally(()=>{imageBusy.current=false;setImageRevision(v=>v+1);});},[active,loaded,records,imageRevision]);
 const virtualTotals=Object.fromEntries(Object.entries(records).map(([key,row])=>[key,row.units]));
 // A saved contribution remains a selectable simulation even when its market
 // falls out of the refreshed catalog; do not substitute a different token.
 const eligible:PreviewMarket[]=markets.filter(m=>m.mint&&m.unitPrice&&m.unitPrice!=="—");
 for(const [key,row] of Object.entries(records)){
  if(eligible.some(m=>m.mint===key))continue;
  const live=markets.find(m=>m.mint===key);
  eligible.push({mint:key,symbol:row.symbol??live?.symbol??key.slice(0,6)+"…",name:row.name??live?.name??"Saved token",imageUrl:row.imageUrl??live?.imageUrl,price:"—",change:"—",max:0,color:"",watch:false});
 }
 const token=eligible.find(m=>m.mint===mint)??eligible[0];
 function communityIcon(m:PreviewMarket){const thumb=m.mint?records[m.mint]?.thumbnail:undefined;return thumb?<span className="token r23-saved-logo"><img src={thumb} alt="" width={44} height={44}/></span>:<TokenIcon key={m.mint} market={m}/>;}
 const valid=/^\d{1,12}(\.\d{1,6})?$/.test(amount)&&Number(amount)>0;
 const sol=token&&valid?Number(token.unitPrice)*Number(amount):NaN;
 const selectedUnits=BigInt(token?.mint?virtualTotals[token.mint]??"0":"0");
 const tokenTotal=(selectedUnits/1000000n).toString()+(selectedUnits%1000000n?"."+String(selectedUnits%1000000n).padStart(6,"0").replace(/0+$/,""):"");
 function contribute(){if(!loaded||!token?.mint||!valid)return;try{const [whole,frac=""]=amount.split(".");const units=BigInt(whole)*1000000n+BigInt(frac.padEnd(6,"0"));const current=readCommunityRecords(localStorage);const prior=current[token.mint]??{units:"0"};const total=BigInt(prior.units)+units;if(String(total).length>30)throw Error("Contribution limit");const next={...current,[token.mint]:mergeCommunityIdentity({...prior,units:String(total)},token)};saveCommunityRecords(localStorage,next);setRecords(next);setPoolRevision(v=>v+1);setReceipt({symbol:token.symbol,amount});setAmount("");setError("");}catch{setError("Could not save the simulated contribution.");}}

 return <section className="r17-community" id="r17-community-pools"><div data-story-reveal=""><span className="r17-kicker">COMMUNITY LIQUIDITY · PLANNED</span><h2>Your token.<br/>Your community.</h2><p>Explore how community contributions could help grow token-specific liquidity, subject to valuation, custody and risk review.</p><TokenScene markets={markets} kind="community" active={active}/></div><div className="r17-community-form" data-story-reveal=""><span className="r17-kicker">CONTRIBUTION PREVIEW</span><div className="r18-community-picker" ref={picker}><span className="r18-field-label">Market</span><button type="button" className="r18-picker-trigger" aria-label="Community token" aria-expanded={pickerOpen} onClick={()=>{setPickerOpen(v=>!v);setQuery("");}}>{token?<>{communityIcon(token)}<b>{token.symbol}</b></>:"No markets available"}<svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><path d="m4 6 4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round"/></svg></button>{pickerOpen&&<div className="r18-picker-menu"><input aria-label="Search community tokens" placeholder="Search tokens" autoFocus value={query} onChange={e=>setQuery(e.target.value)}/><div className="r18-picker-results">{eligible.filter(m=>(m.symbol+" "+m.name).toLowerCase().includes(query.toLowerCase())).map(m=><button type="button" key={m.mint} aria-label={"Select "+m.symbol} onClick={()=>{setMint(m.mint!);setReceipt(null);setPickerOpen(false);}}>{communityIcon(m)}<span>{m.symbol}</span></button>)}</div></div>}</div><label>Amount<div className="r17-community-amount"><input aria-label="Community token amount" inputMode="decimal" placeholder="0.00" value={amount} onChange={e=>{setAmount(e.target.value);setReceipt(null);}}/>{token&&<>{communityIcon(token)}<b>{token.symbol}</b></>}</div></label><div className="r17-community-value"><span>Reference value</span><b>{Number.isFinite(sol)?(sol>0&&sol<.001?"<0.001":new Intl.NumberFormat("en-US",{maximumFractionDigits:3}).format(sol))+" SOL":"—"}</b></div><div className="r24-contribution-action">{receipt&&<div className="r24-contribution-confirm" role="status"><span aria-hidden="true">✓</span>{receipt.amount} {receipt.symbol} added · No tokens transferred</div>}<button className="primary" type="button" disabled={!!receipt||!loaded||!token||!valid} data-confirmed={!!receipt} onClick={contribute}>{receipt?"Contribution added":"Preview contribution "+(token?.symbol??"")}</button></div><div className="r17-community-value"><span>Virtual community pool</span><b>{token?tokenTotal+" "+token.symbol:"—"}</b></div>{error&&<p role="alert">{error}</p>}<small>Simulated contributions only. No token transfer or pool shares; these balances do not back SOL payouts.</small></div><div className="r20-community-pools"><div className="r20-pool-heading"><span className="r17-kicker">YOUR VIRTUAL COMMUNITY POOLS</span><h3>Contributions, by token.</h3></div>{Object.keys(virtualTotals).length===0?<p>No simulated contributions yet.</p>:<div className="r20-pool-grid">{Object.entries(virtualTotals).map(([key,raw])=>{const live=markets.find(t=>t.mint===key);const saved=records[key];const m:PreviewMarket={symbol:saved?.symbol??live?.symbol??key.slice(0,6)+"…",name:saved?.name??live?.name??"Saved token",mint:key,price:"—",change:"—",max:0,color:"",watch:false,imageUrl:saved?.imageUrl??live?.imageUrl};const n=BigInt(raw);const scale=communityScale(n);const count=n/1000000n;const remainder=n%1000000n;const display=count.toLocaleString("en-US")+(remainder?"."+String(remainder).padStart(6,"0").replace(/0+$/,""):"");return <button type="button" key={key} aria-pressed={token?.mint===key} className="r20-pool-tile" onClick={()=>{setMint(key);setReceipt(null);setAmount("");setPickerOpen(false);}}><div className="r20-pool-coin">{saved?.thumbnail?<span className="token r23-saved-logo"><img src={saved.thumbnail} alt="" width={44} height={44}/></span>:<TokenIcon market={m}/>}</div><div><span>{m.symbol}</span><strong key={poolRevision}>{display}</strong><small>Virtual tokens contributed</small></div><div className="r21-pool-meter"><div className="r20-pool-level" aria-hidden="true">{scale.fills.map((fill,i)=><i key={i} style={{"--fill":fill+"%"} as CSSProperties}/>)}</div><small>1 block = {(scale.units/1000000n).toLocaleString("en-US")} {m.symbol}</small></div></button>;})}</div>}<small>Each block represents the labeled token quantity; the scale adjusts for larger balances. Not a funding target or SOL backing.</small></div></section>;
}
