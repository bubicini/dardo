"use client";

import { useMemo, useRef, useState } from "react";
import { Header, Footer } from "../components/layout/chrome";
import { PreviewDialog, type DialogContent } from "../components/layout/preview-dialog";
import { Landing } from "../components/landing/landing";
import { Markets } from "../components/markets/markets";
import { Trade } from "../components/trade/trade";
import { Chart } from "../components/trade/chart";
import { DotMatrix } from "../components/brand/dot-matrix";
import { useNavigation } from "../use-navigation";
import { previewCandles, previewDepth, type Candle, type PreviewMarket } from "../preview/fixtures";
import { type Side, type PreviewQuote } from "../preview/quote";
import { ReferenceCatalog, ReferenceChart } from "./reference-market";
import type { ReferenceMarket } from "./reference-data";
import { initialLedger, prepare, open, close, move, value, reserved, gross, price, money, parseMargin, maxMargin, type Ledger, type Prepared } from "./engine";
import "../r07.css";
import "./alpha.css";

// Historical source-review reference seeds, NOT current executable marks.
// The candles, price steps, balances and fills in this browser are illustrative.
const references = [
  {symbol:"CLAUDIA",name:"CLAUDIA",mint:"2j5SaS7xy776qCBpyPQbZjyQSAtKiFgrwjfErthnW2ZM",mark:185087159047210n,watch:true},
  {symbol:"STONK",name:"STONK",mint:"6GmAFSYs4gk3FDao5FzzySQpPZaWsa4rUJHacpMpUNgx",mark:732693110132349n,watch:true},
  {symbol:"mihao",name:"mihao",mint:"4CxjZyMNoF1p6eXHXHv1TWpS2X47CuUmLwtGe18spump",mark:47760443030516n,watch:false},
  {symbol:"NIO",name:"NIO",mint:"7SL2VnfYsChvog5oQY9Nmtqu1wceaMiQzWoqoLQpump",mark:22397389882551n,watch:false},
  {symbol:"TROLL",name:"TROLL",mint:"5UUH9RTDiSpq6HKS6bp4NdU9PNJpXRXuiw6ShBTBhgH2",mark:335766736423829n,watch:false},
] as const;
const initialMarks=Object.fromEntries(references.map(r=>[r.symbol,r.mark]));
type ScenarioMarket=PreviewMarket&{scenarioKey:string};
const marketsAt=(marks:Record<string,bigint>,external:Record<string,ReferenceMarket>={}):ScenarioMarket[]=>[...references.map(r=>({scenarioKey:r.symbol,symbol:r.symbol,name:r.name,mint:r.mint,price:price(marks[r.symbol]),change:"—",max:100,color:"",watch:r.watch})),...Object.entries(external).filter(([key])=>!references.some(r=>r.symbol===key)).map(([key,r])=>({scenarioKey:key,symbol:r.symbol,name:r.name,mint:r.mint,price:price(marks[key]),change:"—",max:100,color:"",watch:false}))];
const initialCharts=()=>Object.fromEntries(marketsAt(initialMarks).map(m=>[m.symbol,previewCandles(m)])) as Record<string,Candle[]>;
const fresh=()=>initialLedger(initialMarks);
const message=(e:unknown)=>e instanceof Error?e.message:"Demo action unavailable";
const signed=(n:bigint)=>(n>0n?"+":"")+money(n);
const explorer="https://explorer.solana.com/address/GvLxkeuVj4ytT7YQEmRuAJqERcFqKmVWjiGKTk7oXEJM?cluster=devnet";

