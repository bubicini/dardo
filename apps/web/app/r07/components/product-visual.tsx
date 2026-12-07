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
function WalletVisual({active}:{active:boolean}){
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
  <div className="d11-wallet-footer"><span>Illustrative flow · after authentication</span><div className="d11-frame-dots" aria-hidden="true">{tradeFrames.map((_,i)=><i key={i} data-current={i===frame}/>)}</div><button type="button" className="d11-play" onClick={()=>{if(reduced){setFrame(n=>(n+1)%tradeFrames.length);}else{setPlaying(v=>!v);}}} aria-label={reduced?"Next example step":playing?"Pause trade animation":"Play trade animation"}>{reduced?"Next":playing?"Pause":"Play"}</button></div>
 </div>;
}
export function ProductVisual({kind,active=true}:{kind:Visual;active?:boolean}){
 if(kind==="wallet")return <WalletVisual active={active}/>;
 if(kind==="stack")return <div className="d10-art d10-stack-art" role="img" aria-label="Native architecture: on-chain receipts feed the indexer and display chart; oracle and wallet gateway feed risk and settlement; shared pool backs settlement and keeper submits verified protective transactions.">
 <svg viewBox="0 0 440 318" aria-hidden="true" className="d10-stack-svg"><defs><pattern id="d10-pixel-pattern" width="10" height="10" patternUnits="userSpaceOnUse"><rect x="1" y="1" width="2" height="2" fill="#00ff8d" opacity=".28"/></pattern></defs><rect x="8" y="8" width="424" height="302" rx="14" fill="url(#d10-pixel-pattern)"/>
 <g fill="none" stroke="#52625a" strokeWidth="1.2"><path d="M65 58V101M221 58V101M371 58V101M221 143V174H296V199M371 143V174H296M65 143V199M296 243V267H221V280M371 280V267H296"/></g>
 <g className="d10-pulse-line" fill="none" stroke="#00ff8d" strokeWidth="2" strokeDasharray="4 9"><path d="M65 58V101M221 58V101M371 58V101M221 143V174H296V199M371 143V174H296M65 143V199M221 280V267H296V243M371 280V267H296"/></g>
 <g fill="#101513" stroke="#35483d"><rect x="15" y="17" width="100" height="41" rx="7"/><rect x="171" y="17" width="100" height="41" rx="7"/><rect x="321" y="17" width="100" height="41" rx="7"/><rect x="15" y="101" width="100" height="42" rx="7"/><rect x="171" y="101" width="100" height="42" rx="7"/><rect x="321" y="101" width="100" height="42" rx="7"/><rect x="15" y="199" width="100" height="44" rx="7"/><rect x="171" y="280" width="100" height="32" rx="7"/><rect x="321" y="280" width="100" height="32" rx="7"/></g>
 <rect x="181" y="199" width="230" height="44" rx="8" fill="#00ff8d"/>
 <g fontSize="11" textAnchor="middle" fill="#f5f5f5"><text x="65" y="42">Swap receipts</text><text x="221" y="42">Market source</text><text x="371" y="42">Wallet</text><text x="65" y="126">Native indexer</text><text x="221" y="126">Oracle</text><text x="371" y="126">Gateway</text><text x="65" y="225">Charts</text><text x="221" y="300">Master Pool</text><text x="371" y="300">Keeper</text></g><text x="296" y="217" fontSize="14" fontWeight="600" textAnchor="middle" fill="#060607">Risk & settlement</text><text x="296" y="232" fontSize="10" textAnchor="middle" fill="#183d2b">Solana program</text>
 </svg></div>;
 if(kind==="price")return <div className="d11-scene d11-price" role="img" aria-label="Illustrative price integrity: raw observations, fast and slow TWAP and admissible price band">
  <div className="d11-scene-head"><span>Price integrity</span><small>Illustrative</small></div>
  <svg viewBox="0 0 520 234" aria-hidden="true"><defs><linearGradient id="d11-band" x1="0" x2="0" y1="0" y2="1"><stop stopColor="#00ff8d" stopOpacity=".12"/><stop offset="1" stopColor="#00ff8d" stopOpacity=".02"/></linearGradient></defs>
   <g stroke="#2a302d" strokeWidth=".8"><path d="M10 38H468M10 92H468M10 146H468M10 200H468"/><path d="M110 22V200M220 22V200M330 22V200M440 22V200" strokeDasharray="2 6"/></g>
   <path d="M10 174C95 158 144 152 220 114S376 79 468 45L468 99C376 127 300 152 220 173S95 199 10 215Z" fill="url(#d11-band)"/>
   <path d="M10 189C95 178 144 162 220 144S376 109 468 72" fill="none" stroke="#85958a" strokeWidth="1.5" strokeDasharray="5 5"/>
   <path d="M10 182C69 183 105 146 151 156S215 102 263 121S362 61 405 78S445 52 468 55" fill="none" stroke="#f5f5f5" strokeWidth="1.7"/>
   <path className="d11-signal" d="M10 189L38 174L65 181L90 145L121 157L148 139L177 160L203 111L234 128L265 98L293 118L320 79L349 92L378 64L405 81L435 40L468 48" fill="none" stroke="#00ff8d" strokeWidth="2.6" strokeLinejoin="round"/>
   <path d="M468 22V200" stroke="#84958b" strokeDasharray="3 5"/><circle cx="468" cy="48" r="5" fill="#00ff8d"/><circle cx="468" cy="48" r="10" stroke="#00ff8d" opacity=".28" fill="none"/>
   <g fill="#aeb9b2" fontSize="11"><text x="10" y="230">−300s</text><text x="410" y="230">Now</text><text x="479" y="53" fill="#00ff8d">Mark</text></g></svg>
  <div className="d11-scene-legend"><span><i/>Observation</span><span><i/>30s TWAP</span><span><i/>300s TWAP</span></div>
  <div className="d11-checks"><span>Freshness</span><span>Depth</span><span>Divergence</span></div>
 </div>;
 if(kind==="pool")return <div className="d11-scene d11-capacity" role="img" aria-label="Illustrative shared pool allocation: reserves across three eligible markets, with remaining unreserved capacity">
  <div className="d11-scene-head"><span>Adaptive allocation</span><small>Illustrative</small></div>
  <svg viewBox="0 0 520 250" aria-hidden="true"><g fill="none" stroke="#00ff8d" strokeLinecap="round"><path d="M116 125C218 125 218 48 350 48" strokeWidth="22" opacity=".12"/><path d="M116 125C218 125 218 125 350 125" strokeWidth="36" opacity=".18"/><path d="M116 125C218 125 218 202 350 202" strokeWidth="15" opacity=".1"/><g className="d10-pulse-line" strokeWidth="2" strokeDasharray="3 9"><path d="M116 125C218 125 218 48 350 48"/><path d="M116 125H350"/><path d="M116 125C218 125 218 202 350 202"/></g></g>
  <rect x="12" y="70" width="104" height="110" rx="9" fill="#00ff8d"/><text x="64" y="119" fontSize="15" fontWeight="600" textAnchor="middle" fill="#060607">Master</text><text x="64" y="140" fontSize="15" fontWeight="600" textAnchor="middle" fill="#060607">Pool</text>
  {["Market A","Market B","Market C"].map((name,i)=><g key={name}><rect x="350" y={21+i*77} width="157" height="54" rx="8" fill="#101513" stroke="#34483c"/><text x="365" y={42+i*77} fontSize="12" fill="#f5f5f5">{name}</text><rect x="365" y={53+i*77} width="126" height="5" rx="2.5" fill="#2b3730"/><rect x="365" y={53+i*77} width={[42,76,30][i]} height="5" rx="2.5" fill="#00ff8d"/></g>)}</svg>
  <div className="d11-scene-legend"><span><i/>Position reserves</span><span>Capacity shared across eligible markets</span></div>
 </div>;
 if(kind==="indexer")return <div className="d11-scene d11-indexer" role="img" aria-label="Illustrative receipt ordering and reconstruction of a market chart">
  <div className="d11-scene-head"><span>Native market history</span><small>Illustrative</small></div>
  <div className="d11-event-stream">{["Migration","Swap","Swap","Swap","Swap","Swap"].map((event,i)=><div key={i}><span>{String(i+1).padStart(2,"0")}</span><i data-swap={i>0}/><small>{event}</small></div>)}</div>
  <svg viewBox="0 0 520 184" aria-hidden="true"><g stroke="#2a302d" strokeWidth=".8"><path d="M10 32H510M10 76H510M10 120H510M10 164H510"/></g>{Array.from({length:25},(_,i)=>{const y=118-i*3.6+Math.sin(i*.68)*16,down=i%5===2||i%7===4;const h=10+(i%4)*4;return <g key={i} stroke={down?"#a2a7a3":"#00ff8d"}><path d={`M${18+i*20} ${y-9}v${h+18}`}/><rect x={13+i*20} y={y} width="10" height={h} rx="1" fill={down?"#a2a7a3":"#00ff8d"}/><rect x={13+i*20} y={170-(i%5+2)*2} width="10" height={(i%5+2)*2} opacity=".27" fill={down?"#a2a7a3":"#00ff8d"}/></g>})}</svg>
  <div className="d11-checks"><span>Verified receipts</span><span>Canonical order</span><span>OHLCV</span></div>
 </div>;
 return <div className="d11-scene d11-settlement" role="img" aria-label="Illustrative settlement: eligible target, simulation and journal, exact transaction, reconciliation and reserve release">
  <div className="d11-scene-head"><span>Position lifecycle</span><small>Illustrative</small></div>
  <svg viewBox="0 0 520 210" aria-hidden="true"><path d="M48 88H472" stroke="#34463b" strokeWidth="2"/><path className="d10-pulse-line" d="M48 88H472" stroke="#00ff8d" strokeWidth="2" strokeDasharray="3 12"/>{["Verify","Simulate","Submit","Reconcile"].map((name,i)=><g key={name}><circle cx={48+i*141} cy="88" r="21" fill="#101513" stroke="#00ff8d" strokeWidth="1.2"/><path d={`M${38+i*141} 88l7 7 13-15`} fill="none" stroke="#00ff8d" strokeWidth="2" strokeLinecap="round"/><text x={48+i*141} y="133" fill="#f5f5f5" fontSize="12" textAnchor="middle">{name}</text></g>)}<path d="M472 109V166H260" stroke="#00ff8d" fill="none" strokeDasharray="4 5"/><rect x="130" y="149" width="130" height="34" rx="7" fill="#15271d" stroke="#3d654f"/><text x="195" y="170" textAnchor="middle" fill="#00ff8d" fontSize="12">Reserve released</text></svg>
  <div className="d11-checks"><span>Durable journal</span><span>Program settlement</span><span>Receipt</span></div>
 </div>;
}
