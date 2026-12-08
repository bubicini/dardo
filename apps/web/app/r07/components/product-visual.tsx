import {useEffect,useRef,useState} from "react";
type Visual="wallet"|"stack"|"price"|"pool"|"indexer"|"settle";
export function LeverageVisual(){
 const [leverage,setLeverage]=useState(100);
 return <div className="d11-leverage" aria-label="Illustrative leverage calculator">
  <div className="d11-equation"><div><span>Margin</span><b>1 <small>SOL</small></b></div><i>×</i><div><span>Leverage</span><b>{leverage}<small>×</small></b></div></div>
  <div className="d11-exposure" aria-live="polite"><span>Position size</span><strong>{leverage}<small> SOL</small></strong></div>
  <label className="d11-slider"><input aria-label="Illustrative leverage" type="range" min="1" max="100" value={leverage} onChange={e=>setLeverage(e.currentTarget.valueAsNumber)}/><span>{leverage}×</span></label>
  <small className="d11-caption">Illustrative notional before fees. Subject to market eligibility.</small>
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
 return <div ref={root} className="d10-art d10-wallet-art d11-wallet" data-frame={frame} aria-label="Illustrative trade flow">
  <div className="d10-ticket-art"><div className="d10-art-top"><b>Trade</b><span>Isolated SOL</span></div><div className="d10-side-art"><b>Long</b><span>Short</span></div><div className="d10-ticket-line" data-focus={frame===0||frame===1}><span>Margin</span><b>{f.margin}</b></div><div className="d10-ticket-line" data-focus={frame===1||frame===2}><span>Leverage</span><b>{f.leverage}</b></div><div className="d11-mini-slider"><i style={{width:frame>=2?"48%":"2%"}}/></div><div className="d10-ticket-line"><span>Position</span><b>{f.size}</b></div><div className="d10-ticket-cta" data-review={frame===2} data-complete={frame===4}>{f.action} {frame===4?"✓":"↗"}</div></div>
  <div className="d11-wallet-stage" key={frame}>
   <span className="d11-stage-label">{frame===3?"WALLET":frame===4?"EXECUTION":"TRADE"}</span>
   {frame===3?<div className="d11-wallet-prompt"><svg viewBox="0 0 56 56" aria-hidden="true"><rect x="7" y="13" width="42" height="32" rx="8" fill="none" stroke="currentColor" strokeWidth="2"/><path d="M35 25h14v10H35a5 5 0 0 1 0-10Z" fill="none" stroke="currentColor" strokeWidth="2"/><circle cx="36" cy="30" r="1.5" fill="currentColor"/></svg><span>Approve</span></div>:frame===4?<svg className="d11-confirm" viewBox="0 0 56 56" aria-hidden="true"><circle cx="28" cy="28" r="24" stroke="currentColor" fill="none" strokeWidth="1.5"/><path d="m17 28 8 8 15-17" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"/></svg>:<strong className="d11-stage-value">{frame===0?"1 SOL":frame===1?"10×":"10 SOL"}</strong>}
   <b>{f.title}</b><small>{f.caption}</small>
  </div>
  <div className="d11-wallet-footer"><span>Illustrative flow · after authentication</span><div className="d11-frame-dots" aria-hidden="true">{tradeFrames.map((_,i)=><i key={i} data-current={i===frame}/>)}</div>{(!editorial||reduced)&&<button type="button" className="d11-play" onClick={()=>{if(reduced){setFrame(n=>(n+1)%tradeFrames.length);}else{setPlaying(v=>!v);}}} aria-label={reduced?"Next example step":playing?"Pause trade animation":"Play trade animation"}>{reduced?"Next":playing?"Pause":"Play"}</button>}</div>
 </div>;
}
export function ProductVisual({kind,active=true,editorial=false}:{kind:Visual;active?:boolean;editorial?:boolean}){
 if(kind==="wallet")return <WalletVisual active={active} editorial={editorial}/>;
 if(kind==="stack")return <div className="d10-art d10-stack-art" role="img" aria-label="Native architecture: on-chain receipts feed the indexer and display chart; oracle and wallet gateway feed risk and settlement; shared pool backs settlement and keeper submits verified protective transactions.">
 <svg viewBox="0 0 440 318" aria-hidden="true" className="d10-stack-svg"><defs><pattern id="d10-pixel-pattern" width="10" height="10" patternUnits="userSpaceOnUse"><rect x="1" y="1" width="2" height="2" fill="#00ff8d" opacity=".28"/></pattern></defs><rect x="8" y="8" width="424" height="302" rx="14" fill="url(#d10-pixel-pattern)"/>
 <g fill="none" stroke="#52625a" strokeWidth="1.2"><path d="M65 58V101M221 58V101M371 58V101M221 143V174H296V199M371 143V174H296M65 143V199M296 243V267H221V280M371 280V267H296"/></g>
 <g className="d10-pulse-line" fill="none" stroke="#00ff8d" strokeWidth="2" strokeDasharray="4 9"><path d="M65 58V101M221 58V101M371 58V101M221 143V174H296V199M371 143V174H296M65 143V199M221 280V267H296V243M371 280V267H296"/></g>
 <g fill="#101513" stroke="#35483d"><rect x="15" y="17" width="100" height="41" rx="7"/><rect x="171" y="17" width="100" height="41" rx="7"/><rect x="321" y="17" width="100" height="41" rx="7"/><rect x="15" y="101" width="100" height="42" rx="7"/><rect x="171" y="101" width="100" height="42" rx="7"/><rect x="321" y="101" width="100" height="42" rx="7"/><rect x="15" y="199" width="100" height="44" rx="7"/><rect x="171" y="280" width="100" height="32" rx="7"/><rect x="321" y="280" width="100" height="32" rx="7"/></g>
 <rect x="181" y="199" width="230" height="44" rx="8" fill="#00ff8d"/>
 <g fontSize="11" textAnchor="middle" fill="#f5f5f5"><text x="65" y="42">Swap receipts</text><text x="221" y="42">Market source</text><text x="371" y="42">Wallet</text><text x="65" y="126">Native indexer</text><text x="221" y="126">Oracle</text><text x="371" y="126">Gateway</text><text x="65" y="225">Charts</text><text x="221" y="300">Master Pool</text><text x="371" y="300">Keeper</text></g><text x="296" y="217" fontSize="14" fontWeight="600" textAnchor="middle" fill="#060607">Risk & settlement</text><text x="296" y="232" fontSize="10" textAnchor="middle" fill="#183d2b">Solana program</text>
 </svg></div>;
 if(kind==="price")return <figure className="d11-scene d12-art d12-price" aria-label="Illustrative authenticated observation and fast and slow time weighted averages">
   <figcaption><span>Price / time</span><small>Illustrative</small></figcaption>
   <div className="d12-twap-pair"><div><strong>30<small>s</small></strong><span>Fast TWAP</span></div><div><strong>300<small>s</small></strong><span>Slow TWAP</span></div></div>
   <svg viewBox="0 0 520 174" aria-hidden="true"><g fill="none" stroke="#353937" strokeWidth=".8"><path d="M0 30H520M0 80H520M0 130H520"/><path d="M0 156H520"/></g><path d="M0 145C120 143 180 121 245 105S420 85 490 65" stroke="#838985" strokeDasharray="5 5" strokeWidth="2" fill="none"/><path d="M0 139C77 143 100 109 157 116S229 82 285 90S384 39 427 57S467 42 490 35" stroke="#f5f5f5" fill="none" strokeWidth="2"/><path className="d12-trace" pathLength="100" d="M0 141L29 128L56 138L85 102L112 111L139 98L166 121L193 85L220 92L247 72L274 92L301 57L328 69L355 43L382 56L409 32L436 48L463 21L490 27" stroke="#00ff8d" fill="none" strokeWidth="2.5" strokeLinejoin="round"/><circle cx="490" cy="27" r="5" fill="#00ff8d"/><g fill="#a1a3a5" fontSize="11"><text x="0" y="171">−300s</text><text x="455" y="171">Now</text></g></svg>
   <div className="d12-legend"><span><i/>Observation</span><span><i/>Fast</span><span><i/>Slow</span></div>
 </figure>;
 if(kind==="pool")return <figure className="d11-scene d12-art d12-allocation" aria-label="Illustrative capital split: 70 unreserved units and 30 reserved units across three eligible markets">
   <figcaption><span>Shared capital</span><small>Illustrative · 100 units</small></figcaption>
   <div className="d12-capacity-value"><strong>100<small>%</small></strong><span>Master Pool</span></div>
   <div className="d12-capacity-track" aria-hidden="true"><i/><i/><i/><i/></div>
   <div className="d12-capacity-key"><div><i/><b>70%</b><span>Unreserved</span></div><div><i/><b>12%</b><span>Market A</span></div><div><i/><b>10%</b><span>Market B</span></div><div><i/><b>8%</b><span>Market C</span></div></div>
   <div className="d12-capacity-bottom"><span>Funded reserves</span><strong>30%</strong></div>
 </figure>;
 if(kind==="indexer")return <figure className="d11-scene d12-art d12-index" aria-label="Illustrative conversion of ordered swap events into OHLCV candles">
  <figcaption><span>Receipts → OHLCV</span><small>Illustrative</small></figcaption>
  <div className="d12-receipt-tape" aria-hidden="true">{["Migration","Swap","Swap","Swap","Swap","Swap"].map((name,i)=><div key={i}><span>{String(i+1).padStart(2,"0")}</span><b>{name}</b><i/></div>)}</div>
  <svg viewBox="0 0 520 196" aria-hidden="true"><g stroke="#343a36" strokeWidth=".8" fill="none"><path d="M0 26H520M0 74H520M0 122H520M0 170H520"/></g>{[[140,155,125,164],[152,126,115,160],[126,111,104,140],[111,129,102,139],[129,96,90,137],[96,88,76,110],[88,103,81,118],[103,74,62,115],[74,55,47,87],[55,70,43,79],[70,38,31,83],[38,49,26,63],[49,23,15,60]].map(([o,c,h,l],i)=>{const x=20+i*40,color=c<o?"#00ff8d":"#818783";return <g key={i} stroke={color}><path d={`M${x} ${h}V${l}`}/><rect x={x-8} y={Math.min(o,c)} width="16" height={Math.abs(o-c)} fill={color}/><rect x={x-8} y={190-(i%4+1)*4} width="16" height={(i%4+1)*4} opacity=".4" fill={color}/></g>})}</svg>
  <div className="d12-legend"><span>Verified events</span><span>Canonical order</span><span>Native history</span></div>
 </figure>;
 return <figure className="d11-scene d12-art d12-settlement" aria-label="Illustrative position lifecycle, from eligibility verification to reconciled receipt and released reserve">
  <figcaption><span>Position lifecycle</span><small>Illustrative</small></figcaption>
  <div className="d12-settle-main"><div className="d12-settle-ring"><svg viewBox="0 0 128 128" aria-hidden="true"><circle cx="64" cy="64" r="53" fill="none" stroke="#303a34" strokeWidth="2"/><circle cx="64" cy="64" r="53" fill="none" stroke="#00ff8d" strokeWidth="2" pathLength="100" strokeDasharray="100" className="d12-trace" transform="rotate(-90 64 64)"/><path d="m44 65 14 14 27-30" stroke="#00ff8d" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" fill="none"/></svg></div><div><strong>Reconciled.</strong><span>Reserve released</span></div></div>
  <div className="d12-settle-lines">{["Verify eligibility","Simulate & journal","Submit exact packet","Reconcile receipt"].map((label,i)=><div key={label}><span>{label}</span><i style={{animationDelay:i*180+"ms"}}>✓</i></div>)}</div>
 </figure>;
}


// Product-led illustrations: all numbers and events are explanatory fixtures.
type MovieKind="discovery"|"indexer"|"oracle"|"risk"|"pool"|"keeper"|"gateway"|"netting"|"master"|"counterparties"|"router";
const movieFrames={
 discovery:["Detect migration","Identify SOL pool","Index market","Evaluate eligibility"],
 gateway:["Prepare transaction","Validate exact message","Simulate signed packet","Reconcile receipt"],
 indexer:["Read receipt","Verify transfers","Order events","Update candles"],
 oracle:["Observe","Authenticate","Compare TWAP","Publish"],
 risk:["Read market","Check exposure","Check reserve","Admit"],
 pool:["Available","Allocate","Reserve","Release"],
 keeper:["Verify target","Simulate","Submit","Reconcile"],
 netting:["Gross exposure","Identify opposite exposure","Illustrative gross offset","Residual directional exposure"],
 master:["Shared backing","Check market budgets","Reserve eligible obligations","Release on settlement"],
 counterparties:["Request a quote","Check collateral","Compare funded terms","Eligible route"],
 router:["Assess residual exposure","Compare executable routes","Check slippage and cost","Illustrative hedge route"]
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
  const next=()=>{clearTimeout(timer);if(!document.hidden)timer=setTimeout(()=>setFrame(n=>(n+1)%4),frame===3?2300:1450);};
  next();document.addEventListener("visibilitychange",next);return()=>{clearTimeout(timer);document.removeEventListener("visibilitychange",next);};
 },[active,visible,paused,reduced,frame]);
 const reserve=frame===0||frame===3?0:frame===1?12:30;
 return <div ref={root} className={`r13-movie r13-movie-${kind}`} data-frame={frame} data-playing={active&&visible&&!paused&&!reduced}>
  {kind==="netting"||kind==="master"||kind==="counterparties"||kind==="router"?<LiquidityMovie kind={kind} frame={frame}/>:kind==="discovery"?<div className="r14-discovery-cut">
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
   </div>:kind==="risk"?<div className="r13-risk-cut"><div className="r13-terminal-head"><b>Order review</b><span>Isolated SOL</span></div><div className="r13-risk-value"><small>Illustrative leverage request</small><strong>100<span>×</span></strong></div>{["Price integrity","Market exposure","Funded capacity"].map((label,i)=><div className="r13-check" key={label}><span>{label}</span><b data-done={frame>=i+1}>{frame>=i+1?"✓":"—"}</b></div>)}<div className="r13-review-result" data-done={frame===3}>{frame===3?"Eligible in this example":"Checking eligibility"}</div></div>:kind==="pool"?<div className="r13-pool-cut"><div className="r13-pool-total"><strong>{100-reserve}<small>%</small></strong><span>Unreserved capacity</span></div><div className="r13-capacity-pixels" aria-hidden="true">{Array.from({length:100},(_,i)=><i key={i} data-fill={i<reserve}/>)}</div><div className="r13-pool-legend"><span>Unreserved</span><b>{reserve}% reserved</b></div><div className="r13-pool-flow">{["Allocate","Reserve","Release"].map((label,i)=><span key={label} data-current={frame===i+1}>{label}</span>)}</div></div>:<div className="r13-keeper-cut"><div className="r13-terminal-head"><b>Settlement</b><span>Position lifecycle</span></div><div className="r13-keeper-result"><div className="r13-check-orb" data-done={frame===3}>{frame===3?"✓":"···"}</div><div><strong>{frame===3?"Reconciled":phases[frame]}</strong><span>{frame===3?"Reserve released":"Protective workflow"}</span></div></div>{phases.map((label,i)=><div className="r13-check" key={label}><span>{label}</span><b data-done={frame>=i}>{frame>=i?"✓":"—"}</b></div>)}</div>}
  <div className="r13-movie-footer"><span>Illustrative · {phases[frame]}</span><div className="r13-dots" aria-hidden="true">{phases.map((_,i)=><i key={i} data-current={i===frame}/>)}</div>{(!editorial||reduced)&&<button type="button" onClick={()=>{if(reduced)setFrame(n=>(n+1)%4);else setPaused(v=>!v);}} aria-label={reduced?"Next illustration step":paused?"Play illustration":"Pause illustration"}>{reduced?"Next":paused?"Play":"Pause"}</button>}</div>
 </div>;
}

