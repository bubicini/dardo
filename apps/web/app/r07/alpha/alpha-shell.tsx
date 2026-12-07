"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Header, Footer } from "../components/layout/chrome";
import { PreviewDialog, type DialogContent } from "../components/layout/preview-dialog";
import { Landing } from "../components/landing/landing";
import { Markets } from "../components/markets/markets";
import { Trade } from "../components/trade/trade";
import { Vaults } from "../components/vaults/vaults";
import { Protocol } from "../components/protocol/protocol";
import { useNavigation } from "../use-navigation";
import { previewCandles, previewDepth, type Candle, type PreviewMarket } from "../preview/fixtures";
import { type Side, type PreviewQuote } from "../preview/quote";
import { ReferenceChart, useReferenceCatalog, useSelectedReference, referenceUsd, referenceAge } from "./reference-market";
import { compareReferenceMarketCap, type ReferenceMarket } from "./reference-data";
import { initialLedger, prepare, open, close, move, value, reserved, gross, price, money, parseMargin, maxMargin, MAX_DEMO_CAPITAL, SANDBOX_MIN_MARGIN, SOL, type Ledger, type Prepared } from "./engine";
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
const fresh=(capital=2n*SOL)=>initialLedger(initialMarks,capital);
const message=(e:unknown)=>e instanceof Error?e.message:"Demo action unavailable";
const signed=(n:bigint)=>(n>0n?"+":"")+money(n);
const explorer="https://explorer.solana.com/address/GvLxkeuVj4ytT7YQEmRuAJqERcFqKmVWjiGKTk7oXEJM?cluster=devnet";

