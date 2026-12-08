import {useEffect,useRef,useState} from "react";
type Visual="wallet"|"stack"|"price"|"pool"|"indexer"|"settle";
export function LeverageVisual(){
 const [leverage,setLeverage]=useState(100);
 return <div className="d11-leverage" aria-label="Leverage calculator">
  <div className="d11-equation"><div><span>Margin</span><b>1 <small>SOL</small></b></div><i>×</i><div><span>Leverage</span><b>{leverage}<small>×</small></b></div></div>
  <div className="d11-exposure" aria-live="polite"><span>Position size</span><strong>{leverage}<small> SOL</small></strong></div>
  <label className="d11-slider"><input aria-label="Leverage" type="range" min="1" max="100" value={leverage} onChange={e=>setLeverage(e.currentTarget.valueAsNumber)}/><span>{leverage}×</span></label>
  <small className="d11-caption">Notional before fees. Subject to market eligibility.</small>
 </div>;
}
const tradeFrames=[
 {margin:"—",leverage:"1×",size:"—",title:"Set margin",caption:"Choose your SOL amount.",action:"Review trade"},
 {margin:"1 SOL",leverage:"1×",size:"1 SOL",title:"Set leverage",caption:"Choose your exposure.",action:"Review trade"},
 {margin:"1 SOL",leverage:"10×",size:"10 SOL",title:"Review trade",caption:"Check the order.",action:"Review trade"},
 {margin:"1 SOL",leverage:"10×",size:"10 SOL",title:"Sign transaction",caption:"One wallet signature.",action:"Awaiting signature"},
 {margin:"1 SOL",leverage:"10×",size:"10 SOL",title:"Position open",caption:"Long · 10 SOL",action:"Position open"}
] as const;
function WalletVisual({active,editorial=false}:{active:boolean;editorial?:boolean}){
 const root=useRef<HTMLDivElement>(null);
 const [frame,setFrame]=useState(0),[visible,setVisible]=useState(false),[playing,setPlaying]=useState(true),[reduced,setReduced]=useState(false);
 useEffect(()=>{
  const motion=matchMedia("(prefers-reduced-motion: reduce)");
  function sync(){setReduced(motion.matches);if(motion.matches)setFrame(4);}
  sync();motion.addEventListener("change",sync);
  return()=>motion.removeEventListener("change",sync);
 },[]);
 useEffect(()=>{
  if(!active||!root.current){setVisible(false);return;}
  if(typeof IntersectionObserver==="undefined"){setVisible(true);return;}
  const io=new IntersectionObserver(([entry])=>setVisible(entry.isIntersecting),{threshold:.25});
  io.observe(root.current);return()=>io.disconnect();
 },[active]);
 useEffect(()=>{
  if(!active||!visible||!playing||reduced)return;
  let timer:ReturnType<typeof setTimeout>|undefined;
  const schedule=()=>{clearTimeout(timer);if(!document.hidden)timer=setTimeout(()=>setFrame(f=>(f+1)%tradeFrames.length),frame===4?2600:frame===3?1800:1150);};
  schedule();document.addEventListener("visibilitychange",schedule);
  return()=>{clearTimeout(timer);document.removeEventListener("visibilitychange",schedule);};
 },[active,visible,playing,reduced,frame]);
 const f=tradeFrames[frame];
 return <div ref={root} className="d10-art d10-wallet-art d11-wallet" data-frame={frame} aria-label="Trade flow">
  <div className="d10-ticket-art"><div className="d10-art-top"><b>Trade</b><span>Isolated SOL</span></div><div className="d10-side-art"><b>Long</b><span>Short</span></div><div className="d10-ticket-line" data-focus={frame===0||frame===1}><span>Margin</span><b>{f.margin}</b></div><div className="d10-ticket-line" data-focus={frame===1||frame===2}><span>Leverage</span><b>{f.leverage}</b></div><div className="d11-mini-slider"><i style={{width:frame>=2?"48%":"2%"}}/></div><div className="d10-ticket-line"><span>Position</span><b>{f.size}</b></div><div className="d10-ticket-cta" data-review={frame===2} data-complete={frame===4}>{f.action} {frame===4?"✓":"↗"}</div></div>
  <div className="d11-wallet-stage" key={frame}>
   <span className="d11-stage-label">{frame===3?"WALLET":frame===4?"EXECUTION":"TRADE"}</span>
   {frame===3?<div className="d11-wallet-prompt"><svg viewBox="0 0 56 56" aria-hidden="true"><rect x="7" y="13" width="42" height="32" rx="8" fill="none" stroke="currentColor" strokeWidth="2"/><path d="M35 25h14v10H35a5 5 0 0 1 0-10Z" fill="none" stroke="currentColor" strokeWidth="2"/><circle cx="36" cy="30" r="1.5" fill="currentColor"/></svg><span>Approve</span></div>:frame===4?<svg className="d11-confirm" viewBox="0 0 56 56" aria-hidden="true"><circle cx="28" cy="28" r="24" stroke="currentColor" fill="none" strokeWidth="1.5"/><path d="m17 28 8 8 15-17" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"/></svg>:<strong className="d11-stage-value">{frame===0?"1 SOL":frame===1?"10×":"10 SOL"}</strong>}
   <b>{f.title}</b><small>{f.caption}</small>
  </div>
  <div className="d11-wallet-footer"><span>After authentication</span><div className="d11-frame-dots" aria-hidden="true">{tradeFrames.map((_,i)=><i key={i} data-current={i===frame}/>)}</div>{(!editorial||reduced)&&<button type="button" className="d11-play" onClick={()=>{if(reduced){setFrame(n=>(n+1)%tradeFrames.length);}else{setPlaying(v=>!v);}}} aria-label={reduced?"Next example step":playing?"Pause trade animation":"Play trade animation"}>{reduced?"Next":playing?"Pause":"Play"}</button>}</div>
 </div>;
}
export function ProductVisual({kind,active=true,editorial=false}:{kind:Visual;active?:boolean;editorial?:boolean}){
 if(kind==="wallet")return <WalletVisual active={active} editorial={editorial}/>;
 if(kind==="stack")return <ProtocolMovie kind="architecture" active={active} editorial={editorial}/>;
 if(kind==="price")return <figure className="d11-scene d12-art d12-price" aria-label="Example authenticated observation and fast and slow time weighted averages">
   <figcaption><span>Price / time</span></figcaption>
   <div className="d12-twap-pair"><div><strong>30<small>s</small></strong><span>Fast TWAP</span></div><div><strong>300<small>s</small></strong><span>Slow TWAP</span></div></div>
   <svg viewBox="0 0 520 174" aria-hidden="true"><g fill="none" stroke="#353937" strokeWidth=".8"><path d="M0 30H520M0 80H520M0 130H520"/><path d="M0 156H520"/></g><path d="M0 145C120 143 180 121 245 105S420 85 490 65" stroke="#838985" strokeDasharray="5 5" strokeWidth="2" fill="none"/><path d="M0 139C77 143 100 109 157 116S229 82 285 90S384 39 427 57S467 42 490 35" stroke="#f5f5f5" fill="none" strokeWidth="2"/><path className="d12-trace" pathLength="100" d="M0 141L29 128L56 138L85 102L112 111L139 98L166 121L193 85L220 92L247 72L274 92L301 57L328 69L355 43L382 56L409 32L436 48L463 21L490 27" stroke="#00ff8d" fill="none" strokeWidth="2.5" strokeLinejoin="round"/><circle cx="490" cy="27" r="5" fill="#00ff8d"/><g fill="#a1a3a5" fontSize="11"><text x="0" y="171">−300s</text><text x="455" y="171">Now</text></g></svg>
   <div className="d12-legend"><span><i/>Observation</span><span><i/>Fast</span><span><i/>Slow</span></div>
 </figure>;
 if(kind==="pool")return <figure className="d11-scene d12-art d12-allocation" aria-label="Model capital split: 70 unreserved units and 30 reserved units across three eligible markets">
   <figcaption><span>Shared capital</span><small>100 model units</small></figcaption>
   <div className="d12-capacity-value"><strong>100<small>%</small></strong><span>Master Pool</span></div>
   <div className="d12-capacity-track" aria-hidden="true"><i/><i/><i/><i/></div>
   <div className="d12-capacity-key"><div><i/><b>70%</b><span>Unreserved</span></div><div><i/><b>12%</b><span>Market A</span></div><div><i/><b>10%</b><span>Market B</span></div><div><i/><b>8%</b><span>Market C</span></div></div>
   <div className="d12-capacity-bottom"><span>Funded reserves</span><strong>30%</strong></div>
 </figure>;
 if(kind==="indexer")return <figure className="d11-scene d12-art d12-index" aria-label="Conversion of ordered swap events into OHLCV candles">
  <figcaption><span>Receipts → OHLCV</span></figcaption>
  <div className="d12-receipt-tape" aria-hidden="true">{["Migration","Swap","Swap","Swap","Swap","Swap"].map((name,i)=><div key={i}><span>{String(i+1).padStart(2,"0")}</span><b>{name}</b><i/></div>)}</div>
  <svg viewBox="0 0 520 196" aria-hidden="true"><g stroke="#343a36" strokeWidth=".8" fill="none"><path d="M0 26H520M0 74H520M0 122H520M0 170H520"/></g>{[[140,155,125,164],[152,126,115,160],[126,111,104,140],[111,129,102,139],[129,96,90,137],[96,88,76,110],[88,103,81,118],[103,74,62,115],[74,55,47,87],[55,70,43,79],[70,38,31,83],[38,49,26,63],[49,23,15,60]].map(([o,c,h,l],i)=>{const x=20+i*40,color=c<o?"#00ff8d":"#818783";return <g key={i} stroke={color}><path d={`M${x} ${h}V${l}`}/><rect x={x-8} y={Math.min(o,c)} width="16" height={Math.abs(o-c)} fill={color}/><rect x={x-8} y={190-(i%4+1)*4} width="16" height={(i%4+1)*4} opacity=".4" fill={color}/></g>})}</svg>
  <div className="d12-legend"><span>Verified events</span><span>Canonical order</span><span>Native history</span></div>
 </figure>;
 return <figure className="d11-scene d12-art d12-settlement" aria-label="Position lifecycle, from eligibility verification to reconciled receipt and released reserve">
  <figcaption><span>Position lifecycle</span></figcaption>
  <div className="d12-settle-main"><div className="d12-settle-ring"><svg viewBox="0 0 128 128" aria-hidden="true"><circle cx="64" cy="64" r="53" fill="none" stroke="#303a34" strokeWidth="2"/><circle cx="64" cy="64" r="53" fill="none" stroke="#00ff8d" strokeWidth="2" pathLength="100" strokeDasharray="100" className="d12-trace" transform="rotate(-90 64 64)"/><path d="m44 65 14 14 27-30" stroke="#00ff8d" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" fill="none"/></svg></div><div><strong>Reconciled.</strong><span>Reserve released</span></div></div>
  <div className="d12-settle-lines">{["Verify eligibility","Simulate & journal","Submit exact packet","Reconcile receipt"].map((label,i)=><div key={label}><span>{label}</span><i style={{animationDelay:i*180+"ms"}}>✓</i></div>)}</div>
 </figure>;
}


// Product-led illustrations: all numbers and events are explanatory fixtures.
type MovieKind="architecture"|"discovery"|"indexer"|"oracle"|"risk"|"pool"|"keeper"|"gateway"|"netting"|"master"|"counterparties"|"router";
const movieFrames={
 architecture:["Read the market","Build the reference","Qualify exposure","Execute and reconcile"],
 discovery:["Detect migration","Identify SOL pool","Index market","Evaluate eligibility"],
 gateway:["Prepare transaction","Validate exact message","Simulate signed packet","Reconcile receipt"],
 indexer:["Read receipt","Verify transfers","Order events","Update candles"],
 oracle:["Observe","Authenticate","Compare TWAP","Publish"],
 risk:["Read market","Check exposure","Check reserve","Admit"],
 pool:["Available","Allocate","Reserve","Release"],
 keeper:["Verify target","Simulate","Submit","Reconcile"],
 netting:["Gross exposure","Identify opposite exposure","Gross offset","Residual directional exposure"],
 master:["Shared backing","Check market budgets","Reserve eligible obligations","Release on settlement"],
 counterparties:["Request a quote","Check collateral","Compare funded terms","Eligible route"],
 router:["Assess residual exposure","Compare executable routes","Check slippage and cost","Hedge route"]
} as const;
export function ProtocolMovie({kind,active,editorial=false}:{kind:MovieKind;active:boolean;editorial?:boolean}){
 const root=useRef<HTMLDivElement>(null);
 const [frame,setFrame]=useState(0),[visible,setVisible]=useState(false),[paused,setPaused]=useState(false),[reduced,setReduced]=useState(false);
 const phases=movieFrames[kind];
 useEffect(()=>{
  const motion=matchMedia("(prefers-reduced-motion: reduce)");
  const sync=()=>{setReduced(motion.matches);if(motion.matches)setFrame(3);};
  sync();motion.addEventListener("change",sync);return()=>motion.removeEventListener("change",sync);
 },[]);
 useEffect(()=>{
  if(!active||!root.current){setVisible(false);return;}
  if(typeof IntersectionObserver==="undefined"){setVisible(true);return;}
  const io=new IntersectionObserver(([entry])=>setVisible(entry.isIntersecting),{threshold:.25});io.observe(root.current);return()=>io.disconnect();
 },[active]);
 useEffect(()=>{
  if(!active||!visible||paused||reduced)return;
  let timer:ReturnType<typeof setTimeout>;
  const next=()=>{clearTimeout(timer);if(!document.hidden)timer=setTimeout(()=>setFrame(n=>(n+1)%4),frame===3?2600:1850);};
  next();document.addEventListener("visibilitychange",next);return()=>{clearTimeout(timer);document.removeEventListener("visibilitychange",next);};
 },[active,visible,paused,reduced,frame]);
 const reserve=frame===0||frame===3?0:frame===1?12:30;
 return <div ref={root} className={`r13-movie r13-movie-${kind}`} data-frame={frame} data-playing={active&&visible&&!paused&&!reduced}>
  {kind==="architecture"||kind==="netting"||kind==="master"||kind==="counterparties"||kind==="router"?<LiquidityMovie kind={kind} frame={frame}/>:kind==="discovery"?<div className="r14-discovery-cut">
  <div className="r13-terminal-head"><b>Trending markets</b><span>Solana / SOL</span></div>
  <div className="r14-discovery-route"><span data-active={frame>=0}>Graduation</span><i>→</i><span data-active={frame>=1}>SOL pool</span><i>→</i><span data-active={frame>=2}>Market</span></div>
  <div className="r14-discovery-table"><div><span>Market</span><span>Data</span><span>Execution</span></div>{["Market A","Market B"].map((name,i)=><div key={name} data-visible={frame>=i+1}><b><i>{name[0]}</i>{name} / SOL</b><span>{frame>=2?"Indexed":"Checking"}</span><span>{frame===3?"Risk check":"Observe"}</span></div>)}</div>
  <div className="r14-discovery-result"><i/>{frame===3?"Trading subject to eligibility":phases[frame]}</div>
 </div>:kind==="gateway"?<div className="r14-gateway-cut"><div className="r13-terminal-head"><b>Transaction review</b><span>Wallet-first</span></div><div className="r14-gateway-paper"><span>Instruction envelope</span><strong>{frame===3?"Reconciled":"Exact message"}</strong><div className="r14-packet-lines" aria-hidden="true">{[84,60,92,43,72].map((n,i)=><i key={i} style={{width:n+"%"}}/>)}</div></div>{["Fee & instruction bounds","Signed simulation","Receipt reconciliation"].map((label,i)=><div className="r13-check" key={label}><span>{label}</span><b data-done={frame>=i+1}>{frame>=i+1?"✓":"—"}</b></div>)}</div>:kind==="indexer"?<div className="r13-terminal-cut">
    <div className="r13-terminal-head"><b>Market / SOL</b><span>Native history</span></div>
    <div className="r13-receipt-strip"><i/><span>{["Pool migration","Swap receipt","Ordered event","Candle committed"][frame]}</span><b>{frame===3?"✓":"···"}</b></div>
    <svg viewBox="0 0 320 156" aria-hidden="true"><g stroke="#282c2a" fill="none"><path d="M0 25H320M0 64H320M0 103H320M64 0V135M128 0V135M192 0V135M256 0V135"/></g>{[[98,83,73,111],[83,94,72,104],[94,72,66,106],[72,61,53,80],[61,81,52,91],[81,54,43,90],[54,62,45,73],[62,39,31,71],[39,51,28,60],[51,29,20,58],[29,38,15,49],[38,18,10,46]].map(([o,c,h,l],i)=>{const x=13+i*26,color=c<o?"#00ff8d":"#f0787a";return <g key={i} stroke={color} opacity={i<9+frame?1:.13}><path d={`M${x} ${h}V${l}`}/><rect x={x-5} y={Math.min(o,c)} width="10" height={Math.abs(o-c)} fill={color}/><rect x={x-5} y={150-(i%4+1)*3} width="10" height={(i%4+1)*3} fill={color} opacity=".45"/></g>})}</svg>
    <div className="r13-terminal-foot"><span>Canonical order</span><span>OHLCV</span></div>
   </div>:kind==="oracle"?<div className="r13-oracle-cut">
    <div className="r13-signal-head"><div><span>Fast average</span><strong>30<small>s</small></strong></div><div><span>Slow average</span><strong>300<small>s</small></strong></div></div>
    <svg viewBox="0 0 320 130" aria-hidden="true"><path d="M0 30H320M0 65H320M0 100H320" stroke="#303832" fill="none"/><path d="M0 108Q85 102 155 74T320 39" stroke="#8b9790" strokeDasharray="4 5" strokeWidth="1.8" fill="none" opacity={frame>=2?1:.24}/><path d="M0 98Q70 88 123 81T207 51T320 22" stroke="#f5f5f5" strokeWidth="1.8" fill="none" opacity={frame>=2?1:.24}/><path key={frame} className="r13-signal-trace" pathLength="100" d="M0 99L26 82L52 91L78 67L104 79L130 59L156 73L182 38L208 52L234 32L260 44L286 16L320 23" fill="none" stroke="#00ff8d" strokeWidth="2.5"/></svg>
    <div className="r13-status-pill"><i/>{frame===3?"Authenticated feed":phases[frame]}</div>
   </div>:kind==="risk"?<div className="r13-risk-cut"><div className="r13-terminal-head"><b>Order review</b><span>Isolated SOL</span></div><div className="r13-risk-value"><small>Leverage request</small><strong>100<span>×</span></strong></div>{["Price integrity","Market exposure","Funded capacity"].map((label,i)=><div className="r13-check" key={label}><span>{label}</span><b data-done={frame>=i+1}>{frame>=i+1?"✓":"—"}</b></div>)}<div className="r13-review-result" data-done={frame===3}>{frame===3?"Eligible in this example":"Checking eligibility"}</div></div>:kind==="pool"?<div className="r13-pool-cut"><div className="r13-pool-total"><strong>{100-reserve}<small>%</small></strong><span>Unreserved capacity</span></div><div className="r13-capacity-pixels" aria-hidden="true">{Array.from({length:100},(_,i)=><i key={i} data-fill={i<reserve}/>)}</div><div className="r13-pool-legend"><span>Unreserved</span><b>{reserve}% reserved</b></div><div className="r13-pool-flow">{["Allocate","Reserve","Release"].map((label,i)=><span key={label} data-current={frame===i+1}>{label}</span>)}</div></div>:<div className="r13-keeper-cut"><div className="r13-terminal-head"><b>Settlement</b><span>Position lifecycle</span></div><div className="r13-keeper-result"><div className="r13-check-orb" data-done={frame===3}>{frame===3?"✓":"···"}</div><div><strong>{frame===3?"Reconciled":phases[frame]}</strong><span>{frame===3?"Reserve released":"Protective workflow"}</span></div></div>{phases.map((label,i)=><div className="r13-check" key={label}><span>{label}</span><b data-done={frame>=i}>{frame>=i?"✓":"—"}</b></div>)}</div>}
  <div className="r13-movie-footer"><span>{phases[frame]}</span><div className="r13-dots" aria-hidden="true">{phases.map((_,i)=><i key={i} data-current={i===frame}/>)}</div>{(!editorial||reduced)&&<button type="button" onClick={()=>{if(reduced)setFrame(n=>(n+1)%4);else setPaused(v=>!v);}} aria-label={reduced?"Next illustration step":paused?"Play illustration":"Pause illustration"}>{reduced?"Next":paused?"Play":"Pause"}</button>}</div>
 </div>;
}

function LiquidityMovie({kind,frame}:{kind:"architecture"|"netting"|"master"|"counterparties"|"router";frame:number}){
 const green="#78f5a0",red="#f0787a",muted="#a2b2a7",white="#f5f5f5";
 const node=(x:number,y:number,w:number,h:number,label:string,on:boolean,detail?:string)=><g className="r30-node" opacity={on?1:.65}><rect x={x} y={y} width={w} height={h} rx="12" fill={on?"#183526":"#131b16"} stroke={on?"#5ec78b":"#33443b"}/><text x={x+w/2} y={y+h/2+(detail?-3:4)} textAnchor="middle" fontSize="12" fill={white}>{label}</text>{detail&&<text x={x+w/2} y={y+h/2+13} textAnchor="middle" fontSize="9.5" fill={muted}>{detail}</text>}</g>;
 const line=(d:string,on:boolean)=><g><path d={d} fill="none" stroke="#304138" strokeWidth="1.5"/><path d={d} pathLength="100" fill="none" stroke={green} strokeWidth="2" strokeLinecap="round" className="r30-flow" opacity={on?1:0}/></g>;
 const phase=frame;
 return <div className="r29-liquidity-cut r30-motion" data-kind={kind}>
 <div className="r13-terminal-head"><b>{kind==="architecture"?"Dardo infrastructure":kind==="netting"?"Match opposite exposure":kind==="master"?"Shared capital":kind==="counterparties"?"Collateralized quotes":"Spot route evaluation"}</b><span>{kind==="architecture"||kind==="master"?"Protocol foundation":"Mainnet concept"}</span></div>
 {kind==="architecture"?<svg viewBox="0 0 400 266" role="img" aria-label="Native indexer processes swaps for market data; oracle and wallet gateway feed risk and settlement, with pool backing and keeper protection.">
 {node(10,8,122,46,"Swap receipts",true)}{node(139,8,122,46,"Market source",true)}{node(268,8,122,46,"Wallet",true)}
 {line("M71 54V82",phase>=1)}{line("M200 54V82",phase>=1)}{line("M329 54V82",phase>=1)}
 {node(10,82,122,48,"Native indexer",phase>=1,"Market data")}{node(139,82,122,48,"Oracle",phase>=1,"Verified reference")}{node(268,82,122,48,"Gateway",phase>=1,"Signed instruction")}
 {line("M71 130V164",phase>=2)}{line("M200 130V148H264V164",phase>=2)}{line("M329 130V148H264",phase>=2)}
 {node(10,164,122,47,"Charts",phase>=2)}{node(139,164,251,47,"Risk & settlement",phase>=2,"Solana program")}
 {line("M200 236V211",phase>=3)}{line("M329 236V211",phase>=3)}
 {node(139,236,122,26,"Master Pool",phase>=3)}{node(268,236,122,26,"Keeper",phase>=3)}
 </svg>:kind==="netting"?<svg viewBox="0 0 400 245" role="img" aria-label="65,000 long and 35,000 short; matching 35,000 from each side leaves 30,000 long, not a collateral requirement">
 <text x="15" y="18" fontSize="11" fill={muted}>LONG</text><text x="385" y="18" textAnchor="end" fontSize="15" fill={green}>$65,000</text>
 <rect x="15" y="29" width="370" height="22" rx="5" fill={green}/>
 <text x="15" y="76" fontSize="11" fill={muted}>SHORT</text><text x="385" y="76" textAnchor="end" fontSize="15" fill={red}>$35,000</text>
 <rect x="15" y="87" width="370" height="22" rx="5" fill="#202a24"/><rect x="15" y="87" width="199.23" height="22" rx="5" fill={red}/>
 <g className="r31-fade" opacity={phase>=1?1:0}><rect x="15" y="29" width="199.23" height="22" rx="5" fill="#37694b" stroke="#b9e3c8" strokeDasharray="3 4"/><rect x="15" y="87" width="199.23" height="22" rx="5" fill="#8c5758" stroke="#eac6c6" strokeDasharray="3 4"/><path d="M114 51V87" stroke="#7d9f89" strokeDasharray="3 4"/><rect x="126" y="56" width="126" height="22" rx="5" fill="#111913"/><text x="189" y="70" fill={white} fontSize="10" textAnchor="middle">$35k + $35k matched</text></g>
 <path d="M15 128H385" stroke="#34473c"/><text x="15" y="149" fill={muted} fontSize="11">Gross offset</text><text x="385" y="149" fill={white} textAnchor="end" fontSize="15">$70,000</text>
 <text x="15" y="174" fill={muted} fontSize="11">Residual LONG</text><text x="385" y="174" fill={green} textAnchor="end" fontSize="17" fontWeight="600">$30,000</text>
 <rect x="15" y="185" width="370" height="24" rx="5" fill="#24352b"/><rect className="r30-residual" x="15" y="185" width={phase>=2?170.77:0} height="24" rx="5" fill={green}/>
 <text x="15" y="231" fill={muted} fontSize="10">Directional exposure, not required collateral</text>
 </svg>:kind==="master"?<svg viewBox="0 0 400 252" role="img" aria-label="Shared SOL capital reserves capacity for eligible markets and releases it upon settlement">
 <ellipse cx="200" cy="118" rx="165" ry="87" fill="none" stroke="#263e30" strokeDasharray="2 5"/><ellipse cx="200" cy="118" rx="105" ry="60" fill="none" stroke="#2a4233"/>
 {Array.from({length:32},(_,i)=><circle key={i} cx={35+i%16*22} cy={12+Math.floor(i/16)*224} r="1" fill="#3e644d"/>)}
 {[[60,57],[340,57],[200,204]].map(([x,y],i)=><g key={i}>{line(`M200 118 Q${x} 118 ${x} ${y}`,phase===1?i===0:phase===2)}</g>)}
 <g className="r31-fade" opacity={phase===3?.8:1}><circle cx="200" cy="118" r="61" fill="#0d2015" stroke="#4f775d"/><circle cx="200" cy="118" r="50" fill="#193a27" stroke="#78f5a0" strokeDasharray={phase===1?"90 224":phase===2?"160 154":"30 284"} strokeWidth="7" className="r31-ring" transform="rotate(-90 200 118)"/><text x="200" y="113" textAnchor="middle" fill={white} fontWeight="600" fontSize="17">MASTER</text><text x="200" y="132" textAnchor="middle" fill={green} fontSize="14">POOL</text></g>
 {[[60,57,"A"],[340,57,"B"],[200,204,"C"]].map(([x,y,label],i)=>{const X=Number(x),Y=Number(y),selected=phase===1?i===0:phase===2;return <g key={String(label)}><circle cx={X} cy={Y} r="26" fill="#101a14" stroke={selected?green:"#385143"} className="r31-fade"/><g fill={selected?green:"#788a7e"}>{Array.from({length:9},(_,j)=><rect key={j} x={X-10+j%3*7} y={Y-10+Math.floor(j/3)*7} width="5" height="5" rx="1"/>)}</g><text x={X} y={Y+38} textAnchor="middle" fontSize="10" fill={muted}>Market {label}</text></g>})}
 <text x="12" y="244" fill={muted} fontSize="10">{phase===3?"Capacity released":phase===2?"Funded reserves":phase===1?"Allocate capacity":"Shared SOL backing"}</text>
 </svg>:kind==="counterparties"?<svg viewBox="0 0 400 245" role="img" aria-label="Future quote selection compares collateral and terms of independent counterparties">
 <text x="18" y="20" fill={muted} fontSize="11">EXPOSURE REQUEST</text><path d="M18 33H382" stroke="#33443b"/>
 {["Maker A","Maker B","Capital provider"].map((label,i)=>{const y=44+i*48,chosen=i===1&&phase>=3,visible=phase>=1;return <g key={label} className="r31-fade" opacity={phase===0?.6:1}><rect x="18" y={y} width="364" height="39" rx="9" fill={chosen?"#1c3928":"#121c16"} stroke={chosen?green:"#33443b"}/><circle cx="36" cy={y+19.5} r="8" fill={chosen?green:"#31483a"}/><text x="52" y={y+23} fontSize="12" fill={white}>{label}</text><g opacity={visible?1:.2} className="r31-fade">{Array.from({length:5},(_,j)=><rect key={j} x={191+j*12} y={y+13} width="9" height="13" rx="2" fill={j<([3,5,4][i])?(chosen?green:"#739781"):"#26382e"}/>)}<text x="272" y={y+23} fill={chosen?green:muted} fontSize="10">{phase>=2?(chosen?"Selected":"Compared"):"Collateral"}</text></g>{chosen&&<path d={`M352 ${y+19}l5 5 10 -11`} stroke={green} strokeWidth="2" fill="none"/>}</g>})}
 <g className="r31-fade" opacity={phase>=2?1:.35}><path d="M200 185V198" stroke="#6b9c7b"/><rect x="76" y="199" width="248" height="36" rx="18" fill={phase===3?"#254b34":"#14251b"} stroke={phase===3?green:"#375243"}/><text x="200" y="214" fill={white} fontSize="12" textAnchor="middle">{phase===3?"Eligible quote":"Risk & funded terms"}</text><text x="200" y="227" fill={muted} fontSize="9" textAnchor="middle">Collateral and settlement checks</text></g>
 </svg>:<svg viewBox="0 0 400 245" role="img" aria-label="Future routing compares spot venues and selects a qualified route for residual exposure">
 <ellipse cx="200" cy="115" rx="168" ry="82" fill="none" stroke="#263c30" strokeDasharray="2 6"/>
 <ellipse cx="200" cy="115" rx="116" ry="56" fill="none" stroke="#263c30"/>
 {Array.from({length:24},(_,i)=><circle key={i} cx={200+166*Math.cos(i*Math.PI/12)} cy={115+82*Math.sin(i*Math.PI/12)} r={i%4===0?2:1} fill="#42674f"/>)}
 {line("M200 38 C200 62 145 70 200 113",phase>=1)}{line("M200 113 C125 113 140 166 64 175",phase>=2)}{line("M200 113 C275 113 260 166 336 175",phase===2)}
 <g><circle cx="200" cy="31" r="17" fill="#203c2b" stroke="#78f5a0"/><path d="M193 31h14m-5-5 5 5-5 5" stroke={green} strokeWidth="1.5" fill="none"/><text x="200" y="10" fontSize="10" textAnchor="middle" fill={muted}>RESIDUAL EXPOSURE</text></g>
 <circle cx="200" cy="113" r="44" fill="#152d1f" stroke={phase>=1?green:"#3c5846"}/><circle cx="200" cy="113" r="34" fill="none" stroke="#52785f" strokeDasharray="3 6"/><path d="M187 119L212 105 207 118 193 124Z" fill={green}/><text x="200" y="96" fill={white} textAnchor="middle" fontSize="11">DARDO</text><text x="200" y="137" fill={muted} textAnchor="middle" fontSize="9">ROUTER</text>
 {[[64,"PumpSwap"],[336,"Raydium"]].map(([x,label],i)=>{const X=Number(x),selected=phase===3&&i===0;return <g key={String(label)}><circle cx={X} cy="175" r="29" fill={selected?"#254b34":"#121c16"} stroke={selected?green:"#476353"} className="r31-fade"/><path d={`M${X-11} 174h22m-5-5 5 5-5 5M${X+11} 182h-22m5-5-5 5 5 5`} stroke={selected?green:muted} fill="none" strokeWidth="1.5"/><text x={X} y="216" textAnchor="middle" fill={selected?green:white} fontSize="11">{label}</text></g>})}
 <text x="200" y="240" textAnchor="middle" fontSize="10" fill={muted}>{phase===3?"Qualified hedge route":phase===2?"Compare depth · slippage · cost":"Evaluate executable liquidity"}</text>
 </svg>}
 </div>;
}