function LiquidityMovie({kind,frame}:{kind:"netting"|"master"|"counterparties"|"router";frame:number}){
 const green="#00ff8d",red="#f0787a",muted="#93a49a",stroke="#33443b",white="#f5f5f5";
 const node=(x:number,y:number,w:number,h:number,label:string,on:boolean,detail?:string)=><g><rect x={x} y={y} width={w} height={h} rx="10" fill={on?"#153225":"#101713"} stroke={on?green:stroke} strokeWidth="1"/><text x={x+w/2} y={y+h/2+(detail?-3:4)} textAnchor="middle" fontSize="12" fill={on?white:muted}>{label}</text>{detail&&<text x={x+w/2} y={y+h/2+13} textAnchor="middle" fontSize="9" fill={muted}>{detail}</text>}</g>;
 const line=(d:string,on:boolean)=><path d={d} fill="none" stroke={on?green:stroke} strokeWidth={on?2:1.2} strokeDasharray={on?"5 5":undefined} className={on?"r29-route-flow":undefined}/>;
 return <div className="r29-liquidity-cut" data-kind={kind}>
  <div className="r13-terminal-head"><b>{kind==="netting"?"Exposure model":kind==="master"?"Capital allocation":kind==="counterparties"?"Collateralized quotes":"Spot route evaluation"}</b><span>{kind==="master"?"V4 mechanics":"Mainnet concept"}</span></div>
  {kind==="netting"?<div className="r29-netting-movie"><div className="r29-net-numbers"><div><small>LONG</small><strong>$65k</strong></div><div><small>SHORT</small><strong>$35k</strong></div></div><svg viewBox="0 0 400 144" role="img" aria-label="Sixty-five thousand long and thirty-five thousand short; one hundred thousand gross, seventy thousand offset, thirty thousand directional residual"><rect x="16" y="13" width="368" height="22" rx="4" fill="#1c2922"/><rect x="16" y="13" width="239.2" height="22" rx="4" fill={green}/><rect x="255.2" y="13" width="128.8" height="22" rx="4" fill={red}/><path d="M16 49H384" stroke={stroke}/><text x="16" y="68" fontSize="11" fill={muted}>Gross $100,000</text><g opacity={frame>=1?1:.25}><rect x="16" y="83" width="257.6" height="28" rx="4" fill="#233d2e" stroke={green} strokeDasharray="3 3"/><text x="145" y="101" fontSize="11" fill={white} textAnchor="middle">$70k offset</text></g><g opacity={frame>=2?1:.25}><rect x="277" y="83" width="107" height="28" rx="4" fill={green}/><text x="330" y="101" fontSize="11" fill="#06120b" textAnchor="middle">$30k</text></g><text x="384" y="133" textAnchor="end" fill={muted} fontSize="10">Directional residual</text></svg><div className="r29-net-numbers"><div><small>GROSS OFFSET</small><strong>$70k</strong></div><div><small>RESIDUAL</small><strong>$30k</strong></div></div></div>:kind==="master"?<svg viewBox="0 0 400 230" role="img" aria-label="One shared pool reserves capacity across eligible markets"><text x="200" y="17" textAnchor="middle" fontSize="11" fill={muted}>MASTER POOL · ILLUSTRATIVE UNITS</text>{Array.from({length:50},(_,i)=><rect key={i} x={96+i%10*21} y={30+Math.floor(i/10)*16} width="17" height="12" rx="2" fill={frame===1&&i<6||frame===2&&i<15?green:"#26372d"}/>)}{line("M200 119V145H68V162",frame===1||frame===2)}{line("M200 119V162",frame===2)}{line("M200 145H332V162",frame===2)}{node(12,162,112,46,"Market A",frame===1||frame===2,"risk budget")}{node(144,162,112,46,"Market B",frame===2,"risk budget")}{node(276,162,112,46,"Market C",frame===2,"risk budget")}</svg>:kind==="counterparties"?<svg viewBox="0 0 400 230" role="img" aria-label="Illustrative future collateralized counterparties submit quotes to a risk-qualified selection process">{node(137,6,126,40,"Exposure request",true)}{line("M200 46V64H69V83",frame>=0)}{line("M200 64V83",frame>=0)}{line("M200 64H331V83",frame>=0)}{node(8,83,122,54,"Maker A",frame>=1,"collateral")}{node(139,83,122,54,"Maker B",frame>=1,"collateral")}{node(270,83,122,54,"Capital provider",frame>=1,"funded terms")}{line("M69 137V153H200V170",frame>=2)}{line("M200 137V170",frame>=2)}{line("M331 137V153H200",frame>=2)}{node(119,170,162,48,frame===3?"Eligible quote":"Risk & terms",frame>=2,frame===3?"conceptual selection":"validate before execution")}</svg>:<svg viewBox="0 0 400 230" role="img" aria-label="Future spot liquidity router compares PumpSwap and Raydium execution routes, depth, costs and risk before an authorized hedge">{node(126,6,148,42,"Residual exposure",true)}{line("M200 48V67",frame>=1)}{node(116,67,168,42,"Dardo route engine",frame>=1,"depth · slippage · cost")}{line("M200 109V127H102V145",frame>=2)}{line("M200 127H298V145",frame>=2)}{node(32,145,140,46,"PumpSwap",frame===3,"candidate venue")}{node(228,145,140,46,"Raydium",frame===2,"candidate venue")}{line("M102 191V205H200",frame===3)}<text x="200" y="221" textAnchor="middle" fontSize="11" fill={frame===3?green:muted}>{frame===3?"Illustrative route selected":"No execution until qualified"}</text></svg>}
 </div>;
}
