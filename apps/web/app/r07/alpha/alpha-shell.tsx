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
import { previewDepth, type PreviewMarket } from "../preview/fixtures";
import { type Side, type PreviewQuote } from "../preview/quote";
import {Waitlist} from "../components/alpha-editorial";
import {useStoryReveal} from "../components/story-reveal";
import { ReferenceChart, useReferenceCatalog, useSelectedReference, referenceUsd, referenceAge } from "./reference-market";
import { compareReferenceMarketCap, type ReferenceMarket } from "./reference-data";
import { initialLedger, prepare, open, reserved, gross, price, money as exactMoney, parseMargin, maxMargin, liquidity, fundPool, withdrawPool, SANDBOX_MIN_MARGIN, SOL, type Ledger, type Prepared } from "./engine";
import {displayMoney as money} from "./display-money";
import {pnlDisplay} from "./pnl-display";
import {groupKey,groupPositions,closeGroup,reduceGroup,reductionQuote,moveGrouped} from "./position-groups";
import {replayStep,replayCandle} from "./realistic-replay";
import {seedReplayTape,advanceReplayTape,REPLAY_TICK_MS,type ReplayTape} from "./replay-chart";
import {referenceCapFactor,estimatedCap,mergeReference} from "./market-valuation";
import {editorialTokenAllowed} from "./scene-selection";
import {SESSION_KEY,encodeSession,decodeSession} from "./session";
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
const initialCharts=()=>Object.fromEntries(marketsAt(initialMarks).map(m=>[m.symbol,seedReplayTape(Number(m.price))])) as Record<string,ReplayTape>;
const fresh=(capital=5n*SOL)=>initialLedger(initialMarks,capital);
const message=(e:unknown)=>e instanceof Error?e.message:"Demo action unavailable";
const signed=(n:bigint)=>(n>0n?"+":"")+money(n);