export function AlphaShell(){
  const {view,navigate}=useNavigation();
  const [ledger,setLedger]=useState(()=>fresh()),current=useRef(ledger);
  const [charts,setCharts]=useState(initialCharts);
  const [external,setExternal]=useState<Record<string,ReferenceMarket>>({});
  const [chartMode,setChartMode]=useState<"scenario"|"history">("scenario");
  const [symbol,setSymbol]=useState<string>("CLAUDIA"),[side,setSide]=useState<Side>("long");
  const [margin,setMargin]=useState("0.05"),[leverage,setLeverage]=useState(100);
  const [dialog,setDialog]=useState<DialogContent|null>(null);
  const [notice,setNotice]=useState("");
  useEffect(()=>{if(!notice)return;const id=setTimeout(()=>setNotice(""),10000);return()=>clearTimeout(id);},[notice]);
  const {catalog,status,refresh}=useReferenceCatalog(view==="trade"||view==="markets");
  const scenarios=useMemo(()=>marketsAt(ledger.marks,external),[ledger.marks,external]),scenario=scenarios.find(m=>m.scenarioKey===symbol)!;
  const catalogReference=catalog?.markets.find(m=>m.mint===scenario.mint);
  const savedReference=useSelectedReference(scenario.mint??"",view==="trade"&&!catalogReference);
  const reference=catalogReference??savedReference?.market??external[symbol];
  const rows=useMemo(()=>{
    const byMint=new Map<string,PreviewMarket>();
    const source=[...(catalog?.markets??[])];
    if(savedReference&&!source.some(r=>r.mint===savedReference.market.mint))source.push(savedReference.market);
    for(const r of source.sort(compareReferenceMarketCap))byMint.set(r.mint,{mint:r.mint,symbol:r.symbol,name:r.name,imageUrl:r.imageUrl,price:referenceUsd(r.marketCapUsd),unitPrice:price(BigInt(r.mark)),volume24h:referenceUsd(r.volumeUsd),liquidity:referenceUsd(r.liquidityUsd),poolAge:referenceAge(r.poolCreatedAt,r.mint===savedReference?.market.mint&&!catalog?.markets.some(m=>m.mint===r.mint)?savedReference?.retrievedAt:catalog?.retrievedAt),change:r.changePct===null?"—":(r.changePct>=0?"+":"")+r.changePct.toFixed(2)+"%",max:100,watch:false,color:""});
    for(const m of scenarios)if(m.mint&&!byMint.has(m.mint))byMint.set(m.mint,{...m,price:"—",unitPrice:"—",poolAge:"—",liquidity:"—",volume24h:"—"});
    return [...byMint.values()];
  },[catalog,scenarios,savedReference]);
  const market={...scenario,...(rows.find(m=>m.mint===scenario.mint)??{}),scenarioKey:scenario.scenarioKey};
  const displayMarket=(key:string)=>scenarios.find(m=>m.scenarioKey===key)?.symbol??key;
  const marketStats={price:price(ledger.marks[symbol]),age:market.poolAge??"—",volume:market.volume24h??"—",volumePartial:false,liquidity:market.liquidity??"—"};
  let prepared:Prepared|null=null,problem="";
  try{prepared=prepare(ledger,symbol,side,parseMargin(margin),leverage);}catch(e){problem=message(e);}
  const q=prepared;
  const quote:PreviewQuote=q?{disabled:false,action:`Open ${side==="long"?"Long":"Short"}`,notional:money(q.notional),liquidation:price(q.liquidation),capPrice:q.capPrice>0n?price(q.capPrice):"Not reachable",loss:money(q.margin+q.openFee),profit:money(q.reserve),fee:money(q.openFee).replace(" SOL","")+" / "+money(q.closeFee),totalFee:money(q.openFee+q.closeFee)}:{disabled:true,action:problem||"Enter valid margin",notional:"—",liquidation:"—",capPrice:"—",loss:"—",profit:"—",fee:"—",totalFee:"—"};
  function commit(s:Ledger){current.current=s;setLedger(s);}
  function apply(run:(s:Ledger)=>Ledger,success:string){
    try{commit(run(current.current));setNotice(success);setDialog(null);}
    catch(e){setNotice(message(e));setDialog({title:"Review required",description:message(e)});}
  }
  function selectMarket(id:string){const r=catalog?.markets.find(m=>m.mint===id);if(r){simulateReference(r);return;}const m=scenarios.find(m=>m.mint===id||m.symbol===id);if(m){setSymbol(m.scenarioKey);setChartMode(external[m.scenarioKey]?"history":"scenario");setDialog(null);}}
  function simulateReference(r:ReferenceMarket){
    try{
      const before=current.current,existing=scenarios.find(m=>m.mint===r.mint),key=existing?.scenarioKey??"mint:"+r.mint,mark=BigInt(r.mark);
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
  function resetCapital(capital:bigint){
    if(current.current.positions.length)throw Error("Close all demo positions before changing virtual capital.");
    commit(fresh(capital));setCharts(initialCharts());setExternal({});setSymbol("CLAUDIA");setChartMode("scenario");setNotice("Virtual demo account configured.");setDialog(null);
  }
  function account(){
    setDialog({title:"Demo account",description:"Set your virtual starting capital and explore 1–100× leverage. No wallet or real SOL. Changing capital resets the demo history and scenarios; close any open positions first.",rows:[["Available",money(current.current.balance)],["Open positions",String(current.current.positions.length)]],extra:<DemoCapitalForm onConfigure={resetCapital} disabled={current.current.positions.length>0}/>});
  }
  const chart={active:view==="trade",market:{...scenario,price:price(ledger.marks[symbol])},candles:charts[symbol],depthRows:previewDepth,onRisk:()=>navigate("risk")};
  const reserve=reserved(ledger),utilization=ledger.vault>0n?Number(reserve*10000n/ledger.vault)/100:0;
  const vault={market:"Shared virtual pool",capital:money(ledger.vault).replace(" SOL",""),reserved:money(reserve),unreserved:money(ledger.vault-reserve),allocationWidth:utilization+"%",utilization:utilization+"%",withdrawable:"—"};
  const history=<div className="scroll"><table className="table"><thead><tr><th>Demo ID</th><th>Market</th><th>Side</th><th>Net PnL</th><th>Payout</th><th>Settlement</th></tr></thead><tbody>{ledger.history.map(h=><tr key={h.position.id}><td>{h.position.id}</td><td>{displayMarket(h.position.market)}</td><td data-side={h.position.side.toUpperCase()}>{h.position.side.toUpperCase()} {h.position.leverage}×</td><td className={h.net>=0n?"green":"red"}>{signed(h.net)}</td><td>{money(h.payout)}</td><td>{h.reason==="KO"?"Liquidated":h.reason==="CAP"?"Profit cap":"Closed"}</td></tr>)}</tbody></table>{!ledger.history.length&&<div className="empty"><b>No demo settlements yet</b></div>}</div>;
  return <div className="r07 r07-live alpha-shell">
    <Header view={view} navigate={navigate} onWallet={account} demo/>
    <div className="alpha-notice" role="note"><span className="alpha-badge"><i className="dot"/> ALPHA / SIMULATION</span><span>Virtual SOL · Market references & synthetic scenarios · No transactions</span></div>
    <main>
      <Trade active={view==="trade"} openInterest={money(gross(ledger,symbol))} health="Simulation" usdMarketCap marketStats={marketStats} simulation
        picker={{active:view==="trade",market,markets:rows,onSelect:selectMarket}} chart={chart}
        nativeChart={<><ReferenceChart key={symbol} market={reference} active={view==="trade"} scenario={charts[symbol]} simulatedMark={price(ledger.marks[symbol])} mode={reference?chartMode:"scenario"} onMode={setChartMode} onStep={step} onRisk={()=>navigate("risk")}/></>}
        positions={{live:{rows:ledger.positions.map(p=>({id:p.id,market:displayMarket(p.market)+" / SOL",side:p.side.toUpperCase(),size:money(p.notional)+" · "+p.leverage+"×",entry:price(p.entry),pnl:signed(value(ledger,p).pnl),disabled:false,close:()=>closeReview(p.id),actionLabel:"Close"})),empty:"No demo positions. Open a Long or Short to begin.",history,latestReceipt:<span className="muted tiny">{ledger.history.length} settled</span>}}}
        ticket={{compactDemo:true,side,margin,available:money(ledger.balance),availableLabel:"Demo balance",leverage,limit:100,quote,onSide:setSide,onMargin:setMargin,onLeverage:setLeverage,onMax:()=>setMargin(money(maxMargin(current.current,symbol,leverage)).replace(" SOL","")),onReview:review,session:"Simulation only",walletActions:<><button type="button" className="text-button" onClick={account}>Set virtual capital ↗</button>{notice&&<div className="alpha-ticket-note" role="status">{notice}</div>}</>}}/>
      <Landing active={view==="landing"} navigate={navigate} alpha/>
      <Markets active={view==="markets"} navigate={navigate} markets={rows} liveMarketCap onTrade={id=>{selectMarket(id);navigate("trade");}} tableLabel="Trending markets" referenceMode extra={<div className="row between alpha-market-status"><p className="tiny muted" role="status">{status||(catalog?catalog.markets.length+" reference markets · "+catalog.pages+"/"+catalog.requestedPages+" pages · "+new Date(catalog.retrievedAt).toLocaleTimeString():"Market references loading")} · GeckoTerminal · trending threshold $10k · saved scenarios may differ</p><button onClick={refresh}>Refresh</button></div>}/>
      <Vaults active={view==="vaults"} navigate={navigate} example={vault} marketLabel="shared virtual capital" status="Simulation" alpha controls={<div className="row"><button disabled>Deposit liquidity</button><button disabled>Withdraw liquidity</button></div>}/>
      <Protocol active={view==="risk"} navigate={navigate} alpha diagnostics={<><p>Alpha execution is browser simulation using the Dardo SDK. Market references and historical pool candles are from GeckoTerminal, not an authenticated execution oracle. No current V4 live trading, wallet connection or real funds.</p><p>Compiled V4 execution was tested in LiteSVM at 100× with synthetic prices. The private V4 pilot completed 100× long and short cycles; four user transactions finalized. Experimental and unaudited.</p><a href={explorer} target="_blank" rel="noopener noreferrer">View Devnet program ↗</a></>}/>
    </main>
    <Footer navigate={navigate}/><PreviewDialog content={dialog} onClose={()=>setDialog(null)}/>
  </div>;
}

function DemoCapitalForm({onConfigure,disabled}:{onConfigure:(capital:bigint)=>void;disabled:boolean}){
 const [input,setInput]=useState("2"),[error,setError]=useState("");
 return <form className="stack" onSubmit={event=>{event.preventDefault();try{const amount=parseMargin(input);if(amount<SANDBOX_MIN_MARGIN||amount>MAX_DEMO_CAPITAL)throw Error("Enter 0.00001–1,000,000 virtual SOL.");onConfigure(amount);}catch(e){setError(message(e));}}}>
  <label className="field"><span>Starting virtual SOL</span><input aria-label="Starting virtual SOL" inputMode="decimal" value={input} disabled={disabled} onChange={event=>{setInput(event.target.value);setError("");}}/></label>
  <p className="tiny muted">Virtual backing scales with your balance. The SDK still enforces its notional limit and finite profit reserve.</p>
  {disabled&&<p className="tiny muted">Close all simulated positions first.</p>}
  {error&&<p className="tiny red" role="alert">{error}</p>}
  <button type="submit" className="primary" disabled={disabled}>Reset with this virtual balance</button>
 </form>;
}