export function AlphaShell(){
  const {view,navigate}=useNavigation();
  const [ledger,setLedger]=useState(fresh),current=useRef(ledger);
  const [charts,setCharts]=useState(initialCharts);
  const [external,setExternal]=useState<Record<string,ReferenceMarket>>({});
  const [chartMode,setChartMode]=useState<"scenario"|"history">("scenario");
  const [symbol,setSymbol]=useState<string>("CLAUDIA"),[side,setSide]=useState<Side>("long");
  const [margin,setMargin]=useState("0.05"),[leverage,setLeverage]=useState(100);
  const [dialog,setDialog]=useState<DialogContent|null>(null);
  const [notice,setNotice]=useState("Your demo account is ready.");
  const markets=useMemo(()=>marketsAt(ledger.marks,external),[ledger.marks,external]),market=markets.find(m=>m.scenarioKey===symbol)!;
  const reference=external[symbol];
  const displayMarket=(key:string)=>markets.find(m=>m.scenarioKey===key)?.symbol??key;
  let prepared:Prepared|null=null,problem="";
  try{prepared=prepare(ledger,symbol,side,parseMargin(margin),leverage);}catch(e){problem=message(e);}
  const q=prepared;
  const quote:PreviewQuote=q?{disabled:false,action:`Review ${side}`,notional:money(q.notional),liquidation:price(q.liquidation),capPrice:q.capPrice>0n?price(q.capPrice):"Not reachable",loss:money(q.margin+q.openFee),profit:money(q.reserve),fee:money(q.openFee).replace(" SOL","")+" / "+money(q.closeFee),totalFee:money(q.openFee+q.closeFee)}:{disabled:true,action:problem||"Enter valid margin",notional:"—",liquidation:"—",capPrice:"—",loss:"—",profit:"—",fee:"—",totalFee:"—"};
  function commit(s:Ledger){current.current=s;setLedger(s);}
  function apply(run:(s:Ledger)=>Ledger,success:string){
    try{commit(run(current.current));setNotice(success);setDialog(null);}
    catch(e){setNotice(message(e));setDialog({title:"Review required",description:message(e)});}
  }
  function selectMarket(id:string){const m=markets.find(m=>m.mint===id||m.symbol===id);if(m){setSymbol(m.scenarioKey);setChartMode("scenario");setDialog(null);}}
  function simulateReference(r:ReferenceMarket){
    try{
      const before=current.current,existing=markets.find(m=>m.mint===r.mint),key=existing?.scenarioKey??"mint:"+r.mint,mark=BigInt(r.mark);
      if(mark<=0n||mark>100_000_000_000_000_000_000_000n)throw Error("Invalid reference price");
      if(before.positions.some(p=>p.market===key)){
        setSymbol(key);setExternal(prev=>({...prev,[key]:r}));setChartMode("history");setNotice("Existing simulated mark preserved; close positions before re-anchoring.");navigate("trade");return;
      }
      if(!Object.hasOwn(before.marks,key)&&Object.keys(before.marks).length>=65)throw Error("Demo market limit reached; reset the demo to add more.");
      const next={...before,marks:{...before.marks,[key]:mark},revision:before.revision+1};
      setExternal(prev=>({...prev,[key]:r}));commit(next);
      const seeded={symbol:r.symbol,name:r.name,mint:r.mint,price:price(mark),change:"—",max:100,color:"",watch:false};
      setCharts(prev=>({...prev,[key]:previewCandles(seeded)}));setSymbol(key);setChartMode("history");setDialog(null);setNotice("Scenario anchored to the selected reference. Market history does not change the simulated mark.");navigate("trade");
    }catch(e){setDialog({title:"Reference unavailable",description:message(e)});}
  }
  function review(){
    if(!q)return;
    setDialog({title:`${q.side.toUpperCase()} ${q.leverage}× · ${market.symbol}`,description:"Simulated position using Dardo SDK arithmetic. No wallet signature or blockchain transaction.",rows:[["Position size",money(q.notional)],["Margin",money(q.margin)],["Opening fee",money(q.openFee)],["Reserved gross profit",money(q.reserve)],["Entry · SOL",price(q.entry)],["Estimated liquidation",price(q.liquidation)]],confirmLabel:"Open demo position",onConfirm:()=>apply(s=>open(s,q),"Demo position opened.")});
  }
  function closeReview(id:string){
    const s=current.current,p=s.positions.find(p=>p.id===id);if(!p)return;
    const v=value(s,p),revision=s.revision;
    setDialog({title:`Close ${displayMarket(p.market)} · ${p.side.toUpperCase()} ${p.leverage}×`,description:"Simulated settlement at the current scenario price. No on-chain transaction.",rows:[["Position size",money(p.notional)],["Closing fee",money(v.closeFee)],["Net PnL",signed(v.payout-p.margin-p.openFee)],["Demo payout",money(v.payout)]],confirmLabel:"Close demo position",onConfirm:()=>apply(state=>{if(state.revision!==revision)throw Error("Price or account changed; review again");return close(state,id);},"Demo position closed.")});
  }
  function step(bps:number){
    const before=current.current;
    try{
      const after=move(before,symbol,bps),a=Number(before.marks[symbol])/1e18,b=Number(after.marks[symbol])/1e18;
      commit(after);
      setCharts(prev=>({...prev,[symbol]:[...prev[symbol].slice(-339),[a,Math.max(a,b),Math.min(a,b),b,0.25] as Candle]}));
      const settled=before.positions.length-after.positions.length;
      setNotice(settled?`${settled} demo position(s) automatically settled by KO / CAP.`:`Scenario price moved ${bps>0?"+":""}${bps/100}%.`);
    }catch(e){setNotice(message(e));}
  }
  function account(){
    setDialog({title:"Demo account",description:"2 SOL of virtual starting funds. No wallet is connected, no real SOL is used. This session resets when the page reloads.",rows:[["Available",money(current.current.balance)],["Open positions",String(current.current.positions.length)]],confirmLabel:"Reset demo session",onConfirm:()=>{commit(fresh());setCharts(initialCharts());setExternal({});setSymbol("CLAUDIA");setChartMode("scenario");setNotice("Demo session reset.");setDialog(null);}});
  }
  const chart={active:view==="trade",market,candles:charts[symbol],depthRows:previewDepth,onRisk:()=>navigate("risk")};
  const history=<div className="scroll"><table className="table"><thead><tr><th>Demo ID</th><th>Market</th><th>Side</th><th>Net PnL</th><th>Payout</th><th>Settlement</th></tr></thead><tbody>{ledger.history.map(h=><tr key={h.position.id}><td>{h.position.id}</td><td>{displayMarket(h.position.market)}</td><td>{h.position.side.toUpperCase()} {h.position.leverage}×</td><td className={h.net>=0n?"green":"red"}>{signed(h.net)}</td><td>{money(h.payout)}</td><td>{h.reason==="KO"?"Liquidated":h.reason==="CAP"?"Profit cap":"Closed"}</td></tr>)}</tbody></table>{!ledger.history.length&&<div className="empty"><b>No demo settlements yet</b></div>}</div>;
  return <div className="r07 alpha-shell">
    <Header view={view} navigate={navigate} onWallet={account} demo/>
    <div className="alpha-notice" role="note"><span className="alpha-badge"><i className="dot"/> ALPHA / SIMULATION</span><span>Virtual SOL · Market references & synthetic scenarios · No transactions</span></div>
    <main>
      <Trade active={view==="trade"} openInterest={money(gross(ledger,symbol))} health="Simulation"
        picker={{active:view==="trade",market,markets,onSelect:selectMarket}} chart={chart}
        nativeChart={<>{reference&&<div className="alpha-chart-switch row between"><div className="tabs"><button aria-pressed={chartMode==="history"} onClick={()=>setChartMode("history")}>Market history</button><button aria-pressed={chartMode==="scenario"} onClick={()=>setChartMode("scenario")}>Scenario</button></div><span className="tiny muted">Execution mark remains simulated</span></div>}{reference&&chartMode==="history"?<ReferenceChart market={reference} active={view==="trade"}/>:<Chart {...chart}/>}<div className="alpha-replay"><div><b>Price scenario</b><span className="muted tiny">Move the simulated mark to test PnL and liquidation.</span></div><div className="alpha-steps">{[-100,-40,40,100].map(bps=><button type="button" key={bps} onClick={()=>{setChartMode("scenario");step(bps);}}>{bps>0?"+":""}{bps/100}%</button>)}</div></div></>}
        positions={{live:{rows:ledger.positions.map(p=>({id:p.id,market:displayMarket(p.market)+" / SOL",side:p.side,size:money(p.notional)+" · "+p.leverage+"×",entry:price(p.entry),pnl:signed(value(ledger,p).pnl),disabled:false,close:()=>closeReview(p.id),actionLabel:"Close"})),empty:"No demo positions. Open a Long or Short to begin.",history,latestReceipt:<span className="muted tiny">{ledger.history.length} settled</span>}}}
        ticket={{side,margin,available:money(ledger.balance),availableLabel:"Demo balance",leverage,limit:100,quote,onSide:setSide,onMargin:setMargin,onLeverage:setLeverage,onMax:()=>setMargin(money(maxMargin(current.current,symbol,leverage)).replace(" SOL","")),onReview:review,session:"Simulation only",walletActions:<div className="alpha-ticket-note" role="status">{notice}</div>}}/>
      <Landing active={view==="landing"} navigate={navigate} alpha/>
      <Markets active={view==="markets"} navigate={navigate} markets={markets} onTrade={id=>{selectMarket(id);navigate("trade");}} extra={<ReferenceCatalog active={view==="markets"} onSimulate={simulateReference}/>} tableLabel="Scenario markets"/>
      <section id="vaults" className={`view wide editorial-page${view==="vaults"?" show":""}`}>
        <div className="page-hero"><DotMatrix active={view==="vaults"}/><div className="eyebrow">SIMULATED CAPITAL</div><h1>Capital with <span className="green">boundaries.</span></h1><p>Illustrative shared vault. Each position reserves its own maximum gross profit.</p></div>
        <div className="alpha-metrics"><div className="panel"><span className="label">Demo vault</span><b>{money(ledger.vault)}</b></div><div className="panel"><span className="label">Reserved profit</span><b>{money(reserved(ledger))}</b></div><div className="panel"><span className="label">Unreserved vault</span><b>{money(ledger.vault-reserved(ledger))}</b></div><div className="panel"><span className="label">Collected fees</span><b>{money(ledger.fees)}</b></div></div>
        <p className="footnote">Virtual balances only. LP deposits and withdrawals are not available in this demo. Unreserved capital is not a withdrawable balance.</p>
        <button className="primary" onClick={()=>navigate("trade")}>Back to trade ↗</button>
      </section>
      <section id="risk" className={`view wide editorial-page protocol-page${view==="risk"?" show":""}`}>
        <div className="page-hero"><DotMatrix active={view==="risk"}/><div className="eyebrow">THE PROTOCOL</div><h1>Risk is part of <span className="green">the design.</span></h1><p>Native SOL collateral, bounded position PnL and risk-aware leverage.</p></div>
        <div className="alpha-evidence"><article className="panel"><div className="label">01 / INTERACTIVE ALPHA</div><h2>Trade the long tail.</h2><p>Open Long and Short positions up to 100× using virtual SOL. The SDK computes exact integer fees, PnL, reserves and KO / CAP settlement. The example limits are 5 SOL notional per position and 0.4 SOL gross profit reserve per position, not live market admission.</p><button className="primary" onClick={()=>navigate("trade")}>Try the demo ↗</button></article>
        <article className="panel"><div className="label">02 / SOLANA EXECUTION</div><h2>Beyond the interface.</h2><p>The deployed experimental program has native SOL custody. The V4 compiled program has been tested in LiteSVM for signed Long and Short execution at 100×, close, receipt recovery and keeper liquidation using synthetic sources. Earlier revisions completed actual Devnet trades. Current V4 live trading is not enabled here.</p><a className="text-button" href={explorer} target="_blank" rel="noopener noreferrer">View Devnet program ↗</a></article>
        <article className="panel"><div className="label">03 / LIMITATIONS</div><h2>Explicit boundaries.</h2><p>No real trades or wallet connection in this Alpha. Market discovery and historical pool candles are third-party reference data; scenario charts and execution prices are simulated. Historical reference seeds are not present-day prices. Real trading depends on authenticated sources, eligible risk limits and funded reserves. Dardo is experimental and unaudited. High leverage can lose the entire margin plus fees.</p></article></div>
      </section>
    </main>
    <Footer navigate={navigate}/><PreviewDialog content={dialog} onClose={()=>setDialog(null)}/>
  </div>;
}