export function AlphaShell(){
  const {view,navigate,navigationReady}=useNavigation();
  useStoryReveal("vaults",navigationReady&&view==="vaults");
  const [ledger,setLedger]=useState(()=>fresh()),current=useRef(ledger);
  const [charts,setCharts]=useState(initialCharts);
  const [watchlist,setWatchlist]=useState<string[]>([]);
  useEffect(()=>{try{const raw=JSON.parse(localStorage.getItem("dardo.alpha.watchlist.v1")??"[]");if(Array.isArray(raw))setWatchlist(raw.filter((x:unknown):x is string=>typeof x==="string"&&/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(x)).slice(0,500));}catch{}},[]);
  function toggleWatch(mint:string){setWatchlist(old=>{const next=old.includes(mint)?old.filter(x=>x!==mint):[...old,mint].slice(-500);try{localStorage.setItem("dardo.alpha.watchlist.v1",JSON.stringify(next));}catch{}return next;});}
  const autoSelected=useRef(false);
  const [external,setExternal]=useState<Record<string,ReferenceMarket>>({});
  const [running,setRunning]=useState(true),ticks=useRef<Record<string,number>>({});
  const reviewing=useRef(false);
  const [symbol,setSymbol]=useState<string>("CLAUDIA"),[side,setSide]=useState<Side>("long");
  const [margin,setMargin]=useState("0.05"),[leverage,setLeverage]=useState(100);
  const [dialog,setDialog]=useState<DialogContent|null>(null);
  const [ready,setReady]=useState(false),[storageWarning,setStorageWarning]=useState("");
  const savedRaw=useRef<string|null>(null),storageBlocked=useRef(false),storageConflict=useRef(false);
  const [notices,setNotices]=useState<{id:number;title:string;detail?:string;tone:"success"|"short"|"error"|"neutral"}[]>([]),noticeId=useRef(0);
  function notify(title:string,detail?:string,tone:"success"|"short"|"error"|"neutral"="neutral"){const id=++noticeId.current;setNotices(prev=>[...prev.slice(-1),{id,title,detail,tone}]);}
  function dismiss(id:number){setNotices(prev=>prev.filter(n=>n.id!==id));}
  function setNotice(title:string){notify(title);}
  useEffect(()=>{
    try{
      const raw=localStorage.getItem(SESSION_KEY);savedRaw.current=raw;
      if(raw){
        autoSelected.current=true;
        const restored=decodeSession(raw);
        current.current=restored.ledger;setLedger(restored.ledger);setExternal(restored.external);
        ticks.current=restored.ticks;setSymbol(restored.symbol);
        setCharts(Object.fromEntries(marketsAt(restored.ledger.marks,restored.external).map(m=>[m.scenarioKey,seedReplayTape(Number(m.price))])));
      }
    }catch{storageBlocked.current=true;setStorageWarning("Saved account could not be read. Local saving is disabled; existing data was not overwritten.");}
    setReady(true);
    function changed(event:StorageEvent){if(event.key===SESSION_KEY&&event.newValue!==savedRaw.current){storageBlocked.current=true;storageConflict.current=true;setRunning(false);setStorageWarning("Account changed in another tab. Reload this tab before continuing.");}}
    window.addEventListener("storage",changed);return()=>window.removeEventListener("storage",changed);
  },[]);
  function persist(snapshot:Ledger,metadata:Record<string,ReferenceMarket>,selected:string){
    if(!ready||storageBlocked.current||Object.keys(snapshot.marks).some(k=>k.startsWith("mint:")&&!metadata[k]))return;
    try{
      if(localStorage.getItem(SESSION_KEY)!==savedRaw.current){storageBlocked.current=true;storageConflict.current=true;setRunning(false);setStorageWarning("Account changed in another tab. Reload before continuing.");return;}
      const raw=encodeSession({ledger:snapshot,external:metadata,ticks:ticks.current,symbol:selected});
      if(raw!==savedRaw.current){localStorage.setItem(SESSION_KEY,raw);savedRaw.current=raw;}
    }catch{storageBlocked.current=true;setStorageWarning("Browser storage unavailable. Changes in this session will not be saved.");}
  }
  useEffect(()=>{persist(ledger,external,symbol);},[ready,ledger,external,symbol]);
  const {catalog,status}=useReferenceCatalog(navigationReady);
  const scenarios=useMemo(()=>marketsAt(ledger.marks,external),[ledger.marks,external]),scenario=scenarios.find(m=>m.scenarioKey===symbol)!;
  const catalogReference=catalog?.markets.find(m=>m.mint===scenario.mint);
  const savedReference=useSelectedReference(scenario.mint??"",view==="trade"&&(!catalogReference||!catalogReference.imageUrl||catalogReference.marketCapUsd===null));
  useEffect(()=>{
    const ref=catalogReference??savedReference?.market;
    if(!ready||!ref||ref.mint!==scenario.mint)return;
    setExternal(old=>{const prev=old[symbol];const next=mergeReference(mergeReference(ref,savedReference?.market),prev);return JSON.stringify(prev)===JSON.stringify(next)?old:{...old,[symbol]:next};});
  },[ready,symbol,catalogReference,savedReference,scenario.mint]);
  const rows=useMemo(()=>{
    const byMint=new Map<string,PreviewMarket>();
    const source=[...(catalog?.markets??[])];
    for(const r of Object.values(external)){const i=source.findIndex(m=>m.mint===r.mint);if(i<0)source.push(r);else source[i]=mergeReference(source[i],r);}
    if(savedReference){const r=savedReference.market,i=source.findIndex(m=>m.mint===r.mint);if(i<0)source.push(r);else source[i]=mergeReference(source[i],r);}
    for(const r of source.sort(compareReferenceMarketCap))byMint.set(r.mint,{mint:r.mint,symbol:r.symbol,name:r.name,imageUrl:r.imageUrl,price:referenceUsd(r.marketCapUsd),marketCapUsd:r.marketCapUsd,liquidityUsd:r.liquidityUsd,marketCapSource:typeof r.marketCapUsd==="number"&&Number.isFinite(r.marketCapUsd)&&r.marketCapUsd>0?r.marketCapSource??"GeckoTerminal":undefined,unitPrice:price(BigInt(r.mark)),volume24h:referenceUsd(r.volumeUsd),liquidity:referenceUsd(r.liquidityUsd),poolAge:referenceAge(r.poolCreatedAt,r.mint===savedReference?.market.mint&&!catalog?.markets.some(m=>m.mint===r.mint)?savedReference?.retrievedAt:catalog?.retrievedAt),change:r.changePct===null?"—":(r.changePct>=0?"+":"")+r.changePct.toFixed(2)+"%",max:100,watch:false,color:""});
    for(const m of marketsAt(initialMarks))if(m.mint&&!byMint.has(m.mint))byMint.set(m.mint,{...m,price:"—",unitPrice:"—",poolAge:"—",liquidity:"—",volume24h:"—"});
    return [...byMint.values()];
  },[catalog,external,savedReference]);
  const marketRows=rows.filter(m=>m.marketCapSource&&m.price!=="—"&&catalog?.markets.some(r=>r.mint===m.mint));
  const pickerRows=rows.filter(m=>m.mint===scenario.mint||m.unitPrice!=="—").map(m=>({...m,watch:!!m.mint&&watchlist.includes(m.mint)}));
  const market={...scenario,...(rows.find(m=>m.mint===scenario.mint)??{}),scenarioKey:scenario.scenarioKey};
  const reference= catalogReference?mergeReference(mergeReference(catalogReference,savedReference?.market),external[symbol]):savedReference?.market?mergeReference(savedReference.market,external[symbol]):external[symbol];
  const capFactor=reference?.mint===scenario.mint?referenceCapFactor(reference):null;
  const simulatedCap=estimatedCap(Number(ledger.marks[symbol])/1e18,capFactor);
  const editorialRows=marketRows.filter(editorialTokenAllowed);
  const displayMarket=(key:string)=>scenarios.find(m=>m.scenarioKey===key)?.symbol??key;
  const marketStats={price:price(ledger.marks[symbol]),age:market.poolAge??"—",volume:market.volume24h??"—",volumePartial:false,liquidity:market.liquidity??"—"};
  let prepared:Prepared|null=null,problem="";
  try{if(ready&&!storageConflict.current)prepared=prepare(ledger,symbol,side,parseMargin(margin),leverage);}catch(e){problem=message(e);}
  const groups=useMemo(()=>groupPositions(ledger),[ledger]);
  const existingGroup=groups.find(p=>p.id===groupKey(symbol,side));
  const q=prepared;
  const projectedGroup=q&&existingGroup?groupPositions(open(ledger,q)).find(p=>p.id===existingGroup.id):undefined;
  const quote:PreviewQuote=q?{disabled:false,action:`${existingGroup?"Add to":"Open"} ${side==="long"?"Long":"Short"}`,notional:money(q.notional),liquidation:price(projectedGroup?.liquidation??q.liquidation),capPrice:(projectedGroup?.capPrice??q.capPrice)>0n?price(projectedGroup?.capPrice??q.capPrice):"Not reachable",loss:money(q.margin+q.openFee),profit:money(q.reserve),fee:money(q.openFee).replace(" SOL","")+" / "+money(q.closeFee),totalFee:money(q.openFee+q.closeFee)}:{disabled:true,action:problem||"Enter valid margin",notional:"—",liquidation:"—",capPrice:"—",loss:"—",profit:"—",fee:"—",totalFee:"—"};
  function commit(s:Ledger){current.current=s;setLedger(s);persist(s,external,symbol);}
  function announceSettlements(settled:Ledger["history"]){
    const grouped=new Map<string,Ledger["history"]>();
    for(const h of settled){const key=JSON.stringify([h.position.market,h.position.side,h.reason]),rows=grouped.get(key)??[];rows.push(h);grouped.set(key,rows);}
    for(const rows of grouped.values()){const h=rows[0],net=rows.reduce((sum,row)=>sum+row.net,0n);notify(h.reason==="KO"?"Position liquidated":h.reason==="CAP"?"Profit limit reached":"Position closed",displayMarket(h.position.market)+" · "+h.position.side.toUpperCase()+" · "+signed(net),net>0n?"success":net<0n?"error":"neutral");}
  }
  function apply(run:(s:Ledger)=>Ledger,success:string){
    if(!ready||storageConflict.current){notify("Reload account","Another tab owns the latest saved session.","error");return;}
    try{const before=current.current,after=run(before);commit(after);setDialog(null);
      const opened=after.positions.filter(p=>!before.positions.some(old=>old.id===p.id));
      const settled=after.history.filter(h=>!before.history.some(old=>old.position.id===h.position.id));
      for(const p of opened){const previous=before.positions.some(old=>old.market===p.market&&old.side===p.side);notify(previous?"Position increased":"Position opened",displayMarket(p.market)+" · "+p.side.toUpperCase()+" "+p.leverage+"× · "+money(p.notional),p.side==="short"?"short":"success");}
      if(success!=="Position reduced.")announceSettlements(settled);
      if(success==="Position reduced.")notify("Position reduced",undefined,"success");else if(!opened.length&&!settled.length)notify(success,undefined,"success");
    }catch(e){notify("Review required",message(e),"error");setDialog({title:"Review required",description:message(e)});}
  }
  function selectMarket(id:string){autoSelected.current=true;const r=catalog?.markets.find(m=>m.mint===id);if(r){simulateReference(r);return;}const m=scenarios.find(m=>m.mint===id||m.symbol===id);if(m){setSymbol(m.scenarioKey);setDialog(null);}}
  function simulateReference(r:ReferenceMarket){
    try{
      const before=current.current,existing=scenarios.find(m=>m.mint===r.mint),key=existing?.scenarioKey??"mint:"+r.mint,mark=BigInt(r.mark);
      if(mark<=0n||mark>100_000_000_000_000_000_000_000n)throw Error("Invalid reference price");
      if(before.positions.some(p=>p.market===key)){
        setSymbol(key);setExternal(prev=>({...prev,[key]:r}));navigate("trade");return;
      }
      if(!Object.hasOwn(before.marks,key)&&Object.keys(before.marks).length>=105)throw Error("Demo market limit reached; reset the demo to add more.");
      if(Object.hasOwn(before.marks,key)&&external[key]){setSymbol(key);setDialog(null);navigate("trade");return;}
      const next={...before,marks:{...before.marks,[key]:mark},revision:before.revision+1};
      setExternal(prev=>({...prev,[key]:r}));commit(next);
      const seeded={symbol:r.symbol,name:r.name,mint:r.mint,price:price(mark),change:"—",max:100,color:"",watch:false};
      setCharts(prev=>({...prev,[key]:seedReplayTape(Number(seeded.price))}));ticks.current[key]=0;setSymbol(key);setDialog(null);navigate("trade");
    }catch(e){setDialog({title:"Reference unavailable",description:message(e)});}
  }
  // New accounts start with a real catalog market when available; never change a restored or user-selected market.
  useEffect(()=>{
    if(!ready||view!=="trade"||autoSelected.current||!catalog?.markets.length||current.current.positions.length||current.current.history.length)return;
    autoSelected.current=true;
    if(!catalogReference)simulateReference(catalog.markets[0]);
  },[ready,view,catalog,catalogReference]);
  function review(){
    if(!q)return;
    reviewing.current=true;
    let exact:Prepared;try{exact=prepare(current.current,symbol,side,parseMargin(margin),leverage);}catch(e){reviewing.current=false;setNotice(message(e));return;}
    const prior=groupPositions(current.current).find(p=>p.id===groupKey(exact.market,exact.side));
    const projected=prior?groupPositions(open(current.current,exact)).find(p=>p.id===prior.id):undefined;
    setDialog({appearance:"alpha-review",reviewSide:exact.side,title:`${prior?"Add to ":""}${exact.side.toUpperCase()} ${exact.leverage}× · ${market.symbol}`,description:prior?"Increase the directional position. Margin, exposure, liquidation and funded profit capacity are pooled in Alpha. Virtual SOL only.":"Simulated position using Dardo SDK arithmetic. No wallet signature or blockchain transaction.",rows:[["Position size",money(exact.notional)],["Margin",money(exact.margin)],["Opening fee",money(exact.openFee)],["Reserved gross profit",money(exact.reserve)],["Entry · SOL",price(exact.entry)],["Estimated liquidation",price(projected?.liquidation??exact.liquidation)],...(projected?[["Total margin",money(projected.margin)],["Total exposure",money(projected.notional)],["Average entry · SOL",price(projected.entry)]] as [string,string][]:[])],confirmLabel:prior?"Increase position":"Open position",onConfirm:()=>apply(s=>open(s,exact),prior?"Position increased.":"Position opened.")});
  }
  function closeReview(id:string){
    const s=current.current,p=groupPositions(s).find(p=>p.id===id);if(!p)return;
    reviewing.current=true;
    const revision=s.revision;
    setDialog({appearance:"alpha-review",reviewSide:p.side,title:`Close ${displayMarket(p.market)} · ${p.side.toUpperCase()} ${p.leverage}`,description:p.ids.length>1?"Close the entire directional position at the current simulated mark using shared Alpha margin and funded reserve.":"Simulated settlement at the current scenario price. No on-chain transaction.",rows:[["Position size",money(p.notional)],["Total margin",money(p.margin)],["Closing fee",money(p.closeFee)],["Net PnL",signed(p.net)],["Payout",money(p.payout)]],confirmLabel:"Close position",onConfirm:()=>apply(state=>closeGroup(state,id,p.ids,revision),"Position closed.")});
  }
  function reduceReview(id:string,pct=50){
    const s=current.current,p=groupPositions(s).find(p=>p.id===id);if(!p)return;
    reviewing.current=true;const revision=s.revision;
    let plan:ReturnType<typeof reductionQuote>|undefined,problem="";try{plan=reductionQuote(s,id,p.ids,revision,pct);}catch(e){problem=message(e);}
    setDialog({appearance:"alpha-review",reviewSide:p.side,title:`Reduce ${displayMarket(p.market)} · ${p.side.toUpperCase()}`,description:problem||"Close part of the directional exposure and release the corresponding margin and reserve. Virtual SOL only.",extra:<div className="r30-reduce-options" role="group" aria-label="Reduce position percentage">{[25,50,75].map(n=><button type="button" key={n} aria-pressed={pct===n} onClick={()=>reduceReview(id,n)}>{n}%</button>)}</div>,rows:plan?[["Reduce size",money(plan.quote.notional)],["Remaining size",money(plan.remaining.notional)],["Released margin",money(plan.quote.margin)],["Closing fee",money(plan.quote.closeFee)],["Net PnL",signed(plan.quote.net)],["Payout",money(plan.quote.payout)]]:undefined,confirmLabel:"Reduce position",confirmDisabled:!plan,onConfirm:()=>apply(state=>reduceGroup(state,id,p.ids,revision,pct),"Position reduced.")});
  }
  // Browser-local price stream. Freeze reviewed quotes and do not catch up hidden tabs.
  useEffect(()=>{reviewing.current=dialog!==null;},[dialog]);
  useEffect(()=>{
    if(!ready||storageConflict.current||!running||dialog||view!=="trade")return;
    const timer=window.setInterval(()=>{
      if(document.hidden||reviewing.current||storageConflict.current)return;
      const before=current.current;
      const markets=[...new Set([symbol,...before.positions.map(p=>p.market)])];
      const moves=markets.map(market=>({market,tick:ticks.current[market]??(market==="CLAUDIA"?0:Array.from(market).reduce((sum,ch)=>sum+ch.charCodeAt(0),0)%72)}));
      try{
        const after=moves.reduce((state,{market,tick})=>{const step=replayStep(market,tick);return moveGrouped(state,market,Math.sign(step)*Math.max(1,Math.round(Math.abs(step)*.32)));},before);
        for(const {market,tick} of moves)ticks.current[market]=tick+1;
        commit(after);
        setCharts(prev=>{
          const next={...prev};
          for(const m of markets){
            const a=Number(before.marks[m])/1e18,b=Number(after.marks[m])/1e18;
            const candle=replayCandle(m,(ticks.current[m]??1)-1,a,b);
            next[m]=advanceReplayTape(prev[m]??seedReplayTape(a),candle);
          }
          return next;
        });
        const settled=after.history.filter(h=>!before.history.some(old=>old.position.id===h.position.id));
        announceSettlements(settled);
      }catch(e){setRunning(false);setNotice(message(e));}
    },REPLAY_TICK_MS);
    return()=>window.clearInterval(timer);
  },[ready,running,dialog,view,symbol,external]);
  function account(){
    reviewing.current=true;
    setDialog({title:"Get in early.",appearance:"signup",description:"",extra:<Waitlist compact/>});
  }
  const entries=useMemo(()=>groups.filter(p=>p.market===symbol).map(p=>({id:p.id,side:p.side,price:Number(p.entry)/1e18,title:p.ids.length>1?"Avg entry":"Entry"})),[groups,symbol]);
  const chart={active:view==="trade",market:{...scenario,price:price(ledger.marks[symbol])},candles:charts[symbol]?.minutes??[],depthRows:previewDepth,onRisk:()=>navigate("risk")};
  const lp=liquidity(ledger);
  const reserve=reserved(ledger),utilization=ledger.vault>0n?Number(reserve*10000n/ledger.vault)/100:0;
  const vault={market:"Shared virtual pool",capital:money(ledger.vault).replace(" SOL",""),reserved:money(reserve),unreserved:money(ledger.vault-reserve),allocationWidth:utilization+"%",utilization:utilization+"%",withdrawable:money(lp.available)};
  const history=<div className="scroll r22-history" tabIndex={0} aria-label="Settled positions history"><table className="table"><thead><tr><th>ID</th><th>Market</th><th>Side</th><th>Net PnL</th><th>Payout</th><th>Settlement</th></tr></thead><tbody>{ledger.history.map(h=><tr key={h.position.id}><td>{h.position.id}</td><td>{displayMarket(h.position.market)}</td><td data-side={h.position.side.toUpperCase()}>{h.position.side.toUpperCase()} {h.position.leverage}×</td><td className={h.net>=0n?"green":"red"}>{signed(h.net)}</td><td>{money(h.payout)}</td><td>{h.reason==="KO"?"Liquidated":h.reason==="CAP"?"Profit cap":"Closed"}</td></tr>)}</tbody></table>{!ledger.history.length&&<div className="empty"><b>No settled positions</b></div>}</div>;
  return <div className="r07 r07-live alpha-shell" data-navigation-ready={navigationReady}>
    <Header view={view} navigate={navigate} onWallet={account} demo/>
    <main>
      <Trade active={view==="trade"} openInterest={money(gross(ledger,symbol))} health="Simulation" usdMarketCap marketStats={marketStats} simulation simulatedCap={referenceUsd(simulatedCap)}
        picker={{active:view==="trade",market,markets:pickerRows,onSelect:selectMarket,onToggleWatch:toggleWatch}} chart={chart}
        nativeChart={<><ReferenceChart key={symbol} entries={entries} capFactor={capFactor} active={view==="trade"} tape={charts[symbol]} onRisk={()=>navigate("risk")}/></>}
        positions={{live:{rows:groups.map(p=>({id:p.id,market:displayMarket(p.market)+" / SOL",side:p.side.toUpperCase(),size:money(p.notional)+" · "+p.leverage,margin:money(p.margin),entry:price(p.entry),pnl:signed(p.net),pnlDisplay:pnlDisplay(p.net,p.margin),disabled:false,close:()=>closeReview(p.id),reduce:()=>reduceReview(p.id),actionLabel:"Close",entries:p.ids.length})),empty:"No open positions",history,latestReceipt:<span className="muted tiny">{ledger.history.length} settled</span>}}}
        ticket={{compactDemo:true,increasing:!!existingGroup,market,side,margin,available:money(ledger.balance),availableLabel:"Available",leverage,limit:100,quote,onSide:setSide,onMargin:setMargin,onLeverage:setLeverage,onMax:()=>setMargin(exactMoney(maxMargin(current.current,symbol,leverage)).replace(" SOL","")),onReview:review,session:"Demo"}}/>
      <Landing active={navigationReady&&view==="landing"} navigate={navigate} alpha markets={editorialRows}/>
      <Markets active={view==="markets"} navigate={navigate} markets={marketRows} liveMarketCap onTrade={id=>{selectMarket(id);navigate("trade");}} tableLabel="Trending markets" referenceMode extra={status?<p className="market-count" role="status">{status}</p>:undefined}/>
      <Vaults active={view==="vaults"} navigate={navigate} example={vault} marketLabel="shared virtual capital" status="Simulation" alpha markets={editorialRows} controls={<LiquidityControls balance={ledger.balance} equity={lp.equity} available={lp.available} locked={ledger.positions.length>0||!ready} onFund={amount=>apply(s=>fundPool(s,amount),"Liquidity added")} onWithdraw={amount=>apply(s=>withdrawPool(s,amount),"Liquidity withdrawn")}/>}/>
      <Protocol active={view==="risk"} navigate={navigate} alpha markets={editorialRows}/>
    </main>
    {storageWarning&&<div className="alpha-storage-warning" role="status">{storageWarning}</div>}
    <div className="alpha-toasts" aria-live="polite">{notices.map(n=><AlphaToast key={n.id} notice={n} dismiss={()=>dismiss(n.id)}/>)}</div>
    {view!=="trade"&&<Footer navigate={navigate}/>}<PreviewDialog content={dialog} onClose={()=>setDialog(null)}/>
  </div>;
}

function AlphaToast({notice,dismiss}:{notice:{title:string;detail?:string;tone:string};dismiss:()=>void}){
 const close=useRef(dismiss);close.current=dismiss;
 const [leaving,setLeaving]=useState(false);
 useEffect(()=>{const timer=setTimeout(()=>setLeaving(true),9700);return()=>clearTimeout(timer);},[]);
 useEffect(()=>{if(!leaving)return;const timer=setTimeout(()=>close.current(),300);return()=>clearTimeout(timer);},[leaving]);
 return <div className="alpha-toast" data-tone={notice.tone} data-leaving={leaving}><span className="alpha-toast-icon" aria-hidden="true">{notice.tone==="success"||notice.tone==="short"?"✓":notice.tone==="error"?"!":"·"}</span><div><b>{notice.title}</b>{notice.detail&&<p>{notice.detail}</p>}</div><button type="button" aria-label="Dismiss notification" onClick={()=>setLeaving(true)}>×</button><i className="alpha-toast-progress" aria-hidden="true"/></div>;
}
function LiquidityControls({balance,equity,available,locked,onFund,onWithdraw}:{balance:bigint;equity:bigint;available:bigint;locked:boolean;onFund:(amount:bigint)=>void;onWithdraw:(amount:bigint)=>void}){
 const [mode,setMode]=useState<"deposit"|"withdraw">("deposit"),[input,setInput]=useState("1");
 const limit=mode==="deposit"?balance:available,amount=parseMargin(input);
 return <div className="alpha-lp-controls"><div className="alpha-lp-equity"><span>Your liquidity</span><strong>{money(equity)}</strong></div><div className="alpha-lp-tabs r25-lp-switch" data-selected={mode} role="group" aria-label="Liquidity action"><span className="r25-lp-thumb" aria-hidden="true"/><button type="button" aria-pressed={mode==="deposit"} onClick={()=>setMode("deposit")}>Deposit</button><button type="button" aria-pressed={mode==="withdraw"} onClick={()=>setMode("withdraw")}>Withdraw</button></div><label className="alpha-lp-amount"><span>Amount · SOL</span><input aria-label="Liquidity amount" inputMode="decimal" value={input} onChange={e=>setInput(e.target.value)}/></label><div className="row between tiny muted"><span>Available · {money(limit)}</span><button type="button" onClick={()=>setInput(exactMoney(limit).replace(" SOL",""))}>Max</button></div><button type="button" className="primary" disabled={locked||amount<=0n||amount>limit||mode==="deposit"&&amount<SANDBOX_MIN_MARGIN} onClick={()=>mode==="deposit"?onFund(amount):onWithdraw(amount)}>{mode==="deposit"?"Deposit liquidity":"Withdraw liquidity"}</button><small className="muted">{locked?"Close positions to change liquidity.":"Virtual SOL · Proportional pool shares"}</small></div>;
}
